const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
const ARABIC_INDIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

export const JALALI_MONTHS = [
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

export function toEnglishDigits(input: string): string {
  let out = "";
  for (const char of input) {
    const persian = PERSIAN_DIGITS.indexOf(char);
    const arabic = ARABIC_INDIC_DIGITS.indexOf(char);
    if (persian >= 0) out += String(persian);
    else if (arabic >= 0) out += String(arabic);
    else out += char;
  }
  return out;
}

export function toPersianDigits(input: string): string {
  return input.replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function normalizeIdentifier(input: unknown): string {
  return toEnglishDigits(String(input ?? "")).replace(/[^0-9]/g, "");
}

export type IdentifierValidation =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function validateIdentifier(
  input: unknown,
  opts: { required?: boolean } = {},
): IdentifierValidation {
  const raw = String(input ?? "").trim();
  if (!raw) {
    return opts.required === false
      ? { ok: true, value: "" }
      : { ok: false, error: "شناسه را وارد کنید." };
  }
  const cleaned = normalizeIdentifier(raw);
  if (!cleaned) {
    return { ok: false, error: "شناسه باید فقط شامل رقم باشد." };
  }
  if (cleaned.length < 6) {
    return { ok: false, error: "شناسه حداقل باید ۶ رقم باشد." };
  }
  if (cleaned.length > 20) {
    return { ok: false, error: "شناسه نمی‌تواند بیشتر از ۲۰ رقم باشد." };
  }
  return { ok: true, value: cleaned };
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const safe = Math.round(value);
  const sign = safe < 0 ? "-" : "";
  const grouped = Math.abs(safe)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
  return toPersianDigits(sign + grouped);
}

export function formatToman(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${formatNumber(value)} تومان`;
}

/** مبلغ به‌صورت فشرده برای برچسب نمودار — «۲٫۴ میلیارد»، «۳۵۰ میلیون»، «۲۵ هزار» */
export function formatTomanShort(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const safe = Math.round(value);
  if (Math.abs(safe) >= 1_000_000_000) {
    const valueInBillion = Math.round((safe / 1_000_000_000) * 10) / 10;
    return `${toPersianDigits(String(valueInBillion))} میلیارد`;
  }
  if (Math.abs(safe) >= 1_000_000) {
    const valueInMillion = Math.round((safe / 1_000_000) * 10) / 10;
    return `${toPersianDigits(String(valueInMillion))} میلیون`;
  }
  if (Math.abs(safe) >= 10_000) {
    const valueInThousand = Math.round(safe / 1_000);
    return `${toPersianDigits(String(valueInThousand))} هزار`;
  }
  return formatNumber(safe);
}

export function formatKwh(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${formatNumber(value)} kWh`;
}

/* ---------------------------------------------------------------- *
 * تبدیل تاریخ میلادی ↔ شمسی (بر اساس الگوریتم jalaali)
 * ---------------------------------------------------------------- */

const JALALI_BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192,
  2262, 2324, 2394, 2456, 3178,
];

function div(a: number, b: number): number {
  return Math.trunc(a / b);
}

function mod(a: number, b: number): number {
  return a - Math.floor(a / b) * b;
}

function jalCal(jy: number) {
  const bl = JALALI_BREAKS.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = JALALI_BREAKS[0];
  let jump = 0;
  for (let i = 1; i < bl; i += 1) {
    const jm = JALALI_BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march, leapJ, leapG, jp, n, jump };
}

function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn: number) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function d2j(jdn: number) {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) {
      return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}

export function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

export function gregorianToJalali(date: Date) {
  return d2j(g2d(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()));
}

export function jalaliToDate(jy: number, jm: number, jd: number): Date {
  const g = d2g(j2d(jy, jm, jd));
  return new Date(Date.UTC(g.gy, g.gm - 1, g.gd));
}

/** ایران از سال ۲۰۲۲ ساعت تابستانی ندارد؛ برای نمایش از افست ثابت ۳:۳۰ استفاده می‌کنیم */
const TEHRAN_OFFSET_MS = 3.5 * 60 * 60 * 1000;

function tehranParts(input: Date | string): {
  jy: number;
  jm: number;
  jd: number;
  hh: string;
  mm: string;
} {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    return { jy: 0, jm: 0, jd: 0, hh: "00", mm: "00" };
  }
  const shifted = new Date(date.getTime() + TEHRAN_OFFSET_MS);
  const jalali = gregorianToJalali(shifted);
  const hh = shifted.getUTCHours().toString().padStart(2, "0");
  const mm = shifted.getUTCMinutes().toString().padStart(2, "0");
  return { ...jalali, hh, mm };
}

export function formatJalaliDate(input: Date | string | null | undefined): string {
  if (!input) return "—";
  const { jy, jm, jd } = tehranParts(input);
  if (!jy) return "—";
  return `${toPersianDigits(String(jd))} ${JALALI_MONTHS[jm - 1]} ${toPersianDigits(String(jy))}`;
}

export function formatJalaliDateTime(input: Date | string | null | undefined): string {
  if (!input) return "—";
  const { jy, jm, jd, hh, mm } = tehranParts(input);
  if (!jy) return "—";
  return `${toPersianDigits(String(jd))} ${JALALI_MONTHS[jm - 1]} ${toPersianDigits(String(jy))} • ${toPersianDigits(hh)}:${toPersianDigits(mm)}`;
}

export function formatJalaliShort(input: Date | string | null | undefined): string {
  if (!input) return "—";
  const { jy, jm, jd } = tehranParts(input);
  if (!jy) return "—";
  const pad = (value: number) => toPersianDigits(String(value).padStart(2, "0"));
  return `${toPersianDigits(String(jy))}/${pad(jm)}/${pad(jd)}`;
}

export function jalaliMonthLabel(date: Date): string {
  const { jy, jm } = gregorianToJalali(date);
  return `${JALALI_MONTHS[jm - 1]} ${toPersianDigits(String(jy))}`;
}

export function jalaliMonthKey(date: Date): string {
  const { jy, jm } = gregorianToJalali(date);
  return `${jy}-${String(jm).padStart(2, "0")}`;
}

/** کلید مرتب‌سازی زمانی برای برچسب دورهٔ شمسی مثل «مهر ۱۴۰۴» یا «۱۴۰۴/۰۷» */
export function jalaliPeriodSortKey(period: string | null | undefined): string {
  if (!period) return "9999-99";
  const normalized = toEnglishDigits(period).trim();
  const yearMatch = normalized.match(/(1[2345]\d{2})/);
  const year = yearMatch ? Number(yearMatch[1]) : null;
  let month = 0;
  for (let i = 0; i < JALALI_MONTHS.length; i += 1) {
    if (normalized.includes(JALALI_MONTHS[i])) {
      month = i + 1;
      break;
    }
  }
  if (!month && year) {
    const slash = normalized.match(/1[2345]\d{2}[\/\-.](\d{1,2})/);
    if (slash) month = Number(slash[1]);
  }
  if (year && month) return `${year}-${String(month).padStart(2, "0")}`;
  if (year) return `${year}-98`;
  /* دوره‌های بدون تاریخ قابل تشخیص (مثل «دوره جاری») در انتها = جدیدترین موقعیت */
  return "9999-99";
}

export function todayIso(): string {
  return new Date().toISOString();
}

export function formatDurations(ms: number): string {
  if (ms < 1000) return `${toPersianDigits(String(Math.max(1, Math.round(ms))))} میلی‌ثانیه`;
  return `${toPersianDigits((ms / 1000).toFixed(1))} ثانیه`;
}

export const BILL_STATUS_LABELS: Record<string, string> = {
  paid: "پرداخت‌شده",
  unpaid: "پرداخت‌نشده",
  overdue: "معوق",
};

export const IDENTIFIER_TYPE_LABELS: Record<string, string> = {
  meter: "شماره بدنه کنتور",
  bill: "شناسه قبض",
};
