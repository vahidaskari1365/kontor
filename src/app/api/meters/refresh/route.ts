import { NextResponse } from "next/server";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { listMeters, refreshMeters } from "@/lib/meters";
import { getToken } from "@/lib/provider-account";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type RefreshBody = { ids?: number[] };

export async function POST(request: Request) {
  const body = await readJson<RefreshBody>(request);
  const startedAt = Date.now();
  const ids = Array.isArray(body?.ids)
    ? body.ids.filter((id): id is number => Number.isInteger(id) && (id as number) > 0)
    : [];

  try {
    const { results, providerMode } = await refreshMeters(ids);
    const { meters, summary } = await listMeters();
    const token = await getToken().catch(() => null);
    return NextResponse.json({
      results,
      meters,
      summary,
      accountConnected: Boolean(token),
      providerMode,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = errorMessage(error);
    return jsonError(message, 500);
  }
}

/** مسیر جایگزین GET برای استعلام (ids=1,2 یا خالی برای همه) */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const ids = (url.searchParams.get("ids") ?? "")
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);

  const startedAt = Date.now();
  try {
    const { results, providerMode } = await refreshMeters(ids);
    const { meters, summary } = await listMeters();
    const token = await getToken().catch(() => null);
    return NextResponse.json({
      results,
      meters,
      summary,
      accountConnected: Boolean(token),
      providerMode,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
