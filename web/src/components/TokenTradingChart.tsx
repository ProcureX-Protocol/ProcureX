"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fmtCompactUsd } from "@/lib/format";

export interface ChartCandle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface TokenTradingChartProps {
  candles: ChartCandle[];
  metric: "mcap" | "price";
  chartType: "candles" | "line";
  timeframe: "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
  currentValue: number;
  symbol: string;
}

function fmtAxisVal(val: number, metric: "mcap" | "price"): string {
  if (!Number.isFinite(val) || val <= 0) return "$0";
  if (metric === "mcap") return fmtCompactUsd(val);
  if (val >= 1) return `$${val.toFixed(2)}`;
  if (val >= 0.01) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(6)}`;
}

function fmtTimeTick(unixSec: number, timeframe: TokenTradingChartProps["timeframe"]): string {
  const d = new Date(unixSec * 1000);
  if (timeframe === "1d") {
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  }
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function fmtCrosshairTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })}`;
}

export function TokenTradingChart({
  candles,
  metric,
  chartType,
  timeframe,
  currentValue,
  symbol,
}: TokenTradingChartProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState({ width: 0, height: 340 });
  const [themeTick, setThemeTick] = useState(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);

  // Interactive pan & zoom state
  const [visibleCount, setVisibleCount] = useState(40);
  const [rightOffset, setRightOffset] = useState(0);
  const dragRef = useRef<{ active: boolean; startX: number; startOffset: number }>({
    active: false,
    startX: 0,
    startOffset: 0,
  });

  // Reset pan when timeframe/metric changes
  useEffect(() => {
    setRightOffset(0);
    setHoverIdx(null);
  }, [timeframe, metric, candles.length]);

  // Observe container resize
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setSize({
        width: Math.max(240, Math.floor(rect.width)),
        height: Math.max(260, Math.floor(rect.height)),
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-render smoothly when dark/light class toggles on <html>
  useEffect(() => {
    const mo = new MutationObserver(() => setThemeTick((t) => t + 1));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  const visibleSlice = useMemo(() => {
    if (candles.length === 0) return [];
    const count = Math.max(12, Math.min(candles.length, visibleCount));
    const end = Math.max(count, candles.length - rightOffset);
    const start = Math.max(0, end - count);
    return candles.slice(start, end);
  }, [candles, visibleCount, rightOffset]);

  const activeBar =
    hoverIdx !== null && visibleSlice[hoverIdx]
      ? visibleSlice[hoverIdx]
      : visibleSlice[visibleSlice.length - 1] ?? null;

  // Main HiDPI Canvas renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0 || visibleSlice.length === 0) return;

    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cs = getComputedStyle(document.documentElement);
    const bgInset = cs.getPropertyValue("--bg-inset").trim() || "#18181b";
    const bgElevated = cs.getPropertyValue("--bg-elevated").trim() || "#222226";
    const fgPrimary = cs.getPropertyValue("--fg-primary").trim() || "#fafafa";
    const fgMuted = cs.getPropertyValue("--fg-muted").trim() || "#71717a";
    const success = cs.getPropertyValue("--success").trim() || "#22c55e";
    const successText = cs.getPropertyValue("--success-text").trim() || "#4ade80";
    const danger = cs.getPropertyValue("--danger").trim() || "#ef4444";
    const dangerText = cs.getPropertyValue("--danger-text").trim() || "#f87171";
    const isLight = document.documentElement.classList.contains("light");

    const W = size.width;
    const H = size.height;
    const padLeft = 10;
    const padRight = W < 440 ? 58 : 76;
    const padTop = 34; // room for OHLCV readout
    const padBottom = 28;
    const plotW = Math.max(100, W - padLeft - padRight);
    const totalPlotH = Math.max(120, H - padTop - padBottom);
    const priceH = Math.floor(totalPlotH * 0.76);
    const volTop = padTop + priceH + 8;
    const volH = Math.max(24, totalPlotH - priceH - 8);

    // Clear canvas
    ctx.fillStyle = bgInset;
    ctx.fillRect(0, 0, W, H);

    // Bounds
    let lo = Infinity;
    let hi = -Infinity;
    let maxVol = 0;
    for (const c of visibleSlice) {
      if (c.low < lo) lo = c.low;
      if (c.high > hi) hi = c.high;
      if (c.volume > maxVol) maxVol = c.volume;
    }
    if (currentValue > 0 && rightOffset === 0) {
      if (currentValue < lo) lo = currentValue;
      if (currentValue > hi) hi = currentValue;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = 0;
      hi = 1;
    }
    const spanRaw = Math.max(hi - lo, hi * 0.04, 1e-8);
    const pMin = Math.max(0, lo - spanRaw * 0.12);
    const pMax = hi + spanRaw * 0.14;
    const pSpan = Math.max(pMax - pMin, 1e-8);
    maxVol = Math.max(maxVol, 1);

    const yForPrice = (p: number) => padTop + (1 - (p - pMin) / pSpan) * priceH;
    const slotW = plotW / Math.max(visibleSlice.length, 1);
    const xForIdx = (i: number) => padLeft + (i + 0.5) * slotW;

    // Subtle horizontal grid + Y-axis labels
    const yTicks = 5;
    ctx.font = '500 10px "Google Sans", system-ui, sans-serif';
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    for (let t = 0; t < yTicks; t++) {
      const ratio = t / (yTicks - 1);
      const val = pMax - ratio * pSpan;
      const y = Math.round(padTop + ratio * priceH) + 0.5;

      ctx.strokeStyle = isLight ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(W - padRight, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = fgMuted;
      ctx.fillText(fmtAxisVal(val, metric), W - padRight + 8, y);
    }

    // Subtle vertical grid + X-axis time labels
    const xStep = Math.max(1, Math.ceil(visibleSlice.length / Math.max(3, Math.floor(plotW / 100))));
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let i = 0; i < visibleSlice.length; i += xStep) {
      const x = Math.round(xForIdx(i)) + 0.5;
      ctx.strokeStyle = isLight ? "rgba(0,0,0,0.045)" : "rgba(255,255,255,0.035)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + totalPlotH);
      ctx.stroke();

      ctx.fillStyle = fgMuted;
      ctx.fillText(fmtTimeTick(visibleSlice[i].time, timeframe), x, H - padBottom + 8);
    }

    // Subtle divider line above volume sub-pane (hairline canvas stroke)
    ctx.strokeStyle = isLight ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.04)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, volTop - 4.5);
    ctx.lineTo(W - padRight, volTop - 4.5);
    ctx.stroke();

    // Volume histogram (semantic green/red translucent bars)
    const barW = Math.max(2, Math.min(14, slotW * 0.62));
    for (let i = 0; i < visibleSlice.length; i++) {
      const c = visibleSlice[i];
      const up = c.close >= c.open;
      const x = Math.round(xForIdx(i) - barW / 2);
      const vh = Math.max(2, (c.volume / maxVol) * (volH - 2));
      ctx.fillStyle = up ? "rgba(34, 197, 94, 0.24)" : "rgba(239, 68, 68, 0.24)";
      ctx.fillRect(x, volTop + volH - vh, Math.round(barW), vh);
    }

    // Main Series: Candles vs Line
    const trendUp =
      visibleSlice[visibleSlice.length - 1].close >= visibleSlice[0].open;
    const lastBarUp =
      visibleSlice[visibleSlice.length - 1].close >= visibleSlice[visibleSlice.length - 1].open;

    if (chartType === "candles") {
      const bodyW = Math.max(3, Math.min(15, slotW * 0.62));
      for (let i = 0; i < visibleSlice.length; i++) {
        const c = visibleSlice[i];
        const up = c.close >= c.open;
        const x = Math.round(xForIdx(i)) + 0.5;
        const yHigh = yForPrice(c.high);
        const yLow = yForPrice(c.low);
        const yOpen = yForPrice(c.open);
        const yClose = yForPrice(c.close);
        const top = Math.min(yOpen, yClose);
        const bodyH = Math.max(2, Math.abs(yClose - yOpen));
        const col = up ? successText : dangerText;

        // Hover highlight column
        if (hoverIdx === i) {
          ctx.fillStyle = isLight ? "rgba(0,0,0,0.04)" : "rgba(255,255,255,0.04)";
          ctx.fillRect(xForIdx(i) - slotW / 2, padTop, slotW, totalPlotH);
        }

        // Wick
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, yHigh);
        ctx.lineTo(x, yLow);
        ctx.stroke();

        // Body
        ctx.fillStyle = up ? success : danger;
        const bx = Math.round(xForIdx(i) - bodyW / 2);
        const bw = Math.max(2, Math.round(bodyW));
        ctx.beginPath();
        ctx.roundRect(bx, top, bw, bodyH, 1.5);
        ctx.fill();
      }
    } else {
      // Line + smooth vertical semantic success/danger gradient area fill
      const points = visibleSlice.map((c, i) => ({ x: xForIdx(i), y: yForPrice(c.close) }));
      const lineCol = trendUp ? successText : dangerText;
      const fillTop = trendUp ? "rgba(34, 197, 94, 0.24)" : "rgba(239, 68, 68, 0.24)";
      const fillBot = trendUp ? "rgba(34, 197, 94, 0.0)" : "rgba(239, 68, 68, 0.0)";
      const halo = trendUp ? "rgba(74, 222, 128, 0.22)" : "rgba(248, 113, 113, 0.22)";

      const areaGrad = ctx.createLinearGradient(0, padTop, 0, padTop + priceH);
      areaGrad.addColorStop(0, fillTop);
      areaGrad.addColorStop(1, fillBot);

      ctx.beginPath();
      ctx.moveTo(points[0].x, padTop + priceH);
      ctx.lineTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1];
        const curr = points[i];
        const cx = (prev.x + curr.x) / 2;
        ctx.bezierCurveTo(cx, prev.y, cx, curr.y, curr.x, curr.y);
      }
      ctx.lineTo(points[points.length - 1].x, padTop + priceH);
      ctx.closePath();
      ctx.fillStyle = areaGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1];
        const curr = points[i];
        const cx = (prev.x + curr.x) / 2;
        ctx.bezierCurveTo(cx, prev.y, cx, curr.y, curr.x, curr.y);
      }
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();

      // Terminal glowing live dot
      const last = points[points.length - 1];
      ctx.beginPath();
      ctx.arc(last.x, last.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = halo;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(last.x, last.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = lineCol;
      ctx.fill();

      // Hovered point marker
      if (hoverIdx !== null && points[hoverIdx]) {
        const hp = points[hoverIdx];
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = fgPrimary;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = trendUp ? success : danger;
        ctx.fill();
      }
    }

    // Current live price dotted line + right Y-axis semantic pill
    const liveVal = currentValue > 0 ? currentValue : visibleSlice[visibleSlice.length - 1].close;
    const liveY = Math.max(padTop + 10, Math.min(padTop + priceH - 10, yForPrice(liveVal)));
    const liveLineCol = lastBarUp ? successText : dangerText;
    const livePillBg = lastBarUp ? success : danger;
    ctx.strokeStyle = liveLineCol;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, Math.round(liveY) + 0.5);
    ctx.lineTo(W - padRight, Math.round(liveY) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);

    const pillH = 19;
    const pillW = padRight - 6;
    ctx.fillStyle = livePillBg;
    ctx.beginPath();
    ctx.roundRect(W - padRight + 3, liveY - pillH / 2, pillW, pillH, 4);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = '600 10px "Google Sans", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fmtAxisVal(liveVal, metric), W - padRight + 3 + pillW / 2, liveY + 0.5);

    // Interactive Crosshair (hover vertical + horizontal lines & pills)
    if (hoverIdx !== null && visibleSlice[hoverIdx]) {
      const cx = Math.round(xForIdx(hoverIdx)) + 0.5;
      const cy =
        hoverY !== null
          ? Math.max(padTop, Math.min(padTop + priceH, Math.round(hoverY) + 0.5))
          : yForPrice(visibleSlice[hoverIdx].close);

      ctx.strokeStyle = isLight ? "rgba(9,9,11,0.28)" : "rgba(250,250,250,0.26)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, padTop + totalPlotH);
      ctx.moveTo(padLeft, cy);
      ctx.lineTo(W - padRight, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Hovered Y price pill
      const hoverVal = pMax - ((cy - padTop) / priceH) * pSpan;
      ctx.fillStyle = bgElevated;
      ctx.beginPath();
      ctx.roundRect(W - padRight + 3, cy - 9, pillW, 18, 4);
      ctx.fill();
      ctx.fillStyle = fgPrimary;
      ctx.font = '600 10px "Google Sans", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fmtAxisVal(hoverVal, metric), W - padRight + 3 + pillW / 2, cy + 0.5);

      // Hovered X timestamp pill
      const label = fmtCrosshairTime(visibleSlice[hoverIdx].time);
      ctx.font = '500 10px "Google Sans", system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 14;
      const tx = Math.max(padLeft, Math.min(W - padRight - tw, cx - tw / 2));
      ctx.fillStyle = bgElevated;
      ctx.beginPath();
      ctx.roundRect(tx, H - padBottom + 3, tw, 18, 4);
      ctx.fill();
      ctx.fillStyle = fgPrimary;
      ctx.fillText(label, tx + tw / 2, H - padBottom + 12.5);
    }

    // Keep unused themeTick referenced cleanly
    void themeTick;
  }, [visibleSlice, size, chartType, metric, timeframe, currentValue, hoverIdx, hoverY, rightOffset, themeTick]);

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const padRight = rect.width < 440 ? 58 : 76;
    const plotW = Math.max(100, rect.width - 10 - padRight);

    if (e.pointerType === "mouse" && dragRef.current.active && visibleSlice.length > 0) {
      const dx = x - dragRef.current.startX;
      const slotW = Math.max(4, plotW / visibleSlice.length);
      const deltaBars = Math.round(dx / slotW);
      const maxOffset = Math.max(0, candles.length - Math.min(candles.length, visibleCount));
      setRightOffset(Math.max(0, Math.min(maxOffset, dragRef.current.startOffset + deltaBars)));
      return;
    }

    if (x < 10 || x > 10 + plotW || visibleSlice.length === 0) {
      setHoverIdx(null);
      setHoverY(null);
      return;
    }
    const idx = Math.max(
      0,
      Math.min(visibleSlice.length - 1, Math.floor(((x - 10) / plotW) * visibleSlice.length))
    );
    setHoverIdx(idx);
    setHoverY(y);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType !== "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      active: true,
      startX: e.clientX - rect.left,
      startOffset: rightOffset,
    };
  }

  function handlePointerUp() {
    dragRef.current.active = false;
  }

  function handleWheel(e: React.WheelEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const step = e.deltaY > 0 ? 4 : -4;
    setVisibleCount((prev) => Math.max(12, Math.min(80, prev + step)));
  }

  return (
    <div ref={wrapRef} className="relative h-[320px] w-full overflow-hidden rounded-xl bg-inset sm:h-[360px]">
      {/* Live OHLCV Readout Strip */}
      {activeBar && (
        <div className="pointer-events-none absolute left-3 right-24 top-2.5 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums">
          <span className="font-semibold text-fg">{symbol}</span>
          <span className="text-fgMuted">
            O <span className="text-fgSecondary">{fmtAxisVal(activeBar.open, metric)}</span>
          </span>
          <span className="text-fgMuted">
            H <span className="text-fgSecondary">{fmtAxisVal(activeBar.high, metric)}</span>
          </span>
          <span className="text-fgMuted">
            L <span className="text-fgSecondary">{fmtAxisVal(activeBar.low, metric)}</span>
          </span>
          <span className="text-fgMuted">
            C{" "}
            <span
              className={
                activeBar.close >= activeBar.open
                  ? "font-medium text-successText"
                  : "font-medium text-dangerText"
              }
            >
              {fmtAxisVal(activeBar.close, metric)}
            </span>
          </span>
          <span className="text-fgMuted">
            Vol <span className="text-fgSecondary">{fmtCompactUsd(activeBar.volume)}</span>
          </span>
        </div>
      )}

      {/* Touch-friendly zoom controls */}
      <div className="absolute right-2 top-2 z-10 flex items-center gap-1">
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => setVisibleCount((prev) => Math.min(80, prev + 8))}
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface/85 text-xs font-semibold text-fgSecondary backdrop-blur-sm transition hover:bg-elevated hover:text-fg"
        >
          -
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => setVisibleCount((prev) => Math.max(12, prev - 8))}
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface/85 text-xs font-semibold text-fgSecondary backdrop-blur-sm transition hover:bg-elevated hover:text-fg"
        >
          +
        </button>
        {(rightOffset !== 0 || visibleCount !== 40) && (
          <button
            type="button"
            aria-label="Reset chart zoom"
            onClick={() => {
              setRightOffset(0);
              setVisibleCount(40);
            }}
            className="h-7 rounded-lg bg-surface/85 px-2 text-[10px] font-medium text-fgSecondary backdrop-blur-sm transition hover:bg-elevated hover:text-fg"
          >
            Reset
          </button>
        )}
      </div>

      <canvas
        ref={canvasRef}
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setHoverIdx(null);
          setHoverY(null);
        }}
        onDoubleClick={() => {
          setRightOffset(0);
          setVisibleCount(40);
        }}
        onWheel={handleWheel}
        className="block h-full w-full cursor-crosshair touch-pan-y select-none"
      />
    </div>
  );
}
