import { jalaliToDate, normalizeIdentifier, toEnglishDigits, toPersianDigits } from "@/lib/format";
import type { BillStatus, ConsumptionPoint, MeterSnapshot } from "@/lib/types";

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
  [key: string]: unknown;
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
  return `${JALALI_MONTHS[month - 1]} ${toPersianDigits(String(year))}`;
}

/** برچسب دورهٔ شمسی از تاریخ — «مهر ۱۴۰۴» (برای نگاشت قرائت و قبض) */
export function periodLabelFromJalali(value: string | undefined | null): string {
  return periodFromJalali(value ?? undefined);
}

/** نخستین مقدار مثبت از بین چند مقدار — صفر و ناموجود نادیده گرفته می‌شود */
export function pickPositiveNumber(...values: (number | null | undefined)[]): number {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.round(value);
  }
  return 0;
}

/** تبدیل مقدار خام سرویس به عدد — ارقام فارسی/عربی، جداکنندهٔ هزارگان و فاصله پذیرفته می‌شود */
export function numberFrom(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") {
    const cleaned = toEnglishDigits(value)
      .replace(/[,\u066c\u060c\u066b\u200f\u200e\u200c\s]/g, "")
      .replace(/[^\d.\-]/g, "");
    if (!cleaned || cleaned === "-" || cleaned === ".") return undefined;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function normalizeFieldKey(key: string): string {
  return toEnglishDigits(key)
    .toLowerCase()
    .replace(/[\s_\-.:]/g, "")
    .replace(/\u200c/g, "")
    .trim();
}

/**
 * همهٔ فیلدهای عددی پاسخ سرویس — شامل اشیای تو در تو (تا عمق ۳) —
 * مبنای استخراج مقاوم مبلغ بدهی وقتی نام فیلد بین نسخه‌های سرویس فرق می‌کند.
 */
function flattenNumericFields(input: Record<string, unknown>, depth = 0): Map<string, number> {
  const map = new Map<string, number>();
  for (const [key, value] of Object.entries(input)) {
    const normalized = normalizeFieldKey(key);
    if (!normalized || normalized.startsWith("billidentifier") || normalized === "paymentidentifier") continue;
    const number = numberFrom(value);
    if (number !== undefined) {
      if (!map.has(normalized)) map.set(normalized, number);
      continue;
    }
    if (depth < 3 && typeof value === "object" && value !== null && !Array.isArray(value)) {
      for (const [innerKey, innerNumber] of flattenNumericFields(value as Record<string, unknown>, depth + 1)) {
        if (!map.has(innerKey)) map.set(innerKey, innerNumber);
      }
    }
  }
  return map;
}

/** کلیدهای شناخته‌شدهٔ مبلغ بدهی به ترتیب اعتبار — نخستین مقدار مثبت مبنای «مبلغ قابل پرداخت» است */
const DEBT_FIELD_KEYS = [
  "totalbilldebt",
  "totaldebt",
  "debtamount",
  "billdebt",
  "totalbilldebtamount",
  "debt",
  "amountdue",
  "dueamount",
  "payableamount",
  "amountpayable",
  "payable",
  "paymentdue",
  "bedehkar",
  "bedehi",
  "outstanding",
  "arrears",
  "remainingdebt",
  "remainingamount",
];

/** کلیدهای شناخته‌شدهٔ مبلغ کل قبض (برای قبض‌های پرداخت‌شده) */
const GROSS_FIELD_KEYS = [
  "grossamount",
  "billamount",
  "totalamount",
  "invoiceamount",
  "payablebillamount",
  "amount",
  "price",
  "totalprice",
];

/** بدهی انرژی دوره‌های قبل — اگر مبلغ کل بدهی نیامده باشد آخرین امید واقعی */
const PREVIOUS_DEBIT_KEYS = ["previousenergydebit", "previousdebit", "previousdebt", "energydebit"];

/* ------------------------------------------------------------------ *
 * رمزگشایی مبلغ قبض از «شناسه پرداخت» — استاندارد ملی قبوض خدمات      *
 *                                                                    *
 * ساختار شناسه پرداخت: [کد مبلغ ۱ تا ۸ رقم][کد سال ۱ رقم][کد دوره     *
 * ۲ رقم][رقم کنترل ۱][رقم کنترل ۲] — کد مبلغ به «هزار ریال» است.     *
 * رقم کنترل اول = mod-11 روی کد مبلغ+سال+دوره و رقم کنترل دوم روی     *
 * الحاق شناسه قبض + شناسه پرداخت (بدون رقم کنترل دوم)؛ وزن‌ها از راست  *
 * ۲ تا ۷ تکرار می‌شوند. با شناسه‌های واقعی کاربر اعتبارسنجی شده است.  *
 * ------------------------------------------------------------------ */

/** رقم کنترل استاندارد قبوض کشور — وزن‌های ۲ تا ۷ از راست به چپ تکرار می‌شوند */
export function iranBillCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const digit = Number(body[body.length - 1 - i]);
    if (!Number.isFinite(digit)) return -1;
    sum += digit * ((i % 6) + 2);
  }
  const remainder = sum % 11;
  return remainder === 0 || remainder === 1 ? 0 : 11 - remainder;
}

/**
 * استخراج مبلغ دقیق قبض (ریال) از شناسه پرداخت — «به غیر از برق من»:
 * حتی وقتی سرویس فیلد مبلغ را برنگرداند، مبلغ طبق استاندارد ملی داخل
 * شناسه پرداخت رمزگذاری شده و با اعتبارسنجی هر دو رقم کنترل خوانده می‌شود.
 * در صورت نامعتبر بودن ارقام کنترل، ۰ برمی‌گردد (هرگز عدد اشتباه نمی‌دهد).
 */
export function decodeAmountRialFromPaymentId(paymentId: unknown, billId: string): number {
  const pay = toEnglishDigits(String(paymentId ?? "")).replace(/[^0-9]/g, "");
  const bill = toEnglishDigits(String(billId ?? "")).replace(/[^0-9]/g, "");
  if (pay.length < 7 || pay.length > 14 || !bill) return 0;
  const checkSecond = Number(pay[pay.length - 1]);
  const checkFirst = Number(pay[pay.length - 2]);
  const bodyFirst = pay.slice(0, pay.length - 2);
  if (!Number.isFinite(checkSecond) || !Number.isFinite(checkFirst)) return 0;
  if (iranBillCheckDigit(bodyFirst) !== checkFirst) return 0;
  const combinedBody = `${bill}${pay.slice(0, pay.length - 1)}`;
  if (iranBillCheckDigit(combinedBody) !== checkSecond) return 0;
  const amountCode = Number(pay.slice(0, pay.length - 5));
  if (!Number.isFinite(amountCode) || amountCode <= 0) return 0;
  return amountCode * 1000; /* کد مبلغ به هزار ریال */
}

const AMOUNT_SCAN_PATTERN = /(bedeh|debt|payable|پرداخت|بدهی|مبلغ)/;

/**
 * استخراج مقاوم مبلغ بدهی و مبلغ کل قبض از پاسخ GetPowerBillData.
 * سرویس در نسخه‌های مختلف فیلد مبلغ را با نام‌ها و قالب‌های متفاوت (عدد، رشتهٔ
 * با جداکنندهٔ هزارگان، ارقام فارسی، شیء تو در تو) می‌فرستد؛ این تابع همهٔ
 * حالت‌های شناخته‌شده را به‌ترتیب اعتبار امتحان می‌کند تا «مبلغ قابل پرداخت»
 * هیچ‌وقت خالی نماند.
 */
export function extractBillAmounts(
  powerBill: Record<string, unknown>,
  billListItemDebt?: unknown,
): { debtRial: number; grossRial: number; amountScan: Record<string, number> } {
  const fields = flattenNumericFields(powerBill);

  const firstPositive = (keys: string[]): number => {
    for (const key of keys) {
      const value = fields.get(normalizeFieldKey(key));
      if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
    }
    return 0;
  };

  /* ۱) کلیدهای شناخته‌شدهٔ بدهی */
  let debtRial = firstPositive(DEBT_FIELD_KEYS);
  /* ۲) مبلغ ثبت‌شده در فهرست قبوض حساب برق من */
  if (debtRial <= 0) debtRial = numberFrom(billListItemDebt) ?? 0;
  /* ۳) بدهی انرژی دوره‌های قبل */
  if (debtRial <= 0) debtRial = firstPositive(PREVIOUS_DEBIT_KEYS);
  /* ۴) جست‌وجوی آزاد میان همهٔ فیلدهای عددی با نام مرتبط با بدهی */
  if (debtRial <= 0) {
    for (const [key, value] of fields) {
      if (AMOUNT_SCAN_PATTERN.test(key) && value > 0) {
        debtRial = value;
        break;
      }
    }
  }

  let grossRial = firstPositive(GROSS_FIELD_KEYS);
  /* مبلغ کل گاهی برابر بدهی ثبت می‌شود — برای قبض پرداخت‌شده همان معیار است */
  if (grossRial <= 0) grossRial = debtRial;

  /* عیب‌یابی: فیلدهای مرتبط با مبلغ که در پاسخ پیدا شدند (برای تشخیص نام فیلد تازه) */
  const amountScan: Record<string, number> = {};
  for (const [key, value] of fields) {
    if (/(debt|amount|gross|payable|price|cost|bedeh|بدهی|مبلغ)/.test(key) && value > 0) {
      amountScan[key] = value;
      if (Object.keys(amountScan).length >= 16) break;
    }
  }

  return { debtRial: Math.round(debtRial), grossRial: Math.round(grossRial), amountScan };
}

/** کلیدهای احتمالی مصرف دوره (kWh) در پاسخ سرویس */
const CONSUMPTION_KEYS = [
  "total_use",
  "totaluse",
  "use_total",
  "usage_total",
  "consumption",
  "consumption_kwh",
  "total_consumption",
  "monthly_consumption",
  "period_consumption",
  "masraf",
  "consumption_amount",
  "kwh_usage",
  "energy_usage",
];

const CONSUMPTION_SCAN_PATTERN = /(consumption|usage|masraf|\buse\b|kwh)/;

/**
 * استخراج مقاوم مصرف دوره (kWh) از پاسخ GetPowerBillData — شامل اشیای تو در تو؛
 * اگر فیلد استاندارد total_use نبود، فیلدهای مرتبط دیگر با محدودهٔ معقول kWh اسکن می‌شوند.
 */
export function extractConsumptionKwh(powerBill: Record<string, unknown>): number {
  const fields = flattenNumericFields(powerBill);
  const firstPositive = (keys: string[]): number => {
    for (const key of keys) {
      const value = fields.get(normalizeFieldKey(key));
      if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
    }
    return 0;
  };
  const known = firstPositive(CONSUMPTION_KEYS);
  if (known > 0) return Math.round(known);
  /* جست‌وجوی آزاد — فیلدهایی که نامشان با مصرف مرتبط است؛ «total» اولویت دارد */
  let fallback = 0;
  let fallbackTotal = 0;
  for (const [key, value] of fields) {
    if (value <= 0 || value > 5_000_000) continue;
    if (DEBT_FIELD_KEYS.includes(key) || GROSS_FIELD_KEYS.includes(key) || PREVIOUS_DEBIT_KEYS.includes(key)) continue;
    if (!CONSUMPTION_SCAN_PATTERN.test(key)) continue;
    if (/(total|sum|kol)/.test(key) && !fallbackTotal) fallbackTotal = value;
    else if (!fallback) fallback = value;
  }
  return Math.round(fallbackTotal || fallback);
}

/** کلیدهای احتمالی دیماند در پاسخ سرویس — هر کدام که موجود باشد استفاده می‌شود */
const DEMAND_KEYS = [
  "max_demand",
  "max_demand_kw",
  "demand_kw",
  "demand_amount",
  "demand",
  "max_demand_value",
  "md_value",
  "demand_value",
];

/** استخراج دیماند ثبت‌شده (kW) از پاسخ سرویس — اگر سرویس نداده باشد null */
export function extractDemandKw(raw: Record<string, unknown> | null | undefined): number | null {
  if (!raw) return null;
  for (const key of DEMAND_KEYS) {
    const value = raw[key];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      return Math.round(value * 100) / 100;
    }
    if (typeof value === "string") {
      const parsed = Number(toEnglishDigits(value).replace(/[^\d.]/g, ""));
      if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed * 100) / 100;
    }
  }
  return null;
}

/** تعداد روز هر دوره = فاصلهٔ دو قرائت متوالی؛ دورهٔ اول بدون قرائت قبلی قابل محاسبه نیست */
export function attachPeriodDays(points: ConsumptionPoint[], readDateOfBill: Map<string, string>): void {
  for (let i = 1; i < points.length; i += 1) {
    const iso = points[i].billId ? readDateOfBill.get(points[i].billId as string) : undefined;
    const previousIso = points[i - 1].billId ? readDateOfBill.get(points[i - 1].billId as string) : undefined;
    if (!iso || !previousIso) continue;
    const ms = new Date(iso).getTime() - new Date(previousIso).getTime();
    if (!Number.isFinite(ms) || ms <= 0) continue;
    const days = Math.round(ms / 86400000);
    if (days >= 1 && days <= 400) points[i].days = days;
  }
}

/** تبدیل پاسخ قرائت پیشخوان به ساختار «قرائت زنده» برای نمایش در صفحهٔ کنتور */
export function mapLastReadToLiveReading(billIdentifier: string, lastRead: LastReadShape): LiveReadingShape {
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const normal = Math.max(0, Number(lastRead.normal ?? 0));
  const peak = Math.max(0, Number(lastRead.peak ?? 0));
  const low = Math.max(0, Number(lastRead.low ?? 0));
  const lastReadDate = parseJalali(lastRead.last_read_date);
  const fullName = [lastRead.customer_name ?? "", lastRead.customer_family ?? ""]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
  return {
    billIdentifier: (lastRead.bill_identifier ?? billIdentifier).trim(),
    serialNumber: (lastRead.serial_number ?? "").trim() || null,
    customerName: fullName || null,
    lastReadDate: lastRead.last_read_date ? toEnglishDigits(lastRead.last_read_date) : null,
    lastReadIso: lastReadDate ? lastReadDate.toISOString() : null,
    registers: { normal: round2(normal), peak: round2(peak), low: round2(low) },
    registerTotal: round2(normal + peak + low),
    adjustmentFactor:
      typeof lastRead.adjustment_factor === "number" && lastRead.adjustment_factor > 0
        ? lastRead.adjustment_factor
        : null,
    digitNumber: typeof lastRead.digit_number === "number" && lastRead.digit_number > 0 ? lastRead.digit_number : null,
    days: typeof lastRead.days === "number" && lastRead.days > 0 ? Math.round(lastRead.days) : null,
    counterType: typeof lastRead.counter_type === "number" ? lastRead.counter_type : null,
    fetchedAt: new Date().toISOString(),
  };
}

/** شکل پاسخ قرائت پیشخوان — هم در types و هم اینجا استفاده می‌شود */
export type LastReadShape = {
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

export type LiveReadingShape = {
  billIdentifier: string;
  serialNumber: string | null;
  customerName: string | null;
  lastReadDate: string | null;
  lastReadIso: string | null;
  registers: { normal: number; peak: number; low: number };
  registerTotal: number;
  adjustmentFactor: number | null;
  digitNumber: number | null;
  days: number | null;
  counterType: number | null;
  fetchedAt: string;
};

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

  /* مبلغ بدهی — استخراج مقاوم از همهٔ فیلدهای شناخته‌شدهٔ پاسخ جزئیات قبض؛
     اگر پاسخ جزئیات مبلغ نداد، مبلغ ثبت‌شدهٔ فهرست قبوض حساب برق من مبناست
     (مبلغ باید دقیق نمایش داده شود — صفرِ پاسخ نباید بدهی واقعی را پاک کند) */
  const { debtRial: extractedDebtRial, grossRial: extractedGrossRial, amountScan } = extractBillAmounts(
    powerBill as unknown as Record<string, unknown>,
    billListItem?.debt,
  );
  const grossRial = pickPositiveNumber(extractedGrossRial);
  /* اگر سرویس صراحتاً وضعیت پرداخت را گفته باشد همان ملاک است — حتی وقتی فیلد بدهی
     قدیمی/متناقض باشد؛ در غیر این صورت بدهی مثبت یعنی بدهکار */
  const explicitPaid =
    typeof powerBill.ispaid === "boolean"
      ? powerBill.ispaid
      : typeof billListItem?.is_paid === "boolean"
        ? billListItem.is_paid
        : null;
  const isPaid = explicitPaid !== null ? explicitPaid : false;
  const dueDate = parseJalali(powerBill.payment_dead_line);
  const lastReadDate = parseJalali(powerBill.last_read_date);

  let debtRial = extractedDebtRial;
  /* آخرین راه «قیمت دقیق»: رمزگشایی مبلغ از شناسه پرداخت (استاندارد ملی قبوض) —
     حتی اگر هیچ فیلد مبلغی در پاسخ نباشد، مبلغ واقعی از شناسه پرداخت خوانده می‌شود */
  const paymentIdText = powerBill.payment_identifier ? String(powerBill.payment_identifier) : "";
  const decodedRial = paymentIdText
    ? decodeAmountRialFromPaymentId(paymentIdText, (powerBill.bill_identifier ?? input.billIdentifier).trim())
    : 0;
  if (debtRial <= 0 && !isPaid && decodedRial > 0) debtRial = decodedRial;
  const grossRialFinal = isPaid && grossRial <= 0 && decodedRial > 0 ? decodedRial : grossRial;

  let billStatus: BillStatus;
  /* بدهی واقعی بر پرچم ispaid مقدم است — پرچم گاهی کهنه می‌ماند و قبض بدهکار
     هرگز نباید سبز (پرداخت‌شده) نمایش داده شود */
  if (debtRial > 0) {
    billStatus = dueDate && dueDate.getTime() < Date.now() ? "overdue" : "unpaid";
  } else if (isPaid) {
    billStatus = "paid";
  } else if (dueDate && dueDate.getTime() < Date.now()) {
    billStatus = "overdue";
  } else {
    billStatus = "unpaid";
  }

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

  /* مصرف دوره — استخراج مقاوم از همهٔ فیلدهای مرتبط، نه فقط total_use */
  const consumptionKwh = extractConsumptionKwh(powerBill as unknown as Record<string, unknown>);

  const dueIso = dueDate ? dueDate.toISOString() : null;
  const lastReadIso = lastReadDate ? lastReadDate.toISOString() : null;
  const demandKw = extractDemandKw(powerBill as unknown as Record<string, unknown>);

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
    /* پرچم ispaid گاهی کهنه است — قبضی که بدهی واقعی دارد پرداخت‌نشده است و
       «مبلغ پرداخت‌شده» نباید از مبلغ کل قبض ساخته شود؛ فقط قبضِ واقعاً تسویه‌شده
       (بدون بدهی) مبلغ خودش را به‌عنوان پرداخت‌شده نمایش می‌دهد */
    paidAmount: isPaid && debtRial <= 0 ? rialToToman(grossRialFinal) : 0,
    consumptionKwh,
    previousConsumptionKwh: 0,
    readingCurrent,
    readingPrevious: 0,
    demandKw: demandKw ?? null,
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
      gross_amount_rial: grossRialFinal,
      payment_identifier: paymentIdText || null,
      payment_amount_decoded_rial: decodedRial || null,
      payment_dead_line: powerBill.payment_dead_line ?? null,
      last_read_date: powerBill.last_read_date ?? null,
      ispaid: isPaid,
      company_name: companyName,
      tariff_type_name: powerBill.tariff_type_name ?? null,
      total_use: powerBill.total_use ?? null,
      avg_usage_step: powerBill.avg_usage_step ?? null,
      previous_energy_debit: powerBill.previous_energy_debit ?? null,
      amount_fields: Object.keys(amountScan).length ? amountScan : null,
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
