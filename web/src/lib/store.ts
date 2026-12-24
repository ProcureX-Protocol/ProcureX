import { TOKEN_LIST, type TokenSymbol } from "./teiza";

export interface LpPosition {
  poolId: string;
  usdValue: number;
  shares: number;
  updatedAt: string;
}

export interface VaultPosition {
  vaultId: string;
  amountAsset: number;
  usdValue: number;
  prizeTickets: number;
  updatedAt: string;
}

export interface ActivityRecord {
  id: string;
  kind: "faucet" | "swap" | "lp_add" | "lp_remove" | "vault_deposit" | "vault_withdraw" | "checkin";
  title: string;
  detail: string;
  pointsDelta: number;
  timestamp: string;
  txHash?: string;
}

export interface ProcureXUserState {
  balances: Record<TokenSymbol, number>;
  lpPositions: Record<string, LpPosition>;
  vaultPositions: Record<string, VaultPosition>;
  activities: ActivityRecord[];
  points: number;
  streakDays: number;
  lastCheckInDate: string | null;
  faucetClaimed: boolean;
  swapsCount: number;
  totalVolumeUsd: number;
  referralCode: string;
  referralsCount: number;
}

const STORAGE_PREFIX = "procurex-state-v1:";

export function makeReferralCode(address: string | null): string {
  const seed = (address || "guest-nexa").toLowerCase().replace(/^0x/, "");
  return `PX-${seed.slice(0, 6).toUpperCase()}`;
}

export function createInitialState(address: string | null): ProcureXUserState {
  const balances = {} as Record<TokenSymbol, number>;
  for (const t of TOKEN_LIST) {
    // Starter demo balances so users can explore immediately; faucet tops up more
    balances[t.symbol] = 0;
  }
  return {
    balances,
    lpPositions: {},
    vaultPositions: {},
    activities: [],
    points: 250, // Genesis welcome allocation
    streakDays: 1,
    lastCheckInDate: null,
    faucetClaimed: false,
    swapsCount: 0,
    totalVolumeUsd: 0,
    referralCode: makeReferralCode(address),
    referralsCount: 0,
  };
}

function storageKey(address: string | null): string {
  return `${STORAGE_PREFIX}${(address || "guest").toLowerCase()}`;
}

export function loadUserState(address: string | null): ProcureXUserState {
  if (typeof window === "undefined") return createInitialState(address);
  try {
    const raw = localStorage.getItem(storageKey(address));
    if (!raw) return createInitialState(address);
    const parsed = JSON.parse(raw) as Partial<ProcureXUserState>;
    const base = createInitialState(address);
    return {
      ...base,
      ...parsed,
      balances: { ...base.balances, ...(parsed.balances ?? {}) },
      lpPositions: parsed.lpPositions ?? {},
      vaultPositions: parsed.vaultPositions ?? {},
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
      referralCode: parsed.referralCode || base.referralCode,
    };
  } catch {
    return createInitialState(address);
  }
}

export function saveUserState(address: string | null, state: ProcureXUserState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(storageKey(address), JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function computeUserMultiplier(state: ProcureXUserState, onTeizaChain: boolean): number {
  let mult = 1.0;
  if (onTeizaChain) mult += 0.5;
  if (state.swapsCount > 0) mult += 0.25;
  if (Object.keys(state.lpPositions).length > 0) mult += 0.75;
  if (Object.keys(state.vaultPositions).length > 0) mult += 0.5;
  if (state.streakDays >= 3) mult += 0.5;
  return Number(Math.min(3.5, mult).toFixed(2));
}

export function computeUserTier(points: number): "Genesis" | "Vanguard" | "Sovereign" {
  if (points >= 250_000) return "Sovereign";
  if (points >= 80_000) return "Vanguard";
  return "Genesis";
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}
