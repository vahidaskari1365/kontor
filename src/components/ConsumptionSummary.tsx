"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, CircleDollarSign, Download, Gauge, Loader2, TrendingDown, TrendingUp, Zap } from "lucide-react";
import { ConsumptionChart } from "@/components/ConsumptionChart";
import { ToastStack, useToasts } from "@/components/Toast";
import { formatKwh, formatNumber, formatToman, toPersianDigits } from "@/lib/format";
import * as store from "@/lib/store";
import type { ConsumptionPoint, MeterDTO } from "@/lib/types";

/** خلاصهٔ مصرف کنتور: آمار ماهانه، نمودار روند، جدول همهٔ دوره‌ها و دریافت سابقه از برق من */
export function ConsumptionSummary({
  meter,
  onUpdated,
}: {
  meter: MeterDTO;
  onUpdated?: () => void;
}) {
  const { toasts, push, dismiss } = useToasts();
  const [points, setPoints] = useState<ConsumptionPoint[]>(meter.reading?.history ?? []);
  const [fetching, setFetching] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const autoStarted = useRef(false);
  const fetchingRef = useRef(false);

  const stats = useMemo(() => {
    const current = points.length ? points[points.length - 1] : null;
    const previous = points.length > 1 ? points[points.length - 2] : null;
    const total = points.reduce((sum, point) => sum + point.consumptionKwh, 0);
    const average = points.length ? Math.round(total / points.length) : 0;
    const peak = points.length
      ? points.reduce(
          (best, point) => (point.consumptionKwh > best.consumptionKwh ? point : best),
          points[0],
        )
      : null;
    const changePct =
      current && previous && previous.consumptionKwh > 0
        ? Math.round(((current.consumptionKwh - previous.consumptionKwh) / previous.consumptionKwh) * 100)
        : null;
    /* دیماند ثبت‌شدهٔ سرویس؛ اگر نبود برآورد از متوسط بار دورهٔ جاری (kWh ÷ روز ÷ ۲۴) */
    const realDemand = meter.reading?.demandKw ?? null;
    const estimatedDemand =
      current?.days && current.days > 0
        ? Math.round((current.consumptionKwh / (current.days * 24)) * 10) / 10
        : null;
    /* مبلغ دورهٔ جاری — اگر نقطهٔ ریز مصرف مبلغ نداد، مبلغ خود استعلام قبض مبناست */
    const pointAmount = current?.amount ?? 0;
    const reading = meter.reading;
    const readingAmount = reading
      ? reading.debtAmount > 0
        ? reading.debtAmount
        : reading.paidAmount
      : 0;
    const isCurrentPaid = reading?.billStatus === "paid";
    return {
      current,
      previous,
      average,
      peak,
      changePct,
      count: points.length,
      realDemand,
      estimatedDemand,
      currentDailyAvg: current?.days && current.days > 0 ? Math.round((current.consumptionKwh / current.days) * 10) / 10 : null,
      currentAmount: pointAmount > 0 ? pointAmount : readingAmount,
      amountKnown: pointAmount > 0 || readingAmount > 0,
      isCurrentPaid,
      hasAnyAmount: points.some((point) => point.amount > 0),
    };
  }, [points, meter.reading]);

  const chartPoints = points;
  const tablePoints = [...points].reverse();

  const fetchHistory = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (fetchingRef.current) return;
      fetchingRef.current = true;
      setFetching(true);
      if (!options.silent) setProgress(null);
      try {
        const result = await store.fetchConsumptionHistory(meter.id, {
          onProgress: (done, total) => setProgress({ done, total }),
        });
        if (result.points.length) {
          setPoints(result.points);
          onUpdated?.();
        }
        if (!options.silent) {
          if (!result.fetchedBills) {
            push(
              "info",
              "قبض دورهٔ قبل پیدا نشد",
              "فهرست دوره‌های قبلی فقط از حساب برق من خوانده می‌شود؛ درگاه عمومی (پیشخوان) فقط قرائت آخر کنتور را می‌دهد. قرائت کنتور در کارت پایین همین صفحه همیشه بدون اتصال در دسترس است.",
            );
          } else {
            push(
              "success",
              "ریز مصرف به‌روز شد",
              `${toPersianDigits(String(result.points.length))} دوره برای این شناسه آماده است؛ مصرف، مبلغ قابل پرداخت و روزهای هر دوره در جدول ثبت شد.`,
            );
          }
        }
      } catch (error) {
        if (!options.silent) {
          push("error", "دریافت ریز مصرف ناموفق بود", error instanceof Error ? error.message : "خطای نامشخص");
        }
      } finally {
        fetchingRef.current = false;
        setFetching(false);
        setProgress(null);
      }
    },
    [meter.id, onUpdated, push],
  );

  /* با ورود به صفحهٔ شناسه، ریز مصرف خودکار خوانده می‌شود — «وارد هر شناسه شدم دوره‌هایش را ببینم»؛
     کش جزئیات قبض‌ها در مرورگر باعث می‌شود این کار بعد از بار اول چند لحظه‌ای بیشتر طول نکشد */
  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    const billId = (meter.reading?.billId ?? "").trim();
    if (!/^\d{8,}$/.test(billId)) return;
    /* خارج از موج رندر همگام افکت — جلوگیری از رندر آبشاری */
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void fetchHistory({ silent: true });
    });
    return () => {
      cancelled = true;
    };
  }, [fetchHistory, meter.reading?.billId]);

  return (
    <section className="surface p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="m-0 text-[0.98rem] font-extrabold text-ink-900">خلاصهٔ مصرف</h2>
          <p className="m-0 mt-1 text-[0.72rem] text-slate-500">
            ریز مصرف دوره‌به‌دورهٔ این شناسه / کنتور — مصرف، مبلغ قابل پرداخت و تعداد روز هر دوره
          </p>
        </div>
        <span className="chip border border-slate-200 bg-slate-50 text-slate-500">
          <Zap className="size-3.5 text-amber-500" />
          {formatNumber(stats.count)} دوره
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
          <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
            <Zap className="size-3.5 text-sky-500" />
            مصرف دورهٔ جاری
          </p>
          <p className="num m-0 mt-1 text-[1.05rem] font-extrabold text-ink-900">
            {stats.current && stats.current.consumptionKwh > 0
              ? formatKwh(stats.current.consumptionKwh)
              : meter.reading && meter.reading.consumptionKwh > 0
                ? formatKwh(meter.reading.consumptionKwh)
                : "—"}
          </p>
          <p className="num m-0 mt-0.5 text-[0.66rem] text-slate-400">
            {stats.previous && stats.previous.consumptionKwh > 0
              ? `دورهٔ قبل: ${formatNumber(stats.previous.consumptionKwh)}`
              : stats.current?.days
                ? `${formatNumber(stats.current.days)} روز از قرائت گذشته`
                : "مصرف واقعی از برق من یا ثبت دستی می‌آید"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
          <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
            <CircleDollarSign className="size-3.5 text-rose-500" />
            مبلغ قابل پرداخت دورهٔ جاری
          </p>
          <p
            className={`num m-0 mt-1 text-[1.05rem] font-extrabold ${
              stats.amountKnown
                ? stats.isCurrentPaid
                  ? "text-emerald-600"
                  : "text-rose-600"
                : "text-amber-600"
            }`}
          >
            {stats.amountKnown
              ? stats.isCurrentPaid
                ? `پرداخت‌شده — ${formatToman(stats.currentAmount)}`
                : formatToman(stats.currentAmount)
              : "مبلغ نامشخص"}
          </p>
          <p className="m-0 mt-0.5 text-[0.66rem] text-slate-400">
            {stats.amountKnown
              ? stats.isCurrentPaid
                ? "مبلغ قبض پرداخت‌شدهٔ همین دوره"
                : "بدهی همین دوره — قابل پرداخت"
              : "استعلام مجدد برای دریافت مبلغ لازم است"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
          <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
            <Gauge className="size-3.5 text-violet-500" />
            میانگین مصرف ماهانه
          </p>
          <p className="num m-0 mt-1 text-[1.05rem] font-extrabold text-ink-900">
            {stats.count && stats.average > 0 ? formatKwh(stats.average) : "—"}
          </p>
          <p className="num m-0 mt-0.5 text-[0.66rem] text-slate-400">
            {stats.count && stats.average > 0
              ? `بر اساس ${formatNumber(stats.count)} دوره`
              : "با دادهٔ دوره‌ها محاسبه می‌شود"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
          <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
            <TrendingUp className="size-3.5 text-amber-500" />
            دیماند
          </p>
          <p className="num m-0 mt-1 text-[1.05rem] font-extrabold text-ink-900">
            {stats.realDemand
              ? `${formatNumber(stats.realDemand)} kW`
              : stats.estimatedDemand !== null
                ? `≈ ${formatNumber(stats.estimatedDemand)} kW`
                : "—"}
          </p>
          <p className="m-0 mt-0.5 text-[0.66rem] text-slate-400">
            {stats.realDemand
              ? "دیماند ثبت‌شدهٔ سرویس"
              : stats.estimatedDemand !== null
                ? "برآورد از متوسط بار دورهٔ جاری"
                : "با دریافت روزهای دوره محاسبه می‌شود"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
          <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
            <CalendarClock className="size-3.5 text-emerald-500" />
            پرمصرف‌ترین دوره
          </p>
          <p className="num m-0 mt-1 text-[1.05rem] font-extrabold text-ink-900">
            {stats.peak && stats.peak.consumptionKwh > 0 ? formatKwh(stats.peak.consumptionKwh) : "—"}
          </p>
          <p className="m-0 mt-0.5 truncate text-[0.66rem] text-slate-400">
            {stats.peak && stats.peak.consumptionKwh > 0 ? stats.peak.period : "دوره‌ای با مصرف ثبت‌شده نیست"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
          <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
            {stats.changePct !== null && stats.changePct < 0 ? (
              <TrendingDown className="size-3.5 text-emerald-500" />
            ) : (
              <TrendingUp className="size-3.5 text-slate-400" />
            )}
            تغییر نسبت به دورهٔ قبل
          </p>
          <p
            className={`num m-0 mt-1 text-[1.05rem] font-extrabold ${
              stats.changePct === null
                ? "text-slate-400"
                : stats.changePct > 0
                  ? "text-rose-600"
                  : stats.changePct < 0
                    ? "text-emerald-600"
                    : "text-ink-900"
            }`}
          >
            {stats.changePct === null
              ? "—"
              : `${stats.changePct > 0 ? "+" : stats.changePct < 0 ? "−" : ""}${toPersianDigits(String(Math.abs(stats.changePct)))}٪`}
          </p>
          <p className="m-0 mt-0.5 text-[0.66rem] text-slate-400">
            {stats.changePct === null ? "دادهٔ دو دوره لازم است" : "مصرف این دوره در برابر دورهٔ قبل"}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <p className="m-0 mb-1.5 flex items-center gap-1 text-[0.74rem] font-bold text-slate-600">
          <Zap className="size-3.5 text-sky-500" />
          نمودار مصرف دوره‌ها (kWh)
        </p>
        <ConsumptionChart points={chartPoints} />
      </div>

      {stats.hasAnyAmount ? (
        <div className="mt-3">
          <p className="m-0 mb-1.5 flex items-center gap-1 text-[0.74rem] font-bold text-slate-600">
            <CircleDollarSign className="size-3.5 text-rose-500" />
            نمودار مبلغ قابل پرداخت هر دوره (تومان)
          </p>
          <ConsumptionChart points={chartPoints} variant="amount" />
        </div>
      ) : null}

      {stats.count <= 1 && !fetching ? (
        <p className="m-0 mt-3 text-[0.7rem] leading-5 text-slate-400">
          سابقهٔ دوره‌های قبل فقط از فهرست قبض حساب برق من خوانده می‌شود؛ درگاه‌های عمومی (پیشخوان) فقط قرائت آخر
          کنتور را می‌دهند. در عوض، با «ثبت دستی مبلغ و مصرف» می‌توانید دوره‌های قبلی را از روی قبض کاغذی یا
          پیامکی وارد کنید — همهٔ دوره‌ها همین‌جا انباشته می‌شود و نمودار، میانگین و پرمصرف‌ترین دوره از همان
          داده ساخته می‌شود.
        </p>
      ) : null}

      {tablePoints.length ? (
        <div className="mt-4 max-h-[480px] overflow-y-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[720px] border-collapse text-[0.76rem]">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-50 text-slate-500">
                <th className="rounded-r-lg px-2 py-1.5 text-right font-semibold">دوره</th>
                <th className="px-2 py-1.5 text-right font-semibold">شناسه قبض</th>
                <th className="px-2 py-1.5 text-right font-semibold">مصرف (kWh)</th>
                <th className="px-2 py-1.5 text-right font-semibold">روز</th>
                <th className="px-2 py-1.5 text-right font-semibold">میانگین روزانه (kWh)</th>
                <th className="px-2 py-1.5 text-right font-semibold">وضعیت</th>
                <th className="rounded-l-lg px-2 py-1.5 text-right font-semibold">مبلغ قابل پرداخت (تومان)</th>
              </tr>
            </thead>
            <tbody>
              {tablePoints.map((point, index) => (
                <tr
                  key={`${point.period}-${index}`}
                  className={index === 0 ? "border-t border-slate-100 bg-brand-50/30" : "border-t border-slate-100"}
                >
                  <td className="px-2 py-1.5 text-slate-600">{point.period}</td>
                  <td className="num ltr px-2 py-1.5 text-slate-500">
                    {point.billId ? toPersianDigits(point.billId) : "—"}
                  </td>
                  <td className="num px-2 py-1.5 font-semibold text-ink-900">
                    {point.consumptionKwh > 0 ? formatNumber(point.consumptionKwh) : "—"}
                  </td>
                  <td className="num px-2 py-1.5 text-slate-600">{point.days ? formatNumber(point.days) : "—"}</td>
                  <td className="num px-2 py-1.5 text-slate-600">
                    {point.days && point.days > 0 && point.consumptionKwh > 0
                      ? formatNumber(Math.round((point.consumptionKwh / point.days) * 10) / 10)
                      : "—"}
                  </td>
                  <td className="px-2 py-1.5">
                    {point.paid ? (
                      <span className="chip border border-emerald-200 bg-emerald-50 text-emerald-700">پرداخت‌شده</span>
                    ) : point.amount > 0 ? (
                      <span className="chip border border-rose-200 bg-rose-50 text-rose-700">بدهکار</span>
                    ) : (
                      <span className="chip border border-slate-200 bg-slate-50 text-slate-400">—</span>
                    )}
                  </td>
                  <td className="num px-2 py-1.5 font-semibold text-slate-700">
                    {point.amount > 0 ? (
                      point.paid ? (
                        <span className="text-emerald-600">{formatNumber(point.amount)}</span>
                      ) : (
                        <span className="text-rose-600">{formatNumber(point.amount)}</span>
                      )
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5">
        <p className="m-0 flex items-center gap-1.5 text-[0.72rem] leading-5 text-slate-500">
          <Download className="size-3.5 shrink-0 text-brand-600" />
          قبض‌های دوره‌های قبلِ همین اشتراک (۷ رقم اول شناسه قبض مشترک است) از برق من خوانده می‌شود — تا هر تعداد
          دوره‌ای که در فهرست قبوض حساب موجود باشد. شناسه قبض و مبلغ هر دوره در جدول بالا ثبت می‌شود.
        </p>
        <button
          type="button"
          onClick={() => void fetchHistory()}
          disabled={fetching}
          className="btn btn-primary inline-flex items-center gap-1.5 disabled:opacity-60"
        >
          {fetching ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          {fetching
            ? progress
              ? `در حال خواندن قبوض… ${formatNumber(progress.done)} / ${formatNumber(progress.total)}`
              : "در حال خواندن قبوض…"
            : "به‌روزرسانی ریز مصرف از برق من"}
        </button>
      </div>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </section>
  );
}
