import { NextResponse } from "next/server";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { errorMessage } from "@/lib/http";
import { getSaapaBaseUrl } from "@/lib/electricity/saapa";
import { checkProviderNetwork } from "@/lib/network-check";
import { getProviderConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** بررسی سلامت پایگاه‌داده و دسترسی به سرویس برق من — همیشه JSON */
export async function GET() {
  let health: Record<string, unknown> = { ok: false };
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
    health = { ok: true, schemaReady };
  } catch (error) {
    health = {
      ok: false,
      error: errorMessage(error),
      hint: "DATABASE_URL را بررسی کنید و «npx drizzle-kit push» را اجرا کنید.",
    };
  }

  let provider = {
    reachable: false,
    message: "بررسی نشد",
    status: 0,
    blockedReason: null as string | null,
    advice: "",
    stages: [] as { stage: string; ok: boolean; detail: string; ms: number }[],
    baseUrl: "https://uiapi2.saapa.ir",
    usedProxy: false,
  };

  try {
    const config = await getProviderConfig();
    const base = getSaapaBaseUrl(config.apiBaseUrl);
    health.providerBase = base;
    health.providerMode = config.providerMode;
    health.proxyConfigured = Boolean(config.proxyUrl);

    const report = await checkProviderNetwork(base, config.proxyUrl);
    provider = {
      reachable: report.reachable,
      status: 0,
      message: report.reachable ? "سرویس برق من در دسترس است." : report.advice,
      blockedReason: report.blockedReason,
      advice: report.advice,
      stages: report.stages,
      baseUrl: base,
      usedProxy: report.usedProxy,
    };
  } catch (error) {
    provider.message = errorMessage(error);
  }

  return NextResponse.json({ health, provider, generatedAt: new Date().toISOString() });
}
