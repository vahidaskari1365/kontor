import "server-only";
import { buildDemoSnapshot } from "@/lib/electricity/demo";
import { ProviderError } from "@/lib/electricity/errors";
import { fetchBills, fetchPowerBill, mapSaapaBillToSnapshot } from "@/lib/electricity/saapa";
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
      throw new ProviderError(
        `استعلام بدون اتصال فقط با «شناسه قبض» (۱۳ رقم) انجام می‌شود. برای شماره بدنه ${normalized} نمی‌توان بدون احراز هویت شناسه قبض را پیدا کرد؛ شناسه قبض را از روی قبض یا پیامک بردارید (تهران: ارسال «۳*شماره بدنه» به ۵۰۰۰۴۰۱۲۱، سراسر کشور: تماس با ۱۵۲۱) یا در تنظیمات حساب برق من را متصل کنید.`,
      );
    }
    const powerBill = await fetchPowerBill(cached.billIdentifier, undefined, config.apiBaseUrl, config.proxyUrl);
    return {
      snapshot: mapSaapaBillToSnapshot({
        billIdentifier: cached.billIdentifier,
        powerBill,
        billListItem: {
          bill_identifier: cached.billIdentifier,
          bill_title: cached.title ?? undefined,
          debt: cached.debtRial,
          is_paid: cached.isPaid,
          co_code_title: cached.companyTitle ?? undefined,
        },
        identifierType,
        identifier: normalized,
      }),
    };
  }

  const powerBill = await fetchPowerBill(normalized, undefined, config.apiBaseUrl, config.proxyUrl);
  const cached = cache.find((bill) => bill.billIdentifier === normalized);
  return {
    snapshot: mapSaapaBillToSnapshot({
      billIdentifier: normalized,
      powerBill,
      billListItem: cached
        ? {
            bill_identifier: cached.billIdentifier,
            bill_title: cached.title ?? undefined,
            debt: cached.debtRial,
            is_paid: cached.isPaid,
            co_code_title: cached.companyTitle ?? undefined,
          }
        : undefined,
      identifierType,
      identifier: normalized,
    }),
  };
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
