"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock3,
  Loader2,
  RefreshCw,
  ServerCrash,
  TerminalSquare,
  X,
} from "lucide-react";
import { onTransportFailure, type TransportFailure } from "@/lib/api-client";

const POLL_INTERVAL_MS = 5000;
const MAX_AUTO_CHECKS = 60;

type GuardState = {
  failure: TransportFailure | null;
  checking: boolean;
  recovered: boolean;
  attempts: number;
  lastCheckAt: string | null;
};

/**
 * نگهبان محیط اجرا:
 * اگر پلتفرم میزبانی محیط را متوقف کند (صفحه «Sandbox Expired»)، به‌جای
 * پیام‌های پراکنده خطا، یک پنجره بازیابی نشان می‌دهد، به‌صورت خودکار
 * سلامت سرویس را می‌سنجد و پس از بازگشت، صفحه را دوباره بارگذاری می‌کند.
 */
export function SandboxGuard() {
  const [state, setState] = useState<GuardState>({
    failure: null,
    checking: false,
    recovered: false,
    attempts: 0,
    lastCheckAt: null,
  });
  const [dismissed, setDismissed] = useState(false);
  const attemptsRef = useRef(0);

  const check = useCallback(async (): Promise<boolean> => {
    setState((prev) => ({ ...prev, checking: true }));
    try {
      const response = await fetch(`/api/health?_ts=${Date.now()}`, {
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      const text = await response.text();
      const contentType = response.headers.get("content-type") ?? "";
      let ok = false;
      if (response.ok && (contentType.includes("json") || text.trimStart().startsWith("{"))) {
        try {
          const parsed = JSON.parse(text) as { ok?: boolean };
          ok = Boolean(parsed.ok);
        } catch {
          ok = false;
        }
      }
      setState((prev) => ({
        ...prev,
        checking: false,
        recovered: ok,
        lastCheckAt: new Date().toISOString(),
        attempts: prev.attempts + 1,
      }));
      return ok;
    } catch {
      setState((prev) => ({
        ...prev,
        checking: false,
        recovered: false,
        lastCheckAt: new Date().toISOString(),
        attempts: prev.attempts + 1,
      }));
      return false;
    }
  }, []);

  // دریافت رویداد قطع ارتباط
  useEffect(() => {
    return onTransportFailure((failure) => {
      if (failure.kind === "network" || failure.kind === "html" || failure.kind === "sandbox-expired") {
        attemptsRef.current = 0;
        setDismissed(false);
        setState((prev) => ({ ...prev, failure, recovered: false, attempts: 0 }));
      }
    });
  }, []);

  // بررسی دوره‌ای تا بازگشت محیط
  useEffect(() => {
    if (!state.failure || state.recovered) return;
    let cancelled = false;

    async function tick() {
      if (cancelled) return;
      if (attemptsRef.current >= MAX_AUTO_CHECKS) return;
      attemptsRef.current += 1;
      const ok = await check();
      if (ok && !cancelled) {
        window.setTimeout(() => {
          if (!cancelled) window.location.reload();
        }, 1200);
      }
    }

    const timer = window.setInterval(() => void tick(), POLL_INTERVAL_MS);
    void tick();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [state.failure, state.recovered, check]);

  if (!state.failure || dismissed) return null;

  const isSandbox = state.failure.kind === "sandbox-expired";

  return (
    <div className="fixed inset-x-0 bottom-0 z-[70] p-3 sm:p-4">
      <div className="mx-auto w-full max-w-3xl overflow-hidden rounded-2xl border border-amber-300 bg-white shadow-[0_30px_60px_-20px_rgba(6,26,47,0.45)]">
        <div className="flex items-start gap-2 bg-amber-50 px-4 py-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700">
            {state.recovered ? <CheckCircle2 className="size-5" /> : <ServerCrash className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[0.9rem] font-extrabold text-amber-900">
              {state.recovered
                ? "اتصال برگشت — صفحه در حال بارگذاری مجدد است"
                : isSandbox
                  ? "محیط اجرای پیش‌نمایش منقضی شده است"
                  : "ارتباط با سرور برنامه برقرار نیست"}
            </p>
            <p className="m-0 mt-1 text-[0.78rem] leading-6 text-amber-800">
              {isSandbox
                ? "این پیام از پلتفرم میزبانی می‌آید (Sandbox Expired) و به نرم‌افزار مربوط نیست: محیط شما متوقف شده و درخواست‌ها به API نمی‌رسند. از پنل پلتفرم «Restart / Reboot preview» را بزنید یا پیش‌نمایش را دوباره باز کنید. اگر می‌خواهید همیشه در دسترس باشد، برنامه را روی سیستم خودتان اجرا کنید."
                : state.failure.message}
            </p>
            <p className="m-0 mt-1 text-[0.72rem] text-amber-700">
              بررسی خودکار هر {POLL_INTERVAL_MS / 1000} ثانیه · تلاش{" "}
              {new Intl.NumberFormat("fa-IR").format(state.attempts)} · عنوان صفحه دریافتی: «
              {state.failure.title}»
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="rounded-lg p-1 text-amber-700/70 transition hover:bg-amber-100 hover:text-amber-900"
            aria-label="بستن هشدار"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-amber-100 px-4 py-3">
          <button
            type="button"
            className="btn btn-primary"
            onClick={async () => {
              const ok = await check();
              if (ok) window.location.reload();
            }}
            disabled={state.checking}
          >
            {state.checking ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            بررسی و بازیابی
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => window.location.reload()}>
            <Clock3 className="size-4" />
            بارگذاری مجدد صفحه
          </button>
          <details className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[0.74rem] leading-6 text-slate-600">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 font-bold text-ink-900">
              <TerminalSquare className="size-4 text-brand-600" />
              چطور روی سیستم خودم اجرا کنم؟ (بدون انقضای محیط)
            </summary>
            <ol className="m-0 mt-2 list-inside list-decimal space-y-1">
              <li>
                پروژه را روی سیستم خودتان (یا یک سرور ایران) قرار دهید و{" "}
                <code className="num ltr">npm install</code> را اجرا کنید.
              </li>
              <li>
                فایل <code className="num ltr">.env</code> را با آدرس پایگاه‌داده PostgreSQL تنظیم کنید (
                <code className="num ltr">DATABASE_URL</code>).
              </li>
              <li>
                <code className="num ltr">npx drizzle-kit push</code> برای ساخت جدول‌ها.
              </li>
              <li>
                <code className="num ltr">npm run build</code> و سپس <code className="num ltr">npm run start</code>.
              </li>
              <li>
                برنامه روی <code className="num ltr">http://localhost:3000</code> بالا می‌آید و داده‌ها در
                پایگاه‌داده خودتان می‌مانند.
              </li>
            </ol>
          </details>
          {state.lastCheckAt ? (
            <p className="m-0 w-full text-[0.68rem] text-slate-400">
              آخرین بررسی: {new Date(state.lastCheckAt).toLocaleTimeString("fa-IR")}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
