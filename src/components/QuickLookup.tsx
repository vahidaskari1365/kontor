"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Activity,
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
import { BillStatusChip } from "@/components/ui";
import type { ToastKind } from "@/components/Toast";
import {
  formatJalaliDate,
  formatKwh,
  formatNumber,
  formatToman,
  toPersianDigits,
  validateIdentifier,
} from "@/lib/format";
import type { ConsumptionPoint, IdentifierType, LiveReadingDTO, MeterDTO, MeterSnapshot } from "@/lib/types";
import * as store from "@/lib/store";

type LookupResult = {
  snapshot: MeterSnapshot;
  existingMeterId: number | null;
  identifier: string;
  identifierType: IdentifierType;
};

type HistoryState = {
  loading: boolean;
  loadedOnce: boolean;
  points: ConsumptionPoint[];
  fetchedBills: number;
  acceptedBills: number;
  error: string | null;
};

const IDLE_HISTORY: HistoryState = {
  loading: false,
  loadedOnce: false,
  points: [],
  fetchedBills: 0,
  acceptedBills: 0,
  error: null,
};

type LiveState = {
  loading: boolean;
  data: LiveReadingDTO | null;
  error: string | null;
};

/** وضعیت نمایش مبلغ: بدهکار / پرداخت‌شده / نامشخص (سرویس مبلغ نداده) */
function priceStateOf(snapshot: MeterSnapshot): "debtor" | "paid" | "unknown" {
  if (snapshot.debtAmount > 0) return "debtor";
  if (snapshot.billStatus === "paid" || snapshot.paidAmount > 0) return "paid";
  return "unknown";
}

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
  const [history, setHistory] = useState<HistoryState>(IDLE_HISTORY);
  const [live, setLive] = useState<LiveState>({ loading: false, data: null, error: null });
  /* قیمت بدون سرویس — رمزگشایی مبلغ از شناسه پرداخت روی خود قبض */
  const [payOpen, setPayOpen] = useState(false);
  const [payValue, setPayValue] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  async function lookup() {
    const validation = validateIdentifier(value);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    setHistory(IDLE_HISTORY);
    setLive({ loading: false, data: null, error: null });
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

  /* با هر استعلام موفق، ریز مصرف همان شناسه (همهٔ دوره‌های موجود در قبوض حساب)
     خودکار خوانده می‌شود — «وارد هر شناسه شدم، دوره‌های قبل را ببینم» */
  useEffect(() => {
    if (!result) return;
    let cancelled = false;
    const billId = (result.snapshot.billId ?? "").trim();
    const snapshot = result.snapshot;
    const currentPoint: ConsumptionPoint = {
      period: snapshot.periodLabel || "دوره جاری",
      consumptionKwh: Math.max(0, Math.round(snapshot.consumptionKwh ?? 0)),
      amount: snapshot.debtAmount > 0 ? snapshot.debtAmount : snapshot.paidAmount,
      paid: snapshot.billStatus === "paid",
      ...(snapshot.readingCurrent > 0 ? { registers: Math.round(snapshot.readingCurrent) } : {}),
      ...(billId ? { billId } : {}),
    };
    const run = async () => {
      /* خارج از موج رندر همگام افکت — جلوگیری از رندر آبشاری */
      await Promise.resolve();
      if (cancelled) return;
      setHistory({ ...IDLE_HISTORY, loading: true, loadedOnce: true });
      try {
        const meterDto = await store.findMeterDTOByIdentifier(result.identifier);
        const meterBillId = (meterDto?.reading?.billId ?? "").trim();
        const res =
          meterDto?.id && /^\d{8,}$/.test(meterBillId)
            ? await store.fetchConsumptionHistory(meterDto.id)
            : /^\d{8,}$/.test(billId)
              ? await store.fetchConsumptionHistoryByBill(billId, { currentPoint })
              : { points: [] as ConsumptionPoint[], fetchedBills: 0, acceptedBills: 0 };
        if (cancelled) return;
        setHistory({
          loading: false,
          loadedOnce: true,
          points: res.points,
          fetchedBills: res.fetchedBills,
          acceptedBills: res.acceptedBills,
          error: null,
        });
      } catch (historyError) {
        if (cancelled) return;
        setHistory({
          ...IDLE_HISTORY,
          loadedOnce: true,
          error: historyError instanceof Error ? historyError.message : "دریافت ریز مصرف ناموفق بود.",
        });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [result]);

  async function loadHistoryManually() {
    if (!result || history.loading) return;
    const billId = (result.snapshot.billId ?? "").trim();
    setHistory({ ...IDLE_HISTORY, loading: true, loadedOnce: true });
    try {
      const meterDto = await store.findMeterDTOByIdentifier(result.identifier);
      const meterBillId = (meterDto?.reading?.billId ?? "").trim();
      const res =
        meterDto?.id && /^\d{8,}$/.test(meterBillId)
          ? await store.fetchConsumptionHistory(meterDto.id)
          : /^\d{8,}$/.test(billId)
            ? await store.fetchConsumptionHistoryByBill(billId)
            : { points: [] as ConsumptionPoint[], fetchedBills: 0, acceptedBills: 0 };
      setHistory({
        loading: false,
        loadedOnce: true,
        points: res.points,
        fetchedBills: res.fetchedBills,
        acceptedBills: res.acceptedBills,
        error: null,
      });
    } catch (historyError) {
      setHistory({
        ...IDLE_HISTORY,
        loadedOnce: true,
        error: historyError instanceof Error ? historyError.message : "دریافت ریز مصرف ناموفق بود.",
      });
    }
  }

  async function loadLive() {
    if (!result || live.loading) return;
    const billId = (result.snapshot.billId ?? "").trim();
    setLive({ loading: true, data: null, error: null });
    try {
      const data = await store.fetchLiveReadingForIdentifier(billId);
      setLive({ loading: false, data, error: null });
    } catch (liveError) {
      setLive({
        loading: false,
        data: null,
        error: liveError instanceof Error ? liveError.message : "قرائت زنده در دسترس نیست.",
      });
    }
  }

  async function decodePaymentAmount() {
    if (!result || payBusy) return;
    setPayBusy(true);
    setPayError(null);
    try {
      const { amountToman } = await store.applyPaymentIdAmount(result.identifier, payValue);
      pushToast(
        "success",
        "مبلغ قبض رمزگشایی و ثبت شد",
        `${formatToman(amountToman)} — از شناسه پرداخت همان قبض، بدون نیاز به هیچ سرویسی.`,
      );
      setPayValue("");
      setPayOpen(false);
      /* نتیجهٔ استعلام با مبلغ تازه به‌روز می‌شود — افکت ریز مصرف هم دوباره خوانده می‌شود */
      setResult((prev) =>
        prev
          ? {
              ...prev,
              snapshot: {
                ...prev.snapshot,
                debtAmount: prev.snapshot.debtAmount > 0 ? prev.snapshot.debtAmount : amountToman,
                paymentId: prev.snapshot.paymentId || payValue,
              },
            }
          : prev,
      );
    } catch (payError) {
      setPayError(payError instanceof Error ? payError.message : "رمزگشایی مبلغ ناموفق بود.");
    } finally {
      setPayBusy(false);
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
    setHistory(IDLE_HISTORY);
    setLive({ loading: false, data: null, error: null });
    setPayOpen(false);
    setPayValue("");
    setPayError(null);
  }

  const snapshot = result?.snapshot;
  const priceState = snapshot ? priceStateOf(snapshot) : "unknown";
  /* دوره‌های بدون هیچ دادهٔ واقعی (مصرف و مبلغ هر دو نامعلوم) نمایش داده نمی‌شوند —
     فقط دوره‌هایی که حداقل یکی از دو مقدارشان معلوم است */
  const visiblePoints = history.points.filter((point) => point.consumptionKwh > 0 || point.amount > 0);
  /* مصرف زندهٔ تخمینی = (شمارندهٔ زنده − شمارندهٔ قبض) × ضریب کنتور */
  const liveConsumption =
    live.data && snapshot && snapshot.readingCurrent > 0
      ? (() => {
          const diff = Math.round((live.data.registerTotal - snapshot.readingCurrent) * 100) / 100;
          return diff > 0 ? Math.round(diff * (live.data.adjustmentFactor ?? 1) * 10) / 10 : null;
        })()
      : null;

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
            حساب برق من را در تنظیمات متصل کنید، یا شناسه پرداخت روی خود قبض را در کادر «قیمت از روی خود قبض»
            پایین وارد کنید — مبلغ بدون هیچ سرویسی و بدون هیچ اتصالی رمزگشایی می‌شود.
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

      {result && snapshot ? (
        <div className="animate-fade-up mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-full bg-brand-100 text-brand-700">
                <UserRound className="size-4" />
              </span>
              <div>
                <p className="m-0 text-[0.8rem] font-bold text-ink-900">{snapshot.customerName}</p>
                <p className="num m-0 text-[0.68rem] text-slate-500">
                  {snapshot.province} · {snapshot.city} · {snapshot.tariffType} ·{" "}
                  {snapshot.phase}
                </p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <BillStatusChip status={snapshot.billStatus} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-slate-100 bg-white p-2.5">
              <p className="m-0 flex items-center gap-1 text-[0.66rem] text-slate-500">
                <CircleDollarSign className="size-3.5 text-rose-500" />
                {priceState === "debtor" ? "مبلغ قابل پرداخت (بدهی)" : "مبلغ قبض"}
              </p>
              <p
                className={`num m-0 mt-1 text-[1.02rem] font-extrabold ${
                  priceState === "debtor" ? "text-rose-600" : priceState === "paid" ? "text-emerald-600" : "text-amber-600"
                }`}
              >
                {priceState === "debtor"
                  ? formatToman(snapshot.debtAmount)
                  : priceState === "paid"
                    ? snapshot.paidAmount > 0
                      ? `پرداخت‌شده — ${formatToman(snapshot.paidAmount)}`
                      : "پرداخت‌شده"
                    : "مبلغ از سرویس دریافت نشد"}
              </p>
              {priceState === "unknown" ? (
                <p className="m-0 mt-0.5 text-[0.62rem] leading-4 text-amber-700">
                  دوباره استعلام بگیرید یا حساب برق من را متصل کنید
                </p>
              ) : null}
            </div>
            <div className="rounded-xl border border-sky-100 bg-white p-2.5">
              <p className="m-0 flex items-center gap-1 text-[0.66rem] text-slate-500">
                <Gauge className="size-3.5 text-sky-500" />
                مصرف {snapshot.periodLabel}
              </p>
              <p className="num m-0 mt-1 text-[1.02rem] font-extrabold text-ink-900">
                {snapshot.consumptionKwh > 0
                  ? formatKwh(snapshot.consumptionKwh)
                  : "—"}
              </p>
              <p className="m-0 mt-0.5 text-[0.62rem] text-slate-400">
                {snapshot.consumptionKwh > 0
                  ? "مصرف همین دوره بر اساس کیلووات‌ساعت"
                  : "مصرف این دوره از مسیر جایگزین نمی‌آید — با هر استعلام بعدی، از اختلاف شمارنده‌ها محاسبه می‌شود"}
              </p>
            </div>
          </div>

          {/* قیمت بدون سرویس — شناسه پرداخت روی قبض کاغذی/پیامکی همان دوره */}
          {snapshot.degraded || priceState === "unknown" ? (
            <div className="mt-2 rounded-xl border border-violet-100 bg-violet-50/50 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="m-0 text-[0.72rem] font-bold text-ink-800">قیمت از روی خود قبض — بدون نیاز به هیچ سرویسی</p>
                <button
                  type="button"
                  onClick={() => setPayOpen((prev) => !prev)}
                  className="text-[0.66rem] font-semibold text-violet-700 hover:underline"
                >
                  {payOpen ? "بستن" : "ورود شناسه پرداخت"}
                </button>
              </div>
              <p className="m-0 mt-1 text-[0.66rem] leading-5 text-slate-500">
                شناسه پرداخت روی قبض کاغذی یا پیامک همین دوره است؛ مبلغ داخل خودِ شناسه رمزگذاری شده و با
                رقم کنترل اعتبارسنجی می‌شود — عدد اشتباه ممکن نیست و هیچ اتصالی لازم نیست.
              </p>
              {payOpen ? (
                <div className="mt-2">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      value={payValue}
                      onChange={(event) => setPayValue(event.target.value)}
                      inputMode="numeric"
                      dir="ltr"
                      placeholder="شناسه پرداخت ۱۳ تا ۱۴ رقمی"
                      className="field num flex-1 text-left"
                      aria-label="شناسه پرداخت قبض"
                    />
                    <button
                      type="button"
                      onClick={() => void decodePaymentAmount()}
                      disabled={payBusy || !payValue.trim()}
                      className="btn btn-primary sm:w-32"
                    >
                      {payBusy ? <Loader2 className="size-4 animate-spin" /> : null}
                      {payBusy ? "در حال رمزگشایی" : "رمزگشایی مبلغ"}
                    </button>
                  </div>
                  {payError ? (
                    <p className="m-0 mt-1.5 text-[0.68rem] leading-5 text-rose-700">{payError}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* ریز مصرف شناسه — همهٔ دوره‌های موجود در قبوض حساب برق من */}
          <div className="mt-2 rounded-xl border border-slate-200 bg-white p-2.5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
              <p className="m-0 text-[0.72rem] font-bold text-ink-800">ریز مصرف دوره‌های قبلی همین شناسه</p>
              <button
                type="button"
                onClick={() => void loadHistoryManually()}
                disabled={history.loading}
                className="text-[0.66rem] font-semibold text-brand-700 hover:underline disabled:opacity-50"
              >
                {history.loading ? "در حال خواندن…" : "دریافت مجدد"}
              </button>
            </div>

            {history.loading ? (
              <div className="flex items-center gap-2 px-1 py-3 text-[0.72rem] text-slate-500">
                <Loader2 className="size-4 animate-spin text-brand-600" />
                در حال خواندن قبض‌های دوره‌های قبل از برق من…
              </div>
            ) : null}

            {!history.loading && history.error ? (
              <div className="flex items-start gap-1.5 px-1 py-2 text-[0.7rem] leading-5 text-amber-800">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                <span>
                  {history.error} — با «دریافت مجدد» دوباره تلاش کنید.
                </span>
              </div>
            ) : null}

            {!history.loading && !history.error && visiblePoints.length ? (
              <>
                <ConsumptionChart points={visiblePoints} compact />
                <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-slate-100">
                  <table className="w-full min-w-[560px] border-collapse text-[0.72rem]">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-slate-50 text-slate-500">
                        <th className="rounded-r-lg px-2 py-1.5 text-right font-semibold">دوره</th>
                        <th className="px-2 py-1.5 text-right font-semibold">شناسه قبض</th>
                        <th className="px-2 py-1.5 text-right font-semibold">مصرف (kWh)</th>
                        <th className="px-2 py-1.5 text-right font-semibold">روز</th>
                        <th className="px-2 py-1.5 text-right font-semibold">وضعیت</th>
                        <th className="rounded-l-lg px-2 py-1.5 text-right font-semibold">مبلغ قابل پرداخت (تومان)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...visiblePoints].reverse().map((point, index) => (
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
                          <td className="num px-2 py-1.5 text-slate-600">
                            {point.days ? formatNumber(point.days) : "—"}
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
                          <td className="num px-2 py-1.5 font-semibold">
                            {point.amount > 0 ? (
                              <span className={point.paid ? "text-emerald-600" : "text-rose-600"}>
                                {formatNumber(point.amount)}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="num m-0 mt-1.5 text-[0.64rem] text-slate-400">
                  {formatNumber(visiblePoints.length)} دوره · {formatNumber(history.fetchedBills)} قبض از برق من خوانده شد
                  {history.acceptedBills ? ` · ${formatNumber(history.acceptedBills)} قبض معتبر` : ""}
                </p>
              </>
            ) : null}

            {!history.loading && !history.error && !visiblePoints.length && history.loadedOnce ? (
              <div className="px-1 py-2 text-[0.7rem] leading-5 text-slate-500">
                <p className="m-0">
                  دوره‌ای با دادهٔ واقعی پیدا نشد. مبلغ و مصرف دوره‌ها فقط از سرویس برق من می‌آید و آن سرویس به
                  سرورهای خارج از ایران پاسخ نمی‌دهد؛ مسیر جایگزین (پیشخوان) فقط نام، شماره کنتور و قرائت
                  لحظه‌ای را می‌دهد. سه راه واقعی برای پر شدن این جدول:
                </p>
                <ol className="m-0 mt-1 list-decimal space-y-1 pr-4">
                  <li>
                    در تنظیمات، حساب برق من را با IP ایران و بدون VPN متصل کنید — تنها مسیرِ خودکارِ کامل
                    مبلغ و همهٔ دوره‌ها؛
                  </li>
                  <li>
                    شناسه پرداخت هر قبض را در کادر «قیمت از روی خود قبض» بالا وارد کنید — مبلغ همان دوره
                    آفلاین رمزگشایی و همین‌جا ثبت می‌شود؛
                  </li>
                  <li>
                    هر استعلام بعدی (حتی ماه‌ها بعد) شمارندهٔ کنتور را ثبت می‌کند و مصرف بین دو استعلام از
                    اختلاف شمارنده‌ها خودکار در نمودار می‌نشیند.
                  </li>
                </ol>
              </div>
            ) : null}
          </div>

          {/* مصرف زنده — شمارندهٔ لحظه‌ای کنتور از پیشخوان */}
          <div className="mt-2 rounded-xl border border-emerald-100 bg-emerald-50/40 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <p className="m-0 flex items-center gap-1 text-[0.72rem] font-bold text-ink-800">
                <Activity className="size-3.5 text-emerald-600" />
                مصرف زندهٔ کنتور
              </p>
              <button
                type="button"
                onClick={() => void loadLive()}
                disabled={live.loading}
                className="text-[0.66rem] font-semibold text-emerald-700 hover:underline disabled:opacity-50"
              >
                {live.loading ? "در حال دریافت…" : live.data ? "به‌روزرسانی" : "نمایش شمارندهٔ زنده"}
              </button>
            </div>
            {live.error ? (
              <p className="m-0 mt-1 text-[0.68rem] leading-5 text-amber-800">قرائت زنده در دسترس نیست: {live.error}</p>
            ) : null}
            {live.data ? (
              <div className="mt-1.5 grid grid-cols-2 gap-2 lg:grid-cols-3">
                <div className="rounded-lg border border-emerald-100 bg-white px-2 py-1.5">
                  <p className="m-0 text-[0.62rem] text-slate-500">شمارندهٔ کنتور (مجموع)</p>
                  <p className="num m-0 text-[0.86rem] font-extrabold text-ink-900">
                    {formatNumber(live.data.registerTotal)}
                    {live.data.adjustmentFactor
                      ? ` × ضریب ${toPersianDigits(String(live.data.adjustmentFactor))}`
                      : ""}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-100 bg-white px-2 py-1.5">
                  <p className="m-0 text-[0.62rem] text-slate-500">مصرف پس از قرائت قبض</p>
                  <p className="num m-0 text-[0.86rem] font-extrabold text-ink-900">
                    {liveConsumption !== null ? `${formatNumber(liveConsumption)} kWh` : "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-100 bg-white px-2 py-1.5">
                  <p className="m-0 text-[0.62rem] text-slate-500">آخرین قرائت</p>
                  <p className="num m-0 text-[0.86rem] font-extrabold text-ink-900">
                    {live.data.lastReadDate ? toPersianDigits(live.data.lastReadDate) : "—"}
                    {live.data.days ? ` • ${formatNumber(live.data.days)} روز` : ""}
                  </p>
                </div>
              </div>
            ) : null}
            {!live.data && !live.error && !live.loading ? (
              <p className="m-0 mt-1 text-[0.68rem] leading-5 text-slate-400">
                شمارندهٔ واقعی کنتور لحظه‌ای از پیشخوان برق خوانده می‌شود (بدون نیاز به اتصال حساب).
              </p>
            ) : null}
          </div>

          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[0.7rem]">
            <p className="m-0 flex justify-between gap-2 text-slate-500">
              <span>شماره کنتور</span>
              <span className="num ltr font-semibold text-ink-800">{toPersianDigits(snapshot.meterNumber)}</span>
            </p>
            <p className="m-0 flex justify-between gap-2 text-slate-500">
              <span>شناسه قبض</span>
              <span className="num ltr font-semibold text-ink-800">{toPersianDigits(snapshot.billId)}</span>
            </p>
            <p className="m-0 flex justify-between gap-2 text-slate-500">
              <span>مهلت پرداخت</span>
              <span className="font-semibold text-ink-800">{formatJalaliDate(snapshot.dueDate)}</span>
            </p>
            <p className="m-0 flex justify-between gap-2 text-slate-500">
              <span>تاریخ قرائت</span>
              <span className="font-semibold text-ink-800">{formatJalaliDate(snapshot.lastReadingAt)}</span>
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
