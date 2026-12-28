import "server-only";
import { jalaliToDate, toEnglishDigits } from "@/lib/format";
import type { MeterSnapshot } from "@/lib/types";
import { mapLastReadToLiveReading, periodLabelFromJalali } from "@/lib/electricity/saapa-shared";
import { outboundFetch } from "@/lib/outbound";

export { mapLastReadToLiveReading };

/* ------------------------------------------------------------------ *
 * کلاینت «پیشخوان ساپا» (pishkhan-api.saapa.ir)
 *
 * درگاه پیشخوان (سرویس فروش برق) برخلاف uiapi2 فیلتر جغرافیایی ندارد و
 * از هر جای دنیا در دسترس است. اندپوینت /api/sale/GetLastReadData بدون
 * توکن، مشخصات قرائت کنتور را برای هر شناسه قبض می‌دهد:
 * نام مشترک، شماره بدنه، تاریخ قرائت، شمارندهٔ هر تعرفه.
 *
 * این مسیر «دادهٔ جزئی» است (مبلغ بدهی و مهلت پرداخت را ندارد) و فقط
 * زمانی به‌کار می‌رود که مسیر اصلی برق من از سرور و رله‌های عمومی هم
 * پاسخ نداده باشند تا به‌جای خطا، نتیجهٔ واقعی نمایش داده شود.
 * ------------------------------------------------------------------ */

export const PISHKHAN_DEFAULT_BASE = "https://pishkhan-api.saapa.ir";

export function getPishkhanBaseUrl(override?: string): string {
  return (override || process.env.PISHKHAN_API_BASE_URL || PISHKHAN_DEFAULT_BASE)
    .trim()
    .replace(/\/+$/, "");
}

export type SaapaLastRead = {
  bill_identifier?: string;
  last_read_date?: string;
  normal?: number;
  peak?: number;
  low?: number;
  counter_type?: number;
  customer_name?: string;
  customer_family?: string;
  serial_number?: string;
  avg_cost?: number;
  days?: number;
  digit_number?: number;
  adjustment_factor?: number;
};

type Envelope<T> = {
  status?: number;
  message?: string;
  data?: T;
  error?: { ErrorCode?: number; ErrorMsg?: string }[] | null;
};

function readPishkhanError(env: Envelope<unknown>, status: number): string {
  const first = Array.isArray(env.error) && env.error.length ? env.error[0] : null;
  return first?.ErrorMsg || env.message || `خطای پیشخوان ساپا (${status})`;
}

async function callPishkhan<T>(
  path: string,
  body: Record<string, unknown>,
  baseUrl?: string,
  proxyUrl?: string,
  token?: string,
): Promise<T> {
  const base = getPishkhanBaseUrl(baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const headers: Record<string, string> = {
      "content-type": "application/json; charset=utf-8",
      accept: "application/json",
      "user-agent": "Barghino/1.2 (+pishkhan)",
    };
    if (token) headers.authorization = `Bearer ${token}`;
    const { response } = await outboundFetch(`${base}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      proxyUrl: proxyUrl ?? "",
      timeoutMs: 12000,
      signal: controller.signal,
    } as RequestInit & { proxyUrl?: string });
    const raw = await response.text();
    let env: Envelope<T>;
    try {
      env = JSON.parse(raw) as Envelope<T>;
    } catch {
      throw new Error(`پاسخ پیشخوان ساپا قابل خواندن نبود (HTTP ${response.status}).`);
    }
    if (response.status !== 200 || (env.status !== undefined && env.status !== 200)) {
      throw new Error(readPishkhanError(env, response.status));
    }
    return env.data as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("زمان انتظار پاسخ پیشخوان ساپا به پایان رسید.");
    }
    throw error instanceof Error ? error : new Error("خطای ناشناخته در پیشخوان ساپا");
  } finally {
    clearTimeout(timer);
  }
}

/** قرائت آخر کنتور برای شناسه قبض — بدون توکن، بدون فیلتر جغرافیایی */
export async function fetchLastReadData(
  billIdentifier: string,
  baseUrl?: string,
  proxyUrl?: string,
): Promise<SaapaLastRead> {
  const id = toEnglishDigits(billIdentifier).replace(/[^0-9]/g, "");
  if (!id) throw new Error("شناسه قبض نامعتبر است.");
  const read = async (identifier: string): Promise<SaapaLastRead> => {
    const data = await callPishkhan<SaapaLastRead>("/api/sale/GetLastReadData", { bill_identifier: identifier }, baseUrl, proxyUrl);
    if (!data) throw new Error("اطلاعات قرائت از پیشخوان ساپا دریافت نشد.");
    return data;
  };
  /* پیشخوان گاهی به‌صورت گذرا ۴۰۰ می‌دهد — یک بار دیگر با فاصلهٔ کوتاه امتحان می‌شود */
  const readWithRetry = async (identifier: string): Promise<SaapaLastRead> => {
    try {
      return await read(identifier);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 350));
      return await read(identifier);
    }
  };
  try {
    return await readWithRetry(id);
  } catch (error) {
    /* شناسهٔ بیشتر از ۱۳ رقم که پیشخوان نمی‌شناسد — امتحان با شناسهٔ ۱۳ رقمیِ
       همان اشتراک (۷ رقم اول مشترک است). سناریوی واقعی: شناسهٔ «باغ ۱» کاربر
       یک رقم اضافه تایپ شده و شناسهٔ واقعی همان کنتور ۱۳ رقمی است؛ شمارندهٔ
       کنتور در همهٔ دوره‌های یک اشتراک تجمعی و یکسان است پس داده درست همان
       کنتور است. */
    if (id.length > 13) {
      try {
        return await readWithRetry(id.slice(0, 13));
      } catch {
        /* خطای شناسهٔ اصلی معنادارتر است */
      }
    }
    throw error;
  }
}

/**
 * جزئیات کامل قبض (مبلغ بدهی، مصرف، مهلت) از درگاه پیشخوان با توکن حساب برق من.
 *
 * درگاه uiapi2 از سرورهای خارج از ایران فیلتر جغرافیایی می‌شود، اما درگاه
 * پیشخوان (pishkhan-api.saapa.ir) فیلتر ندارد و همان اندپوینت GetPowerBillData
 * را با همان توکن حساب ارائه می‌دهد — با این مسیر «مبلغ بدهی دقیق» حتی بدون
 * رله/پروکسی از سرور قابل دریافت است.
 */
export async function fetchPowerBillDataPishkhan(
  billIdentifier: string,
  token: string,
  baseUrl?: string,
  proxyUrl?: string,
): Promise<Record<string, unknown>> {
  const id = toEnglishDigits(billIdentifier).replace(/[^0-9]/g, "");
  if (!id) throw new Error("شناسه قبض نامعتبر است.");
  if (!token) throw new Error("برای دریافت جزئیات قبض از پیشخوان، توکن حساب برق من لازم است.");
  const data = await callPishkhan<Record<string, unknown>>(
    "/api/ebills/GetPowerBillData",
    { bill_identifier: id },
    baseUrl,
    proxyUrl,
    token,
  );
  if (!data) throw new Error("جزئیات قبض از پیشخوان ساپا دریافت نشد.");
  return data;
}

function parseJalaliSafe(value: string | undefined): Date | null {
  if (!value) return null;
  const match = toEnglishDigits(value).trim().match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year >= 1200 && year < 1600) {
    try {
      return jalaliToDate(year, month, day);
    } catch {
      return null;
    }
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export const PISHKHAN_NOTICE =
  "این نتیجه از درگاه پیشخوان ساپا (مسیر جایگزین) گرفته شد؛ نام مشترک، شماره کنتور و قرائت واقعی است اما «مبلغ بدهی» و «مهلت پرداخت» در این مسیر از سرویس برق من قابل دریافت نیست. برای بدهی دقیق، پروکسی خروجی داخل ایران تنظیم کنید یا بعداً دوباره استعلام بگیرید.";

export function mapLastReadToSnapshot(input: {
  billIdentifier: string;
  lastRead: SaapaLastRead;
  identifierType: "meter" | "bill";
  identifier: string;
}): MeterSnapshot {
  const { lastRead } = input;
  const readings = [
    lastRead.normal ?? 0,
    lastRead.peak ?? 0,
    lastRead.low ?? 0,
  ].map((value) => Math.max(0, Math.round(value)));
  const registerSum = readings.reduce((sum, value) => sum + value, 0);

  const fullName = [lastRead.customer_name ?? "", lastRead.customer_family ?? ""]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");

  const lastReadDate = parseJalaliSafe(lastRead.last_read_date);
  const iso = (date: Date | null) => (date ?? new Date()).toISOString();

  return {
    meterNumber: (lastRead.serial_number ?? "").trim() || input.identifier,
    billId: (lastRead.bill_identifier ?? input.billIdentifier).trim(),
    customerName: fullName || "—",
    customerCode: "",
    address: "—",
    city: "—",
    province: "—",
    companyName: "—",
    tariffType: "—",
    phase: "—",
    debtAmount: 0,
    paidAmount: 0,
    consumptionKwh: 0,
    previousConsumptionKwh: 0,
    readingCurrent: registerSum,
    readingPrevious: 0,
    periodLabel: periodLabelFromJalali(lastRead.last_read_date),
    billStatus: "unpaid",
    /* مهلت پرداخت و تاریخ صدور در مسیر پیشخوان در دسترس نیست — رشتهٔ خالی یعنی «معلوم نیست»
       (در saveSnapshot به null نگاشت می‌شود تا به‌جای عدد ساختگی، «—» نمایش داده شود) */
    issueDate: "",
    dueDate: "",
    lastReadingAt: iso(lastReadDate),
    lastPaymentAt: null,
    history: [],
    source: "pishkhan",
    degraded: true,
    notice: PISHKHAN_NOTICE,
    raw: {
      provider: "pishkhan",
      fetchedAt: new Date().toISOString(),
      bill_identifier: lastRead.bill_identifier ?? input.billIdentifier,
      serial_number: lastRead.serial_number ?? null,
      last_read_date: lastRead.last_read_date ?? null,
      readings: { normal: lastRead.normal ?? null, peak: lastRead.peak ?? null, low: lastRead.low ?? null },
      counter_type: lastRead.counter_type ?? null,
      avg_cost: lastRead.avg_cost ?? null,
      note: "داده جزئی پیشخوان — بدهی/مهلت در این مسیر در دسترس نیست",
    },
  };
}
