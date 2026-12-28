import { formatNumber, formatToman, formatTomanShort } from "@/lib/format";
import type { ConsumptionPoint } from "@/lib/types";

/**
 * نمودار ستونی ریز مصرف — همهٔ دوره‌ها را نشان می‌دهد؛ برای تعداد زیادِ دوره،
 * نمودار افقی اسکرول می‌شود تا ستون‌ها خوانا بمانند.
 * variant="amount" همان داده را به‌شکل «مبلغ قابل پرداخت هر دوره» نشان می‌دهد.
 */
export function ConsumptionChart({
  points,
  compact = false,
  variant = "consumption",
}: {
  points: ConsumptionPoint[];
  compact?: boolean;
  variant?: "consumption" | "amount";
}) {
  if (!points.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-xs text-slate-400">
        {variant === "amount"
          ? "مبلغ دوره‌ها هنوز ثبت نشده است — با «دریافت ریز مصرف از برق من» مبلغ هر دوره هم می‌آید."
          : "داده مصرفی برای نمایش وجود ندارد."}
      </div>
    );
  }

  const isAmount = variant === "amount";
  const values = points.map((point) => (isAmount ? Math.max(0, point.amount) : Math.max(0, point.consumptionKwh)));
  const max = Math.max(...values, 1);
  const lastIndex = points.length - 1;
  const peakIndex = values.reduce((best, value, index) => (value > values[best] ? index : best), 0);
  const hasAnyValue = values.some((value) => value > 0);

  return (
    <div className="overflow-x-auto pb-1">
      <div className={compact ? "flex min-w-max items-end gap-1.5" : "flex min-w-max items-end gap-2"}>
        {points.map((point, index) => {
          const value = values[index];
          const ratio = Math.max(0.05, value / max);
          const isLast = index === lastIndex;
          const isPeak = index === peakIndex && values[peakIndex] > 0;
          const label = isAmount ? formatTomanShort(point.amount) : formatNumber(point.consumptionKwh);
          const barHeight = compact ? "h-14" : "h-32";
          const barWidth = compact ? "w-8" : "w-12";
          const barClass = isAmount
            ? isLast
              ? "bg-gradient-to-t from-rose-600 to-rose-400"
              : "bg-gradient-to-t from-rose-400/80 to-rose-300/80"
            : isLast
              ? "bg-gradient-to-t from-brand-600 to-brand-400"
              : isPeak
                ? "bg-gradient-to-t from-amber-500/90 to-amber-300/90"
                : "bg-gradient-to-t from-slate-300 to-slate-200";
          const tooltip = isAmount
            ? `${point.period} — مبلغ قابل پرداخت: ${formatToman(point.amount)}`
            : `${point.period} — ${formatNumber(point.consumptionKwh)} کیلووات‌ساعت — ${formatToman(point.amount)}`;
          return (
            <div key={`${point.period}-${index}`} className="group flex min-w-max flex-col items-center gap-1.5">
              <span
                className={`num whitespace-nowrap text-[0.62rem] font-bold ${
                  isLast ? "text-brand-700" : isPeak ? "text-amber-600" : "text-slate-400"
                }`}
              >
                {value > 0 ? label : "—"}
              </span>
              <div className={`flex ${barHeight} ${barWidth} items-end`} title={tooltip}>
                <div className={`w-full rounded-t-md transition-all duration-300 group-hover:opacity-90 ${barClass}`} style={{ height: `${Math.round(ratio * 100)}%` }} />
              </div>
              <span className="max-w-[3.5rem] truncate text-[0.6rem] text-slate-400" title={point.period}>
                {point.period}
              </span>
            </div>
          );
        })}
      </div>
      {isAmount && !hasAnyValue ? (
        <p className="m-0 mt-1 text-[0.66rem] text-slate-400">مبلغی برای دوره‌های بالا از سرویس دریافت نشده است.</p>
      ) : null}
    </div>
  );
}
