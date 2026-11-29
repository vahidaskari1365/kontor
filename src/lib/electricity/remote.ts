import "server-only";
import { buildDemoSnapshot } from "@/lib/electricity/demo";
import { ProviderError } from "@/lib/electricity/errors";
import { fetchBills, fetchPowerBill, mapSaapaBillToSnapshot } from "@/lib/electricity/saapa";
import { fetchLastReadData, mapLastReadToSnapshot } from "@/lib/electricity/pishkhan";
import { normalizeIdentifier } from "@/lib/format";
import type { CachedBill, IdentifierType, MeterSnapshot, ProviderConfig } from "@/lib/types";

/**
 * استعلام از سرویس برق من — به‌صورت کاملاً بی‌حالت (stateless).
 *
 * هیچ پایگاه‌داده‌ای در میان نیست: توکن حساب و کش قبوض از مرورگر کاربر در
 * درخواست می‌آید و اگر استعلام فهرست قبوض را فراخوانی کند، نتیجه در پاسخ
 * برگردانده می‌شود تا مرورگر خودش کش را به‌روزرسانی کند.
 */

export type LookupContext = {
  token?: string | null;
  billsCache?: CachedBill[];
};

export type RemoteLookupResult = {
  snapshot: MeterSnapshot;
  /** اگر فهرست قبوض حساب در جریان استعلام خوانده شد، برای به‌روزرسانی کش مرورگر برمی‌گردد */
  refreshedBills?: { bill_identifier?: string; bill_title?: string; debt?: number; is_paid?: boolean; co_code_title?: string }[];
  user?: { first_name?: string; last_name?: string; national_code?: string; mobile_number?: string };
  /** داده از مسیر جایگزین (پیشخوان ساپا) است و بدهی/مهلت ندارد */
  degraded?: boolean;
  notice?: string;
};

function findBySerial(cache: CachedBill[], serial: string): CachedBill | undefined {
  return cache.find((bill) => bill.serialNumber && bill.serialNumber === serial);
}

function toCacheBill(raw: {
  bill_identifier?: string;
  bill_title?: string;
  debt?: number;
  is_paid?: boolean;
  co_code_title?: string;
}): CachedBill | null {
  const id = normalizeIdentifier(String(raw.bill_identifier ?? ""));
  if (!id) return null;
  return {
    billIdentifier: id,
    serialNumber: null,
    title: raw.bill_title ?? null,
    debtRial: Math.round(raw.debt ?? 0),
    isPaid: Boolean(raw.is_paid),
    companyTitle: raw.co_code_title ?? null,
    city: null,
    customerName: null,
    marketType: null,
    lastSeenAt: new Date().toISOString(),
  };
}

/**
 * مسیر جایگزین «پیشخوان ساپا» — وقتی برق من از سرور و رله‌ها در دسترس نیست.
 * قرائت و نام مشترک واقعی می‌دهد؛ بدهی/مهلت ندارد (degraded).
 */
async function pishkhanFallback(
  billIdentifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
): Promise<RemoteLookupResult> {
  const lastRead = await fetchLastReadData(billIdentifier, undefined, config.proxyUrl);
  return {
    snapshot: mapLastReadToSnapshot({ billIdentifier, lastRead, identifierType, identifier: billIdentifier }),
    degraded: true,
  };
}

/** استعلام بدون اتصال (مهمان) — فقط با شناسه قبض یا کش قبوض مرورگر */
async function lookupGuest(
  identifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
  context: LookupContext,
): Promise<RemoteLookupResult> {
  const normalized = normalizeIdentifier(identifier);
  const cache = context.billsCache ?? [];

  if (identifierType === "meter") {
    const cached = findBySerial(cache, normalized);
    if (!cached) {
      // شماره بدنه را پیشخوان هم مستقیم نمی‌شناسد؛ پیام راهنما حفظ می‌شود
      throw new ProviderError(
        `استعلام بدون اتصال فقط با «شناسه قبض» (۱۳ رقم) انجام می‌شود. برای شماره بدنه ${normalized} نمی‌توان بدون احراز هویت شناسه قبض را پیدا کرد؛ شناسه قبض را از روی قبض یا پیامک بردارید (تهران: ارسال «۳*شماره بدنه» به ۵۰۰۰۴۰۱۲۱، سراسر کشور: تماس با ۱۵۲۱) یا در تنظیمات حساب برق من را متصل کنید.`,
      );
    }
    return lookupGuestByBill(
      cached.billIdentifier,
      identifierType,
      config,
      normalized,
      {
        bill_identifier: cached.billIdentifier,
        bill_title: cached.title ?? undefined,
        debt: cached.debtRial,
        is_paid: cached.isPaid,
        co_code_title: cached.companyTitle ?? undefined,
      },
    );
  }

  const cachedListItem = cache.find((bill) => bill.billIdentifier === normalized)
    ? {
        bill_identifier: normalized,
        bill_title: cache.find((bill) => bill.billIdentifier === normalized)?.title ?? undefined,
        debt: cache.find((bill) => bill.billIdentifier === normalized)?.debtRial,
        is_paid: cache.find((bill) => bill.billIdentifier === normalized)?.isPaid,
        co_code_title: cache.find((bill) => bill.billIdentifier === normalized)?.companyTitle ?? undefined,
      }
    : undefined;
  return lookupGuestByBill(normalized, identifierType, config, normalized, cachedListItem);
}

/** استعلام مهمان با شناسه قبض — برق من (رله‌دار) و در شکست، پیشخوان */
async function lookupGuestByBill(
  billIdentifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
  identifier: string,
  cachedListItem?: { bill_identifier?: string; bill_title?: string; debt?: number; is_paid?: boolean; co_code_title?: string },
): Promise<RemoteLookupResult> {
  try {
    const powerBill = await fetchPowerBill(billIdentifier, undefined, config.apiBaseUrl, config.proxyUrl);
    return {
      snapshot: mapSaapaBillToSnapshot({
        billIdentifier,
        powerBill,
        billListItem: cachedListItem,
        identifierType,
        identifier,
      }),
    };
  } catch (error) {
    try {
      return await pishkhanFallback(billIdentifier, identifierType, config);
    } catch {
      throw error;
    }
  }
}

/** استعلام با حساب متصل (توکن از مرورگر کاربر می‌آید) */
async function lookupWithAccount(
  identifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
  context: LookupContext,
): Promise<RemoteLookupResult> {
  const token = context.token ?? "";
  if (!token) return lookupGuest(identifier, identifierType, config, context);

  const cache = [...(context.billsCache ?? [])];
  let refreshedBills: RemoteLookupResult["refreshedBills"];
  let user: RemoteLookupResult["user"];
  const normalized = normalizeIdentifier(identifier);

  let billIdentifier = normalized;
  if (identifierType === "meter") {
    const cached = findBySerial(cache, normalized);
    if (!cached) {
      // کش مرورگر جواب نداد؛ فهرست قبوض حساب مستقیم خوانده می‌شود
      const fetched = await fetchBills(token, config.apiBaseUrl, config.proxyUrl);
      refreshedBills = fetched.bills;
      user = fetched.user;
      for (const bill of fetched.bills) {
        const cachedBill = toCacheBill(bill);
        if (cachedBill && !cache.some((item) => item.billIdentifier === cachedBill.billIdentifier)) {
          cache.push(cachedBill);
        }
      }
      const found = findBySerial(cache, normalized);
      if (!found) {
        throw new ProviderError(
          `شماره بدنه ${normalized} در قبوض حساب برق من شما پیدا نشد. شناسه قبض همان کنتور را وارد کنید یا از صفحه تنظیمات فهرست قبوض حساب را همگام‌سازی کنید.`,
        );
      }
      billIdentifier = found.billIdentifier;
    } else {
      billIdentifier = cached.billIdentifier;
    }
  }

  const cachedBill = cache.find((bill) => bill.billIdentifier === billIdentifier);
  try {
    const powerBill = await fetchPowerBill(billIdentifier, token, config.apiBaseUrl, config.proxyUrl);
    return {
      snapshot: mapSaapaBillToSnapshot({
        billIdentifier,
        powerBill,
        billListItem: cachedBill
          ? {
              bill_identifier: cachedBill.billIdentifier,
              bill_title: cachedBill.title ?? undefined,
              debt: cachedBill.debtRial,
              is_paid: cachedBill.isPaid,
              co_code_title: cachedBill.companyTitle ?? undefined,
            }
          : undefined,
        identifierType,
        identifier: normalized,
      }),
      refreshedBills,
      user,
    };
  } catch (error) {
    if (identifierType === "bill" || cachedBill) {
      try {
        const fallback = await pishkhanFallback(billIdentifier, identifierType, config);
        return { ...fallback, refreshedBills, user };
      } catch {
        /* پیشخوان هم پاسخ نداد — خطای اصلی برق من برگردانده می‌شود */
      }
    }
    throw error;
  }
}

/** نقطهٔ ورود استعلام — مطابق رفتار قبلی: demo / public / live */
export async function lookupRemote(
  identifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
  context: LookupContext,
): Promise<RemoteLookupResult> {
  if (config.providerMode === "demo") {
    return { snapshot: buildDemoSnapshot(identifier, identifierType) };
  }
  if (config.providerMode === "public") {
    return lookupGuest(identifier, identifierType, config, context);
  }
  return lookupWithAccount(identifier, identifierType, config, context);
}
