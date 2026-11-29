"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  CircleDollarSign,
  Download,
  FileSpreadsheet,
  ShieldCheck,
  Gauge,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Clock3,
  Search,
  Server,
  Sparkles,
  Trash2,
  TriangleAlert,
  Unplug,
  UploadCloud,
  Wallet,
  Zap,
} from "lucide-react";
import { AddMeterModal } from "@/components/AddMeterModal";
import { ConnectionCheck } from "@/components/ConnectionCheck";
import { ImportModal } from "@/components/ImportModal";
import { MeterTable } from "@/components/MeterTable";
import { Modal } from "@/components/Modal";
import { QuickLookup } from "@/components/QuickLookup";
import { ToastStack, useToasts } from "@/components/Toast";
import { ProviderBadge, StatCard } from "@/components/ui";
import { exportMetersToExcel } from "@/lib/excel";
import {
  formatJalaliDateTime,
  formatKwh,
  formatNumber,
  formatToman,
  toEnglishDigits,
  toPersianDigits,
} from "@/lib/format";
import { apiFetch, readJsonResponse, requestJson } from "@/lib/api-client";
import type {
  ImportResponse,
  MeterDTO,
  MetersSummary,
  ProviderMode,
  RefreshItemResult,
} from "@/lib/types";

type FilterKey = "all" | "debt" | "unpaid" | "overdue" | "paid" | "error" | "pending";
type SortKey = "newest" | "debt-desc" | "debt-asc" | "usage-desc" | "usage-asc" | "name";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "همه کنتورها" },
  { key: "debt", label: "دارای بدهی" },
  { key: "unpaid", label: "قبض پرداخت‌نشده" },
  { key: "overdue", label: "معوق" },
  { key: "paid", label: "پرداخت‌شده" },
  { key: "pending", label: "استعلام‌نشده" },
  { key: "error", label: "دارای خطا" },
];

const SORTS: { key: SortKey; label: string }[] = [
  { key: "newest", label: "جدیدترین افزوده‌شده" },
  { key: "debt-desc", label: "بیشترین بدهی" },
  { key: "debt-asc", label: "کمترین بدهی" },
  { key: "usage-desc", label: "بیشترین مصرف" },
  { key: "usage-asc", label: "کمترین مصرف" },
  { key: "name", label: "بر اساس نام" },
];

const CHUNK_SIZE = 4;
const LARGE_CHUNK_SIZE = 12;
const CACHE_KEY = "barghino:meters-cache:v1";

type MeterCache = { meters: MeterDTO[]; summary: MetersSummary; savedAt: string };

function readMeterCache(skip: boolean): MeterCache | null {
  if (skip || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MeterCache;
    if (!Array.isArray(parsed.meters) || !parsed.meters.length || !parsed.savedAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function Dashboard({
  initialMeters,
  initialSummary,
  providerMode: initialMode,
  accountConnected: initialConnected,
  accountMobile,
  sourceBaseUrl,
}: {
  initialMeters: MeterDTO[];
  initialSummary: MetersSummary;
  providerMode: ProviderMode;
  accountConnected: boolean;
  accountMobile: string;
  sourceBaseUrl: string;
}) {
  const { toasts, push, dismiss } = useToasts();
  const cached = readMeterCache(initialMeters.length > 0);
  const [meters, setMeters] = useState<MeterDTO[]>(initialMeters.length ? initialMeters : cached?.meters ?? []);
  const [summary, setSummary] = useState<MetersSummary>(
    initialMeters.length ? initialSummary : cached?.summary ?? initialSummary,
  );
  const [providerMode, setProviderMode] = useState<ProviderMode>(initialMode);
  const [accountConnected, setAccountConnected] = useState(initialConnected);
  const [cachedAt, setCachedAt] = useState<string | null>(
    initialMeters.length > 0 ? null : cached?.savedAt ?? null,
  );
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<SortKey>("newest");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [refreshingIds, setRefreshingIds] = useState<Set<number>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MeterDTO[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);

  // ذخیره آخرین داده موفق در حافظه مرورگر (برای نمایش هنگام قطع ارتباط)
  useEffect(() => {
    if (!meters.length) return;
    try {
      window.localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ meters, summary, savedAt: cachedAt ?? new Date().toISOString() }),
      );
    } catch {
      // فضای ذخیره‌سازی در دسترس نیست
    }
  }, [meters, summary, cachedAt]);

  const loadMeters = useCallback(async () => {
    try {
      const response = await apiFetch("/api/meters", { cache: "no-store" });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "دریافت فهرست ناموفق بود.");
      setMeters(data.meters as MeterDTO[]);
      setSummary(data.summary as MetersSummary);
      setCachedAt(null);
      try {
        window.localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ meters: data.meters, summary: data.summary, savedAt: new Date().toISOString() }),
        );
      } catch {
        // نادیده بگیر
      }
      setProviderMode(data.providerMode as ProviderMode);
      setAccountConnected((prev) => (data.accountConnected === undefined ? prev : Boolean(data.accountConnected)));
      setSelected((prev) => {
        const ids = new Set((data.meters as MeterDTO[]).map((meter) => meter.id));
        return new Set([...prev].filter((id) => ids.has(id)));
      });
    } catch (error) {
      push("error", "دریافت فهرست کنتورها ناموفق بود", error instanceof Error ? error.message : undefined);
    }
  }, [push]);

  const filtered = useMemo(() => {
    const query = search.trim();
    const queryEnglish = toEnglishDigits(query).toLowerCase();
    let list = meters.filter((meter) => {
      if (query) {
        const haystack = [
          meter.identifier,
          meter.label,
          meter.groupName,
          meter.reading?.customerName,
          meter.reading?.meterNumber,
          meter.reading?.billId,
          meter.reading?.city,
          meter.reading?.province,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        const digitsHaystack = toEnglishDigits(haystack);
        if (!haystack.includes(query.toLowerCase()) && !digitsHaystack.includes(queryEnglish)) {
          return false;
        }
      }
      switch (filter) {
        case "debt":
          return (meter.reading?.debtAmount ?? 0) > 0;
        case "unpaid":
          return meter.reading?.billStatus === "unpaid";
        case "overdue":
          return meter.reading?.billStatus === "overdue";
        case "paid":
          return meter.reading?.billStatus === "paid";
        case "pending":
          return !meter.reading;
        case "error":
          return meter.status === "error";
        default:
          return true;
      }
    });

    list = [...list].sort((a, b) => {
      switch (sort) {
        case "debt-desc":
          return (b.reading?.debtAmount ?? 0) - (a.reading?.debtAmount ?? 0);
        case "debt-asc":
          return (a.reading?.debtAmount ?? 0) - (b.reading?.debtAmount ?? 0);
        case "usage-desc":
          return (b.reading?.consumptionKwh ?? 0) - (a.reading?.consumptionKwh ?? 0);
        case "usage-asc":
          return (a.reading?.consumptionKwh ?? 0) - (b.reading?.consumptionKwh ?? 0);
        case "name":
          return (a.label || a.reading?.customerName || a.identifier).localeCompare(
            b.label || b.reading?.customerName || b.identifier,
            "fa",
          );
        default:
          return b.id - a.id;
      }
    });
    return list;
  }, [meters, search, filter, sort]);

  async function runRefresh(targetIds?: number[]) {
    if (refreshing) return;
    const targets = targetIds && targetIds.length ? targetIds : meters.map((meter) => meter.id);
    if (!targets.length) {
      push("info", "فهرست کنتورها خالی است", "ابتدا یک کنتور اضافه کنید یا فایل اکسل را بارگذاری کنید.");
      return;
    }

    setRefreshing(true);
    setRefreshingIds(new Set(targets));
    setProgress({ done: 0, total: targets.length });
    let success = 0;
    let failure = 0;
    const chunkSize = targets.length > 30 ? LARGE_CHUNK_SIZE : CHUNK_SIZE;

    try {
      for (let i = 0; i < targets.length; i += chunkSize) {
        const chunk = targets.slice(i, i + chunkSize);
        const data = await requestJson<{
          results: RefreshItemResult[];
          meters: MeterDTO[];
          summary: MetersSummary;
          providerMode: ProviderMode;
          accountConnected?: boolean;
        }>({
          path: "/api/meters/refresh",
          method: "POST",
          body: { ids: chunk },
          getFallback: `/api/meters/refresh?ids=${chunk.join(",")}`,
        });
        if (data?.error) throw new Error(data.error);
        setMeters(data.meters as MeterDTO[]);
        setSummary(data.summary as MetersSummary);
        setProviderMode(data.providerMode as ProviderMode);
      setAccountConnected((prev) => (data.accountConnected === undefined ? prev : Boolean(data.accountConnected)));
        setAccountConnected((prev) => (data.accountConnected === undefined ? prev : Boolean(data.accountConnected)));
        const results = (data.results ?? []) as RefreshItemResult[];
        success += results.filter((result) => result.ok).length;
        failure += results.filter((result) => !result.ok).length;
        setProgress({ done: Math.min(targets.length, i + chunk.length), total: targets.length });
      }

      if (failure === 0) {
        push(
          "success",
          `استعلام ${formatNumber(success)} کنتور انجام شد`,
          "بدهی و مصرف دوره جاری همه کنتورها به‌روز شد.",
        );
      } else if (success === 0) {
        push("error", "استعلام هیچ کنتوری موفق نبود", "متن خطا در هر ردیف جدول نمایش داده شده است.");
      } else {
        push(
          "info",
          `${formatNumber(success)} موفق و ${formatNumber(failure)} ناموفق`,
          "جزئیات خطا زیر شناسه هر کنتور در جدول دیده می‌شود.",
        );
      }
    } catch (error) {
      push("error", "استعلام ناموفق بود", error instanceof Error ? error.message : undefined);
      await loadMeters();
    } finally {
      setRefreshing(false);
      setRefreshingIds(new Set());
      setProgress(null);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete?.length) return;
    setDeleting(true);
    try {
      const ids = pendingDelete.map((meter) => meter.id);
      const response = await apiFetch(`/api/meters?ids=${ids.join(",")}`, { method: "DELETE" });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "حذف ناموفق بود.");
      push("success", "حذف انجام شد", `${formatNumber(data.deleted ?? ids.length)} کنتور از فهرست حذف شد.`);
      setPendingDelete(null);
      setSelected(new Set());
      await loadMeters();
    } catch (error) {
      push("error", "حذف ناموفق بود", error instanceof Error ? error.message : undefined);
    } finally {
      setDeleting(false);
    }
  }

  async function handleExport() {
    if (!meters.length) {
      push("info", "چیزی برای خروجی گرفتن نیست");
      return;
    }
    setExporting(true);
    try {
      await exportMetersToExcel(filtered.length ? filtered : meters);
      push("success", "فایل اکسل آماده شد", "گزارش کنتورها با تمام جزئیات دانلود شد.");
    } catch (error) {
      push("error", "خروجی اکسل ناموفق بود", error instanceof Error ? error.message : undefined);
    } finally {
      setExporting(false);
    }
  }

  async function addDemoMeter() {
    try {
      const response = await apiFetch("/api/meters", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "1819412638343", identifierType: "meter", label: "کنتور نمونه" }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "افزودن شماره نمونه ناموفق بود.");
      push("success", "کنتور نمونه اضافه شد", "شماره ۱۸۱۹۴۱۲۶۳۸۳۴۳ به فهرست پایش اضافه شد.");
      await loadMeters();
    } catch (error) {
      push("error", "افزودن شماره نمونه ناموفق بود", error instanceof Error ? error.message : undefined);
    }
  }

  function toggleSelect(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelected((prev) => {
      const ids = filtered.map((meter) => meter.id);
      const allSelected = ids.length > 0 && ids.every((id) => prev.has(id));
      return allSelected ? new Set() : new Set(ids);
    });
  }

  const debtors = meters.filter((meter) => (meter.reading?.debtAmount ?? 0) > 0).length;
  const progressPercent = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* ---------------- Hero + quick lookup ---------------- */}
      <section className="hero-gradient relative overflow-hidden rounded-[1.75rem] p-5 text-white shadow-[0_30px_70px_-40px_rgba(6,26,47,0.9)] sm:p-7">
        <div className="hero-grid pointer-events-none absolute inset-0" />
        <div className="relative grid gap-6 lg:grid-cols-[1.02fr_1fr] lg:items-center">
          <div className="animate-fade-up">
            <span className="chip border border-white/20 bg-white/10 text-[0.7rem] text-white/90">
              <Sparkles className="size-3.5 text-amber-300" />
              پایشگر بدهی و مصرف کنتورهای برق
            </span>
            <h1 className="m-0 mt-3 text-[1.6rem] font-extrabold leading-[1.35] sm:text-[2rem]">
              بدهی و مصرف همه کنتورها،
              <span className="mx-1.5 rounded-lg bg-gradient-to-l from-brand-300 to-emerald-200 bg-clip-text text-transparent">
                در یک نگاه
              </span>
            </h1>
            <p className="m-0 mt-2 max-w-xl text-[0.84rem] leading-6 text-white/70">
              شماره بدنه کنتور یا شناسه قبض را وارد کنید، فایل اکسل کنتورهایتان را بارگذاری کنید و با یک
              کلیک بدهی، مصرف دوره و وضعیت قبض همه کنتورها را از سامانه «برق من» ببینید.
            </p>

            <div className="mt-4 grid max-w-lg grid-cols-3 gap-2">
              {[
                { icon: FileSpreadsheet, title: "بارگذاری اکسل", hint: "همه شناسه‌ها یک‌جا" },
                { icon: RefreshCw, title: "استعلام گروهی", hint: "به‌روزرسانی همه" },
                { icon: Download, title: "خروجی گزارش", hint: "اکسل با جزئیات" },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-2xl border border-white/12 bg-white/8 p-2.5 backdrop-blur-sm"
                >
                  <item.icon className="size-4 text-brand-200" />
                  <p className="m-0 mt-1.5 text-[0.74rem] font-bold text-white">{item.title}</p>
                  <p className="m-0 text-[0.64rem] text-white/55">{item.hint}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-[0.7rem] text-white/60">
              <ProviderBadge mode={providerMode} />
              <span className="chip border border-white/15 bg-white/5 text-white/70">
                <Zap className="size-3.5 text-amber-300" />
                آخرین به‌روزرسانی: {summary.lastFetchedAt ? formatJalaliDateTime(summary.lastFetchedAt) : "—"}
              </span>
            </div>
          </div>

          <div className="animate-fade-up lg:justify-self-stretch">
            <QuickLookup
              providerMode={providerMode}
              pushToast={push}
              onAdded={() => {
                void loadMeters();
              }}
            />
          </div>
        </div>
      </section>

      {/* ---------------- Stats ---------------- */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="تعداد کنتورها"
          value={formatNumber(summary.totalMeters)}
          hint={`${formatNumber(summary.fetchedCount)} کنتور استعلام‌شده`}
          icon={<Layers className="size-5" />}
          tone="brand"
        />
        <StatCard
          label="مجموع بدهی"
          value={formatToman(summary.totalDebt)}
          hint={`${formatNumber(debtors)} کنتور بدهکار`}
          icon={<Wallet className="size-5" />}
          tone="rose"
        />
        <StatCard
          label="مصرف دوره جاری"
          value={formatKwh(summary.totalConsumption)}
          hint="مجموع مصرف همه کنتورها"
          icon={<Gauge className="size-5" />}
          tone="sky"
        />
        <StatCard
          label="قبض‌های نیازمند اقدام"
          value={formatNumber(summary.unpaidCount + summary.overdueCount)}
          hint={`${formatNumber(summary.overdueCount)} معوق · ${formatNumber(summary.errorCount)} خطا`}
          icon={<CircleDollarSign className="size-5" />}
          tone="amber"
        />
      </section>

      {cachedAt ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-slate-700 sm:flex-row sm:items-center sm:justify-between">
          <p className="m-0 flex items-start gap-2 text-[0.78rem] leading-6">
            <Clock3 className="mt-1 size-4 shrink-0 text-slate-500" />
            <span>
              <strong className="font-extrabold">نمایش آخرین داده ذخیره‌شده در مرورگر.</strong> ارتباط با سرور
              برنامه برقرار نیست، بنابراین اطلاعات از حافظه همین مرورگر نمایش داده می‌شود (ذخیره:{" "}
              {formatJalaliDateTime(cachedAt)}). به‌روزرسانی برای دریافت داده تازه لازم است.
            </span>
          </p>
          <button type="button" className="btn btn-ghost shrink-0" onClick={() => void loadMeters()}>
            <RefreshCw className="size-4" />
            تلاش مجدد
          </button>
        </div>
      ) : null}

      {summary.errorCount > 0 && providerMode !== "demo" ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 sm:flex-row sm:items-center sm:justify-between">
          <p className="m-0 flex items-start gap-2 text-[0.78rem] leading-6">
            <TriangleAlert className="mt-1 size-4 shrink-0 text-amber-600" />
            <span>
              <strong className="font-extrabold">{formatNumber(summary.errorCount)} کنتور استعلام نشد.</strong>{" "}
              رایج‌ترین علت: سرویس برق من فقط از داخل ایران در دسترس است (اتصال TLS از سمت سرور قطع می‌شود). با
              دکمه «بررسی اتصال» گزارش دقیق شبکه را ببینید، یا مقادیر را در صفحه هر کنتور به‌صورت «ثبت دستی»
              وارد کنید.
            </span>
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <ConnectionCheck />
            <Link href="/settings" className="btn btn-dark">
              <Server className="size-4" />
              پروکسی / تنظیمات
            </Link>
          </div>
        </div>
      ) : null}

      {providerMode === "public" ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
          <p className="m-0 flex items-start gap-2 text-[0.78rem] leading-6">
            <Unplug className="mt-1 size-4 shrink-0 text-emerald-600" />
            <span>
              <strong className="font-extrabold">استعلام بدون اتصال فعال است.</strong> با «شناسه قبض» (۱۳ رقم)
              بدهی، مصرف دوره و مهلت پرداخت واقعی را از سامانه برق من می‌گیریم؛ نیازی به ورود نیست. برای
              استعلام با «شماره بدنه کنتور» یا افزودن خودکار همه قبوض، می‌توانید حساب را وصل کنید.
            </span>
          </p>
          <Link href="/settings" className="btn btn-ghost shrink-0">
            <Server className="size-4" />
            تنظیمات
            <ArrowLeft className="size-4" />
          </Link>
        </div>
      ) : null}

      {providerMode === "demo" ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-rose-900 sm:flex-row sm:items-center sm:justify-between">
          <p className="m-0 flex items-start gap-2 text-[0.78rem] leading-6">
            <TriangleAlert className="mt-1 size-4 shrink-0 text-rose-600" />
            <span>
              <strong className="font-extrabold">حالت آزمایشی فعال است — اعداد واقعی نیستند.</strong> نام مشترک،
              استان، تعرفه، بدهی و مصرف در این حالت توسط نرم‌افزار ساخته می‌شوند و هیچ استعلامی از برق من انجام
              نمی‌شود. برای دیدن اطلاعات واقعی، حالت را به «اتصال حساب برق من» تغییر دهید.
            </span>
          </p>
          <Link href="/settings" className="btn btn-dark shrink-0">
            <Server className="size-4" />
            اتصال حساب برق من
            <ArrowLeft className="size-4" />
          </Link>
        </div>
      ) : accountConnected ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
          <p className="m-0 flex items-start gap-2 text-[0.78rem] leading-6">
            <BadgeCheck className="mt-1 size-4 shrink-0 text-emerald-600" />
            <span>
              <strong className="font-extrabold">متصل به حساب برق من ({toPersianDigits(accountMobile)}).</strong>{" "}
              استعلام‌ها مستقیماً از سرویس <span className="num ltr">{sourceBaseUrl}</span> گرفته می‌شود
              (بدهی، مصرف دوره، مهلت پرداخت).
            </span>
          </p>
          <Link href="/settings" className="btn btn-ghost shrink-0">
            <Server className="size-4" />
            مدیریت اتصال
            <ArrowLeft className="size-4" />
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-2 rounded-2xl border border-sky-300 bg-sky-50 px-4 py-3 text-sky-900 sm:flex-row sm:items-center sm:justify-between">
          <p className="m-0 flex items-start gap-2 text-[0.78rem] leading-6">
            <ShieldCheck className="mt-1 size-4 shrink-0 text-sky-600" />
            <span>
              <strong className="font-extrabold">حساب برق من متصل نیست.</strong> سامانه برق من بدون احراز هویت،
              بدهی و مصرف قبض را در اختیار نمی‌گذارد؛ بنابراین دکمه به‌روزرسانی تا اتصال حساب، خطای واقعی سرویس
              را نشان می‌دهد و هیچ عددی از خودش نمی‌سازد.
            </span>
          </p>
          <Link href="/settings" className="btn btn-primary shrink-0">
            <ShieldCheck className="size-4" />
            ورود با شماره موبایل
            <ArrowLeft className="size-4" />
          </Link>
        </div>
      )}

      {/* ---------------- Meters ---------------- */}
      <section className="surface p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="m-0 flex items-center gap-2 text-[1.05rem] font-extrabold text-ink-900">
              فهرست کنتورهای من
              <span className="chip border border-slate-200 bg-slate-50 text-slate-600">
                {formatNumber(meters.length)} کنتور
              </span>
            </h2>
            <p className="m-0 mt-1 text-[0.72rem] text-slate-500">
              نمایش {formatNumber(filtered.length)} کنتور · آخرین استعلام:{" "}
              {summary.lastFetchedAt ? formatJalaliDateTime(summary.lastFetchedAt) : "هنوز استعلامی انجام نشده"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setImportOpen(true)}>
              <UploadCloud className="size-4 text-amber-600" />
              بارگذاری اکسل
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setAddOpen(true)}>
              <Plus className="size-4 text-brand-600" />
              افزودن کنتور
            </button>
            <ConnectionCheck />
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void handleExport()}
              disabled={exporting || !meters.length}
            >
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4 text-sky-600" />}
              خروجی اکسل
            </button>
            <button
              type="button"
              className="btn btn-primary min-w-[9.5rem]"
              onClick={() => void runRefresh(selected.size ? [...selected] : undefined)}
              disabled={refreshing || !meters.length}
            >
              {refreshing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              {refreshing
                ? `استعلام ${formatNumber(progress?.done ?? 0)} از ${formatNumber(progress?.total ?? 0)}`
                : selected.size
                  ? `به‌روزرسانی ${formatNumber(selected.size)} انتخاب‌شده`
                  : "به‌روزرسانی همه"}
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-2 md:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="جستجو بر اساس شناسه، شماره کنتور، نام مشترک یا برچسب..."
              className="field pr-9"
              aria-label="جستجوی کنتور"
            />
          </div>
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as FilterKey)}
            className="field md:w-44"
            aria-label="فیلتر وضعیت"
          >
            {FILTERS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
            className="field md:w-48"
            aria-label="مرتب‌سازی"
          >
            {SORTS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        {progress ? (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-[0.7rem] text-slate-500">
              <span>در حال استعلام از سامانه برق من...</span>
              <span className="num">{formatNumber(progressPercent)}٪</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-l from-brand-600 to-brand-400 transition-all duration-500"
                style={{ width: `${Math.max(4, progressPercent)}%` }}
              />
            </div>
          </div>
        ) : null}

        {selected.size ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-2">
            <p className="m-0 text-[0.76rem] font-semibold text-brand-800">
              {formatNumber(selected.size)} کنتور انتخاب شده است
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-ghost px-2.5 py-1 text-[0.72rem]"
                onClick={() => void runRefresh([...selected])}
                disabled={refreshing}
              >
                <RefreshCw className="size-3.5" />
                استعلام انتخاب‌شده‌ها
              </button>
              <button
                type="button"
                className="btn btn-danger px-2.5 py-1 text-[0.72rem]"
                onClick={() => setPendingDelete(meters.filter((meter) => selected.has(meter.id)))}
              >
                <Trash2 className="size-3.5" />
                حذف انتخاب‌شده‌ها
              </button>
              <button
                type="button"
                className="text-[0.72rem] font-semibold text-slate-500 hover:text-ink-800"
                onClick={() => setSelected(new Set())}
              >
                لغو انتخاب
              </button>
            </div>
          </div>
        ) : null}

        <div className="mt-3">
          {meters.length === 0 ? (
            <EmptyState
              onImport={() => setImportOpen(true)}
              onAdd={() => setAddOpen(true)}
              onDemo={() => void addDemoMeter()}
            />
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-10 text-center">
              <p className="m-0 text-[0.9rem] font-bold text-ink-900">کنتوری با این شرایط پیدا نشد</p>
              <p className="m-0 mt-1 text-[0.76rem] text-slate-500">
                عبارت جستجو یا فیلتر وضعیت را تغییر دهید.
              </p>
              <button
                type="button"
                className="btn btn-ghost mt-3"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
              >
                پاک کردن فیلترها
              </button>
            </div>
          ) : (
            <MeterTable
              meters={filtered}
              selected={selected}
              onToggle={toggleSelect}
              onToggleAll={toggleSelectAll}
              onRefreshOne={(id) => void runRefresh([id])}
              onDelete={(meter) => setPendingDelete([meter])}
              refreshingIds={refreshingIds}
            />
          )}
        </div>

        {meters.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[0.7rem] text-slate-400">
            <span>
              {formatNumber(summary.fetchedCount)} از {formatNumber(summary.totalMeters)} کنتور دارای اطلاعات
              استعلام هستند.
            </span>
            <span className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full bg-rose-400" /> بدهی
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full bg-sky-400" /> مصرف
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full bg-emerald-400" /> پرداخت‌شده
              </span>
            </span>
          </div>
        ) : null}
      </section>

      <AddMeterModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSuccess={(meter, warning) => {
          setMeters((prev) => [meter, ...prev.filter((item) => item.id !== meter.id)]);
          push(
            "success",
            "کنتور اضافه شد",
            warning ?? "اطلاعات بدهی و مصرف همین حالا دریافت شد.",
          );
          void loadMeters();
        }}
      />

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onFinished={(result: ImportResponse) => {
          push(
            "success",
            "بارگذاری فایل به پایان رسید",
            `${formatNumber(result.inserted)} شناسه جدید، ${formatNumber(result.duplicate)} تکراری، ${formatNumber(result.invalid)} نامعتبر.`,
          );
          void loadMeters();
        }}
      />

      <Modal
        open={Boolean(pendingDelete?.length)}
        onClose={() => (deleting ? undefined : setPendingDelete(null))}
        title="حذف کنتور از فهرست"
        description="با حذف کنتور، تمام اطلاعات و تاریخچه استعلام آن نیز حذف می‌شود. این عمل قابل بازگشت نیست."
        width="sm"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[0.8rem] text-rose-800">
            <p className="m-0 flex items-center gap-1.5 font-bold">
              <TriangleAlert className="size-4" />
              {formatNumber(pendingDelete?.length ?? 0)} کنتور انتخاب شده است
            </p>
            <ul className="num m-0 mt-2 max-h-32 list-inside list-disc space-y-1 overflow-y-auto text-[0.74rem]">
              {(pendingDelete ?? []).slice(0, 8).map((meter) => (
                <li key={meter.id} className="ltr text-right">
                  {toPersianDigits(meter.identifier)}
                  {meter.label ? ` — ${meter.label}` : ""}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setPendingDelete(null)}
              disabled={deleting}
            >
              انصراف
            </button>
            <button type="button" className="btn btn-danger" onClick={() => void confirmDelete()} disabled={deleting}>
              {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              حذف قطعی
            </button>
          </div>
        </div>
      </Modal>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}

function EmptyState({
  onImport,
  onAdd,
  onDemo,
}: {
  onImport: () => void;
  onAdd: () => void;
  onDemo: () => void;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-gradient-to-b from-slate-50/80 to-white px-4 py-8 text-center">
      <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-white text-brand-600 shadow-sm ring-1 ring-slate-200">
        <FileSpreadsheet className="size-6" />
      </span>
      <h3 className="m-0 mt-3 text-[1rem] font-extrabold text-ink-900">هنوز کنتوری اضافه نکرده‌اید</h3>
      <p className="mx-auto mt-1 max-w-md text-[0.78rem] leading-6 text-slate-500">
        فایل اکسل شناسه‌ها و شماره کنتورها را بارگذاری کنید تا همه یک‌جا اضافه شوند، یا همین حالا یک شماره
        را دستی وارد کنید. سپس با دکمه «به‌روزرسانی همه» بدهی و مصرف همه را دریافت کنید.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <button type="button" className="btn btn-primary" onClick={onImport}>
          <UploadCloud className="size-4" />
          بارگذاری فایل اکسل
        </button>
        <button type="button" className="btn btn-ghost" onClick={onAdd}>
          <Plus className="size-4" />
          افزودن دستی کنتور
        </button>
        <button type="button" className="btn btn-ghost" onClick={onDemo}>
          <Sparkles className="size-4 text-amber-500" />
          بارگذاری شماره نمونه
        </button>
      </div>
    </div>
  );
}
