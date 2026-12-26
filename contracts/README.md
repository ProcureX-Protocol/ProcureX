# ProcureX Smart Contracts (TEIZA NEXA Devnet)

Solidity `^0.8.24` contracts for **ProcureX** on **TEIZA NEXA Devnet** (`Chain ID 36854461`).

## Contract Suite

- **Core DEX & Compliance**: `WTTT`, `ProcureXTestToken`, `ComplianceRegistry`, `ProcureXFaucet`, `ProcureXPioneer` V2 (volume-gated multi-recorder points, `requireRealActivityForReferral` anti-Sybil gate), `ProcureXPool` (StableSwap `A=50` and constant product), `ProcureXRouter` V2.1 (volume-gated swap & LP activity hooks).
- **TWAB Prize Vaults (V2)**: `ProcureXVault` (1:1 principal protected, cumulative TWAB ticket-seconds accumulator, 24h anti-snipe minimum hold window via `isDrawEligible`, Pioneer hook, withdrawals always enabled even when deposits are paused).
- **V2.9 Multi-Quote Launchpad & Flywheel**: `LaunchToken` (immutable 1M supply), `ProcureXTreasuryAndPrize` V2.9 (50/30/20 MYRC splitter with `buybackAsset` gate, on-chain vault eligibility check, and commit-reveal verifiable draw seeds via `commitDrawSeed` + `drawWeeklyWinnerWithReveal`), `ProcureXPoolFactory` V2.9, `ProcureXGraduatedPool`, `ProcureXLaunchpad` V2.9, and `ProcureXBuyback`.
- **Shared Security**: `SecurityBase.sol` (`Ownable2Step`, `ReentrancyGuard`, `FullMath`, `SafeTransferLib`).

## Foundry Tests

```powershell
cd d:\teiza-app\contracts
forge build --sizes
forge test
```

Test suites (64 / 64 passing) cover security edge cases, TWAB vaults, commit-reveal draws, anti-Sybil volume-gated points (`ProcureXSecurityTest`), router hops (`ProcureXRouterTest`), launchpad V2.8/V2.9 mechanics (`ProcureXLaunchpadTest`), and fuzz/invariant/stress runs (`ProcureXInvariantTest`).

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

`script/keeper-buyback.mjs` calls `ProcureXTreasuryAndPrize.distribute(MYRC)` and `ProcureXBuyback.executeBuyback(...)` using Foundry's `cast` CLI. Schedule it hourly via cron or GitHub Actions with a dedicated low-balance gas wallet:

```powershell
$env:RPC_URL = "https://rpc.devnet.teiza.com"
$env:PRIVATE_KEY = "0xKEEPER_GAS_WALLET_KEY"
$env:TREASURY_PRIZE = "0xE4dac5B4a39dB0C1CbeA4750b3734903aa6068e6"
$env:BUYBACK = "0x5375061A77cF15931aDF6Ec3078138cE61D42E19"
$env:ROUTER = "0xD496f6FF5244c48940CFb32DAde0B57E657f6f3c"
$env:LAUNCHPAD = "0x7891F8592BAfA17f2480b55EbF0f610a56f35a2c"
$env:MYRC = "0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e"
$env:TEIZA = "0x9b4C84BB733764d087c8E8380619C3d85c87eD8b"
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
$env:TREASURY_PRIZE = "0xE4dac5B4a39dB0C1CbeA4750b3734903aa6068e6"
$env:VAULT = "0x5e295024deF7cf3439a5859c794f4258869Eab7a"
$env:TOKEN = "0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e"
$env:DRY_RUN = "1"
node .\script\weekly-prize-draw.mjs
```

Set `DRY_RUN=0` and `PRIVATE_KEY` (the `ProcureXTreasuryAndPrize` owner) to broadcast live draws.

## Mainnet Deployment & Safe Multisig Handover

`script/DeployMainnet.s.sol` deploys the clean V2.9 production suite (no test tokens, no faucet, `ComplianceRegistry(false)` strict mode, `ProcureXRouter` V2.1 with volume-gated hooks, `ProcureXPioneer` V2 with `requireRealActivityForReferral = true`) and initiates `Ownable2Step` `transferOwnership(SAFE_MULTISIG)` on every contract.

Required env vars: `PRIVATE_KEY`, `SAFE_MULTISIG`, `KEEPER_WALLET`, `MAINNET_MYRC`, `MAINNET_USDC`, `MAINNET_USDT`, `MAINNET_TEIZA` (optional: `MAINNET_WTTT`, `MAINNET_SUKUK`, `MAINNET_XAUM`, `MAINNET_CHAIN_ID`, `MAINNET_RPC_URL`).

```powershell
cd d:\teiza-app\contracts
forge script script/DeployMainnet.s.sol:DeployMainnet --rpc-url $env:MAINNET_RPC_URL --broadcast
```

After broadcast, have the Safe multisig call `acceptOwnership()` on each deployed contract and seed initial liquidity.

Explorer: https://explorer.devnet.teiza.com
