import { formatNumber, formatToman } from "@/lib/format";
import type { ConsumptionPoint } from "@/lib/types";

export function ConsumptionChart({
  points,
  compact = false,
}: {
  points: ConsumptionPoint[];
  compact?: boolean;
}) {
  if (!points.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-xs text-slate-400">
        داده مصرفی برای نمایش وجود ندارد.
      </div>
    );
  }

  const max = Math.max(...points.map((point) => point.consumptionKwh), 1);

  return (
    <div className={compact ? "flex items-end gap-1.5" : "flex items-end gap-2 sm:gap-3"}>
      {points.map((point, index) => {
        const ratio = Math.max(0.06, point.consumptionKwh / max);
        const isLast = index === points.length - 1;
        return (
          <div key={`${point.period}-${index}`} className="group flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span
              className={`num text-[0.62rem] font-bold ${isLast ? "text-brand-700" : "text-slate-400"}`}
            >
              {formatNumber(point.consumptionKwh)}
            </span>
            <div
              className={compact ? "flex h-14 w-full items-end" : "flex h-32 w-full items-end"}
              title={`${point.period} — ${formatNumber(point.consumptionKwh)} کیلووات‌ساعت — ${formatToman(
                point.amount,
              )}`}
            >
              <div
                className={`w-full rounded-t-md transition-all duration-300 group-hover:opacity-90 ${
                  isLast
                    ? "bg-gradient-to-t from-brand-600 to-brand-400"
                    : "bg-gradient-to-t from-slate-300 to-slate-200"
                }`}
                style={{ height: `${Math.round(ratio * 100)}%` }}
              />
            </div>
            <span className="max-w-full truncate text-[0.6rem] text-slate-400">{point.period}</span>
          </div>
        );
      })}
    </div>
  );
}
