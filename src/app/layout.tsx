import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SandboxGuard } from "@/components/SandboxGuard";
import { SiteHeader } from "@/components/SiteHeader";
import { getProviderConfig } from "@/lib/settings";
import "./globals.css";

export const metadata: Metadata = {
  title: "برقینو | پایش بدهی و مصرف کنتورهای برق",
  description:
    "شماره بدنه کنتور یا شناسه قبض را وارد کنید، فایل اکسل کنتورها را بارگذاری کنید و بدهی و مصرف همه کنتورها را یک‌جا ببینید.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  let providerMode: "public" | "live" | "demo" = "public";
  try {
    const config = await getProviderConfig();
    providerMode = config.providerMode;
  } catch {
    providerMode = "public";
  }

  return (
    <html lang="fa" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@300;400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">
        <SiteHeader providerMode={providerMode} />
        <main className="mx-auto w-full max-w-[1280px] px-4 pb-16 pt-5 sm:px-6 lg:px-8">
          {children}
        </main>
        <SandboxGuard />
        <footer className="border-t border-slate-200/70 bg-white/60 py-6">
          <div className="mx-auto flex w-full max-w-[1280px] flex-col items-center justify-between gap-3 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
            <p className="m-0">
              برقینو — پایشگر بدهی و مصرف کنتورهای برق · ساخته‌شده با Next.js و PostgreSQL
            </p>
            <p className="m-0 flex items-center gap-2">
              <span className="inline-block size-1.5 rounded-full bg-brand-500" />
              داده‌های نمایشی برای تست رابط کاربری · قابل اتصال به سرویس «برق من»
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
