"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  maxWidth?: "md" | "lg";
  children: ReactNode;
}

/**
 * Shared mobile-first bottom sheet / desktop centered dialog.
 * Provides drag handle pill, body scroll lock, Escape dismiss, and iOS safe-area padding.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = "md",
  children,
}: BottomSheetProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`animate-sheet-up flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-surface sm:max-h-[85vh] sm:rounded-2xl ${
          maxWidth === "lg" ? "sm:max-w-lg" : "sm:max-w-md"
        }`}
      >
        {/* Mobile grab handle */}
        <div className="flex shrink-0 justify-center pb-1 pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-elevated" />
        </div>

        {(title || subtitle) && (
          <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-2 sm:px-6 sm:pt-5">
            <div className="min-w-0">
              {title && (
                <h2 className="truncate text-[16px] font-semibold tracking-tight text-fg">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="mt-0.5 truncate text-xs text-fgMuted">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-inset text-fgSecondary transition hover:bg-elevated hover:text-fg sm:h-8 sm:w-8 sm:rounded-lg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="pb-safe flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-1 sm:px-6">
          {children}
        </div>
      </div>
    </div>
  );
}
