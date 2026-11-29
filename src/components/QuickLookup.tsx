"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  CircleDollarSign,
  Gauge,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { ConsumptionChart } from "@/components/ConsumptionChart";
import { BillStatusChip, SourceChip } from "@/components/ui";
import type { ToastKind } from "@/components/Toast";
import {
  formatJalaliDate,
  formatKwh,
  formatToman,
  toPersianDigits,
  validateIdentifier,
} from "@/lib/format";
import type { IdentifierType, MeterDTO, MeterSnapshot } from "@/lib/types";
import * as store from "@/lib/store";

type LookupResult = {
  snapshot: MeterSnapshot;
  existingMeterId: number | null;
  identifier: string;
  identifierType: IdentifierType;
};

export function QuickLookup({
  onAdded,
  pushToast,
  providerMode = "public",
}: {
  onAdded: (meter: MeterDTO) => void;
  pushToast: (kind: ToastKind, title: string, description?: string) => void;
  providerMode?: "public" | "live" | "demo";
}) {
  const [type, setType] = useState<IdentifierType>(providerMode === "public" ? "bill" : "meter");
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LookupResult | null>(null);

  async function lookup() {
    const validation = validateIdentifier(value);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await store.quickLookup(validation.value, type);
      setResult({
        snapshot: data.snapshot,
        existingMeterId: data.existingMeterId,
        identifier: data.identifier,
        identifierType: data.identifierType,
      });
    } catch (lookupError) {
      setError(lookupError instanceof Error ? lookupError.message : "استعلام ناموفق بود.");
    } finally {
      setLoading(false);
    }
  }

  async function addToList() {
    if (!result) return;
    setAdding(true);
    try {
      const added = await store.addMeterAndFetch({
        identifier: result.identifier,
        identifierType: result.identifierType,
      });
      onAdded(added.meter as MeterDTO);
      pushToast(
        "success",
        "کنتور به فهرست پایش اضافه شد",
        added.warning ?? "با زدن دکمه به‌روزرسانی، همه کنتورها استعلام می‌شوند.",
      );
      setResult((prev) => (prev ? { ...prev, existingMeterId: (added.meter as MeterDTO).id } : prev));
    } catch (addError) {
      pushToast("error", "افزودن ناموفق بود", addError instanceof Error ? addError.message : undefined);
    } finally {
      setAdding(false);
    }
  }

  function reset() {
    setValue("");
    setResult(null);
    setError(null);
  }

  return (
    <div className="rounded-3xl border border-white/25 bg-white/95 p-4 shadow-[0_30px_60px_-30px_rgba(2,18,32,0.8)] backdrop-blur sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[0.8rem] font-bold text-ink-800">
          <Sparkles className="size-4 text-brand-600" />
          استعلام سریع یک کنتور
        </div>
        <span
          className={`chip border ${
            providerMode === "demo"
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {providerMode === "demo" ? "آزمایشی" : "سامانه برق من"}
        </span>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        {(
          [
            { key: "meter", label: "شماره بدنه کنتور" },
            { key: "bill", label: "شناسه قبض" },
          ] as { key: IdentifierType; label: string }[]
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setType(tab.key)}
            className={`rounded-lg py-1.5 text-[0.76rem] font-semibold transition ${
              type === tab.key ? "bg-white text-ink-900 shadow-sm" : "text-slate-500 hover:text-ink-800"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void lookup();
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={type === "bill" ? "مثلاً ۱۲۳۴۵۶۷۸۹۰۱۲۳" : "مثلاً ۱۸۱۹۴۱۲۶۳۸۳۴۳"}
            inputMode="numeric"
            dir="ltr"
            className="field num pr-9 text-left"
            aria-label="شناسه کنتور یا قبض"
          />
        </div>
        <button type="submit" className="btn btn-primary sm:w-28" disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
          {loading ? "در حال استعلام" : "استعلام"}
        </button>
      </form>

      {providerMode === "public" && type === "meter" ? (
        <p className="m-0 mt-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[0.72rem] leading-5 text-amber-900">
          در حالت «بدون اتصال» فقط <strong className="font-bold">شناسه قبض</strong> قابل استعلام است؛ تبدیل شماره
          بدنه کنتور به شناسه قبض نیازمند ورود به حساب برق من است. شناسه قبض روی قبض کاغذی/پیامکی شما درج شده
          است (تهران: ارسال «۳*شماره بدنه» به ۵۰۰۰۴۰۱۲۱ — سراسر کشور: ۱۵۲۱).
        </p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[0.68rem] text-slate-400">
        <span>شناسه‌ها ۱۳ رقمی هستند؛ رقم‌های فارسی هم پذیرفته می‌شود.</span>
        <button
          type="button"
          onClick={() => {
            setType("meter");
            setValue("1819412638343");
            setError(null);
          }}
          className="font-semibold text-brand-700 hover:underline"
        >
          شماره نمونه: {toPersianDigits("1819412638343")}
        </button>
      </div>

      {error ? (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[0.76rem] text-rose-700">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <p className="m-0 leading-5">{error}</p>
        </div>
      ) : null}

      {result?.snapshot.degraded ? (
        <div className="animate-fade-up mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[0.74rem] leading-5 text-amber-900">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <p className="m-0">
            <strong className="font-bold">داده از مسیر جایگزین (پیشخوان ساپا) دریافت شد:</strong> نام مشترک، شماره
            کنتور و قرائت واقعی است اما «مبلغ بدهی» و «مهلت پرداخت» در این مسیر در دسترس نیست. برای بدهی دقیق،
            حساب برق من را در تنظیمات متصل کنید یا «پروکسی خروجی» داخل ایران تنظیم کنید.
          </p>
        </div>
      ) : null}

      {result && result.snapshot.source === "demo" ? (
        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[0.72rem] leading-5 text-rose-800">
          این نتیجه <strong className="font-extrabold">آزمایشی و ساختگی</strong> است و از سامانه برق من گرفته
          نشده؛ نام مشترک، استان و ارقام بدهی/مصرف واقعی نیستند. برای استعلام واقعی، ابتدا حساب برق من را در
          صفحه تنظیمات متصل کنید.
        </div>
      ) : null}

      {result ? (
        <div className="animate-fade-up mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-full bg-brand-100 text-brand-700">
                <UserRound className="size-4" />
              </span>
              <div>
                <p className="m-0 text-[0.8rem] font-bold text-ink-900">{result.snapshot.customerName}</p>
                <p className="num m-0 text-[0.68rem] text-slate-500">
                  {result.snapshot.province} · {result.snapshot.city} · {result.snapshot.tariffType} ·{" "}
                  {result.snapshot.phase}
                </p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <BillStatusChip status={result.snapshot.billStatus} />
              <SourceChip source={result.snapshot.source} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-rose-100 bg-white p-2.5">
              <p className="m-0 flex items-center gap-1 text-[0.66rem] text-slate-500">
                <CircleDollarSign className="size-3.5 text-rose-500" />
                میزان بدهی
              </p>
              <p
                className={`num m-0 mt-1 text-[1.02rem] font-extrabold ${
                  result.snapshot.debtAmount > 0 ? "text-rose-600" : "text-emerald-600"
                }`}
              >
                {result.snapshot.debtAmount > 0 ? formatToman(result.snapshot.debtAmount) : "بدون بدهی"}
              </p>
            </div>
            <div className="rounded-xl border border-sky-100 bg-white p-2.5">
              <p className="m-0 flex items-center gap-1 text-[0.66rem] text-slate-500">
                <Gauge className="size-3.5 text-sky-500" />
                مصرف {result.snapshot.periodLabel}
              </p>
              <p className="num m-0 mt-1 text-[1.02rem] font-extrabold text-ink-900">
                {formatKwh(result.snapshot.consumptionKwh)}
              </p>
            </div>
          </div>

          <div className="mt-2 rounded-xl border border-slate-200 bg-white p-2.5">
            <ConsumptionChart points={result.snapshot.history} compact />
          </div>

          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[0.7rem]">
            <p className="m-0 flex justify-between gap-2 text-slate-500">
              <span>شماره کنتور</span>
              <span className="num ltr font-semibold text-ink-800">{toPersianDigits(result.snapshot.meterNumber)}</span>
            </p>
            <p className="m-0 flex justify-between gap-2 text-slate-500">
              <span>شناسه قبض</span>
              <span className="num ltr font-semibold text-ink-800">{toPersianDigits(result.snapshot.billId)}</span>
            </p>
            <p className="m-0 flex justify-between gap-2 text-slate-500">
              <span>مهلت پرداخت</span>
              <span className="font-semibold text-ink-800">{formatJalaliDate(result.snapshot.dueDate)}</span>
            </p>
            <p className="m-0 flex justify-between gap-2 text-slate-500">
              <span>تاریخ قرائت</span>
              <span className="font-semibold text-ink-800">{formatJalaliDate(result.snapshot.lastReadingAt)}</span>
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {result.existingMeterId ? (
              <Link href={`/meters/${result.existingMeterId}`} className="btn btn-ghost flex-1">
                <BadgeCheck className="size-4 text-emerald-600" />
                در فهرست شماست — مشاهده جزئیات
                <ArrowLeft className="size-4" />
              </Link>
            ) : (
              <button type="button" onClick={() => void addToList()} className="btn btn-primary flex-1" disabled={adding}>
                {adding ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                افزودن به فهرست پایش
              </button>
            )}
            <button type="button" onClick={reset} className="btn btn-ghost">
              <RotateCcw className="size-4" />
              پاک کردن
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
