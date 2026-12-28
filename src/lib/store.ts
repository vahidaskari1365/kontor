"use client";

/**
 * لایه منطق نرم‌افزار در سمت مرورگر — جایگزین کامل لایهٔ سروری قبلی.
 *
 * داده‌ها در پایگاه‌داده محلی مرورگر (IndexedDB) ذخیره می‌شوند و فقط عملیات
 * نیازمند شبکهٔ سرور (استعلام از سرویس برق من، OTP، عیب‌یابی) به API بی‌حالت
 * (stateless) فرستاده می‌شوند. هیچ پایگاه‌داده سمت سرور وجود ندارد.
 */

import { requestJson } from "@/lib/api-client";
import { ProviderError } from "@/lib/electricity/errors";
import {
  fetchBillsDirect,
  fetchPowerBillDirect,
  sendOtpCodeDirect,
  verifyOtpCodeDirect,
} from "@/lib/electricity/saapa-browser";
import {
  attachPeriodDays,
  decodeAmountRialFromPaymentId,
  mapSaapaBillToSnapshot,
  pickPositiveNumber,
  subscriptionKeyOf,
} from "@/lib/electricity/saapa-shared";
import { jalaliPeriodSortKey, normalizeIdentifier, toEnglishDigits } from "@/lib/format";
import {
  deleteMeterRows,
  findMeterRowByIdentifier,
  getAllMeterRows,
  getLatestReadingRow,
  getMeterRow,
  getReadingRowsForMeter,
  kvDelete,
  kvGet,
  kvSet,
  putMeterRow,
  putReadingRow,
  type MeterRow,
  type ReadingRow,
} from "@/lib/local-db";
import type {
  CachedBill,
  ConsumptionPoint,
  IdentifierType,
  ImportResponse,
  LiveReadingDTO,
  MeterDTO,
  MetersSummary,
  ProviderConfig,
  ProviderMode,
  ProviderStatus,
  ReadingDTO,
  RefreshItemResult,
  RefreshPhase,
  SettingsDTO,
} from "@/lib/types";

/* ------------------------------------------------------------------ */
/* نگاشت رکورد محلی → DTO (سازگار با ساختار قبلی)                       */
/* ------------------------------------------------------------------ */

function toReadingDTO(row: ReadingRow): ReadingDTO {
  return {
    id: row.id,
    meterNumber: row.meterNumber ?? "",
    billId: row.billId ?? "",
    paymentId: row.paymentId ?? "",
    companyName: row.companyName ?? "",
    customerName: row.customerName ?? "",
    customerCode: row.customerCode ?? "",
    address: row.address ?? "",
    city: row.city ?? "",
    province: row.province ?? "",
    tariffType: row.tariffType ?? "",
    phase: row.phase ?? "",
    debtAmount: row.debtAmount,
    paidAmount: row.paidAmount,
    consumptionKwh: row.consumptionKwh,
    previousConsumptionKwh: row.previousConsumptionKwh,
    readingCurrent: row.readingCurrent,
    readingPrevious: row.readingPrevious,
    demandKw: typeof row.demandKw === "number" && row.demandKw > 0 ? row.demandKw : null,
    periodLabel: row.periodLabel ?? "",
    billStatus:
      row.billStatus === "paid" || row.billStatus === "overdue" ? row.billStatus : "unpaid",
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    lastReadingAt: row.lastReadingAt,
    lastPaymentAt: row.lastPaymentAt,
    history: Array.isArray(row.history) ? row.history : [],
    source: row.source,
    fetchedAt: row.fetchedAt,
  };
}

function toMeterDTO(row: MeterRow, reading: ReadingRow | undefined | null): MeterDTO {
  return {
    id: row.id,
    identifier: row.identifier,
    identifierType: row.identifierType === "bill" ? "bill" : "meter",
    label: row.label,
    groupName: row.groupName,
    status: row.status ?? "pending",
    lastError: row.lastError,
    lastFetchedAt: row.lastFetchedAt,
    createdAt: row.createdAt,
    reading: reading ? toReadingDTO(reading) : null,
  };
}

export function buildSummary(list: MeterDTO[]): MetersSummary {
  let totalDebt = 0;
  let totalConsumption = 0;
  let unpaidCount = 0;
  let overdueCount = 0;
  let errorCount = 0;
  let fetchedCount = 0;
  let lastFetchedAt: string | null = null;

  for (const meter of list) {
    if (meter.status === "error") errorCount += 1;
    if (meter.reading) {
      fetchedCount += 1;
      totalDebt += meter.reading.debtAmount;
      totalConsumption += meter.reading.consumptionKwh;
      if (meter.reading.billStatus === "unpaid") unpaidCount += 1;
      if (meter.reading.billStatus === "overdue") overdueCount += 1;
    }
    if (meter.lastFetchedAt && (!lastFetchedAt || meter.lastFetchedAt > lastFetchedAt)) {
      lastFetchedAt = meter.lastFetchedAt;
    }
  }

  return {
    totalMeters: list.length,
    totalDebt,
    totalConsumption,
    unpaidCount,
    overdueCount,
    errorCount,
    fetchedCount,
    lastFetchedAt,
  };
}

/* ------------------------------------------------------------------ */
/* تنظیمات منبع داده (در مرورگر ذخیره می‌شود)                           */
/* ------------------------------------------------------------------ */

const SETTINGS_KEY = "settings";
const ACCOUNT_KEY = "account";
const BILLS_KEY = "bills-cache";

export type StoredSettings = {
  providerMode: ProviderMode;
  apiBaseUrl: string;
  apiKey: string;
  proxyUrl: string;
  httpMethod: "POST" | "GET";
  amountUnit: "toman" | "rial";
  timeoutMs: number;
  /** اگر سرور خارج از ایران باشد و استعلام مستقیم مرورگر یک‌بار موفق شود، فعال می‌شود */
  preferDirect: boolean;
  updatedAt: string | null;
};

export type StoredAccount = {
  mobile: string;
  token: string;
  tokenExpiresAt: string | null;
  firstName: string | null;
  lastName: string | null;
  nationalCode: string | null;
  connectedAt: string;
  lastSyncAt: string | null;
};

export function defaultSettings(): StoredSettings {
  return {
    providerMode: "public",
    apiBaseUrl: "",
    apiKey: "",
    proxyUrl: "",
    httpMethod: "POST",
    amountUnit: "toman",
    timeoutMs: 12000,
    preferDirect: false,
    updatedAt: null,
  };
}

/** پیش‌فرض‌های محیطی سرور (فقط بار اول؛ سپس تنظیمات ذخیره‌شدهٔ مرورگر مقدم است) */
let envDefaultsCache: Promise<Partial<StoredSettings>> | null = null;

function fetchEnvDefaults(): Promise<Partial<StoredSettings>> {
  if (!envDefaultsCache) {
    const promise: Promise<Partial<StoredSettings>> = requestJson<{
      providerMode?: string;
      apiBaseUrl?: string;
      proxyUrl?: string;
    }>({ path: "/api/config" })
      .then((data) => {
        const mode = data?.providerMode;
        return {
          providerMode: mode === "demo" ? "demo" : mode === "live" ? "live" : "public",
          apiBaseUrl: data?.apiBaseUrl ?? "",
          proxyUrl: data?.proxyUrl ?? "",
        } satisfies Partial<StoredSettings>;
      })
      .catch(() => ({}));
    envDefaultsCache = promise;
  }
  return envDefaultsCache;
}

export async function getStoredSettings(): Promise<StoredSettings> {
  const stored = await kvGet<StoredSettings>(SETTINGS_KEY);
  if (stored) return { ...defaultSettings(), ...stored };
  const env = await fetchEnvDefaults();
  return { ...defaultSettings(), ...env };
}

export async function saveStoredSettings(input: Partial<StoredSettings>): Promise<StoredSettings> {
  const current = await getStoredSettings();
  const next: StoredSettings = {
    ...current,
    ...input,
    timeoutMs: Math.min(60000, Math.max(2000, Number(input.timeoutMs) || current.timeoutMs || 12000)),
    updatedAt: new Date().toISOString(),
  };
  await kvSet(SETTINGS_KEY, next);
  return next;
}

/** پیکربندی نهایی استعلام (تنظیمات ذخیره‌شدهٔ مرورگر) */
export async function resolveProviderConfig(): Promise<ProviderConfig> {
  const settings = await getStoredSettings();
  return {
    providerMode: settings.providerMode,
    apiBaseUrl: settings.apiBaseUrl,
    apiKey: settings.apiKey,
    proxyUrl: settings.proxyUrl,
    httpMethod: settings.httpMethod,
    amountUnit: settings.amountUnit,
    timeoutMs: settings.timeoutMs,
  };
}

function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 6) return "••••••";
  return `${key.slice(0, 3)}••••${key.slice(-3)}`;
}

/** DTO تنظیمات برای فرم تنظیمات */
export async function getSettingsDTO(): Promise<SettingsDTO> {
  const settings = await getStoredSettings();
  return {
    providerMode: settings.providerMode,
    apiBaseUrl: settings.apiBaseUrl,
    proxyUrl: settings.proxyUrl,
    httpMethod: settings.httpMethod,
    amountUnit: settings.amountUnit,
    timeoutMs: settings.timeoutMs,
    hasApiKey: Boolean(settings.apiKey),
    apiKeyHint: maskApiKey(settings.apiKey),
    updatedAt: settings.updatedAt,
    envConfigured: false,
  };
}

export type SettingsInput = {
  providerMode?: string;
  apiBaseUrl?: string;
  apiKey?: string;
  proxyUrl?: string;
  clearApiKey?: boolean;
  httpMethod?: string;
  amountUnit?: string;
  timeoutMs?: number;
};

/** ذخیره تنظیمات در پایگاه‌داده محلی مرورگر */
export async function saveSettingsDTO(input: SettingsInput): Promise<SettingsDTO> {
  if (input.apiBaseUrl && !/^https?:\/\//i.test(String(input.apiBaseUrl).trim())) {
    throw new Error("آدرس سرویس باید با http:// یا https:// شروع شود.");
  }
  const current = await getStoredSettings();
  const mode: ProviderMode =
    input.providerMode === "demo" ? "demo" : input.providerMode === "live" ? "live" : input.providerMode === "public" ? "public" : current.providerMode;
  const next = await saveStoredSettings({
    providerMode: mode,
    apiBaseUrl: (input.apiBaseUrl ?? current.apiBaseUrl).trim(),
    proxyUrl: (input.proxyUrl ?? current.proxyUrl).trim(),
    httpMethod: input.httpMethod === "GET" ? "GET" : input.httpMethod === "POST" ? "POST" : current.httpMethod,
    amountUnit: input.amountUnit === "rial" ? "rial" : input.amountUnit === "toman" ? "toman" : current.amountUnit,
    timeoutMs: input.timeoutMs,
    apiKey: input.clearApiKey ? "" : input.apiKey?.trim() || current.apiKey,
  });
  if (next.providerMode === "live" && next.apiBaseUrl) {
    try {
      new URL(next.apiBaseUrl);
    } catch {
      throw new Error("آدرس سرویس معتبر نیست.");
    }
  }
  return getSettingsDTO();
}

/* ------------------------------------------------------------------ */
/* حساب برق من (توکن در مرورگر ذخیره می‌شود)                            */
/* ------------------------------------------------------------------ */

export async function getAccount(): Promise<StoredAccount | null> {
  const account = await kvGet<StoredAccount>(ACCOUNT_KEY);
  if (!account?.token) return null;
  if (account.tokenExpiresAt && new Date(account.tokenExpiresAt).getTime() < Date.now()) return null;
  return account;
}

export async function saveAccount(account: StoredAccount): Promise<void> {
  await kvSet(ACCOUNT_KEY, account);
}

export async function clearAccount(): Promise<void> {
  await kvDelete(ACCOUNT_KEY);
  await kvDelete(BILLS_KEY);
}

export async function getBillsCache(): Promise<CachedBill[]> {
  const cached = await kvGet<CachedBill[]>(BILLS_KEY);
  return Array.isArray(cached) ? cached : [];
}

export async function saveBillsCache(bills: CachedBill[]): Promise<void> {
  await kvSet(BILLS_KEY, bills);
}

/** وضعیت حساب برای نمایش در تنظیمات — کاملاً از دادهٔ محلی */
export async function getProviderStatus(): Promise<ProviderStatus> {
  const account = await getAccount();
  const bills = await getBillsCache();
  const settings = await getStoredSettings();
  return {
    connected: Boolean(account?.token),
    mobile: account?.mobile ?? "",
    displayName: `${account?.firstName ?? ""} ${account?.lastName ?? ""}`.trim(),
    nationalCode: account?.nationalCode ?? "",
    connectedAt: account?.connectedAt ?? null,
    tokenExpiresAt: account?.tokenExpiresAt ?? null,
    lastSyncAt: account?.lastSyncAt ?? null,
    baseUrl: settings.apiBaseUrl || "https://uiapi2.saapa.ir",
    billCount: bills.length,
    bills: bills.map((bill) => ({
      billIdentifier: bill.billIdentifier,
      serialNumber: bill.serialNumber ?? "",
      title: bill.title ?? "",
      debtToman: Math.round((bill.debtRial ?? 0) / 10),
      isPaid: Boolean(bill.isPaid),
      companyTitle: bill.companyTitle ?? "",
      city: bill.city ?? "",
      customerName: bill.customerName ?? "",
    })),
  };
}

/* ------------------------------------------------------------------ */
/* موتور fallback: سرور (خارج از ایران) ← استعلام مستقیم از مرورگر       */
/*                                                                      */
/* سرویس برق من درخواست سرورهای خارج از ایران را با فیلتر جغرافیایی      */
/* مسدود می‌کند (۴۰۳ آروان‌کلاد). در این حالت همان درخواست مستقیماً از    */
/* مرورگر کاربر (با IP ایران) تکرار می‌شود. اگر موفق شود، برای سرعت      */
/* بیشتر در درخواست‌های بعدی «preferDirect» به‌خاطر سپرده می‌شود.          */
/* ------------------------------------------------------------------ */

type FlaggedError = Error & { geoBlocked?: boolean; corsBlocked?: boolean };

type ProviderErrorData = { error?: string; geoBlocked?: boolean; corsBlocked?: boolean };

function flagsOf(error: unknown): { geoBlocked?: boolean; corsBlocked?: boolean } {
  if (error instanceof ProviderError) return { geoBlocked: error.geoBlocked, corsBlocked: error.corsBlocked };
  const flagged = error as FlaggedError | null;
  return { geoBlocked: Boolean(flagged?.geoBlocked), corsBlocked: Boolean(flagged?.corsBlocked) };
}

function isTransportFailure(error: unknown): boolean {
  const flags = flagsOf(error);
  return Boolean(flags.geoBlocked || flags.corsBlocked);
}

/** تبدیل پاسخ خطای API سرور (با پرچم) به خطای قابل تشخیص در مسیر fallback */
function flaggedFromData(data: ProviderErrorData): FlaggedError {
  const error = new Error(data.error ?? "درخواست ناموفق بود.") as FlaggedError;
  error.geoBlocked = Boolean(data.geoBlocked);
  error.corsBlocked = Boolean(data.corsBlocked);
  return error;
}

async function rememberDirectMode(context?: QuickLookupContext): Promise<void> {
  /* در استعلام گروهی وضعیت در حافظهٔ مشترک همان گروه به‌روز می‌شود تا بقیهٔ
     استعلام‌ها بی‌درنگ از مسیر سریع بروند و منتظر نوشتن در IndexedDB نمانند */
  if (context) context.preferDirect = true;
  try {
    await saveStoredSettings({ preferDirect: true });
  } catch {
    // فقط بهینه‌سازی است؛ اگر ذخیره نشد هم رفتار درست می‌ماند
  }
}

/* ------------------------------------------------------------------ *
 * تشخیص «توکن نامعتبر است» (۵۶۱ پیشخوان / منقضی برق من) — به‌جای بی‌صدا
 * شدن، نوار «اتصال دوباره» در داشبورد نمایش داده می‌شود.
 * ------------------------------------------------------------------ */

const ACCOUNT_RECONNECT_KEY = "account-needs-reconnect";
const TOKEN_INVALID_PATTERN = /توکن نامعتبر|منقضی یا نامعتبر|نشست حساب برق من منقضی/;

export async function getAccountNeedsReconnect(): Promise<boolean> {
  try {
    return Boolean(await kvGet<boolean>(ACCOUNT_RECONNECT_KEY));
  } catch {
    return false;
  }
}

async function markAccountNeedsReconnect(): Promise<void> {
  try {
    await kvSet(ACCOUNT_RECONNECT_KEY, true);
  } catch {
    /* فقط نمایش است */
  }
}

function noteTokenInvalid(error: unknown): void {
  const message = error instanceof Error ? error.message : "";
  if (TOKEN_INVALID_PATTERN.test(message)) void markAccountNeedsReconnect();
}

/** مکث بین ارسال درخواست‌ها — برای کنترل بار روی سرویس در استعلام گروهی بزرگ */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function combineFailures(serverError: unknown, directError: unknown): string {
  const serverFlags = flagsOf(serverError);
  const directFlags = flagsOf(directError);
  const serverMessage = serverError instanceof Error && serverError.message ? serverError.message : "خطای مسیر سرور";
  const directMessage = directError instanceof Error && directError.message ? directError.message : "خطای مسیر مرورگر";

  if (directFlags.geoBlocked) {
    return `استعلام از هر دو مسیر ناموفق بود و مرورگر شما هم از خارج از ایران به سرویس برق من وصل شده است (احتمالاً VPN روشن است). VPN را خاموش کنید و دوباره تلاش کنید. جزئیات — سرور: ${serverMessage}`;
  }
  if (directFlags.corsBlocked) {
    return `استعلام از مسیر سرور ناموفق بود (${serverMessage}) و اتصال مستقیم مرورگر هم برقرار نشد (${directMessage}). اگر VPN خارج از ایران روشن است آن را خاموش کنید؛ در غیر این صورت در تنظیمات، «آدرس سرویس» یا «پروکسی خروجی» را به یک واسط داخل ایران تنظیم کنید.`;
  }
  return `${serverMessage} — تلاش مستقیم مرورگر هم ناموفق بود: ${directMessage}`;
}

/** استعلام مستقیم از مرورگر — همان منطق مسیر سرور (guest/live)، بدون هیچ API واسط */
async function directLookup(
  identifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
  account: StoredAccount | null,
  billsCache: CachedBill[],
  context?: QuickLookupContext,
): Promise<LookupResponse> {
  const normalized = normalizeIdentifier(identifier);
  let billIdentifier = normalized;
  let billListItem:
    | { bill_identifier?: string; bill_title?: string; debt?: number; is_paid?: boolean; co_code_title?: string }
    | undefined;

  if (identifierType === "meter") {
    let cached = billsCache.find((bill) => bill.serialNumber && bill.serialNumber === normalized);
    if (!cached && context?.billsRefresh) {
      /* یک همگام‌سازی فهرست قبض در جریان است — به‌جای تکرار سنگین، صبر و دوباره جستجو */
      await context.billsRefresh.catch(() => undefined);
      cached = billsCache.find((bill) => bill.serialNumber && bill.serialNumber === normalized);
    }
    if (!cached) {
      if (!account?.token) {
        throw new Error(
          "استعلام بدون اتصال فقط با «شناسه قبض» (۱۳ رقم) انجام می‌شود. برای شماره بدنه، شناسه قبض را از روی قبض کاغذی یا پیامک بردارید (تهران: ارسال «۳*شماره بدنه» به ۵۰۰۰۴۰۱۲۱ — سراسر کشور: ۱۵۲۱) یا در تنظیمات حساب برق من را متصل کنید.",
        );
      }
      /* در استعلام گروهی همهٔ استعلام‌های هم‌زمان از یک همگام‌سازی مشترک استفاده
         می‌کنند — برای ۳۰۰ کنتور شماره‌بدنه‌ای فقط یک بار فهرست قبض خوانده می‌شود */
      const refresh = (async (): Promise<void> => {
        const fetched = await fetchBillsDirect(account.token, config.apiBaseUrl, config.timeoutMs);
        const merged = [...billsCache];
        for (const bill of fetched.bills) {
          const id = String(bill.bill_identifier ?? "").trim();
          if (!id || merged.some((row) => row.billIdentifier === id)) continue;
          merged.push({
            billIdentifier: id,
            serialNumber: null,
            title: bill.bill_title ?? null,
            debtRial: Math.round(bill.debt ?? 0),
            isPaid: Boolean(bill.is_paid),
            companyTitle: bill.co_code_title ?? null,
            city: null,
            customerName: null,
            marketType: null,
            lastSeenAt: new Date().toISOString(),
          });
        }
        await saveBillsCache(merged);
        /* کش بالارفته در همان آرایهٔ به‌اشتراک‌گذاشته‌شده به‌روزرسانی می‌شود
           تا استعلام‌های بعدیِ همان گروه دوباره فهرست قبض را نخوانند */
        billsCache.length = 0;
        billsCache.push(...merged);
      })();
      if (context) context.billsRefresh = refresh;
      await refresh;
      const found = billsCache.find((bill) => bill.serialNumber && bill.serialNumber === normalized);
      if (!found) {
        throw new Error(
          `شماره بدنه ${normalized} در قبوض حساب برق من شما پیدا نشد. شناسه قبض همان کنتور را وارد کنید یا قبوض حساب را همگام‌سازی کنید.`,
        );
      }
      billIdentifier = found.billIdentifier;
      billListItem = {
        bill_identifier: found.billIdentifier,
        bill_title: found.title ?? undefined,
        debt: found.debtRial,
        is_paid: found.isPaid,
        co_code_title: found.companyTitle ?? undefined,
      };
    } else {
      billIdentifier = cached.billIdentifier;
      billListItem = {
        bill_identifier: cached.billIdentifier,
        bill_title: cached.title ?? undefined,
        debt: cached.debtRial,
        is_paid: cached.isPaid,
        co_code_title: cached.companyTitle ?? undefined,
      };
    }
  } else {
    const cached = billsCache.find((bill) => bill.billIdentifier === normalized);
    if (cached) {
      billListItem = {
        bill_identifier: cached.billIdentifier,
        bill_title: cached.title ?? undefined,
        debt: cached.debtRial,
        is_paid: cached.isPaid,
        co_code_title: cached.companyTitle ?? undefined,
      };
    }
  }

  const powerBill = await fetchPowerBillDirect(
    billIdentifier,
    account?.token ?? undefined,
    config.apiBaseUrl,
    config.timeoutMs,
  );
  return {
    snapshot: mapSaapaBillToSnapshot({
      billIdentifier,
      powerBill,
      billListItem,
      identifierType,
      identifier: normalized,
    }),
    providerMode: config.providerMode,
    existingMeterId: null,
    identifier: normalized,
    identifierType,
  };
}

/* ------------------------------------------------------------------ */
/* استعلام از سرویس برق من (سرور ← در صورت فیلتر جغرافیایی مرورگر)       */
/* ------------------------------------------------------------------ */

export type LookupResponse = {
  snapshot: import("@/lib/types").MeterSnapshot;
  providerMode: ProviderMode;
  existingMeterId: number | null;
  identifier: string;
  identifierType: IdentifierType;
  /** داده از مسیر جایگزین (پیشخوان ساپا) است و بدهی/مهلت ندارد */
  degraded?: boolean;
  notice?: string | null;
};

/** کانتکست اختیاری استعلام — در استعلام گروهی یک‌بار بالاکشیده می‌شود تا از خواندن تکراری IndexedDB پرهیز شود */
export type QuickLookupContext = {
  config?: ProviderConfig;
  account?: StoredAccount | null;
  billsCache?: CachedBill[];
  /** «مسیر مستقیم به‌خاطر سپرده‌شده» — با نخستین موفقیت مسیر مستقیم فعال می‌شود تا
      بقیهٔ استعلام‌های همان گروه منتظر زنجیرهٔ کند مسیر سرور نمانند */
  preferDirect?: boolean;
  /** همگام‌سازی مشترک فهرست قبض — استعلام‌های هم‌زمانِ شماره بدنه از یک Promise استفاده می‌کنند */
  billsRefresh?: Promise<void>;
};

/** اگر در مسابقهٔ دو مسیر، سرور با دادهٔ جزئی (پیشخوان) زودتر جواب داد،
 *  تا این مدت فرصت می‌دهیم پاسخ کامل مسیر مستقیم برسد — دادهٔ جزئی بدهی و مهلت پرداخت ندارد */
const GRACE_FOR_FULL_RESULT_MS = 3000;

export async function quickLookup(
  identifier: string,
  identifierType: IdentifierType,
  context?: QuickLookupContext,
): Promise<LookupResponse> {
  const config = context?.config ?? (await resolveProviderConfig());
  const account = context && context.account !== undefined ? context.account : await getAccount();
  const billsCache = context?.billsCache ?? (await getBillsCache());
  const preferDirect = context?.preferDirect ?? (await getStoredSettings()).preferDirect;
  const normalized = normalizeIdentifier(identifier);

  const serverLookup = async (): Promise<LookupResponse> => {
    const data = await requestJson<LookupResponse & ProviderErrorData>({
      path: "/api/lookup",
      method: "POST",
      body: {
        identifier,
        identifierType,
        config,
        token: account?.token ?? null,
        /* برای شماره بدنه فقط قبض‌هایی که همان شمارهٔ بدنه را دارند فرستاده می‌شود —
           مستقل از اندازهٔ کش (۳۰۰ قبض و بیشتر)؛ سبک و بدون سقف */
        billsCache:
          identifierType === "meter"
            ? billsCache.filter((bill) => bill.serialNumber === normalized)
            : [],
      },
      getFallback: `/api/lookup?identifier=${encodeURIComponent(identifier)}&type=${identifierType}`,
    });
    if (data?.error) throw flaggedFromData(data);
    return data as LookupResponse;
  };

  if (config.providerMode === "demo") return serverLookup();

  const directLookupCall = () =>
    directLookup(identifier, identifierType, config, account, billsCache, context);

  if (preferDirect) {
    try {
      return await directLookupCall();
    } catch (directError) {
      if (!isTransportFailure(directError)) throw directError;
      return await serverLookup();
    }
  }

  /* مسیر سریع هنوز یاد گرفته نشده — هر دو مسیر هم‌زمان می‌روند و سریع‌ترین پاسخ برنده است.
     اگر مسیر مستقیم برنده شود، برای استعلام‌های بعدی به‌خاطر سپرده می‌شود تا دیگر منتظر
     زنجیرهٔ کند سرور (تلاش مستقیم + استخر رله) نمانیم. */
  const taggedServer = serverLookup().then((result) => ({ result, via: "server" as const }));
  const taggedDirect = directLookupCall().then((result) => ({ result, via: "direct" as const }));
  try {
    const winner = await Promise.any([taggedServer, taggedDirect]);
    if (winner.via === "direct") {
      void rememberDirectMode(context);
      return winner.result;
    }
    if (winner.result.degraded) {
      /* سرور با دادهٔ جزئی برنده شده — تا ۳ ثانیه منتظر پاسخ کاملِ مسیر مستقیم می‌مانیم؛
         در استعلام گروهی ۳۰۰ تایی این کار از ثبت بدهی صفر جلوگیری می‌کند */
      const fullWinner = await Promise.race([
        taggedDirect.catch(() => null),
        sleep(GRACE_FOR_FULL_RESULT_MS).then(() => null),
      ]);
      if (fullWinner) {
        void rememberDirectMode(context);
        return fullWinner.result;
      }
    }
    return winner.result;
  } catch (error) {
    if (error instanceof AggregateError) {
      const [serverError, directError] = error.errors as unknown[];
      noteTokenInvalid(serverError);
      noteTokenInvalid(directError);
      throw new Error(combineFailures(serverError, directError));
    }
    noteTokenInvalid(error);
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* عملیات کنتورها — همه روی پایگاه‌داده محلی مرورگر                     */
/* ------------------------------------------------------------------ */

export async function fetchMeterList(): Promise<{
  meters: MeterDTO[];
  summary: MetersSummary;
  providerMode: ProviderMode;
  accountConnected: boolean;
}> {
  await ensureSeedMeters();
  const rows = await getAllMeterRows();
  const settings = await getStoredSettings();
  const account = await getAccount();
  /* خواندن هم‌زمان همهٔ استعلام‌ها — برای ۳۰۰ کنتور به‌جای ۳۰۰ خواندن پشت‌سرهم */
  const readings = await Promise.all(
    rows.map((row) => getLatestReadingRow(row.id).catch(() => undefined)),
  );
  const meters = rows.map((row, index) => toMeterDTO(row, readings[index]));
  return {
    meters,
    summary: buildSummary(meters),
    providerMode: settings.providerMode,
    accountConnected: Boolean(account),
  };
}

export async function getMeterById(id: number): Promise<MeterDTO | null> {
  const row = await getMeterRow(id);
  if (!row) return null;
  const reading = await getLatestReadingRow(id);
  return toMeterDTO(row, reading);
}

export async function getMeterHistory(id: number, limit = 20): Promise<ReadingDTO[]> {
  const rows = await getReadingRowsForMeter(id, limit);
  return rows.map(toReadingDTO);
}

/* ------------------------------------------------------------------ */
/* کنتورهای پایهٔ کاربر — یک‌بار در نخستین باز شدن داشبورد ثبت می‌شوند      */
/* ------------------------------------------------------------------ */

const SEED_METERS_FLAG = "seed-meters-applied";

/** کنتورهای واقعی کاربر با نام‌هایی که خودش مشخص کرده — شناسهٔ تکراری فقط یک ردیف می‌سازد */
const SEED_METERS: { identifier: string; label: string; groupName: string }[] = [
  { identifier: "6666854206222", label: "کمپ بی سی - ساختمان اداری تعمیرگاه", groupName: "کمپ بی سی" },
  { identifier: "6666815106229", label: "کمپ دیلم ذرت خشک کنی", groupName: "کمپ دیلم" },
  { identifier: "66668154062222", label: "باغ 1", groupName: "باغ" },
  { identifier: "6666816506220", label: "کمپ دیلم تعمیرگاه / دیلم", groupName: "کمپ دیلم" },
];

async function ensureSeedMeters(): Promise<void> {
  try {
    const applied = await kvGet<boolean>(SEED_METERS_FLAG);
    if (applied) return;
    for (const seed of SEED_METERS) {
      /* شناسهٔ موجود (از قبض‌های حساب) فقط نام‌گذاری می‌شود؛ تکراری ساخته نمی‌شود */
      await upsertMeterRow({
        identifier: seed.identifier,
        identifierType: "bill",
        label: seed.label,
        groupName: seed.groupName,
      });
    }
    await kvSet(SEED_METERS_FLAG, true);
  } catch {
    /* ثبت کنتورهای پایه نباید مانع نمایش فهرست شود */
  }
}

/* ------------------------------------------------------------------ */
/* خلاصهٔ مصرف — سابقهٔ دوره‌های قبل از قبوض حساب برق من + تاریخچهٔ محلی  */
/* ------------------------------------------------------------------ */

const HISTORY_FETCH_CONCURRENCY = 8;
/** تا هر چند دورهٔ قبلی که در فهرست قبوض حساب برق من موجود باشد خوانده می‌شود */
const HISTORY_FETCH_CAP = 120;
/** سابقهٔ استعلام‌های محلی که با دادهٔ برق من ادغام می‌شود */
const LOCAL_HISTORY_LIMIT = 200;

export type ConsumptionHistoryResult = {
  points: ConsumptionPoint[];
  fetchedBills: number;
  acceptedBills: number;
};

type HistoryFetchOptions = { onProgress?: (done: number, total: number) => void };

/* ------------------------------------------------------------------ *
 * کش جزئیات قبض‌های دوره‌های قبل — IndexedDB                           *
 * قبض پرداخت‌شده هرگز تغییر نمی‌کند → برای همیشه کش می‌شود؛ بدهیِ      *
 * پرداخت‌نشده تا ۶ ساعت. نتیجه: باز کردن دوبارهٔ ریز مصرف هر شناسه     *
 * فوری است و فقط قبض‌های ناشناخته از شبکه خوانده می‌شوند.              *
 * ------------------------------------------------------------------ */

type BillDetail = {
  billId: string;
  period: string;
  consumptionKwh: number;
  /** مبلغ قابل پرداخت همان دوره (تومان) */
  amountToman: number;
  paid: boolean;
  /** جمع شمارنده‌های کنتور هنگام قرائت این قبض (بدون ضریب) */
  registers: number;
  readDateIso: string | null;
  demandKw: number | null;
  fetchedAt: string;
};

const BILL_DETAILS_KEY = "bill-details";
const UNPAID_DETAIL_TTL_MS = 6 * 60 * 60 * 1000;

async function getBillDetails(): Promise<Record<string, BillDetail>> {
  const stored = await kvGet<Record<string, BillDetail>>(BILL_DETAILS_KEY);
  return stored && typeof stored === "object" ? stored : {};
}

async function saveBillDetails(details: Record<string, BillDetail>): Promise<void> {
  try {
    await kvSet(BILL_DETAILS_KEY, details);
  } catch {
    /* کش جزئیات فقط بهینه‌سازی است */
  }
}

function detailFresh(detail: BillDetail | undefined): boolean {
  if (!detail) return false;
  if (detail.paid) return true; /* قبض پرداخت‌شده قطعی و تغییرناپذیر است */
  return Date.now() - new Date(detail.fetchedAt).getTime() < UNPAID_DETAIL_TTL_MS;
}

function detailFromSnapshot(billId: string, snapshot: import("@/lib/types").MeterSnapshot): BillDetail {
  const grossToman = Math.round(Number(snapshot.raw?.gross_amount_rial ?? 0) / 10);
  return {
    billId,
    period: snapshot.periodLabel || "دوره جاری",
    consumptionKwh: Math.max(0, Math.round(snapshot.consumptionKwh ?? 0)),
    amountToman: pickPositiveNumber(snapshot.debtAmount, snapshot.paidAmount, grossToman),
    paid: snapshot.billStatus === "paid",
    registers: Math.max(0, Math.round(snapshot.readingCurrent ?? 0)),
    readDateIso: snapshot.lastReadingAt ?? null,
    demandKw: typeof snapshot.demandKw === "number" && snapshot.demandKw > 0 ? snapshot.demandKw : null,
    fetchedAt: new Date().toISOString(),
  };
}

async function buildHistoryContext(): Promise<QuickLookupContext> {
  return {
    config: await resolveProviderConfig(),
    account: await getAccount(),
    billsCache: await getBillsCache(),
    preferDirect: (await getStoredSettings()).preferDirect,
  };
}

/**
 * هستهٔ مشترک ریز مصرف: قبض‌های دوره‌های قبلِ همان اشتراک (۷ رقم اول شناسهٔ قبض
 * در همهٔ دوره‌ها مشترک است) از فهرست قبوض حساب برق من پیدا و جزئیات هرکدام
 * خوانده می‌شود؛ نتیجه در کش جزئیات ذخیره می‌شود تا دفعهٔ بعد فوری باشد.
 *
 * مهم: قبضی که مبلغش نیامده حذف نمی‌شود و قبضی که مصرفش نیامده هم حذف نمی‌شود —
 * هر مقداری که در دسترس باشد نمایش داده می‌شود؛ مصرفِ نیامده از اختلاف شمارندهٔ
 * دو قرائت متوالی × ضریب کنتور محاسبه می‌شود.
 *
 * ترتیب: اول جزئیات «شناسهٔ خود کاربر» خوانده می‌شود تا شماره بدنهٔ آن معلوم شود؛
 * بعد قبض‌های هم‌پیشوند فقط اگر شمارهٔ بدنه‌شان همان بود خوانده می‌شوند — چند
 * کنتور این کاربر پیشوند مشترک دارند (کمپ دیلم / باغ) و نباید با هم قاطی شوند.
 */
async function collectHistoryCore(
  billId: string,
  meterNumber: string,
  context: QuickLookupContext,
  options: HistoryFetchOptions = {},
): Promise<ConsumptionHistoryResult & { readDateOfBill: Map<string, string>; liveDays: number | null; factor: number }> {
  const subscriptionKey = subscriptionKeyOf(billId);
  const cache = context.billsCache ?? [];
  const detailsCache = await getBillDetails();

  let effectiveMeterNumber = meterNumber;
  const learnSerial = (snapshot: import("@/lib/types").MeterSnapshot, id: string, isTarget: boolean): boolean => {
    const serial = (snapshot.meterNumber ?? "").trim();
    const index = cache.findIndex((bill) => bill.billIdentifier === id);
    if (serial && index >= 0 && cache[index].serialNumber !== serial) {
      cache[index] = { ...cache[index], serialNumber: serial };
    }
    if (isTarget && serial && !effectiveMeterNumber) effectiveMeterNumber = serial;
    if (serial && effectiveMeterNumber && serial !== effectiveMeterNumber) {
      /* این قبض متعلق به کنتور دیگری است — دیگر برای این کنتور پرسیده نشود */
      return false;
    }
    return true;
  };

  /* ۱) قبض خود شناسه — همیشه تازه خوانده می‌شود اگر در کش معتبر نیست */
  if (!detailFresh(detailsCache[billId])) {
    try {
      const lookup = await quickLookup(billId, "bill", context);
      if (learnSerial(lookup.snapshot, billId, true)) {
        detailsCache[billId] = detailFromSnapshot(billId, lookup.snapshot);
      }
    } catch (error) {
      noteTokenInvalid(error);
      /* ادامه با دادهٔ کش — یا بدون شماره بدنه */
    }
  }

  /* ۲) قبض‌های هم‌پیشوند همان اشتراک در کش قبوض — با فیلتر شماره بدنهٔ معلوم‌شده */
  const seen = new Set<string>([billId]);
  const siblings: string[] = [];
  for (const bill of cache) {
    if (subscriptionKeyOf(bill.billIdentifier) !== subscriptionKey) continue;
    if (seen.has(bill.billIdentifier)) continue;
    if (effectiveMeterNumber && bill.serialNumber && bill.serialNumber !== effectiveMeterNumber) continue;
    seen.add(bill.billIdentifier);
    siblings.push(bill.billIdentifier);
  }

  const pending = siblings.filter((id) => !detailFresh(detailsCache[id]));
  const targets = pending.slice(0, HISTORY_FETCH_CAP);

  let done = 0;
  for (let i = 0; i < targets.length; i += HISTORY_FETCH_CONCURRENCY) {
    const wave = targets.slice(i, i + HISTORY_FETCH_CONCURRENCY);
    await Promise.all(
      wave.map(async (id) => {
        try {
          const lookup = await quickLookup(id, "bill", context);
          /* شماره بدنهٔ یادگرفته‌شده — قبض کنتورهای دیگر فیلتر و کش به‌روز می‌شود */
          if (!learnSerial(lookup.snapshot, id, false)) return;
          /* پاسخ جزئی (پیشخوان بدون مبلغ) برای قبض‌های دورهٔ قبل معنایی ندارد —
             قرائت زندهٔ «همین لحظه» را می‌دهد نه قرائت آن دوره */
          if (lookup.degraded) return;
          detailsCache[id] = detailFromSnapshot(id, lookup.snapshot);
        } catch (error) {
          noteTokenInvalid(error);
          /* قبض‌های ناموفق دفعهٔ بعد دوباره امتحان می‌شوند */
        }
      }),
    );
    done += wave.length;
    options.onProgress?.(done, targets.length);
  }

  await saveBillsCache(cache);
  await saveBillDetails(detailsCache);

  /* همهٔ جزئیات موجود (کش + تازه‌ها) — مرتب بر اساس تاریخ قرائت */
  const allIds = [billId, ...siblings];
  const details = allIds
    .map((id) => detailsCache[id])
    .filter((detail): detail is BillDetail => Boolean(detail?.period))
    .sort((a, b) => {
      const timeA = a.readDateIso ? new Date(a.readDateIso).getTime() : Number.MAX_SAFE_INTEGER;
      const timeB = b.readDateIso ? new Date(b.readDateIso).getTime() : Number.MAX_SAFE_INTEGER;
      return timeA - timeB;
    });

  /* ضریب کنتور از قرائت زندهٔ پیشخوان — برای محاسبهٔ مصرف از اختلاف شمارنده‌ها */
  const live = await fetchLiveReadingByBillId(billId).catch(() => null);
  const factor = live?.adjustmentFactor && live.adjustmentFactor > 0 ? live.adjustmentFactor : 1;
  const readDateOfBill = new Map<string, string>();

  const points: ConsumptionPoint[] = details.map((detail, index) => {
    if (detail.readDateIso) readDateOfBill.set(detail.billId, detail.readDateIso);
    let consumption = detail.consumptionKwh;
    if (consumption <= 0) {
      /* سرویس مصرف را نداده — اختلاف شمارندهٔ این قرائت با قرائت قبلی × ضریب کنتور */
      const previous = index > 0 ? details[index - 1] : null;
      if (previous && detail.registers > 0 && previous.registers > 0) {
        const delta = detail.registers - previous.registers;
        if (delta > 0) consumption = Math.round(delta * factor);
      }
    }
    return {
      period: detail.period,
      consumptionKwh: consumption,
      amount: detail.amountToman,
      paid: detail.paid,
      billId: detail.billId,
      ...(detail.registers > 0 ? { registers: detail.registers } : {}),
      ...(detail.demandKw ? { demandKw: detail.demandKw } : {}),
    };
  });

  return {
    points,
    fetchedBills: allIds.length,
    /* «قبض معتبر» = قبضی که دست‌کم مصرف یا مبلغ واقعی دارد — قبض‌های بی‌داده
       (مثل پاسخ بدون مصرف و بدون مبلغ) شمرده نمی‌شوند و در جدول هم نمایش داده نمی‌شوند */
    acceptedBills: points.filter((point) => point.consumptionKwh > 0 || point.amount > 0).length,
    readDateOfBill,
    liveDays: live?.days ?? null,
    factor,
  };
}

/** مرتب‌سازی نقاط ریز مصرف بر اساس دورهٔ شمسی (قدیمی‌ترین → جدیدترین) */
function sortHistoryPoints(points: ConsumptionPoint[]): ConsumptionPoint[] {
  return [...points].sort((a, b) => {
    const keyA = jalaliPeriodSortKey(a.period);
    const keyB = jalaliPeriodSortKey(b.period);
    if (keyA < keyB) return -1;
    if (keyA > keyB) return 1;
    return 0;
  });
}

/**
 * محاسبهٔ مصرف دوره‌هایی که سرویس مصرفشان را نداده — از اختلاف شمارندهٔ هر
 * قرائت با قرائت پیشین × ضریب کنتور. روی نقاط مرتب‌شدهٔ قدیمی‌ترین → جدیدترین
 * اجرا می‌شود؛ هم جزئیات برق من و هم استعلام‌های محلی پیشخوان (که فقط شمارنده
 * می‌دهند) را پوشش می‌دهد — با هر استعلام تازهٔ کاربر، نمودار ریز مصرف واقعاً
 * پر می‌شود.
 */
function computeRegisterDeltas(points: ConsumptionPoint[], factor: number): void {
  if (points.length < 2) return;
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (point.consumptionKwh > 0) continue;
    const registers = point.registers ?? 0;
    if (registers <= 0) continue;
    /* نزدیک‌ترین قرائت پیشین با شمارندهٔ معتبر — حتی اگر دورهٔ آن در نقاط مصرف صفر باشد */
    for (let prevIndex = index - 1; prevIndex >= 0; prevIndex -= 1) {
      const previousRegisters = points[prevIndex].registers ?? 0;
      if (previousRegisters > 0) {
        const delta = registers - previousRegisters;
        if (delta > 0) point.consumptionKwh = Math.round(delta * Math.max(0, factor || 1) * 10) / 10;
        break;
      }
    }
  }
}

/** ادغام سابقهٔ استعلام‌های محلی یک کنتور در نقاط ریز مصرف — دادهٔ برق من معتبرتر است */
function mergeReadingRows(
  merged: Map<string, ConsumptionPoint>,
  rows: {
    periodLabel: string | null;
    consumptionKwh: number;
    debtAmount: number;
    paidAmount: number;
    billStatus?: string;
    billId?: string | null;
    readingCurrent?: number | null;
  }[],
): void {
  for (const row of rows) {
    if (!row.periodLabel) continue;
    const consumption = Math.max(0, Math.round(row.consumptionKwh ?? 0));
    const amount = pickPositiveNumber(row.debtAmount, row.paidAmount);
    const registers = Math.max(0, Math.round(Number(row.readingCurrent ?? 0)));
    /* قبضی که فقط مبلغش یا فقط شمارنده‌اش معلوم است هم باید دیده شود —
       «قیمت باید نمایش داده شود» + شمارندهٔ محلی مبنای محاسبهٔ مصرف از اختلاف قرائت‌هاست */
    if (consumption <= 0 && amount <= 0 && registers <= 0) continue;
    const sortKey = jalaliPeriodSortKey(row.periodLabel);
    if (merged.has(sortKey)) continue;
    /* مبلغ قابل پرداخت همین دوره: بدهی اگر بدهکار است، وگرنه مبلغ پرداخت‌شده */
    merged.set(sortKey, {
      period: row.periodLabel,
      consumptionKwh: consumption,
      amount,
      paid: row.billStatus === "paid",
      ...(row.billId ? { billId: row.billId } : {}),
      ...(registers > 0 ? { registers } : {}),
    });
  }
}

/**
 * ریز مصرف یک کنتور ثبت‌شده:
 * ۱) قبض‌های دوره‌های قبلِ همان اشتراک از فهرست قبوض حساب برق من خوانده می‌شود؛
 * ۲) با تاریخچهٔ محلی استعلام‌های قبلی ادغام و بر اساس دورهٔ شمسی مرتب می‌شود؛
 * ۳) نتیجه در آخرین استعلام ذخیره می‌شود تا نمودار و جدول ریز مصرف بعداً
 *    بدون اتصال هم نمایش داده شود.
 */
export async function fetchConsumptionHistory(
  meterId: number,
  options: HistoryFetchOptions = {},
): Promise<ConsumptionHistoryResult> {
  const dto = await getMeterById(meterId);
  const reading = dto?.reading ?? null;
  const billId = (reading?.billId ?? "").trim();
  if (!/^\d{8,}$/.test(billId)) {
    throw new Error("برای دریافت ریز مصرف ابتدا یک استعلام موفق برای این کنتور انجام دهید (شناسه قبض لازم است).");
  }
  const meterNumber = (reading?.meterNumber ?? "").trim();

  const core = await collectHistoryCore(billId, meterNumber, await buildHistoryContext(), options);

  /* ادغام با تاریخچهٔ محلی استعلام‌های قبلی */
  const merged = new Map<string, ConsumptionPoint>();
  for (const point of core.points) {
    merged.set(jalaliPeriodSortKey(point.period), point);
  }
  mergeReadingRows(merged, await getMeterHistory(meterId, LOCAL_HISTORY_LIMIT));
  /* آخرین استعلام ذخیره‌شدهٔ همین کنتور (نتیجهٔ قبلی خودِ کاربر) بر هر نقطهٔ هم‌دورهٔ
     قبض‌های دیگر مقدم است — دورهٔ جاری باید همیشه با دادهٔ خودش نمایش داده شود */
  if (reading?.periodLabel) {
    const currentKey = jalaliPeriodSortKey(reading.periodLabel);
    const existing = merged.get(currentKey);
    const storedHasData =
      (reading.consumptionKwh ?? 0) > 0 || (reading.debtAmount ?? 0) > 0 || (reading.paidAmount ?? 0) > 0;
    if (storedHasData && existing && existing.billId !== billId) {
      merged.set(currentKey, {
        period: reading.periodLabel,
        consumptionKwh: Math.max(0, Math.round(reading.consumptionKwh ?? 0)),
        amount: pickPositiveNumber(reading.debtAmount, reading.paidAmount),
        paid: reading.billStatus === "paid",
        ...(billId ? { billId } : {}),
        ...(reading.readingCurrent > 0 ? { registers: Math.round(reading.readingCurrent) } : {}),
      });
    }
  }
  const points = sortHistoryPoints([...merged.values()]);
  /* مصرف دوره‌های بدون سرویس — از اختلاف شمارنده‌ها (جزئیات برق من + استعلام‌های محلی) */
  computeRegisterDeltas(points, core.factor);
  /* دوره‌های بی‌داده واقعی (مصرف و مبلغ هر دو نامعلوم) نمایش داده نمی‌شوند */
  const displayPoints = points.filter((point) => point.consumptionKwh > 0 || point.amount > 0);

  /* تعداد روز هر دوره = فاصلهٔ تاریخ قرائت آن دوره تا قرائت دورهٔ قبلی */
  attachPeriodDays(displayPoints, core.readDateOfBill);

  /* تعداد روز دورهٔ جاری از قرائت زندهٔ پیشخوان (بدون توکن، سریع) */
  if (core.liveDays && displayPoints.length) {
    const currentKey = jalaliPeriodSortKey(reading?.periodLabel ?? "");
    const currentPoint = displayPoints.find((point) => jalaliPeriodSortKey(point.period) === currentKey);
    if (currentPoint && !currentPoint.days) currentPoint.days = core.liveDays;
  }

  /* ذخیرهٔ ریز مصرف در آخرین استعلام برای نمایش آفلاین بعدی */
  const latest = await getLatestReadingRow(meterId);
  if (latest && displayPoints.length) {
    await putReadingRow({ ...latest, history: displayPoints });
  }

  return { points: displayPoints, fetchedBills: core.fetchedBills, acceptedBills: core.acceptedBills };
}

/**
 * ریز مصرف فقط با «شناسه قبض» — بدون نیاز به کنتور ثبت‌شده.
 * مبنای «وارد هر شناسه شدم، تا هر چند دورهٔ قبلی امکان‌پذیر را ببینم»:
 * همهٔ قبض‌های دوره‌های قبلِ همان اشتراک در فهرست قبوض حساب برق من خوانده می‌شود.
 */
export async function fetchConsumptionHistoryByBill(
  billIdentifier: string,
  options: HistoryFetchOptions & { currentPoint?: ConsumptionPoint } = {},
): Promise<ConsumptionHistoryResult> {
  const billId = normalizeIdentifier(billIdentifier);
  if (!/^\d{8,}$/.test(billId)) {
    throw new Error("شناسه قبض معتبر نیست — ریز مصرف با شناسهٔ ۸ رقم به بالا قابل دریافت است.");
  }

  const core = await collectHistoryCore(billId, "", await buildHistoryContext(), options);

  const merged = new Map<string, ConsumptionPoint>();
  for (const point of core.points) {
    merged.set(jalaliPeriodSortKey(point.period), point);
  }
  /* اگر همین شناسه قبلاً به‌عنوان کنتور ثبت شده، سابقهٔ محلی آن هم اضافه می‌شود */
  const meterRow = await findMeterRowByIdentifier(billId).catch(() => null);
  if (meterRow?.id) {
    const rows = await getMeterHistory(meterRow.id, LOCAL_HISTORY_LIMIT).catch(() => [] as ReadingRow[]);
    mergeReadingRows(merged, rows);
  }
  /* دورهٔ جاری (نتیجهٔ استعلام تازهٔ همین شناسه) هم در ریز مصرف دیده می‌شود —
     حتی اگر فقط شمارندهٔ آن معلوم باشد؛ مصرفش بعداً از اختلاف شمارنده‌ها محاسبه می‌شود.
     اگر قبض هم‌دورهٔ دیگری آن کلید را گرفته، نتیجهٔ تازهٔ خودِ شناسه بر آن مقدم است */
  const currentPointData =
    options.currentPoint &&
    (options.currentPoint.consumptionKwh > 0 || options.currentPoint.amount > 0 || (options.currentPoint.registers ?? 0) > 0)
      ? options.currentPoint
      : null;
  if (currentPointData) {
    const key = jalaliPeriodSortKey(currentPointData.period);
    const existing = merged.get(key);
    if (!existing || (existing.billId !== billId && (currentPointData.consumptionKwh > 0 || currentPointData.amount > 0))) {
      merged.set(key, { ...currentPointData, billId: currentPointData.billId || billId });
    }
  }

  const points = sortHistoryPoints([...merged.values()]);
  /* مصرف دوره‌های بدون سرویس — از اختلاف شمارنده‌ها (جزئیات برق من + استعلام‌های محلی) */
  computeRegisterDeltas(points, core.factor);
  /* دوره‌های بی‌داده واقعی نمایش داده نمی‌شوند */
  const displayPoints = points.filter((point) => point.consumptionKwh > 0 || point.amount > 0);
  attachPeriodDays(displayPoints, core.readDateOfBill);

  /* تعداد روز دورهٔ جاری از قرائت زندهٔ پیشخوان */
  if (core.liveDays && displayPoints.length) {
    const currentKey = jalaliPeriodSortKey(options.currentPoint?.period ?? "");
    const currentPoint =
      displayPoints.find((point) => jalaliPeriodSortKey(point.period) === currentKey) ?? displayPoints[displayPoints.length - 1];
    if (currentPoint && !currentPoint.days) currentPoint.days = core.liveDays;
  }

  return { points: displayPoints, fetchedBills: core.fetchedBills, acceptedBills: core.acceptedBills };
}

/**
 * قیمت بدون هیچ سرویسی: مبلغ قبض از «شناسه پرداخت» روی خود قبض (کاغذی یا
 * پیامکی) رمزگشایی می‌شود — استاندارد ملی قبوض، مبلغ را داخل شناسه پرداخت
 * جاسازی کرده و هر دو رقم کنترل آن با شناسه قبض اعتبارسنجی می‌شود؛ پس عدد
 * اشتباه ممکن نیست. این مسیر کاملاً آفلاین است — نه برق من، نه پیشخوان،
 * نه اتصال حساب؛ فقط شناسه پرداخت همان قبض لازم است.
 *
 * مبلغ رمزگشایی‌شده در کش جزئیات همان شناسه قبض و در آخرین استعلام کنتور
 * ثبت‌شده ذخیره می‌شود تا در کارت مبلغ و ریز مصرف دوره‌ها دیده شود.
 */
export async function applyPaymentIdAmount(
  identifier: string,
  paymentId: string,
): Promise<{ amountRial: number; amountToman: number }> {
  const billId = normalizeIdentifier(identifier);
  if (!/^\d{8,}$/.test(billId)) {
    throw new Error("اول با شناسه قبض استعلام بگیرید، بعد شناسه پرداخت همان قبض را وارد کنید.");
  }
  const pay = toEnglishDigits(paymentId).replace(/[^0-9]/g, "");
  if (!pay) throw new Error("شناسه پرداخت را وارد کنید.");

  const amountRial = decodeAmountRialFromPaymentId(pay, billId);
  if (amountRial <= 0) {
    throw new Error(
      "شناسه پرداخت با شناسه قبض سازگار نیست (رقم کنترل درست نیست) — هر دو شناسه را از روی همان قبض با دقت وارد کنید.",
    );
  }
  const amountToman = Math.max(0, Math.round(amountRial / 10));

  /* ۱) کش جزئیات قبض — ریز مصرف و کارت مبلغ بلافاصله از آن می‌خوانند */
  const detailsCache = await getBillDetails();
  const existing = detailsCache[billId];
  detailsCache[billId] = {
    billId,
    period: existing?.period ?? "دوره جاری",
    consumptionKwh: existing?.consumptionKwh ?? 0,
    amountToman,
    paid: existing?.paid ?? false,
    registers: existing?.registers ?? 0,
    readDateIso: existing?.readDateIso ?? null,
    demandKw: existing?.demandKw ?? null,
    fetchedAt: new Date().toISOString(),
  };
  await saveBillDetails(detailsCache);

  /* ۲) آخرین استعلام کنتور ثبت‌شدهٔ همین شناسه — کارت مبلغ صفحهٔ کنتور هم پر می‌شود */
  const meterRow = await findMeterRowByIdentifier(billId).catch(() => null);
  if (meterRow?.id) {
    const latest = await getLatestReadingRow(meterRow.id).catch(() => undefined);
    if (latest && (latest.debtAmount ?? 0) <= 0) {
      await putReadingRow({
        ...latest,
        debtAmount: amountToman,
        billStatus: latest.billStatus === "paid" ? "paid" : "unpaid",
        paymentId: pay,
      });
    } else if (latest && !latest.paymentId) {
      await putReadingRow({ ...latest, paymentId: pay });
    }
  }

  return { amountRial, amountToman };
}

/* ------------------------------------------------------------------ */
/* قرائت زندهٔ کنتور از پیشخوان ساپا — بدون توکن، بدون فیلتر جغرافیایی   */
/* ------------------------------------------------------------------ */

/** قرائت زندهٔ یک کنتور (شمارنده‌ها، تاریخ قرائت، ضریب و روز دورهٔ جاری) */
export async function fetchLiveReading(meterId: number): Promise<LiveReadingDTO> {
  const dto = await getMeterById(meterId);
  const billId = (dto?.reading?.billId ?? "").trim();
  const identifier = dto?.identifier ?? "";
  const candidate = /^\d{8,}$/.test(billId)
    ? billId
    : dto?.identifierType === "bill" && /^\d{8,}$/.test(identifier)
      ? identifier
      : "";
  if (!candidate) {
    throw new Error("برای قرائت زنده ابتدا یک استعلام موفق انجام دهید (شناسه قبض لازم است).");
  }
  return fetchLiveReadingByBillId(candidate);
}

async function fetchLiveReadingByBillId(billIdentifier: string): Promise<LiveReadingDTO> {
  const config = await resolveProviderConfig();
  const data = await requestJson<{ live?: LiveReadingDTO; error?: string }>({
    path: "/api/live",
    method: "POST",
    body: { billIdentifier, config },
    getFallback: `/api/live?billIdentifier=${encodeURIComponent(billIdentifier)}`,
  });
  if (data?.error) throw new Error(data.error);
  if (!data?.live) throw new Error("قرائت زنده از پیشخوان ساپا دریافت نشد.");
  return data.live;
}

/** قرائت زنده فقط با شناسه قبض — برای «مصرف زنده» در استعلام سریع، بدون کنتور ثبت‌شده */
export async function fetchLiveReadingForIdentifier(billIdentifier: string): Promise<LiveReadingDTO> {
  const billId = normalizeIdentifier(billIdentifier);
  if (!/^\d{8,}$/.test(billId)) {
    throw new Error("برای قرائت زنده، شناسه قبض معتبر لازم است.");
  }
  return fetchLiveReadingByBillId(billId);
}

/** یافتن کنتور ثبت‌شده با شناسه — برای اتصال نتیجهٔ استعلام سریع به ریز مصرف ذخیره‌شده */
export async function findMeterDTOByIdentifier(identifier: string): Promise<MeterDTO | null> {
  const normalized = normalizeIdentifier(identifier);
  if (!normalized) return null;
  const row = await findMeterRowByIdentifier(normalized).catch(() => null);
  if (!row) return null;
  const reading = await getLatestReadingRow(row.id).catch(() => undefined);
  return toMeterDTO(row, reading);
}

export type UpsertMeterInput = {
  identifier: string;
  identifierType?: IdentifierType;
  label?: string | null;
  groupName?: string | null;
};

export async function upsertMeterRow(input: UpsertMeterInput): Promise<{ meter: MeterRow; created: boolean }> {
  const existing = await findMeterRowByIdentifier(input.identifier);
  const now = new Date().toISOString();
  if (existing) {
    const updated: MeterRow = {
      ...existing,
      label: input.label ?? existing.label,
      groupName: input.groupName ?? existing.groupName,
      identifierType: input.identifierType ?? existing.identifierType,
      updatedAt: now,
    };
    await putMeterRow(updated);
    return { meter: updated, created: false };
  }
  const row: Omit<MeterRow, "id"> = {
    identifier: input.identifier,
    identifierType: input.identifierType === "bill" ? "bill" : "meter",
    label: input.label ?? null,
    groupName: input.groupName ?? null,
    status: "pending",
    lastError: null,
    lastFetchedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const id = await putMeterRow(row);
  return { meter: { ...row, id }, created: true };
}

export async function updateMeter(
  id: number,
  patch: { label?: string | null; groupName?: string | null; identifierType?: IdentifierType },
): Promise<MeterDTO | null> {
  const row = await getMeterRow(id);
  if (!row) return null;
  const updated: MeterRow = {
    ...row,
    ...(patch.label !== undefined ? { label: patch.label } : {}),
    ...(patch.groupName !== undefined ? { groupName: patch.groupName } : {}),
    ...(patch.identifierType !== undefined ? { identifierType: patch.identifierType } : {}),
    updatedAt: new Date().toISOString(),
  };
  await putMeterRow(updated);
  return getMeterById(id);
}

export async function deleteMeters(ids: number[]): Promise<number> {
  if (!ids.length) return 0;
  const existing = await getAllMeterRows();
  const known = ids.filter((id) => existing.some((row) => row.id === id));
  await deleteMeterRows(known);
  return known.length;
}

async function saveSnapshot(meterId: number, snapshot: import("@/lib/types").MeterSnapshot): Promise<void> {
  const row = await getMeterRow(meterId);
  if (!row) return;
  const now = new Date().toISOString();
  /* سابقهٔ ریز مصرف ذخیره‌شده هنگام استعلام مجدد پاک نمی‌شود */
  const previousReading = await getLatestReadingRow(meterId);
  /* دادهٔ جزئی (پیشخوان ساپا) بدهی، مهلت پرداخت و مصرف دوره ندارد — اگر روی
     استعلام قبلی نوشته شود، بدهی واقعی صفر نمایش داده می‌شود؛ پس مقادیر واقعیِ
     قبلی حفظ می‌شوند و فقط فیلدهای واقعیِ تازه جایگزین می‌شوند */
  const degraded = Boolean(snapshot.degraded);
  const keepNumber = (previous: number | null | undefined, value: number): number =>
    degraded ? Math.max(0, Math.round(previous ?? 0)) : Math.max(0, Math.round(value ?? 0));
  const keepText = (snapshotValue: string | null | undefined, previous: string | null | undefined): string | null => {
    if (!degraded) return snapshotValue || previous || null;
    const next = (snapshotValue ?? "").trim();
    if (next && next !== "—") return next;
    return previous ?? null;
  };
  /* استعلام تازه‌ای که مبلغ را برنگردانده (بدهی صفر روی قبض بدهکار) نباید مبلغ واقعیِ
     قبلاً دریافت‌شده را از بین ببرد — فقط قبض پرداخت‌شده اجازهٔ صفر کردن بدهی را دارد */
  const freshDebt = Math.max(0, Math.round(snapshot.debtAmount ?? 0));
  const debtAmount =
    !degraded && freshDebt === 0 && previousReading && previousReading.debtAmount > 0 && snapshot.billStatus !== "paid"
      ? previousReading.debtAmount
      : keepNumber(previousReading?.debtAmount, snapshot.debtAmount);
  const reading: Omit<ReadingRow, "id"> = {
    meterId,
    meterNumber: keepText(snapshot.meterNumber || null, previousReading?.meterNumber),
    billId: snapshot.billId || previousReading?.billId || null,
    paymentId: keepText(snapshot.paymentId || null, previousReading?.paymentId),
    companyName: keepText(snapshot.companyName || null, previousReading?.companyName),
    customerName: keepText(snapshot.customerName || null, previousReading?.customerName),
    customerCode: keepText(snapshot.customerCode || null, previousReading?.customerCode),
    address: keepText(snapshot.address || null, previousReading?.address),
    city: keepText(snapshot.city || null, previousReading?.city),
    province: keepText(snapshot.province || null, previousReading?.province),
    tariffType: keepText(snapshot.tariffType || null, previousReading?.tariffType),
    phase: keepText(snapshot.phase || null, previousReading?.phase),
    debtAmount,
    paidAmount: keepNumber(previousReading?.paidAmount, snapshot.paidAmount),
    consumptionKwh: keepNumber(previousReading?.consumptionKwh, snapshot.consumptionKwh),
    previousConsumptionKwh: keepNumber(previousReading?.previousConsumptionKwh, snapshot.previousConsumptionKwh),
    readingCurrent: Math.max(0, Math.round(snapshot.readingCurrent ?? 0)),
    readingPrevious: keepNumber(previousReading?.readingPrevious, snapshot.readingPrevious),
    demandKw: degraded
      ? (previousReading?.demandKw ?? null)
      : (typeof snapshot.demandKw === "number" && snapshot.demandKw > 0 ? snapshot.demandKw : null),
    periodLabel: degraded
      ? (previousReading?.periodLabel ?? snapshot.periodLabel ?? null)
      : snapshot.periodLabel || null,
    billStatus: degraded ? (previousReading?.billStatus ?? snapshot.billStatus) : snapshot.billStatus,
    issueDate: degraded ? (previousReading?.issueDate || snapshot.issueDate || null) : snapshot.issueDate || null,
    dueDate: degraded ? (previousReading?.dueDate || snapshot.dueDate || null) : snapshot.dueDate || null,
    lastReadingAt: degraded
      ? (snapshot.lastReadingAt ?? previousReading?.lastReadingAt ?? null)
      : snapshot.lastReadingAt || null,
    lastPaymentAt: degraded ? (previousReading?.lastPaymentAt ?? null) : snapshot.lastPaymentAt ?? null,
    history:
      Array.isArray(snapshot.history) && snapshot.history.length
        ? snapshot.history
        : (previousReading?.history ?? []),
    source: snapshot.source,
    fetchedAt: now,
  };
  await putReadingRow(reading);
  await putMeterRow({
    ...row,
    status: "ok",
    lastError: null,
    lastFetchedAt: now,
    updatedAt: now,
  });
}

/* ------------------------------------------------------------------ */
/* استعلام گروهی — آماده برای ۳۰۰ قبض و بیشتر                            */
/*                                                                      */
/* ۱) استخر کارگرِ همیشه‌پُر (بدون انتظار موجی برای کندترین استعلام)؛      */
/* ۲) کانتکست مشترک: پیکربندی/حساب/کش قبض یک‌بار خوانده می‌شود و وضعیت     */
/*    «مسیر مستقیم» هم در حافظهٔ گروه به‌روز می‌شود؛                      */
/* ۳) کنترل بار روی سرویس برق من: با موج خطاهای پیاپی، بین ارسال‌ها        */
/*    تأخیر تدریجی اضافه و با بازگشت موفقیت‌ها کم می‌شود؛                 */
/* ۴) تلاش مجدد خودکار برای موارد ناموفق (خطاهای گذرا) با هم‌زمانی کمتر؛  */
/* ۵) شماره بدنهٔ یادگرفته‌شدهٔ هر استعلام موفق در کش قبوض نوشته می‌شود    */
/*    تا استعلام‌های بعدی با شماره بدنه هم سریع پاسخ بگیرند.              */
/* ------------------------------------------------------------------ */

const REFRESH_CONCURRENCY = 16;
const RETRY_CONCURRENCY = 8;
/** پرش کوچک تصادفی بین ارسال درخواست‌ها تا ۱۶ اتصال هم‌زمان دقیقاً با هم شروع نشوند */
const DISPATCH_JITTER_MS = 40;
/** پس از این تعداد خطای پیاپی، تأخیر تدریجی بین ارسال‌ها فعال می‌شود */
const PACE_TRIGGER_FAILURES = 4;
const PACE_START_MS = 250;
const PACE_MAX_MS = 1500;
/** با هر موفقیت، اندکی از تأخیر کنترل بار کم می‌شود */
const PACE_DECAY_MS = 120;
const RETRY_BASE_DELAY_MS = 400;

/** خطاهای قطعی که تلاش مجدد نتیجه‌ای ندارد */
function isPermanentFailure(message: string): boolean {
  return /پیدا نشد|شناسه قبض|متصل نیست|متصل شوید|نامعتبر|وارد کنید/.test(message);
}

/** استعلام گروهی: برای هر کنتور از API بی‌حالت استعلام می‌شود و نتیجه در مرورگر ذخیره می‌شود */
export async function refreshMetersByIds(
  ids: number[],
  options: { onProgress?: (done: number, total: number, phase?: RefreshPhase) => void } = {},
): Promise<RefreshItemResult[]> {
  const all = await getAllMeterRows();
  const targets = ids.length ? all.filter((row) => ids.includes(row.id)) : all;
  if (!targets.length) return [];

  /* پیکربندی، حساب و کش قبض یک‌بار برای کل گروه خوانده می‌شود — نه برای هر قبض */
  const context: QuickLookupContext = {
    config: await resolveProviderConfig(),
    account: await getAccount(),
    billsCache: await getBillsCache(),
    preferDirect: (await getStoredSettings()).preferDirect,
  };

  /* شماره بدنه‌های یادگرفته‌شده در طول گروه — یک‌بار در پایان ذخیره می‌شوند */
  let cacheDirty = false;

  const results: (RefreshItemResult | undefined)[] = new Array(targets.length);
  let done = 0;
  let cursor = 0;
  let paceDelayMs = 0;
  let consecutiveFailures = 0;

  const runOne = async (index: number, phase: RefreshPhase): Promise<void> => {
    const meter = targets[index];
    if (!meter) return; /* محافظ اضافی — نباید رخ دهد */
    const retried = phase === "retry";
    try {
      const lookup = await quickLookup(
        meter.identifier,
        meter.identifierType === "bill" ? "bill" : "meter",
        context,
      );
      await saveSnapshot(meter.id, lookup.snapshot);
      /* یادگیری شماره بدنه — استعلام بعدیِ شماره‌بدنه‌ای بدون خواندن فهرست قبض جواب می‌گیرد */
      const serial = (lookup.snapshot.meterNumber ?? "").trim();
      const billId = (lookup.snapshot.billId ?? "").trim();
      const cache = context.billsCache;
      if (serial && billId && cache) {
        const cacheIndex = cache.findIndex((bill) => bill.billIdentifier === billId);
        if (cacheIndex >= 0 && cache[cacheIndex].serialNumber !== serial) {
          cache[cacheIndex] = { ...cache[cacheIndex], serialNumber: serial };
          cacheDirty = true;
        }
      }
      results[index] = { id: meter.id, identifier: meter.identifier, ok: true, retried };
      consecutiveFailures = 0;
      paceDelayMs = Math.max(0, paceDelayMs - PACE_DECAY_MS);
    } catch (error) {
      const message = error instanceof Error ? error.message : "خطای نامشخص در استعلام";
      noteTokenInvalid(error);
      results[index] = { id: meter.id, identifier: meter.identifier, ok: false, error: message, retried };
      consecutiveFailures += 1;
      /* موج خطای پیاپی = فشار بیش از حد روی سرویس یا قطعی شبکه — بار را موقتاً کم می‌کنیم */
      if (consecutiveFailures >= PACE_TRIGGER_FAILURES) {
        paceDelayMs = Math.min(PACE_MAX_MS, paceDelayMs > 0 ? paceDelayMs * 2 : PACE_START_MS);
      }
      /* ثبت وضعیت خطا روی کنتور — هر خطای پایگاه‌داده این‌جا نباید کل گروه را بشکند */
      try {
        const row = await getMeterRow(meter.id);
        if (row) {
          await putMeterRow({
            ...row,
            status: "error",
            lastError: message.slice(0, 500),
            lastFetchedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      } catch {
        /* نتیجهٔ همین مورد از قبل در results ثبت شده است */
      }
    } finally {
      done += 1;
      options.onProgress?.(done, targets.length, phase);
    }
  };

  /* دورهٔ اصلی — هم‌زمانی کامل
     نکته: شاخص باید «هم‌زمان» (بدون await بین شرط و رزرو) گرفته شود؛ اگر بعد از
     مکث خوانده شود، کارگرهای دیگر شاخص را جلو برده‌اند و یکی از کارگرها در انتهای
     صف به شاخص ناموجود می‌رسد و کل استعلام گروهی می‌شکند (باگ مقیاس ۳۰۰ قبض). */
  const workers = Array.from(
    { length: Math.min(REFRESH_CONCURRENCY, targets.length) },
    async () => {
      while (cursor < targets.length) {
        const index = cursor;
        cursor += 1; /* رزرو فوری، پیش از هر await */
        await sleep(paceDelayMs > 0 ? paceDelayMs * (0.5 + Math.random()) : Math.random() * DISPATCH_JITTER_MS);
        await runOne(index, "lookup");
      }
    },
  );
  await Promise.all(workers);

  /* تلاش مجدد خودکار موارد ناموفق — فقط خطاهای گذرا؛ خطاهای قطعی کنار گذاشته می‌شوند */
  const retryIndexes: number[] = [];
  for (let index = 0; index < targets.length; index += 1) {
    const result = results[index];
    if (result && !result.ok && result.error && !isPermanentFailure(result.error)) retryIndexes.push(index);
  }

  if (retryIndexes.length) {
    let retryCursor = 0;
    const retryWorkers = Array.from(
      { length: Math.min(RETRY_CONCURRENCY, retryIndexes.length) },
      async () => {
        while (retryCursor < retryIndexes.length) {
          const index = retryIndexes[retryCursor];
          retryCursor += 1; /* رزرو فوری، پیش از هر await */
          await sleep(RETRY_BASE_DELAY_MS * (0.5 + Math.random()) + paceDelayMs);
          await runOne(index, "retry");
        }
      },
    );
    await Promise.all(retryWorkers);
  }

  if (cacheDirty && context.billsCache) {
    try {
      await saveBillsCache(context.billsCache);
    } catch {
      /* فقط بهینه‌سازی است */
    }
  }

  return results.filter((result): result is RefreshItemResult => Boolean(result));
}

export type AddMeterResult = { meter: MeterDTO; warning?: string };

export async function addMeterAndFetch(input: UpsertMeterInput): Promise<AddMeterResult> {
  const { meter: row, created } = await upsertMeterRow(input);
  const results = await refreshMetersByIds([row.id]);
  const dto = await getMeterById(row.id);
  if (!dto) throw new Error("ثبت کنتور ناموفق بود.");
  const failure = results.find((result) => !result.ok);
  if (failure) {
    return {
      meter: dto,
      warning: created
        ? "کنتور اضافه شد اما استعلام اولیه ناموفق بود؛ بعداً دوباره تلاش کنید."
        : undefined,
    };
  }
  return { meter: dto };
}

export type ManualReadingInput = {
  debtAmount?: number | string;
  consumptionKwh?: number | string;
  periodLabel?: string;
  billStatus?: "paid" | "unpaid" | "overdue";
  note?: string;
};

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  const cleaned = String(value ?? "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[,\s]/g, "")
    .replace(/[^\d-]/g, "");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

/** ثبت دستی بدهی/مصرف برای زمانی که سرویس برق من در دسترس نیست */
export async function saveManualReading(meterId: number, body: ManualReadingInput): Promise<MeterDTO> {
  const row = await getMeterRow(meterId);
  if (!row) throw new Error("کنتور پیدا نشد.");
  const debtAmount = Math.max(0, toNumber(body.debtAmount));
  const consumptionKwh = Math.max(0, toNumber(body.consumptionKwh));
  if (debtAmount === 0 && consumptionKwh === 0) {
    throw new Error("حداقل یکی از مقادیر بدهی یا مصرف را وارد کنید.");
  }
  const previous = await getLatestReadingRow(meterId);
  const now = new Date().toISOString();
  const reading: Omit<ReadingRow, "id"> = {
    meterId,
    meterNumber: previous?.meterNumber || (row.identifierType === "meter" ? row.identifier : null),
    billId: previous?.billId || (row.identifierType === "bill" ? row.identifier : null),
    paymentId: previous?.paymentId ?? null,
    customerName: previous?.customerName || row.label || null,
    address: previous?.address ?? null,
    city: previous?.city ?? null,
    province: previous?.province ?? null,
    companyName: previous?.companyName ?? null,
    customerCode: previous?.customerCode ?? null,
    tariffType: previous?.tariffType ?? null,
    phase: previous?.phase ?? null,
    debtAmount,
    paidAmount: previous?.paidAmount ?? 0,
    consumptionKwh,
    previousConsumptionKwh: previous?.consumptionKwh ?? 0,
    readingCurrent: previous?.readingCurrent ?? 0,
    readingPrevious: previous?.readingPrevious ?? 0,
    periodLabel: body.periodLabel?.trim()?.slice(0, 60) || previous?.periodLabel || "ثبت دستی",
    billStatus: body.billStatus ?? (debtAmount > 0 ? "unpaid" : "paid"),
    issueDate: previous?.issueDate ?? null,
    dueDate: previous?.dueDate ?? null,
    lastReadingAt: now,
    lastPaymentAt: previous?.lastPaymentAt ?? null,
    history: previous?.history ?? [],
    source: "manual",
    fetchedAt: now,
  };
  await putReadingRow(reading);
  await putMeterRow({
    ...row,
    status: "ok",
    lastError: null,
    lastFetchedAt: now,
    updatedAt: now,
  });
  const dto = await getMeterById(meterId);
  if (!dto) throw new Error("کنتور پیدا نشد.");
  return dto;
}

/* ------------------------------------------------------------------ */
/* بارگذاری اکسل — ذخیره در مرورگر (خود فایل قبلاً در مرورگر parse می‌شود) */
/* ------------------------------------------------------------------ */

export async function importMeters(input: {
  rows: { identifier: string; identifierType?: IdentifierType; label?: string | null; groupName?: string | null }[];
  fileName?: string;
  autoRefresh?: boolean;
}): Promise<ImportResponse> {
  const { validateIdentifier } = await import("@/lib/format");
  const invalidRows: { row: number; identifier: string; reason: string }[] = [];
  const seen = new Set<string>();
  let duplicateInFile = 0;
  const valid: UpsertMeterInput[] = [];

  input.rows.forEach((row, index) => {
    const validation = validateIdentifier(row.identifier);
    if (!validation.ok) {
      invalidRows.push({ row: index + 1, identifier: String(row.identifier ?? ""), reason: validation.error });
      return;
    }
    if (seen.has(validation.value)) {
      duplicateInFile += 1;
      return;
    }
    seen.add(validation.value);
    valid.push({
      identifier: validation.value,
      identifierType: row.identifierType === "bill" ? "bill" : "meter",
      label: row.label?.trim() ? row.label.trim().slice(0, 160) : null,
      groupName: row.groupName?.trim() ? row.groupName.trim().slice(0, 120) : null,
    });
  });

  const existing = await getAllMeterRows();
  const existingIdentifiers = new Set(existing.map((row) => row.identifier));
  let duplicates = duplicateInFile;
  const createdIds: number[] = [];

  for (const row of valid) {
    if (existingIdentifiers.has(row.identifier)) {
      duplicates += 1;
      continue;
    }
    const { meter, created } = await upsertMeterRow(row);
    if (created) createdIds.push(meter.id);
    else duplicates += 1;
  }

  if (input.autoRefresh && createdIds.length) {
    await refreshMetersByIds(createdIds);
  }

  return {
    total: input.rows.length,
    inserted: createdIds.length,
    duplicate: duplicates,
    invalid: invalidRows.length,
    invalidRows: invalidRows.slice(0, 30),
    batchId: null,
    createdMeterIds: createdIds,
  };
}

/* ------------------------------------------------------------------ */
/* اتصال حساب برق من (OTP) — توکن فقط در همین مرورگر                    */
/* ------------------------------------------------------------------ */

export type OtpVerifyResult = { billCount: number; displayName: string };

type SaapaBillsPayload = {
  bill_identifier?: string;
  bill_title?: string;
  debt?: number;
  is_paid?: boolean;
  co_code_title?: string;
}[];

type SaapaUserPayload = { first_name?: string; last_name?: string; national_code?: string; mobile_number?: string };

async function persistVerifiedAccount(
  mobile: string,
  token: string,
  user: SaapaUserPayload | undefined,
  bills: SaapaBillsPayload,
): Promise<OtpVerifyResult> {
  const now = new Date();
  await kvSet(ACCOUNT_RECONNECT_KEY, false);
  await saveAccount({
    mobile,
    token,
    tokenExpiresAt: new Date(now.getTime() + 184 * 24 * 60 * 60 * 1000).toISOString(),
    firstName: user?.first_name ?? null,
    lastName: user?.last_name ?? null,
    nationalCode: user?.national_code ?? null,
    connectedAt: now.toISOString(),
    lastSyncAt: now.toISOString(),
  });
  await saveBillsCache(
    bills
      .map((bill) => ({
        billIdentifier: String(bill.bill_identifier ?? "").trim(),
        serialNumber: null,
        title: bill.bill_title ?? null,
        debtRial: Math.round(bill.debt ?? 0),
        isPaid: Boolean(bill.is_paid),
        companyTitle: bill.co_code_title ?? null,
        city: null,
        customerName: null,
        marketType: null,
        lastSeenAt: now.toISOString(),
      }))
      .filter((bill) => bill.billIdentifier),
  );

  return {
    billCount: bills.length,
    displayName: `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim(),
  };
}

export async function sendOtp(mobile: string): Promise<void> {
  const config = await resolveProviderConfig();

  const serverSend = async (): Promise<void> => {
    const data = await requestJson<{ ok?: boolean; error?: string; hint?: string } & ProviderErrorData>({
      path: "/api/provider/otp",
      method: "POST",
      body: { step: "send", mobile, config },
    });
    if (data?.error) throw flaggedFromData(data);
  };
  const directSend = () => sendOtpCodeDirect(mobile, config.apiBaseUrl, config.timeoutMs);

  if (config.providerMode === "demo") return serverSend();

  if ((await getStoredSettings()).preferDirect) {
    try {
      return await directSend();
    } catch (directError) {
      if (!isTransportFailure(directError)) throw directError;
      return await serverSend();
    }
  }

  try {
    return await serverSend();
  } catch (serverError) {
    if (!flagsOf(serverError).geoBlocked) throw serverError;
    try {
      await directSend();
      void rememberDirectMode();
      return;
    } catch (directError) {
      throw new Error(combineFailures(serverError, directError));
    }
  }
}

export async function verifyOtp(mobile: string, code: string): Promise<OtpVerifyResult> {
  const config = await resolveProviderConfig();

  const serverVerify = async (): Promise<OtpVerifyResult> => {
    const data = await requestJson<{
      ok?: boolean;
      error?: string;
      hint?: string;
      token?: string;
      user?: SaapaUserPayload;
      bills?: SaapaBillsPayload;
    } & ProviderErrorData>({
      path: "/api/provider/otp",
      method: "POST",
      body: { step: "verify", mobile, code, config },
    });
    if (data?.error) throw flaggedFromData(data);
    if (!data?.token) throw new Error("توکن دسترسی از سرویس دریافت نشد.");
    return persistVerifiedAccount(mobile, data.token, data.user, Array.isArray(data.bills) ? data.bills : []);
  };

  const directVerify = async (): Promise<OtpVerifyResult> => {
    const { token } = await verifyOtpCodeDirect(mobile, code, config.apiBaseUrl, config.timeoutMs);
    const { bills, user } = await fetchBillsDirect(token, config.apiBaseUrl, config.timeoutMs);
    return persistVerifiedAccount(mobile, token, user, bills);
  };

  if (config.providerMode === "demo") return serverVerify();

  if ((await getStoredSettings()).preferDirect) {
    try {
      return await directVerify();
    } catch (directError) {
      if (!isTransportFailure(directError)) throw directError;
      return await serverVerify();
    }
  }

  try {
    return await serverVerify();
  } catch (serverError) {
    if (!flagsOf(serverError).geoBlocked) throw serverError;
    try {
      const result = await directVerify();
      void rememberDirectMode();
      return result;
    } catch (directError) {
      throw new Error(combineFailures(serverError, directError));
    }
  }
}

/** همگام‌سازی فهرست قبوض حساب — سرور ← در صورت فیلتر جغرافیایی مستقیم از مرورگر */
async function persistSyncedBills(
  bills: SaapaBillsPayload,
  user: SaapaUserPayload | undefined,
  account: StoredAccount,
): Promise<number> {
  const now = new Date().toISOString();
  const cache = await getBillsCache();
  const byIdentifier = new Map(cache.map((bill) => [bill.billIdentifier, bill]));
  for (const bill of bills) {
    const id = String(bill.bill_identifier ?? "").trim();
    if (!id) continue;
    const previous = byIdentifier.get(id);
    byIdentifier.set(id, {
      billIdentifier: id,
      serialNumber: previous?.serialNumber ?? null,
      title: bill.bill_title ?? previous?.title ?? null,
      debtRial: Math.round(bill.debt ?? 0),
      isPaid: Boolean(bill.is_paid),
      companyTitle: bill.co_code_title ?? previous?.companyTitle ?? null,
      city: previous?.city ?? null,
      customerName: previous?.customerName ?? null,
      marketType: previous?.marketType ?? null,
      lastSeenAt: now,
    });
  }
  await saveBillsCache([...byIdentifier.values()]);
  await saveAccount({
    ...account,
    firstName: user?.first_name ?? account.firstName,
    lastName: user?.last_name ?? account.lastName,
    nationalCode: user?.national_code ?? account.nationalCode,
    lastSyncAt: now,
  });
  return bills.length;
}

export async function syncAccountBills(): Promise<number> {
  const account = await getAccount();
  if (!account) throw new Error("حساب برق من متصل نیست. ابتدا در تنظیمات با شماره موبایل وارد شوید.");
  const config = await resolveProviderConfig();

  const serverSync = async (): Promise<number> => {
    const data = await requestJson<{ error?: string; user?: SaapaUserPayload; bills?: SaapaBillsPayload } & ProviderErrorData>({
      path: "/api/provider/bills",
      method: "POST",
      body: { token: account.token, config },
    });
    if (data?.error) throw flaggedFromData(data);
    return persistSyncedBills(Array.isArray(data?.bills) ? data.bills : [], data?.user, account);
  };

  const directSync = async (): Promise<number> => {
    const fetched = await fetchBillsDirect(account.token, config.apiBaseUrl, config.timeoutMs);
    return persistSyncedBills(fetched.bills, fetched.user, account);
  };

  if (config.providerMode === "demo") return serverSync();

  if ((await getStoredSettings()).preferDirect) {
    try {
      return await directSync();
    } catch (directError) {
      if (!isTransportFailure(directError)) throw directError;
      return await serverSync();
    }
  }

  try {
    return await serverSync();
  } catch (serverError) {
    if (!flagsOf(serverError).geoBlocked) throw serverError;
    try {
      const result = await directSync();
      void rememberDirectMode();
      return result;
    } catch (directError) {
      throw new Error(combineFailures(serverError, directError));
    }
  }
}

/** افزودن قبوض واقعی حساب به فهرست پایش (ذخیره در مرورگر) — با اتصال حساب، همهٔ قبض‌ها به‌صورت خودکار اضافه می‌شوند */
export async function importAccountBills(
  options: {
    refresh?: boolean;
    onlyIdentifiers?: string[];
    onProgress?: (done: number, total: number, phase?: RefreshPhase) => void;
  } = {},
): Promise<{ added: number; duplicates: number; totalBills: number }> {
  const bills = await getBillsCache();
  if (!bills.length) throw new Error("هنوز قبضی از حساب شما خوانده نشده است. ابتدا «همگام‌سازی قبوض» را بزنید.");
  const wanted = options.onlyIdentifiers ? new Set(options.onlyIdentifiers) : null;
  const existing = await getAllMeterRows();
  const existingIdentifiers = new Set(existing.map((row) => row.identifier));
  let added = 0;
  let duplicates = 0;
  const createdIds: number[] = [];
  for (const bill of bills) {
    if (wanted && !wanted.has(bill.billIdentifier)) continue;
    if (existingIdentifiers.has(bill.billIdentifier)) {
      duplicates += 1;
      continue;
    }
    const { meter, created } = await upsertMeterRow({
      identifier: bill.billIdentifier,
      identifierType: "bill",
      label: bill.title || bill.customerName || null,
      groupName: bill.companyTitle || null,
    });
    if (created) {
      added += 1;
      createdIds.push(meter.id);
    } else {
      duplicates += 1;
    }
  }
  if (options.refresh !== false && createdIds.length) {
    // استعلام اولیهٔ همهٔ قبض‌های تازه‌افزوده‌شده — بدون سقف تعداد (حتی ۳۰۰ قبض)
    await refreshMetersByIds(createdIds, { onProgress: options.onProgress });
  }
  return { added, duplicates, totalBills: bills.length };
}
