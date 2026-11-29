"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { ToastStack, useToasts } from "@/components/Toast";
import type { MeterDTO } from "@/lib/types";
import { apiFetch, readJsonResponse } from "@/lib/api-client";

export function MeterActions({ meter }: { meter: MeterDTO }) {
  const router = useRouter();
  const { toasts, push, dismiss } = useToasts();
  const [refreshing, setRefreshing] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [label, setLabel] = useState(meter.label ?? "");
  const [groupName, setGroupName] = useState(meter.groupName ?? "");

  async function refresh() {
    setRefreshing(true);
    try {
      const response = await apiFetch("/api/meters/refresh", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: [meter.id] }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "استعلام ناموفق بود.");
      const result = (data.results ?? []).find((item: { id: number; ok: boolean; error?: string }) => item.id === meter.id);
      if (result && !result.ok) {
        push("error", "استعلام انجام نشد", result.error ?? "متن خطا در بالای صفحه نمایش داده شد.");
      } else {
        push("success", "اطلاعات کنتور به‌روز شد", "بدهی و مصرف دوره جاری دوباره دریافت شد.");
      }
      router.refresh();
    } catch (error) {
      push("error", "استعلام ناموفق بود", error instanceof Error ? error.message : undefined);
    } finally {
      setRefreshing(false);
    }
  }

  async function saveLabel() {
    setSaving(true);
    try {
      const response = await apiFetch(`/api/meters/${meter.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: label.trim() || null, groupName: groupName.trim() || null }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "ذخیره ناموفق بود.");
      push("success", "برچسب کنتور ذخیره شد");
      setEditOpen(false);
      router.refresh();
    } catch (error) {
      push("error", "ذخیره ناموفق بود", error instanceof Error ? error.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    try {
      const response = await apiFetch(`/api/meters/${meter.id}`, { method: "DELETE" });
      const data = await readJsonResponse(response);
      if (!response.ok) throw new Error(data?.error || "حذف ناموفق بود.");
      router.push("/");
      router.refresh();
    } catch (error) {
      push("error", "حذف ناموفق بود", error instanceof Error ? error.message : undefined);
      setDeleting(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary" onClick={() => void refresh()} disabled={refreshing}>
          {refreshing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          استعلام مجدد
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setEditOpen(true)}>
          <Pencil className="size-4" />
          ویرایش برچسب
        </button>
        <button type="button" className="btn btn-danger" onClick={() => setDeleteOpen(true)}>
          <Trash2 className="size-4" />
          حذف
        </button>
      </div>

      <Modal
        open={editOpen}
        onClose={() => (saving ? undefined : setEditOpen(false))}
        title="ویرایش اطلاعات کنتور"
        width="sm"
      >
        <div className="space-y-3">
          <div>
            <label className="label" htmlFor="meter-label">
              برچسب
            </label>
            <input
              id="meter-label"
              className="field"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="مثلاً کنتور واحد ۴"
              maxLength={160}
            />
          </div>
          <div>
            <label className="label" htmlFor="meter-group">
              گروه
            </label>
            <input
              id="meter-group"
              className="field"
              value={groupName}
              onChange={(event) => setGroupName(event.target.value)}
              placeholder="مثلاً ساختمان شمالی"
              maxLength={120}
            />
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" className="btn btn-ghost" onClick={() => setEditOpen(false)} disabled={saving}>
              انصراف
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void saveLabel()} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              ذخیره
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => (deleting ? undefined : setDeleteOpen(false))}
        title="حذف کنتور"
        description="اطلاعات و تاریخچه استعلام این کنتور حذف می‌شود."
        width="sm"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[0.8rem] text-rose-800">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <p className="m-0 leading-6">
              آیا از حذف کنتور <span className="num font-bold">{meter.identifier}</span> مطمئن هستید؟
            </p>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
            >
              انصراف
            </button>
            <button type="button" className="btn btn-danger" onClick={() => void remove()} disabled={deleting}>
              {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              حذف قطعی
            </button>
          </div>
        </div>
      </Modal>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
