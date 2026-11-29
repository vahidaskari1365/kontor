import { NextResponse } from "next/server";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { refreshMeters, upsertMeter } from "@/lib/meters";
import { getProviderStatus, syncAccountBills } from "@/lib/provider-account";
import { getProviderConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Body = { all?: boolean; billIdentifiers?: string[]; refresh?: boolean };

/** افزودن قبوض واقعی حساب برق من به فهرست پایش */
export async function POST(request: Request) {
  const body = await readJson<Body>(request);

  try {
    const config = await getProviderConfig();
    await syncAccountBills(config.apiBaseUrl, config.proxyUrl);
    const status = await getProviderStatus(config.apiBaseUrl);

    const wanted = body?.all
      ? status.bills.map((bill) => bill.billIdentifier)
      : Array.isArray(body?.billIdentifiers) && body.billIdentifiers.length
        ? body.billIdentifiers
        : status.bills.map((bill) => bill.billIdentifier);

    const createdIds: number[] = [];
    let duplicates = 0;

    for (const billIdentifier of wanted) {
      const bill = status.bills.find((item) => item.billIdentifier === billIdentifier);
      const result = await upsertMeter({
        identifier: billIdentifier,
        identifierType: "bill",
        label: bill?.title || bill?.customerName || null,
        groupName: bill?.companyTitle || null,
      });
      if (result.created) createdIds.push(result.meter.id);
      else duplicates += 1;
    }

    if (body?.refresh !== false && createdIds.length) {
      await refreshMeters(createdIds.slice(0, 40));
    }

    return NextResponse.json({
      added: createdIds.length,
      duplicates,
      totalBills: status.bills.length,
      createdMeterIds: createdIds,
    });
  } catch (error) {
    return jsonError(errorMessage(error), 502);
  }
}
