"use client";

interface LaunchTokenLogoProps {
  symbol: string;
  address: string;
  image?: string;
  size?: number;
  className?: string;
}

function hashAddr(addr: string): number {
  let h = 0;
  for (let i = 0; i < addr.length; i++) {
    h = (h * 33 + addr.charCodeAt(i)) >>> 0;
  }
  return h;
}

/**
 * Montra $UNSEEN-style crisp square architectural geometric emblem (or IPFS logo when uploaded).
 * Strictly monochrome zinc + single TEIZA Blue accent.
 */
export function LaunchTokenLogo({
  symbol,
  address,
  image,
  size = 64,
  className = "",
}: LaunchTokenLogoProps) {
  const variant = hashAddr(`${address}-${symbol}`) % 5;

  return (
    <div
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-inset ${className}`}
    >
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt={symbol} className="h-full w-full object-cover" />
      ) : (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-label={symbol}>
          <rect width="64" height="64" fill="var(--bg-inset)" />
          {variant === 0 && (
            // Bracket reticle (inspired by Montra $UNSEEN)
            <g>
              <path
                d="M17 24V17H24 M40 17H47V24 M47 40V47H40 M24 47H17V40"
                fill="none"
                stroke="var(--fg-primary)"
                strokeWidth="4"
                strokeLinecap="square"
              />
              <rect x="23" y="29" width="18" height="6" rx="1.5" fill="var(--accent-text)" />
            </g>
          )}
          {variant === 1 && (
            // Twin geometric spires (KLCC / TEIZA motif)
            <g>
              <path d="M21 50V26L25 14L29 26V50Z" fill="var(--fg-primary)" />
              <path d="M35 50V26L39 14L43 26V50Z" fill="var(--fg-primary)" />
              <rect x="27" y="34" width="10" height="3.5" fill="var(--accent-text)" />
              <rect x="14" y="50" width="36" height="3" rx="1.5" fill="var(--fg-muted)" />
            </g>
          )}
          {variant === 2 && (
            // Orbital horizon
            <g>
              <path d="M18 36 A14 14 0 0 1 46 36 Z" fill="var(--accent-text)" />
              <rect x="12" y="40" width="40" height="5" rx="1" fill="var(--fg-primary)" />
            </g>
          )}
          {variant === 3 && (
            // Diamond prism
            <g>
              <polygon points="32,12 50,32 32,52 14,32" fill="none" stroke="var(--fg-primary)" strokeWidth="4" />
              <polygon points="32,22 41,32 32,42 23,32" fill="var(--accent-text)" />
            </g>
          )}
          {variant === 4 && (
            // Architectural monolith grid
            <g>
              <rect x="16" y="16" width="13" height="13" rx="2" fill="var(--fg-primary)" />
              <rect x="35" y="16" width="13" height="13" rx="2" fill="var(--accent-text)" />
              <rect x="16" y="35" width="13" height="13" rx="2" fill="var(--accent-soft)" />
              <rect x="35" y="35" width="13" height="13" rx="2" fill="var(--fg-primary)" />
            </g>
          )}
        </svg>
      )}
    </div>
  );
}
