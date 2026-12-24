"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Copy, Droplets, ExternalLink, LogOut, Wallet } from "lucide-react";
import { fmtNum, shortAddr } from "@/lib/format";
import {
  claimOnChainFaucet,
  fetchOnChainState,
  isOnChainConfigured,
  ONCHAIN_ADDRESSES,
} from "@/lib/onchain";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";
import { BottomSheet } from "./BottomSheet";
import { useWallet } from "./WalletContext";

export function WalletModal() {
  const {
    wallets,
    address,
    walletName,
    isWatchOnly,
    onTeizaChain,
    network,
    busy,
    error,
    modalOpen,
    closeModal,
    connectWallet,
    watchAddress,
    disconnect,
    switchToTeiza,
    getProvider,
    refreshNetwork,
  } = useWallet();

  const [watchInput, setWatchInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [tokenBalances, setTokenBalances] = useState<{ MYRC: number; USDC: number } | null>(null);
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [faucetStatus, setFaucetStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    if (!modalOpen || !address || !isOnChainConfigured()) {
      setTokenBalances(null);
      return;
    }
    let cancelled = false;
    fetchOnChainState(address).then((snap) => {
      if (!cancelled && snap) {
        setTokenBalances({
          MYRC: snap.balances.MYRC ?? 0,
          USDC: snap.balances.USDC ?? 0,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [modalOpen, address]);

  useEffect(() => {
    if (!modalOpen) setFaucetStatus(null);
  }, [modalOpen]);

  function copyAddress() {
    if (!address) return;
    navigator.clipboard?.writeText(address).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleFaucetClaim() {
    const provider = getProvider();
    if (!provider || !address || isWatchOnly || !ONCHAIN_ADDRESSES.faucet) return;
    try {
      setFaucetBusy(true);
      setFaucetStatus(null);
      if (!onTeizaChain) await switchToTeiza();
      await claimOnChainFaucet(provider, address);
      const snap = await fetchOnChainState(address);
      if (snap) {
        setTokenBalances({
          MYRC: snap.balances.MYRC ?? 0,
          USDC: snap.balances.USDC ?? 0,
        });
      }
      await refreshNetwork(address);
      setFaucetStatus({ ok: true, msg: "Test tokens claimed to your wallet" });
    } catch (err) {
      setFaucetStatus({
        ok: false,
        msg: err instanceof Error ? err.message.slice(0, 72) : "Faucet claim failed",
      });
    } finally {
      setFaucetBusy(false);
    }
  }

  return (
    <BottomSheet
      open={modalOpen}
      onClose={closeModal}
      title={address ? "Account" : "Connect Wallet"}
      subtitle={`${TEIZA_NEXA_DEVNET.name} · Chain ID ${TEIZA_NEXA_DEVNET.chainId}`}
    >
      {error && (
        <div className="mb-4 rounded-xl bg-dangerSoft px-3.5 py-2.5 text-xs text-dangerText">
          {error}
        </div>
      )}

      {address ? (
        <div className="space-y-3">
          <div className="rounded-xl bg-inset p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-fgMuted">
                {walletName || "Connected"} {isWatchOnly ? "· Read Only" : ""}
              </span>
              <button
                type="button"
                onClick={copyAddress}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-elevated px-2.5 text-[11px] font-medium text-fgSecondary transition hover:text-fg"
              >
                {copied ? <Check className="h-3 w-3 text-successText" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="mt-2 font-mono text-base font-semibold text-fg">
              {shortAddr(address)}
            </div>

            {tokenBalances && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-surface px-3 py-2">
                  <div className="text-[10px] text-fgMuted">MYRC</div>
                  <div className="text-xs font-semibold text-fg tabular-nums">
                    {fmtNum(tokenBalances.MYRC, 2)}
                  </div>
                </div>
                <div className="rounded-lg bg-surface px-3 py-2">
                  <div className="text-[10px] text-fgMuted">USDC</div>
                  <div className="text-xs font-semibold text-fg tabular-nums">
                    {fmtNum(tokenBalances.USDC, 2)}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-3 flex items-center justify-between text-xs text-fgSecondary tabular-nums">
              <span>Devnet TTT Balance</span>
              <span className="font-medium text-fg">
                {network?.account?.balanceTtt !== null && network?.account?.balanceTtt !== undefined
                  ? `${fmtNum(network.account.balanceTtt, 4)} TTT`
                  : "0 TTT"}
              </span>
            </div>
            {network?.account?.txCount !== null && network?.account?.txCount !== undefined && (
              <div className="mt-1.5 flex items-center justify-between text-xs text-fgSecondary tabular-nums">
                <span>Nonce / Tx Count</span>
                <span className="font-medium text-fg">{network.account.txCount}</span>
              </div>
            )}
          </div>

          {!isWatchOnly && (
            <button
              type="button"
              onClick={switchToTeiza}
              disabled={busy === "switch"}
              className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-medium transition ${
                onTeizaChain
                  ? "bg-successSoft text-successText"
                  : "bg-accent text-accentFg hover:bg-accentHover"
              }`}
            >
              {onTeizaChain ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  Connected to TEIZA NEXA Devnet
                </>
              ) : busy === "switch" ? (
                "Switching network…"
              ) : (
                <>
                  Switch / Add TEIZA NEXA Devnet
                  <ArrowUpRight className="h-4 w-4" />
                </>
              )}
            </button>
          )}

          {!isWatchOnly && ONCHAIN_ADDRESSES.faucet && (
            <div className="space-y-2">
              <button
                type="button"
                disabled={faucetBusy}
                onClick={handleFaucetClaim}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-elevated text-[13px] font-medium text-fg transition hover:bg-rowHover disabled:opacity-50"
              >
                <Droplets className="h-4 w-4 text-accentText" />
                {faucetBusy ? "Claiming Devnet pack…" : "Claim Devnet Test Pack"}
              </button>
              {faucetStatus && (
                <div
                  className={`rounded-lg px-3 py-2 text-center text-[11px] font-medium ${
                    faucetStatus.ok
                      ? "bg-successSoft text-successText"
                      : "bg-dangerSoft text-dangerText"
                  }`}
                >
                  {faucetStatus.msg}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <a
              href={TEIZA_NEXA_DEVNET.faucetUrl}
              target="_blank"
              rel="noreferrer"
              className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-accentSoft text-xs font-medium text-accentText transition hover:bg-elevated"
            >
              Get TTT Gas
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={TEIZA_NEXA_DEVNET.faucetDocsUrl}
              target="_blank"
              rel="noreferrer"
              className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-inset text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              Faucet Docs
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <a
              href={`${TEIZA_NEXA_DEVNET.explorerUrl}/address/${address}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-inset text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              Explorer
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={disconnect}
              className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-inset text-xs font-medium text-fgSecondary transition hover:bg-dangerSoft hover:text-dangerText"
            >
              <LogOut className="h-3.5 w-3.5" />
              Disconnect
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            {wallets.length > 0 ? (
              wallets.map((w) => (
                <button
                  key={w.uuid}
                  type="button"
                  disabled={busy === "connect"}
                  onClick={() => connectWallet(w)}
                  className="flex h-12 w-full items-center justify-between rounded-xl bg-inset px-4 text-[13px] font-medium text-fg transition hover:bg-elevated"
                >
                  <span className="flex items-center gap-3">
                    {w.icon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={w.icon} alt={w.name} className="h-6 w-6 rounded-lg object-contain" />
                    ) : (
                      <Wallet className="h-5 w-5 text-fgMuted" />
                    )}
                    <span>{w.name}</span>
                  </span>
                  <span className="text-[11px] text-fgMuted">Detected</span>
                </button>
              ))
            ) : (
              <button
                type="button"
                disabled={busy === "connect"}
                onClick={() => connectWallet()}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[13px] font-medium text-accentFg transition hover:bg-accentHover"
              >
                <Wallet className="h-4 w-4" />
                {busy === "connect" ? "Connecting…" : "Connect Browser Wallet"}
              </button>
            )}
          </div>

          <div className="rounded-xl bg-inset p-4">
            <div className="text-[11px] font-medium text-fgMuted">Watch Only Mode</div>
            <p className="mt-1 text-xs text-fgSecondary">
              Explore swaps, pools, vaults, and live Devnet telemetry with any EVM address.
            </p>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={watchInput}
                onChange={(e) => setWatchInput(e.target.value)}
                placeholder="0x..."
                className="h-11 min-w-0 flex-1 rounded-lg bg-surface px-3 text-xs text-fg placeholder:text-fgMuted focus:outline-none"
              />
              <button
                type="button"
                onClick={() => watchAddress(watchInput)}
                className="h-11 shrink-0 rounded-lg bg-elevated px-4 text-xs font-medium text-fg transition hover:bg-cta hover:text-ctaFg"
              >
                Watch
              </button>
            </div>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
