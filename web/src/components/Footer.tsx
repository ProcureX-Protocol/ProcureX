"use client";

import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";
import type { AppTab } from "./CommandPalette";
import { ProcureXDitherCanvas } from "./ProcureXDitherCanvas";
import { ProcureXLogo } from "./ProcureXLogo";

interface FooterProps {
  onSelectTab: (tab: AppTab) => void;
}

export function Footer({ onSelectTab }: FooterProps) {
  return (
    <footer className="relative mt-20 overflow-hidden bg-surface">
      <div className="pointer-events-none absolute inset-0 opacity-25">
        <ProcureXDitherCanvas />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-surface via-surface/85 to-canvas/95" />

      <div className="relative mx-auto max-w-[1320px] px-4 py-14 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
          <div className="max-w-xs space-y-4">
            <button
              type="button"
              onClick={() => onSelectTab("explore")}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-accentFg">
                <ProcureXLogo className="h-4 w-4" />
              </div>
              <span className="text-base font-semibold tracking-tight text-fg">ProcureX</span>
            </button>

            <p className="text-[13px] leading-relaxed text-fgSecondary">
              Sovereign liquidity meets fair launch on TEIZA NEXA. Every trade settles on-chain
              with zero custody, and launch liquidity locks permanently at{" "}
              <span className="text-fg">0xdead</span>.
            </p>

            <div className="flex flex-wrap items-center gap-3 text-xs text-fgMuted">
              <a
                href={TEIZA_NEXA_DEVNET.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="transition hover:text-fg"
              >
                Blockscout
              </a>
              <a
                href="https://teiza.gitbook.io/teiza"
                target="_blank"
                rel="noreferrer"
                className="transition hover:text-fg"
              >
                TEIZA Docs
              </a>
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-medium text-fgMuted">Markets</div>
            <ul className="space-y-2.5 text-[13px] text-fgSecondary">
              <li>
                <button type="button" onClick={() => onSelectTab("explore")} className="transition hover:text-fg">
                  Explore
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onSelectTab("launch")} className="transition hover:text-fg">
                  Launch a token
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onSelectTab("trade")} className="transition hover:text-fg">
                  Swap FX &amp; RWA
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onSelectTab("pools")} className="transition hover:text-fg">
                  Liquidity Pools
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-medium text-fgMuted">Yield &amp; Flywheel</div>
            <ul className="space-y-2.5 text-[13px] text-fgSecondary">
              <li>
                <button type="button" onClick={() => onSelectTab("vaults")} className="transition hover:text-fg">
                  No-Loss Prize Vaults
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onSelectTab("buyback")} className="transition hover:text-fg">
                  Auto-Buyback &amp; Burn
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onSelectTab("points")} className="transition hover:text-fg">
                  Pioneer Points
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-medium text-fgMuted">Architecture</div>
            <ul className="space-y-2.5 text-[13px] text-fgMuted">
              <li>StableSwap FX (A=50)</li>
              <li>ERC-3643 / SSDID Rails</li>
              <li>70% MYRC Creator Fees</li>
              <li>0.00% Graduation Drop</li>
            </ul>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-medium text-fgMuted">TEIZA NEXA</div>
            <ul className="space-y-2.5 text-[13px] text-fgSecondary">
              <li>
                <a
                  href={TEIZA_NEXA_DEVNET.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="transition hover:text-fg"
                >
                  Blockscout Explorer
                </a>
              </li>
              <li>
                <a
                  href={TEIZA_NEXA_DEVNET.faucetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="transition hover:text-fg"
                >
                  Official TTT Faucet
                </a>
              </li>
              <li>
                <a href="/docs" className="transition hover:text-fg">
                  Protocol Docs
                </a>
              </li>
              <li>
                <a href="/llms.txt" target="_blank" rel="noreferrer" className="transition hover:text-fg">
                  llms.txt
                </a>
              </li>
              <li>
                <a href="/api/mcp" target="_blank" rel="noreferrer" className="transition hover:text-fg">
                  MCP Server
                </a>
              </li>
              <li>
                <a
                  href="https://teiza.gitbook.io/teiza"
                  target="_blank"
                  rel="noreferrer"
                  className="transition hover:text-fg"
                >
                  TEIZA Docs
                </a>
              </li>
              <li className="text-fgMuted tabular-nums">Chain ID {TEIZA_NEXA_DEVNET.chainId}</li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-inset/80 px-4 py-3 text-xs text-fgMuted">
          <span>ProcureX · V2.6 on TEIZA NEXA · Zero custody · Liquidity locked at 0xdead</span>
          <span>Built for TEIZA</span>
        </div>
      </div>
    </footer>
  );
}
