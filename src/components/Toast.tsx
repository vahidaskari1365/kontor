"use client";

import { useCallback, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export type ToastKind = "success" | "error" | "info";
export type ToastItem = {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
};

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, title: string, description?: string) => {
      counter.current += 1;
      const id = counter.current;
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, description }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((toast) => toast.id !== id));
      }, kind === "error" ? 8000 : 5000);
    },
    [],
  );

  return { toasts, push, dismiss };
}

const STYLES: Record<ToastKind, { wrap: string; icon: typeof Info }> = {
  success: { wrap: "border-emerald-200 bg-emerald-50/95 text-emerald-900", icon: CheckCircle2 },
  error: { wrap: "border-rose-200 bg-rose-50/95 text-rose-900", icon: AlertTriangle },
  info: { wrap: "border-sky-200 bg-sky-50/95 text-sky-900", icon: Info },
};

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  if (!toasts.length) return null;
  return (
    <div className="fixed bottom-5 left-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((toast) => {
        const style = STYLES[toast.kind];
        const Icon = style.icon;
        return (
          <div
            key={toast.id}
            className={`animate-pop flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 shadow-[0_20px_40px_-24px_rgba(9,35,60,0.5)] backdrop-blur ${style.wrap}`}
            role="status"
          >
            <Icon className="mt-0.5 size-4.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[0.82rem] font-bold leading-5">{toast.title}</p>
              {toast.description ? (
                <p className="m-0 mt-0.5 text-[0.74rem] leading-5 opacity-80">{toast.description}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="rounded-lg p-0.5 opacity-60 transition hover:opacity-100"
              aria-label="بستن پیام"
            >
              <X className="size-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
