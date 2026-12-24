"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isAddress } from "viem";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";

export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
}

export interface DiscoveredWallet {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
  provider: Eip1193Provider;
}

export interface NetworkTelemetry {
  ok: boolean;
  chainId: number;
  network: string;
  rpcUrl: string;
  explorerUrl: string;
  blockNumber: number | null;
  gasPriceGwei: number | null;
  finality: string;
  account: {
    address: string;
    balanceTtt: number | null;
    txCount: number | null;
  } | null;
  fetchedAt: string;
}

interface WalletContextValue {
  wallets: DiscoveredWallet[];
  address: string | null;
  chainId: number | null;
  walletName: string | null;
  isWatchOnly: boolean;
  onTeizaChain: boolean;
  network: NetworkTelemetry | null;
  networkLoading: boolean;
  busy: string | null;
  error: string | null;
  modalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
  connectWallet: (wallet?: DiscoveredWallet) => Promise<void>;
  watchAddress: (addr: string) => void;
  disconnect: () => void;
  switchToTeiza: () => Promise<void>;
  refreshNetwork: (targetAddr?: string | null) => Promise<void>;
  getProvider: () => Eip1193Provider | null;
}

const WATCH_KEY = "procurex-watch-v1";
const CONNECTED_KEY = "procurex-wallet-connected-v1";
const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([]);
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [isWatchOnly, setIsWatchOnly] = useState(false);
  const [network, setNetwork] = useState<NetworkTelemetry | null>(null);
  const [networkLoading, setNetworkLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const providerRef = useRef<Eip1193Provider | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const attemptedReconnectRef = useRef(false);

  // EIP-6963 discovery
  useEffect(() => {
    if (typeof window === "undefined") return;
    const found = new Map<string, DiscoveredWallet>();
    const onAnnounce = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          info: { uuid: string; name: string; icon: string; rdns: string };
          provider: Eip1193Provider;
        }>
      ).detail;
      if (!detail?.info?.uuid || !detail?.provider) return;
      found.set(detail.info.uuid, {
        uuid: detail.info.uuid,
        name: detail.info.name,
        icon: detail.info.icon,
        rdns: detail.info.rdns,
        provider: detail.provider,
      });
      setWallets(Array.from(found.values()));
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    return () => window.removeEventListener("eip6963:announceProvider", onAnnounce);
  }, []);

  // Load persisted watch-only address
  useEffect(() => {
    try {
      const saved = localStorage.getItem(WATCH_KEY);
      if (saved && isAddress(saved)) {
        setAddress(saved);
        setIsWatchOnly(true);
        setWalletName("Watch-Only");
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshNetwork = useCallback(
    async (targetAddr?: string | null) => {
      const addr = targetAddr !== undefined ? targetAddr : address;
      setNetworkLoading(true);
      try {
        const qs = addr && isAddress(addr) ? `?address=${encodeURIComponent(addr)}` : "";
        const res = await fetch(`/api/network${qs}`, { cache: "no-store" });
        if (res.ok) {
          const json = (await res.json()) as NetworkTelemetry;
          setNetwork(json);
        }
      } catch {
        // leave prior telemetry intact
      } finally {
        setNetworkLoading(false);
      }
    },
    [address]
  );

  useEffect(() => {
    refreshNetwork(address);
    const id = setInterval(() => {
      if (!document.hidden) refreshNetwork(address);
    }, 15_000);
    return () => clearInterval(id);
  }, [address, refreshNetwork]);

  const detachListeners = useCallback(() => {
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
  }, []);

  const attachListeners = useCallback(
    (provider: Eip1193Provider) => {
      detachListeners();
      if (!provider.on) return;
      const onAccountsChanged = (accounts: unknown) => {
        const list = Array.isArray(accounts) ? accounts : [];
        if (typeof list[0] === "string" && isAddress(list[0])) {
          setAddress(list[0]);
          setIsWatchOnly(false);
        } else {
          setAddress(null);
          setChainId(null);
          setWalletName(null);
          providerRef.current = null;
          detachListeners();
          try {
            localStorage.removeItem(CONNECTED_KEY);
          } catch {}
        }
      };
      const onChainChanged = (hex: unknown) => {
        if (typeof hex === "string") {
          setChainId(Number.parseInt(hex, 16));
        }
      };
      provider.on("accountsChanged", onAccountsChanged);
      provider.on("chainChanged", onChainChanged);
      cleanupListenersRef.current = () => {
        provider.removeListener?.("accountsChanged", onAccountsChanged);
        provider.removeListener?.("chainChanged", onChainChanged);
      };
    },
    [detachListeners]
  );

  // Silent auto-reconnect on reload for previously authorized browser wallet
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (attemptedReconnectRef.current || address || isWatchOnly) return;
    let savedRdns: string | null = null;
    try {
      if (localStorage.getItem(WATCH_KEY)) return;
      savedRdns = localStorage.getItem(CONNECTED_KEY);
    } catch {
      return;
    }
    if (!savedRdns) return;

    const winEth = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
    const matched =
      savedRdns !== "default"
        ? wallets.find((w) => w.rdns === savedRdns)
        : wallets[0];
    const provider = matched?.provider ?? winEth;
    if (!provider) return;

    attemptedReconnectRef.current = true;
    provider
      .request({ method: "eth_accounts" })
      .then(async (res) => {
        const accounts = Array.isArray(res) ? res : [];
        if (typeof accounts[0] === "string" && isAddress(accounts[0])) {
          const hexChain = (await provider.request({ method: "eth_chainId" })) as string;
          providerRef.current = provider;
          attachListeners(provider);
          setAddress(accounts[0]);
          setChainId(hexChain ? Number.parseInt(hexChain, 16) : null);
          setWalletName(matched?.name ?? "Browser Wallet");
          setIsWatchOnly(false);
        } else {
          try {
            localStorage.removeItem(CONNECTED_KEY);
          } catch {}
        }
      })
      .catch(() => {
        // Silent failure: do not bother user on page load
      });
  }, [wallets, address, isWatchOnly, attachListeners]);

  const connectWallet = useCallback(
    async (wallet?: DiscoveredWallet) => {
      setError(null);
      setBusy("connect");
      try {
        const winEth =
          typeof window !== "undefined"
            ? (window as unknown as { ethereum?: Eip1193Provider }).ethereum
            : undefined;
        const provider = wallet?.provider ?? wallets[0]?.provider ?? winEth;
        if (!provider) {
          setError("No browser wallet detected. Install MetaMask / Rabby or use Watch-Only mode.");
          return;
        }
        const accounts = (await provider.request({
          method: "eth_requestAccounts",
        })) as string[];
        if (!accounts || !accounts[0]) {
          setError("No account returned by wallet.");
          return;
        }
        const hexChain = (await provider.request({ method: "eth_chainId" })) as string;
        providerRef.current = provider;
        attachListeners(provider);
        setAddress(accounts[0]);
        setChainId(hexChain ? Number.parseInt(hexChain, 16) : null);
        setWalletName(wallet?.name ?? wallets[0]?.name ?? "Browser Wallet");
        setIsWatchOnly(false);
        try {
          localStorage.removeItem(WATCH_KEY);
          localStorage.setItem(CONNECTED_KEY, wallet?.rdns || wallets[0]?.rdns || "default");
        } catch {}
        setModalOpen(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Wallet connection rejected");
      } finally {
        setBusy(null);
      }
    },
    [wallets, attachListeners]
  );

  const watchAddress = useCallback(
    (addr: string) => {
      const trimmed = addr.trim();
      if (!isAddress(trimmed)) {
        setError("Enter a valid 0x EVM address.");
        return;
      }
      setError(null);
      detachListeners();
      providerRef.current = null;
      setAddress(trimmed);
      setChainId(null);
      setIsWatchOnly(true);
      setWalletName("Watch-Only");
      try {
        localStorage.removeItem(CONNECTED_KEY);
        localStorage.setItem(WATCH_KEY, trimmed);
      } catch {}
      setModalOpen(false);
    },
    [detachListeners]
  );

  const disconnect = useCallback(() => {
    detachListeners();
    setAddress(null);
    setChainId(null);
    setWalletName(null);
    setIsWatchOnly(false);
    setError(null);
    providerRef.current = null;
    try {
      localStorage.removeItem(WATCH_KEY);
      localStorage.removeItem(CONNECTED_KEY);
    } catch {}
  }, [detachListeners]);

  const switchToTeiza = useCallback(async () => {
    setError(null);
    const provider = providerRef.current;
    if (!provider) {
      setError("Connect a browser wallet first to switch networks.");
      return;
    }
    setBusy("switch");
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: TEIZA_NEXA_DEVNET.chainIdHex }],
      });
      setChainId(TEIZA_NEXA_DEVNET.chainId);
    } catch (err) {
      const code = (err as { code?: number })?.code;
      if (code === 4902) {
        try {
          await provider.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: TEIZA_NEXA_DEVNET.chainIdHex,
                chainName: TEIZA_NEXA_DEVNET.name,
                rpcUrls: [TEIZA_NEXA_DEVNET.rpcUrl],
                blockExplorerUrls: [TEIZA_NEXA_DEVNET.explorerUrl],
                nativeCurrency: TEIZA_NEXA_DEVNET.nativeCurrency,
              },
            ],
          });
          setChainId(TEIZA_NEXA_DEVNET.chainId);
        } catch (addErr) {
          setError(addErr instanceof Error ? addErr.message : "Failed to add TEIZA NEXA Devnet");
        }
      } else {
        setError(err instanceof Error ? err.message : "Failed to switch network");
      }
    } finally {
      setBusy(null);
    }
  }, []);

  const onTeizaChain = chainId === TEIZA_NEXA_DEVNET.chainId;

  return (
    <WalletContext.Provider
      value={{
        wallets,
        address,
        chainId,
        walletName,
        isWatchOnly,
        onTeizaChain,
        network,
        networkLoading,
        busy,
        error,
        modalOpen,
        openModal: () => {
          setError(null);
          setModalOpen(true);
        },
        closeModal: () => setModalOpen(false),
        connectWallet,
        watchAddress,
        disconnect,
        switchToTeiza,
        refreshNetwork,
        getProvider: () => providerRef.current,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
