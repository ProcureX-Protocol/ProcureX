"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("ProcureX route error:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 text-fg">
      <div className="w-full max-w-md rounded-2xl bg-surface p-8 text-center">
        <div className="text-xs font-medium uppercase tracking-wider text-fgMuted">
          Unexpected Error
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-fg">
          Something went wrong
        </h1>
        <p className="mt-2.5 text-[13px] leading-relaxed text-fgSecondary">
          {error.message || "We hit an unexpected issue while loading this view."}
        </p>
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-cta px-5 text-xs font-semibold text-ctaFg transition hover:bg-ctaHover"
          >
            Try again
          </button>
          <Link
            href="/"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-elevated px-5 text-xs font-medium text-fg transition hover:bg-rowHover"
          >
            Back to Explore
          </Link>
        </div>
      </div>
    </div>
  );
}
