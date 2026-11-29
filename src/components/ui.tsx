import type { ReactNode } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  CircleDot,
  Clock3,
  Database,
  FlaskConical,
  Radio,
  ReceiptText,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { BILL_STATUS_LABELS, IDENTIFIER_TYPE_LABELS, formatNumber, formatToman } from "@/lib/format";
import type { BillStatus, MeterStatus, ProviderMode } from "@/lib/types";

export const BILL_STATUS_STYLES: Record<BillStatus, string> = {
  paid: "border-emerald-200 bg-emerald-50 text-emerald-700",
  unpaid: "border-amber-200 bg-amber-50 text-amber-700",
  overdue: "border-rose-200 bg-rose-50 text-rose-700",
};

export const BILL_STATUS_ICONS: Record<BillStatus, typeof CircleDot> = {
  paid: BadgeCheck,
  unpaid: Clock3,
  overdue: AlertTriangle,
};

export function BillStatusChip({ status }: { status: BillStatus }) {
  const Icon = BILL_STATUS_ICONS[status];
  return (
    <span className={`chip border ${BILL_STATUS_STYLES[status]}`}>
      <Icon className="size-3.5" />
      {BILL_STATUS_LABELS[status]}
    </span>
  );
}

export function MeterStatusChip({ status }: { status: MeterStatus }) {
  if (status === "ok") {
    return (
      <span className="chip border border-emerald-200 bg-emerald-50 text-emerald-700">
        <BadgeCheck className="size-3.5" />
        استعلام موفق
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="chip border border-rose-200 bg-rose-50 text-rose-700">
        <AlertTriangle className="size-3.5" />
        خطا در استعلام
      </span>
    );
  }
  return (
    <span className="chip border border-slate-200 bg-slate-50 text-slate-600">
      <Clock3 className="size-3.5" />
      در انتظار استعلام
    </span>
  );
}

export function IdentifierTypeChip({ type }: { type: "meter" | "bill" }) {
  return (
    <span
      className={`chip border ${
        type === "bill"
          ? "border-sky-200 bg-sky-50 text-sky-700"
          : "border-violet-200 bg-violet-50 text-violet-700"
      }`}
    >
      {type === "bill" ? <ReceiptText className="size-3.5" /> : <ShieldCheck className="size-3.5" />}
      {IDENTIFIER_TYPE_LABELS[type]}
    </span>
  );
}

export function SourceChip({ source }: { source?: string | null }) {
  if (!source) {
    return <span className="chip border border-slate-200 bg-slate-50 text-slate-400">—</span>;
  }
  if (source === "saapa") {
    return (
      <span className="chip border border-emerald-200 bg-emerald-50 text-emerald-700" title="دریافت مستقیم از سرویس برق من">
        <ShieldCheck className="size-3.5" />
        سرویس برق من
      </span>
    );
  }
  if (source === "custom") {
    return (
      <span className="chip border border-sky-200 bg-sky-50 text-sky-700" title="دریافت از سرویس واسط تنظیم‌شده">
        <Radio className="size-3.5" />
        سرویس واسط
      </span>
    );
  }
  if (source === "pishkhan") {
    return (
      <span
        className="chip border border-amber-200 bg-amber-50 text-amber-800"
        title="دریافت از درگاه پیشخوان ساپا (مسیر جایگزین) — بدهی و مهلت در این مسیر در دسترس نیست"
      >
        <Building2 className="size-3.5" />
        پیشخوان ساپا (جایگزین)
      </span>
    );
  }
  if (source === "manual") {
    return (
      <span className="chip border border-violet-200 bg-violet-50 text-violet-700" title="مقادیر به‌صورت دستی وارد شده‌اند">
        <Database className="size-3.5" />
        ثبت دستی
      </span>
    );
  }
  return (
    <span className="chip border border-rose-200 bg-rose-50 text-rose-700" title="داده ساختگی برای آزمایش رابط کاربری">
      <TriangleAlert className="size-3.5" />
      آزمایشی (ساختگی)
    </span>
  );
}

export function ProviderBadge({ mode }: { mode: ProviderMode }) {
  return (
    <span
      className={`chip border ${
        mode === "demo"
          ? "border-rose-200 bg-rose-50 text-rose-700"
          : "border-emerald-200 bg-emerald-50 text-emerald-700"
      }`}
    >
      {mode === "demo" ? <FlaskConical className="size-3.5" /> : <Radio className="size-3.5" />}
      {mode === "demo"
        ? "داده نمایشی (ساختگی)"
        : mode === "live"
          ? "داده واقعی با اتصال حساب"
          : "داده واقعی بدون اتصال"}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "brand",
}: {
  label: string;
  value: string;
  hint?: string;
  icon: ReactNode;
  tone?: "brand" | "amber" | "rose" | "slate" | "sky";
}) {
  const tones: Record<string, string> = {
    brand: "bg-brand-50 text-brand-700 ring-brand-100",
    amber: "bg-amber-50 text-amber-700 ring-amber-100",
    rose: "bg-rose-50 text-rose-700 ring-rose-100",
    slate: "bg-slate-100 text-slate-700 ring-slate-200",
    sky: "bg-sky-50 text-sky-700 ring-sky-100",
  };
  return (
    <div className="surface flex items-start justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="m-0 text-[0.74rem] font-semibold text-slate-500">{label}</p>
        <p className="num m-0 mt-1.5 truncate text-[1.32rem] font-extrabold text-ink-900">{value}</p>
        {hint ? <p className="m-0 mt-1 truncate text-[0.7rem] text-slate-400">{hint}</p> : null}
      </div>
      <span className={`grid size-10 shrink-0 place-items-center rounded-2xl ring-1 ${tones[tone]}`}>{icon}</span>
    </div>
  );
}

export function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-dashed border-slate-100 py-2 last:border-b-0">
      <dt className="m-0 shrink-0 text-[0.76rem] text-slate-500">{label}</dt>
      <dd className="m-0 text-left text-[0.8rem] font-semibold text-ink-800">{value}</dd>
    </div>
  );
}

export function EmptyValue() {
  return <span className="text-slate-300">—</span>;
}

export { formatNumber, formatToman };
