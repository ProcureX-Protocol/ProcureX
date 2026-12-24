export function fmtUsd(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return "$0.00";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

export function fmtCompactUsd(n: number): string {
  if (!Number.isFinite(n)) return "$0";
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return fmtUsd(n, n < 10 ? 2 : 0);
}

export function fmtNum(n: number, maxDecimals = 4): string {
  if (!Number.isFinite(n)) return "0";
  if (n === 0) return "0";
  if (Math.abs(n) < 0.0001) return n.toExponential(2);
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: maxDecimals,
    minimumFractionDigits: 0,
  }).format(n);
}

/**
 * Truncates (floors) a numeric amount to at most `maxDecimals` fractional digits
 * so MAX / percentage presets never round UP above an on-chain balance.
 */
export function floorAmountString(value: number, maxDecimals = 6): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  const factor = 10 ** maxDecimals;
  const floored = Math.floor(value * factor) / factor;
  if (floored <= 0) return "0";
  return floored.toFixed(maxDecimals).replace(/\.?0+$/, "") || "0";
}

export function shortAddr(addr: string): string {
  if (!addr) return "";
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function fmtCountdown(targetMs: number): string {
  const diff = Math.max(0, targetMs - Date.now());
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff % 86_400_000) / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  return `${d}d ${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

/**
 * Validates and normalizes user-provided external URLs strictly to http(s)
 * to block stored `javascript:` / `data:` / `vbscript:` XSS payloads.
 */
export function safeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
