"use client";

import { TEIZA_TOKENS, type TokenSymbol } from "@/lib/teiza";

interface TokenAvatarProps {
  symbol: TokenSymbol;
  size?: number;
  className?: string;
}

export function TokenAvatar({ symbol, size = 28, className = "" }: TokenAvatarProps) {
  const meta = TEIZA_TOKENS[symbol];
  const fontSize = Math.max(9, Math.round(size * 0.36));
  const useAccent = Boolean(meta?.isAccentMark);

  return (
    <span
      style={{ width: size, height: size, fontSize }}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold tracking-tight ${
        useAccent
          ? "bg-accentSoft text-accentText"
          : "bg-elevated text-fgSecondary"
      } ${className}`}
      title={meta?.name ?? symbol}
    >
      {meta?.shortLabel ?? symbol.slice(0, 2).toUpperCase()}
    </span>
  );
}

export function PairAvatar({
  tokenA,
  tokenB,
  size = 26,
}: {
  tokenA: TokenSymbol;
  tokenB: TokenSymbol;
  size?: number;
}) {
  return (
    <span className="inline-flex shrink-0 items-center">
      <TokenAvatar symbol={tokenA} size={size} className="z-10" />
      <TokenAvatar symbol={tokenB} size={size} className="-ml-2" />
    </span>
  );
}
