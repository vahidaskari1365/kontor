"use client";

import Link from "next/link";
import { useEffect } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Barghino page error:", error);
  }, [error]);

  return (
    <div className="mx-auto mt-10 max-w-xl">
      <div className="surface p-6 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="m-0 mt-3 text-lg font-extrabold text-ink-900">مشکلی در بارگذاری صفحه پیش آمد</h1>
        <p className="m-0 mt-2 text-[0.85rem] leading-6 text-slate-600">
          اطلاعات دقیق خطا در لاگ سرور ثبت شد. اگر تازه نصب کرده‌اید، ابتدا جدول‌های پایگاه‌داده را بسازید.
        </p>
        <pre className="ltr mt-3 max-h-40 overflow-auto rounded-xl bg-slate-900 p-3 text-left text-[0.72rem] text-slate-200">
          <code>{error.message}</code>
        </pre>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button type="button" className="btn btn-primary" onClick={() => reset()}>
            <RotateCcw className="size-4" />
            تلاش مجدد
          </button>
          <Link href="/" className="btn btn-ghost">
            بازگشت به داشبورد
          </Link>
        </div>
      </div>
    </div>
  );
}
