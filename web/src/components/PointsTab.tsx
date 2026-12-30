"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Copy, ExternalLink, Flame, Link2, ShieldCheck } from "lucide-react";
import { isAddress } from "viem";
import { shortAddr } from "@/lib/format";
import { FAUCET_COOLDOWN_SECONDS, type LiveLaunchItem } from "@/lib/onchain";
import {
  computeUserTier,
  todayIsoDate,
  type SwiezUserState,
} from "@/lib/store";
import { TEIZA_NEXA_DEVNET, type LeaderboardEntry, type TokenSymbol } from "@/lib/teiza";
import type { AppTab } from "./CommandPalette";

interface UserActivity {
  address: string;
  swapsCount: number;
  swapPointsEarned: number;
  checkInsCount: number;
  faucetClaims: number;
  launchpadTrades: number;
  tokensLaunched: number;
}

interface PointsTabProps {
  address: string | null;
  onTeizaChain: boolean;
  userState: SwiezUserState;
  launches?: LiveLaunchItem[];
  pendingReferrer?: string;
  txPending?: boolean;
  onCheckIn: () => void;
  onBindReferral: (referrer: string) => void;
  onCopyReferral: () => void;
  onClaimFaucet?: () => void;
  onSelectTab?: (tab: AppTab) => void;
  onSelectSwapPair?: (tokenIn: TokenSymbol, tokenOut: TokenSymbol) => void;
  onOpenWallet?: () => void;
  onSwitchToTeiza?: () => void;
}

const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const DAILY_SWAP_CAP = 500;

export function PointsTab({
  address,
  onTeizaChain,
  userState,
  launches = [],
  pendingReferrer = "",
  txPending = false,
  onCheckIn,
  onBindReferral,
  onCopyReferral,
  onClaimFaucet,
  onSelectTab,
  onSelectSwapPair,
  onOpenWallet,
  onSwitchToTeiza,
}: PointsTabProps) {
  const [copied, setCopied] = useState(false);
  const [refInput, setRefInput] = useState(pendingReferrer);
  const [liveBoard, setLiveBoard] = useState<LeaderboardEntry[] | null>(null);
  const [liveMeta, setLiveMeta] = useState<{
    wallets: number;
    swaps: number;
    checkIns: number;
    referralActivations: number;
  } | null>(null);
  const [onChainUser, setOnChainUser] = useState<UserActivity | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    if (pendingReferrer) setRefInput(pendingReferrer);
  }, [pendingReferrer]);

  useEffect(() => {
    const qs = address ? `?address=${encodeURIComponent(address)}` : "";
    fetch(`/api/leaderboard${qs}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j?.ok && Array.isArray(j.entries)) {
          setLiveBoard(j.entries as LeaderboardEntry[]);
          setLiveMeta({
            wallets: Number(j.onChainWallets ?? 0),
            swaps: Number(j.eventsScanned?.swaps ?? 0),
            checkIns: Number(j.eventsScanned?.checkIns ?? 0),
            referralActivations: Number(j.eventsScanned?.referralActivations ?? 0),
          });
          setOnChainUser(j.userActivity ?? null);
        }
      })
      .catch(() => {});
  }, [address, userState.points, userState.swapsCount]);

  const faucetCooldownRemaining =
    userState.faucetLastClaimAt > 0
      ? Math.max(0, userState.faucetLastClaimAt + FAUCET_COOLDOWN_SECONDS - nowSec)
      : 0;
  const hasFaucetCooldown = faucetCooldownRemaining > 0;

  useEffect(() => {
    if (!hasFaucetCooldown) return;
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, [hasFaucetCooldown]);

  const tier = computeUserTier(userState.points);
  const todayDayNum = Math.floor(Date.now() / 86_400_000);
  const checkedInToday =
    userState.lastCheckInDay > 0
      ? userState.lastCheckInDay >= todayDayNum
      : userState.lastCheckInDate === todayIsoDate();

  const dailySwapCapPct = Math.min(100, Math.round((userState.dailySwapPointsToday / DAILY_SWAP_CAP) * 100));

  const vaultPositionsList = Object.values(userState.vaultPositions);
  const hasVaultDeposit = vaultPositionsList.length > 0;
  const anyVaultDrawEligible = vaultPositionsList.some((v) => v.isDrawEligible === true);

  const hasQualifyingSwap =
    (onChainUser?.swapsCount ?? 0) > 0 ||
    (onChainUser?.swapPointsEarned ?? 0) > 0 ||
    userState.dailySwapPointsToday > 0 ||
    userState.referralActivated;

  const hasLaunchpadActivity =
    (onChainUser?.launchpadTrades ?? 0) > 0 ||
    (onChainUser?.tokensLaunched ?? 0) > 0 ||
    Boolean(address && launches.some((l) => l.creator.toLowerCase() === address.toLowerCase()));

  const quests = useMemo(
    () => [
      {
        id: "gas",
        title: "Connect & Get TTT Gas",
        subtitle: "Add TEIZA NEXA Devnet (36854461) and hold native TTT",
        badge: userState.nativeBalanceTtt > 0 ? `${userState.nativeBalanceTtt.toFixed(3)} TTT` : "Gas",
        done: Boolean(onTeizaChain && userState.nativeBalanceTtt > 0),
        ctaLabel: !address ? "Connect" : !onTeizaChain ? "Switch Network" : "Get TTT",
        ctaHref: address && onTeizaChain ? TEIZA_NEXA_DEVNET.faucetDocsUrl : undefined,
        onAction: !address ? onOpenWallet : !onTeizaChain ? onSwitchToTeiza : undefined,
      },
      {
        id: "faucet",
        title: "Claim Devnet Test Pack",
        subtitle: "Mints USDC, USDT, SUKUK, XAUm + SSDID verification",
        badge: hasFaucetCooldown
          ? `Cooldown ${Math.ceil(faucetCooldownRemaining / 60)}m`
          : "Devnet",
        done: userState.faucetLastClaimAt > 0 || (onChainUser?.faucetClaims ?? 0) > 0,
        ctaLabel: hasFaucetCooldown ? "Cooldown" : "Claim Faucet",
        ctaDisabled: hasFaucetCooldown || txPending,
        onAction: onClaimFaucet,
      },
      {
        id: "checkin",
        title: "Daily On-Chain Check-In",
        subtitle: "Recorded directly on SwiezPioneer.checkIn()",
        badge: "+150 PTS / day",
        done: checkedInToday,
        ctaLabel: "Check In",
        ctaDisabled: txPending,
        onAction: onCheckIn,
      },
      {
        id: "swap",
        title: "Complete a Qualifying Swap",
        subtitle: "Fee-paying swap via SwiezRouter (min 0.05 TTT, 10 MYRC, or 2 USDC)",
        badge: "Up to +500 / day",
        done: hasQualifyingSwap,
        ctaLabel: "Swap USDC → MYRC",
        onAction: onSelectSwapPair
          ? () => onSelectSwapPair("USDC", "MYRC")
          : onSelectTab
            ? () => onSelectTab("trade")
            : undefined,
      },
      {
        id: "vault",
        title: "Deposit in a No-Loss Prize Vault",
        subtitle: "1:1 principal protected with 24h weighted TWAB hold",
        badge: hasVaultDeposit ? (anyVaultDrawEligible ? "Draw Eligible" : "24h Hold Active") : "Prize Tickets",
        done: hasVaultDeposit,
        ctaLabel: "Open Vaults",
        onAction: onSelectTab ? () => onSelectTab("vaults") : undefined,
      },
      {
        id: "launchpad",
        title: "Trade or Launch on Launchpad V2.10",
        subtitle: "Buy/sell on a bonding curve or launch a new token",
        badge: "Launchpad Wars",
        done: hasLaunchpadActivity,
        ctaLabel: "Open Launchpad",
        onAction: onSelectTab ? () => onSelectTab("launch") : undefined,
      },
      {
        id: "referral",
        title: "Activate 1 On-Chain Referral",
        subtitle: "Bonus triggers only after your invitee completes a qualifying swap",
        badge: "+200 PTS",
        done: userState.referralsCount > 0,
        ctaLabel: "Copy Invite",
        onAction: onCopyReferral,
      },
    ],
    [
      address,
      anyVaultDrawEligible,
      checkedInToday,
      faucetCooldownRemaining,
      hasFaucetCooldown,
      hasLaunchpadActivity,
      hasQualifyingSwap,
      hasVaultDeposit,
      onChainUser?.faucetClaims,
      onCheckIn,
      onClaimFaucet,
      onCopyReferral,
      onOpenWallet,
      onSelectSwapPair,
      onSelectTab,
      onSwitchToTeiza,
      onTeizaChain,
      txPending,
      userState.faucetLastClaimAt,
      userState.nativeBalanceTtt,
      userState.referralsCount,
    ]
  );

  const completedCount = quests.filter((q) => q.done).length;
  const progressPct = Math.round((completedCount / quests.length) * 100);

  const mergedBoard = useMemo(() => {
    const userFullLower = address ? address.toLowerCase() : null;
    const userShortLower = address ? shortAddr(address).toLowerCase() : null;
    const userLabel = address ? `${shortAddr(address)} (You)` : "You (Disconnected)";
    const source = liveBoard ?? [];
    let matchedUser = false;
    const mapped = source.map((r) => {
      const isMatch = Boolean(
        userFullLower &&
          (r.fullAddress
            ? r.fullAddress.toLowerCase() === userFullLower
            : r.address.toLowerCase() === userShortLower)
      );
      if (isMatch) {
        matchedUser = true;
        return {
          ...r,
          address: userLabel,
          points: Math.max(r.points, userState.points),
          streakDays: Math.max(r.streakDays, userState.streakDays),
          referralsCount: Math.max(r.referralsCount ?? 0, userState.referralsCount),
          verifiedTrader: Boolean(r.verifiedTrader || hasQualifyingSwap),
          isUser: true,
        };
      }
      return { ...r, isUser: false };
    });
    const all =
      matchedUser || !address
        ? mapped
        : [
            ...mapped,
            {
              rank: 0,
              address: userLabel,
              fullAddress: address,
              tier,
              streakDays: userState.streakDays,
              referralsCount: userState.referralsCount,
              swapPoints: onChainUser?.swapPointsEarned ?? userState.dailySwapPointsToday,
              verifiedTrader: hasQualifyingSwap,
              volumeUsd: userState.totalVolumeUsd,
              points: userState.points,
              isUser: true,
            },
          ];
    return all
      .sort(
        (a, b) =>
          b.points - a.points ||
          (b.swapPoints ?? 0) - (a.swapPoints ?? 0) ||
          b.streakDays - a.streakDays
      )
      .map((r, i) => ({ ...r, rank: i + 1 }));
  }, [
    address,
    hasQualifyingSwap,
    liveBoard,
    onChainUser?.swapPointsEarned,
    tier,
    userState.dailySwapPointsToday,
    userState.points,
    userState.referralsCount,
    userState.streakDays,
    userState.totalVolumeUsd,
  ]);

  const userRank = mergedBoard.find((r) => r.isUser)?.rank ?? null;

  const trimmedRef = refInput.trim();
  const isValidAddr = isAddress(trimmedRef);
  const isSelfRef = Boolean(address && trimmedRef.toLowerCase() === address.toLowerCase());
  const isZeroRef = trimmedRef.toLowerCase() === ZERO_ADDR;
  const canBindRef = isValidAddr && !isSelfRef && !isZeroRef && !txPending;

  const inviteUrl = address
    ? typeof window !== "undefined"
      ? `${window.location.origin}/?ref=${address}`
      : `https://swiez.teiza/?ref=${address}`
    : "";

  const shareOnXUrl = inviteUrl
    ? `https://x.com/intent/tweet?text=${encodeURIComponent(
        `Farming Season 0 Pioneer on Swiez (TEIZA NEXA Devnet). Zero-Riba No-Loss Prize Vaults, StableSwap A=50 FX, and Launchpad V2.10.\n\nJoin via my on-chain invite link:\n${inviteUrl}`
      )}`
    : "";

  function handleCopy() {
    onCopyReferral();
    if (address) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Season 0 Pioneer</h1>
        <p className="text-[13px] text-fgSecondary">
          Anti-Sybil on-chain quests, daily streaks, and referral rewards verified directly on SwiezPioneer and SwiezRouter.
        </p>
      </div>

      {/* User Overview Card + On-Chain Referral Card */}
      <div className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
        <div className="rounded-2xl bg-surface p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs text-fgMuted">On-Chain Pioneer Points</div>
              <div className="mt-1 text-4xl font-semibold tracking-tight text-fg tabular-nums sm:text-5xl">
                {userState.points.toLocaleString()}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-accentSoft px-3 py-1 text-xs font-semibold text-accentText">
                  {tier} Tier
                </span>
                <span className="rounded-full bg-inset px-3 py-1 text-xs font-medium text-fg tabular-nums">
                  {userRank ? `Rank #${userRank}` : "Unranked"}
                </span>
                <span className="rounded-full bg-inset px-3 py-1 text-xs font-medium text-fg">
                  {onTeizaChain ? "TEIZA NEXA Verified" : "Switch to NEXA"}
                </span>
                {userState.ssdidVerified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-successSoft px-3 py-1 text-xs font-medium text-successText">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    SSDID
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onCheckIn}
              disabled={checkedInToday || txPending}
              className={`inline-flex h-11 items-center gap-2 rounded-xl px-5 text-xs font-semibold transition ${
                checkedInToday || txPending
                  ? "cursor-default bg-inset text-fgMuted"
                  : "bg-cta text-ctaFg hover:bg-ctaHover"
              }`}
            >
              <Flame className="h-4 w-4" />
              {txPending
                ? "Confirming…"
                : checkedInToday
                  ? "Checked In Today"
                  : "Daily Check-In (+150 PTS)"}
            </button>
          </div>

          <div className="mt-6 grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-inset p-3.5">
              <div className="text-[11px] text-fgMuted">Active Streak</div>
              <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                {userState.streakDays} {userState.streakDays === 1 ? "day" : "days"}
              </div>
            </div>
            <div className="rounded-xl bg-inset p-3.5">
              <div className="text-[11px] text-fgMuted">Verified Swaps</div>
              <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                {onChainUser?.swapsCount ?? userState.swapsCount}
              </div>
            </div>
            <div className="rounded-xl bg-inset p-3.5">
              <div className="text-[11px] text-fgMuted">Activated Referrals</div>
              <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                {userState.referralsCount}
              </div>
            </div>
          </div>

          {/* Daily Swap Cap Meter */}
          <div className="mt-4 rounded-xl bg-inset p-3.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-fgSecondary">Daily Swap Cap</span>
              <span className="font-semibold text-fg tabular-nums">
                {userState.dailySwapPointsToday} / {DAILY_SWAP_CAP} PTS
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full bg-accent transition-all duration-300"
                style={{ width: `${dailySwapCapPct}%` }}
              />
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-fgMuted">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>
                Min qualifying swap: 0.05 TTT, 10 MYRC, or 2 USDC · Zero-fee LP/vault wash deposits earn 0 PTS · 24h weighted vault hold
              </span>
            </div>
          </div>

          <div className="mt-4 grid gap-2 text-[11px] text-fgSecondary sm:grid-cols-3">
            <div className="rounded-lg bg-inset px-3 py-2">Daily Check-In: +150 PTS / day</div>
            <div className="rounded-lg bg-inset px-3 py-2">Fee-Paying Swaps: up to +500 PTS / day (strict volume-gated)</div>
            <div className="rounded-lg bg-inset px-3 py-2">Referral (+200 PTS): activates on invitee&apos;s first qualifying swap</div>
          </div>
        </div>

        {/* Hardened On-Chain Referral Card */}
        <div className="flex flex-col justify-between rounded-2xl bg-surface p-6">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-fg">On-Chain Referrals</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              Share your wallet invite link. You earn +200 PTS on-chain only after your invitee completes a qualifying fee-paying swap on SwiezRouter.
            </p>
          </div>

          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-between rounded-xl bg-inset px-4 py-3">
              <span className="text-xs text-fgMuted">Your Invite</span>
              <span className="font-mono text-xs font-semibold text-fg">
                {address ? shortAddr(address) : "Connect wallet"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-cta px-3 text-xs font-semibold text-ctaFg transition hover:bg-ctaHover"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied" : "Copy Invite Link"}</span>
              </button>

              {address ? (
                <a
                  href={shareOnXUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-elevated px-3 text-xs font-semibold text-fg transition hover:bg-rowHover"
                >
                  <span>Share on X</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => (onOpenWallet ? onOpenWallet() : onCopyReferral())}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-elevated px-3 text-xs font-semibold text-fg transition hover:bg-rowHover"
                >
                  <span>Share on X</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {userState.referrer ? (
              <div className="rounded-xl bg-inset px-3.5 py-2.5 text-[11px]">
                <span className="text-fgMuted">Bound referrer: </span>
                <span className="font-mono font-medium text-fg">{shortAddr(userState.referrer)}</span>
                <span
                  className={`ml-2 ${
                    userState.referralActivated ? "text-successText" : "text-fgMuted"
                  }`}
                >
                  {userState.referralActivated ? "Activated" : "Pending qualifying swap"}
                </span>
              </div>
            ) : (
              <div className="space-y-2 rounded-xl bg-inset p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-fgMuted">
                  <Link2 className="h-3 w-3" />
                  <span>Bind Referrer On-Chain</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={refInput}
                    onChange={(e) => setRefInput(e.target.value)}
                    placeholder="0x referrer address…"
                    className="h-9 min-w-0 flex-1 rounded-lg bg-surface px-2.5 font-mono text-[11px] text-fg placeholder:text-fgMuted focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!canBindRef}
                    onClick={() => onBindReferral(trimmedRef)}
                    className={`h-9 shrink-0 rounded-lg px-3 text-[11px] font-semibold transition ${
                      canBindRef
                        ? "bg-elevated text-fg hover:bg-cta hover:text-ctaFg"
                        : "cursor-not-allowed bg-surface text-fgMuted"
                    }`}
                  >
                    Bind
                  </button>
                </div>
                {(isSelfRef || isZeroRef) && (
                  <p className="text-[11px] text-dangerText">
                    {isSelfRef
                      ? "You cannot refer your own wallet address."
                      : "Zero address cannot be bound as a referrer."}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Season 0 to Mainnet Carryover */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-surface p-5">
          <div className="text-[11px] font-medium text-fgMuted">Top 100 Pioneers</div>
          <div className="mt-1 text-[15px] font-semibold text-fg">4x Mainnet Genesis LP Boost</div>
          <p className="mt-1 text-[11px] text-fgSecondary">
            Permanent Genesis LP boost plus priority Launchpad creator whitelist.
          </p>
        </div>
        <div className="rounded-2xl bg-surface p-5">
          <div className="text-[11px] font-medium text-fgMuted">Top 500 Pioneers</div>
          <div className="mt-1 text-[15px] font-semibold text-fg">2x Mainnet Genesis LP Boost</div>
          <p className="mt-1 text-[11px] text-fgSecondary">
            Elevated Season 1 points multiplier across MYRC/USDC and core pools.
          </p>
        </div>
        <div className="rounded-2xl bg-surface p-5">
          <div className="text-[11px] font-medium text-fgMuted">Active Pioneer</div>
          <div className="mt-1 text-[15px] font-semibold text-fg">Season 1 Eligible</div>
          <p className="mt-1 text-[11px] text-fgSecondary">
            5d streak + 1 qualifying swap + 1 vault deposit unlocks mainnet carryover.
          </p>
        </div>
      </div>

      {/* Season 0 On-Chain Quest Checklist */}
      <div className="rounded-2xl bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-fg">
              Season 0 On-Chain Quest Checklist
            </h2>
            <p className="mt-0.5 text-xs text-fgMuted">
              {completedCount} of {quests.length} verified on-chain
            </p>
          </div>
          <span className="text-xs font-semibold text-accentText tabular-nums">{progressPct}%</span>
        </div>

        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-inset">
          <div
            className="h-full rounded-full bg-accent transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="mt-4 grid gap-2.5 md:grid-cols-2">
          {quests.map((q) => (
            <div
              key={q.id}
              className="flex items-center justify-between gap-3 rounded-xl bg-inset px-4 py-3.5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                    q.done ? "bg-successSoft text-successText" : "bg-elevated text-fgMuted"
                  }`}
                >
                  {q.done ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-fgMuted" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-fg">{q.title}</div>
                  <div className="text-[11px] text-fgMuted">{q.subtitle}</div>
                </div>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <span
                  className={`text-[10px] font-medium ${
                    q.done ? "text-successText" : "text-fgSecondary"
                  }`}
                >
                  {q.badge}
                </span>
                {!q.done &&
                  (q.ctaHref ? (
                    <a
                      href={q.ctaHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-elevated px-2.5 text-[11px] font-semibold text-fg transition hover:bg-cta hover:text-ctaFg"
                    >
                      <span>{q.ctaLabel}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : q.onAction ? (
                    <button
                      type="button"
                      disabled={q.ctaDisabled}
                      onClick={q.onAction}
                      className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition ${
                        q.ctaDisabled
                          ? "cursor-default bg-surface text-fgMuted"
                          : "bg-elevated text-fg hover:bg-cta hover:text-ctaFg"
                      }`}
                    >
                      <span>{q.ctaLabel}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  ) : null)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Anti-Sybil Leaderboard Table */}
      <div className="rounded-2xl bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold tracking-tight text-fg">
            Season 0 Leaderboard
          </h2>
          <span className="text-xs text-fgMuted tabular-nums">
            {liveMeta
              ? `Indexed live · ${liveMeta.swaps} swaps · ${liveMeta.checkIns} check-ins · ${liveMeta.referralActivations} refs`
              : "Loading live index…"}
          </span>
        </div>

        {mergedBoard.length === 0 ? (
          <div className="mt-4 rounded-xl bg-inset px-4 py-8 text-center text-xs text-fgMuted">
            No on-chain Pioneer activity indexed yet in the recent lookback window. Check in and swap today to claim Rank #1.
          </div>
        ) : (
          <div className="mt-4 space-y-1.5">
            <div className="grid grid-cols-[44px_1fr_auto] gap-3 px-4 py-2 text-[11px] font-medium text-fgMuted sm:grid-cols-[52px_1.6fr_0.75fr_0.55fr_0.5fr_0.8fr]">
              <span>Rank</span>
              <span>Wallet</span>
              <span className="hidden sm:block">Tier</span>
              <span className="hidden text-right sm:block">Streak</span>
              <span className="hidden text-right sm:block">Refs</span>
              <span className="text-right">Points</span>
            </div>

            {mergedBoard.map((row) => (
              <div
                key={`${row.fullAddress ?? row.address}-${row.rank}`}
                className={`grid grid-cols-[44px_1fr_auto] items-center gap-3 rounded-xl px-4 py-3 text-[13px] sm:grid-cols-[52px_1.6fr_0.75fr_0.55fr_0.5fr_0.8fr] ${
                  row.isUser ? "bg-accentSoft" : "bg-row"
                }`}
              >
                <span className="font-semibold text-fg tabular-nums">#{row.rank}</span>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className={`truncate font-medium ${row.isUser ? "text-accentText" : "text-fg"}`}>
                    {row.address}
                  </span>
                  {row.verifiedTrader ? (
                    <span className="shrink-0 rounded-full bg-successSoft px-2 py-0.5 text-[10px] font-medium text-successText">
                      Verified
                    </span>
                  ) : row.points > 0 ? (
                    <span className="shrink-0 rounded-full bg-inset px-2 py-0.5 text-[10px] font-medium text-fgMuted">
                      Check-in only
                    </span>
                  ) : null}
                </div>
                <span className="hidden text-xs text-fgSecondary sm:block">{row.tier}</span>
                <span className="hidden text-right text-xs text-fgSecondary tabular-nums sm:block">
                  {row.streakDays}d
                </span>
                <span className="hidden text-right text-xs text-fgSecondary tabular-nums sm:block">
                  {row.referralsCount ?? 0}
                </span>
                <span
                  className={`text-right font-semibold tabular-nums ${
                    row.isUser ? "text-accentText" : "text-fg"
                  }`}
                >
                  {row.points.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
