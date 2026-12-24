"use client";

import { useId, useMemo, useRef, useState } from "react";

export interface ChartPoint {
  timestamp: number;
  value: number;
  subValue?: number;
}

interface DottedAreaChartProps {
  points: ChartPoint[];
  tone?: "accent" | "mono";
  heightClass?: string;
  headerLabel: string;
  formatValue: (v: number) => string;
  footerMode?: "dates" | "range";
}

interface XY {
  x: number;
  y: number;
}

function buildSmoothPath(pts: XY[]): string {
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (n === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  const dx = new Array<number>(n - 1);
  const dy = new Array<number>(n - 1);
  const slopes = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1].x - pts[i].x || 1;
    dy[i] = pts[i + 1].y - pts[i].y;
    slopes[i] = dy[i] / dx[i];
  }

  const tangents = new Array<number>(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    tangents[i] = slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
  }

  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        tangents[i] = t * a * slopes[i];
        tangents[i + 1] = t * b * slopes[i];
      }
    }
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const h = dx[i] / 3;
    d += ` C ${(p0.x + h).toFixed(1)} ${(p0.y + tangents[i] * h).toFixed(1)}, ${(p1.x - h).toFixed(1)} ${(p1.y - tangents[i + 1] * h).toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function fmtShortDate(ts: number): string {
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function DottedAreaChart({
  points,
  tone = "accent",
  heightClass = "h-44",
  headerLabel,
  formatValue,
  footerMode = "dates",
}: DottedAreaChartProps) {
  const uid = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const W = 600;
  const H = 180;
  const padX = 6;
  const padY = 18;

  const computed = useMemo(() => {
    if (points.length < 2) return null;
    const vals = points.map((p) => p.value);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || Math.abs(max) * 0.01 || 1;
    const coords: XY[] = points.map((p, i) => ({
      x: padX + (i / (points.length - 1)) * (W - padX * 2),
      y: H - padY - ((p.value - min) / span) * (H - padY * 2),
    }));
    const linePath = buildSmoothPath(coords);
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${H} L ${coords[0].x.toFixed(1)} ${H} Z`;
    return { coords, linePath, areaPath, min, max };
  }, [points]);

  if (!computed) {
    return (
      <div className={`flex ${heightClass} items-center justify-center rounded-xl bg-inset text-xs text-fgMuted`}>
        Insufficient series data
      </div>
    );
  }

  const idx = activeIndex !== null ? Math.max(0, Math.min(points.length - 1, activeIndex)) : points.length - 1;
  const activePt = points[idx];
  const activeCoord = computed.coords[idx];
  const isUp = points.length >= 2 ? points[points.length - 1].value >= points[0].value : true;
  const strokeColor =
    tone === "accent" ? (isUp ? "var(--success-text)" : "var(--danger-text)") : "var(--fg-secondary)";
  const stopColor =
    tone === "accent" ? (isUp ? "var(--success)" : "var(--danger)") : "var(--fg-muted)";

  function handleMove(clientX: number) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setActiveIndex(Math.round(ratio * (points.length - 1)));
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-fgMuted">{headerLabel}</span>
        <div className="text-right tabular-nums">
          <span
            className={`text-sm font-semibold ${
              tone === "accent" ? (isUp ? "text-successText" : "text-dangerText") : "text-fg"
            }`}
          >
            {formatValue(activePt.value)}
          </span>
          {activeIndex !== null && (
            <span className="ml-2 text-[11px] text-fgMuted">{fmtShortDate(activePt.timestamp)}</span>
          )}
        </div>
      </div>

      <div className={`relative w-full ${heightClass}`}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="h-full w-full cursor-crosshair overflow-visible"
          onMouseMove={(e) => handleMove(e.clientX)}
          onMouseLeave={() => setActiveIndex(null)}
          onTouchMove={(e) => {
            if (e.touches[0]) handleMove(e.touches[0].clientX);
          }}
          onTouchEnd={() => setActiveIndex(null)}
        >
          <defs>
            <linearGradient id={`grad-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stopColor} stopOpacity="0.22" />
              <stop offset="100%" stopColor={stopColor} stopOpacity="0.0" />
            </linearGradient>
            <pattern id={`dots-${uid}`} width="14" height="14" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="0.9" fill="var(--fg-muted)" opacity="0.22" />
            </pattern>
          </defs>

          <rect x="0" y="0" width={W} height={H} fill={`url(#dots-${uid})`} rx="8" />
          <path d={computed.areaPath} fill={`url(#grad-${uid})`} />
          <path
            d={computed.linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />

          {activeIndex !== null && (
            <line
              x1={activeCoord.x}
              y1={0}
              x2={activeCoord.x}
              y2={H}
              stroke="var(--fg-muted)"
              strokeOpacity="0.35"
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>

        <span
          aria-hidden="true"
          style={{
            left: `${(activeCoord.x / W) * 100}%`,
            top: `${(activeCoord.y / H) * 100}%`,
          }}
          className={`pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${
            tone === "accent" ? (isUp ? "bg-success" : "bg-danger") : "bg-fg"
          }`}
        />
      </div>

      <div className="flex items-center justify-between text-[11px] text-fgMuted tabular-nums">
        {footerMode === "dates" ? (
          <>
            <span>{fmtShortDate(points[0].timestamp)}</span>
            <span>{fmtShortDate(points[Math.floor(points.length / 2)].timestamp)}</span>
            <span>{fmtShortDate(points[points.length - 1].timestamp)}</span>
          </>
        ) : (
          <>
            <span>Low {formatValue(computed.min)}</span>
            <span>High {formatValue(computed.max)}</span>
          </>
        )}
      </div>
    </div>
  );
}
