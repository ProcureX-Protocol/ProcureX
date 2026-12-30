"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Check, Droplets, ExternalLink, X } from "lucide-react";
import { FAUCET_COOLDOWN_SECONDS } from "@/lib/onchain";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";

const DISMISS_KEY = "swiez-testnet-quickstart-dismissed";

interface TestnetOnboardingBannerProps {
  address: string | null;
  onTeizaChain: boolean;
  nativeBalanceTtt: number;
  faucetLastClaimAt: number;
  myrcBalance: number;
  txPending?: boolean;
  onOpenWallet: () => void;
  onSwitchToTeiza: () => void;
  onClaimFaucet: () => void;
  onSwapUsdcToMyrc: () => void;
}

function formatCooldown(secondsLeft: number): string {
  const clamped = Math.max(0, Math.ceil(secondsLeft));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

export function TestnetOnboardingBanner({
  address,
  onTeizaChain,
  nativeBalanceTtt,
  faucetLastClaimAt,
  myrcBalance,
  txPending = false,
  onOpenWallet,
  onSwitchToTeiza,
  onClaimFaucet,
  onSwapUsdcToMyrc,
}: TestnetOnboardingBannerProps) {
  const [dismissed, setDismissed] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      // ignore storage errors
    }
    setHydrated(true);
  }, []);

  const cooldownRemaining =
    faucetLastClaimAt > 0
      ? Math.max(0, faucetLastClaimAt + FAUCET_COOLDOWN_SECONDS - nowSec)
      : 0;

  const hasCooldown = cooldownRemaining > 0;
  useEffect(() => {
    if (!hasCooldown) return;
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, [hasCooldown]);

  const step1Done = Boolean(address && onTeizaChain && nativeBalanceTtt > 0);
  const step2Done = Boolean(address && faucetLastClaimAt > 0);
  const step3Done = Boolean(address && myrcBalance > 0);
  const allComplete = step1Done && step2Done && step3Done;

  if (!hydrated || dismissed || allComplete) return null;

  function handleDismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // ignore storage errors
    }
  }

  const completedCount = [step1Done, step2Done, step3Done].filter(Boolean).length;
  const needsGasForFaucet = Boolean(address && onTeizaChain && nativeBalanceTtt <= 0);

  return (
    <section
      aria-label="Testnet quickstart guide"
      className="mt-8 rounded-2xl bg-surface p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold tracking-tight text-fg">
              Season 0 Devnet Quickstart
            </h2>
            <span className="rounded-full bg-inset px-2.5 py-0.5 text-[11px] font-medium text-fgSecondary tabular-nums">
              {completedCount} / 3 complete
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-fgSecondary">
            Official MYRC is live on TEIZA NEXA Devnet. Claim gas and testnet USDC, then swap into MYRC on StableSwap A=50.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss quickstart guide"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-inset text-fgMuted transition hover:bg-elevated hover:text-fg"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        {/* Step 1: Gas */}
        <div className="flex flex-col justify-between rounded-xl bg-inset p-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-fgMuted">Step 1</span>
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full ${
                  step1Done ? "bg-successSoft text-successText" : "bg-surface text-fgMuted"
                }`}
              >
                {step1Done ? <Check className="h-3 w-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-fgMuted" />}
              </span>
            </div>
            <div className="mt-2 text-[13px] font-semibold text-fg">Get TTT Gas</div>
            <p className="mt-1 text-[11px] leading-relaxed text-fgMuted">
              {step1Done
                ? `Ready (${nativeBalanceTtt.toFixed(3)} TTT on TEIZA NEXA).`
                : "Grab native TTT from the official TEIZA Devnet faucet to pay gas."}
            </p>
          </div>

          <div className="mt-3">
            {address && !onTeizaChain ? (
              <button
                type="button"
                onClick={onSwitchToTeiza}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-elevated px-3 text-[11px] font-semibold text-fg transition hover:bg-cta hover:text-ctaFg"
              >
                Switch to TEIZA NEXA
              </button>
            ) : (
              <a
                href={TEIZA_NEXA_DEVNET.faucetDocsUrl}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition ${
                  step1Done
                    ? "bg-surface text-successText"
                    : "bg-elevated text-fg hover:bg-cta hover:text-ctaFg"
                }`}
              >
                <span>{step1Done ? "Gas Ready" : "Open TTT Faucet"}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>

        {/* Step 2: Swiez Faucet */}
        <div className="flex flex-col justify-between rounded-xl bg-inset p-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-fgMuted">Step 2</span>
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full ${
                  step2Done ? "bg-successSoft text-successText" : "bg-surface text-fgMuted"
                }`}
              >
                {step2Done ? <Check className="h-3 w-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-fgMuted" />}
              </span>
            </div>
            <div className="mt-2 text-[13px] font-semibold text-fg">Claim Testnet Pack</div>
            <p className="mt-1 text-[11px] leading-relaxed text-fgMuted">
              Mints USDC, USDT, TEIZA, SUKUK, and XAUm plus Devnet SSDID verification in one transaction.
            </p>
          </div>

          <div className="mt-3">
            {!address ? (
              <button
                type="button"
                onClick={onOpenWallet}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-elevated px-3 text-[11px] font-semibold text-fg transition hover:bg-cta hover:text-ctaFg"
              >
                Connect Wallet
              </button>
            ) : needsGasForFaucet ? (
              <button
                type="button"
                disabled
                className="inline-flex h-9 w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-lg bg-surface px-3 text-[11px] font-medium text-fgMuted"
              >
                Get TTT gas first
              </button>
            ) : (
              <button
                type="button"
                disabled={txPending || cooldownRemaining > 0}
                onClick={onClaimFaucet}
                className={`inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition ${
                  cooldownRemaining > 0 || txPending
                    ? "cursor-default bg-surface text-fgMuted"
                    : step2Done
                      ? "bg-surface text-successText hover:bg-elevated"
                      : "bg-cta text-ctaFg hover:bg-ctaHover"
                }`}
              >
                <Droplets className="h-3.5 w-3.5" />
                <span>
                  {txPending
                    ? "Confirming…"
                    : cooldownRemaining > 0
                      ? `Cooldown ${formatCooldown(cooldownRemaining)}`
                      : step2Done
                        ? "Claim Again"
                        : "Claim Testnet Pack"}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Step 3: Swap USDC to MYRC */}
        <div className="flex flex-col justify-between rounded-xl bg-inset p-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-fgMuted">Step 3</span>
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full ${
                  step3Done ? "bg-successSoft text-successText" : "bg-surface text-fgMuted"
                }`}
              >
                {step3Done ? <Check className="h-3 w-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-fgMuted" />}
              </span>
            </div>
            <div className="mt-2 text-[13px] font-semibold text-fg">Swap USDC to MYRC</div>
            <p className="mt-1 text-[11px] leading-relaxed text-fgMuted">
              {step3Done
                ? `Holding ${myrcBalance.toFixed(2)} MYRC. Ready for launches and prize vaults.`
                : "Trade testnet USDC for official MYRC on StableSwap A=50 to qualify for Pioneer points."}
            </p>
          </div>

          <div className="mt-3">
            <button
              type="button"
              onClick={onSwapUsdcToMyrc}
              className={`inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition ${
                step3Done
                  ? "bg-surface text-successText hover:bg-elevated"
                  : step2Done
                    ? "bg-cta text-ctaFg hover:bg-ctaHover"
                    : "bg-elevated text-fg hover:bg-cta hover:text-ctaFg"
              }`}
            >
              <span>{step3Done ? "MYRC Ready" : "Swap USDC to MYRC"}</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
