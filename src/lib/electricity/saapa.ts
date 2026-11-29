import "server-only";
import { ProviderError } from "@/lib/electricity/errors";
import { outboundFetch } from "@/lib/outbound";
import {
  assertBillIdentifier,
  assertSaapaMobile,
  looksLikeGeoBlock,
  mapSaapaBillToSnapshot,
  normalizeOtpCode,
  normalizeSaapaBase,
  readError,
  SAAPA_DEFAULT_BASE,
  type Envelope,
  type SaapaBill,
  type SaapaPowerBill,
  type SaapaUserData,
} from "@/lib/electricity/saapa-shared";

/* ------------------------------------------------------------------ *
 * کلاینت سرورِ سامانه «برق من» (ساپا / توانیر)
 *
 * سرویس برق من درخواست‌های خارج از ایران را با صفحه HTML
 * «403 Access Denied — blocked from your IP or location» (آروان‌کلاد)
 * مسدود می‌کند. در این حالت ProviderError با پرچم geoBlocked پرتاب
 * می‌شود تا رابط کاربری بتواند استعلام را مستقیماً از مرورگر کاربر
 * (با IP ایران) تکرار کند.
 * ------------------------------------------------------------------ */

export { SAAPA_DEFAULT_BASE, mapSaapaBillToSnapshot };

export function getSaapaBaseUrl(override?: string): string {
  return normalizeSaapaBase(override || process.env.SAAPA_API_BASE_URL);
}

export type { SaapaBill, SaapaPowerBill, SaapaUserData };

const GEO_BLOCK_MESSAGE =
  "سرویس برق من درخواست‌های این سرور را مسدود کرد (فیلتر جغرافیایی — سرویس فقط از داخل ایران پاسخ می‌دهد).";

async function callSaapa<T>(
  path: string,
  options: { method: "GET" | "POST"; body?: unknown; token?: string; baseUrl?: string; proxyUrl?: string },
): Promise<T> {
  const base = getSaapaBaseUrl(options.baseUrl);
  try {
    const headers: Record<string, string> = {
      "content-type": "application/json; charset=utf-8",
      accept: "application/json",
      "user-agent": "Barghino/1.1 (+nextjs)",
    };
    if (options.token) headers.authorization = `Bearer ${options.token}`;

    const { response } = await outboundFetch(`${base}${path}`, {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      proxyUrl: options.proxyUrl ?? process.env.SAAPA_PROXY_URL ?? "",
      timeoutMs: 20000,
    });

    const raw = await response.text();
    if (looksLikeGeoBlock(response.status, raw)) {
      throw new ProviderError(`${GEO_BLOCK_MESSAGE} (HTTP ${response.status})`, { geoBlocked: true });
    }

    let env: Envelope<T>;
    try {
      env = JSON.parse(raw) as Envelope<T>;
    } catch {
      throw new ProviderError(
        `پاسخ سرویس برق من قابل خواندن نبود (HTTP ${response.status}). آدرس فعلی: ${base}`,
      );
    }

    if (response.status !== 200 || (env.status !== undefined && env.status !== 200)) {
      throw new ProviderError(readError(env, response.status));
    }
    return env.data as T;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ProviderError("زمان انتظار پاسخ سرویس برق من به پایان رسید. دوباره تلاش کنید.");
    }
    throw new ProviderError(
      `استعلام انجام نشد: اتصال به سرویس برق من (${base}) برقرار نشد. این معمولاً به این معناست که این سرور خارج از ایران است و سرویس فقط از داخل ایران پاسخ می‌دهد. راه‌حل: ثبت «پروکسی خروجی» یا «آدرس سرویس» واسط داخل ایران در تنظیمات، یا اتکا به استعلام مستقیم از مرورگر. جزئیات فنی: ${
        error instanceof Error ? error.message : "خطای شبکه"
      }`,
    );
  }
}

export async function sendOtpCode(mobile: string, baseUrl?: string, proxyUrl?: string): Promise<void> {
  const normalized = assertSaapaMobile(mobile);
  await callSaapa("/api/otp/sendCode", {
    method: "POST",
    body: { mobile: normalized, from_meter_buy: false },
    baseUrl,
    proxyUrl,
  });
}

export async function verifyOtpCode(
  mobile: string,
  code: string,
  baseUrl?: string,
  proxyUrl?: string,
): Promise<{ token: string }> {
  const normalizedMobile = assertSaapaMobile(mobile);
  const normalizedCode = normalizeOtpCode(code);
  if (!normalizedCode) throw new ProviderError("کد پیامک‌شده را وارد کنید.");

  const data = await callSaapa<{ Token?: string }>("/api/otp/verifyCode", {
    method: "POST",
    body: { mobile: normalizedMobile, code: normalizedCode },
    baseUrl,
    proxyUrl,
  });
  const token = data?.Token;
  if (!token) throw new ProviderError("توکن دسترسی از سرویس دریافت نشد.");
  return { token };
}

export async function fetchBills(
  token: string,
  baseUrl?: string,
  proxyUrl?: string,
): Promise<{ bills: SaapaBill[]; user: SaapaUserData }> {
  if (!token) throw new ProviderError("برای دریافت قبوض باید به حساب برق من متصل شوید.");
  const data = await callSaapa<{ bill_data?: SaapaBill[]; user_data?: SaapaUserData }>(
    "/api/ebills/GetBills",
    { method: "GET", token, baseUrl, proxyUrl },
  );
  return { bills: data?.bill_data ?? [], user: data?.user_data ?? {} };
}

export async function fetchPowerBill(
  billIdentifier: string,
  token?: string,
  baseUrl?: string,
  proxyUrl?: string,
): Promise<SaapaPowerBill> {
  const id = assertBillIdentifier(billIdentifier);
  const data = await callSaapa<SaapaPowerBill>("/api/ebills/GetPowerBillData", {
    method: "POST",
    body: { bill_identifier: id },
    token,
    baseUrl,
    proxyUrl,
  });
  if (!data) throw new ProviderError("اطلاعات قبض از سرویس برق من دریافت نشد.");
  return data;
}
