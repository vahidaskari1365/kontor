"use client";

import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Database,
  Loader2,
  PlugZap,
  RefreshCw,
  Server,
  TerminalSquare,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import {
  apiFetch,
  checkTransport,
  describeError,
  readJsonResponse,
  type TransportCheck,
} from "@/lib/api-client";
import * as store from "@/lib/store";

type DiagnoseResult = {
  health?: {
    ok?: boolean;
    schemaReady?: boolean;
    providerBase?: string;
    providerMode?: string;
    latencyMs?: number;
    error?: string;
    hint?: string;
  };
  provider?: {
    reachable: boolean;
    status?: number;
    message: string;
    blockedReason?: string | null;
    advice?: string;
    baseUrl?: string;
    usedProxy?: boolean;
    stages?: { stage: string; ok: boolean; detail: string; ms: number }[];
  };
  generatedAt?: string;
};

export function ConnectionCheck() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [transport, setTransport] = useState<TransportCheck | null>(null);
  const [diagnose, setDiagnose] = useState<DiagnoseResult | null>(null);
  const [lookupCheck, setLookupCheck] = useState<TransportCheck | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setProblem(null);
    try {
      const healthCheck = await checkTransport("/api/health");
      setTransport(healthCheck);

      const lookupProbe = await checkTransport("/api/config");
      setLookupCheck(lookupProbe);

      if (!healthCheck.isJson) {
        setProblem(
          "پاسخ سرور JSON نیست. یعنی درخواست‌های API به برنامه نمی‌رسند (احتمالاً سرور در حال ریاستارت است، یا آدرس/پروکسی اشتباه است).",
        );
        return;
      }

      try {
        const config = await store.resolveProviderConfig();
        const response = await apiFetch("/api/diagnose", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ config }),
        });
        const data = await readJsonResponse<DiagnoseResult>(response);
        setDiagnose(data as DiagnoseResult);
      } catch (error) {
        setProblem(describeError(error));
      }
    } finally {
      setBusy(false);
    }
  }

  function openAndRun() {
    setOpen(true);
    if (!transport && !busy) void run();
  }

  const healthy = Boolean(transport?.ok);

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        onClick={openAndRun}
        title="بررسی سلامت ذخیره‌سازی محلی و دسترسی به سرویس برق من"
      >
        <Activity className="size-4 text-emerald-600" />
        بررسی اتصال
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="بررسی اتصال و سلامت سیستم"
        description="اگر پیام «پاسخ سرور HTML بود» یا هر خطای مبهمی دیدید، این بررسی نشان می‌دهد مشکل از کجاست."
        width="lg"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              اجرای بررسی
            </button>
            <span className="text-[0.72rem] text-slate-500">
              مسیرهای بررسی‌شده: /api/health، /api/config، /api/diagnose
            </span>
          </div>

          {problem ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[0.78rem] leading-6 text-amber-900">
              <AlertTriangle className="mt-1 size-4 shrink-0" />
              <p className="m-0">{problem}</p>
            </div>
          ) : null}

          {transport ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <CheckCard
                title="پاسخ API از مرورگر"
                ok={transport.ok}
                rows={[
                  ["مسیر", transport.path],
                  ["کد وضعیت", String(transport.status)],
                  ["نوع پاسخ", transport.contentType],
                  ["JSON معتبر", transport.isJson ? "بله" : transport.isHtml ? "نه (HTML)" : "نه"],
                ]}
                preview={transport.bodyPreview}
              />
              {lookupCheck ? (
                <CheckCard
                  title="مسیر فهرست کنتورها"
                  ok={lookupCheck.ok}
                  rows={[
                    ["مسیر", lookupCheck.path],
                    ["کد وضعیت", String(lookupCheck.status)],
                    ["نوع پاسخ", lookupCheck.contentType],
                    ["JSON معتبر", lookupCheck.isJson ? "بله" : lookupCheck.isHtml ? "نه (HTML)" : "نه"],
                  ]}
                  preview={lookupCheck.bodyPreview}
                />
              ) : null}
            </div>
          ) : busy ? (
            <div className="skeleton h-24 rounded-xl" />
          ) : null}

          {diagnose ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <div
                className={`rounded-xl border p-3 text-[0.78rem] leading-6 ${
                  diagnose.health?.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-rose-200 bg-rose-50 text-rose-900"
                }`}
              >
                <p className="m-0 flex items-center gap-1.5 font-extrabold">
                  <Database className="size-4" />
                  ذخیره‌سازی محلی مرورگر
                </p>
                <p className="m-0">وضعیت: {diagnose.health?.ok ? "آماده است" : "در دسترس نیست"}</p>
                {diagnose.health?.providerMode ? (
                  <p className="m-0">حالت داده: {modeLabel(diagnose.health.providerMode)}</p>
                ) : null}
                {diagnose.health?.error ? <p className="m-0 text-[0.72rem]">{diagnose.health.error}</p> : null}
                {diagnose.health?.hint ? <p className="m-0 text-[0.72rem]">{diagnose.health.hint}</p> : null}
              </div>

              <div
                className={`rounded-xl border p-3 text-[0.78rem] leading-6 ${
                  diagnose.provider?.reachable
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-amber-200 bg-amber-50 text-amber-900"
                }`}
              >
                <p className="m-0 flex items-center gap-1.5 font-extrabold">
                  <Server className="size-4" />
                  سرویس برق من
                </p>
                <p className="m-0">{diagnose.provider?.reachable ? "پاسخ می‌دهد" : "در دسترس نیست"}</p>
                <p className="num ltr m-0 break-all text-[0.7rem] opacity-80">
                  {diagnose.health?.providerBase ?? "https://uiapi2.saapa.ir"}
                </p>
                <p className="m-0 text-[0.72rem]">{diagnose.provider?.message}</p>
              </div>
              {diagnose.provider?.stages?.length ? (
                <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-white p-3">
                  <p className="m-0 text-[0.78rem] font-bold text-ink-900">مراحل شبکه</p>
                  <ul className="m-0 mt-1 space-y-1">
                    {diagnose.provider.stages.map((stage) => (
                      <li key={stage.stage} className="flex items-start gap-2 text-[0.72rem] leading-5">
                        <span
                          className={`mt-1 inline-block size-2 shrink-0 rounded-full ${
                            stage.ok ? "bg-emerald-500" : "bg-rose-500"
                          }`}
                        />
                        <span className="text-slate-600">
                          <strong className="font-bold text-ink-900">{stage.stage.toUpperCase()}</strong> —{" "}
                          {stage.detail} <span className="text-slate-400">({stage.ms}ms)</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}

          <details className="group rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[0.8rem] font-bold text-ink-900">
              <span className="flex items-center gap-1.5">
                <PlugZap className="size-4 text-brand-600" />
                راهنمای سریع رفع خطای HTML
              </span>
              <ChevronDown className="size-4 text-slate-400 transition group-open:rotate-180" />
            </summary>
            <ol className="m-0 mt-2 list-inside list-decimal space-y-1.5 ps-1 text-[0.76rem] leading-6 text-slate-600">
              <li>چند لحظه صبر کنید (برنامه ممکن است در حال ریاستارت باشد) و دوباره «اجرای بررسی» را بزنید.</li>
              <li>صفحه را با لینک اصلی پیش‌نمایش باز کنید تا توکن دسترسی همراه درخواست‌ها ارسال شود.</li>
              <li>
                اگر در حال اجرای محلی هستید: <code className="num ltr">npm run build</code> و سپس{" "}
                <code className="num ltr">npm run start</code> را اجرا کنید (نه فقط dev)،
              </li>
              <li>
                اگر «سرویس برق من: در دسترس نیست» بود، آدرس سرویس را در تنظیمات به یک واسط/پراکسی داخل ایران
                تغییر دهید.
              </li>
            </ol>
          </details>

          {healthy && diagnose?.health?.ok ? (
            <p className="m-0 flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-[0.78rem] text-emerald-800">
              <CheckCircle2 className="size-4" />
              همه‌چیز از سمت نرم‌افزار سالم است؛ اگر خطا دیدید متن آن را بفرستید تا دقیق بررسی شود.
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  );
}

function modeLabel(mode: string): string {
  if (mode === "demo") return "آزمایشی (ساختگی)";
  if (mode === "live") return "با اتصال حساب برق من";
  return "بدون اتصال (شناسه قبض)";
}

function CheckCard({
  title,
  ok,
  rows,
  preview,
}: {
  title: string;
  ok: boolean;
  rows: [string, string][];
  preview: string;
}) {
  return (
    <div
      className={`rounded-xl border p-3 text-[0.76rem] leading-6 ${
        ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"
      }`}
    >
      <p className="m-0 flex items-center gap-1.5 font-extrabold">
        {ok ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
        {title}
      </p>
      <dl className="m-0 mt-1 space-y-0.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-2">
            <dt className="m-0 opacity-70">{label}</dt>
            <dd className="num ltr m-0 truncate font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {preview ? (
        <p className="num ltr m-0 mt-1 max-h-16 overflow-auto rounded-md bg-white/70 p-1.5 text-[0.68rem] leading-5">
          <TerminalSquare className="me-1 inline size-3" />
          {preview}
        </p>
      ) : null}
    </div>
  );
}
