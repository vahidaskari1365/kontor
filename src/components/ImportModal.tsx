"use client";

import { useRef, useState } from "react";
import {
  BadgeCheck,
  CloudUpload,
  Download,
  FileSpreadsheet,
  Loader2,
  TriangleAlert,
  UploadCloud,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { downloadTemplate, parseSpreadsheet, type ParseResult } from "@/lib/excel";
import { IDENTIFIER_TYPE_LABELS, formatNumber, toPersianDigits } from "@/lib/format";
import type { ImportResponse } from "@/lib/types";
import { apiFetch, readJsonResponse } from "@/lib/api-client";

type Step = "pick" | "preview" | "done";

export function ImportModal({
  open,
  onClose,
  onFinished,
}: {
  open: boolean;
  onClose: () => void;
  onFinished: (result: ImportResponse) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("pick");
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [dragging, setDragging] = useState(false);

  function reset() {
    setStep("pick");
    setParsed(null);
    setError(null);
    setResult(null);
    setImporting(false);
    setParsing(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  function close() {
    if (importing) return;
    const finished = result;
    reset();
    onClose();
    if (finished) onFinished(finished);
  }

  async function handleFile(file: File) {
    setParsing(true);
    setError(null);
    setParsed(null);
    try {
      const parsedFile = await parseSpreadsheet(file);
      if (!parsedFile.rows.length) {
        throw new Error("هیچ شناسه معتبری در فایل پیدا نشد.");
      }
      setParsed(parsedFile);
      setStep("preview");
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "خواندن فایل ناموفق بود.");
    } finally {
      setParsing(false);
    }
  }

  async function upload() {
    if (!parsed) return;
    setImporting(true);
    setError(null);
    try {
      const response = await apiFetch("/api/meters/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: parsed.fileName,
          autoRefresh,
          rows: parsed.rows,
        }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "بارگذاری ناموفق بود.");
      setResult(data as ImportResponse);
      setStep("done");
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "بارگذاری ناموفق بود.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      width="lg"
      title="بارگذاری فایل اکسل کنتورها"
      description="فایل Excel یا CSV با ستون «شماره بدنه کنتور» یا «شناسه قبض» را انتخاب کنید؛ بقیه کارها خودکار انجام می‌شود."
    >
      <div className="space-y-4">
        {step === "pick" ? (
          <>
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const file = event.dataTransfer.files?.[0];
                if (file) void handleFile(file);
              }}
              className={`rounded-2xl border-2 border-dashed p-6 text-center transition ${
                dragging ? "border-brand-400 bg-brand-50/60" : "border-slate-200 bg-slate-50/60"
              }`}
            >
              <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-white text-brand-600 shadow-sm ring-1 ring-slate-200">
                {parsing ? <Loader2 className="size-6 animate-spin" /> : <CloudUpload className="size-6" />}
              </span>
              <p className="m-0 mt-3 text-[0.9rem] font-bold text-ink-900">
                {parsing ? "در حال خواندن فایل..." : "فایل اکسل را اینجا رها کنید"}
              </p>
              <p className="m-0 mt-1 text-[0.75rem] text-slate-500">
                پشتیبانی از xlsx، xls و csv — حداکثر ۸ مگابایت و ۵۰۰۰ شناسه
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  className="btn btn-dark"
                  onClick={() => inputRef.current?.click()}
                  disabled={parsing}
                >
                  <UploadCloud className="size-4" />
                  انتخاب فایل
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => void downloadTemplate()}>
                  <Download className="size-4" />
                  دانلود قالب نمونه
                </button>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.txt"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleFile(file);
                }}
              />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-3">
              <p className="m-0 flex items-center gap-1.5 text-[0.8rem] font-bold text-ink-800">
                <FileSpreadsheet className="size-4 text-brand-600" />
                ساختار پیشنهادی فایل
              </p>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[420px] border-collapse text-[0.72rem]">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500">
                      <th className="rounded-r-lg px-2 py-1.5 text-right font-semibold">شماره بدنه کنتور</th>
                      <th className="px-2 py-1.5 text-right font-semibold">شناسه قبض</th>
                      <th className="px-2 py-1.5 text-right font-semibold">برچسب</th>
                      <th className="rounded-l-lg px-2 py-1.5 text-right font-semibold">گروه</th>
                    </tr>
                  </thead>
                  <tbody className="num text-slate-600">
                    <tr className="border-t border-slate-100">
                      <td className="px-2 py-1.5 text-left ltr">{toPersianDigits("1819412638343")}</td>
                      <td className="px-2 py-1.5 text-left">—</td>
                      <td className="px-2 py-1.5">کنتور دفتر</td>
                      <td className="px-2 py-1.5">اداری</td>
                    </tr>
                    <tr className="border-t border-slate-100">
                      <td className="px-2 py-1.5 text-left">—</td>
                      <td className="px-2 py-1.5 text-left ltr">{toPersianDigits("1234567890123")}</td>
                      <td className="px-2 py-1.5">واحد ۲</td>
                      <td className="px-2 py-1.5">ساختمان اصلی</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="m-0 mt-2 text-[0.68rem] leading-5 text-slate-400">
                هر ردیف می‌تواند یکی از دو شناسه را داشته باشد. ستون‌های «برچسب» و «گروه» اختیاری‌اند و فقط برای
                دسته‌بندی در نرم‌افزار استفاده می‌شوند.
              </p>
            </div>
          </>
        ) : null}

        {step === "preview" && parsed ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <SummaryTile label="ردیف‌های فایل" value={formatNumber(parsed.totalRows)} />
              <SummaryTile label="شناسه معتبر" value={formatNumber(parsed.rows.length)} tone="brand" />
              <SummaryTile label="تکراری در فایل" value={formatNumber(parsed.duplicateInFile)} tone="amber" />
              <SummaryTile label="نامعتبر" value={formatNumber(parsed.invalidRows.length)} tone="rose" />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-[0.74rem] text-slate-600">
              فایل: <span className="font-semibold text-ink-800">{parsed.fileName}</span> · شیت:{" "}
              <span className="font-semibold text-ink-800">{parsed.sheetName}</span> · ستون شناسه:{" "}
              <span className="font-semibold text-ink-800">{parsed.detectedIdentifierColumn}</span>
              {!parsed.headerFound ? " (سرستون تشخیص داده نشد)" : ""}
            </div>

            <div className="table-wrap max-h-56">
              <table className="data-table min-w-[480px]">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>شناسه</th>
                    <th>نوع</th>
                    <th>برچسب</th>
                    <th>گروه</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.preview.map((row, index) => (
                    <tr key={`${row.identifier}-${index}`}>
                      <td className="num text-slate-400">{formatNumber(index + 1)}</td>
                      <td className="num ltr font-semibold text-ink-900">{toPersianDigits(row.identifier)}</td>
                      <td className="text-[0.72rem] text-slate-500">
                        {IDENTIFIER_TYPE_LABELS[row.identifierType]}
                      </td>
                      <td className="text-slate-600">{row.label || "—"}</td>
                      <td className="text-slate-600">{row.groupName || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {parsed.rows.length > 5 ? (
              <p className="m-0 text-[0.7rem] text-slate-400">
                و {formatNumber(parsed.rows.length - 5)} شناسه دیگر که پس از بارگذاری به فهرست اضافه می‌شوند.
              </p>
            ) : null}

            {parsed.invalidRows.length ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5">
                <p className="m-0 flex items-center gap-1.5 text-[0.76rem] font-bold text-amber-800">
                  <TriangleAlert className="size-4" />
                  ردیف‌های نامعتبر (نادیده گرفته می‌شوند)
                </p>
                <ul className="m-0 mt-1 list-inside list-disc space-y-0.5 text-[0.7rem] text-amber-800">
                  {parsed.invalidRows.slice(0, 5).map((row) => (
                    <li key={`${row.row}-${row.identifier}`}>
                      ردیف {toPersianDigits(String(row.row))}: {row.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-white p-3">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(event) => setAutoRefresh(event.target.checked)}
                className="mt-0.5 size-4 accent-brand-600"
              />
              <span>
                <span className="block text-[0.8rem] font-bold text-ink-900">
                  استعلام خودکار پس از بارگذاری
                </span>
                <span className="block text-[0.7rem] text-slate-500">
                  برای هر شناسه جدید، بدهی و مصرف دوره جاری از سامانه دریافت می‌شود.
                </span>
              </span>
            </label>

            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <button type="button" className="btn btn-ghost" onClick={reset} disabled={importing}>
                انتخاب فایل دیگر
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void upload()} disabled={importing}>
                {importing ? <Loader2 className="size-4 animate-spin" /> : <UploadCloud className="size-4" />}
                {importing
                  ? autoRefresh
                    ? "در حال بارگذاری و استعلام..."
                    : "در حال بارگذاری..."
                  : `بارگذاری ${formatNumber(parsed.rows.length)} شناسه`}
              </button>
            </div>
          </>
        ) : null}

        {step === "done" && result ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
              <span className="mx-auto grid size-12 place-items-center rounded-full bg-white text-emerald-600 shadow-sm">
                <BadgeCheck className="size-6" />
              </span>
              <p className="m-0 mt-2 text-[0.95rem] font-extrabold text-emerald-900">بارگذاری با موفقیت انجام شد</p>
              <p className="m-0 mt-1 text-[0.76rem] text-emerald-800">
                {formatNumber(result.inserted)} شناسه جدید به فهرست پایش اضافه شد.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <SummaryTile label="افزوده‌شده" value={formatNumber(result.inserted)} tone="brand" />
              <SummaryTile label="تکراری" value={formatNumber(result.duplicate)} tone="amber" />
              <SummaryTile label="نامعتبر" value={formatNumber(result.invalid)} tone="rose" />
            </div>
            {result.inserted === 0 ? (
              <p className="m-0 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[0.75rem] text-amber-800">
                همه شناسه‌های این فایل از قبل در فهرست شما وجود داشتند. برای دریافت اطلاعات جدید دکمه
                «به‌روزرسانی همه» را بزنید.
              </p>
            ) : null}
            <div className="flex items-center justify-end border-t border-slate-100 pt-3">
              <button type="button" className="btn btn-primary" onClick={close}>
                مشاهده فهرست کنتورها
              </button>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[0.76rem] text-rose-700">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <p className="m-0 leading-5">{error}</p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function SummaryTile({
  label,
  value,
  tone = "slate",
}: {
  label: string;
  value: string;
  tone?: "slate" | "brand" | "amber" | "rose";
}) {
  const tones: Record<string, string> = {
    slate: "border-slate-200 bg-slate-50 text-ink-900",
    brand: "border-brand-200 bg-brand-50 text-brand-800",
    amber: "border-amber-200 bg-amber-50 text-amber-800",
    rose: "border-rose-200 bg-rose-50 text-rose-800",
  };
  return (
    <div className={`rounded-xl border p-2.5 ${tones[tone]}`}>
      <p className="m-0 text-[0.66rem] opacity-75">{label}</p>
      <p className="num m-0 mt-0.5 text-[0.95rem] font-extrabold">{value}</p>
    </div>
  );
}
