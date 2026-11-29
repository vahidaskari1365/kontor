import Link from "next/link";
import { SearchX } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto mt-10 max-w-lg">
      <div className="surface p-6 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-slate-100 text-slate-500 ring-1 ring-slate-200">
          <SearchX className="size-6" />
        </span>
        <h1 className="m-0 mt-3 text-lg font-extrabold text-ink-900">صفحه یا کنتور پیدا نشد</h1>
        <p className="m-0 mt-2 text-[0.85rem] leading-6 text-slate-600">
          آدرسی که باز کرده‌اید وجود ندارد یا کنتور موردنظر حذف شده است.
        </p>
        <Link href="/" className="btn btn-primary mt-4">
          بازگشت به داشبورد
        </Link>
      </div>
    </div>
  );
}
