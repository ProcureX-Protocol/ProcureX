"use client";

import { useEffect, useMemo, useState } from "react";
import { ShieldCheck, Sparkles } from "lucide-react";
import { floorAmountString, fmtCompactUsd, fmtCountdown, fmtNum, fmtUsd } from "@/lib/format";
import type { LiveProtocolMetrics } from "@/lib/onchain";
import type { VaultPosition } from "@/lib/store";
import {
  TEIZA_TOKENS,
  YIELD_VAULTS,
  type TokenSymbol,
  type YieldVault,
} from "@/lib/teiza";
import { BottomSheet } from "./BottomSheet";
import { TokenAvatar } from "./TokenAvatar";

interface VaultsTabProps {
  vaultPositions: Record<string, VaultPosition>;
  balances?: Partial<Record<TokenSymbol, number>>;
  selectedVaultId: string | null;
  onSelectVault: (id: string | null) => void;
  onDepositVault: (vault: YieldVault, assetAmount: number) => void;
  onWithdrawVault: (vault: YieldVault, assetAmount: number) => void;
  liveMetrics?: LiveProtocolMetrics | null;
}

function getNextSundayUtcMs(): number {
  const now = new Date();
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 16, 0, 0));
  const day = now.getUTCDay(); // 0 = Sun
  let daysAhead = (7 - day) % 7;
  if (daysAhead === 0 && now.getTime() >= target.getTime()) {
    daysAhead = 7;
  }
  target.setUTCDate(target.getUTCDate() + daysAhead);
  return target.getTime();
}

export function VaultsTab({
  vaultPositions,
  balances,
  selectedVaultId,
  onSelectVault,
  onDepositVault,
  onWithdrawVault,
  liveMetrics = null,
}: VaultsTabProps) {
  const [countdown, setCountdown] = useState("—");
  const [mode, setMode] = useState<"DEPOSIT" | "WITHDRAW">("DEPOSIT");
  const [amountStr, setAmountStr] = useState("1000");

  useEffect(() => {
    const update = () => setCountdown(fmtCountdown(getNextSundayUtcMs()));
    update();
    const id = setInterval(update, 30_000);
    return () => clearInterval(id);
  }, []);

  const totalUserDepositsUsd = useMemo(
    () => Object.values(vaultPositions).reduce((acc, v) => acc + v.usdValue, 0),
    [vaultPositions]
  );

  const totalUserTickets = useMemo(
    () => Object.values(vaultPositions).reduce((acc, v) => acc + v.prizeTickets, 0),
    [vaultPositions]
  );

  const activeVault = useMemo(
    () => YIELD_VAULTS.find((v) => v.id === selectedVaultId) ?? null,
    [selectedVaultId]
  );

  const assetPrice = activeVault ? TEIZA_TOKENS[activeVault.asset].priceUsd : 1;
  const parsedAssetAmt = Number.parseFloat(amountStr) || 0;
  const parsedUsd = parsedAssetAmt * assetPrice;
  const activePos = activeVault ? vaultPositions[activeVault.id] : undefined;
  const walletBal = activeVault ? (balances?.[activeVault.asset] ?? 0) : 0;
  const maxAvailable = mode === "DEPOSIT" ? walletBal : (activePos?.amountAsset ?? 0);
  const insufficient = parsedAssetAmt > maxAvailable + 1e-6;

  return (
    <div className="space-y-6">
      {/* Weekly No-Loss Prize Pool Hero Banner */}
      <div className="rounded-2xl bg-surface p-6 sm:p-8">
        <div className="grid items-center gap-6 md:grid-cols-[1.3fr_0.7fr]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-accentSoft px-3 py-1 text-xs font-medium text-accentText">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Shariah-Aligned · No-Loss Prize Savings</span>
            </div>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight text-fg sm:text-4xl tabular-nums">
              {fmtUsd(liveMetrics?.weeklyPrizeFundedUsd ?? 0, 2)}{" "}
              <span className="text-fgMuted">weekly prize pool</span>
            </h1>
            <p className="mt-2.5 max-w-xl text-[13px] leading-relaxed text-fgSecondary">
              Deposit MYRC, Tokenized Sukuk, or XAUm into 1:1 principal-protected vaults. 30% of
              protocol swap fees fund weekly prize draws with zero Riba. Withdraw anytime.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-inset p-4">
              <div className="text-[11px] text-fgMuted">Next Draw (Sun 16:00 UTC)</div>
              <div className="mt-1 text-lg font-semibold text-fg tabular-nums">{countdown}</div>
            </div>
            <div className="rounded-xl bg-inset p-4">
              <div className="text-[11px] text-fgMuted">Your Tickets</div>
              <div className="mt-1 text-lg font-semibold text-accentText tabular-nums">
                {totalUserTickets.toLocaleString()}
              </div>
            </div>
            <div className="col-span-2 space-y-1.5 rounded-xl bg-inset p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-fgMuted">Your Protected Principal</span>
                <span className="font-semibold text-fg tabular-nums">
                  {fmtUsd(totalUserDepositsUsd)}
                </span>
              </div>
              {liveMetrics && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-fgMuted">On-Chain Funded (Epoch #{liveMetrics.prizeEpoch})</span>
                  <span className="font-medium text-accentText tabular-nums">
                    {fmtUsd(liveMetrics.weeklyPrizeFundedUsd)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Vault Grid */}
      <div className="grid gap-4 md:grid-cols-3">
        {YIELD_VAULTS.map((vault) => {
          const pos = vaultPositions[vault.id];
          const liveVault = liveMetrics?.vaults?.[vault.id];
          return (
            <div key={vault.id} className="flex flex-col rounded-2xl bg-surface p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <TokenAvatar symbol={vault.asset} size={36} />
                  <div>
                    <h2 className="text-[15px] font-semibold tracking-tight text-fg">
                      {vault.name}
                    </h2>
                    <div className="mt-0.5 text-xs text-fgMuted">{vault.strategyType}</div>
                  </div>
                </div>
                <span className="rounded-full bg-inset px-2.5 py-1 text-[11px] font-semibold text-fg tabular-nums">
                  {vault.prizeMultiplier.toFixed(1)}× Tickets
                </span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-inset p-3.5">
                  <div className="text-[11px] text-fgMuted">Vault TVL</div>
                  <div className="mt-1 text-xl font-semibold text-fg tabular-nums">
                    {liveVault ? fmtCompactUsd(liveVault.tvlUsd) : "—"}
                  </div>
                </div>
                <div className="rounded-xl bg-inset p-3.5">
                  <div className="text-[11px] text-fgMuted">Total Tickets</div>
                  <div className="mt-1 text-xl font-semibold text-fg tabular-nums">
                    {liveVault ? fmtNum(liveVault.totalPrizeTickets, 0) : "—"}
                  </div>
                </div>
              </div>

              <p className="mt-4 flex-1 text-xs leading-relaxed text-fgSecondary">{vault.summary}</p>

              <div className="mt-4 space-y-2 rounded-xl bg-inset p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-fgMuted">Custody</span>
                  <span className="inline-flex items-center gap-1 font-medium text-fg">
                    <ShieldCheck className="h-3.5 w-3.5 text-successText" />
                    1:1 locked in vault
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-fgMuted">Anti-Snipe Hold</span>
                  <span className="font-medium text-fg">
                    {liveVault?.minHoldSeconds
                      ? `${Math.round(liveVault.minHoldSeconds / 3600)}h Min Hold (TWAB)`
                      : "24h Min Hold (TWAB)"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-fgMuted">Structure</span>
                  <span className="font-medium text-fg">{vault.shariahStructure}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-fgMuted">Your Deposit</span>
                  <span className="font-semibold text-fg tabular-nums">
                    {pos ? fmtUsd(pos.usdValue) : "$0.00"}
                  </span>
                </div>
                {pos && (
                  <div className="flex items-center justify-between">
                    <span className="text-fgMuted">Draw Eligibility</span>
                    <span
                      className={`font-medium ${
                        pos.isDrawEligible ? "text-successText" : "text-fgSecondary"
                      }`}
                    >
                      {pos.isDrawEligible ? "Draw Eligible" : "Hold Window Active"}
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setMode("DEPOSIT");
                  setAmountStr(vault.asset === "XAUm" ? "1" : vault.asset === "SUKUK" ? "10" : "5000");
                  onSelectVault(vault.id);
                }}
                className="mt-4 flex h-11 w-full items-center justify-center rounded-xl bg-cta text-[13px] font-semibold text-ctaFg transition hover:bg-ctaHover"
              >
                {pos ? "Manage Vault" : `Deposit ${vault.asset}`}
              </button>
            </div>
          );
        })}
      </div>

      {/* Vault Detail / Deposit Bottom Sheet */}
      <BottomSheet
        open={Boolean(activeVault)}
        onClose={() => onSelectVault(null)}
        title={activeVault?.name}
        subtitle={
          activeVault ? `${activeVault.symbol} · ${activeVault.complianceMode}` : undefined
        }
        maxWidth="lg"
      >
        {activeVault && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-inset p-3.5">
                <div className="text-[11px] text-fgMuted">On-Chain TVL</div>
                <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                  {liveMetrics?.vaults?.[activeVault.id]
                    ? fmtCompactUsd(liveMetrics.vaults[activeVault.id].tvlUsd)
                    : "—"}
                </div>
              </div>
              <div className="rounded-xl bg-inset p-3.5">
                <div className="text-[11px] text-fgMuted">Total Prize Tickets</div>
                <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                  {liveMetrics?.vaults?.[activeVault.id]
                    ? fmtNum(liveMetrics.vaults[activeVault.id].totalPrizeTickets, 0)
                    : "—"}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-inset p-3.5 text-xs text-fgSecondary">
              <div className="flex items-center gap-2 font-medium text-fg">
                <ShieldCheck className="h-4 w-4 text-successText" />
                <span>1:1 Principal Protected + TWAB Anti-Snipe (ProcureXVault.sol)</span>
              </div>
              <p className="mt-1 leading-relaxed text-fgMuted">
                100% of deposited {activeVault.asset} stays locked on-chain against minted shares.
                Deposits must remain held for 24h to qualify for weekly draws (blocking last-minute
                whale sniping). Withdraw principal anytime, even if deposits pause.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-xl bg-inset p-1">
              {(["DEPOSIT", "WITHDRAW"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setAmountStr(
                      m === "WITHDRAW"
                        ? floorAmountString(activePos?.amountAsset ?? 0, 6)
                        : activeVault.asset === "XAUm"
                          ? "1"
                          : activeVault.asset === "SUKUK"
                            ? "10"
                            : "5000"
                    );
                  }}
                  className={`h-9 rounded-lg text-xs font-semibold transition ${
                    mode === m ? "bg-surface text-fg" : "text-fgMuted hover:text-fg"
                  }`}
                >
                  {m === "DEPOSIT" ? "Deposit" : "Withdraw"}
                </button>
              ))}
            </div>

            <div className="rounded-xl bg-inset p-4">
              <div className="flex items-center justify-between text-xs text-fgMuted">
                <span>Amount ({activeVault.asset})</span>
                <span className="tabular-nums">
                  {mode === "DEPOSIT" ? "Wallet" : "Vault"}:{" "}
                  {fmtNum(maxAvailable, 4)} {activeVault.asset}
                </span>
              </div>
              <input
                type="number"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0"
                className="mt-2 w-full bg-transparent text-3xl font-medium tracking-tight text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
              />
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {[0.25, 0.5, 1].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() =>
                        setAmountStr(floorAmountString(maxAvailable * pct, activeVault.asset === "XAUm" ? 6 : 2))
                      }
                      className="rounded-lg bg-elevated px-2.5 py-1 text-[11px] font-medium text-fgSecondary transition hover:text-fg"
                    >
                      {pct === 1 ? "MAX" : `${pct * 100}%`}
                    </button>
                  ))}
                </div>
                <div className="text-right text-xs text-fgMuted tabular-nums">
                  <div>{fmtUsd(parsedUsd)}</div>
                  {mode === "DEPOSIT" && parsedAssetAmt > 0 && (
                    <div className="font-medium text-accentText">
                      +{fmtNum(parsedAssetAmt * activeVault.prizeMultiplier, 2)} tickets
                    </div>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={parsedAssetAmt <= 0 || insufficient}
              onClick={() => {
                if (parsedAssetAmt <= 0 || insufficient) return;
                if (mode === "DEPOSIT") {
                  onDepositVault(activeVault, parsedAssetAmt);
                } else {
                  onWithdrawVault(activeVault, parsedAssetAmt);
                }
                onSelectVault(null);
              }}
              className={`flex h-12 w-full items-center justify-center rounded-xl text-[13px] font-semibold transition ${
                insufficient && parsedAssetAmt > 0
                  ? "cursor-not-allowed bg-dangerSoft text-dangerText"
                  : parsedAssetAmt > 0
                    ? "bg-cta text-ctaFg hover:bg-ctaHover"
                    : "cursor-not-allowed bg-elevated text-fgMuted"
              }`}
            >
              {insufficient && parsedAssetAmt > 0
                ? `Insufficient ${activeVault.asset} ${mode === "DEPOSIT" ? "wallet" : "vault"} balance`
                : mode === "DEPOSIT"
                  ? `Deposit ${activeVault.asset} (Principal Protected)`
                  : `Withdraw ${activeVault.asset} Instantly`}
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
