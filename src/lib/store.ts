"use client";

/**
 * لایه منطق نرم‌افزار در سمت مرورگر — جایگزین کامل لایهٔ سروری قبلی.
 *
 * داده‌ها در پایگاه‌داده محلی مرورگر (IndexedDB) ذخیره می‌شوند و فقط عملیات
 * نیازمند شبکهٔ سرور (استعلام از سرویس برق من، OTP، عیب‌یابی) به API بی‌حالت
 * (stateless) فرستاده می‌شوند. هیچ پایگاه‌داده سمت سرور وجود ندارد.
 */

import { requestJson } from "@/lib/api-client";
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
  IdentifierType,
  ImportResponse,
  MeterDTO,
  MetersSummary,
  ProviderConfig,
  ProviderMode,
  ProviderStatus,
  ReadingDTO,
  RefreshItemResult,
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
/* استعلام از سرویس برق من (از راه API بی‌حالت سرور)                    */
/* ------------------------------------------------------------------ */

export type LookupResponse = {
  snapshot: import("@/lib/types").MeterSnapshot;
  providerMode: ProviderMode;
  existingMeterId: number | null;
  identifier: string;
  identifierType: IdentifierType;
};

export async function quickLookup(
  identifier: string,
  identifierType: IdentifierType,
): Promise<LookupResponse> {
  const config = await resolveProviderConfig();
  const account = await getAccount();
  const billsCache = await getBillsCache();
  const data = await requestJson<LookupResponse>({
    path: "/api/lookup",
    method: "POST",
    body: {
      identifier,
      identifierType,
      config,
      token: account?.token ?? null,
      billsCache: billsCache.slice(0, 200),
    },
    getFallback: `/api/lookup?identifier=${encodeURIComponent(identifier)}&type=${identifierType}`,
  });
  if (data?.error) throw new Error(data.error);
  return data as LookupResponse;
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
  const rows = await getAllMeterRows();
  const settings = await getStoredSettings();
  const account = await getAccount();
  const meters: MeterDTO[] = [];
  for (const row of rows) {
    const reading = await getLatestReadingRow(row.id);
    meters.push(toMeterDTO(row, reading));
  }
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
  const reading: Omit<ReadingRow, "id"> = {
    meterId,
    meterNumber: snapshot.meterNumber || null,
    billId: snapshot.billId || null,
    paymentId: snapshot.paymentId || null,
    companyName: snapshot.companyName || null,
    customerName: snapshot.customerName || null,
    customerCode: snapshot.customerCode || null,
    address: snapshot.address || null,
    city: snapshot.city || null,
    province: snapshot.province || null,
    tariffType: snapshot.tariffType || null,
    phase: snapshot.phase || null,
    debtAmount: Math.max(0, Math.round(snapshot.debtAmount ?? 0)),
    paidAmount: Math.max(0, Math.round(snapshot.paidAmount ?? 0)),
    consumptionKwh: Math.max(0, Math.round(snapshot.consumptionKwh ?? 0)),
    previousConsumptionKwh: Math.max(0, Math.round(snapshot.previousConsumptionKwh ?? 0)),
    readingCurrent: Math.max(0, Math.round(snapshot.readingCurrent ?? 0)),
    readingPrevious: Math.max(0, Math.round(snapshot.readingPrevious ?? 0)),
    periodLabel: snapshot.periodLabel || null,
    billStatus: snapshot.billStatus,
    issueDate: snapshot.issueDate || null,
    dueDate: snapshot.dueDate || null,
    lastReadingAt: snapshot.lastReadingAt || null,
    lastPaymentAt: snapshot.lastPaymentAt ?? null,
    history: Array.isArray(snapshot.history) ? snapshot.history : [],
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

const REFRESH_CONCURRENCY = 4;

/** استعلام گروهی: برای هر کنتور از API بی‌حالت استعلام می‌شود و نتیجه در مرورگر ذخیره می‌شود */
export async function refreshMetersByIds(
  ids: number[],
  options: { onProgress?: (done: number, total: number) => void } = {},
): Promise<RefreshItemResult[]> {
  const all = await getAllMeterRows();
  const targets = ids.length ? all.filter((row) => ids.includes(row.id)) : all;
  const results: RefreshItemResult[] = [];
  let done = 0;

  for (let i = 0; i < targets.length; i += REFRESH_CONCURRENCY) {
    const chunk = targets.slice(i, i + REFRESH_CONCURRENCY);
    const chunkResults = await Promise.all(
      chunk.map(async (meter): Promise<RefreshItemResult> => {
        try {
          const lookup = await quickLookup(meter.identifier, meter.identifierType === "bill" ? "bill" : "meter");
          await saveSnapshot(meter.id, lookup.snapshot);
          return { id: meter.id, identifier: meter.identifier, ok: true };
        } catch (error) {
          const message = error instanceof Error ? error.message : "خطای نامشخص در استعلام";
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
          return { id: meter.id, identifier: meter.identifier, ok: false, error: message };
        } finally {
          done += 1;
          options.onProgress?.(done, targets.length);
        }
      }),
    );
    results.push(...chunkResults);
  }

  return results;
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

export async function sendOtp(mobile: string): Promise<void> {
  const config = await resolveProviderConfig();
  const data = await requestJson<{ ok?: boolean; error?: string; hint?: string }>({
    path: "/api/provider/otp",
    method: "POST",
    body: { step: "send", mobile, config },
  });
  if (data?.error) throw new Error(data.error);
}

export async function verifyOtp(mobile: string, code: string): Promise<OtpVerifyResult> {
  const config = await resolveProviderConfig();
  const data = await requestJson<{
    ok?: boolean;
    error?: string;
    hint?: string;
    token?: string;
    user?: { first_name?: string; last_name?: string; national_code?: string; mobile_number?: string };
    bills?: {
      bill_identifier?: string;
      bill_title?: string;
      debt?: number;
      is_paid?: boolean;
      co_code_title?: string;
    }[];
  }>({
    path: "/api/provider/otp",
    method: "POST",
    body: { step: "verify", mobile, code, config },
  });
  if (data?.error) throw new Error(data.error);
  if (!data.token) throw new Error("توکن دسترسی از سرویس دریافت نشد.");

  const now = new Date();
  const bills = Array.isArray(data.bills) ? data.bills : [];
  await saveAccount({
    mobile,
    token: data.token,
    tokenExpiresAt: new Date(now.getTime() + 184 * 24 * 60 * 60 * 1000).toISOString(),
    firstName: data.user?.first_name ?? null,
    lastName: data.user?.last_name ?? null,
    nationalCode: data.user?.national_code ?? null,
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
    displayName: `${data.user?.first_name ?? ""} ${data.user?.last_name ?? ""}`.trim(),
  };
}

/** همگام‌سازی فهرست قبوض حساب (توکن از مرورگر به API بی‌حالت فرستاده می‌شود) */
export async function syncAccountBills(): Promise<number> {
  const account = await getAccount();
  if (!account) throw new Error("حساب برق من متصل نیست. ابتدا در تنظیمات با شماره موبایل وارد شوید.");
  const config = await resolveProviderConfig();
  const data = await requestJson<{
    error?: string;
    user?: { first_name?: string; last_name?: string; national_code?: string };
    bills?: {
      bill_identifier?: string;
      bill_title?: string;
      debt?: number;
      is_paid?: boolean;
      co_code_title?: string;
    }[];
  }>({
    path: "/api/provider/bills",
    method: "POST",
    body: { token: account.token, config },
  });
  if (data?.error) throw new Error(data.error);

  const now = new Date().toISOString();
  const bills = Array.isArray(data.bills) ? data.bills : [];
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
  const merged = [...byIdentifier.values()];
  await saveBillsCache(merged);
  await saveAccount({
    ...account,
    firstName: data.user?.first_name ?? account.firstName,
    lastName: data.user?.last_name ?? account.lastName,
    nationalCode: data.user?.national_code ?? account.nationalCode,
    lastSyncAt: now,
  });
  return bills.length;
}

/** افزودن قبوض واقعی حساب به فهرست پایش (ذخیره در مرورگر) */
export async function importAccountBills(
  options: { refresh?: boolean } = {},
): Promise<{ added: number; duplicates: number; totalBills: number }> {
  const bills = await getBillsCache();
  if (!bills.length) throw new Error("هنوز قبضی از حساب شما خوانده نشده است. ابتدا «همگام‌سازی قبوض» را بزنید.");
  const existing = await getAllMeterRows();
  const existingIdentifiers = new Set(existing.map((row) => row.identifier));
  let added = 0;
  let duplicates = 0;
  const createdIds: number[] = [];
  for (const bill of bills) {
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
    await refreshMetersByIds(createdIds.slice(0, 40));
  }
  return { added, duplicates, totalBills: bills.length };
}
