import { NextResponse } from "next/server";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { fetchBills } from "@/lib/electricity/saapa";
import type { ProviderConfig } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Body = { token?: string; config?: Partial<ProviderConfig> };

/** خواندن فهرست قبوض حساب برق من — بی‌حالت؛ توکن از مرورگر کاربر می‌آید */
export async function POST(request: Request) {
  const body = await readJson<Body>(request);
  const token = body?.token?.trim();
  if (!token) return jsonError("حساب برق من متصل نیست. ابتدا در تنظیمات با شماره موبایل وارد شوید.");

  const base = body?.config?.apiBaseUrl?.trim() || "";
  const proxy = body?.config?.proxyUrl?.trim() || "";

  try {
    const { bills, user } = await fetchBills(token, base, proxy);
    return NextResponse.json({ ok: true, bills, user });
  } catch (error) {
    return jsonError(errorMessage(error), 502);
  }
}
