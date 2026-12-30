"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { isAddress } from "viem";
import {
  ArrowLeftRight,
  Compass,
  Droplets,
  ExternalLink,
  FileText,
  Flame,
  Layers,
  Menu,
  Moon,
  Rocket,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { fmtNum, shortAddr } from "@/lib/format";
import {
  claimOnChainFaucet,
  executeOnChainAddLiquidity,
  executeOnChainBindReferral,
  executeOnChainCheckIn,
  executeOnChainRemoveLiquidity,
  executeOnChainSwap,
  executeOnChainVaultDeposit,
  executeOnChainVaultWithdraw,
  fetchLiveLaunches,
  fetchLiveProtocolMetrics,
  fetchOnChainState,
  fetchSingleLaunch,
  findSwapPath,
  getLiveTokenPriceUsd,
  isOnChainConfigured,
  ONCHAIN_ADDRESSES,
  type LiveLaunchItem,
  type LiveProtocolMetrics,
} from "@/lib/onchain";
import {
  createInitialState,
  loadUserState,
  saveUserState,
  todayIsoDate,
  type ActivityRecord,
  type LpPosition,
  type SwiezUserState,
  type VaultPosition,
} from "@/lib/store";
import {
  TEIZA_NEXA_DEVNET,
  TEIZA_TOKENS,
  type LiquidityPool,
  type TokenSymbol,
  type YieldVault,
} from "@/lib/teiza";
import { BottomSheet } from "./BottomSheet";
import { BuybackTab } from "./BuybackTab";
import { CommandPalette, type AppTab } from "./CommandPalette";
import { ExploreTab } from "./ExploreTab";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { LaunchTab } from "./LaunchTab";
import { PointsTab } from "./PointsTab";
import { PoolsTab } from "./PoolsTab";
import { ToastStack, type ToastItem } from "./ToastBanner";
import { TokenDetailView } from "./TokenDetailView";
import { TradeTab } from "./TradeTab";
import { useTheme } from "./useTheme";
import { VaultsTab } from "./VaultsTab";
import { useWallet } from "./WalletContext";

const MOBILE_TABS: Array<{ id: AppTab; label: string; icon: typeof ArrowLeftRight }> = [
  { id: "explore", label: "Explore", icon: Compass },
  { id: "trade", label: "Swap", icon: ArrowLeftRight },
  { id: "launch", label: "Launch", icon: Rocket },
  { id: "vaults", label: "Vaults", icon: ShieldCheck },
];

interface SwiezAppProps {
  initialTab?: AppTab;
  initialTokenAddress?: string;
}

export function SwiezApp({
  initialTab = "explore",
  initialTokenAddress,
}: SwiezAppProps = {}) {
  const searchParams = useSearchParams();
  const { theme, toggleTheme } = useTheme();
  const { address, onTeizaChain, isWatchOnly, getProvider, switchToTeiza, refreshNetwork, openModal } =
    useWallet();

  const liveOnChain = isOnChainConfigured();
  const canTransactOnChain = Boolean(liveOnChain && address && !isWatchOnly && getProvider());

  const [tab, setTab] = useState<AppTab>(initialTab);
  const [tokenIn, setTokenIn] = useState<TokenSymbol>("MYRC");
  const [tokenOut, setTokenOut] = useState<TokenSymbol>("USDC");
  const [selectedPoolId, setSelectedPoolId] = useState<string | null>(null);
  const [selectedVaultId, setSelectedVaultId] = useState<string | null>(null);
  const [selectedLaunchToken, setSelectedLaunchToken] = useState<LiveLaunchItem | null>(null);
  const [launches, setLaunches] = useState<LiveLaunchItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [txPending, setTxPending] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [lpSharesMap, setLpSharesMap] = useState<Record<string, bigint>>({});
  const [liveMetrics, setLiveMetrics] = useState<LiveProtocolMetrics | null>(null);
  const [pendingReferrer, setPendingReferrer] = useState<string>("");
  const [refBannerDismissed, setRefBannerDismissed] = useState(false);
  const [userState, setUserState] = useState<SwiezUserState>(() => createInitialState(null));
  const launchesRef = useRef<LiveLaunchItem[]>([]);

  useEffect(() => {
    launchesRef.current = launches;
  }, [launches]);

  const pushToast = useCallback((message: string, tone: ToastItem["tone"] = "accent") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Hydrate query params
  useEffect(() => {
    const qTab = searchParams.get("tab");
    if (
      qTab === "explore" ||
      qTab === "launch" ||
      qTab === "trade" ||
      qTab === "pools" ||
      qTab === "vaults" ||
      qTab === "buyback" ||
      qTab === "points"
    ) {
      setTab(qTab);
    }
    const qIn = searchParams.get("in") as TokenSymbol | null;
    const qOut = searchParams.get("out") as TokenSymbol | null;
    if (qIn && TEIZA_TOKENS[qIn]) setTokenIn(qIn);
    if (qOut && TEIZA_TOKENS[qOut]) setTokenOut(qOut);
    const qRef = searchParams.get("ref")?.trim();
    const ZERO = "0x0000000000000000000000000000000000000000";
    if (qRef && isAddress(qRef) && qRef.toLowerCase() !== ZERO) {
      setPendingReferrer(qRef);
      setRefBannerDismissed(false);
      try {
        sessionStorage.setItem("swiez_pending_ref", qRef);
      } catch {
        // ignore storage errors
      }
    } else {
      try {
        const saved = sessionStorage.getItem("swiez_pending_ref")?.trim();
        if (saved && isAddress(saved) && saved.toLowerCase() !== ZERO) {
          setPendingReferrer(saved);
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [searchParams]);

  // Anti-self-referral guard: drop pending referrer if it matches connected wallet
  useEffect(() => {
    if (address && pendingReferrer && pendingReferrer.toLowerCase() === address.toLowerCase()) {
      setPendingReferrer("");
      try {
        sessionStorage.removeItem("swiez_pending_ref");
      } catch {
        // ignore storage errors
      }
    }
  }, [address, pendingReferrer]);

  // Load persisted activity log for wallet
  useEffect(() => {
    setUserState(loadUserState(address));
  }, [address]);

  const syncOnChain = useCallback(async () => {
    if (!liveOnChain || !address) return;
    const snap = await fetchOnChainState(address);
    if (!snap) return;
    setLpSharesMap(snap.lpShares);
    setUserState((prev) => {
      const nextBalances = { ...prev.balances };
      for (const [sym, val] of Object.entries(snap.balances)) {
        if (typeof val === "number") {
          nextBalances[sym as TokenSymbol] = val;
        }
      }

      const nextVaults: Record<string, VaultPosition> = {};
      for (const [vaultId, vb] of Object.entries(snap.vaultBalances)) {
        const assetSym: TokenSymbol =
          vaultId === "tokenized-sukuk-vault"
            ? "SUKUK"
            : vaultId === "xaum-gold-vault"
              ? "XAUm"
              : "MYRC";
        nextVaults[vaultId] = {
          vaultId,
          amountAsset: vb.amountAsset,
          usdValue: vb.amountAsset * getLiveTokenPriceUsd(assetSym),
          prizeTickets: Math.round(vb.prizeTickets),
          isDrawEligible: vb.isDrawEligible,
          depositedAt: vb.depositedAt,
          updatedAt: new Date().toISOString(),
        };
      }

      const nextLpPositions: Record<string, LpPosition> = {};
      for (const [poolId, rawShares] of Object.entries(snap.lpShares)) {
        if (rawShares > 0n) {
          const usdValue = snap.lpPositionsUsd[poolId] ?? 0;
          nextLpPositions[poolId] = {
            poolId,
            usdValue,
            shares: Number(rawShares),
            updatedAt: new Date().toISOString(),
          };
        }
      }

      const next: SwiezUserState = {
        ...prev,
        balances: nextBalances,
        nativeBalanceTtt: snap.nativeBalanceTtt,
        faucetLastClaimAt: snap.faucetLastClaimAt,
        faucetClaimed: snap.faucetLastClaimAt > 0,
        dailySwapPointsToday: snap.pioneer ? snap.pioneer.dailySwapPointsToday : prev.dailySwapPointsToday,
        ssdidVerified: snap.ssdidVerified,
        lpPositions: nextLpPositions,
        vaultPositions: nextVaults,
        streakDays: snap.pioneer ? snap.pioneer.streakDays : prev.streakDays,
        lastCheckInDay: snap.pioneer ? snap.pioneer.lastCheckInDay : prev.lastCheckInDay,
        referralsCount: snap.pioneer ? snap.pioneer.referralsCount : prev.referralsCount,
        points: snap.pioneer ? snap.pioneer.points : prev.points,
        referrer: snap.pioneer ? snap.pioneer.referrer : prev.referrer,
        referralActivated: snap.pioneer ? snap.pioneer.referralActivated : prev.referralActivated,
        referralCode: address,
      };
      saveUserState(address, next);
      return next;
    });
  }, [address, liveOnChain]);

  useEffect(() => {
    syncOnChain();
  }, [syncOnChain]);

  const refreshLaunches = useCallback(async () => {
    const items = await fetchLiveLaunches();
    let targetFallback: LiveLaunchItem | null = null;
    if (
      initialTokenAddress &&
      !items.some((i) => i.token.toLowerCase() === initialTokenAddress.toLowerCase())
    ) {
      targetFallback = await fetchSingleLaunch(initialTokenAddress);
    }
    const merged = targetFallback ? [targetFallback, ...items] : items;
    setLaunches(merged);
    setSelectedLaunchToken((prev) => {
      if (prev) return merged.find((i) => i.token.toLowerCase() === prev.token.toLowerCase()) ?? prev;
      if (initialTokenAddress) {
        return merged.find((i) => i.token.toLowerCase() === initialTokenAddress.toLowerCase()) ?? null;
      }
      return null;
    });
  }, [initialTokenAddress]);

  useEffect(() => {
    refreshLaunches();
  }, [refreshLaunches]);

  useEffect(() => {
    if (!liveOnChain) return;
    fetchLiveProtocolMetrics().then((m) => {
      if (m) setLiveMetrics(m);
    });
  }, [liveOnChain]);

  // Background polling every 20s (pauses when tab is hidden)
  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      refreshLaunches();
      if (liveOnChain) {
        fetchLiveProtocolMetrics().then((m) => {
          if (m) setLiveMetrics(m);
        });
        if (address) syncOnChain();
      }
    }, 20_000);
    return () => clearInterval(id);
  }, [refreshLaunches, liveOnChain, address, syncOnChain]);

  // Keep UI in sync with browser Back / Forward navigation
  useEffect(() => {
    function handlePopState() {
      const path = window.location.pathname;
      const tokenMatch = path.match(/^\/token\/(0x[a-fA-F0-9]{40})$/i);
      if (tokenMatch) {
        const addr = tokenMatch[1].toLowerCase();
        const found = launchesRef.current.find((i) => i.token.toLowerCase() === addr);
        if (found) {
          setSelectedLaunchToken(found);
          setTab("explore");
        } else {
          fetchSingleLaunch(tokenMatch[1]).then((item) => {
            if (item) {
              setLaunches((prev) =>
                prev.some((p) => p.token.toLowerCase() === item.token.toLowerCase())
                  ? prev
                  : [item, ...prev]
              );
              setSelectedLaunchToken(item);
              setTab("explore");
            }
          });
        }
        return;
      }

      setSelectedLaunchToken(null);
      const params = new URLSearchParams(window.location.search);
      const qTab = params.get("tab");
      if (
        qTab === "explore" ||
        qTab === "launch" ||
        qTab === "trade" ||
        qTab === "pools" ||
        qTab === "vaults" ||
        qTab === "buyback" ||
        qTab === "points"
      ) {
        setTab(qTab);
      } else {
        setTab("explore");
      }
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const commitState = useCallback(
    (updater: (prev: SwiezUserState) => SwiezUserState) => {
      setUserState((prev) => {
        const next = updater(prev);
        saveUserState(address, next);
        return next;
      });
    },
    [address]
  );

  const requireOnChainWallet = useCallback(() => {
    if (!canTransactOnChain) {
      openModal();
      pushToast("Connect a wallet on TEIZA NEXA to execute on-chain", "mono");
      return false;
    }
    return true;
  }, [canTransactOnChain, openModal, pushToast]);

  const ensureReadyProvider = useCallback(async () => {
    const provider = getProvider();
    if (!provider || !address) return null;
    if (!onTeizaChain) {
      await switchToTeiza();
    }
    return provider;
  }, [address, getProvider, onTeizaChain, switchToTeiza]);

  const handleClaimFaucet = useCallback(async () => {
    if (!requireOnChainWallet() || !ONCHAIN_ADDRESSES.faucet) return;
    try {
      setTxPending(true);
      const provider = await ensureReadyProvider();
      if (!provider || !address) return;
      pushToast("Confirm faucet claim in wallet…", "mono");
      const hash = await claimOnChainFaucet(provider, address);
      await syncOnChain();
      await refreshNetwork(address);
      commitState((prev) => {
        const activity: ActivityRecord = {
          id: `faucet-${Date.now()}`,
          kind: "faucet",
          title: "Claimed On-Chain Test Pack",
          detail: "USDC, USDT, TEIZA, SUKUK, XAUm + SSDID verified",
          pointsDelta: 0,
          timestamp: new Date().toISOString(),
          txHash: hash,
        };
        return {
          ...prev,
          faucetClaimed: true,
          activities: [activity, ...prev.activities].slice(0, 40),
        };
      });
      pushToast("On-chain test pack claimed!", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message.slice(0, 80) : "Faucet tx failed", "danger");
    } finally {
      setTxPending(false);
    }
  }, [address, commitState, ensureReadyProvider, pushToast, refreshNetwork, requireOnChainWallet, syncOnChain]);

  const handleExecuteSwap = useCallback(
    async (args: {
      tokenIn: TokenSymbol;
      tokenOut: TokenSymbol;
      amountIn: number;
      amountOut: number;
      usdValue: number;
      pointsEarned: number;
      slippageBps: number;
    }) => {
      if (!requireOnChainWallet()) return;
      const routePath = findSwapPath(args.tokenIn, args.tokenOut);
      if (!routePath || !ONCHAIN_ADDRESSES.router) {
        pushToast("No on-chain swap route found for this pair", "danger");
        return;
      }
      try {
        setTxPending(true);
        const provider = await ensureReadyProvider();
        if (!provider || !address) return;
        pushToast(`Routing ${routePath.join(" → ")} via SwiezRouter…`, "mono");
        const { hash, path } = await executeOnChainSwap(
          provider,
          address,
          args.tokenIn,
          args.tokenOut,
          args.amountIn,
          args.slippageBps
        );
        await Promise.all([
          syncOnChain(),
          fetchLiveProtocolMetrics().then((m) => {
            if (m) setLiveMetrics(m);
          }),
        ]);
        await refreshNetwork(address);
        commitState((prev) => {
          const activity: ActivityRecord = {
            id: `swap-${Date.now()}`,
            kind: "swap",
            title: `Swapped ${fmtNum(args.amountIn, 2)} ${args.tokenIn} → ${args.tokenOut}`,
            detail: `Confirmed via ${path.join(" → ")}`,
            pointsDelta: 0,
            timestamp: new Date().toISOString(),
            txHash: hash,
          };
          return {
            ...prev,
            swapsCount: prev.swapsCount + 1,
            totalVolumeUsd: prev.totalVolumeUsd + args.usdValue,
            activities: [activity, ...prev.activities].slice(0, 40),
          };
        });
        pushToast("Swap confirmed via SwiezRouter", "success");
      } catch (err) {
        pushToast(err instanceof Error ? err.message.slice(0, 80) : "Swap tx failed", "danger");
      } finally {
        setTxPending(false);
      }
    },
    [address, commitState, ensureReadyProvider, pushToast, refreshNetwork, requireOnChainWallet, syncOnChain]
  );

  const handleAddLiquidity = useCallback(
    async (pool: LiquidityPool, usdAmount: number) => {
      if (!requireOnChainWallet() || !ONCHAIN_ADDRESSES.pools[pool.id]) return;
      try {
        setTxPending(true);
        const provider = await ensureReadyProvider();
        if (!provider || !address) return;
        const livePool = liveMetrics?.pools[pool.id];
        const priceA = getLiveTokenPriceUsd(pool.tokenA);
        const priceB = getLiveTokenPriceUsd(pool.tokenB);
        const resAUsd = livePool ? livePool.reserveA * priceA : 0;
        const resBUsd = livePool ? livePool.reserveB * priceB : 0;
        const totalResUsd = resAUsd + resBUsd;
        const weightA = totalResUsd > 0 ? resAUsd / totalResUsd : 0.5;
        const amtA = (usdAmount * weightA) / priceA;
        const amtB = (usdAmount * (1 - weightA)) / priceB;
        pushToast(`Approving & adding liquidity to ${pool.pairLabel}…`, "mono");
        const hash = await executeOnChainAddLiquidity(
          provider,
          address,
          pool.id,
          pool.tokenA,
          amtA,
          pool.tokenB,
          amtB
        );
        await Promise.all([
          syncOnChain(),
          fetchLiveProtocolMetrics().then((m) => {
            if (m) setLiveMetrics(m);
          }),
        ]);
        commitState((prev) => {
          const activity: ActivityRecord = {
            id: `lp-add-${Date.now()}`,
            kind: "lp_add",
            title: `Added $${usdAmount.toLocaleString()} to ${pool.pairLabel}`,
            detail: "Confirmed on TEIZA NEXA",
            pointsDelta: 0,
            timestamp: new Date().toISOString(),
            txHash: hash,
          };
          return {
            ...prev,
            activities: [activity, ...prev.activities].slice(0, 40),
          };
        });
        pushToast(`Liquidity added on-chain to ${pool.pairLabel}`, "success");
      } catch (err) {
        pushToast(err instanceof Error ? err.message.slice(0, 80) : "Add LP tx failed", "danger");
      } finally {
        setTxPending(false);
      }
    },
    [address, commitState, ensureReadyProvider, liveMetrics?.pools, pushToast, requireOnChainWallet, syncOnChain]
  );

  const handleRemoveLiquidity = useCallback(
    async (pool: LiquidityPool, usdAmount: number) => {
      if (!requireOnChainWallet() || !ONCHAIN_ADDRESSES.pools[pool.id]) return;
      const userShares = lpSharesMap[pool.id];
      if (!userShares || userShares <= 0n) {
        pushToast("No on-chain LP shares found in this pool", "danger");
        return;
      }
      try {
        setTxPending(true);
        const provider = await ensureReadyProvider();
        if (!provider || !address) return;
        const totalPosUsd = userState.lpPositions[pool.id]?.usdValue ?? usdAmount;
        const ratio = Math.min(1, Math.max(0, usdAmount / Math.max(totalPosUsd, 1e-6)));
        const ratioBps = BigInt(Math.max(1, Math.min(10_000, Math.floor(ratio * 10_000))));
        const shareToBurn = ratio >= 0.9999 ? userShares : (userShares * ratioBps) / 10_000n;
        if (shareToBurn <= 0n) {
          pushToast("Amount too small to remove", "danger");
          return;
        }
        const hash = await executeOnChainRemoveLiquidity(provider, address, pool.id, shareToBurn);
        await Promise.all([
          syncOnChain(),
          fetchLiveProtocolMetrics().then((m) => {
            if (m) setLiveMetrics(m);
          }),
        ]);
        commitState((prev) => ({
          ...prev,
          activities: [
            {
              id: `lp-rem-${Date.now()}`,
              kind: "lp_remove" as const,
              title: `Removed $${usdAmount.toLocaleString()} from ${pool.pairLabel}`,
              detail: "Confirmed on TEIZA NEXA",
              pointsDelta: 0,
              timestamp: new Date().toISOString(),
              txHash: hash,
            },
            ...prev.activities,
          ].slice(0, 40),
        }));
        pushToast("Removed liquidity on-chain", "success");
      } catch (err) {
        pushToast(err instanceof Error ? err.message.slice(0, 80) : "Remove LP tx failed", "danger");
      } finally {
        setTxPending(false);
      }
    },
    [address, commitState, ensureReadyProvider, lpSharesMap, pushToast, requireOnChainWallet, syncOnChain, userState.lpPositions]
  );

  const handleDepositVault = useCallback(
    async (vault: YieldVault, assetAmount: number) => {
      if (!requireOnChainWallet() || !ONCHAIN_ADDRESSES.vaults[vault.id]) return;
      try {
        setTxPending(true);
        const provider = await ensureReadyProvider();
        if (!provider || !address) return;
        const tickets = Math.round(assetAmount * vault.prizeMultiplier);
        pushToast(`Depositing ${vault.asset} into ${vault.name}…`, "mono");
        const hash = await executeOnChainVaultDeposit(provider, address, vault.id, vault.asset, assetAmount);
        await Promise.all([
          syncOnChain(),
          fetchLiveProtocolMetrics().then((m) => {
            if (m) setLiveMetrics(m);
          }),
        ]);
        commitState((prev) => ({
          ...prev,
          activities: [
            {
              id: `vault-dep-${Date.now()}`,
              kind: "vault_deposit" as const,
              title: `Deposited ${fmtNum(assetAmount, 2)} ${vault.asset} into ${vault.name}`,
              detail: `Confirmed on TEIZA NEXA · +${tickets.toLocaleString()} tickets`,
              pointsDelta: 0,
              timestamp: new Date().toISOString(),
              txHash: hash,
            },
            ...prev.activities,
          ].slice(0, 40),
        }));
        pushToast(`Deposited into ${vault.name}`, "success");
      } catch (err) {
        pushToast(err instanceof Error ? err.message.slice(0, 80) : "Vault deposit failed", "danger");
      } finally {
        setTxPending(false);
      }
    },
    [address, commitState, ensureReadyProvider, liveMetrics?.pools, pushToast, requireOnChainWallet, syncOnChain]
  );

  const handleWithdrawVault = useCallback(
    async (vault: YieldVault, assetAmount: number) => {
      if (!requireOnChainWallet() || !ONCHAIN_ADDRESSES.vaults[vault.id]) return;
      try {
        setTxPending(true);
        const provider = await ensureReadyProvider();
        if (!provider || !address) return;
        const hash = await executeOnChainVaultWithdraw(provider, address, vault.id, vault.asset, assetAmount);
        await Promise.all([
          syncOnChain(),
          fetchLiveProtocolMetrics().then((m) => {
            if (m) setLiveMetrics(m);
          }),
        ]);
        commitState((prev) => ({
          ...prev,
          activities: [
            {
              id: `vault-wd-${Date.now()}`,
              kind: "vault_withdraw" as const,
              title: `Withdrew ${fmtNum(assetAmount, 2)} ${vault.asset} from ${vault.name}`,
              detail: "Principal returned on-chain",
              pointsDelta: 0,
              timestamp: new Date().toISOString(),
              txHash: hash,
            },
            ...prev.activities,
          ].slice(0, 40),
        }));
        pushToast(`Withdrew from ${vault.name}`, "success");
      } catch (err) {
        pushToast(err instanceof Error ? err.message.slice(0, 80) : "Vault withdraw failed", "danger");
      } finally {
        setTxPending(false);
      }
    },
    [address, commitState, ensureReadyProvider, liveMetrics?.pools, pushToast, requireOnChainWallet, syncOnChain]
  );

  const handleCheckIn = useCallback(async () => {
    if (!requireOnChainWallet() || !ONCHAIN_ADDRESSES.pioneer) return;
    const todayNum = Math.floor(Date.now() / 86_400_000);
    if (userState.lastCheckInDay >= todayNum) return;
    try {
      setTxPending(true);
      const provider = await ensureReadyProvider();
      if (!provider || !address) return;
      const hash = await executeOnChainCheckIn(provider, address);
      await syncOnChain();
      commitState((prev) => ({
        ...prev,
        lastCheckInDate: todayIsoDate(),
        activities: [
          {
            id: `checkin-${Date.now()}`,
            kind: "checkin" as const,
            title: "Daily Pioneer Check-In (On-Chain)",
            detail: "Confirmed on TEIZA NEXA",
            pointsDelta: 150,
            timestamp: new Date().toISOString(),
            txHash: hash,
          },
          ...prev.activities,
        ].slice(0, 40),
      }));
      pushToast("On-chain check-in complete (+150 PTS)", "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message.slice(0, 80) : "Check-in tx failed", "danger");
    } finally {
      setTxPending(false);
    }
  }, [address, commitState, ensureReadyProvider, pushToast, requireOnChainWallet, syncOnChain, userState.lastCheckInDay]);

  const handleBindReferral = useCallback(
    async (referrer: string) => {
      if (!requireOnChainWallet() || !ONCHAIN_ADDRESSES.pioneer) return;
      const trimmed = referrer.trim();
      if (!isAddress(trimmed)) {
        pushToast("Enter a valid 0x referrer address", "danger");
        return;
      }
      if (address && trimmed.toLowerCase() === address.toLowerCase()) {
        pushToast("You cannot refer your own wallet", "danger");
        return;
      }
      try {
        setTxPending(true);
        const provider = await ensureReadyProvider();
        if (!provider || !address) return;
        const hash = await executeOnChainBindReferral(provider, address, trimmed);
        setPendingReferrer("");
        try {
          sessionStorage.removeItem("swiez_pending_ref");
        } catch {
          // ignore storage errors
        }
        await syncOnChain();
        commitState((prev) => ({
          ...prev,
          activities: [
            {
              id: `ref-${Date.now()}`,
              kind: "checkin" as const,
              title: `Bound referrer ${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`,
              detail: "Confirmed on SwiezPioneer",
              pointsDelta: 0,
              timestamp: new Date().toISOString(),
              txHash: hash,
            },
            ...prev.activities,
          ].slice(0, 40),
        }));
        pushToast("Referrer bound on-chain", "success");
      } catch (err) {
        pushToast(err instanceof Error ? err.message.slice(0, 80) : "Bind referral failed", "danger");
      } finally {
        setTxPending(false);
      }
    },
    [address, commitState, ensureReadyProvider, liveMetrics?.pools, pushToast, requireOnChainWallet, syncOnChain]
  );

  const handleCopyReferral = useCallback(() => {
    if (!address) {
      openModal();
      pushToast("Connect your wallet to generate your referral link", "mono");
      return;
    }
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/?ref=${address}`
        : `https://swiez.teiza/?ref=${address}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    pushToast("Referral invite link copied", "success");
  }, [address, openModal, pushToast]);

  function switchTab(next: AppTab) {
    setSelectedLaunchToken(null);
    setTab(next);
    if (next !== "pools") setSelectedPoolId(null);
    if (next !== "vaults") setSelectedVaultId(null);
    if (typeof window !== "undefined") {
      const targetUrl = next === "explore" ? "/" : `/app?tab=${next}`;
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (currentUrl !== targetUrl) {
        window.history.pushState(null, "", targetUrl);
      }
    }
  }

  function openLaunchToken(item: LiveLaunchItem) {
    setSelectedLaunchToken(item);
    setTab("explore");
    if (typeof window !== "undefined") {
      const targetUrl = `/token/${item.token}`;
      if (window.location.pathname !== targetUrl) {
        window.history.pushState(null, "", targetUrl);
      }
    }
  }

  function openSwapPair(nextIn: TokenSymbol, nextOut: TokenSymbol) {
    setTokenIn(nextIn);
    setTokenOut(nextOut);
    switchTab("trade");
  }

  const refreshAllLaunchData = useCallback(async () => {
    await Promise.all([refreshLaunches(), syncOnChain()]);
  }, [refreshLaunches, syncOnChain]);

  return (
    <div className="min-h-screen bg-canvas pb-20 text-fg md:pb-0">
      <Header
        activeTab={selectedLaunchToken ? "explore" : tab}
        onSelectTab={switchTab}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenSearch={() => setSearchOpen(true)}
        onClaimFaucet={handleClaimFaucet}
        points={userState.points}
        liveOnChain={liveOnChain}
        launches={launches}
        liveMetrics={liveMetrics}
        onSelectLaunchToken={openLaunchToken}
        onSelectSwapPair={openSwapPair}
      />

      <div className="relative">
        {/* Full-bleed ordered-dither KLCC skyline backdrop with smooth bottom fade */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[380px] select-none overflow-hidden sm:h-[460px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/klcc-dither.png?v=5"
            alt=""
            aria-hidden="true"
            style={{
              WebkitMaskImage: "linear-gradient(to bottom, black 0%, black 20%, transparent 92%)",
              maskImage: "linear-gradient(to bottom, black 0%, black 20%, transparent 92%)",
            }}
            className="h-full w-full object-cover object-[center_26%] opacity-60 [image-rendering:pixelated]"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-canvas/40 via-canvas/65 to-canvas" />
          <div className="absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-canvas via-canvas/95 to-transparent sm:h-80" />
        </div>

        <main className="relative z-10 mx-auto max-w-[1320px] px-4 pt-8 sm:px-6 sm:pt-10">
          {address &&
            pendingReferrer &&
            !userState.referrer &&
            !refBannerDismissed &&
            pendingReferrer.toLowerCase() !== address.toLowerCase() && (
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3.5 sm:px-5">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-fg">
                    Invited by <span className="font-mono">{shortAddr(pendingReferrer)}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-fgSecondary">
                    Bind on-chain before your first swap to activate your referrer&apos;s +200 PTS bonus.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={txPending}
                    onClick={() => handleBindReferral(pendingReferrer)}
                    className={`inline-flex h-9 items-center rounded-lg px-4 text-xs font-semibold transition ${
                      txPending
                        ? "cursor-default bg-inset text-fgMuted"
                        : "bg-cta text-ctaFg hover:bg-ctaHover"
                    }`}
                  >
                    {txPending ? "Binding…" : "Bind Referrer"}
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss referral banner"
                    onClick={() => setRefBannerDismissed(true)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-inset text-fgMuted transition hover:bg-elevated hover:text-fg"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

          {selectedLaunchToken ? (
            <TokenDetailView
              item={selectedLaunchToken}
              myrcBalance={userState.balances.MYRC ?? 0}
              usdcBalance={userState.balances.USDC ?? 0}
              balances={userState.balances}
              onBack={() => switchTab("explore")}
              onRefresh={refreshAllLaunchData}
              onToast={pushToast}
            />
          ) : (
            <>
              {tab === "explore" && (
                <ExploreTab
                  launches={launches}
                  liveMetrics={liveMetrics}
                  recentActivities={userState.activities}
                  onSelectTab={switchTab}
                  onSelectLaunchToken={openLaunchToken}
                  onSelectSwapPair={openSwapPair}
                  onClaimFaucet={handleClaimFaucet}
                  address={address}
                  onTeizaChain={onTeizaChain}
                  nativeBalanceTtt={userState.nativeBalanceTtt}
                  faucetLastClaimAt={userState.faucetLastClaimAt}
                  myrcBalance={userState.balances.MYRC ?? 0}
                  txPending={txPending}
                  onOpenWallet={openModal}
                  onSwitchToTeiza={switchToTeiza}
                />
              )}

              {tab === "trade" && (
                <TradeTab
                  tokenIn={tokenIn}
                  tokenOut={tokenOut}
                  onChangeTokenIn={setTokenIn}
                  onChangeTokenOut={setTokenOut}
                  balances={userState.balances}
                  recentSwaps={userState.activities}
                  onExecuteSwap={handleExecuteSwap}
                  onClaimFaucet={handleClaimFaucet}
                  faucetClaimed={userState.faucetClaimed}
                  liveOnChain={liveOnChain}
                  liveMetrics={liveMetrics}
                  txPending={txPending}
                />
              )}

              {tab === "pools" && (
                <PoolsTab
                  lpPositions={userState.lpPositions}
                  balances={userState.balances}
                  selectedPoolId={selectedPoolId}
                  onSelectPool={setSelectedPoolId}
                  onAddLiquidity={handleAddLiquidity}
                  onRemoveLiquidity={handleRemoveLiquidity}
                  liveMetrics={liveMetrics}
                />
              )}

              {tab === "vaults" && (
                <VaultsTab
                  vaultPositions={userState.vaultPositions}
                  balances={userState.balances}
                  selectedVaultId={selectedVaultId}
                  onSelectVault={setSelectedVaultId}
                  onDepositVault={handleDepositVault}
                  onWithdrawVault={handleWithdrawVault}
                  liveMetrics={liveMetrics}
                />
              )}

              {tab === "launch" && (
                <LaunchTab
                  launches={launches}
                  myrcBalance={userState.balances.MYRC ?? 0}
                  balances={userState.balances}
                  onRefresh={refreshAllLaunchData}
                  onSelectToken={openLaunchToken}
                  onToast={pushToast}
                />
              )}

              {tab === "buyback" && <BuybackTab />}

              {tab === "points" && (
                <PointsTab
                  address={address}
                  onTeizaChain={onTeizaChain}
                  userState={userState}
                  launches={launches}
                  pendingReferrer={pendingReferrer}
                  txPending={txPending}
                  onCheckIn={handleCheckIn}
                  onBindReferral={handleBindReferral}
                  onCopyReferral={handleCopyReferral}
                  onClaimFaucet={handleClaimFaucet}
                  onSelectTab={switchTab}
                  onSelectSwapPair={openSwapPair}
                  onOpenWallet={openModal}
                  onSwitchToTeiza={switchToTeiza}
                />
              )}
            </>
          )}
        </main>
      </div>

      <Footer onSelectTab={switchTab} />

      {/* Mobile Bottom Navigation (5-slot clean DeFi bar + More sheet) */}
      <nav
        aria-label="Mobile navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 bg-surface/95 backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1 px-2 py-2">
          {MOBILE_TABS.map(({ id, label, icon: Icon }) => {
            const active = !selectedLaunchToken && tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => switchTab(id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition ${
                  active ? "bg-accentSoft text-accentText" : "text-fgMuted"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition ${
              moreOpen || (!selectedLaunchToken && (tab === "pools" || tab === "buyback" || tab === "points"))
                ? "bg-accentSoft text-accentText"
                : "text-fgMuted"
            }`}
          >
            <Menu className="h-4 w-4" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <BottomSheet open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <div className="space-y-1.5">
          {[
            {
              label: "Pools",
              subtitle: "Live reserves & fees",
              icon: Layers,
              onClick: () => {
                setMoreOpen(false);
                switchTab("pools");
              },
            },
            {
              label: "Buyback",
              subtitle: "Burn & 50/30/20 stats",
              icon: Flame,
              onClick: () => {
                setMoreOpen(false);
                switchTab("buyback");
              },
            },
            {
              label: "Pioneer Points",
              subtitle: `${userState.points.toLocaleString()} pts`,
              icon: Sparkles,
              onClick: () => {
                setMoreOpen(false);
                switchTab("points");
              },
            },
            {
              label: "Claim Devnet Faucet",
              subtitle: "USDC, USDT, TEIZA, SUKUK, XAUm + SSDID",
              icon: Droplets,
              onClick: () => {
                setMoreOpen(false);
                handleClaimFaucet();
              },
            },
            {
              label: theme === "dark" ? "Light Mode" : "Dark Mode",
              subtitle: `Currently ${theme} theme`,
              icon: theme === "dark" ? Sun : Moon,
              onClick: () => {
                toggleTheme();
              },
            },
          ].map(({ label, subtitle, icon: Icon, onClick }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              className="flex min-h-[54px] w-full items-center gap-3.5 rounded-xl bg-inset px-4 py-2.5 text-left transition hover:bg-elevated"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface text-fg">
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-fg">{label}</span>
                <span className="block truncate text-[11px] text-fgMuted">{subtitle}</span>
              </span>
            </button>
          ))}

          <a
            href="/docs"
            className="flex min-h-[54px] w-full items-center gap-3.5 rounded-xl bg-inset px-4 py-2.5 text-left transition hover:bg-elevated"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface text-fg">
              <FileText className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-fg">Docs, llms.txt &amp; MCP</span>
              <span className="block truncate text-[11px] text-fgMuted">
                Contracts, API &amp; AI agent tools
              </span>
            </span>
          </a>

          <a
            href={TEIZA_NEXA_DEVNET.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-[54px] w-full items-center gap-3.5 rounded-xl bg-inset px-4 py-2.5 text-left transition hover:bg-elevated"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface text-fg">
              <ExternalLink className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-fg">Blockscout Explorer</span>
              <span className="block truncate text-[11px] text-fgMuted">
                {TEIZA_NEXA_DEVNET.name}
              </span>
            </span>
          </a>
        </div>
      </BottomSheet>

      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        launches={launches}
        liveMetrics={liveMetrics}
        onSelectLaunchToken={openLaunchToken}
        onSelectToken={(symbol) => {
          setTokenIn(symbol);
          if (symbol === tokenOut) setTokenOut(symbol === "MYRC" ? "USDC" : "MYRC");
          switchTab("trade");
        }}
        onSelectPool={(poolId) => {
          setTab("pools");
          setSelectedPoolId(poolId);
        }}
        onSelectVault={(vaultId) => {
          setTab("vaults");
          setSelectedVaultId(vaultId);
        }}
        onSelectTab={switchTab}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
