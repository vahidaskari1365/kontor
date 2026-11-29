"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ProviderConnection } from "@/components/ProviderConnection";
import { SettingsForm } from "@/components/SettingsForm";
import * as store from "@/lib/store";
import type { ProviderStatus, SettingsDTO } from "@/lib/types";

/** نمای تنظیمات — داده‌ها از پایگاه‌داده محلی مرورگر خوانده می‌شود */
export function SettingsView() {
  const [settings, setSettings] = useState<SettingsDTO | null>(null);
  const [status, setStatus] = useState<ProviderStatus | null>(null);

  useEffect(() => {
    void (async () => {
      setSettings(await store.getSettingsDTO());
      setStatus(await store.getProviderStatus());
    })();
  }, []);

  return (
    <div className="space-y-5">
      <header className="surface overflow-hidden">
        <div className="hero-gradient relative px-5 py-5 text-white sm:px-6">
          <div className="hero-grid pointer-events-none absolute inset-0" />
          <div className="relative">
            <p className="m-0 text-[0.72rem] font-semibold text-brand-200">تنظیمات</p>
            <h1 className="m-0 mt-1 text-[1.4rem] font-extrabold sm:text-[1.7rem]">
              اتصال به سامانه «برق من»
            </h1>
            <p className="m-0 mt-2 max-w-2xl text-[0.8rem] leading-6 text-white/70">
              اطلاعات واقعی بدهی و مصرف از سرویس برق من (SAAPA) با احراز هویت حساب خودتان گرفته می‌شود.
              اگر حساب را وصل نکنید، نرم‌افزار هیچ عدد واقعی‌ای نمایش نمی‌دهد؛ حالت نمایشی فقط برای آزمایش
              رابط کاربری است و داده‌های آن ساختگی و روی صفحه برچسب‌گذاری شده است. تنظیمات و داده‌ها فقط در
              مرورگر همین دستگاه شما ذخیره می‌شوند.
            </p>
          </div>
        </div>
      </header>

      {!settings || !status ? (
        <div className="flex items-center justify-center gap-2 py-14 text-slate-500">
          <Loader2 className="size-5 animate-spin" />
          <span className="text-[0.8rem]">در حال خواندن تنظیمات محلی...</span>
        </div>
      ) : (
        <>
          <ProviderConnection
            initialStatus={status}
            onStatusChange={(next) => setStatus(next)}
          />
          <SettingsForm initial={settings} />
        </>
      )}
    </div>
  );
}
