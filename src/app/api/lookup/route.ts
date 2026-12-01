import { NextResponse } from "next/server";
import { lookupRemote } from "@/lib/electricity/remote";
import { validateIdentifier } from "@/lib/format";
import { jsonError, jsonProviderError, readJson } from "@/lib/http";
import type { CachedBill, IdentifierType, ProviderConfig } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type LookupBody = {
  identifier?: string;
  identifierType?: IdentifierType;
  config?: Partial<ProviderConfig>;
  token?: string | null;
  billsCache?: CachedBill[];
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

async function runLookup(body: LookupBody) {
  const validation = validateIdentifier(body.identifier);
  if (!validation.ok) return jsonError(validation.error);

  const identifierType: IdentifierType = body.identifierType === "bill" ? "bill" : "meter";
  const config = defaultConfig(body.config);

  try {
    const result = await lookupRemote(validation.value, identifierType, config, {
      token: body.token ?? null,
      billsCache: Array.isArray(body.billsCache) ? body.billsCache.slice(0, 500) : [],
    });
    return NextResponse.json({
      snapshot: result.snapshot,
      providerMode: config.providerMode,
      refreshedBills: result.refreshedBills ?? null,
      user: result.user ?? null,
      degraded: result.degraded ?? false,
      notice: result.notice ?? null,
      existingMeterId: null,
      identifier: validation.value,
      identifierType,
    });
  } catch (error) {
    return jsonProviderError(error, 502);
  }
}

export async function POST(request: Request) {
  const body = await readJson<LookupBody>(request);
  if (!body) return jsonError("داده‌های ارسالی معتبر نیست.");
  return runLookup(body);
}

/** همان استعلام به‌صورت GET (مسیر جایگزین برای پروکسی‌هایی که POST را می‌بندند) */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const identifier = url.searchParams.get("identifier") ?? url.searchParams.get("id") ?? "";
  const identifierType = url.searchParams.get("type") === "bill" ? "bill" : "meter";
  return runLookup({ identifier, identifierType });
}
