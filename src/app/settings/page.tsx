import { ProviderConnection } from "@/components/ProviderConnection";
import { SettingsForm } from "@/components/SettingsForm";
import { getProviderStatus } from "@/lib/provider-account";
import { getProviderConfig, getSettingsDTO } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "تنظیمات اتصال | برقینو",
};

export default async function SettingsPage() {
  const settings = await getSettingsDTO();
  const config = await getProviderConfig();
  const providerStatus = await getProviderStatus(config.apiBaseUrl);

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
              رابط کاربری است و داده‌های آن ساختگی و روی صفحه برچسب‌گذاری شده است.
            </p>
          </div>
        </div>
      </header>

      <ProviderConnection initialStatus={providerStatus} />

      <SettingsForm initial={settings} />
    </div>
  );
}
