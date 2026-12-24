"use client";

import { useEffect, useRef } from "react";

// Classic 4x4 Bayer ordered dithering threshold matrix (0..15)
const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

interface ProcureXDitherCanvasProps {
  variant?: "hero" | "band";
  tone?: "mono" | "gold";
  interactive?: boolean;
  className?: string;
}

function clamp01(v: number): number {
  return v > 1 ? 1 : v < 0 ? 0 : v;
}

/**
 * Procedural 4x4 Bayer ordered dithered orbital liquidity topography.
 * Supports monochrome or warm gold blending, with optional pointer spotlight.
 */
export function ProcureXDitherCanvas({
  variant = "hero",
  tone = "mono",
  interactive = true,
  className = "",
}: ProcureXDitherCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const CELL = variant === "hero" ? 4 : 5;
    let cols = 0;
    let rows = 0;
    let imgData: ImageData | null = null;
    let rafId = 0;
    let resizeTimer = 0;
    let disposed = false;
    let isVisible = true;
    let isLight = document.documentElement.classList.contains("light");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Smooth pointer state (normalized 0..1)
    let targetX = 0.5;
    let targetY = 0.42;
    let pointerX = 0.5;
    let pointerY = 0.42;
    let pointerActive = 0;
    let targetActive = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const w = Math.max(1, parent.clientWidth);
      const h = Math.max(1, parent.clientHeight);
      cols = Math.max(1, Math.ceil(w / CELL));
      rows = Math.max(1, Math.ceil(h / CELL));
      canvas.width = cols;
      canvas.height = rows;
      imgData = ctx.createImageData(cols, rows);
    };

    const draw = (timeSec: number) => {
      if (!imgData || cols === 0 || rows === 0) return;

      // Smooth spring lerp toward pointer
      const ease = reducedMotion ? 1 : 0.08;
      pointerX += (targetX - pointerX) * ease;
      pointerY += (targetY - pointerY) * ease;
      pointerActive += (targetActive - pointerActive) * 0.06;

      const out = imgData.data;
      out.fill(0);

      const invCols = 1 / Math.max(1, cols);
      const invRows = 1 / Math.max(1, rows);
      const aspect = cols / Math.max(1, rows);
      const isHero = variant === "hero";

      // Pure monochrome zinc or blended warm gold palette
      const baseRgb =
        tone === "gold"
          ? isLight
            ? [140, 122, 88]
            : [132, 114, 78]
          : [113, 113, 122];
      const accentRgb =
        tone === "gold"
          ? isLight
            ? [180, 130, 26]
            : [234, 192, 92]
          : isLight
            ? [24, 24, 27]
            : [228, 228, 231];
      const t = reducedMotion ? 0 : timeSec;

      for (let y = 0; y < rows; y++) {
        const ny = y * invRows;
        const by = (y & 3) * 4;
        const rowOff = y * cols;
        const dyPtr = ny - pointerY;

        for (let x = 0; x < cols; x++) {
          const nx = x * invCols;
          const dxPtr = (nx - pointerX) * aspect;
          const distPtr = Math.hypot(dxPtr, dyPtr);

          // Procedural orbital wave topography
          const cx = (nx - 0.5) * aspect;
          const cy = ny - 0.5;
          const radial = Math.hypot(cx, cy);
          const wave1 = Math.sin(radial * 10.5 - t * 0.75) * 0.5 + 0.5;
          const wave2 = Math.cos(nx * 5.2 + ny * 3.8 + t * 0.35) * 0.5 + 0.5;
          const arcField = Math.max(0, 1 - Math.abs(radial - (isHero ? 0.58 : 0.48)) * 1.45);
          const ripple = interactive
            ? pointerActive * Math.max(0, Math.sin(distPtr * 22.0 - t * 2.4) * 0.5 + 0.5)
            : 0;

          // Soft center fade so hero headline stays ultra-crisp
          const centerAtten = isHero
            ? clamp01((Math.hypot((nx - 0.5) * 1.35, (ny - 0.46) * 1.75) - 0.14) / 0.48)
            : 1;

          // Pointer-following magnetic spotlight radius (disabled when interactive=false)
          const ptrSpot = interactive ? clamp01(1 - distPtr / 0.42) : 0;
          const colorMix = interactive
            ? clamp01(ptrSpot * ptrSpot * (0.45 + pointerActive * 0.75) + ripple * ptrSpot * 0.25)
            : clamp01(wave1 * 0.45 + arcField * 0.45 + nx * 0.35);

          let field = (wave1 * 0.42 + wave2 * 0.28 + arcField * 0.52) * (0.35 + centerAtten * 0.65);
          field += ptrSpot * (0.28 + pointerActive * 0.28);
          field = clamp01(field * (isHero ? 0.88 : interactive ? 0.72 : 0.85));

          const threshold = (BAYER_4X4[by + (x & 3)] + 0.5) / 16;
          if (field > threshold) {
            const p = (rowOff + x) * 4;
            out[p] = Math.round(baseRgb[0] + (accentRgb[0] - baseRgb[0]) * colorMix);
            out[p + 1] = Math.round(baseRgb[1] + (accentRgb[1] - baseRgb[1]) * colorMix);
            out[p + 2] = Math.round(baseRgb[2] + (accentRgb[2] - baseRgb[2]) * colorMix);

            const alphaBase = isLight
              ? 38 + field * 78 + colorMix * 95
              : 32 + field * 66 + colorMix * 115;
            out[p + 3] = Math.min(220, Math.round(alphaBase * (isHero ? 1 : 0.82)));
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
    };

    const onPointerMove = (e: PointerEvent) => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      targetX = clamp01((e.clientX - rect.left) / Math.max(1, rect.width));
      targetY = clamp01((e.clientY - rect.top) / Math.max(1, rect.height));
      targetActive = 1;
    };

    const onPointerLeave = () => {
      targetActive = 0;
    };

    resize();
    draw(0);

    const parent = canvas.parentElement;
    if (interactive) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      parent?.addEventListener("pointerleave", onPointerLeave, { passive: true });
    }

    const observer = new MutationObserver(() => {
      isLight = document.documentElement.classList.contains("light");
      draw(performance.now() / 1000);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!disposed) {
          resize();
          draw(performance.now() / 1000);
        }
      }, 90);
    };
    window.addEventListener("resize", onResize);

    let visObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      visObserver = new IntersectionObserver(
        (entries) => {
          isVisible = Boolean(entries[0]?.isIntersecting);
        },
        { threshold: 0 }
      );
      visObserver.observe(canvas);
    }

    let last = 0;
    const loop = (now: number) => {
      if (disposed) return;
      if (isVisible && !document.hidden && now - last > 32) {
        draw(now / 1000);
        last = now;
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(resizeTimer);
      if (interactive) {
        window.removeEventListener("pointermove", onPointerMove);
        parent?.removeEventListener("pointerleave", onPointerLeave);
      }
      window.removeEventListener("resize", onResize);
      observer.disconnect();
      visObserver?.disconnect();
    };
  }, [variant, tone, interactive]);

  const maskStyle =
    variant === "hero"
      ? {
          maskImage:
            "linear-gradient(to bottom, rgba(0,0,0,0.4) 0%, black 16%, black 78%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, rgba(0,0,0,0.4) 0%, black 16%, black 78%, transparent 100%)",
          imageRendering: "pixelated" as const,
        }
      : {
          maskImage:
            "radial-gradient(ellipse 90% 95% at 75% 50%, black 0%, rgba(0,0,0,0.5) 55%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 90% 95% at 75% 50%, black 0%, rgba(0,0,0,0.5) 55%, transparent 100%)",
          imageRendering: "pixelated" as const,
        };

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
      style={maskStyle}
    />
  );
}
