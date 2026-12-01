import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * پیش‌فرض‌های سرور برای مرورگر (بدون هیچ ذخیره‌سازی).
 * متغیرهای محیطی فقط به‌عنوان مقدار اولیه تنظیمات به کلاینت داده می‌شوند؛
 * تنظیمات واقعی کاربر در پایگاه‌داده محلی مرورگر او ذخیره می‌شود.
 */
export async function GET() {
  const mode = process.env.ELECTRICITY_API_MODE;
  return NextResponse.json({
    providerMode: mode === "demo" || mode === "live" ? mode : "public",
    apiBaseUrl: process.env.SAAPA_API_BASE_URL ?? "",
    proxyUrl: process.env.SAAPA_PROXY_URL ?? process.env.HTTPS_PROXY ?? process.env.HTTP_PROXY ?? "",
  });
}
