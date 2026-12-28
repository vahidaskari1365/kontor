"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Gauge,
  Loader2,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import {
  BILL_STATUS_LABELS,
  formatJalaliDate,
  formatJalaliDateTime,
  formatKwh,
  formatNumber,
  formatToman,
  toPersianDigits,
} from "@/lib/format";
import type { MeterDTO } from "@/lib/types";
import { BillStatusChip, IdentifierTypeChip, MeterStatusChip } from "@/components/ui";

export function MeterTable({
  meters,
  selected,
  onToggle,
  onToggleAll,
  onRefreshOne,
  onDelete,
  refreshingIds,
}: {
  meters: MeterDTO[];
  selected: Set<number>;
  onToggle: (id: number) => void;
  onToggleAll: () => void;
  onRefreshOne: (id: number) => void;
  onDelete: (meter: MeterDTO) => void;
  refreshingIds: Set<number>;
}) {
  const allSelected = meters.length > 0 && meters.every((meter) => selected.has(meter.id));

  return (
    <div className="table-wrap max-h-[640px] overflow-y-auto">
      <table className="data-table min-w-[1080px]">
        <thead>
          <tr>
            <th className="w-9">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={onToggleAll}
                aria-label="انتخاب همه"
                className="size-4 accent-brand-600"
              />
            </th>
            <th>کنتور / شناسه</th>
            <th>نوع شناسه</th>
            <th>بدهی (تومان)</th>
            <th>مصرف دوره</th>
            <th>وضعیت قبض</th>
            <th>مهلت پرداخت</th>
            <th>آخرین استعلام</th>
            <th className="text-center">عملیات</th>
          </tr>
        </thead>
        <tbody>
          {meters.map((meter) => {
            const reading = meter.reading;
            const isRefreshing = refreshingIds.has(meter.id);
            return (
              <tr key={meter.id} className={selected.has(meter.id) ? "bg-brand-50/40" : undefined}>
                <td>
                  <input
                    type="checkbox"
                    checked={selected.has(meter.id)}
                    onChange={() => onToggle(meter.id)}
                    aria-label={`انتخاب ${meter.identifier}`}
                    className="size-4 accent-brand-600"
                  />
                </td>
                <td>
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/meters/${meter.id}`}
                        title="مشاهدهٔ ریز مصرف و جزئیات کنتور"
                        className="text-[0.84rem] font-bold text-ink-900 transition hover:text-brand-700 hover:underline"
                      >
                        {meter.label || reading?.customerName || "کنتور بدون برچسب"}
                      </Link>
                      {meter.groupName ? (
                        <span className="chip border border-slate-200 bg-slate-50 text-slate-500">
                          {meter.groupName}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[0.7rem] text-slate-500">
                      <Link
                        href={`/meters/${meter.id}`}
                        title="مشاهدهٔ ریز مصرف"
                        className="num ltr rounded-md bg-slate-100 px-1.5 py-0.5 font-semibold text-ink-700 transition hover:bg-brand-100 hover:text-brand-800"
                      >
                        {toPersianDigits(meter.identifier)}
                      </Link>
                      {reading?.customerName && meter.label ? <span>{reading.customerName}</span> : null}
                      {reading?.city ? <span className="text-slate-400">{reading.city}</span> : null}
                    </div>
                    {meter.status === "error" && meter.lastError ? (
                      <p className="m-0 flex items-start gap-1 rounded-md bg-rose-50 px-1.5 py-1 text-[0.68rem] leading-5 text-rose-700">
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                        {meter.lastError}
                      </p>
                    ) : null}
                  </div>
                </td>
                <td>
                  <div className="flex flex-col items-start gap-1">
                    <IdentifierTypeChip type={meter.identifierType} />
                    <MeterStatusChip status={meter.status} />
                  </div>
                </td>
                <td>
                  {reading ? (
                    reading.debtAmount > 0 ? (
                      <span className="num text-[0.86rem] font-extrabold text-rose-600">
                        {formatNumber(reading.debtAmount)}
                      </span>
                    ) : reading.billStatus === "paid" || reading.paidAmount > 0 ? (
                      <span
                        className="chip border border-emerald-200 bg-emerald-50 text-emerald-700"
                        title={
                          reading.paidAmount > 0
                            ? `مبلغ قبض پرداخت‌شده: ${formatNumber(reading.paidAmount)} تومان`
                            : "قبض همین دوره پرداخت شده است"
                        }
                      >
                        پرداخت‌شده
                      </span>
                    ) : (
                      <span
                        className="chip border border-amber-200 bg-amber-50 text-amber-700"
                        title="مبلغ بدهی از سرویس دریافت نشده — با استعلام مجدد (یا اتصال حساب برق من) مبلغ دقیق نمایش داده می‌شود"
                      >
                        مبلغ نامشخص
                      </span>
                    )
                  ) : (
                    <span className="text-[0.75rem] text-slate-400">استعلام نشده</span>
                  )}
                </td>
                <td>
                  {reading ? (
                    <Link
                      href={`/meters/${meter.id}`}
                      title="مشاهدهٔ ریز مصرف ماهانه"
                      className="flex flex-col transition hover:opacity-75"
                    >
                      <span className="num flex items-center gap-1 text-[0.84rem] font-bold text-ink-900">
                        <Gauge className="size-3.5 text-sky-500" />
                        {formatKwh(reading.consumptionKwh)}
                      </span>
                      <span className="num text-[0.66rem] text-slate-400">
                        دوره قبل: {formatNumber(reading.previousConsumptionKwh)}
                      </span>
                    </Link>
                  ) : (
                    <span className="text-[0.75rem] text-slate-400">—</span>
                  )}
                </td>
                <td>
                  {reading ? (
                    <div className="flex flex-col gap-0.5">
                      <BillStatusChip status={reading.billStatus} />
                      <span className="text-[0.66rem] text-slate-400">
                        {reading.periodLabel || BILL_STATUS_LABELS[reading.billStatus]}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[0.75rem] text-slate-400">—</span>
                  )}
                </td>
                <td className="num whitespace-nowrap text-[0.76rem] text-slate-600">
                  {formatJalaliDate(reading?.dueDate)}
                </td>
                <td className="whitespace-nowrap text-[0.72rem] text-slate-500">
                  {meter.lastFetchedAt ? formatJalaliDateTime(meter.lastFetchedAt) : "—"}
                </td>
                <td>
                  <div className="flex items-center justify-center gap-1">
                    <button
                      type="button"
                      onClick={() => onRefreshOne(meter.id)}
                      disabled={isRefreshing}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:opacity-50"
                      title="استعلام مجدد این کنتور"
                      aria-label="استعلام مجدد"
                    >
                      {isRefreshing ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <RefreshCw className="size-4" />
                      )}
                    </button>
                    <Link
                      href={`/meters/${meter.id}`}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:border-sky-200 hover:bg-sky-50 hover:text-sky-700"
                      title="جزئیات کنتور"
                      aria-label="جزئیات کنتور"
                    >
                      <ArrowUpRight className="size-4" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => onDelete(meter)}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                      title="حذف از فهرست"
                      aria-label="حذف از فهرست"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function MeterTableSkeleton() {
  return (
    <div className="space-y-2 rounded-xl border border-slate-100 p-3">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="skeleton h-11 w-full rounded-lg" />
      ))}
    </div>
  );
}

export { formatToman };
