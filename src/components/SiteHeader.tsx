"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BookOpenText, LayoutDashboard, Radio, Settings2, Zap } from "lucide-react";
import * as store from "@/lib/store";

const NAV = [
  { href: "/", label: "داشبورد", icon: LayoutDashboard },
  { href: "/settings", label: "تنظیمات اتصال", icon: Settings2 },
  { href: "/help", label: "راهنما", icon: BookOpenText },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [providerMode, setProviderMode] = useState<"public" | "live" | "demo">("public");

  useEffect(() => {
    void store.getStoredSettings().then((settings) => setProviderMode(settings.providerMode));
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="group flex items-center gap-2.5">
          <span className="relative grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-600/25">
            <Zap className="size-5" strokeWidth={2.4} />
            <span className="absolute -bottom-1 -left-1 size-3 rounded-full border-2 border-white bg-amber-400" />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-[1.05rem] font-extrabold text-ink-900">برقینو</span>
            <span className="text-[0.66rem] font-medium text-slate-500">پایش کنتورهای برق</span>
          </span>
        </Link>

        <nav className="mx-auto hidden items-center gap-1 rounded-full border border-slate-200/80 bg-slate-50/90 p-1 md:flex">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.8rem] font-semibold transition ${
                  active
                    ? "bg-white text-brand-700 shadow-sm ring-1 ring-brand-100"
                    : "text-slate-500 hover:text-ink-800"
                }`}
              >
                <Icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="ms-auto flex items-center gap-2 md:ms-0">
          <span
            className={`chip border ${
              providerMode === "demo"
                ? "border-rose-200 bg-rose-50 text-rose-700"
                : "border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
            title={
              providerMode === "demo"
                ? "داده‌ها ساختگی هستند؛ برای استعلام واقعی به تنظیمات بروید"
                : providerMode === "live"
                  ? "استعلام واقعی با حساب متصل برق من"
                  : "استعلام واقعی بدون ورود، با شناسه قبض"
            }
          >
            <Radio className="size-3.5" />
            {providerMode === "demo"
              ? "حالت آزمایشی"
              : providerMode === "live"
                ? "اتصال حساب برق من"
                : "استعلام بدون اتصال"}
          </span>
        </div>
      </div>

      <nav className="flex items-center gap-1 overflow-x-auto border-t border-slate-100 px-3 py-2 md:hidden">
        {NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.78rem] font-semibold ${
                active ? "bg-brand-50 text-brand-700 ring-1 ring-brand-100" : "text-slate-500"
              }`}
            >
              <Icon className="size-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
