"use client";

import { useState } from "react";
import { Loader2, Plus, ShieldCheck, TriangleAlert } from "lucide-react";
import { Modal } from "@/components/Modal";
import { validateIdentifier } from "@/lib/format";
import type { IdentifierType, MeterDTO } from "@/lib/types";
import { apiFetch, readJsonResponse } from "@/lib/api-client";

export function AddMeterModal({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (meter: MeterDTO, warning?: string) => void;
}) {
  const [identifierType, setIdentifierType] = useState<IdentifierType>("meter");
  const [identifier, setIdentifier] = useState("");
  const [label, setLabel] = useState("");
  const [groupName, setGroupName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function close() {
    if (saving) return;
    setIdentifier("");
    setLabel("");
    setGroupName("");
    setError(null);
    onClose();
  }

  async function submit() {
    const validation = validateIdentifier(identifier);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await apiFetch("/api/meters", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          identifier: validation.value,
          identifierType,
          label,
          groupName,
        }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "ثبت کنتور ناموفق بود.");
      onSuccess(data.meter as MeterDTO, data.warning ? String(data.warning) : undefined);
      setIdentifier("");
      setLabel("");
      setGroupName("");
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "ثبت کنتور ناموفق بود.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="افزودن کنتور جدید"
      description="شماره بدنه کنتور یا شناسه قبض را وارد کنید؛ اطلاعات بدهی و مصرف بلافاصله از سامانه دریافت می‌شود."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="space-y-4"
      >
        <div>
          <span className="label">نوع شناسه</span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { key: "meter", title: "شماره بدنه کنتور", hint: "روی بدنه کنتور چاپ شده است" },
                { key: "bill", title: "شناسه قبض", hint: "روی قبض برق درج شده است" },
              ] as { key: IdentifierType; title: string; hint: string }[]
            ).map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setIdentifierType(option.key)}
                className={`rounded-xl border p-3 text-right transition ${
                  identifierType === option.key
                    ? "border-brand-400 bg-brand-50/70 ring-2 ring-brand-100"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <span className="flex items-center gap-1.5 text-[0.82rem] font-bold text-ink-900">
                  <ShieldCheck className={`size-4 ${identifierType === option.key ? "text-brand-600" : "text-slate-400"}`} />
                  {option.title}
                </span>
                <span className="mt-0.5 block text-[0.68rem] text-slate-500">{option.hint}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="label" htmlFor="add-identifier">
            {identifierType === "bill" ? "شناسه قبض" : "شماره بدنه کنتور"}
          </label>
          <input
            id="add-identifier"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            placeholder="مثلاً 1819412638343"
            dir="ltr"
            inputMode="numeric"
            className="field num text-left"
            autoFocus
          />
          <p className="m-0 mt-1 text-[0.68rem] text-slate-400">۶ تا ۲۰ رقم — رقم‌های فارسی هم پذیرفته می‌شود.</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="add-label">
              برچسب (اختیاری)
            </label>
            <input
              id="add-label"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="مثلاً کنتور واحد ۳"
              className="field"
              maxLength={160}
            />
          </div>
          <div>
            <label className="label" htmlFor="add-group">
              گروه (اختیاری)
            </label>
            <input
              id="add-group"
              value={groupName}
              onChange={(event) => setGroupName(event.target.value)}
              placeholder="مثلاً ساختمان مرکزی"
              className="field"
              maxLength={120}
            />
          </div>
        </div>

        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[0.76rem] text-rose-700">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <p className="m-0 leading-5">{error}</p>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" className="btn btn-ghost" onClick={close} disabled={saving}>
            انصراف
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            {saving ? "در حال استعلام..." : "افزودن و استعلام"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
