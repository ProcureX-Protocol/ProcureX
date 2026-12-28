"use client";

import { useEffect, useState } from "react";
import { TEIZA_TOKENS, type TokenSymbol } from "@/lib/teiza";

interface TokenAvatarProps {
  symbol: TokenSymbol;
  size?: number;
  className?: string;
}

export function TokenAvatar({ symbol, size = 28, className = "" }: TokenAvatarProps) {
  const meta = TEIZA_TOKENS[symbol];
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [meta?.logoUrl]);

  if (meta?.logoUrl && !imgError) {
    const padded = Boolean(meta.logoPad);
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full ${
          padded ? "bg-white" : "bg-elevated"
        } ${className}`}
        title={meta.name}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={meta.logoUrl}
          alt={meta.name}
          width={size}
          height={size}
          onError={() => setImgError(true)}
          className={padded ? "h-full w-full object-contain p-[16%]" : "h-full w-full object-cover"}
        />
      </span>
    );
  }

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
      <TokenAvatar symbol={tokenA} size={size} className="z-10 ring-2 ring-surface" />
      <TokenAvatar symbol={tokenB} size={size} className="-ml-2 ring-2 ring-surface" />
    </span>
  );
}
