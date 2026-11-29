import {
  JALALI_MONTHS,
  gregorianToJalali,
  jalaliToDate,
  normalizeIdentifier,
  toPersianDigits,
} from "@/lib/format";
import type {
  BillStatus,
  ConsumptionPoint,
  IdentifierType,
  MeterSnapshot,
} from "@/lib/types";

/* ------------------------------------------------------------------ *
 * مولد داده نمایشی
 * داده‌ها بر اساس شناسه و ماه جاری شمسی ساخته می‌شوند؛ بنابراین برای
 * یک شناسه ثابت، نتایج پایدار و منطقی هستند (مثل قرائت واقعی کنتور).
 * ------------------------------------------------------------------ */

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

function intBetween(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function digits(rng: () => number, length: number): string {
  let out = String(intBetween(rng, 1, 9));
  while (out.length < length) out += String(intBetween(rng, 0, 9));
  return out;
}

const FIRST_NAMES = [
  "علی",
  "محمد",
  "رضا",
  "حسین",
  "مهدی",
  "امیر",
  "سعید",
  "مریم",
  "زهرا",
  "فاطمه",
  "نرگس",
  "سمیرا",
  "بهنام",
  "کامران",
  "پرویز",
  "شهرام",
  "الهام",
  "فرشته",
  "یاسر",
  "آرش",
];

const LAST_NAMES = [
  "رضایی",
  "محمدی",
  "احمدی",
  "کریمی",
  "موسوی",
  "حسینی",
  "یوسفی",
  "جعفری",
  "صادقی",
  "نوری",
  "اکبری",
  "قاسمی",
  "شریفی",
  "مرادی",
  "تهرانی",
  "زمانی",
  "فرهادی",
  "بهرامی",
];

const PLACES = [
  { province: "تهران", city: "تهران" },
  { province: "البرز", city: "کرج" },
  { province: "اصفهان", city: "اصفهان" },
  { province: "خراسان رضوی", city: "مشهد" },
  { province: "فارس", city: "شیراز" },
  { province: "آذربایجان شرقی", city: "تبریز" },
  { province: "خوزستان", city: "اهواز" },
  { province: "قم", city: "قم" },
  { province: "کرمان", city: "کرمان" },
  { province: "گیلان", city: "رشت" },
  { province: "یزد", city: "یزد" },
  { province: "همدان", city: "همدان" },
  { province: "مازندران", city: "ساری" },
];

const STREETS = [
  "خیابان ولیعصر",
  "خیابان آزادی",
  "بلوار امام خمینی",
  "خیابان شهید بهشتی",
  "بلوار آیت‌الله کاشانی",
  "خیابان انقلاب",
  "بلوار فردوسی",
  "خیابان پاسداران",
  "کوچه سعدی",
  "خیابان دانشجو",
  "بلوار گلستان",
  "خیابان شهدا",
];

const TARIFFS = [
  { name: "خانگی", rate: 520, base: 32000, usage: [90, 480] as const },
  { name: "خانگی", rate: 520, base: 32000, usage: [110, 520] as const },
  { name: "تجاری", rate: 1250, base: 68000, usage: [180, 900] as const },
  { name: "صنعتی", rate: 900, base: 120000, usage: [600, 2400] as const },
  { name: "کشاورزی", rate: 380, base: 45000, usage: [300, 1500] as const },
  { name: "اداری", rate: 1100, base: 72000, usage: [150, 700] as const },
];

function currentJalali() {
  return gregorianToJalali(new Date());
}

function monthDate(year: number, month: number, day = 15): Date {
  const date = jalaliToDate(year, month, day);
  date.setUTCHours(7, 0, 0, 0);
  return date;
}

function shiftMonth(jy: number, jm: number, diff: number) {
  let year = jy;
  let month = jm + diff;
  while (month <= 0) {
    month += 12;
    year -= 1;
  }
  while (month > 12) {
    month -= 12;
    year += 1;
  }
  return { year, month };
}

export function buildDemoSnapshot(
  identifier: string,
  identifierType: IdentifierType,
): MeterSnapshot {
  const normalized = normalizeIdentifier(identifier) || identifier;
  const { jy, jm } = currentJalali();
  const monthlyKey = `${jy}-${jm}`;
  const rng = mulberry32(hashString(`${normalized}::${monthlyKey}`));

  const place = pick(rng, PLACES);
  const tariff = pick(rng, TARIFFS);
  const customerName = `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`;
  const address = `${pick(rng, STREETS)}، پلاک ${toPersianDigits(
    String(intBetween(rng, 1, 180)),
  )}، واحد ${toPersianDigits(String(intBetween(rng, 0, 12)))}`;

  const meterNumber = identifierType === "meter" ? normalized : digits(rng, 13);
  const billId = identifierType === "bill" ? normalized : digits(rng, 13);
  const phase = rng() > 0.28 ? "تک‌فاز" : "سه‌فاز";

  const history: ConsumptionPoint[] = [];
  const seasonal = [1.05, 0.92, 0.85, 1.18, 1.28, 1.22, 1.03, 0.9, 0.82, 0.88, 1, 1.1];
  let runningReading = intBetween(rng, 12000, 98000);

  for (let diff = 5; diff >= 0; diff -= 1) {
    const target = shiftMonth(jy, jm, -diff);
    const usageRng = mulberry32(hashString(`${normalized}::${target.year}-${target.month}`));
    const baseUsage = intBetween(usageRng, tariff.usage[0], tariff.usage[1]);
    const consumption = Math.round(baseUsage * seasonal[(target.month - 1) % 12]);
    runningReading += consumption;
    const amount = Math.round(consumption * tariff.rate + tariff.base);

    history.push({
      period: `${JALALI_MONTHS[target.month - 1]} ${toPersianDigits(String(target.year))}`,
      consumptionKwh: consumption,
      amount,
    });
  }

  const current = history[history.length - 1];
  const previous = history[history.length - 2] ?? current;

  const statusRoll = rng();
  const billStatus: BillStatus = statusRoll < 0.48 ? "unpaid" : statusRoll < 0.8 ? "paid" : "overdue";

  let debtAmount = 0;
  let paidAmount = 0;
  let lastPaymentAt: string | null = null;

  if (billStatus === "unpaid") {
    paidAmount = rng() > 0.82 ? Math.round(current.amount * 0.3) : 0;
    debtAmount = current.amount - paidAmount;
  } else if (billStatus === "paid") {
    paidAmount = current.amount;
    debtAmount = rng() > 0.88 ? Math.round(previous.amount * 0.25) : 0;
    if (debtAmount === 0) paidAmount = current.amount + previous.amount;
    const paymentDay = intBetween(rng, 1, 25);
    lastPaymentAt = monthDate(jy, jm, paymentDay).toISOString();
  } else {
    paidAmount = Math.round(previous.amount * 0.4);
    debtAmount = current.amount + previous.amount - paidAmount;
    const prev = shiftMonth(jy, jm, -1);
    lastPaymentAt = monthDate(prev.year, prev.month, 22).toISOString();
  }

  const issueDate = monthDate(jy, jm, 4).toISOString();
  const dueDate = monthDate(jy, jm, 20).toISOString();
  const lastReadingAt = monthDate(jy, jm, intBetween(rng, 1, 4)).toISOString();

  return {
    meterNumber,
    billId,
    customerName,
    customerCode: digits(rng, 8),
    address,
    city: place.city,
    province: place.province,
    tariffType: tariff.name,
    phase,
    debtAmount: Math.max(0, debtAmount),
    paidAmount: Math.max(0, paidAmount),
    consumptionKwh: current.consumptionKwh,
    previousConsumptionKwh: previous.consumptionKwh,
    readingCurrent: runningReading,
    readingPrevious: runningReading - current.consumptionKwh,
    periodLabel: current.period,
    billStatus,
    issueDate,
    dueDate,
    lastReadingAt,
    lastPaymentAt,
    history,
    source: "demo",
  };
}
