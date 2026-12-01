import { ProviderError } from "@/lib/electricity/errors";
import {
  assertBillIdentifier,
  assertSaapaMobile,
  looksLikeGeoBlock,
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
 * استعلام مستقیم از سرویس برق من «از داخل مرورگر کاربر»
 *
 * سرویس uiapi2.saapa.ir درخواست‌های سرورهای خارج از ایران (مثل ورسل)
 * را با فیلتر جغرافیایی مسدود می‌کند؛ اما مرورگر کاربری که داخل ایران
 * است IP ایران دارد و همان درخواست‌ها از مرورگر او مستقیماً پاسخ
 * می‌گیرند. این ماژول همان مسیرهای API را از مرورگر صدا می‌زند؛ توکن
 * حساب هم فقط در همین مرورگر می‌ماند.
 *
 * اگر مرورگر اجازه اتصال ندهد (CORS) یا پاسخ خوانده‌نشده بماند،
 * ProviderError با پرچم corsBlocked پرتاب می‌شود تا پیام راهنمای
 * دقیق نمایش داده شود.
 * ------------------------------------------------------------------ */

export function directSaapaBaseUrl(override?: string): string {
  return normalizeSaapaBase(override || SAAPA_DEFAULT_BASE);
}

const DIRECT_NETWORK_MESSAGE =
  "اتصال مستقیم مرورگر به سرویس برق من برقرار نشد. اگر VPN یا فیلترشکن خارج از ایران روشن است آن را خاموش کنید و دوباره تلاش کنید.";

async function callSaapaDirect<T>(
  path: string,
  options: { method: "GET" | "POST"; body?: unknown; token?: string; baseUrl?: string; timeoutMs?: number },
): Promise<T> {
  const base = directSaapaBaseUrl(options.baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(5000, options.timeoutMs ?? 20000));

  try {
    const headers: Record<string, string> = {
      "content-type": "application/json; charset=utf-8",
      accept: "application/json",
    };
    if (options.token) headers.authorization = `Bearer ${options.token}`;

    let response: Response;
    try {
      response = await fetch(`${base}${path}`, {
        method: options.method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        cache: "no-store",
        signal: controller.signal,
        referrerPolicy: "no-referrer",
      });
    } catch (networkError) {
      if (networkError instanceof Error && networkError.name === "AbortError") {
        throw new ProviderError("زمان انتظار پاسخ مستقیم سرویس برق من به پایان رسید. دوباره تلاش کنید.", {
          corsBlocked: true,
        });
      }
      throw new ProviderError(DIRECT_NETWORK_MESSAGE, { corsBlocked: true });
    }

    const raw = await response.text();

    if (looksLikeGeoBlock(response.status, raw)) {
      throw new ProviderError(
        `مرورگر شما هم از خارج از ایران به سرویس برق من وصل شده است (احتمالاً VPN روشن است). VPN را خاموش کنید و دوباره تلاش کنید. (HTTP ${response.status})`,
        { geoBlocked: true },
      );
    }

    let env: Envelope<T>;
    try {
      env = JSON.parse(raw) as Envelope<T>;
    } catch {
      throw new ProviderError(
        `پاسخ مستقیم سرویس برق من قابل خواندن نبود (HTTP ${response.status}).`,
        { corsBlocked: true },
      );
    }

    if (response.status !== 200 || (env.status !== undefined && env.status !== 200)) {
      throw new ProviderError(readError(env, response.status));
    }
    return env.data as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function sendOtpCodeDirect(mobile: string, baseUrl?: string, timeoutMs?: number): Promise<void> {
  const normalized = assertSaapaMobile(mobile);
  await callSaapaDirect("/api/otp/sendCode", {
    method: "POST",
    body: { mobile: normalized, from_meter_buy: false },
    baseUrl,
    timeoutMs,
  });
}

export async function verifyOtpCodeDirect(
  mobile: string,
  code: string,
  baseUrl?: string,
  timeoutMs?: number,
): Promise<{ token: string }> {
  const normalizedMobile = assertSaapaMobile(mobile);
  const normalizedCode = normalizeOtpCode(code);
  if (!normalizedCode) throw new ProviderError("کد پیامک‌شده را وارد کنید.");

  const data = await callSaapaDirect<{ Token?: string }>("/api/otp/verifyCode", {
    method: "POST",
    body: { mobile: normalizedMobile, code: normalizedCode },
    baseUrl,
    timeoutMs,
  });
  const token = data?.Token;
  if (!token) throw new ProviderError("توکن دسترسی از سرویس دریافت نشد.");
  return { token };
}

export async function fetchBillsDirect(
  token: string,
  baseUrl?: string,
  timeoutMs?: number,
): Promise<{ bills: SaapaBill[]; user: SaapaUserData }> {
  if (!token) throw new ProviderError("برای دریافت قبوض باید به حساب برق من متصل شوید.");
  const data = await callSaapaDirect<{ bill_data?: SaapaBill[]; user_data?: SaapaUserData }>(
    "/api/ebills/GetBills",
    { method: "GET", token, baseUrl, timeoutMs },
  );
  return { bills: data?.bill_data ?? [], user: data?.user_data ?? {} };
}

export async function fetchPowerBillDirect(
  billIdentifier: string,
  token?: string,
  baseUrl?: string,
  timeoutMs?: number,
): Promise<SaapaPowerBill> {
  const id = assertBillIdentifier(billIdentifier);
  const data = await callSaapaDirect<SaapaPowerBill>("/api/ebills/GetPowerBillData", {
    method: "POST",
    body: { bill_identifier: id },
    token,
    baseUrl,
    timeoutMs,
  });
  if (!data) throw new ProviderError("اطلاعات قبض از سرویس برق من دریافت نشد.");
  return data;
}
