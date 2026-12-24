"use client";

import { X } from "lucide-react";

export interface ToastItem {
  id: string;
  message: string;
  tone?: "accent" | "mono" | "success" | "danger";
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 flex w-full max-w-sm -translate-x-1/2 flex-col gap-2 px-4 md:bottom-6 md:left-auto md:right-6 md:translate-x-0">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl bg-elevated px-4 py-3 text-[13px] font-medium text-fg shadow-xl shadow-black/30"
        >
          <span className="flex items-center gap-2.5">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                t.tone === "danger"
                  ? "bg-danger"
                  : t.tone === "mono"
                    ? "bg-fgSecondary"
                    : "bg-success"
              }`}
            />
            <span>{t.message}</span>
          </span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
            className="rounded-lg p-1 text-fgMuted transition hover:bg-surface hover:text-fg"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
