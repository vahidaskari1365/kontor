import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * بررسی سلامت: برنامه بدون هیچ پایگاه‌داده سمت سرور کار می‌کند؛ داده‌ها در
 * پایگاه‌داده محلی مرورگر کاربر (IndexedDB) ذخیره می‌شوند. این مسیر فقط
 * در دسترس‌بودن خود برنامه را پاسخ می‌دهد.
 */
export async function GET() {
  return NextResponse.json({
    ok: true,
    storage: "browser",
    schemaReady: true,
    providerMode: process.env.ELECTRICITY_API_MODE ?? "public",
    providerBase: process.env.SAAPA_API_BASE_URL ?? "https://uiapi2.saapa.ir",
    timestamp: new Date().toISOString(),
  });
}
