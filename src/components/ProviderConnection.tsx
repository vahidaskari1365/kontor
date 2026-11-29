"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BadgeCheck,
  Building2,
  CircleAlert,
  Database,
  Loader2,
  LogOut,
  MapPin,
  MessageSquareCode,
  Phone,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Unplug,
} from "lucide-react";
import { ToastStack, useToasts } from "@/components/Toast";
import { formatJalaliDateTime, formatNumber, formatToman, toPersianDigits, toEnglishDigits } from "@/lib/format";
import type { ProviderStatus } from "@/lib/types";
import { apiFetch, readJsonResponse } from "@/lib/api-client";

type Step = "mobile" | "code" | "connected";

export function ProviderConnection({ initialStatus }: { initialStatus: ProviderStatus }) {
  const router = useRouter();
  const { toasts, push, dismiss } = useToasts();
  const [status, setStatus] = useState<ProviderStatus>(initialStatus);
  const [step, setStep] = useState<Step>(initialStatus.connected ? "connected" : "mobile");
  const [mobile, setMobile] = useState(initialStatus.mobile ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "verify" | "sync" | "import" | "logout" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  async function sendCode() {
    setBusy("send");
    setError(null);
    setHint(null);
    try {
      const response = await apiFetch("/api/provider/otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "send", mobile }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) {
        setError(data?.error || "ارسال کد ناموفق بود.");
        setHint(data?.hint ?? null);
        return;
      }
      setStep("code");
      push("success", "کد تأیید ارسال شد", "کد پیامک‌شده به شماره موبایل شما را وارد کنید.");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "ارسال کد ناموفق بود.");
    } finally {
      setBusy(null);
    }
  }

  async function verifyCode() {
    setBusy("verify");
    setError(null);
    setHint(null);
    try {
      const response = await apiFetch("/api/provider/otp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step: "verify", mobile, code }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) {
        setError(data?.error || "تأیید کد ناموفق بود.");
        setHint(data?.hint ?? null);
        return;
      }
      setStatus(data.status as ProviderStatus);
      setStep("connected");
      setCode("");
      push(
        "success",
        "حساب برق من متصل شد",
        `${formatNumber(data.billCount ?? 0)} قبض واقعی در حساب شما پیدا شد.`,
      );
      router.refresh();
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "تأیید کد ناموفق بود.");
    } finally {
      setBusy(null);
    }
  }

  async function syncBills() {
    setBusy("sync");
    try {
      const response = await apiFetch("/api/provider/status", { method: "POST" });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "همگام‌سازی ناموفق بود.");
      setStatus(data.status as ProviderStatus);
      push("success", "فهرست قبوض به‌روز شد", `${formatNumber(data.synced ?? 0)} قبض خوانده شد.`);
    } catch (syncError) {
      push("error", "همگام‌سازی ناموفق بود", syncError instanceof Error ? syncError.message : undefined);
    } finally {
      setBusy(null);
    }
  }

  async function importBills() {
    setBusy("import");
    try {
      const response = await apiFetch("/api/provider/import-bills", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ all: true, refresh: true }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "افزودن قبوض ناموفق بود.");
      push(
        "success",
        "قبوض واقعی به فهرست پایش اضافه شد",
        `${formatNumber(data.added ?? 0)} قبض جدید · ${formatNumber(data.duplicates ?? 0)} از قبل موجود بود.`,
      );
      router.refresh();
    } catch (importError) {
      push("error", "افزودن قبوض ناموفق بود", importError instanceof Error ? importError.message : undefined);
    } finally {
      setBusy(null);
    }
  }

  async function logout() {
    setBusy("logout");
    try {
      const response = await apiFetch("/api/provider/disconnect", { method: "POST" });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "قطع اتصال ناموفق بود.");
      setStatus((prev) => ({ ...prev, connected: false, bills: [], billCount: 0, mobile: "", displayName: "" }));
      setStep("mobile");
      setMobile("");
      push("info", "اتصال حساب قطع شد", "برای استعلام واقعی دوباره وارد شوید.");
      router.refresh();
    } catch (logoutError) {
      push("error", "قطع اتصال ناموفق بود", logoutError instanceof Error ? logoutError.message : undefined);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <section className="surface overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="m-0 flex items-center gap-1.5 text-[1rem] font-extrabold text-ink-900">
              <Database className="size-4.5 text-brand-600" />
              اتصال حساب برق من (اختیاری — برای شماره بدنه کنتور)
            </h2>
            <p className="m-0 mt-1 text-[0.74rem] leading-6 text-slate-500">
              استعلام‌ها مستقیماً از سرویس <span className="num ltr font-semibold">{status.baseUrl}</span> انجام
              می‌شود؛ همان سرویسی که وب‌اپ و اپ «برق من» استفاده می‌کند.
            </p>
          </div>
          {status.connected ? (
            <span className="chip border border-emerald-200 bg-emerald-50 text-emerald-700">
              <BadgeCheck className="size-3.5" />
              متصل
            </span>
          ) : (
            <span className="chip border border-rose-200 bg-rose-50 text-rose-700">
              <Unplug className="size-3.5" />
              متصل نیست
            </span>
          )}
        </div>

        <div className="p-4 sm:p-5">
          {step !== "connected" ? (
            <div className="grid gap-4 lg:grid-cols-[1fr_1.05fr]">
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center gap-1.5 text-[0.82rem] font-bold text-ink-900">
                  <Phone className="size-4 text-brand-600" />
                  {step === "mobile" ? "شماره موبایل حساب برق من" : "کد تأیید پیامک‌شده"}
                </div>

                {step === "mobile" ? (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void sendCode();
                    }}
                    className="space-y-3"
                  >
                    <input
                      value={mobile}
                      onChange={(event) => setMobile(toEnglishDigits(event.target.value))}
                      placeholder="09123456789"
                      dir="ltr"
                      inputMode="tel"
                      className="field num text-left"
                      aria-label="شماره موبایل"
                    />
                    <button type="submit" className="btn btn-primary w-full" disabled={busy !== null}>
                      {busy === "send" ? <Loader2 className="size-4 animate-spin" /> : <MessageSquareCode className="size-4" />}
                      دریافت کد تأیید
                    </button>
                    <p className="m-0 text-[0.7rem] leading-5 text-slate-400">
                      همان شماره‌ای که در سامانه برق من ثبت شده است. کد تأیید توسط سامانه برق من پیامک می‌شود و
                      فقط برای همان حساب معتبر است.
                    </p>
                  </form>
                ) : (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void verifyCode();
                    }}
                    className="space-y-3"
                  >
                    <input
                      value={code}
                      onChange={(event) => setCode(toEnglishDigits(event.target.value))}
                      placeholder="کد پیامک‌شده"
                      dir="ltr"
                      inputMode="numeric"
                      className="field num text-center text-lg tracking-[0.5em]"
                      aria-label="کد تأیید"
                      autoFocus
                    />
                    <button type="submit" className="btn btn-primary w-full" disabled={busy !== null}>
                      {busy === "verify" ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                      تأیید و اتصال حساب
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost w-full"
                      onClick={() => {
                        setStep("mobile");
                        setCode("");
                        setError(null);
                      }}
                      disabled={busy !== null}
                    >
                      تغییر شماره موبایل
                    </button>
                  </form>
                )}

                {error ? (
                  <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[0.74rem] leading-6 text-rose-800">
                    <p className="m-0 flex items-start gap-1.5 font-bold">
                      <CircleAlert className="mt-1 size-4 shrink-0" />
                      {error}
                    </p>
                    {hint ? <p className="m-0 mt-1 opacity-80">{hint}</p> : null}
                  </div>
                ) : null}
              </div>

              <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 text-[0.76rem] leading-6 text-sky-900">
                <p className="m-0 flex items-center gap-1.5 text-[0.82rem] font-extrabold">
                  <Server className="size-4" />
                  داده از کجا می‌آید؟
                </p>
                <ul className="m-0 mt-2 list-inside list-disc space-y-1.5">
                  <li>
                    هاست رسمی: <span className="num ltr">https://uiapi2.saapa.ir</span>
                  </li>
                  <li>
                    ورود با کد یک‌بارمصرف: <span className="num ltr">/api/otp/sendCode</span> و{" "}
                    <span className="num ltr">/api/otp/verifyCode</span>
                  </li>
                  <li>
                    فهرست قبوض حساب: <span className="num ltr">/api/ebills/GetBills</span>
                  </li>
                  <li>
                    جزئیات قبض (بدهی، مصرف، مهلت پرداخت):{" "}
                    <span className="num ltr">/api/ebills/GetPowerBillData</span>
                  </li>
                </ul>
                <p className="m-0 mt-2 rounded-lg bg-white/70 p-2 text-[0.72rem]">
                  بدون احراز هویت، سامانه برق من اطلاعات قبض شخصی نمی‌دهد؛ به همین دلیل نرم‌افزار تا زمانی که
                  حساب خود را وصل نکنید هیچ عدد واقعی نشان نمی‌دهد. توکن دسترسی فقط در پایگاه‌داده سرور ذخیره
                  می‌شود.
                </p>
                <p className="m-0 mt-2 text-[0.72rem] opacity-80">
                  اگر سرور شما خارج از ایران است، آدرس این سرویس را در بخش «مشخصات سرویس» به یک واسط داخل ایران
                  تغییر دهید.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <p className="m-0 text-[0.68rem] text-emerald-700">حساب متصل</p>
                  <p className="m-0 mt-1 text-[0.86rem] font-extrabold text-emerald-900">
                    {status.displayName || "کاربر برق من"}
                  </p>
                  <p className="num ltr m-0 text-[0.72rem] text-emerald-700">
                    {toPersianDigits(status.mobile) || "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="m-0 text-[0.68rem] text-slate-500">قبوض موجود در حساب</p>
                  <p className="num m-0 mt-1 text-[0.86rem] font-extrabold text-ink-900">
                    {formatNumber(status.billCount)}
                  </p>
                  <p className="m-0 text-[0.7rem] text-slate-500">
                    آخرین همگام‌سازی: {status.lastSyncAt ? formatJalaliDateTime(status.lastSyncAt) : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="m-0 text-[0.68rem] text-slate-500">انقضای توکن</p>
                  <p className="m-0 mt-1 text-[0.78rem] font-bold text-ink-900">
                    {status.tokenExpiresAt ? formatJalaliDateTime(status.tokenExpiresAt) : "—"}
                  </p>
                  <p className="m-0 text-[0.7rem] text-slate-500">
                    {status.nationalCode ? `کد ملی ثبت‌شده: ${toPersianDigits(status.nationalCode)}` : "کد ملی ثبت نشده"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-primary" onClick={() => void importBills()} disabled={busy !== null}>
                  {busy === "import" ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                  افزودن همه قبوض واقعی به پایش
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => void syncBills()} disabled={busy !== null}>
                  {busy === "sync" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                  همگام‌سازی قبوض
                </button>
                <button type="button" className="btn btn-danger" onClick={() => void logout()} disabled={busy !== null}>
                  {busy === "logout" ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
                  قطع اتصال حساب
                </button>
              </div>

              {status.bills.length ? (
                <div className="table-wrap max-h-72 overflow-y-auto">
                  <table className="data-table min-w-[620px]">
                    <thead>
                      <tr>
                        <th>عنوان قبض</th>
                        <th>شناسه قبض</th>
                        <th>شماره بدنه کنتور</th>
                        <th>بدهی (تومان)</th>
                        <th>وضعیت</th>
                        <th>شرکت توزیع / شهر</th>
                      </tr>
                    </thead>
                    <tbody>
                      {status.bills.map((bill) => (
                        <tr key={bill.billIdentifier}>
                          <td className="font-semibold text-ink-900">{bill.title || bill.customerName || "—"}</td>
                          <td className="num ltr text-slate-600">{toPersianDigits(bill.billIdentifier)}</td>
                          <td className="num ltr text-slate-600">
                            {bill.serialNumber ? toPersianDigits(bill.serialNumber) : "—"}
                          </td>
                          <td className="num font-bold text-rose-600">{formatToman(bill.debtToman)}</td>
                          <td>
                            <span
                              className={`chip border ${
                                bill.isPaid
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : "border-amber-200 bg-amber-50 text-amber-700"
                              }`}
                            >
                              {bill.isPaid ? "پرداخت‌شده" : "پرداخت‌نشده"}
                            </span>
                          </td>
                          <td className="text-[0.74rem] text-slate-500">
                            <span className="flex items-center gap-1">
                              <Building2 className="size-3.5 text-slate-400" />
                              {bill.companyTitle || "—"}
                            </span>
                            <span className="flex items-center gap-1">
                              <MapPin className="size-3.5 text-slate-400" />
                              {bill.city || "—"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="m-0 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3 text-[0.76rem] text-slate-500">
                  هنوز قبضی خوانده نشده است. دکمه «همگام‌سازی قبوض» را بزنید.
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
