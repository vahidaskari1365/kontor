import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { meters, readings } from "@/db/schema";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { getMeterById } from "@/lib/meters";

export const dynamic = "force-dynamic";

type Body = {
  debtAmount?: number | string;
  consumptionKwh?: number | string;
  periodLabel?: string;
  billStatus?: "paid" | "unpaid" | "overdue";
  note?: string;
};

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  const cleaned = String(value ?? "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[,\s]/g, "")
    .replace(/[^\d-]/g, "");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

/** ثبت دستی بدهی/مصرف برای زمانی که سرویس برق من از شبکه در دسترس نیست */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const meterId = Number(id);
    if (!Number.isInteger(meterId) || meterId <= 0) return jsonError("شناسه کنتور معتبر نیست.");

    const body = await readJson<Body>(request);
    if (!body) return jsonError("داده‌های ارسالی معتبر نیست.");

    const debtAmount = Math.max(0, toNumber(body.debtAmount));
    const consumptionKwh = Math.max(0, toNumber(body.consumptionKwh));
    if (debtAmount === 0 && consumptionKwh === 0) {
      return jsonError("حداقل یکی از مقادیر بدهی یا مصرف را وارد کنید.");
    }

    const meter = await getMeterById(meterId);
    if (!meter) return jsonError("کنتور پیدا نشد.", 404);

    const previous = meter.reading;
    const billStatus = body.billStatus ?? (debtAmount > 0 ? "unpaid" : "paid");
    const now = new Date();

    await db.insert(readings).values({
      meterId,
      meterNumber: previous?.meterNumber || (meter.identifierType === "meter" ? meter.identifier : null),
      billId: previous?.billId || (meter.identifierType === "bill" ? meter.identifier : null),
      customerName: previous?.customerName || meter.label || null,
      address: previous?.address ?? null,
      city: previous?.city ?? null,
      companyName: previous?.companyName ?? null,
      debtAmount,
      consumptionKwh,
      periodLabel: body.periodLabel?.trim()?.slice(0, 60) || previous?.periodLabel || "ثبت دستی",
      billStatus,
      dueDate: previous?.dueDate ? new Date(previous.dueDate) : null,
      lastReadingAt: now,
      history: previous?.history ?? [],
      source: "manual",
      raw: { provider: "manual", note: body.note ?? null, enteredAt: now.toISOString() },
      fetchedAt: now,
    });

    await db
      .update(meters)
      .set({ status: "ok", lastError: null, lastFetchedAt: now, updatedAt: now })
      .where(eq(meters.id, meterId));

    const updated = await getMeterById(meterId);
    return NextResponse.json({ meter: updated }, { status: 201 });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
