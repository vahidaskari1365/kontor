"use client";

import { useState } from "react";
import {
  BadgeCheck,
  FlaskConical,
  Unplug,
  KeyRound,
  Loader2,
  PlugZap,
  Radio,
  Save,
  ServerCog,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { ToastStack, useToasts } from "@/components/Toast";
import type { ProviderMode, SettingsDTO } from "@/lib/types";
import { describeError, requestJson } from "@/lib/api-client";
import { ConnectionCheck } from "@/components/ConnectionCheck";
import * as store from "@/lib/store";

export function SettingsForm({ initial }: { initial: SettingsDTO }) {
  const { toasts, push, dismiss } = useToasts();
  const [providerMode, setProviderMode] = useState<ProviderMode>(initial.providerMode);
  const [apiBaseUrl, setApiBaseUrl] = useState(initial.apiBaseUrl);
  const [apiKey, setApiKey] = useState("");
  const [proxyUrl, setProxyUrl] = useState(initial.proxyUrl ?? "");
  const [httpMethod, setHttpMethod] = useState(initial.httpMethod);
  const [amountUnit, setAmountUnit] = useState(initial.amountUnit);
  const [timeoutMs, setTimeoutMs] = useState(String(initial.timeoutMs));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saved, setSaved] = useState<SettingsDTO>(initial);
  const [sample, setSample] = useState("9031385004120");
  const [diagnose, setDiagnose] = useState<{
    health?: { ok?: boolean; schemaReady?: boolean; providerBase?: string; latencyMs?: number; hint?: string; error?: string };
    provider?: {
      reachable: boolean;
      message: string;
      status?: number;
      blockedReason?: string | null;
      advice?: string;
      baseUrl?: string;
      usedProxy?: boolean;
      stages?: { stage: string; ok: boolean; detail: string; ms: number }[];
    };
  } | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);

  async function runDiagnostics() {
    setDiagnosing(true);
    try {
      const config = await store.resolveProviderConfig();
      const response = await requestJson<{
        health?: { ok?: boolean; schemaReady?: boolean; providerBase?: string; latencyMs?: number; hint?: string; error?: string };
        provider?: {
          reachable: boolean;
          message: string;
          status?: number;
          blockedReason?: string | null;
          advice?: string;
          baseUrl?: string;
          usedProxy?: boolean;
          stages?: { stage: string; ok: boolean; detail: string; ms: number }[];
        };
      }>({ path: "/api/diagnose", method: "POST", body: { config } });
      setDiagnose(response as typeof diagnose);
      push(
        "info",
        "بررسی سیستم انجام شد",
        response?.provider?.reachable
          ? "ذخیره‌سازی محلی سالم است و سرویس برق من پاسخ می‌دهد."
          : "ذخیره‌سازی محلی سالم است اما سرویس برق من در دسترس نیست (یا دسترسی ندارد).",
      );
    } catch (error) {
      push("error", "بررسی سیستم ناموفق بود", describeError(error));
    } finally {
      setDiagnosing(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const next = await store.saveSettingsDTO({
        providerMode,
        apiBaseUrl,
        apiKey,
        proxyUrl,
        httpMethod,
        amountUnit,
        timeoutMs: Number(timeoutMs) || 12000,
      });
      setSaved(next);
      setApiKey("");
      push("success", "تنظیمات ذخیره شد", "از این پس استعلام‌ها با تنظیمات جدید انجام می‌شود.");
    } catch (error) {
      push("error", "ذخیره ناموفق بود", error instanceof Error ? error.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function testConnection() {
    setTesting(true);
    try {
      const config = await store.resolveProviderConfig();
      const account = await store.getAccount();
      const billsCache = await store.getBillsCache();
      const data = await requestJson<{ error?: string; sample?: { customerName?: string; debtAmount?: number; consumptionKwh?: number } }>(
        {
          path: "/api/settings/test",
          method: "POST",
          body: { identifier: sample, config, token: account?.token ?? null, billsCache: billsCache.slice(0, 200) },
        },
      );
      if (data?.error) throw new Error(data.error);
      push(
        "success",
        "تست اتصال موفق بود",
        `نام مشترک: ${data?.sample?.customerName ?? "—"} · بدهی: ${data?.sample?.debtAmount ?? 0} تومان · مصرف: ${data?.sample?.consumptionKwh ?? 0} کیلووات‌ساعت`,
      );
    } catch (error) {
      push("error", "تست اتصال ناموفق بود", error instanceof Error ? error.message : undefined);
    } finally {
      setTesting(false);
    }
  }

  return (
    <>
      <div className="space-y-5">
        <section className="surface p-4 sm:p-5">
          <h2 className="m-0 flex items-center gap-1.5 text-[1rem] font-extrabold text-ink-900">
            <ServerCog className="size-4.5 text-brand-600" />
            منبع داده
          </h2>
          <p className="m-0 mt-1 text-[0.76rem] leading-6 text-slate-500">
            برای دیدن بدهی و مصرف واقعی لازم نیست به حساب برق من وصل شوید: سامانه برق من با «شناسه قبض»
            بدون ورود هم پاسخ می‌دهد. اگر می‌خواهید با «شماره بدنه کنتور» یا برای چندین قبض حساب کار کنید،
            اتصال حساب (بالای همین صفحه) را فعال کنید.
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {(
              [
                {
                  key: "public" as ProviderMode,
                  title: "بدون اتصال (مهمان)",
                  description:
                    "بدون ورود؛ فقط شناسه قبض ۱۳ رقمی را وارد کنید و بدهی، مصرف و مهلت پرداخت واقعی را ببینید.",
                  icon: Unplug,
                },
                {
                  key: "live" as ProviderMode,
                  title: "با اتصال حساب",
                  description:
                    "ورود با موبایل و کد پیامک؛ شناسه قبض و شماره بدنه کنتور هر دو قابل استعلام و افزودن خودکار قبوض است.",
                  icon: ShieldCheck,
                },
                {
                  key: "demo" as ProviderMode,
                  title: "آزمایشی (ساختگی)",
                  description:
                    "هیچ استعلامی انجام نمی‌شود و داده‌ها ساخته می‌شوند؛ فقط برای تست رابط و با برچسب هشدار.",
                  icon: FlaskConical,
                },
              ]
            ).map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setProviderMode(option.key)}
                className={`rounded-2xl border p-4 text-right transition ${
                  providerMode === option.key
                    ? "border-brand-400 bg-brand-50/70 ring-2 ring-brand-100"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <span className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[0.86rem] font-extrabold text-ink-900">
                    <option.icon
                      className={`size-4 ${providerMode === option.key ? "text-brand-600" : "text-slate-400"}`}
                    />
                    {option.title}
                  </span>
                  <span
                    className={`grid size-4 place-items-center rounded-full border ${
                      providerMode === option.key ? "border-brand-600 bg-brand-600" : "border-slate-300"
                    }`}
                  >
                    {providerMode === option.key ? <span className="size-1.5 rounded-full bg-white" /> : null}
                  </span>
                </span>
                <span className="mt-1.5 block text-[0.72rem] leading-5 text-slate-500">
                  {option.description}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className={`surface p-4 sm:p-5 ${providerMode === "demo" ? "opacity-70" : ""}`}>
          <h2 className="m-0 flex items-center gap-1.5 text-[1rem] font-extrabold text-ink-900">
            <PlugZap className="size-4.5 text-brand-600" />
            مشخصات سرویس واسط (اختیاری)
          </h2>
          <p className="m-0 mt-1 text-[0.74rem] leading-6 text-slate-500">
            خالی بگذارید تا درخواست‌ها مستقیم به سرویس رسمی برق من (https://uiapi2.saapa.ir) برود. اگر سرور شما
            خارج از ایران است، آدرس یک واسط/پراکسی داخل ایران را وارد کنید؛ واسط باید همین مسیرها را عبور دهد:
            <span className="num ltr mx-1">/api/otp/*</span> و
            <span className="num ltr mx-1">/api/ebills/*</span>.
          </p>

          <div className="mt-3 grid gap-3">
            <div>
              <label className="label" htmlFor="api-url">
                آدرس سرویس (اختیاری)
              </label>
              <input
                id="api-url"
                value={apiBaseUrl}
                onChange={(event) => setApiBaseUrl(event.target.value)}
                placeholder="https://uiapi2.saapa.ir"
                dir="ltr"
                className="field text-left"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="api-key">
                  توکن دستی {saved.hasApiKey ? `(${saved.apiKeyHint})` : "(اختیاری)"}
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="api-key"
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    placeholder={saved.hasApiKey ? "برای تغییر، توکن جدید را وارد کنید" : "برای واسط‌های نیازمند توکن"}
                    dir="ltr"
                    type="password"
                    className="field pr-9 text-left"
                    autoComplete="off"
                  />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="api-unit">
                  واحد مبلغ در پاسخ سرویس
                </label>
                <select
                  id="api-unit"
                  value={amountUnit}
                  onChange={(event) => setAmountUnit(event.target.value as "toman" | "rial")}
                  className="field"
                >
                  <option value="toman">تومان</option>
                  <option value="rial">ریال (تبدیل خودکار به تومان)</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="api-method">
                  روش درخواست
                </label>
                <select
                  id="api-method"
                  value={httpMethod}
                  onChange={(event) => setHttpMethod(event.target.value as "POST" | "GET")}
                  className="field"
                >
                  <option value="POST">POST (پیش‌فرض برق من)</option>
                  <option value="GET">GET</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="proxy-url">
                  پروکسی خروجی (اختیاری)
                </label>
                <input
                  id="proxy-url"
                  value={proxyUrl}
                  onChange={(event) => setProxyUrl(event.target.value)}
                  placeholder="http://user:pass@127.0.0.1:8080"
                  dir="ltr"
                  className="field text-left"
                />
                <p className="m-0 mt-1 text-[0.68rem] leading-5 text-slate-400">
                  اگر سرور خارج از ایران است، آدرس پروکسی داخلی را وارد کنید تا درخواست‌های برق من از آن عبور
                  کنند.
                </p>
              </div>
              <div>
                <label className="label" htmlFor="api-timeout">
                  زمان انتظار (میلی‌ثانیه)
                </label>
                <input
                  id="api-timeout"
                  value={timeoutMs}
                  onChange={(event) => setTimeoutMs(event.target.value.replace(/[^0-9]/g, ""))}
                  dir="ltr"
                  inputMode="numeric"
                  className="field num text-left"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              ذخیره تنظیمات
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void testConnection()} disabled={testing}>
              {testing ? <Loader2 className="size-4 animate-spin" /> : <PlugZap className="size-4" />}
              تست استعلام
            </button>
            <input
              value={sample}
              onChange={(event) => setSample(event.target.value)}
              dir="ltr"
              aria-label="شناسه قبض نمونه برای تست"
              placeholder="شناسه قبض ۱۳ رقمی"
              className="field num w-48 py-1.5 text-left text-[0.78rem]"
            />
          </div>

          <p className="m-0 mt-2 flex flex-wrap items-center gap-2 text-[0.7rem] text-slate-400">
            <span className="chip border border-slate-200 bg-slate-50 text-slate-500">
              <ShieldCheck className="size-3.5" />
              توکن و تنظیمات فقط در مرورگر خودتان ذخیره می‌شود
            </span>
            {saved.updatedAt ? <span>آخرین ذخیره ثبت شده است</span> : null}
          </p>
        </section>

        <section className="surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 flex items-center gap-1.5 text-[1rem] font-extrabold text-ink-900">
              <ServerCog className="size-4.5 text-brand-600" />
              بررسی سلامت سیستم
            </h2>
            <ConnectionCheck />
            <button type="button" className="btn btn-ghost" onClick={() => void runDiagnostics()} disabled={diagnosing}>
              {diagnosing ? <Loader2 className="size-4 animate-spin" /> : <PlugZap className="size-4" />}
              بررسی اتصال‌ها
            </button>
          </div>
          <p className="m-0 mt-1 text-[0.74rem] leading-6 text-slate-500">
            اگر صفحه خطای عجیب داد یا پاسخ JSON نبود، این بررسی نشان می‌دهد مشکل از ذخیره‌سازی مرورگر است یا از
            دسترسی به سرویس برق من.
          </p>
          {diagnose ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[0.76rem] leading-6">
                <p className="m-0 font-bold text-ink-900">ذخیره‌سازی محلی مرورگر</p>
                <p className="m-0">{diagnose.health?.ok ? "آماده است" : "در دسترس نیست"}</p>
                {diagnose.health?.providerBase ? (
                  <p className="num ltr m-0 text-[0.68rem] text-slate-500">{diagnose.health.providerBase}</p>
                ) : null}
                {diagnose.health?.hint || diagnose.health?.error ? (
                  <p className="m-0 text-[0.7rem] text-rose-700">{diagnose.health.hint ?? diagnose.health.error}</p>
                ) : null}
              </div>
              <div
                className={`rounded-xl border p-3 text-[0.76rem] leading-6 ${
                  diagnose.provider?.reachable
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-amber-200 bg-amber-50 text-amber-900"
                }`}
              >
                <p className="m-0 font-bold">سرویس برق من</p>
                <p className="m-0">{diagnose.provider?.reachable ? "پاسخ می‌دهد" : "در دسترس نیست"}</p>
                <p className="m-0 text-[0.7rem] opacity-80">{diagnose.provider?.message}</p>
              </div>
              {diagnose.provider?.stages?.length ? (
                <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-white p-3">
                  <p className="m-0 text-[0.76rem] font-bold text-ink-900">گزارش مرحله‌به‌مرحله شبکه</p>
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
                  {diagnose.provider.blockedReason === "geo-block" ? (
                    <p className="m-0 mt-2 rounded-lg bg-amber-50 p-2 text-[0.72rem] leading-5 text-amber-900">
                      اتصال TCP برقرار می‌شود اما TLS از سمت سرور برق من قطع می‌شود: دسترسی فقط از داخل ایران
                      مجاز است. راه‌حل قطعی: اجرا روی سرور ایران یا ثبت پروکسی خروجی داخلی در فیلد بالا.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="surface p-4 sm:p-5">
          <h2 className="m-0 flex items-center gap-1.5 text-[1rem] font-extrabold text-ink-900">
            <BadgeCheck className="size-4.5 text-brand-600" />
            پاسخ سرویس چگونه خوانده می‌شود؟
          </h2>
          <div className="mt-3 grid gap-2 text-[0.76rem] leading-6 text-slate-600">
            <p className="m-0">
              بدهی از فیلد <code className="num ltr">total_bill_debt</code> (ریال) گرفته و به تومان تبدیل می‌شود.
            </p>
            <p className="m-0">
              مصرف دوره از <code className="num ltr">total_use</code> (کیلووات‌ساعت) و مهلت پرداخت از
              <code className="num ltr mx-1">payment_dead_line</code> (تاریخ شمسی) خوانده می‌شود.
            </p>
            <p className="m-0">
              شماره بدنه کنتور از <code className="num ltr">serial_number</code>، شناسه پرداخت از
              <code className="num ltr mx-1">payment_identifier</code> و شرکت توزیع از
              <code className="num ltr mx-1">company_name</code> استخراج می‌شود.
            </p>
          </div>
          <p className="m-0 mt-3 flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[0.74rem] leading-6 text-amber-900">
            <TriangleAlert className="mt-1 size-4 shrink-0" />
            این سرویس، API عمومیِ مستند رسمی نیست و ساختار پاسخ ممکن است تغییر کند؛ نرم‌افزار در صورت تغییر، خطای
            واقعی سرویس را نمایش می‌دهد و هیچ عددی از خودش نمی‌سازد.
          </p>
        </section>
      </div>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
