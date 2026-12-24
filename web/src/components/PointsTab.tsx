"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Flame, Link2 } from "lucide-react";
import { isAddress } from "viem";
import { fmtCompactUsd, shortAddr } from "@/lib/format";
import {
  computeUserMultiplier,
  computeUserTier,
  todayIsoDate,
  type ProcureXUserState,
} from "@/lib/store";
import { type LeaderboardEntry } from "@/lib/teiza";

interface PointsTabProps {
  address: string | null;
  onTeizaChain: boolean;
  userState: ProcureXUserState;
  pendingReferrer?: string;
  txPending?: boolean;
  onCheckIn: () => void;
  onBindReferral: (referrer: string) => void;
  onCopyReferral: () => void;
}

export function PointsTab({
  address,
  onTeizaChain,
  userState,
  pendingReferrer = "",
  txPending = false,
  onCheckIn,
  onBindReferral,
  onCopyReferral,
}: PointsTabProps) {
  const [copied, setCopied] = useState(false);
  const [refInput, setRefInput] = useState(pendingReferrer);
  const [liveBoard, setLiveBoard] = useState<LeaderboardEntry[] | null>(null);
  const [liveMeta, setLiveMeta] = useState<{ wallets: number; swaps: number; checkIns: number } | null>(null);

  useEffect(() => {
    if (pendingReferrer) setRefInput(pendingReferrer);
  }, [pendingReferrer]);

  useEffect(() => {
    fetch("/api/leaderboard", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j?.ok && Array.isArray(j.entries)) {
          setLiveBoard(j.entries as LeaderboardEntry[]);
          setLiveMeta({
            wallets: Number(j.onChainWallets ?? 0),
            swaps: Number(j.eventsScanned?.swaps ?? 0),
            checkIns: Number(j.eventsScanned?.checkIns ?? 0),
          });
        }
      })
      .catch(() => {});
  }, []);

  const multiplier = computeUserMultiplier(userState, onTeizaChain);
  const tier = computeUserTier(userState.points);
  const todayDayNum = Math.floor(Date.now() / 86_400_000);
  const checkedInToday =
    userState.lastCheckInDay > 0
      ? userState.lastCheckInDay >= todayDayNum
      : userState.lastCheckInDate === todayIsoDate();

  const quests = useMemo(
    () => [
      {
        id: "chain",
        title: "Connect wallet on TEIZA NEXA Devnet",
        subtitle: "Add Chain ID 36854461 to sign on-chain actions",
        tag: "Onboarding",
        done: onTeizaChain,
      },
      {
        id: "faucet",
        title: "Claim Devnet Test Token Pack",
        subtitle: "USDC, USDT, TEIZA, SUKUK, XAUm + SSDID verified",
        tag: "Devnet",
        done: userState.faucetClaimed,
      },
      {
        id: "checkin",
        title: "Daily on-chain streak check-in",
        subtitle: "Recorded on ProcureXPioneer.checkIn()",
        tag: "+150 PTS / day",
        done: checkedInToday,
      },
      {
        id: "swap",
        title: "Execute a swap via ProcureXRouter",
        subtitle: "Router-gated points up to +500 PTS per day",
        tag: "Up to +500 / day",
        done: userState.swapsCount > 0,
      },
      {
        id: "lp",
        title: "Provide liquidity to any pool",
        subtitle: "Track live shares and LP position on-chain",
        tag: "Active LP",
        done: Object.keys(userState.lpPositions).length > 0,
      },
      {
        id: "vault",
        title: "Deposit into a No-Loss Prize Vault",
        subtitle: "1:1 principal protected with weekly prize tickets",
        tag: "Prize Tickets",
        done: Object.keys(userState.vaultPositions).length > 0,
      },
    ],
    [onTeizaChain, userState, checkedInToday]
  );

  const completedCount = quests.filter((q) => q.done).length;
  const progressPct = Math.round((completedCount / quests.length) * 100);

  const mergedBoard = useMemo(() => {
    const userShort = address ? shortAddr(address).toLowerCase() : null;
    const userLabel = address ? `${shortAddr(address)} (You)` : "You (Disconnected)";
    const source = liveBoard ?? [];
    let matchedUser = false;
    const mapped = source.map((r) => {
      const isMatch = Boolean(userShort && r.address.toLowerCase() === userShort);
      if (isMatch) {
        matchedUser = true;
        return {
          ...r,
          address: userLabel,
          points: Math.max(r.points, userState.points),
          streakDays: Math.max(r.streakDays, userState.streakDays),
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
              tier,
              streakDays: userState.streakDays,
              volumeUsd: userState.totalVolumeUsd,
              points: userState.points,
              isUser: true,
            },
          ];
    return all
      .sort((a, b) => b.points - a.points)
      .map((r, i) => ({ ...r, rank: i + 1 }));
  }, [address, tier, userState.points, userState.streakDays, userState.totalVolumeUsd, liveBoard]);

  const userRank = mergedBoard.find((r) => r.isUser)?.rank ?? null;
  const validRefInput = isAddress(refInput.trim());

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
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Pioneer Season 1</h1>
        <p className="text-[13px] text-fgSecondary">
          All points, streaks, and referral bindings are verified directly on ProcureXPioneer.
        </p>
      </div>

      {/* User Overview Card */}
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
                <span className="rounded-full bg-inset px-3 py-1 text-xs font-medium text-fg tabular-nums">
                  {multiplier.toFixed(2)}× Activity Score
                </span>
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
              <div className="text-[11px] text-fgMuted">Session Swap Vol</div>
              <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                {fmtCompactUsd(userState.totalVolumeUsd)}
              </div>
            </div>
            <div className="rounded-xl bg-inset p-3.5">
              <div className="text-[11px] text-fgMuted">Activated Referrals</div>
              <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                {userState.referralsCount}
              </div>
            </div>
          </div>

          <div className="mt-4 grid gap-2 text-[11px] text-fgSecondary sm:grid-cols-3">
            <div className="rounded-lg bg-inset px-3 py-2">Check-In: +150 PTS / day</div>
            <div className="rounded-lg bg-inset px-3 py-2">Router Swaps: up to +500 PTS / day</div>
            <div className="rounded-lg bg-inset px-3 py-2">Referral Activation: +200 PTS</div>
          </div>
        </div>

        {/* Real On-Chain Referral Card */}
        <div className="flex flex-col justify-between rounded-2xl bg-surface p-6">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-fg">On-Chain Referrals</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              Share your wallet invite link. Your referrer receives +200 PTS automatically on-chain
              when you complete your first check-in or swap.
            </p>
          </div>

          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-between rounded-xl bg-inset px-4 py-3">
              <span className="text-xs text-fgMuted">Your Invite</span>
              <span className="font-mono text-xs font-semibold text-fg">
                {address ? shortAddr(address) : "Connect wallet"}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-cta text-xs font-semibold text-ctaFg transition hover:bg-ctaHover"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Referral Link Copied" : "Copy Invite Link"}
            </button>

            {userState.referrer ? (
              <div className="rounded-xl bg-inset px-3.5 py-2.5 text-[11px]">
                <span className="text-fgMuted">Bound referrer: </span>
                <span className="font-mono font-medium text-fg">{shortAddr(userState.referrer)}</span>
                <span className="ml-2 text-successText">
                  {userState.referralActivated ? "Activated" : "Pending first action"}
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
                    disabled={!validRefInput || txPending}
                    onClick={() => onBindReferral(refInput)}
                    className={`h-9 shrink-0 rounded-lg px-3 text-[11px] font-semibold transition ${
                      validRefInput && !txPending
                        ? "bg-elevated text-fg hover:bg-cta hover:text-ctaFg"
                        : "cursor-not-allowed bg-surface text-fgMuted"
                    }`}
                  >
                    Bind
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* On-Chain Onboarding Checklist */}
      <div className="rounded-2xl bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-fg">On-Chain Checklist</h2>
            <p className="mt-0.5 text-xs text-fgMuted">
              {completedCount} of {quests.length} completed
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
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                    q.done ? "bg-accent text-accentFg" : "bg-elevated text-fgMuted"
                  }`}
                >
                  {q.done ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-fgMuted" />
                  )}
                </span>
                <div>
                  <div className="text-[13px] font-medium text-fg">{q.title}</div>
                  <div className="text-[11px] text-fgMuted">{q.subtitle}</div>
                </div>
              </div>
              <span className="shrink-0 text-[11px] font-medium text-fgSecondary">{q.tag}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Leaderboard Table */}
      <div className="rounded-2xl bg-surface p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold tracking-tight text-fg">
            Season 1 Leaderboard
          </h2>
          <span className="text-xs text-fgMuted tabular-nums">
            {liveMeta
              ? `Indexed live · ${liveMeta.swaps} swaps · ${liveMeta.checkIns} check-ins`
              : "Loading live index…"}
          </span>
        </div>

        {mergedBoard.length === 0 ? (
          <div className="mt-4 rounded-xl bg-inset px-4 py-8 text-center text-xs text-fgMuted">
            No on-chain Pioneer check-ins indexed yet in the recent lookback window. Check in today to claim Rank #1.
          </div>
        ) : (
          <div className="mt-4 space-y-1.5">
            <div className="grid grid-cols-[52px_1fr_auto] gap-3 px-4 py-2 text-[11px] font-medium text-fgMuted sm:grid-cols-[56px_1.5fr_0.8fr_0.7fr_0.9fr]">
              <span>Rank</span>
              <span>Wallet</span>
              <span className="hidden sm:block">Tier</span>
              <span className="hidden text-right sm:block">Streak</span>
              <span className="text-right">Points</span>
            </div>

            {mergedBoard.map((row) => (
              <div
                key={`${row.address}-${row.rank}`}
                className={`grid grid-cols-[52px_1fr_auto] items-center gap-3 rounded-xl px-4 py-3 text-[13px] sm:grid-cols-[56px_1.5fr_0.8fr_0.7fr_0.9fr] ${
                  row.isUser ? "bg-accentSoft" : "bg-row"
                }`}
              >
                <span className="font-semibold text-fg tabular-nums">#{row.rank}</span>
                <span className={`truncate font-medium ${row.isUser ? "text-accentText" : "text-fg"}`}>
                  {row.address}
                </span>
                <span className="hidden text-xs text-fgSecondary sm:block">{row.tier}</span>
                <span className="hidden text-right text-xs text-fgSecondary tabular-nums sm:block">
                  {row.streakDays}d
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
