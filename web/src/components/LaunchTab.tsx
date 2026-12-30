"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, Upload } from "lucide-react";
import { isAddress } from "viem";
import { fmtNum, shortAddr } from "@/lib/format";
import {
  executeLaunchCreateV2,
  executeLaunchInstantV3,
  fetchLiveLaunches,
  fetchSupportedQuoteAssets,
  ONCHAIN_ADDRESSES,
  type LiveLaunchItem,
  type QuoteAssetConfig,
} from "@/lib/onchain";
import { TEIZA_TOKENS, type TokenSymbol } from "@/lib/teiza";
import { LaunchTokenLogo } from "./LaunchTokenLogo";
import { TokenAvatar } from "./TokenAvatar";
import { useWallet } from "./WalletContext";

interface LaunchTabProps {
  launches: LiveLaunchItem[];
  myrcBalance: number;
  balances?: Partial<Record<TokenSymbol, number>>;
  onRefresh: () => Promise<void>;
  onSelectToken: (item: LiveLaunchItem) => void;
  onToast: (message: string, tone?: "accent" | "mono" | "success" | "danger") => void;
}

export function LaunchTab({
  launches,
  myrcBalance,
  balances,
  onRefresh,
  onSelectToken,
  onToast,
}: LaunchTabProps) {
  const { address, isWatchOnly, onTeizaChain, getProvider, switchToTeiza, openModal } = useWallet();

  const [launchMode, setLaunchMode] = useState<"V2" | "V3">("V2");
  const [quoteAssets, setQuoteAssets] = useState<QuoteAssetConfig[]>([]);
  const [selectedQuoteAddr, setSelectedQuoteAddr] = useState<string>("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [feeRecipient, setFeeRecipient] = useState("");
  const [initMyrcStr, setInitMyrcStr] = useState("0");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const configured = Boolean(ONCHAIN_ADDRESSES.launchpad);
  const activeQuote: QuoteAssetConfig | undefined =
    quoteAssets.find((q) => q.address.toLowerCase() === selectedQuoteAddr.toLowerCase()) ?? quoteAssets[0];
  const quoteSym = activeQuote?.symbol ?? "MYRC";
  const quoteBal =
    quoteSym === "MYRC"
      ? (balances?.MYRC ?? myrcBalance)
      : (balances?.[quoteSym as TokenSymbol] ?? 0);
  const launchFeeQuote = activeQuote?.launchFee ?? 25;
  const gradTarget = activeQuote?.graduationTarget ?? 50_000;
  const maxCreatorBuy = activeQuote?.maxCreatorBuy ?? 5_000;
  const minInstantLiq = activeQuote?.minInstantLiquidity ?? 5_000;
  const isGated = Boolean(activeQuote?.complianceGated);

  const initAmount = Number.parseFloat(initMyrcStr) || 0;
  const totalNeeded = launchFeeQuote + initAmount;
  const insufficientQuote = Boolean(address) && quoteBal < totalNeeded;
  const trimmedRecipient = feeRecipient.trim();
  const invalidRecipient = trimmedRecipient.length > 0 && !isAddress(trimmedRecipient);

  useEffect(() => {
    fetchSupportedQuoteAssets().then((list) => {
      const enabled = list.filter((q) => q.enabled);
      setQuoteAssets(enabled);
      if (enabled.length > 0) setSelectedQuoteAddr(enabled[0].address);
    });
  }, []);

  useEffect(() => {
    if (!logoFile) {
      setLogoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  async function ensureWallet() {
    if (!address || isWatchOnly) {
      openModal();
      return null;
    }
    const provider = getProvider();
    if (!provider) {
      openModal();
      return null;
    }
    if (!onTeizaChain) await switchToTeiza();
    return provider;
  }

  async function handleLaunch() {
    if (!name.trim() || !symbol.trim()) {
      onToast("Enter token name and symbol", "danger");
      return;
    }
    if (launchMode === "V3" && initAmount < minInstantLiq) {
      onToast(`V3 Instant Pool requires at least ${fmtNum(minInstantLiq, minInstantLiq < 10 ? 2 : 0)} ${quoteSym}`, "danger");
      return;
    }
    if (launchMode === "V2" && initAmount > maxCreatorBuy) {
      onToast(`V2 atomic creator buy is capped at ${fmtNum(maxCreatorBuy, maxCreatorBuy < 10 ? 2 : 0)} ${quoteSym}`, "danger");
      return;
    }
    if (invalidRecipient) {
      onToast("Custom fee recipient is not a valid 0x address", "danger");
      return;
    }

    const provider = await ensureWallet();
    if (!provider || !address) return;

    const prevTokens = new Set(launches.map((l) => l.token.toLowerCase()));

    try {
      setPending(true);
      onToast("Pinning metadata via Pinata IPFS / fallback…", "mono");
      const form = new FormData();
      form.append("name", name.trim());
      form.append("symbol", symbol.trim().toUpperCase());
      form.append("description", description.trim());
      form.append("website", website.trim());
      if (logoFile) form.append("file", logoFile);

      const upRes = await fetch("/api/ipfs", { method: "POST", body: form });
      const upJson = (await upRes.json()) as { ok: boolean; metadataUri?: string; mode?: string };
      const metadataUri =
        upJson.ok && upJson.metadataUri
          ? upJson.metadataUri
          : JSON.stringify({ d: description.trim().slice(0, 180) });

      onToast(
        launchMode === "V3"
          ? `Deploying V3 Instant Pool for ${symbol.toUpperCase()}…`
          : `Launching ${symbol.toUpperCase()} bonding curve…`,
        "mono"
      );

      if (launchMode === "V3") {
        await executeLaunchInstantV3(
          provider,
          address,
          name.trim(),
          symbol.trim().toUpperCase(),
          metadataUri,
          feeRecipient.trim(),
          initAmount,
          activeQuote
        );
      } else {
        await executeLaunchCreateV2(
          provider,
          address,
          name.trim(),
          symbol.trim().toUpperCase(),
          metadataUri,
          feeRecipient.trim(),
          initAmount,
          activeQuote
        );
      }

      const launchedSymbol = symbol.trim().toUpperCase();
      setName("");
      setSymbol("");
      setDescription("");
      setWebsite("");
      setFeeRecipient("");
      setInitMyrcStr(launchMode === "V3" ? String(minInstantLiq) : "0");
      setLogoFile(null);
      const [fresh] = await Promise.all([fetchLiveLaunches(), onRefresh()]);
      const created =
        fresh.find((item) => !prevTokens.has(item.token.toLowerCase())) ??
        fresh.find((item) => item.symbol.toUpperCase() === launchedSymbol);
      onToast(`Launched ${launchedSymbol} (${upJson.mode === "pinata" ? "IPFS pinned" : "live"})!`, "success");
      if (created) {
        onSelectToken(created);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message.slice(0, 80) : "Launch failed", "danger");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-10">
      {/* Montra Editorial Header Over Full-Bleed Dither KLCC Skyline */}
      <section className="relative px-1 py-6 sm:py-9">
        <div className="relative max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-5xl">
            Launch a <span className="font-normal italic text-accentText">token</span>
          </h1>
          <p className="mt-3 text-[14px] leading-relaxed text-fgSecondary">
            One transaction deploys an immutable 1,000,000 supply ERC-20 paired with{" "}
            <span className="text-fg">MYRC, USDC, TEIZA, SUKUK, or XAUm</span> (ready for tokenized
            stocks), pays 70% creator fees in the paired asset, and locks LP at{" "}
            <span className="text-fg">0xdead</span>.
          </p>
        </div>
      </section>

      {!configured && (
        <div className="rounded-2xl bg-surface p-6 text-center text-xs text-fgMuted">
          Launchpad V2.10 not configured yet. Restart dev server to load NEXT_PUBLIC_ADDR_LAUNCHPAD.
        </div>
      )}

      {/* Montra 5-Step Builder + Sticky Live Preview */}
      <div className="grid items-start gap-6 lg:grid-cols-[1.35fr_0.65fr]">
        <div className="space-y-4">
          {/* Step 1: Identity */}
          <div className="rounded-2xl bg-surface p-6">
            <div className="flex items-baseline gap-3">
              <span className="text-lg italic text-fgMuted tabular-nums">1</span>
              <h2 className="text-xl font-semibold tracking-tight text-fg">Identity</h2>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 flex items-center justify-between text-xs text-fgMuted">
                  <span>Name</span>
                  <span className="tabular-nums">{name.length}/48</span>
                </label>
                <input
                  type="text"
                  maxLength={48}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="NEXA AI Index"
                  className="h-11 w-full rounded-xl bg-inset px-3.5 text-sm text-fg placeholder:text-fgMuted focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 flex items-center justify-between text-xs text-fgMuted">
                  <span>Symbol</span>
                  <span className="tabular-nums">{symbol.length}/12</span>
                </label>
                <input
                  type="text"
                  maxLength={12}
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                  placeholder="NXAI"
                  className="h-11 w-full rounded-xl bg-inset px-3.5 text-sm text-fg placeholder:text-fgMuted focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-inset">
                {logoPreviewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoPreviewUrl} alt="Preview" className="h-full w-full object-cover" />
                ) : (
                  <Upload className="h-5 w-5 text-fgMuted" />
                )}
              </div>
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-fg">Token image (Pinata IPFS)</div>
                <div className="text-[11px] text-fgMuted">PNG, JPEG, WebP, or GIF. Square looks best.</div>
                <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg bg-elevated px-3 text-xs font-medium text-fg transition hover:bg-rowHover">
                  <span>{logoFile ? logoFile.name : "Choose image"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                maxLength={220}
                placeholder="Short description of what you're launching…"
                className="w-full rounded-xl bg-inset p-3.5 text-xs leading-relaxed text-fg placeholder:text-fgMuted focus:outline-none"
              />
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="Website URL (optional)"
                className="h-10 w-full rounded-xl bg-inset px-3.5 text-xs text-fg placeholder:text-fgMuted focus:outline-none"
              />
            </div>
          </div>

          {/* Step 2: The Market */}
          <div className="rounded-2xl bg-surface p-6">
            <div className="flex items-baseline gap-3">
              <span className="text-lg italic text-fgMuted tabular-nums">2</span>
              <h2 className="text-xl font-semibold tracking-tight text-fg">The market</h2>
            </div>
            <p className="mt-1.5 text-xs text-fgMuted">
              Choose your pairing asset (stablecoin, native token, RWA, or tokenized equity). Fixed immutable
              supply: <span className="text-fg">1,000,000</span>.
            </p>

            {quoteAssets.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 text-[11px] font-medium text-fgMuted">Pair with quote asset</div>
                <div className="flex flex-wrap gap-2">
                  {quoteAssets.map((q) => {
                    const selected = activeQuote?.address.toLowerCase() === q.address.toLowerCase();
                    return (
                      <button
                        key={q.address}
                        type="button"
                        onClick={() => {
                          setSelectedQuoteAddr(q.address);
                          setInitMyrcStr(launchMode === "V3" ? String(q.minInstantLiquidity) : "0");
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                          selected
                            ? "bg-cta text-ctaFg"
                            : "bg-inset text-fgSecondary hover:bg-elevated hover:text-fg"
                        }`}
                      >
                        {q.symbol in TEIZA_TOKENS && (
                          <TokenAvatar symbol={q.symbol as TokenSymbol} size={18} />
                        )}
                        <span>{q.symbol}</span>
                        {q.complianceGated && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                              selected ? "bg-ctaFg/15 text-ctaFg" : "bg-elevated text-fgMuted"
                            }`}
                          >
                            SSDID
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {isGated && (
                  <p className="mt-2 text-[11px] text-fgSecondary">
                    {quoteSym} is an ERC-3643 compliance-gated asset. Creator, fee recipient, and traders must
                    be SSDID verified on-chain.
                  </p>
                )}
              </div>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setLaunchMode("V2");
                  setInitMyrcStr("0");
                }}
                className={`rounded-xl p-4 text-left transition ${
                  launchMode === "V2" ? "bg-accentSoft" : "bg-inset hover:bg-elevated"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-fg">V2 Bonding Curve</span>
                  <span className="text-[11px] font-semibold text-accentText tabular-nums">
                    {fmtNum(launchFeeQuote, launchFeeQuote < 1 ? 3 : 0)} {quoteSym}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-fgSecondary">
                  Auto-graduates at {fmtNum(gradTarget, gradTarget < 10 ? 2 : 0)} {quoteSym} into a 0xdead-locked pool with 0.00% price drop.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLaunchMode("V3");
                  setInitMyrcStr(String(minInstantLiq));
                }}
                className={`rounded-xl p-4 text-left transition ${
                  launchMode === "V3" ? "bg-accentSoft" : "bg-inset hover:bg-elevated"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-fg">V3 Instant Pool</span>
                  <span className="text-[11px] font-semibold text-accentText tabular-nums">
                    {fmtNum(minInstantLiq, minInstantLiq < 10 ? 2 : 0)}+ {quoteSym}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-fgSecondary">
                  Skips the curve and deploys directly into a permanently locked {quoteSym} pool from block 1.
                </p>
              </button>
            </div>
          </div>

          {/* Step 3: Fees */}
          <div className="rounded-2xl bg-surface p-6">
            <div className="flex items-baseline gap-3">
              <span className="text-lg italic text-fgMuted tabular-nums">3</span>
              <h2 className="text-xl font-semibold tracking-tight text-fg">Fees &amp; recipient</h2>
            </div>
            <p className="mt-1.5 text-xs text-fgMuted">
              1.00% swap fee charged strictly in <span className="text-fg">{quoteSym}</span> (never dumps your
              token). 70% goes directly to your wallet in {quoteSym}; 30% fuels protocol prizes &amp; liquidity.
            </p>
            <input
              type="text"
              value={feeRecipient}
              onChange={(e) => setFeeRecipient(e.target.value)}
              placeholder={`Custom fee recipient 0x… (defaults to ${address ? shortAddr(address) : "your wallet"})`}
              className="mt-4 h-11 w-full rounded-xl bg-inset px-3.5 text-xs text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
            />
            {invalidRecipient && (
              <p className="mt-2 text-[11px] font-medium text-dangerText">
                Invalid 0x address. Check your multisig or recipient wallet before launching.
              </p>
            )}
          </div>

          {/* Step 4: Anti-snipe & Safety */}
          <div className="rounded-2xl bg-surface p-6">
            <div className="flex items-baseline gap-3">
              <span className="text-lg italic text-fgMuted tabular-nums">4</span>
              <h2 className="text-xl font-semibold tracking-tight text-fg">Anti-snipe protection</h2>
            </div>
            <div className="mt-4 grid gap-2.5 text-xs sm:grid-cols-2">
              <div className="flex items-start gap-2.5 rounded-xl bg-inset p-3.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accentText" />
                <div>
                  <div className="font-semibold text-fg">5% → 1% Linear Decay (60s)</div>
                  <div className="mt-0.5 text-fgMuted">Snipe penalty routes 100% to Treasury &amp; Prize Pool.</div>
                </div>
              </div>
              <div className="flex items-start gap-2.5 rounded-xl bg-inset p-3.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accentText" />
                <div>
                  <div className="font-semibold text-fg">5% Opening Max-Wallet Cap</div>
                  <div className="mt-0.5 text-fgMuted">No external wallet can hold &gt;50,000 tokens in first 60s.</div>
                </div>
              </div>
            </div>
          </div>

          {/* Step 5: First Buy / Initial Liquidity */}
          <div className="rounded-2xl bg-surface p-6">
            <div className="flex items-baseline gap-3">
              <span className="text-lg italic text-fgMuted tabular-nums">5</span>
              <h2 className="text-xl font-semibold tracking-tight text-fg">
                {launchMode === "V3" ? "Initial locked liquidity" : "First buy (optional)"}
              </h2>
            </div>
            <div className="mt-4 rounded-xl bg-inset p-4">
              <div className="flex items-center justify-between text-xs text-fgMuted">
                <span>
                  {launchMode === "V3"
                    ? `Minimum ${fmtNum(minInstantLiq, minInstantLiq < 10 ? 2 : 0)} ${quoteSym}`
                    : `Atomic creator buy (cap ${fmtNum(maxCreatorBuy, maxCreatorBuy < 10 ? 2 : 0)} ${quoteSym})`}
                </span>
                <span className="tabular-nums">
                  Balance: {fmtNum(quoteBal, quoteBal < 10 ? 3 : 2)} {quoteSym}
                </span>
              </div>
              <input
                type="number"
                value={initMyrcStr}
                onChange={(e) => setInitMyrcStr(e.target.value)}
                placeholder="0"
                className="mt-2 w-full bg-transparent text-3xl font-medium tracking-tight text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
              />
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(launchMode === "V3"
                  ? [minInstantLiq, minInstantLiq * 2, minInstantLiq * 5]
                  : [0, Number((maxCreatorBuy * 0.1).toFixed(3)), Number((maxCreatorBuy * 0.5).toFixed(3)), maxCreatorBuy]
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setInitMyrcStr(String(preset))}
                    className="rounded-lg bg-surface px-3 py-1.5 text-[11px] font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg tabular-nums"
                  >
                    {fmtNum(preset, preset > 0 && preset < 1 ? 3 : 0)} {quoteSym}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Live Preview Card */}
        <aside className="rounded-2xl bg-surface p-5 lg:sticky lg:top-32">
          <div className="text-xs font-medium text-fgMuted">Preview</div>

          <div className="mt-4 flex items-center gap-3.5">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-inset">
              {logoPreviewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoPreviewUrl} alt="Token preview" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-inset via-elevated to-accentSoft text-sm font-semibold text-fg">
                  {(symbol || "TKN").slice(0, 4)}
                </div>
              )}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold text-fg">
                {name.trim() || "Your token"}
              </div>
              <div className="text-xs text-fgMuted">
                {symbol.trim() || "SYMBOL"} / {quoteSym}
                {isGated ? " · SSDID" : ""}
              </div>
              <div className="mt-1 inline-flex rounded bg-accentSoft px-2 py-0.5 text-[10px] font-semibold text-accentText">
                {launchMode === "V3" ? "V3 Instant Locked" : "V2 Bonding Curve"}
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-2.5 rounded-xl bg-inset p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-fgMuted">Supply</span>
              <span className="font-semibold text-fg tabular-nums">1,000,000</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-fgMuted">Trading fee</span>
              <span className="font-semibold text-fg tabular-nums">1.00% ({quoteSym})</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-fgMuted">Creator share</span>
              <span className="font-semibold text-accentText">70% {quoteSym}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-fgMuted">Launch fee</span>
              <span className="font-semibold text-fg tabular-nums">
                {fmtNum(launchFeeQuote, launchFeeQuote < 1 ? 3 : 0)} {quoteSym}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-fgMuted">
                {launchMode === "V3" ? "Initial pool" : "First buy"}
              </span>
              <span className="font-semibold text-fg tabular-nums">
                {fmtNum(initAmount, initAmount > 0 && initAmount < 1 ? 3 : 0)} {quoteSym}
              </span>
            </div>
            <div className="flex items-center justify-between pt-2 text-[13px]">
              <span className="font-medium text-fg">Total needed</span>
              <span className="font-semibold text-fg tabular-nums">
                {fmtNum(totalNeeded, totalNeeded < 10 ? 3 : 0)} {quoteSym}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={
              pending ||
              !configured ||
              !name.trim() ||
              !symbol.trim() ||
              insufficientQuote ||
              invalidRecipient
            }
            onClick={handleLaunch}
            className={`mt-4 flex h-12 w-full items-center justify-center rounded-xl text-[13px] font-semibold transition ${
              insufficientQuote || invalidRecipient
                ? "cursor-not-allowed bg-dangerSoft text-dangerText"
                : pending || !configured || !name.trim() || !symbol.trim()
                  ? "cursor-not-allowed bg-elevated text-fgMuted"
                  : "bg-cta text-ctaFg hover:bg-ctaHover"
            }`}
          >
            {pending
              ? "Deploying on TEIZA NEXA…"
              : invalidRecipient
                ? "Invalid fee recipient address"
                : insufficientQuote
                  ? `Insufficient ${quoteSym} (${fmtNum(quoteBal, quoteBal < 10 ? 3 : 0)})`
                  : launchMode === "V3"
                    ? `Deploy ${quoteSym} Instant Pool (V3)`
                    : `Launch ${symbol.trim() || "Token"} / ${quoteSym}`}
          </button>
        </aside>
      </div>

      {/* Recent Launches Strip */}
      {launches.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight text-fg">Recent launches</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {launches.map((item) => (
              <button
                key={item.token}
                type="button"
                onClick={() => onSelectToken(item)}
                className="rounded-2xl bg-surface p-4 text-left transition hover:bg-rowHover"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <LaunchTokenLogo
                      symbol={item.symbol}
                      address={item.token}
                      image={item.meta.image}
                      size={36}
                      className="rounded-lg"
                    />
                    <div>
                      <div className="text-[13px] font-semibold text-fg">{item.name}</div>
                      <div className="text-[11px] text-fgMuted">
                        {item.symbol} / {item.quoteSymbol}
                        {item.complianceGated ? " · SSDID" : ""}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-accentText tabular-nums">
                    {item.graduated ? "Locked" : `${item.progressPct.toFixed(1)}%`}
                  </span>
                </div>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-inset">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${Math.max(3, item.progressPct)}%` }}
                  />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
