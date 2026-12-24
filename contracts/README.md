# ProcureX Smart Contracts (TEIZA NEXA Devnet)

Solidity `^0.8.24` contracts for **ProcureX** on **TEIZA NEXA Devnet** (`Chain ID 36854461`).

## Contract Suite

- **Core DEX & Compliance**: `WTTT`, `ProcureXTestToken`, `ComplianceRegistry`, `ProcureXFaucet`, `ProcureXPioneer`, `ProcureXPool` (StableSwap `A=50` and constant product), `ProcureXRouter`.
- **Prize Vaults**: `ProcureXVault` (1:1 principal protected, withdrawals always enabled even when deposits are paused).
- **V2.8 Multi-Quote Launchpad & Flywheel**: `LaunchToken` (immutable 1M supply), `ProcureXTreasuryAndPrize` (50/30/20 MYRC splitter with `buybackAsset` gate so non-MYRC fees route 70/30 and never strand in buyback), `ProcureXPoolFactory` (EIP-170 factory for tokens + pools), `ProcureXGraduatedPool` (isolated quote-only fees, optional ERC-3643/SSDID compliance gating, permanent `0xdead` base LP lock, permissionless community LP), `ProcureXLaunchpad` (whitelisted multi-quote pairing for `MYRC`, `USDC`, `TEIZA`, `SUKUK`, `XAUm`, and future tokenized stocks, immutable curve snapshots, anti-snipe decay, cumulative 5% opening max wallet, 0.00% graduation drop, 2-hop/3-hop atomic Zap with `minQuoteFromZap` guard), and `ProcureXBuyback` (keeper-gated cooldown + per-call MEV cap, burns to `0xdead`).
- **Shared Security**: `SecurityBase.sol` (`Ownable2Step`, `ReentrancyGuard`, `FullMath`, `SafeTransferLib`).

## Foundry Tests

```powershell
cd d:\teiza-app\contracts
forge build --sizes
forge test
```

Test suites cover security edge cases (`ProcureXSecurityTest`), router hops (`ProcureXRouterTest`), launchpad V2.6 mechanics (`ProcureXLaunchpadTest`), and fuzz/invariant/stress runs (`ProcureXInvariantTest`).

## Deployment

1. Fund a deployer wallet with TTT gas from `https://faucet.devnet.teiza.com`.
2. Configure `contracts/.env` (gitignored, never commit):
   ```env
   PRIVATE_KEY=0xYOUR_FUNDED_DEVNET_PRIVATE_KEY
   TEIZA_RPC_URL=https://rpc.devnet.teiza.com
   ```
3. Deploy core contracts and seed pools/vaults:
   ```powershell
   .\deploy.ps1
   ```
4. Deploy V2.6 Launchpad, TreasuryAndPrize (50/30/20), PoolFactory, and Buyback, and re-point core pools:
   ```powershell
   .\deploy-launchpad.ps1
   ```

Both scripts record addresses in `deployments/teiza-devnet.json` and sync `d:\teiza-app\web\.env.local`.

## Automated Buyback & Fee Split Keeper

`script/keeper-buyback.mjs` calls `ProcureXTreasuryAndPrize.distribute(MYRC)` and `ProcureXBuyback.executeBuyback(...)` using Foundry's `cast` CLI. Schedule it hourly via cron or GitHub Actions with a dedicated low-balance gas wallet:

```powershell
$env:RPC_URL = "https://rpc.devnet.teiza.com"
$env:PRIVATE_KEY = "0xKEEPER_GAS_WALLET_KEY"
$env:TREASURY_PRIZE = "0xE1E7d510E93Eb6692793319EE662aF54c9942ed9"
$env:BUYBACK = "0x5375061A77cF15931aDF6Ec3078138cE61D42E19"
$env:ROUTER = "0xD496f6FF5244c48940CFb32DAde0B57E657f6f3c"
$env:MYRC = "0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e"
$env:TEIZA = "0x9b4C84BB733764d087c8E8380619C3d85c87eD8b"
$env:DRY_RUN = "1"
node .\script\keeper-buyback.mjs
```

Set `DRY_RUN=0` to broadcast live keeper transactions.

Explorer: https://explorer.devnet.teiza.com
