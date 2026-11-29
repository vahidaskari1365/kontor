import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/http";
import { getSaapaBaseUrl } from "@/lib/electricity/saapa";
import { checkProviderNetwork } from "@/lib/network-check";
import { getPishkhanBaseUrl } from "@/lib/electricity/pishkhan";
import { relayStatus } from "@/lib/electricity/relay";
import type { ProviderConfig } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Body = { config?: Partial<ProviderConfig> };

/** بررسی سلامت: ذخیره‌سازی مرورگر + دسترسی به سرویس برق من — همیشه JSON */
async function runDiagnose(config?: Partial<ProviderConfig>) {
  const apiBaseUrl = config?.apiBaseUrl?.trim() || "";

  // پایگاه‌داده محلی مرورگر است و همیشه آماده است؛ فقط دسترسی شبکه بررسی می‌شود
  const health: Record<string, unknown> = {
    ok: true,
    schemaReady: true,
    storage: "browser",
    providerMode: config?.providerMode ?? "public",
  };

  let provider = {
    reachable: false,
    message: "بررسی نشد",
    status: 0,
    blockedReason: null as string | null,
    advice: "",
    stages: [] as { stage: string; ok: boolean; detail: string; ms: number }[],
    baseUrl: "https://uiapi2.saapa.ir",
    usedProxy: false,
  };

  try {
    const base = getSaapaBaseUrl(apiBaseUrl);
    health.providerBase = base;
    const proxyUrl = config?.proxyUrl?.trim() || "";
    health.proxyConfigured = Boolean(proxyUrl);

    const report = await checkProviderNetwork(base, proxyUrl);
    provider = {
      reachable: report.reachable,
      status: 0,
      message: report.reachable ? "سرویس برق من در دسترس است." : report.advice,
      blockedReason: report.blockedReason,
      advice: report.advice,
      stages: report.stages,
      baseUrl: base,
      usedProxy: report.usedProxy,
    };
  } catch (error) {
    provider.message = errorMessage(error);
  }

  // وضعیت استخر رله‌های عمومی ایرانی
  let relay: Record<string, unknown> = { enabled: false, poolSize: 0, winner: null };
  try {
    const status = await relayStatus();
    relay = {
      enabled: status.enabled,
      poolSize: status.poolSize,
      winner: status.winner,
      winnerAgeSec: status.winnerAgeSec,
      note: status.enabled
        ? status.poolSize > 0
          ? `استخر رله آماده است (${status.poolSize} گزینه). استعلام‌ها در صورت فیلتر جغرافیایی به‌طور خودکار از رلهٔ ایرانی عبور می‌کنند.`
          : "رله فعال است اما فهرست پروکسی‌های ایرانی خالی بود؛ بعداً دوباره تلاش می‌شود."
        : "رله با SAAPA_RELAY_ENABLED=0 خاموش شده است.",
    };
  } catch (error) {
    relay = { enabled: false, poolSize: 0, error: errorMessage(error) };
  }

  // دسترسی به پیشخوان ساپا (مسیر جایگزین بدون فیلتر جغرافیایی)
  let pishkhan: Record<string, unknown>;
  const pishkhanBase = getPishkhanBaseUrl();
  const started = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(`${pishkhanBase}/api/version`, {
      cache: "no-store",
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "Barghino/1.2 (+diagnose)" },
    });
    clearTimeout(timer);
    const text = await response.text();
    pishkhan = {
      reachable: response.ok && text.trimStart().startsWith("{"),
      baseUrl: pishkhanBase,
      status: response.status,
      ms: Date.now() - started,
      note: response.ok
        ? "پیشخوان ساپا در دسترس است؛ در صورت فیلتر شدن مسیر اصلی، قرائت کنتور از این مسیر گرفته می‌شود."
        : "پیشخوان ساپا پاسخ غیرمنتظره داد.",
    };
  } catch (error) {
    pishkhan = {
      reachable: false,
      baseUrl: pishkhanBase,
      ms: Date.now() - started,
      error: errorMessage(error),
    };
  }

  return NextResponse.json({ health, provider, relay, pishkhan, generatedAt: new Date().toISOString() });
}

/** نسخهٔ GET با پیش‌فرض‌های محیط (برای بررسی سریع از مرورگر) */
export async function GET() {
  return runDiagnose();
}

/** نسخهٔ POST با تنظیمات مرورگر کاربر (پیشنهادی) */
export async function POST(request: Request) {
  let body: Body | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  return runDiagnose(body?.config);
}
