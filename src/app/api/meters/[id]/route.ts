import { NextResponse } from "next/server";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import {
  deleteMeter,
  getMeterById,
  getMeterHistory,
  refreshMeters,
  updateMeter,
} from "@/lib/meters";
import type { IdentifierType } from "@/lib/types";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

async function resolveId(context: RouteContext): Promise<number | null> {
  const { id } = await context.params;
  const parsed = Number(id);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const id = await resolveId(context);
    if (!id) return jsonError("شناسه کنتور معتبر نیست.");
    const meter = await getMeterById(id);
    if (!meter) return jsonError("کنتور پیدا نشد.", 404);
    const history = await getMeterHistory(id);
    return NextResponse.json({ meter, history });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}

type PatchBody = {
  label?: string | null;
  groupName?: string | null;
  identifierType?: IdentifierType;
  refresh?: boolean;
};

export async function PATCH(request: Request, context: RouteContext) {
  const id = await resolveId(context);
  if (!id) return jsonError("شناسه کنتور معتبر نیست.");
  const body = await readJson<PatchBody>(request);
  if (!body) return jsonError("داده‌های ارسالی معتبر نیست.");

  try {
    const meter = await updateMeter(id, {
      label: body.label === undefined ? undefined : body.label?.slice(0, 160) || null,
      groupName: body.groupName === undefined ? undefined : body.groupName?.slice(0, 120) || null,
      identifierType: body.identifierType,
    });
    if (!meter) return jsonError("کنتور پیدا نشد.", 404);
    if (body.refresh) {
      await refreshMeters([id]);
      const refreshed = await getMeterById(id);
      return NextResponse.json({ meter: refreshed ?? meter });
    }
    return NextResponse.json({ meter });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const id = await resolveId(context);
  if (!id) return jsonError("شناسه کنتور معتبر نیست.");
  const deleted = await deleteMeter(id);
  if (!deleted) return jsonError("کنتور پیدا نشد.", 404);
  return NextResponse.json({ deleted: true });
}
