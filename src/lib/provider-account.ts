import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { providerAccounts, saapaBills } from "@/db/schema";
import {
  fetchBills,
  fetchPowerBill,
  getSaapaBaseUrl,
  mapSaapaBillToSnapshot,
  sendOtpCode,
  verifyOtpCode,
} from "@/lib/electricity/saapa";
import { normalizeIdentifier } from "@/lib/format";
import type { IdentifierType, MeterSnapshot, ProviderStatus } from "@/lib/types";

const TOKEN_LIFETIME_MS = 184 * 24 * 60 * 60 * 1000;

async function readAccount() {
  const [row] = await db.select().from(providerAccounts).where(eq(providerAccounts.id, 1)).limit(1);
  return row ?? null;
}

export async function getToken(): Promise<string | null> {
  const account = await readAccount();
  if (!account?.token) return null;
  if (account.tokenExpiresAt && account.tokenExpiresAt.getTime() < Date.now()) return null;
  return account.token;
}

export async function requestOtp(mobile: string, baseUrl?: string, proxyUrl?: string) {
  await sendOtpCode(mobile, baseUrl, proxyUrl);
}

export async function connectWithOtp(mobile: string, code: string, baseUrl?: string, proxyUrl?: string) {
  const { token } = await verifyOtpCode(mobile, code, baseUrl, proxyUrl);
  const expiresAt = new Date(Date.now() + TOKEN_LIFETIME_MS);
  const normalizedMobile = normalizeIdentifier(mobile);

  await db
    .insert(providerAccounts)
    .values({
      id: 1,
      mobile: normalizedMobile,
      token,
      tokenExpiresAt: expiresAt,
      connectedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: providerAccounts.id,
      set: { mobile: normalizedMobile, token, tokenExpiresAt: expiresAt, connectedAt: new Date() },
    });

  // پروفایل و فهرست قبوض همان لحظه خوانده می‌شود
  const { bills, user } = await fetchBills(token, baseUrl, proxyUrl);
  await db
    .update(providerAccounts)
    .set({
      firstName: user.first_name ?? null,
      lastName: user.last_name ?? null,
      mobileNumber: user.mobile_number ?? normalizedMobile,
      nationalCode: user.national_code ?? null,
      lastSyncAt: new Date(),
    })
    .where(eq(providerAccounts.id, 1));

  for (const bill of bills) {
    const id = normalizeIdentifier(bill.bill_identifier ?? "");
    if (!id) continue;
    await db
      .insert(saapaBills)
      .values({
        billIdentifier: id,
        title: bill.bill_title ?? null,
        debtRial: Math.round(bill.debt ?? 0),
        isPaid: bill.is_paid ? "paid" : "unpaid",
        companyTitle: bill.co_code_title ?? null,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: saapaBills.billIdentifier,
        set: {
          title: bill.bill_title ?? null,
          debtRial: Math.round(bill.debt ?? 0),
          isPaid: bill.is_paid ? "paid" : "unpaid",
          companyTitle: bill.co_code_title ?? null,
          lastSeenAt: new Date(),
        },
      });
  }

  return { billCount: bills.length, displayName: `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim() };
}

export async function disconnectAccount(): Promise<void> {
  await db.delete(providerAccounts).where(eq(providerAccounts.id, 1));
}

/** همگام‌سازی قبوض حساب + غنی‌سازی با شماره بدنه کنتور */
export async function syncAccountBills(baseUrl?: string, proxyUrl?: string): Promise<number> {
  const account = await readAccount();
  if (!account?.token) {
    throw new Error("حساب برق من متصل نیست. ابتدا در تنظیمات با شماره موبایل وارد شوید.");
  }
  const { bills, user } = await fetchBills(account.token, baseUrl, proxyUrl);

  for (const bill of bills) {
    const id = normalizeIdentifier(bill.bill_identifier ?? "");
    if (!id) continue;
    let serialNumber: string | null = null;
    let city: string | null = null;
    let customerName: string | null = null;
    let marketType: string | null = null;
    try {
      const detail = await fetchPowerBill(id, account.token, baseUrl, proxyUrl);
      serialNumber = normalizeIdentifier(detail.serial_number ?? "") || null;
      city = detail.city?.trim() || null;
      customerName =
        [detail.customer_name, detail.customer_family].filter(Boolean).join(" ").trim() || null;
      marketType = detail.tariff_type_name?.trim() || null;
    } catch {
      serialNumber = null;
    }

    await db
      .insert(saapaBills)
      .values({
        billIdentifier: id,
        serialNumber,
        title: bill.bill_title ?? null,
        debtRial: Math.round(bill.debt ?? 0),
        isPaid: bill.is_paid ? "paid" : "unpaid",
        companyTitle: bill.co_code_title ?? null,
        city,
        customerName,
        marketType,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: saapaBills.billIdentifier,
        set: {
          serialNumber,
          title: bill.bill_title ?? null,
          debtRial: Math.round(bill.debt ?? 0),
          isPaid: bill.is_paid ? "paid" : "unpaid",
          companyTitle: bill.co_code_title ?? null,
          city,
          customerName,
          marketType,
          lastSeenAt: new Date(),
        },
      });
  }

  await db
    .update(providerAccounts)
    .set({
      firstName: user.first_name ?? account.firstName,
      lastName: user.last_name ?? account.lastName,
      mobileNumber: user.mobile_number ?? account.mobileNumber,
      nationalCode: user.national_code ?? account.nationalCode,
      lastSyncAt: new Date(),
    })
    .where(eq(providerAccounts.id, 1));

  return bills.length;
}

/** یافتن شناسه قبض از روی شماره بدنه کنتور (با استفاده از قبوض حساب) */
export async function resolveBillIdentifier(
  identifier: string,
  identifierType: IdentifierType,
  baseUrl?: string,
  proxyUrl?: string,
): Promise<string> {
  const normalized = normalizeIdentifier(identifier);
  if (identifierType === "bill") return normalized;

  const [cached] = await db
    .select()
    .from(saapaBills)
    .where(eq(saapaBills.serialNumber, normalized))
    .limit(1);
  if (cached) return cached.billIdentifier;

  const token = await getToken();
  if (!token) {
    throw new Error(
      "برای استعلام با شماره بدنه کنتور، ابتدا حساب برق من را متصل کنید (تنظیمات ← اتصال حساب برق من). سرویس برق من برای شماره بدنه، نیاز به احراز هویت حساب دارد.",
    );
  }

  await syncAccountBills(baseUrl, proxyUrl);
  const [found] = await db
    .select()
    .from(saapaBills)
    .where(eq(saapaBills.serialNumber, normalized))
    .limit(1);
  if (found) return found.billIdentifier;

  throw new Error(
    `شماره بدنه ${normalized} در قبوض حساب برق من شما پیدا نشد. شناسه قبض همان کنتور را وارد کنید یا از صفحه تنظیمات فهرست قبوض حساب را همگام‌سازی کنید.`,
  );
}

/**
 * استعلام بدون اتصال (مهمان): سرویس برق من با «شناسه قبض» و بدون توکن
 * هم اطلاعات قبض را برمی‌گرداند (همان چیزی که فرم جست‌وجوی سایت برق من
 * بدون ورود انجام می‌دهد). برای «شماره بدنه کنتور»، نگاشت بدنه→شناسه قبض
 * نیاز به احراز هویت دارد.
 */
export async function lookupSaapaGuest(
  identifier: string,
  identifierType: IdentifierType,
  baseUrl?: string,
  proxyUrl?: string,
): Promise<MeterSnapshot> {
  const normalized = normalizeIdentifier(identifier);

  if (identifierType === "meter") {
    const [cached] = await db
      .select()
      .from(saapaBills)
      .where(eq(saapaBills.serialNumber, normalized))
      .limit(1);

    if (!cached) {
      throw new Error(
        `استعلام بدون اتصال فقط با «شناسه قبض» (۱۳ رقم) انجام می‌شود. برای شماره بدنه ${normalized} نمی‌توان بدون احراز هویت شناسه قبض را پیدا کرد؛ شناسه قبض را از روی قبض یا پیامک بردارید (تهران: ارسال «۳*شماره بدنه» به ۵۰۰۰۴۰۱۲۱، سراسر کشور: تماس با ۱۵۲۱) یا در تنظیمات حساب برق من را متصل کنید.`,
      );
    }

    const powerBill = await fetchPowerBill(cached.billIdentifier, undefined, baseUrl, proxyUrl);
    return mapSaapaBillToSnapshot({
      billIdentifier: cached.billIdentifier,
      powerBill,
      billListItem: {
        bill_identifier: cached.billIdentifier,
        bill_title: cached.title ?? undefined,
        debt: cached.debtRial,
        is_paid: cached.isPaid === "paid",
        co_code_title: cached.companyTitle ?? undefined,
      },
      identifierType,
      identifier: normalized,
    });
  }

  const powerBill = await fetchPowerBill(normalized, undefined, baseUrl, proxyUrl);
  return mapSaapaBillToSnapshot({
    billIdentifier: normalized,
    powerBill,
    identifierType,
    identifier: normalized,
  });
}

export async function lookupSaapa(
  identifier: string,
  identifierType: IdentifierType,
  baseUrl?: string,
  proxyUrl?: string,
): Promise<MeterSnapshot> {
  const token = await getToken();
  if (!token) {
    throw new Error(
      "حساب برق من متصل نیست. برای دریافت اطلاعات واقعی، در صفحه «تنظیمات ← اتصال حساب برق من» شماره موبایل خود را وارد کنید و کد پیامک‌شده را تأیید کنید. تا زمانی که متصل نشوید، هیچ داده واقعی قابل دریافت نیست.",
    );
  }

  const billIdentifier = await resolveBillIdentifier(identifier, identifierType, baseUrl, proxyUrl);
  const [cachedBill] = await db
    .select()
    .from(saapaBills)
    .where(eq(saapaBills.billIdentifier, billIdentifier))
    .limit(1);

  const powerBill = await fetchPowerBill(billIdentifier, token, baseUrl, proxyUrl);
  const snapshot = mapSaapaBillToSnapshot({
    billIdentifier,
    powerBill,
    billListItem: cachedBill
      ? {
          bill_identifier: cachedBill.billIdentifier,
          bill_title: cachedBill.title ?? undefined,
          debt: cachedBill.debtRial,
          is_paid: cachedBill.isPaid === "paid",
          co_code_title: cachedBill.companyTitle ?? undefined,
        }
      : undefined,
    identifierType,
    identifier: normalizeIdentifier(identifier),
  });

  if (snapshot.meterNumber) {
    await db
      .insert(saapaBills)
      .values({
        billIdentifier,
        serialNumber: normalizeIdentifier(snapshot.meterNumber) || null,
        title: snapshot.customerName,
        debtRial: snapshot.debtAmount * 10,
        isPaid: snapshot.billStatus === "paid" ? "paid" : "unpaid",
        companyTitle: snapshot.companyName ?? null,
        city: snapshot.city,
        customerName: snapshot.customerName,
        marketType: snapshot.tariffType,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: saapaBills.billIdentifier,
        set: {
          serialNumber: normalizeIdentifier(snapshot.meterNumber) || null,
          city: snapshot.city,
          customerName: snapshot.customerName,
          marketType: snapshot.tariffType,
          debtRial: snapshot.debtAmount * 10,
          isPaid: snapshot.billStatus === "paid" ? "paid" : "unpaid",
          lastSeenAt: new Date(),
        },
      });
  }

  return snapshot;
}

export async function getProviderStatus(baseUrl?: string): Promise<ProviderStatus> {
  const resolvedBase = getSaapaBaseUrl(baseUrl);
  const account = await readAccount();
  const bills = await db.select().from(saapaBills).orderBy(saapaBills.id);

  return {
    connected: Boolean(account?.token),
    mobile: account?.mobile ?? "",
    displayName: `${account?.firstName ?? ""} ${account?.lastName ?? ""}`.trim(),
    nationalCode: account?.nationalCode ?? "",
    connectedAt: account?.connectedAt ? account.connectedAt.toISOString() : null,
    tokenExpiresAt: account?.tokenExpiresAt ? account.tokenExpiresAt.toISOString() : null,
    lastSyncAt: account?.lastSyncAt ? account.lastSyncAt.toISOString() : null,
    baseUrl: resolvedBase,
    billCount: bills.length,
    bills: bills.map((bill) => ({
      billIdentifier: bill.billIdentifier,
      serialNumber: bill.serialNumber ?? "",
      title: bill.title ?? "",
      debtToman: Math.round((bill.debtRial ?? 0) / 10),
      isPaid: bill.isPaid === "paid",
      companyTitle: bill.companyTitle ?? "",
      city: bill.city ?? "",
      customerName: bill.customerName ?? "",
    })),
  };
}

export async function accountExists(): Promise<boolean> {
  const [row] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(providerAccounts);
  return (row?.count ?? 0) > 0;
}
