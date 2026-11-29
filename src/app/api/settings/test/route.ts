import { NextResponse } from "next/server";
import { lookupMeter } from "@/lib/electricity";
import { validateIdentifier } from "@/lib/format";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { getProviderConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type TestBody = { identifier?: string };

export async function POST(request: Request) {
  const body = await readJson<TestBody>(request);
  const validation = validateIdentifier(body?.identifier || "1819412638343");
  if (!validation.ok) return jsonError(validation.error);

  const startedAt = Date.now();
  try {
    const config = await getProviderConfig();
    const snapshot = await lookupMeter(validation.value, "meter", config);
    return NextResponse.json({
      ok: true,
      providerMode: config.providerMode,
      durationMs: Date.now() - startedAt,
      sample: {
        customerName: snapshot.customerName,
        debtAmount: snapshot.debtAmount,
        consumptionKwh: snapshot.consumptionKwh,
        periodLabel: snapshot.periodLabel,
        source: snapshot.source,
      },
    });
  } catch (error) {
    return jsonError(errorMessage(error), 502);
  }
}
