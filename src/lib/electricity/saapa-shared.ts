import { jalaliToDate, normalizeIdentifier, toEnglishDigits } from "@/lib/format";
import type { BillStatus, MeterSnapshot } from "@/lib/types";

/* ------------------------------------------------------------------ *
 * کد مشترک سامانه «برق من» (ساپا / توانیر) — بدون وابستگی به سرور
 *
 * این فایل هم در سرور (api routes) و هم در مرورگر (استعلام مستقیم) استفاده
 * می‌شود؛ بنابراین هیچ import سروری (server-only / node:*) ندارد.
 *
 * هاست رسمی وب‌اپ: https://uiapi2.saapa.ir
 *  POST /api/otp/sendCode             { mobile, from_meter_buy: false }
 *  POST /api/otp/verifyCode           { mobile, code }  → data.Token
 *  GET  /api/ebills/GetBills          (Bearer) → data.bill_data[]
 *  POST /api/ebills/GetPowerBillData  { bill_identifier } → جزئیات قبض
 * ------------------------------------------------------------------ */

export const SAAPA_DEFAULT_BASE = "https://uiapi2.saapa.ir";

export function normalizeSaapaBase(base?: string | null): string {
  const value = (base || SAAPA_DEFAULT_BASE).trim();
  return value.replace(/\/+$/, "");
}

/** تشخیص صفحه مسدودسازی آروان‌کلاد («Access Denied — blocked from your IP or location») */
export function looksLikeGeoBlock(status: number, rawBody: string): boolean {
  const sample = (rawBody || "").slice(0, 4000).toLowerCase();
  if (status === 403 && sample.includes("<!doctype")) return true;
  return (
    sample.includes("blocked from your ip") ||
    (sample.includes("access denied") && sample.includes("security settings")) ||
    sample.includes("arvancloud")
  );
}

export type Envelope<T> = {
  status?: number;
  message?: string;
  data?: T;
  error?: { ErrorCode?: number; ErrorMsg?: string }[] | null;
};

export type SaapaBill = {
  bill_identifier?: string;
  bill_title?: string;
  debt?: number;
  is_paid?: boolean;
  co_code?: number;
  co_code_title?: string;
  bill_type?: number;
  bill_type_decode?: string;
  ex_data?: { firstName?: string; lastName?: string; fabricName?: string };
};

export type SaapaUserData = {
  first_name?: string;
  last_name?: string;
  mobile_number?: string;
  national_code?: string;
  email?: string;
  birth_date?: string;
};

export type SaapaPowerBill = {
  ispaid?: boolean;
  isExpired?: boolean;
  co_code?: number;
  company_name?: string;
  Phase?: number;
  amper?: number;
  customer_name?: string;
  customer_family?: string;
  serial_number?: string;
  total_bill_debt?: number;
  payment_identifier?: number | string;
  payment_dead_line?: string;
  site_address?: string;
  service_add?: string;
  subscriber_base?: string;
  mobile_number?: string;
  city?: string;
  bill_identifier?: string;
  tariff_type_name?: string;
  total_use?: number;
  avg_usage_step?: number;
  previous_energy_debit?: number;
  gross_amount?: number;
  last_read_date?: string;
  last_read_date_gregorian?: string;
  active_low_time_reading?: number;
  active_normaltime_reading?: number;
  active_peaktime_reading?: number;
  active_weekendtime_reading?: number;
  message?: string;
};

export function readError(env: Envelope<unknown>, status: number): string {
  const first = Array.isArray(env.error) && env.error.length ? env.error[0] : null;
  const code = first?.ErrorCode ?? env.status ?? status;
  const message = first?.ErrorMsg || env.message || `خطای سرویس (${status})`;
  if (code === 561 || status === 401) {
    return "نشست حساب برق من منقضی یا نامعتبر شده است. دوباره با شماره موبایل وارد شوید.";
  }
  return message;
}

export function assertSaapaMobile(mobile: string): string {
  const normalized = toEnglishDigits(mobile).replace(/[^0-9]/g, "");
  if (!/^(?:989|09|9)[0-9]{9}$/.test(normalized)) {
    throw new Error("شماره موبایل معتبر نیست. نمونه: ۰۹۱۲۳۴۵۶۷۸۹");
  }
  return normalized;
}

/** کد تأیید پیامکی — ارقام فارسی هم پذیرفته می‌شود */
export function normalizeOtpCode(code: string): string {
  return toEnglishDigits(code).replace(/[^0-9]/g, "");
}

function parseJalali(value: string | undefined): Date | null {
  if (!value) return null;
  const normalized = toEnglishDigits(value).trim();
  const match = normalized.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
  if (!match) {
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year > 1200 && year < 1600) return jalaliToDate(year, month, day);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const JALALI_MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

function periodFromJalali(value: string | undefined): string {
  if (!value) return "دوره جاری";
  const match = toEnglishDigits(value).match(/^(\d{4})[/\-.](\d{1,2})/);
  if (!match) return "دوره جاری";
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return "دوره جاری";
  return `${JALALI_MONTHS[month - 1]} ${year}`;
}

/**
 * تبدیل پاسخ واقعی سرویس به ساختار نرم‌افزار.
 * مبلغ سرویس ساپا به ریال است و به تومان تبدیل می‌شود.
 */
export function mapSaapaBillToSnapshot(input: {
  billIdentifier: string;
  powerBill: SaapaPowerBill;
  billListItem?: SaapaBill;
  identifierType: "meter" | "bill";
  identifier: string;
}): MeterSnapshot {
  const { powerBill, billListItem } = input;
  const rialToToman = (value: number | undefined) => Math.round((value ?? 0) / 10);

  const debtRial = powerBill.total_bill_debt ?? billListItem?.debt ?? 0;
  const grossRial = powerBill.gross_amount ?? 0;
  const isPaid = powerBill.ispaid ?? billListItem?.is_paid ?? false;
  const dueDate = parseJalali(powerBill.payment_dead_line);
  const lastReadDate = parseJalali(powerBill.last_read_date);

  let billStatus: BillStatus;
  if (isPaid) billStatus = "paid";
  else if (dueDate && dueDate.getTime() < Date.now()) billStatus = "overdue";
  else billStatus = "unpaid";

  const phaseValue = powerBill.Phase;
  const phase =
    phaseValue === undefined || phaseValue === null
      ? "—"
      : `${phaseValue === 3 ? "سه‌فاز" : phaseValue === 1 ? "تک‌فاز" : `${phaseValue} فاز`}${
          powerBill.amper ? ` · ${powerBill.amper} آمپر` : ""
        }`;

  const fullName = [powerBill.customer_name, powerBill.customer_family]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");

  const companyName = (powerBill.company_name ?? billListItem?.co_code_title ?? "").trim();

  const readingCurrent =
    (powerBill.active_normaltime_reading ?? 0) +
    (powerBill.active_peaktime_reading ?? 0) +
    (powerBill.active_low_time_reading ?? 0) +
    (powerBill.active_weekendtime_reading ?? 0);

  const dueIso = dueDate ? dueDate.toISOString() : null;
  const lastReadIso = lastReadDate ? lastReadDate.toISOString() : null;

  return {
    meterNumber: (powerBill.serial_number ?? "").trim() || (input.identifierType === "meter" ? input.identifier : ""),
    billId: (powerBill.bill_identifier ?? input.billIdentifier).trim(),
    paymentId: powerBill.payment_identifier ? String(powerBill.payment_identifier) : "",
    customerName: fullName || billListItem?.bill_title || "—",
    customerCode: (powerBill.subscriber_base ?? "").trim(),
    address: (powerBill.service_add ?? powerBill.site_address ?? "").trim() || "—",
    city: (powerBill.city ?? "").trim() || "—",
    province: "—",
    companyName: companyName || "—",
    tariffType: (powerBill.tariff_type_name ?? billListItem?.bill_type_decode ?? "").trim() || "—",
    phase,
    debtAmount: Math.max(0, rialToToman(debtRial)),
    paidAmount: isPaid ? rialToToman(grossRial) : 0,
    consumptionKwh: Math.round(powerBill.total_use ?? 0),
    previousConsumptionKwh: 0,
    readingCurrent,
    readingPrevious: 0,
    periodLabel: periodFromJalali(powerBill.last_read_date ?? powerBill.payment_dead_line),
    billStatus,
    issueDate: (lastReadIso ?? new Date().toISOString()) as string,
    dueDate: (dueIso ?? lastReadIso ?? new Date().toISOString()) as string,
    lastReadingAt: (powerBill.last_read_date_gregorian
      ? new Date(powerBill.last_read_date_gregorian).toISOString()
      : lastReadIso ?? new Date().toISOString()) as string,
    lastPaymentAt: null,
    history: [],
    source: "saapa",
    raw: {
      provider: "saapa",
      fetchedAt: new Date().toISOString(),
      bill_identifier: powerBill.bill_identifier ?? input.billIdentifier,
      debt_rial: debtRial,
      gross_amount_rial: grossRial,
      payment_dead_line: powerBill.payment_dead_line ?? null,
      last_read_date: powerBill.last_read_date ?? null,
      ispaid: isPaid,
      company_name: companyName,
      tariff_type_name: powerBill.tariff_type_name ?? null,
      total_use: powerBill.total_use ?? 0,
      avg_usage_step: powerBill.avg_usage_step ?? null,
      previous_energy_debit: powerBill.previous_energy_debit ?? null,
      message: powerBill.message ?? null,
    },
  };
}

/** شناسه معتبر برای GetPowerBillData (شناسه قبض ۱۳ رقمی) */
export function assertBillIdentifier(value: string): string {
  const id = normalizeIdentifier(value);
  if (!id) throw new Error("شناسه قبض نامعتبر است.");
  return id;
}

/**
 * کلید اشتراکِ شناسه قبض — ۷ رقم اول شناسهٔ ۱۳ رقمی (کد اشتراک + رقم کنترل).
 * برای همهٔ قبض‌های دوره‌های مختلف یک اشتراک یکسان است؛ مبنای یافتن
 * قبض‌های قبلی همان کنتور در فهرست قبوض حساب برق من.
 */
export function subscriptionKeyOf(billIdentifier: string): string {
  const digits = normalizeIdentifier(billIdentifier);
  return digits.length >= 7 ? digits.slice(0, 7) : digits;
}
