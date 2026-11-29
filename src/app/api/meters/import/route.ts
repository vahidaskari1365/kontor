import { NextResponse } from "next/server";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { importMeters } from "@/lib/meters";
import type { IdentifierType } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type ImportBody = {
  fileName?: string;
  autoRefresh?: boolean;
  rows?: { identifier?: string; identifierType?: IdentifierType; label?: string; groupName?: string }[];
};

export async function POST(request: Request) {
  const body = await readJson<ImportBody>(request);
  if (!body || !Array.isArray(body.rows)) {
    return jsonError("فایل یا داده‌های ارسالی معتبر نیست.");
  }
  if (body.rows.length === 0) {
    return jsonError("هیچ ردیفی برای بارگذاری پیدا نشد.");
  }
  if (body.rows.length > 5000) {
    return jsonError("حداکثر ۵۰۰۰ ردیف در هر بارگذاری مجاز است.");
  }

  try {
    const { response } = await importMeters({
      rows: body.rows.map((row) => ({
        identifier: String(row.identifier ?? ""),
        identifierType: row.identifierType === "bill" ? "bill" : "meter",
        label: row.label ?? null,
        groupName: row.groupName ?? null,
      })),
      fileName: body.fileName,
      autoRefresh: Boolean(body.autoRefresh),
    });
    return NextResponse.json(response, { status: 201 });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
