"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  CalendarClock,
  Gauge,
  Loader2,
  MapPin,
  RefreshCw,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { formatJalaliDate, formatNumber, toPersianDigits } from "@/lib/format";
import * as store from "@/lib/store";
import type { LiveReadingDTO, MeterDTO } from "@/lib/types";

/**
 * قرائت زندهٔ کنتور — مستقیم از پیشخوان ساپا (بدون توکن، بدون فیلتر جغرافیایی).
 * شمارندهٔ واقعی کنتور، تاریخ قرائت، ضریب کنتور، تعداد روز دورهٔ جاری و
 * «مصرف پس از آخرین قرائت» (اختلاف شمارندهٔ زنده با شمارندهٔ قبض) را نشان می‌دهد.
 */
export function LiveReadingPanel({ meter }: { meter: MeterDTO }) {
  const [live, setLive] = useState<LiveReadingDTO | null>(null);
  const [fetchedAtMs, setFetchedAtMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await store.fetchLiveReading(meter.id);
      if (mountedRef.current) {
        setLive(result);
        /* زمان گرفتن در رویداد (نه رندر) — مبنای «روز از قرائت گذشته» */
        setFetchedAtMs(Date.now());
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : "قرائت زنده در دسترس نیست.");
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [meter.id]);

  useEffect(() => {
    mountedRef.current = true;
    /* بارگیری خودکار یک‌بار هنگام باز شدن صفحهٔ کنتور */
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => {
      mountedRef.current = false;
      clearTimeout(timer);
    };
  }, [load, meter.id]);

  const reading = meter.reading;
  const factor = live?.adjustmentFactor ?? null;
  const billRegisterSum = reading && reading.readingCurrent > 0 ? reading.readingCurrent : null;
  const registerDiff =
    live && billRegisterSum !== null ? Math.round((live.registerTotal - billRegisterSum) * 100) / 100 : null;
  const consumptionAfterReading =
    registerDiff !== null && registerDiff > 0 ? Math.round(registerDiff * (factor ?? 1) * 100) / 100 : null;
  const daysSinceReading =
    live?.lastReadIso && fetchedAtMs
      ? Math.max(0, Math.floor((fetchedAtMs - new Date(live.lastReadIso).getTime()) / 86400000))
      : null;
  const currentDailyAvg =
    live?.days && reading && reading.consumptionKwh > 0
      ? Math.round((reading.consumptionKwh / live.days) * 10) / 10
      : null;

  return (
    <section className="surface p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="m-0 flex items-center gap-1.5 text-[0.98rem] font-extrabold text-ink-900">
            <Activity className="size-4 text-emerald-500" />
            قرائت کنتور — شمارندهٔ واقعی (بدون اتصال به برق من)
          </h2>
          <p className="m-0 mt-1 text-[0.72rem] leading-5 text-slate-500">
            شمارندهٔ کنتور همان عددی است که الان روی صفحهٔ کنتور برق شما دیده می‌شود — همان ستون «قرائت» در
            قبض کاغذی. مصرف واقعی هر دوره = اختلاف دو شمارندهٔ متوالی × ضریب کنتور.
            {live?.fetchedAt ? ` آخرین به‌روزرسانی: ${formatJalaliDate(live.fetchedAt)}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="btn btn-outline inline-flex items-center gap-1.5 disabled:opacity-60"
        >
          {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          {loading ? "در حال دریافت…" : "به‌روزرسانی"}
        </button>
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[0.74rem] leading-6 text-amber-800">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <p className="m-0">
            قرائت زنده در دسترس نیست: {error}
          </p>
        </div>
      ) : null}

      {!error && !live && loading ? (
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-4 text-[0.76rem] text-slate-500">
          <Loader2 className="size-4 animate-spin" />
          در حال خواندن شمارندهٔ کنتور از پیشخوان…
        </div>
      ) : null}

      {!error && !live && !loading ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-4 text-[0.76rem] text-slate-500">
          قرائت زنده هنوز دریافت نشده است.
        </div>
      ) : null}

      {live ? (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3">
              <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
                <Gauge className="size-3.5 text-emerald-500" />
                جمع شمارنده‌ها (معمولی + اوج + کم‌باری)
              </p>
              <p className="num m-0 mt-1 text-[1.05rem] font-extrabold text-ink-900">
                {formatNumber(live.registerTotal)}
              </p>
              <p className="num m-0 mt-0.5 text-[0.66rem] text-slate-400">
                {factor ? `با ضریب ${toPersianDigits(String(factor))}: ${formatNumber(live.registerTotal * factor)}` : "بدون ضریب"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
                <CalendarClock className="size-3.5 text-sky-500" />
                تاریخ آخرین قرائت
              </p>
              <p className="num m-0 mt-1 text-[1.05rem] font-extrabold text-ink-900">
                {live.lastReadDate ? toPersianDigits(live.lastReadDate) : "—"}
              </p>
              <p className="num m-0 mt-0.5 text-[0.66rem] text-slate-400">
                {daysSinceReading !== null ? `${formatNumber(daysSinceReading)} روز از قرائت گذشته` : "—"}
                {live.days ? ` • دورهٔ جاری: ${formatNumber(live.days)} روز` : ""}
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
                <Zap className="size-3.5 text-amber-500" />
                مصرف پس از آخرین قرائت
              </p>
              <p className="num m-0 mt-1 text-[1.05rem] font-extrabold text-ink-900">
                {consumptionAfterReading !== null ? `${formatNumber(consumptionAfterReading)} kWh` : "—"}
              </p>
              <p className="m-0 mt-0.5 text-[0.66rem] text-slate-400">
                {consumptionAfterReading !== null
                  ? "اختلاف شمارندهٔ زنده با شمارندهٔ قبض"
                  : billRegisterSum === null
                    ? "برای محاسبه، اول استعلام بگیرید"
                    : "مصرف تازه‌ای پس از قرائت ثبت نشده"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <p className="m-0 flex items-center gap-1.5 text-[0.7rem] text-slate-500">
                <Activity className="size-3.5 text-violet-500" />
                میانگین روزانهٔ دورهٔ جاری
              </p>
              <p className="num m-0 mt-1 text-[1.05rem] font-extrabold text-ink-900">
                {currentDailyAvg !== null ? `${formatNumber(currentDailyAvg)} kWh` : "—"}
              </p>
              <p className="m-0 mt-0.5 text-[0.66rem] text-slate-400">
                {currentDailyAvg !== null ? "مصرف دورهٔ جاری ÷ روزهای دوره" : "دادهٔ روز دوره در دسترس نیست"}
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5 text-[0.7rem] text-slate-500">
            <span className="num ltr font-semibold text-ink-700">
              شناسه قبض: {toPersianDigits(live.billIdentifier)}
            </span>
            {live.serialNumber ? (
              <span className="num ltr">
                شماره بدنه کنتور: {toPersianDigits(live.serialNumber)}
              </span>
            ) : null}
            {live.customerName ? (
              <span className="flex items-center gap-1">
                <MapPin className="size-3.5 text-slate-400" />
                نام مشترک: {live.customerName}
              </span>
            ) : null}
            <span className="num ltr">
              شمارندهٔ معمولی: {formatNumber(live.registers.normal)} • اوج: {formatNumber(live.registers.peak)} • کم‌باری: {" "}
              {formatNumber(live.registers.low)}
            </span>
            {factor ? (
              <span className="num ltr">ضریب کنتور: {toPersianDigits(String(factor))} — مصرف واقعی = اختلاف شمارنده × این عدد</span>
            ) : null}
            {live.digitNumber ? (
              <span className="num ltr">تعداد رقم کنتور: {toPersianDigits(String(live.digitNumber))}</span>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
