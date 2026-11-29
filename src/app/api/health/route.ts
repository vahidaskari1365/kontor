import { db } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

/**
 * بررسی سلامت: پایگاه‌داده + جدول‌های کلیدی + منبع داده.
 * همیشه JSON برمی‌گرداند تا کلاینت هرگز پاسخ HTML نگیرد.
 */
export async function GET() {
  const startedAt = Date.now();
  try {
    await db.execute(sql`select 1`);
    let schemaReady = true;
    try {
      await db.execute(
        sql`select count(*) from meters, meter_readings, saapa_bills, provider_accounts, app_settings`,
      );
    } catch {
      schemaReady = false;
    }
    return Response.json({
      ok: true,
      schemaReady,
      providerMode: process.env.ELECTRICITY_API_MODE ?? "public",
      providerBase: process.env.SAAPA_API_BASE_URL ?? "https://uiapi2.saapa.ir",
      latencyMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "خطای نامشخص",
        hint: "پایگاه‌داده در دسترس نیست. مقدار DATABASE_URL را بررسی و «npx drizzle-kit push» را اجرا کنید.",
      },
      { status: 500 },
    );
  }
}
