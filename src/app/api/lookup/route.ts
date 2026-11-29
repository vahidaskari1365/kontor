import { NextResponse } from "next/server";
import { lookupMeter } from "@/lib/electricity";
import { validateIdentifier } from "@/lib/format";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { findMeterByIdentifier } from "@/lib/meters";
import { getProviderConfig } from "@/lib/settings";
import type { IdentifierType } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type LookupBody = { identifier?: string; identifierType?: IdentifierType };

export async function POST(request: Request) {
  const body = await readJson<LookupBody>(request);
  if (!body) return jsonError("داده‌های ارسالی معتبر نیست.");

  const validation = validateIdentifier(body.identifier);
  if (!validation.ok) return jsonError(validation.error);

  const identifierType: IdentifierType = body.identifierType === "bill" ? "bill" : "meter";

  try {
    const config = await getProviderConfig();
    const snapshot = await lookupMeter(validation.value, identifierType, config);
    const existing = await findMeterByIdentifier(validation.value);
    return NextResponse.json({
      snapshot,
      providerMode: config.providerMode,
      existingMeterId: existing?.id ?? null,
      identifier: validation.value,
      identifierType,
    });
  } catch (error) {
    return jsonError(errorMessage(error), 502);
  }
}

/** همان استعلام به‌صورت GET (مسیر جایگزین برای پروکسی‌هایی که POST را می‌بندند) */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const identifier = url.searchParams.get("identifier") ?? url.searchParams.get("id") ?? "";
  const identifierType = url.searchParams.get("type") === "bill" ? "bill" : "meter";

  const validation = validateIdentifier(identifier);
  if (!validation.ok) return jsonError(validation.error);

  try {
    const config = await getProviderConfig();
    const snapshot = await lookupMeter(validation.value, identifierType, config);
    const existing = await findMeterByIdentifier(validation.value);
    return NextResponse.json({
      snapshot,
      providerMode: config.providerMode,
      existingMeterId: existing?.id ?? null,
      identifier: validation.value,
      identifierType,
    });
  } catch (error) {
    return jsonError(errorMessage(error), 502);
  }
}
