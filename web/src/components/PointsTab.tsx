"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Flame } from "lucide-react";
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
  onCheckIn: () => void;
  onCopyReferral: () => void;
}

export function PointsTab({
  address,
  onTeizaChain,
  userState,
  onCheckIn,
  onCopyReferral,
}: PointsTabProps) {
  const [copied, setCopied] = useState(false);
  const [liveBoard, setLiveBoard] = useState<LeaderboardEntry[] | null>(null);
  const [liveMeta, setLiveMeta] = useState<{ wallets: number; swaps: number; checkIns: number } | null>(null);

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
  const checkedInToday = userState.lastCheckInDate === todayIsoDate();

  const quests = useMemo(
    () => [
      {
        id: "chain",
        title: "Switch wallet to TEIZA NEXA Devnet",
        subtitle: "Add Chain ID 36854461 and unlock +0.5× multiplier",
        reward: 300,
        done: onTeizaChain,
      },
      {
        id: "faucet",
        title: "Claim Devnet Test Token Pack",
        subtitle: "Receive MYRC, USDC, TEIZA, SUKUK, and XAUm",
        reward: 200,
        done: userState.faucetClaimed,
      },
      {
        id: "swap",
        title: "Execute your first FX swap",
        subtitle: "Trade any pair on ProcureX with <3s finality",
        reward: 400,
        done: userState.swapsCount > 0,
      },
      {
        id: "lp",
        title: "Provide liquidity to any pool",
        subtitle: "Earn real swap fees and unlock +0.75× multiplier",
        reward: 750,
        done: Object.keys(userState.lpPositions).length > 0,
      },
      {
        id: "vault",
        title: "Deposit into a No-Loss Prize Vault",
        subtitle: "Protect principal while earning weekly prize tickets",
        reward: 600,
        done: Object.keys(userState.vaultPositions).length > 0,
      },
    ],
    [onTeizaChain, userState]
  );

  const completedCount = quests.filter((q) => q.done).length;
  const progressPct = Math.round((completedCount / quests.length) * 100);

  const mergedBoard = useMemo(() => {
    const userShort = address ? shortAddr(address).toLowerCase() : null;
    const userLabel = address ? `${shortAddr(address)} (You)` : "You (Guest)";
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
    const all = matchedUser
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

  const userRank = mergedBoard.find((r) => r.isUser)?.rank ?? 1;

  function handleCopy() {
    onCopyReferral();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Pioneer Season 1</h1>
        <p className="text-[13px] text-fgSecondary">
          Early TEIZA NEXA activity builds your Genesis score, fee-share multiplier, and Season 1 rank.
        </p>
      </div>

      {/* User Overview Card */}
      <div className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
        <div className="rounded-2xl bg-surface p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs text-fgMuted">Total Pioneer Points</div>
              <div className="mt-1 text-4xl font-semibold tracking-tight text-fg tabular-nums sm:text-5xl">
                {userState.points.toLocaleString()}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-accentSoft px-3 py-1 text-xs font-semibold text-accentText">
                  {tier} Tier
                </span>
                <span className="rounded-full bg-inset px-3 py-1 text-xs font-medium text-fg tabular-nums">
                  Rank #{userRank}
                </span>
                <span className="rounded-full bg-inset px-3 py-1 text-xs font-medium text-fg tabular-nums">
                  {multiplier.toFixed(2)}× Multiplier
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onCheckIn}
              disabled={checkedInToday}
              className={`inline-flex h-11 items-center gap-2 rounded-xl px-5 text-xs font-semibold transition ${
                checkedInToday
                  ? "cursor-default bg-inset text-fgMuted"
                  : "bg-accent text-accentFg hover:bg-accentHover"
              }`}
            >
              <Flame className="h-4 w-4" />
              {checkedInToday ? "Checked In Today" : "Daily Check-In (+150 PTS)"}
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
              <div className="text-[11px] text-fgMuted">Swap Volume</div>
              <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                {fmtCompactUsd(userState.totalVolumeUsd)}
              </div>
            </div>
            <div className="rounded-xl bg-inset p-3.5">
              <div className="text-[11px] text-fgMuted">Referrals</div>
              <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                {userState.referralsCount}
              </div>
            </div>
          </div>
        </div>

        {/* Referral Card */}
        <div className="flex flex-col justify-between rounded-2xl bg-surface p-6">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-fg">Invite Squad</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              Share your Pioneer invite link. Earn 15% bonus points from every wallet that swaps or provides liquidity on TEIZA NEXA.
            </p>
          </div>

          <div className="mt-5 space-y-2.5">
            <div className="flex items-center justify-between rounded-xl bg-inset px-4 py-3">
              <span className="text-xs text-fgMuted">Your Code</span>
              <span className="font-mono text-sm font-semibold text-fg">
                {userState.referralCode}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-cta text-xs font-semibold text-ctaFg transition hover:bg-ctaHover"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Referral Link Copied" : "Copy Invite Link"}
            </button>
          </div>
        </div>
      </div>

      {/* Onboarding Quests */}
      <div className="rounded-2xl bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-fg">Genesis Quests</h2>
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
                  {q.done ? <Check className="h-3.5 w-3.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-fgMuted" />}
                </span>
                <div>
                  <div className="text-[13px] font-medium text-fg">{q.title}</div>
                  <div className="text-[11px] text-fgMuted">{q.subtitle}</div>
                </div>
              </div>
              <span className="shrink-0 text-xs font-semibold text-accentText tabular-nums">
                +{q.reward}
              </span>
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
              : "Updated live"}
          </span>
        </div>

        <div className="mt-4 space-y-1.5">
          <div className="grid grid-cols-[52px_1fr_auto] gap-3 px-4 py-2 text-[11px] font-medium text-fgMuted sm:grid-cols-[56px_1.5fr_0.8fr_0.7fr_0.9fr_0.9fr]">
            <span>Rank</span>
            <span>Wallet</span>
            <span className="hidden sm:block">Tier</span>
            <span className="hidden text-right sm:block">Streak</span>
            <span className="hidden text-right sm:block">Volume</span>
            <span className="text-right">Points</span>
          </div>

          {mergedBoard.map((row) => (
            <div
              key={`${row.address}-${row.rank}`}
              className={`grid grid-cols-[52px_1fr_auto] items-center gap-3 rounded-xl px-4 py-3 text-[13px] sm:grid-cols-[56px_1.5fr_0.8fr_0.7fr_0.9fr_0.9fr] ${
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
              <span className="hidden text-right text-xs text-fgSecondary tabular-nums sm:block">
                {fmtCompactUsd(row.volumeUsd)}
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
      </div>
    </div>
  );
}
