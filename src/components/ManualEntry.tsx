"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, PencilLine, Save } from "lucide-react";
import { Modal } from "@/components/Modal";
import { ToastStack, useToasts } from "@/components/Toast";
import { apiFetch, describeError, readJsonResponse } from "@/lib/api-client";
import { toEnglishDigits } from "@/lib/format";
import type { MeterDTO } from "@/lib/types";

/** ثبت دستی بدهی/مصرف وقتی سرویس برق من از شبکه در دسترس نیست */
export function ManualEntry({ meter }: { meter: MeterDTO }) {
  const router = useRouter();
  const { toasts, push, dismiss } = useToasts();
  const [open, setOpen] = useState(false);
  const [debt, setDebt] = useState(meter.reading ? String(meter.reading.debtAmount) : "");
  const [usage, setUsage] = useState(meter.reading ? String(meter.reading.consumptionKwh) : "");
  const [period, setPeriod] = useState(meter.reading?.periodLabel ?? "");
  const [status, setStatus] = useState<"paid" | "unpaid" | "overdue">(
    meter.reading?.billStatus ?? "unpaid",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/meters/${meter.id}/manual`, {
        method: "POST",
        body: JSON.stringify({
          debtAmount: toEnglishDigits(debt),
          consumptionKwh: toEnglishDigits(usage),
          periodLabel: period,
          billStatus: status,
        }),
      });
      const data = await readJsonResponse(response);
      if (data.error) throw new Error(String(data.error));
      push("success", "مقادیر دستی ذخیره شد", "این رکورد با برچسب «ثبت دستی» در تاریخچه و گزارش اکسل می‌آید.");
      setOpen(false);
      router.refresh();
    } catch (submitError) {
      setError(describeError(submitError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>
        <PencilLine className="size-4 text-violet-600" />
        ثبت دستی مبلغ و مصرف
      </button>

      <Modal
        open={open}
        onClose={() => (saving ? undefined : setOpen(false))}
        title="ثبت دستی بدهی و مصرف"
        description="اگر سرویس برق من از این سرور در دسترس نیست (محدودیت جغرافیایی)، می‌توانید مقادیر را از اپ/سامانه برق من بردارید و دستی ثبت کنید تا در گزارش‌ها و خروجی اکسل ثبت شود."
        width="sm"
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="manual-debt">
                مبلغ بدهی (تومان)
              </label>
              <input
                id="manual-debt"
                value={debt}
                onChange={(event) => setDebt(event.target.value)}
                inputMode="numeric"
                dir="ltr"
                className="field num text-left"
                placeholder="0"
              />
            </div>
            <div>
              <label className="label" htmlFor="manual-usage">
                مصرف دوره (کیلووات‌ساعت)
              </label>
              <input
                id="manual-usage"
                value={usage}
                onChange={(event) => setUsage(event.target.value)}
                inputMode="numeric"
                dir="ltr"
                className="field num text-left"
                placeholder="0"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="manual-period">
                دوره (اختیاری)
              </label>
              <input
                id="manual-period"
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
                className="field"
                placeholder="مثلاً آذر ۱۴۰۴"
              />
            </div>
            <div>
              <label className="label" htmlFor="manual-status">
                وضعیت قبض
              </label>
              <select
                id="manual-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as typeof status)}
                className="field"
              >
                <option value="unpaid">پرداخت‌نشده</option>
                <option value="paid">پرداخت‌شده</option>
                <option value="overdue">معوق</option>
              </select>
            </div>
          </div>
          {error ? (
            <p className="m-0 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[0.76rem] text-rose-700">
              {error}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={saving}>
              انصراف
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              ذخیره
            </button>
          </div>
        </div>
      </Modal>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
