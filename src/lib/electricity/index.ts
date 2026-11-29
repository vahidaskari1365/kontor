import "server-only";
import { buildDemoSnapshot } from "@/lib/electricity/demo";
import { ProviderError } from "@/lib/electricity/errors";
import { SAAPA_DEFAULT_BASE } from "@/lib/electricity/saapa";
import { getToken, lookupSaapa, lookupSaapaGuest } from "@/lib/provider-account";
import type { IdentifierType, MeterSnapshot, ProviderConfig } from "@/lib/types";

export { ProviderError };

export function isSaapaBase(baseUrl: string): boolean {
  const value = baseUrl.trim().toLowerCase();
  if (!value) return true;
  return value.includes("saapa.ir");
}

/**
 * استعلام یک کنتور/شناسه قبض.
 *
 * - حالت «public» → استعلام واقعی بدون اتصال/ورود، فقط با شناسه قبض
 * - حالت «live»   → استعلام واقعی با حساب متصل (با شناسه قبض یا شماره بدنه)؛
 *                   اگر حساب متصل نباشد، به استعلام بدون اتصال برمی‌گردد.
 * - حالت «demo»   → داده آزمایشی (ساختگی، فقط برای تست رابط کاربری)
 */
export async function lookupMeter(
  identifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
): Promise<MeterSnapshot> {
  if (config.providerMode === "demo") {
    return buildDemoSnapshot(identifier, identifierType);
  }
  if (config.providerMode === "public") {
    return lookupSaapaGuest(identifier, identifierType, config.apiBaseUrl, config.proxyUrl);
  }
  const token = await getToken();
  if (!token) {
    return lookupSaapaGuest(identifier, identifierType, config.apiBaseUrl, config.proxyUrl);
  }
  return lookupSaapa(identifier, identifierType, config.apiBaseUrl, config.proxyUrl);
}

/** توضیح منبع داده برای نمایش در رابط کاربری */
export function describeSource(config: ProviderConfig): string {
  if (config.providerMode === "demo") return "داده آزمایشی ساختگی (بدون استعلام واقعی)";
  if (config.providerMode === "public") return "استعلام بدون اتصال از سامانه برق من";
  if (config.apiBaseUrl && !isSaapaBase(config.apiBaseUrl)) return config.apiBaseUrl;
  return process.env.SAAPA_API_BASE_URL || SAAPA_DEFAULT_BASE;
}

export { buildDemoSnapshot };
