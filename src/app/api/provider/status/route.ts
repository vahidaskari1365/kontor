import { NextResponse } from "next/server";
import { errorMessage, jsonError } from "@/lib/http";
import { getProviderStatus, syncAccountBills } from "@/lib/provider-account";
import { getProviderConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const config = await getProviderConfig();
    const status = await getProviderStatus(config.apiBaseUrl);
    return NextResponse.json({ status });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}

/** همگام‌سازی فهرست قبوض حساب برق من */
export async function POST() {
  try {
    const config = await getProviderConfig();
    const count = await syncAccountBills(config.apiBaseUrl, config.proxyUrl);
    const status = await getProviderStatus(config.apiBaseUrl);
    return NextResponse.json({ synced: count, status });
  } catch (error) {
    return jsonError(errorMessage(error), 502);
  }
}
