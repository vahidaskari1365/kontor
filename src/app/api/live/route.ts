import { NextResponse } from "next/server";
import { pishkhanLastRead } from "@/lib/electricity/remote";
import { mapLastReadToLiveReading } from "@/lib/electricity/pishkhan";
import { validateIdentifier } from "@/lib/format";
import { jsonError, jsonProviderError, readJson } from "@/lib/http";
import type { ProviderConfig } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type LiveBody = {
  billIdentifier?: string;
  identifier?: string;
  config?: Partial<ProviderConfig>;
};

function defaultConfig(config?: Partial<ProviderConfig>): ProviderConfig {
  return {
    providerMode: config?.providerMode === "live" || config?.providerMode === "demo" ? config.providerMode : "public",
    apiBaseUrl: config?.apiBaseUrl ?? "",
    apiKey: config?.apiKey ?? "",
    proxyUrl: config?.proxyUrl ?? "",
    httpMethod: config?.httpMethod === "GET" ? "GET" : "POST",
    amountUnit: config?.amountUnit === "rial" ? "rial" : "toman",
    timeoutMs: Math.min(60000, Math.max(2000, Number(config?.timeoutMs) || 12000)),
  };
}

/** قرائت زندهٔ کنتور از پیشخوان ساپا — بدون توکن، بدون فیلتر جغرافیایی، از هر جای دنیا */
async function runLive(body: LiveBody) {
  const raw = body.billIdentifier ?? body.identifier ?? "";
  const validation = validateIdentifier(raw);
  if (!validation.ok) return jsonError(validation.error);
  const config = defaultConfig(body.config);

  try {
    const lastRead = await pishkhanLastRead(validation.value, config);
    const live = mapLastReadToLiveReading(validation.value, lastRead);
    return NextResponse.json({ live, providerMode: config.providerMode });
  } catch (error) {
    return jsonProviderError(error, 502);
  }
}

export async function POST(request: Request) {
  const body = await readJson<LiveBody>(request);
  if (!body) return jsonError("داده‌های ارسالی معتبر نیست.");
  return runLive(body);
}

/** مسیر جایگزین GET — برای پروکسی‌هایی که POST را می‌بندند */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const identifier = url.searchParams.get("billIdentifier") ?? url.searchParams.get("identifier") ?? "";
  return runLive({ billIdentifier: identifier });
}
