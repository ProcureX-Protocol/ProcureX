# Swiez

Sovereign FX DEX, dual mode (Permissionless + ERC-3643/SSDID) liquidity hub, Shariah aligned 1:1 per-epoch TWAB No Loss Prize Vaults, anti-Sybil Pioneer V2.10 points, automated buyback and burn, and V2.10 multi-quote / V3 fair launch token launchpad on **TEIZA NEXA Devnet** (`Chain ID 36854461`).

## Key Features

- **Sovereign FX StableSwap (`A=50`)**: Low slippage `MYRC/USDC` and `MYRC/USDT` corridors routed via `SwiezRouter`.
- **Dual Mode Compliance**: Open permissionless rails alongside ERC-3643 / SSDID identity gated pools (`SUKUK/MYRC`, `XAUm/MYRC`).
- **V2.8 Multi-Quote & Stock/RWA Pairing Launchpad**:
  - Whitelisted multi-quote pairing across `MYRC` (18 dec), `USDC` (6 dec), `TTT` (`WTTT`, 18 dec), `SUKUK` (18 dec, SSDID), `XAUm` (18 dec, SSDID), and future tokenized stocks.
  - Fixed immutable `1,000,000` supply ERC-20 deployment via `SwiezPoolFactory` in one transaction.
  - `70%` creator fee share paid strictly in the **paired quote asset** (zero creator token dumping).
  - `0.00%` price drop on graduation (excess uncirculated tokens burned to `0xdead`, initial LP permanently locked at `0xdead`).
  - Anti-snipe linear fee decay (`5%` to `1%` over 60s) and `5%` cumulative opening max wallet cap.
  - Two-way 2-hop and 3-hop Auto Zap (`buyWithToken` and `sellToToken`) with `minQuoteFromZap` MEV guard and permissionless post-graduation community LP.
- **50 / 30 / 20 Protocol Flywheel & Commit-Reveal Draws**: Protocol fees route via `SwiezTreasuryAndPrize` V2.9 (`buybackAsset` gated) to Treasury (`50%` MYRC / `70%` non-MYRC), Weekly No Loss Prize Pool (`30%` per-token epochs with on-chain eligibility & commit-reveal verifiable seeds), and TWAP `TTT` (`WTTT`) Buyback & Burn (`20%` MYRC only).
- **1:1 TWAB Prize Vaults (V2)**: `MYRC`, `SUKUK`, and `XAUm` vaults with cumulative ticket-seconds accumulator, 24h anti-snipe minimum hold window (`isDrawEligible`), and unstoppable withdrawals even if deposits pause.
- **Pioneer V2 (Anti-Sybil Points)**: Volume-gated points with multi-recorder hooks (Router + Vaults) and real-activity-gated referrals (`requireRealActivityForReferral = true`).
- **AI & Agent Ready**: Dynamic `/llms.txt`, `/llms-full.txt`, and built-in non-custodial Streamable HTTP MCP server at `/api/mcp`.

## Network & Live Devnet Contracts

- **Network**: TEIZA NEXA Devnet
- **Chain ID**: `36854461` (`0x232541d`)
- **RPC**: `https://rpc.devnet.teiza.com`
- **Explorer**: `https://explorer.devnet.teiza.com`
- **TTT Faucet**: `https://faucet.devnet.teiza.com`

| Contract | Address |
| --- | --- |
| `MYRC` (Official Devnet) | `0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e` |
| `USDC` (Test) | `0x7aeA1196116718Eb1b9dB91CeFBE952E13575c78` |
| `USDT` (Test) | `0x97b3dfc0029BdF878dC0FE2c0196C06eB0db6d97` |
| `TTT` (`WTTT` Native Wrapper) | `0x96531caC800b0Cd3281812e370024dc4eF44DB08` |
| `SUKUK` (ERC-3643 Test) | `0x6FdaeC608892735d4a6026690066ABA6d9a1B236` |
| `XAUm` (ERC-3643 Test) | `0xA971527B4a2a6c483dCE3dDdA3933A48be9a7027` |
| `WTTT` | `0x96531caC800b0Cd3281812e370024dc4eF44DB08` |
| `ComplianceRegistry` | `0xDa11365b7bDC8c686C04c1797826Afc77084218A` |
| `SwiezFaucet` | `0x7CA89fC349ABD66cf0CbF16A587B95FF411EbEFa` |
| `SwiezPioneer` V2.10 | `0x8F90654015C399EE541e95A695243f833E8DB955` |
| `SwiezRouter` V2.10 | `0x8B526AA533e77658b3A57c2bE1F2501cd58373fa` |
| `SwiezTreasuryAndPrize` V2.10 | `0x95dA7E8F38D1b096F3251A57b2955be13cf9e5d5` |
| `SwiezPoolFactory` V2.10 | `0x1049749Cb4976cCcE460310a93895687bEB515CA` |
| `SwiezLaunchpad` V2.10 | `0xeC6f78Ca88629dAE99e9Ad4d7c3893905ec87be1` |
| `SwiezBuyback` | `0x3D1058e3A8A909B1c349740fe7943CC0c2985B51` |
| Pool `myrc-usdc` | `0x4c5A7aac50F87A0fADa57133f7709076b11a87D6` |
| Pool `myrc-usdt` | `0x88f25F638Bd8ca74A7262BE3Be4b656D684F1516` |
| Pool `ttt-myrc` | `0xe3728fF7E529eBeB1543F7C1190f7927af8a3B21` |
| Pool `ttt-usdc` | `0x708F1CA0065d8d72e12fa83bf8d3777A84377470` |
| Pool `sukuk-myrc` | `0xe643179c53920Ce3bcE1760A4562fbB870A64064` |
| Pool `xaum-myrc` | `0xe2bCe83A65E38e4d4c855ECb9358670Dd2A62D4D` |
| Vault `myrc-sovereign-vault` (`swMYRC`) | `0x4f07ed6B67C47169461B5848aebA6cdAe6C4dc68` |
| Vault `tokenized-sukuk-vault` (`swSUKUK`) | `0x07e8Dd2c88Df56A57bfF5B839f01cDAe7D2cFBD5` |
| Vault `xaum-gold-vault` (`swXAUm`) | `0x0b3924e09C01301Bff7baFA059cb7F4113E782Dd` |

Source of truth: [`contracts/deployments/teiza-devnet.json`](contracts/deployments/teiza-devnet.json).

## Quickstart

### 1. Smart Contracts (`contracts/`)

```powershell
cd contracts
forge test
```

See [`contracts/README.md`](contracts/README.md) for deployment scripts (`deploy.ps1`, `deploy-launchpad.ps1`) and the hourly automated buyback keeper (`script/keeper-buyback.mjs`).

### 2. Web App (`web/`)

```powershell
cd web
npm install
npm run dev
```

For production build:

```powershell
npm run build
npm run start
```

Optional environment variable in `web/.env.local`:
- `PINATA_JWT`: enables pinning uploaded token logos and metadata JSON to IPFS via `/api/ipfs` (falls back to inline JSON metadata when unset).

## Deploy to Cloudflare Workers

The web app is preconfigured for Cloudflare Workers with [`vinext`](https://github.com/cloudflare/vinext), [`web/vite.config.ts`](web/vite.config.ts), and [`web/wrangler.jsonc`](web/wrangler.jsonc). All public TEIZA NEXA Devnet contract addresses are preconfigured in [`web/.env.production`](web/.env.production) and `web/wrangler.jsonc` (`vars`), with zero secrets committed.

### Option A: Cloudflare Workers Builds (GitHub Integration)

1. In the Cloudflare Dashboard, open **Workers & Pages** and create a Worker by importing `https://github.com/ProcureX-Protocol/ProcureX.git`.
2. Set the build configuration:
   - **Root directory**: `web`
   - **Build command**: `npm run build`
   - **Deploy command**: `npm run deploy`
3. (Optional) Under **Settings -> Variables and Secrets**, add `PINATA_JWT` as a secret to enable IPFS logo and metadata pinning via `/api/ipfs` (inline JSON metadata works without it).

### Option B: CLI Deploy

```powershell
cd web
npx wrangler login
npm run build
npm run deploy
```

To enable Pinata IPFS uploads on the deployed Worker:

```powershell
npx wrangler secret put PINATA_JWT
```

## Documentation, `llms.txt` & MCP

- **In-app docs**: `/docs`
- **LLM index**: `/llms.txt`
- **Full machine readable spec**: `/llms-full.txt`
- **Non-custodial MCP server**: `POST /api/mcp` (`GET /api/mcp` for discovery JSON)

MCP tools exposed (zero private keys ever touch the server):
1. `get_protocol_overview`
2. `list_pools`
3. `quote_swap`
4. `list_launches`
5. `get_token_details`
6. `build_unsigned_tx` (returns unsigned `to`, `data`, `value` calldata only)
