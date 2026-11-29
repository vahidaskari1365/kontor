import { NextResponse } from "next/server";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { getToken } from "@/lib/provider-account";
import { validateIdentifier } from "@/lib/format";
import {
  addMeterAndFetch,
  deleteMeters,
  fetchMeterList,
  MeterFetchPartialError,
} from "@/lib/meters";
import type { IdentifierType } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await fetchMeterList();
    const token = await getToken().catch(() => null);
    return NextResponse.json({ ...data, accountConnected: Boolean(token) });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}

type AddMeterBody = {
  identifier?: string;
  identifierType?: IdentifierType;
  label?: string;
  groupName?: string;
  fetch?: boolean;
};

export async function POST(request: Request) {
  const body = await readJson<AddMeterBody>(request);
  if (!body) return jsonError("داده‌های ارسالی معتبر نیست.");

  const validation = validateIdentifier(body.identifier);
  if (!validation.ok) return jsonError(validation.error);

  try {
    const meter = await addMeterAndFetch({
      identifier: validation.value,
      identifierType: body.identifierType === "bill" ? "bill" : "meter",
      label: body.label?.trim() || null,
      groupName: body.groupName?.trim() || null,
    });
    return NextResponse.json({ meter }, { status: 201 });
  } catch (error) {
    if (error instanceof MeterFetchPartialError) {
      return NextResponse.json(
        {
          meter: error.meter,
          warning: error.message,
        },
        { status: 201 },
      );
    }
    return jsonError(errorMessage(error), 500);
  }
}

export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const raw = url.searchParams.get("ids") ?? "";
  const ids = raw
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);

  if (!ids.length) return jsonError("شناسه‌ای برای حذف ارسال نشد.");
  try {
    const deleted = await deleteMeters(ids);
    return NextResponse.json({ deleted });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
