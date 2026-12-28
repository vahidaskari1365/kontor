import "server-only";
import { ProviderError } from "@/lib/electricity/errors";
import { outboundFetch } from "@/lib/outbound";
import { relayFetch } from "@/lib/electricity/relay";
import { fetchPowerBillDataPishkhan } from "@/lib/electricity/pishkhan";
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

type RawReply = { status: number; text: string; via: string };

async function directAttempt(
  url: string,
  options: { method: "GET" | "POST"; headers: Record<string, string>; body?: string },
  proxyUrl: string,
): Promise<RawReply> {
  const { response } = await outboundFetch(url, {
    method: options.method,
    headers: options.headers,
    body: options.body,
    proxyUrl,
    timeoutMs: 12000,
  });
  return { status: response.status, text: await response.text(), via: proxyUrl ? "پروکسی تنظیم‌شده" : "مستقیم" };
}

async function callSaapa<T>(
  path: string,
  options: {
    method: "GET" | "POST";
    body?: unknown;
    token?: string;
    baseUrl?: string;
    proxyUrl?: string;
    /** پرش از رله‌های عمومی — برای مرحلهٔ سریع پیش از مسیر پیشخوان */
    skipRelay?: boolean;
  },
): Promise<T> {
  const base = getSaapaBaseUrl(options.baseUrl);
  const configuredProxy = (options.proxyUrl ?? process.env.SAAPA_PROXY_URL ?? "").trim();
  const url = `${base}${path}`;
  try {
    const headers: Record<string, string> = {
      "content-type": "application/json; charset=utf-8",
      accept: "application/json",
      "user-agent": "Barghino/1.2 (+nextjs)",
    };
    if (options.token) headers.authorization = `Bearer ${options.token}`;

    let reply: RawReply | null = null;
    let geoBlocked = false;

    // مرحلهٔ ۱ — اتصال مستقیم (یا پروکسی تنظیم‌شدهٔ کاربر)
    try {
      reply = await directAttempt(url, { method: options.method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) }, configuredProxy);
      geoBlocked = looksLikeGeoBlock(reply.status, reply.text);
    } catch {
      reply = null;
    }

    // مرحلهٔ ۲ — رله‌های عمومی ایرانی (وقتی مسیر مستقیم فیلتر شد یا برقرار نشد)
    if (!options.skipRelay && (!reply || geoBlocked)) {
      try {
        const relayed = await relayFetch(url, {
          method: options.method,
          headers,
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          timeoutMs: 8000,
        });
        reply = { status: relayed.status, text: relayed.text, via: `رلهٔ ایرانی (${relayed.proxy})` };
        geoBlocked = false;
      } catch {
        // رله هم پاسخ نداد — پیام مرحلهٔ اول حفظ می‌شود
      }
    }

    if (!reply) {
      throw new ProviderError(
        `استعلام انجام نشد: اتصال به سرویس برق من (${base}) برقرار نشد و رله‌های عمومی ایرانی هم پاسخ ندادند. راه‌حل قطعی: «پروکسی خروجی» یا «آدرس سرویس» واسط داخل ایران را در تنظیمات ثبت کنید. جزئیات فنی: اتصال مستقیم ناموفق`,
      );
    }
    if (geoBlocked) {
      throw new ProviderError(`${GEO_BLOCK_MESSAGE} (HTTP ${reply.status})`, { geoBlocked: true });
    }

    let env: Envelope<T>;
    try {
      env = JSON.parse(reply.text) as Envelope<T>;
    } catch {
      throw new ProviderError(
        `پاسخ سرویس برق من قابل خواندن نبود (HTTP ${reply.status} از مسیر ${reply.via}). آدرس فعلی: ${base}`,
      );
    }

    if (reply.status !== 200 || (env.status !== undefined && env.status !== 200)) {
      throw new ProviderError(readError(env, reply.status));
    }
    return env.data as T;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ProviderError("زمان انتظار پاسخ سرویس برق من به پایان رسید. دوباره تلاش کنید.");
    }
    throw new ProviderError(
      `استعلام انجام نشد: اتصال به سرویس برق من (${base}) برقرار نشد و رله‌های عمومی ایرانی هم پاسخ ندادند. راه‌حل قطعی: «پروکسی خروجی» یا «آدرس سرویس» واسط داخل ایران را در تنظیمات ثبت کنید. جزئیات فنی: ${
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
  try {
    return await fetchPowerBillById(id, token, baseUrl, proxyUrl);
  } catch (error) {
    /* شناسهٔ بیشتر از ۱۳ رقم که سرویس نمی‌شناسد — امتحان با شناسهٔ ۱۳ رقمیِ
       همان اشتراک (۷ رقم اول مشترک است). سناریوی واقعی: شناسهٔ «باغ ۱» کاربر
       یک رقم اضافه تایپ شده و شناسهٔ واقعی همان کنتور ۱۳ رقمی است؛ پاسخ با
       bill_identifier واقعی خودش برمی‌گردد پس نگاشت و اتصال به کنتور درست است. */
    if (id.length > 13) {
      try {
        return await fetchPowerBillById(id.slice(0, 13), token, baseUrl, proxyUrl);
      } catch {
        /* خطای شناسهٔ اصلی معنادارتر است */
      }
    }
    throw error;
  }
}

async function fetchPowerBillById(
  id: string,
  token?: string,
  baseUrl?: string,
  proxyUrl?: string,
): Promise<SaapaPowerBill> {
  const endpoint = { method: "POST" as const, body: { bill_identifier: id } };

  if (token) {
    /* مرحلهٔ سریع — اتصال مستقیم بدون انتظار رله‌ها؛ فیلتر جغرافیایی در چند صدم‌ثانیه مشخص می‌شود */
    let fastError: unknown = null;
    try {
      return await callSaapa<SaapaPowerBill>("/api/ebills/GetPowerBillData", {
        ...endpoint,
        token,
        baseUrl,
        proxyUrl,
        skipRelay: true,
      });
    } catch (error) {
      fastError = error;
      /* درگاه پیشخوان فیلتر جغرافیایی ندارد و با همان توکن جزئیات کامل قبض
         (مبلغ بدهی دقیق) را می‌دهد — سریع‌تر از انتظار برای رله‌های عمومی */
      try {
        const data = await fetchPowerBillDataPishkhan(id, token, undefined, proxyUrl);
        return data as unknown as SaapaPowerBill;
      } catch {
        /* پیشخوان هم پاسخ نداد — مسیر کامل با رله‌ها امتحان می‌شود */
      }
    }
    /* مرحلهٔ کامل — همان رفتار قبلی با رله‌های عمومی */
    try {
      return await callSaapa<SaapaPowerBill>("/api/ebills/GetPowerBillData", {
        ...endpoint,
        token,
        baseUrl,
        proxyUrl,
      });
    } catch {
      throw fastError instanceof Error ? fastError : new Error("استعلام قبض ناموفق بود.");
    }
  }

  const data = await callSaapa<SaapaPowerBill>("/api/ebills/GetPowerBillData", {
    method: "POST",
    body: { bill_identifier: id },
    baseUrl,
    proxyUrl,
  });
  if (!data) throw new ProviderError("اطلاعات قبض از سرویس برق من دریافت نشد.");
  return data;
}
