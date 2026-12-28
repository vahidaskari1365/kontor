"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  ArrowRight,
  CalendarClock,
  CircleDollarSign,
  Gauge,
  Loader2,
  MapPin,
  ReceiptText,
  Sparkles,
  TriangleAlert,
  UserRound,
  Wallet,
  Waypoints,
} from "lucide-react";
import { ConsumptionSummary } from "@/components/ConsumptionSummary";
import { LiveReadingPanel } from "@/components/LiveReading";
import { ManualEntry } from "@/components/ManualEntry";
import { MeterActions } from "@/components/MeterActions";
import { BillStatusChip, IdentifierTypeChip, InfoRow, MeterStatusChip } from "@/components/ui";
import {
  formatJalaliDate,
  formatJalaliDateTime,
  formatKwh,
  formatNumber,
  formatToman,
  toPersianDigits,
} from "@/lib/format";
import * as store from "@/lib/store";
import type { MeterDTO, ReadingDTO } from "@/lib/types";

export default function MeterDetailPage() {
  const params = useParams<{ id: string }>();
  const meterId = Number(params?.id);
  const valid = Number.isInteger(meterId) && meterId > 0;

  const [loading, setLoading] = useState(true);
  const [meter, setMeter] = useState<MeterDTO | null>(null);
  const [history, setHistory] = useState<ReadingDTO[]>([]);

  const reload = useCallback(async () => {
    if (!valid) return;
    const dto = await store.getMeterById(meterId);
    setMeter(dto);
    if (dto) {
      setHistory(await store.getMeterHistory(meterId));
    }
    setLoading(false);
  }, [meterId, valid]);

  useEffect(() => {
    /* فراخوانی در microtask — setState درون callback انجام می‌شود نه مستقیم در بدنهٔ افکت */
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void reload();
    });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  if (!valid) {
    return <NotFoundBox />;
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-500">
        <Loader2 className="size-5 animate-spin" />
        <span className="ms-2 text-[0.8rem]">در حال خواندن داده‌های محلی...</span>
      </div>
    );
  }

  if (!meter) {
    return (
      <div className="space-y-4">
        <NotFoundBox />
        <p className="m-0 text-center text-[0.76rem] text-slate-500">
          اگر تا حالا کنتورها را در این مرورگر ثبت نکرده‌اید، داده‌های مرورگرهای دیگر اینجا نمایش داده
          نمی‌شود؛ داده‌ها در پایگاه‌داده محلی همین مرورگر ذخیره می‌شوند.
        </p>
      </div>
    );
  }

  const reading = meter.reading;
  const title = meter.label || reading?.customerName || `کنتور ${toPersianDigits(meter.identifier)}`;
  /* حالت نمایش مبلغ: بدهکار / پرداخت‌شده / نامشخص (سرویس مبلغ نداده — استعلام مجدد لازم است) */
  const debtState = !reading
    ? "unknown"
    : reading.debtAmount > 0
      ? "debtor"
      : reading.billStatus === "paid" || reading.paidAmount > 0
        ? "clear"
        : "unknown";
  const priceTitle = debtState === "debtor" ? "مبلغ قابل پرداخت (بدهی فعلی)" : debtState === "clear" ? "مبلغ قبض" : "مبلغ بدهی";

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-[0.76rem] text-slate-500">
        <Link href="/" className="flex items-center gap-1 font-semibold text-brand-700 hover:underline">
          <ArrowRight className="size-4" />
          داشبورد
        </Link>
        <span className="text-slate-300">/</span>
        <span>جزئیات کنتور</span>
      </div>

      <section className="surface overflow-hidden">
        <div className="hero-gradient relative px-5 py-5 text-white sm:px-6">
          <div className="hero-grid pointer-events-none absolute inset-0" />
          <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <IdentifierTypeChip type={meter.identifierType} />
                <MeterStatusChip status={meter.status} />
                {meter.groupName ? (
                  <span className="chip border border-white/20 bg-white/10 text-white/80">{meter.groupName}</span>
                ) : null}
              </div>
              <h1 className="m-0 text-[1.35rem] font-extrabold sm:text-[1.6rem]">{title}</h1>
              <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.74rem] text-white/65">
                <span className="num ltr font-semibold text-white/90">
                  شناسه: {toPersianDigits(meter.identifier)}
                </span>
                <span>·</span>
                <span>
                  آخرین استعلام: {meter.lastFetchedAt ? formatJalaliDateTime(meter.lastFetchedAt) : "هنوز انجام نشده"}
                </span>
                {reading?.periodLabel ? (
                  <>
                    <span>·</span>
                    <span>دوره: {reading.periodLabel}</span>
                  </>
                ) : null}
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/95 p-3 text-ink-900 shadow-lg">
              <p className="m-0 text-[0.7rem] font-semibold text-slate-500">{priceTitle}</p>
              {debtState === "debtor" && reading ? (
                <p className="num m-0 mt-0.5 text-[1.45rem] font-extrabold text-rose-600">
                  {formatToman(reading.debtAmount)}
                </p>
              ) : debtState === "clear" && reading ? (
                <p className="num m-0 mt-0.5 text-[1.45rem] font-extrabold text-emerald-600">
                  {reading.paidAmount > 0 ? `پرداخت‌شده — ${formatToman(reading.paidAmount)}` : "بدون بدهی"}
                </p>
              ) : (
                <p className="m-0 mt-0.5 text-[1.05rem] font-extrabold text-amber-600">مبلغ نامشخص</p>
              )}
              {debtState === "unknown" ? (
                <p className="m-0 mt-0.5 text-[0.62rem] leading-4 text-slate-400">
                  دکمهٔ «استعلام مجدد» مبلغ دقیق را می‌آورد
                </p>
              ) : null}
              <div className="mt-1.5">
                {reading ? <BillStatusChip status={reading.billStatus} /> : <span className="chip border border-slate-200 bg-slate-50 text-slate-500">استعلام نشده</span>}
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 sm:px-6">
          <p className="m-0 flex items-center gap-1.5 text-[0.76rem] text-slate-500">
            <Sparkles className="size-4 text-amber-500" />
            برای دریافت اطلاعات جدید، دکمه «استعلام مجدد» را بزنید.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <ManualEntry meter={meter} onDone={() => void reload()} />
            <MeterActions meter={meter} onDone={() => void reload()} />
          </div>
        </div>
      </section>

      {reading?.source === "demo" ? (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-[0.8rem] text-rose-800">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <p className="m-0 leading-6">
            <strong className="font-extrabold">این اطلاعات ساختگی است.</strong> نرم‌افزار در حالت آزمایشی، نام
            مشترک، استان، تعرفه و ارقام بدهی/مصرف را خودش تولید می‌کند. برای داده واقعی، حساب برق من را در
            صفحه تنظیمات متصل کنید.
          </p>
        </div>
      ) : null}

      {meter.lastError ? (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[0.8rem] text-rose-800">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="m-0 font-bold">آخرین استعلام با خطا مواجه شد</p>
            <p className="m-0 mt-1 leading-6">{meter.lastError}</p>
            <Link href="/settings" className="mt-1 inline-block font-semibold underline">
              بررسی تنظیمات اتصال
            </Link>
          </div>
        </div>
      ) : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="surface p-4">
          <p className="m-0 flex items-center gap-1.5 text-[0.72rem] text-slate-500">
            <Gauge className="size-4 text-sky-500" />
            مصرف دوره جاری
          </p>
          <p className="num m-0 mt-1.5 text-[1.2rem] font-extrabold text-ink-900">
            {reading && reading.consumptionKwh > 0 ? formatKwh(reading.consumptionKwh) : "—"}
          </p>
          <p className="num m-0 mt-1 text-[0.68rem] text-slate-400">
            {reading && reading.previousConsumptionKwh > 0
              ? `دوره قبل: ${formatNumber(reading.previousConsumptionKwh)}`
              : "مصرف واقعی فقط از برق من یا ثبت دستی می‌آید"}
          </p>
        </div>
        <div className="surface p-4">
          <p className="m-0 flex items-center gap-1.5 text-[0.72rem] text-slate-500">
            <Waypoints className="size-4 text-violet-500" />
            قرائت کنتور
          </p>
          <p className="num m-0 mt-1.5 text-[1.2rem] font-extrabold text-ink-900">
            {reading && reading.readingCurrent > 0 ? formatNumber(reading.readingCurrent) : "—"}
          </p>
          <p className="num m-0 mt-1 text-[0.68rem] text-slate-400">
            {reading && reading.readingPrevious > 0
              ? `قرائت قبلی: ${formatNumber(reading.readingPrevious)}`
              : "جمع شمارنده‌های کنتور — در کارت قرائت زیر تفکیک شده"}
            {reading?.demandKw ? ` • دیماند: ${formatNumber(reading.demandKw)} kW` : ""}
          </p>
        </div>
        <div className="surface p-4">
          <p className="m-0 flex items-center gap-1.5 text-[0.72rem] text-slate-500">
            <Wallet className="size-4 text-emerald-500" />
            پرداخت‌شده این دوره
          </p>
          <p className="num m-0 mt-1.5 text-[1.2rem] font-extrabold text-ink-900">
            {reading && reading.paidAmount > 0 ? formatToman(reading.paidAmount) : "—"}
          </p>
          <p className="m-0 mt-1 text-[0.68rem] text-slate-400">
            آخرین پرداخت: {reading && reading.lastPaymentAt ? formatJalaliDate(reading.lastPaymentAt) : "—"}
          </p>
        </div>
        <div className="surface p-4">
          <p className="m-0 flex items-center gap-1.5 text-[0.72rem] text-slate-500">
            <CalendarClock className="size-4 text-amber-500" />
            مهلت پرداخت
          </p>
          <p className="num m-0 mt-1.5 text-[1.05rem] font-extrabold text-ink-900">
            {reading?.dueDate ? formatJalaliDate(reading.dueDate) : "—"}
          </p>
          <p className="m-0 mt-1 text-[0.68rem] text-slate-400">
            {reading?.dueDate
              ? "مهلت واقعی از برق من"
              : "مهلت فقط از برق من می‌آید"}
            {reading?.lastReadingAt ? ` • تاریخ قرائت: ${formatJalaliDate(reading.lastReadingAt)}` : ""}
          </p>
        </div>
      </section>

      <LiveReadingPanel meter={meter} />

      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <ConsumptionSummary meter={meter} onUpdated={() => void reload()} />

        <div className="space-y-4">
          <section className="surface p-4 sm:p-5">
            <h2 className="m-0 mb-2 flex items-center gap-1.5 text-[0.98rem] font-extrabold text-ink-900">
              <UserRound className="size-4 text-brand-600" />
              اطلاعات مشترک
            </h2>
            <dl className="m-0">
              <InfoRow label="نام مشترک" value={reading?.customerName || "—"} />
              <InfoRow label="کد اشتراک" value={<span className="num">{reading?.customerCode || "—"}</span>} />
              <InfoRow
                label="نوع تعرفه"
                value={reading ? `${reading.tariffType} · ${reading.phase}` : "—"}
              />
              <InfoRow
                label="استان / شهر"
                value={
                  <span className="flex items-center gap-1">
                    <MapPin className="size-3.5 text-slate-400" />
                    {reading ? `${reading.province} / ${reading.city}` : "—"}
                  </span>
                }
              />
              <InfoRow label="نشانی" value={<span className="text-[0.76rem] leading-5">{reading?.address || "—"}</span>} />
              <InfoRow label="شرکت توزیع" value={reading?.companyName || "—"} />
            </dl>
          </section>

          <section className="surface p-4 sm:p-5">
            <h2 className="m-0 mb-2 flex items-center gap-1.5 text-[0.98rem] font-extrabold text-ink-900">
              <ReceiptText className="size-4 text-brand-600" />
              اطلاعات قبض و کنتور
            </h2>
            <dl className="m-0">
              <InfoRow
                label="شماره بدنه کنتور"
                value={<span className="num ltr">{reading ? toPersianDigits(reading.meterNumber) : "—"}</span>}
              />
              <InfoRow
                label="شناسه قبض"
                value={<span className="num ltr">{reading ? toPersianDigits(reading.billId) : "—"}</span>}
              />
              <InfoRow
                label="شناسه پرداخت"
                value={<span className="num ltr">{reading?.paymentId ? toPersianDigits(reading.paymentId) : "—"}</span>}
              />
              <InfoRow label="دوره قبض" value={reading?.periodLabel || "—"} />
              <InfoRow
                label="دیماند ثبت‌شده"
                value={
                  reading?.demandKw ? (
                    <span className="num">{formatNumber(reading.demandKw)} kW</span>
                  ) : (
                    <span className="text-slate-400">از سرویس ارسال نشده</span>
                  )
                }
              />
              <InfoRow label="وضعیت قبض" value={reading ? <BillStatusChip status={reading.billStatus} /> : "—"} />
              <InfoRow label="تاریخ صدور" value={formatJalaliDate(reading?.issueDate)} />
              <InfoRow label="مهلت پرداخت" value={formatJalaliDate(reading?.dueDate)} />
            </dl>
          </section>
        </div>
      </div>

      <section className="surface p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-[0.98rem] font-extrabold text-ink-900">تاریخچه استعلام‌ها</h2>
            <p className="m-0 mt-1 text-[0.72rem] text-slate-500">
              هر بار استعلام، یک نسخه از اطلاعات بدهی و مصرف در همین مرورگر ذخیره می‌شود؛ صفر یعنی آن مقدار در آن استعلام از سرویس نیامده.
            </p>
          </div>
          <span className="chip border border-slate-200 bg-slate-50 text-slate-500">
            <CircleDollarSign className="size-3.5" />
            {formatNumber(history.length)} استعلام
          </span>
        </div>

        {history.length ? (
          <div className="table-wrap max-h-96 overflow-y-auto">
            <table className="data-table min-w-[620px]">
              <thead>
                <tr>
                  <th>زمان استعلام</th>
                  <th>دوره</th>
                  <th>بدهی (تومان)</th>
                  <th>مصرف (kWh)</th>
                  <th>وضعیت قبض</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => (
                  <tr key={item.id}>
                    <td className="num whitespace-nowrap text-slate-600">{formatJalaliDateTime(item.fetchedAt)}</td>
                    <td className="text-slate-600">{item.periodLabel || "—"}</td>
                    <td className="num font-semibold text-ink-900">{formatNumber(item.debtAmount)}</td>
                    <td className="num text-slate-600">{formatNumber(item.consumptionKwh)}</td>
                    <td>
                      <BillStatusChip status={item.billStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
            <p className="m-0 text-[0.82rem] font-semibold text-ink-900">هنوز استعلامی ثبت نشده است</p>
            <p className="m-0 mt-1 text-[0.74rem] text-slate-500">
              با زدن دکمه «استعلام مجدد» بدهی و مصرف را دریافت کنید.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

function NotFoundBox() {
  return (
    <div className="mx-auto mt-10 max-w-md text-center">
      <div className="surface p-6">
        <h1 className="m-0 text-[1.1rem] font-extrabold text-ink-900">کنتور پیدا نشد</h1>
        <p className="m-0 mt-2 text-[0.78rem] leading-6 text-slate-500">
          شناسه وارد شده معتبر نیست یا این کنتور در پایگاه‌داده محلی این مرورگر ثبت نشده است.
        </p>
        <Link href="/" className="btn btn-primary mt-4 inline-flex">
          <ArrowRight className="size-4" />
          بازگشت به داشبورد
        </Link>
      </div>
    </div>
  );
}
