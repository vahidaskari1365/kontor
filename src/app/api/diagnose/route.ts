import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/http";
import { getSaapaBaseUrl } from "@/lib/electricity/saapa";
import { checkProviderNetwork } from "@/lib/network-check";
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

  return NextResponse.json({ health, provider, generatedAt: new Date().toISOString() });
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
