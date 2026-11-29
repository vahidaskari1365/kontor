import Link from "next/link";
import { Database, TerminalSquare } from "lucide-react";
import { Dashboard } from "@/components/Dashboard";
import { fetchMeterList } from "@/lib/meters";
import { getProviderStatus } from "@/lib/provider-account";
import { getProviderConfig } from "@/lib/settings";
import { errorMessage } from "@/lib/http";
import type { MeterListResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let data: MeterListResponse | null = null;
  let failure: string | null = null;
  let accountConnected = false;
  let accountMobile = "";
  let sourceBaseUrl = "";

  try {
    data = await fetchMeterList();
  } catch (error) {
    failure = errorMessage(error);
  }

  try {
    const config = await getProviderConfig();
    const status = await getProviderStatus(config.apiBaseUrl);
    accountConnected = status.connected;
    accountMobile = status.mobile;
    sourceBaseUrl = status.baseUrl;
  } catch {
    accountConnected = false;
  }

  if (!data) {
    return (
      <div className="mx-auto mt-10 max-w-xl">
        <div className="surface p-6 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-amber-50 text-amber-600 ring-1 ring-amber-100">
            <Database className="size-6" />
          </span>
          <h1 className="m-0 mt-3 text-lg font-extrabold text-ink-900">پایگاه‌داده آماده نیست</h1>
          <p className="m-0 mt-2 text-[0.86rem] leading-6 text-slate-600">
            اتصال به PostgreSQL برقرار نشد. روی ورسل از بخش Storage یک پایگاه‌داده Postgres بسازید و
            به پروژه وصل کنید (متغیر <span className="num ltr">DATABASE_URL</span> خودکار تزریق
            می‌شود)؛ جدول‌ها در اولین اجرا خودکار ساخته می‌شوند. روی سیستم خودتان، مقدار{" "}
            <span className="num ltr">DATABASE_URL</span> را در فایل{" "}
            <span className="num ltr">.env</span> تنظیم کنید.
          </p>
          {failure ? (
            <p className="mt-3 rounded-xl bg-rose-50 p-2.5 text-[0.72rem] text-rose-700">{failure}</p>
          ) : null}
          <div className="mt-4 flex items-center justify-center gap-2">
            <Link href="/" className="btn btn-primary">
              <TerminalSquare className="size-4" />
              تلاش مجدد
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Dashboard
      initialMeters={data.meters}
      initialSummary={data.summary}
      providerMode={data.providerMode}
      accountConnected={accountConnected}
      accountMobile={accountMobile}
      sourceBaseUrl={sourceBaseUrl}
    />
  );
}
