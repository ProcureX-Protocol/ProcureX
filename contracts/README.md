# Swiez Smart Contracts (TEIZA NEXA Devnet)

Solidity `^0.8.24` contracts for **Swiez** on **TEIZA NEXA Devnet** (`Chain ID 36854461`).

## Contract Suite

- **Core DEX & Compliance**: `WTTT`, `SwiezTestToken`, `ComplianceRegistry`, `SwiezFaucet`, `SwiezPioneer` V2.10 (strict volume-gated swap points, `requireRealActivityForReferral` anti-Sybil gate), `SwiezPool` V2.10 (StableSwap `A=50` with bounded `±5%/1h` `setFxScale` and constant product; recovery exits allowed for revoked LPs), `SwiezRouter` V2.10 (`resolveZapPath` compliance checks and `strictVolumeGating`).
- **TWAB Prize Vaults (V2.10)**: `SwiezVault` (`swMYRC`, `swSUKUK`, `swXAUm`: 1:1 principal protected, per-epoch O(1) TWAB accumulator via `currentEpochTicketSeconds`, amount-weighted anti-snipe `depositedAt`, optional SSDID gating on `deposit()`, unstoppable withdrawals even if paused or revoked).
- **V2.10 Multi-Quote Launchpad & Flywheel**: `LaunchToken` (immutable 1M supply), `SwiezTreasuryAndPrize` V2.10 (50/30/20 MYRC splitter with `buybackAsset` gate, strict commit-reveal draws via `commitDrawSeed` + `drawWeeklyWinnerWithReveal`, auto `advanceEpoch()`), `SwiezPoolFactory`, `SwiezGraduatedPool`, `SwiezLaunchpad` V2.10 (`23,617 B`, `+959 B` EIP-170 margin), and `SwiezBuyback`.
- **Shared Security**: `SecurityBase.sol` (`Ownable2Step`, `ReentrancyGuard`, `FullMath`, `SafeTransferLib`).

## Foundry Tests

```powershell
cd d:\teiza-app\contracts
forge build --sizes
forge test
```

Test suites (71 / 71 passing) cover security edge cases, per-epoch TWAB vaults, weighted anti-snipe, commit-reveal draws, anti-Sybil volume-gated points, bounded FX scale updates, Zap compliance enforcement (`SwiezSecurityTest`), router hops (`SwiezRouterTest`), launchpad V2.10 mechanics (`SwiezLaunchpadTest`), and fuzz/invariant/stress runs (`SwiezInvariantTest`).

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
4. Upgrade to V2.9 TWAB Vaults, Pioneer V2, TreasuryPrize V2.9, Launchpad/Factory V2.9 (preserving existing pools):
   ```powershell
   .\upgrade-v2-9-vaults-pioneer.ps1
   ```

Both scripts record addresses in `deployments/teiza-devnet.json` and sync `d:\teiza-app\web\.env.local`.

## Automated Buyback & Fee Split Keeper

`script/keeper-buyback.mjs` calls `SwiezTreasuryAndPrize.distribute(MYRC)` and `SwiezBuyback.executeBuyback(...)` using Foundry's `cast` CLI. Schedule it hourly via cron or GitHub Actions with a dedicated low-balance gas wallet:

```powershell
$env:RPC_URL = "https://rpc.devnet.teiza.com"
$env:PRIVATE_KEY = "0xKEEPER_GAS_WALLET_KEY"
$env:TREASURY_PRIZE = "0x95dA7E8F38D1b096F3251A57b2955be13cf9e5d5"
$env:BUYBACK = "0x3D1058e3A8A909B1c349740fe7943CC0c2985B51"
$env:ROUTER = "0x8B526AA533e77658b3A57c2bE1F2501cd58373fa"
$env:LAUNCHPAD = "0xeC6f78Ca88629dAE99e9Ad4d7c3893905ec87be1"
$env:MYRC = "0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e"
$env:TEIZA = "0x7Bd811f905f9F366c2fc07253f5914539975118f"
$env:POOLS = "0x4c5A7aac50F87A0fADa57133f7709076b11a87D6,0x88f25F638Bd8ca74A7262BE3Be4b656D684F1516,0x1AbDCaFcDFF4b978E6F450ed18176662986E853e,0xAC22B564345f78edfFb7Cd8283eA4d5685B9056f,0xe643179c53920Ce3bcE1760A4562fbB870A64064,0xe2bCe83A65E38e4d4c855ECb9358670Dd2A62D4D"
$env:DRY_RUN = "1"
node .\script\keeper-buyback.mjs
```

Set `DRY_RUN=0` to broadcast live keeper transactions (when `DRY_RUN=1`, `PRIVATE_KEY` is optional for read-only simulations).

### GitHub Actions Hourly Workflow

[`.github/workflows/keeper.yml`](../.github/workflows/keeper.yml) runs `script/keeper-buyback.mjs` every hour (`0 * * * *`) plus manual `workflow_dispatch` with an optional `dry_run` input.

- **Required Secret (for live broadcasts)**: Add `KEEPER_PRIVATE_KEY` under *Settings -> Secrets and variables -> Actions* using a dedicated low-balance gas wallet. If unset, the workflow automatically falls back to read-only `DRY_RUN=1` mode with a notice.
- **Optional Repository Variables (for Mainnet cutover)**: Override `RPC_URL`, `TREASURY_PRIZE`, `BUYBACK`, `ROUTER`, `LAUNCHPAD`, `MYRC`, `TEIZA`, or `SLIPPAGE_BPS` under *Settings -> Secrets and variables -> Actions -> Variables*.

## Verifiable Weekly Prize Draw (TWAB Commit-Reveal)

`script/weekly-prize-draw.mjs` discovers depositors from `Deposited` logs, snapshots `isDrawEligible` and `currentTicketSeconds`, commits a random seed hash via `commitDrawSeed`, waits for the next block, computes the exact on-chain `drawRef`, and settles via `drawWeeklyWinnerWithReveal`:

```powershell
$env:RPC_URL = "https://rpc.devnet.teiza.com"
$env:TREASURY_PRIZE = "0x95dA7E8F38D1b096F3251A57b2955be13cf9e5d5"
$env:VAULT = "0x4f07ed6B67C47169461B5848aebA6cdAe6C4dc68"
$env:TOKEN = "0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e"
$env:DRY_RUN = "1"
node .\script\weekly-prize-draw.mjs
```

Set `DRY_RUN=0` and `PRIVATE_KEY` (the `SwiezTreasuryAndPrize` owner) to broadcast live draws.

## Mainnet Deployment & Safe Multisig Handover

`script/DeployMainnet.s.sol` deploys the clean V2.10 production suite (no test tokens, no faucet, `ComplianceRegistry(false)` strict mode, `SwiezRouter` V2.10 with `strictVolumeGating = true`, `SwiezPioneer` with `requireRealActivityForReferral = true`, `swMYRC`/`swSUKUK`/`swXAUm` per-epoch TWAB vaults, and optional `GENESIS_LP_PROMO=1`) and initiates `Ownable2Step` `transferOwnership(SAFE_MULTISIG)` on every contract.

Required env vars: `PRIVATE_KEY`, `SAFE_MULTISIG`, `KEEPER_WALLET`, `MAINNET_MYRC`, `MAINNET_USDC`, `MAINNET_USDT`, `MAINNET_TEIZA` (optional: `MAINNET_WTTT`, `MAINNET_SUKUK`, `MAINNET_XAUM`, `MAINNET_CHAIN_ID`, `MAINNET_RPC_URL`).

```powershell
cd d:\teiza-app\contracts
forge script script/DeployMainnet.s.sol:DeployMainnet --rpc-url $env:MAINNET_RPC_URL --broadcast
```

After broadcast, have the Safe multisig call `acceptOwnership()` on each deployed contract and seed initial liquidity.

Explorer: https://explorer.devnet.teiza.com
