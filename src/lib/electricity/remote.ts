import "server-only";
import { buildDemoSnapshot } from "@/lib/electricity/demo";
import { ProviderError } from "@/lib/electricity/errors";
import { fetchBills, fetchPowerBill, mapSaapaBillToSnapshot } from "@/lib/electricity/saapa";
import {
  fetchLastReadData,
  fetchPowerBillDataPishkhan,
  mapLastReadToSnapshot,
  type SaapaLastRead,
} from "@/lib/electricity/pishkhan";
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

/** پیام اتصال دوبارهٔ حساب برق من — وقتی پیشخوان با ۵۶۱ (توکن نامعتبر) پاسخ داد */
const TOKEN_EXPIRED_NOTICE =
  "توکن حساب برق من منقضی یا نامعتبر شده است؛ برای دیدن «مبلغ دقیق» و «مصرف هر دوره» وارد تنظیمات شوید و حساب را دوباره متصل کنید. اتصال فقط چند ثانیه است (شماره موبایل + کد پیامک).";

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
 *
 * ترتیب تلاش:
 * ۱) اگر توکن حساب برق من موجود باشد، جزئیات کامل قبض (مبلغ بدهی، مصرف، مهلت)
 *    از درگاه پیشخوان خوانده می‌شود — این درگاه فیلتر جغرافیایی ندارد و «مبلغ
 *    دقیق» را حتی بدون رله برمی‌گرداند؛
 * ۲) در شکست یا بدون توکن، قرائت کنتور از پیشخوان (بدون توکن) — دادهٔ جزئی
 *    بدون مبلغ بدهی (degraded).
 */
async function pishkhanFallback(
  billIdentifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
  token?: string | null,
  cachedListItem?: { bill_identifier?: string; bill_title?: string; debt?: number; is_paid?: boolean; co_code_title?: string },
): Promise<RemoteLookupResult> {
  if (token) {
    try {
      const powerBill = await fetchPowerBillDataPishkhan(billIdentifier, token, undefined, config.proxyUrl);
      return {
        snapshot: mapSaapaBillToSnapshot({
          billIdentifier,
          powerBill: powerBill as never,
          billListItem: cachedListItem,
          identifierType,
          identifier: billIdentifier,
        }),
      };
    } catch (error) {
      /* توکن در پیشخوان پذیرفته نشد — به قرائت بدون مبلغ برمی‌گردیم؛
         اگر علت «توکن نامعتبر» است باید کاربر بفهمد تا دوباره وارد شود */
      const message = error instanceof Error ? error.message : "";
      if (/توکن نامعتبر|منقضی/.test(message)) {
        const lastRead = await fetchLastReadData(billIdentifier, undefined, config.proxyUrl).catch(() => null);
        if (lastRead) {
          return {
            snapshot: mapLastReadToSnapshot({ billIdentifier, lastRead, identifierType, identifier: billIdentifier }),
            degraded: true,
            notice: TOKEN_EXPIRED_NOTICE,
          };
        }
        throw error;
      }
    }
  }
  const lastRead = await fetchLastReadData(billIdentifier, undefined, config.proxyUrl);
  const snapshot = mapLastReadToSnapshot({ billIdentifier, lastRead, identifierType, identifier: billIdentifier });
  /* حتی در دادهٔ جزئی، اگر قبض در کش حساب باشد، مبلغ ثبت‌شدهٔ همان قبض نمایش داده می‌شود */
  const cachedDebt = Math.round(Number(cachedListItem?.debt ?? 0));
  const cachedIsPaid = Boolean(cachedListItem?.is_paid);
  if (cachedDebt > 0 && !cachedIsPaid) {
    snapshot.debtAmount = Math.max(0, Math.round(cachedDebt / 10));
    snapshot.degraded = false;
  } else if (cachedIsPaid && cachedDebt > 0) {
    snapshot.paidAmount = Math.max(0, Math.round(cachedDebt / 10));
  }
  return { snapshot, degraded: true };
}

/** قرائت خام پیشخوان — برای مسیر قرائت زنده و مسیر جزئی */
export async function pishkhanLastRead(
  billIdentifier: string,
  config: ProviderConfig,
): Promise<SaapaLastRead> {
  return fetchLastReadData(billIdentifier, undefined, config.proxyUrl);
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
      context,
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
  return lookupGuestByBill(normalized, identifierType, config, normalized, cachedListItem, context);
}

/** استعلام مهمان با شناسه قبض — برق من (رله‌دار) و در شکست، پیشخوان */
async function lookupGuestByBill(
  billIdentifier: string,
  identifierType: IdentifierType,
  config: ProviderConfig,
  identifier: string,
  cachedListItem?: { bill_identifier?: string; bill_title?: string; debt?: number; is_paid?: boolean; co_code_title?: string },
  context?: LookupContext,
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
      /* حتی در حالت مهمان، اگر توکن در کانتکست باشد مسیر کامل پیشخوان امتحان می‌شود */
      return await pishkhanFallback(billIdentifier, identifierType, config, context?.token ?? null, cachedListItem);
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
        /* ⚠️ توکن حتماً باید به مسیر پیشخوان برسد — بدون آن فقط قرائت بدون مبلغ
           برمی‌گردد و «قیمت» و «مصرف دوره» نمایش داده نمی‌شود */
        const cachedListItem = cachedBill
          ? {
              bill_identifier: cachedBill.billIdentifier,
              bill_title: cachedBill.title ?? undefined,
              debt: cachedBill.debtRial,
              is_paid: cachedBill.isPaid,
              co_code_title: cachedBill.companyTitle ?? undefined,
            }
          : undefined;
        const fallback = await pishkhanFallback(billIdentifier, identifierType, config, token, cachedListItem);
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
