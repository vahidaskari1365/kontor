import { jalaliToDate, normalizeIdentifier, toEnglishDigits } from "@/lib/format";
import type {
  BillStatus,
  ConsumptionPoint,
  IdentifierType,
  MeterSnapshot,
  ProviderConfig,
} from "@/lib/types";

export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderError";
  }
}

type JsonRecord = Record<string, unknown>;

const CONTAINER_KEYS = ["data", "result", "payload", "response", "bill", "meter", "info"];

function normalizeKey(key: string): string {
  return toEnglishDigits(key)
    .toLowerCase()
    .replace(/[\s_\-.:]/g, "")
    .replace(/\u200c/g, "")
    .trim();
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildCandidates(payload: unknown): JsonRecord[] {
  const list: JsonRecord[] = [];
  if (Array.isArray(payload)) {
    for (const item of payload.slice(0, 3)) {
      if (isRecord(item)) list.push(item);
    }
    return list;
  }
  if (!isRecord(payload)) return list;
  list.push(payload);
  for (const key of CONTAINER_KEYS) {
    const value = payload[key];
    if (isRecord(value)) list.push(value);
    else if (Array.isArray(value) && isRecord(value[0])) list.push(value[0]);
  }
  return list;
}

function indexed(record: JsonRecord): Map<string, unknown> {
  const map = new Map<string, unknown>();
  for (const [key, value] of Object.entries(record)) {
    map.set(normalizeKey(key), value);
  }
  return map;
}

function findValue(candidates: JsonRecord[], names: string[]): unknown {
  const normalizedNames = names.map(normalizeKey);
  for (const record of candidates) {
    const map = indexed(record);
    for (const name of normalizedNames) {
      if (map.has(name)) {
        const value = map.get(name);
        if (value !== null && value !== undefined && value !== "") return value;
      }
    }
  }
  return undefined;
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = toEnglishDigits(value)
      .replace(/[,\u066c\u060c\s]/g, "")
      .replace(/[^\d.\-]/g, "");
    if (!cleaned) return undefined;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function toText(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number") return String(value);
  return undefined;
}

function parseStatus(value: unknown): BillStatus | undefined {
  const text = toText(value);
  if (!text) return undefined;
  const normalized = text.replace(/\u200c/g, "").replace(/\s/g, "").toLowerCase();
  if (/paid|settled|تسویه|پرداختشد|پرداختشده/.test(normalized)) return "paid";
  if (/overdue|arrear|معوق|دیرکرد|جریمه/.test(normalized)) return "overdue";
  if (/unpaid|pending|due|بدهکار|بدهی|پرداختنشده|پرداختنشده/.test(normalized)) return "unpaid";
  return undefined;
}

function parseDateish(value: unknown): Date | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value > 1_000_000_000_000) return new Date(value);
    if (value > 1_000_000_000) return new Date(value * 1000);
    return undefined;
  }
  const text = toText(value);
  if (!text) return undefined;
  const normalized = toEnglishDigits(text).trim();
  const match = normalized.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year >= 1200 && year < 1700) {
      return jalaliToDate(year, month, day);
    }
    if (year >= 1900) {
      const parsed = new Date(Date.UTC(year, month - 1, day));
      return Number.isNaN(parsed.getTime()) ? undefined : parsed;
    }
  }
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function parseHistory(candidates: JsonRecord[], amountUnit: "toman" | "rial"): ConsumptionPoint[] {
  const raw = findValue(candidates, [
    "history",
    "consumptionHistory",
    "monthlyUsage",
    "bills",
    "periods",
    "usageHistory",
    "مصرف‌ماهانه",
    "مصرفماهانه",
    "تاریخچه",
    "دوره‌ها",
  ]);
  if (!Array.isArray(raw)) return [];
  const points: ConsumptionPoint[] = [];
  for (const item of raw.slice(-12)) {
    if (!isRecord(item)) continue;
    const record = [item];
    const consumption = toNumber(
      findValue(record, ["consumption", "consumptionKwh", "usage", "kwh", "مصرف", "میزان‌مصرف"]),
    );
    if (consumption === undefined) continue;
    const amountRaw = toNumber(findValue(record, ["amount", "cost", "price", "مبلغ", "هزینه"]));
    const amount = amountRaw === undefined ? 0 : amountUnit === "rial" ? Math.round(amountRaw / 10) : amountRaw;
    points.push({
      period:
        toText(findValue(record, ["period", "month", "label", "title", "دوره", "ماه"])) ?? "دوره",
      consumptionKwh: Math.round(consumption),
      amount: Math.round(amount),
    });
  }
  return points;
}

export async function fetchLiveSnapshot(
  identifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
): Promise<MeterSnapshot> {
  const baseUrl = config.apiBaseUrl?.trim();
  if (!baseUrl) {
    throw new ProviderError("حالت اتصال زنده فعال است اما آدرس سرویس (API) تنظیم نشده است.");
  }

  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ProviderError("آدرس سرویس معتبر نیست. نمونه: https://api.example.com/bargh/lookup");
  }

  const headers: Record<string, string> = {
    accept: "application/json",
    "user-agent": "Barghino/1.0",
  };
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(2000, config.timeoutMs || 12000));

  try {
    let response: Response;
    if (config.httpMethod === "GET") {
      url.searchParams.set("identifier", identifier);
      url.searchParams.set("type", identifierType);
      response = await fetch(url.toString(), {
        method: "GET",
        headers,
        cache: "no-store",
        signal: controller.signal,
      });
    } else {
      headers["content-type"] = "application/json";
      response = await fetch(url.toString(), {
        method: "POST",
        headers,
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({ identifier, type: identifierType, identifierType }),
      });
    }

    const text = await response.text();
    if (!response.ok) {
      throw new ProviderError(
        `سرویس برق من با خطای ${response.status} پاسخ داد${text ? `: ${text.slice(0, 160)}` : ""}`,
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new ProviderError("پاسخ سرویس JSON معتبر نبود.");
    }

    const candidates = buildCandidates(payload);
    if (!candidates.length) {
      throw new ProviderError("پاسخ سرویس ساختار مورد انتظار را ندارد.");
    }

    const debtRaw = toNumber(
      findValue(candidates, [
        "debtAmount",
        "debt_amount",
        "totalDebt",
        "debt",
        "arrears",
        "balance",
        "remainingAmount",
        "مبلغ‌بدهی",
        "مبلغبدهی",
        "بدهی",
        "بدهی‌کل",
      ]),
    );
    const consumptionRaw = toNumber(
      findValue(candidates, [
        "consumptionKwh",
        "consumption",
        "usage",
        "currentConsumption",
        "kwh",
        "میزان‌مصرف",
        "میزانمصرف",
        "مصرف",
        "مصرف‌دوره",
      ]),
    );

    if (debtRaw === undefined && consumptionRaw === undefined) {
      throw new ProviderError(
        "پاسخ سرویس شامل مبلغ بدهی و مصرف نبود. ساختار پاسخ را در صفحه تنظیمات بررسی کنید.",
      );
    }

    const convert = (value: number) => (config.amountUnit === "rial" ? Math.round(value / 10) : Math.round(value));
    const history = parseHistory(candidates, config.amountUnit);
    const consumption = Math.round(consumptionRaw ?? history[history.length - 1]?.consumptionKwh ?? 0);
    const debt = convert(debtRaw ?? 0);
    const previousConsumption = Math.round(
      toNumber(findValue(candidates, ["previousConsumption", "previousUsage", "مصرف‌قبلی"])) ??
        history[history.length - 2]?.consumptionKwh ??
        consumption,
    );
    const readingCurrent = Math.round(
      toNumber(findValue(candidates, ["readingCurrent", "currentReading", "reading", "قرائت‌فعلی"])) ??
        previousConsumption + consumption,
    );
    const previousReading = Math.round(
      toNumber(findValue(candidates, ["readingPrevious", "previousReading", "قرائت‌قبلی"])) ??
        readingCurrent - consumption,
    );

    const issueDate = parseDateish(
      findValue(candidates, ["issueDate", "billDate", "تاریخ‌صدور", "تاریخ‌قبض"]),
    );
    const dueDate = parseDateish(findValue(candidates, ["dueDate", "deadline", "مهلت‌پرداخت", "تاریخ‌سررسید"]));
    const lastReadingDate = parseDateish(
      findValue(candidates, ["lastReadingAt", "lastReadingDate", "readingDate", "تاریخ‌قرائت"]),
    );
    const lastPaymentDate = parseDateish(
      findValue(candidates, ["lastPaymentAt", "lastPaymentDate", "paymentDate", "تاریخ‌پرداخت"]),
    );

    const now = new Date().toISOString();
    const periodLabel =
      toText(findValue(candidates, ["periodLabel", "period", "billPeriod", "دوره", "ماه"])) ??
      history[history.length - 1]?.period ??
      "دوره جاری";

    return {
      meterNumber:
        toText(findValue(candidates, ["meterNumber", "meterNo", "meter", "meterSerial", "شماره‌کنتور"])) ??
        normalizeIdentifier(identifier),
      billId:
        toText(findValue(candidates, ["billId", "billNumber", "billNo", "شناسه‌قبض", "شناسه‌پرداخت"])) ??
        normalizeIdentifier(identifier),
      customerName:
        toText(findValue(candidates, ["customerName", "fullName", "name", "ownerName", "نام‌مشترک", "مشترک"])) ??
        "مشترک برق",
      customerCode:
        toText(findValue(candidates, ["customerCode", "subscriptionId", "اشتراک", "شماره‌اشتراک"])) ?? "",
      address: toText(findValue(candidates, ["address", "آدرس", "نشانی"])) ?? "—",
      city: toText(findValue(candidates, ["city", "شهر"])) ?? "—",
      province: toText(findValue(candidates, ["province", "استان"])) ?? "—",
      tariffType: toText(findValue(candidates, ["tariffType", "tariff", "usageType", "نوع‌تعرفه", "تعرفه"])) ?? "—",
      phase: toText(findValue(candidates, ["phase", "meterType", "فاز", "نوع‌کنتور"])) ?? "—",
      debtAmount: Math.max(0, debt),
      paidAmount: Math.max(
        0,
        convert(toNumber(findValue(candidates, ["paidAmount", "paid", "مبلغ‌پرداختی", "پرداخت‌شده"])) ?? 0),
      ),
      consumptionKwh: consumption,
      previousConsumptionKwh: previousConsumption,
      readingCurrent,
      readingPrevious: previousReading,
      periodLabel,
      billStatus:
        parseStatus(findValue(candidates, ["billStatus", "status", "paymentStatus", "وضعیت", "وضعیت‌پرداخت"])) ??
        (debt > 0 ? "unpaid" : "paid"),
      issueDate: (issueDate ?? new Date()).toISOString(),
      dueDate: (dueDate ?? new Date()).toISOString(),
      lastReadingAt: (lastReadingDate ?? new Date()).toISOString(),
      lastPaymentAt: lastPaymentDate ? lastPaymentDate.toISOString() : null,
      history:
        history.length > 0
          ? history
          : [
              {
                period: periodLabel,
                consumptionKwh: consumption,
                amount: debt,
              },
            ],
      source: "custom",
    };
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ProviderError("زمان انتظار پاسخ سرویس به پایان رسید. دوباره تلاش کنید.");
    }
    throw new ProviderError(
      error instanceof Error ? `خطا در ارتباط با سرویس: ${error.message}` : "خطای ناشناخته در ارتباط با سرویس.",
    );
  } finally {
    clearTimeout(timeout);
  }
}
