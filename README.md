# ProcureX

Sovereign FX DEX, dual mode (Permissionless + ERC-3643/SSDID) liquidity hub, Shariah aligned 1:1 TWAB No Loss Prize Vaults, anti-Sybil Pioneer V2 points, automated buyback and burn, and V2.9 multi-quote / V3 fair launch token launchpad on **TEIZA NEXA Devnet** (`Chain ID 36854461`).

## Key Features

- **Sovereign FX StableSwap (`A=50`)**: Low slippage `MYRC/USDC` and `MYRC/USDT` corridors routed via `ProcureXRouter`.
- **Dual Mode Compliance**: Open permissionless rails alongside ERC-3643 / SSDID identity gated pools (`SUKUK/MYRC`, `XAUm/MYRC`).
- **V2.8 Multi-Quote & Stock/RWA Pairing Launchpad**:
  - Whitelisted multi-quote pairing across `MYRC` (18 dec), `USDC` (6 dec), `TEIZA` (18 dec), `SUKUK` (18 dec, SSDID), `XAUm` (18 dec, SSDID), and future tokenized stocks.
  - Fixed immutable `1,000,000` supply ERC-20 deployment via `ProcureXPoolFactory` in one transaction.
  - `70%` creator fee share paid strictly in the **paired quote asset** (zero creator token dumping).
  - `0.00%` price drop on graduation (excess uncirculated tokens burned to `0xdead`, initial LP permanently locked at `0xdead`).
  - Anti-snipe linear fee decay (`5%` to `1%` over 60s) and `5%` cumulative opening max wallet cap.
  - Two-way 2-hop and 3-hop Auto Zap (`buyWithToken` and `sellToToken`) with `minQuoteFromZap` MEV guard and permissionless post-graduation community LP.
- **50 / 30 / 20 Protocol Flywheel & Commit-Reveal Draws**: Protocol fees route via `ProcureXTreasuryAndPrize` V2.9 (`buybackAsset` gated) to Treasury (`50%` MYRC / `70%` non-MYRC), Weekly No Loss Prize Pool (`30%` per-token epochs with on-chain eligibility & commit-reveal verifiable seeds), and TWAP `TEIZA` Buyback & Burn (`20%` MYRC only).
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
| `USDC` (Test) | `0x00F91c83935292fDbECB12bcB8F9eb5CF9aDf539` |
| `USDT` (Test) | `0xba499b4d337027a159aa16EDA9d57c70358db8fc` |
| `TEIZA` (Test) | `0x9b4C84BB733764d087c8E8380619C3d85c87eD8b` |
| `SUKUK` (ERC-3643 Test) | `0x10046967C7a32AFc65D37f5E9a76D37790486eB3` |
| `XAUm` (ERC-3643 Test) | `0x763683Cf565f6b7e657BbDcbC67e516d492BEFC8` |
| `WTTT` | `0xa4C297d79Cd86b538AfC55Cf1AF0cca3C4DE550F` |
| `ComplianceRegistry` | `0xa2aF56b83e5dBd49A9a4B67AB9d9079E842D06f5` |
| `ProcureXFaucet` | `0xD381b98d61A726bBFdED3d45d6a211102F81B304` |
| `ProcureXPioneer` V2 | `0x659Cc65b9B15Cf06571aeF10b2E9E1449ABD879C` |
| `ProcureXRouter` | `0xD496f6FF5244c48940CFb32DAde0B57E657f6f3c` |
| `ProcureXTreasuryAndPrize` V2.9 | `0xE4dac5B4a39dB0C1CbeA4750b3734903aa6068e6` |
| `ProcureXPoolFactory` V2.9 | `0x340f63E987AEd10cef9D74127f4f1cd7243fc2c4` |
| `ProcureXLaunchpad` V2.9 | `0x7891F8592BAfA17f2480b55EbF0f610a56f35a2c` |
| `ProcureXBuyback` | `0x5375061A77cF15931aDF6Ec3078138cE61D42E19` |
| Pool `myrc-usdc` | `0x581f447920D7e8E34e3F7CC5C84FAC913C314fEF` |
| Pool `myrc-usdt` | `0xB47bDC8a47c8EC55477468d995759aD3f2a69400` |
| Pool `teiza-myrc` | `0xcCf5AD8f46740F5445f5A263Cb1f9bA569595277` |
| Pool `teiza-usdc` | `0x856F18b8A564e5F14D342817A3A7DFccce94BC49` |
| Pool `sukuk-myrc` | `0xD384c10851878A9695dE59D339127cB4B562949f` |
| Pool `xaum-myrc` | `0xF266fDd109738cAC5aB98dD732D19c1bC680c910` |
| Vault `myrc-sovereign-vault` V2 | `0x5e295024deF7cf3439a5859c794f4258869Eab7a` |
| Vault `tokenized-sukuk-vault` V2 | `0x35f3579CFE956f5d0abe9Be7373846333c6edF82` |
| Vault `xaum-gold-vault` V2 | `0x1bC37dbEC8A1a00a0B117fa1A4aB44F8366e9E0f` |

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
