$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

$envFile = Join-Path $scriptDir ".env"
$manifestPath = Join-Path $scriptDir "deployments\teiza-devnet.json"
if (-not (Test-Path $envFile)) { Write-Error "Missing $envFile" }
if (-not (Test-Path $manifestPath)) { Write-Error "Missing $manifestPath" }

$envVars = @{}
Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
        $parts = $line.Split("=", 2)
        $envVars[$parts[0].Trim()] = $parts[1].Trim()
    }
}

$privateKey = $envVars["PRIVATE_KEY"]
$rpcUrl = if ($envVars["TEIZA_RPC_URL"]) { $envVars["TEIZA_RPC_URL"] } else { "https://rpc.devnet.teiza.com" }
if (-not $privateKey -or $privateKey -match "PASTE_YOUR_PRIVATE_KEY") { Write-Error "Invalid PRIVATE_KEY in .env" }
if (-not $privateKey.StartsWith("0x")) { $privateKey = "0x$privateKey" }

$deployer = (cast wallet address --private-key $privateKey).Trim()
$zeroAddr = "0x0000000000000000000000000000000000000000"
$myrcScale = "225199864880081072"
$usd6Scale = "1000000000000000000000000000000"

$m = Get-Content $manifestPath -Raw | ConvertFrom-Json
$officialMyrc = $m.tokens.MYRC
$usdc = $m.tokens.USDC
$usdt = $m.tokens.USDT
$teiza = $m.tokens.TEIZA
$sukuk = $m.tokens.SUKUK
$xaum = $m.tokens.XAUm
$registry = $m.registry

function Send-Tx($to, $sig, [string[]]$argsList) {
    $all = @("send", $to, $sig) + $argsList + @("--rpc-url", $rpcUrl, "--private-key", $privateKey, "--legacy")
    & cast @all | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Error "cast send failed: $to $sig"
        exit 1
    }
}

function Deploy-Contract($target, [string[]]$ctorArgs) {
    $all = @("create", $target, "--rpc-url", $rpcUrl, "--private-key", $privateKey, "--legacy", "--broadcast", "--json")
    if ($ctorArgs.Count -gt 0) {
        $all += "--constructor-args"
        $all += $ctorArgs
    }
    $out = & forge @all
    if ($LASTEXITCODE -ne 0) {
        Write-Error "forge create failed: $target"
        exit 1
    }
    return ($out | ConvertFrom-Json).deployedTo
}

$deadline = ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 3600).ToString()

Write-Host "Upgrading ProcureX Devnet to V2.7 Security-Hardened Suite..." -ForegroundColor Cyan
Write-Host "Deployer: $deployer" -ForegroundColor DarkGray

# 1. Reclaim deployer's LP from the current 6 pools so zero official MYRC is wasted
Write-Host "[1/8] Reclaiming deployer LP from existing 6 pools..." -ForegroundColor Cyan
$m.pools.PSObject.Properties | ForEach-Object {
    $pName = $_.Name
    $pAddr = $_.Value
    $sharesRaw = (cast call $pAddr "shares(address)(uint256)" $deployer --rpc-url $rpcUrl).Trim()
    $sharesStr = ($sharesRaw -split "\s+")[0]
    $sharesBi = [System.Numerics.BigInteger]::Parse($sharesStr)
    if ($sharesBi -gt 0) {
        Write-Host "  -> removing $sharesStr shares from $pName ($pAddr)" -ForegroundColor DarkGray
        Send-Tx $pAddr "removeLiquidity(uint256,uint256,uint256,address,uint256)" @($sharesStr, "0", "0", $deployer, $deadline)
    }
}

# Verify deployer holds >= 60,050 official MYRC after reclaim
$balRaw = (cast call $officialMyrc "balanceOf(address)(uint256)" $deployer --rpc-url $rpcUrl).Trim()
$balStr = ($balRaw -split "\s+")[0]
$myrcBal = [System.Numerics.BigInteger]::Parse($balStr)
Write-Host "  -> deployer official MYRC after reclaim: $balStr" -ForegroundColor DarkGray
$needWei = [System.Numerics.BigInteger]::Parse("60050000000000000000000")
$seedScale = 1
if ($myrcBal -lt $needWei) {
    Write-Error "Deployer official MYRC ($balStr) is below 60,050 MYRC"
    exit 1
}

# 2. Deploy hardened Pioneer (M-4 daily cap), TreasuryAndPrize (H-3 per-token draw), PoolFactory (H-2 immediate owner)
Write-Host "[2/8] Deploying Pioneer, TreasuryAndPrize (H-3), PoolFactory (H-2)..." -ForegroundColor Cyan
$newPioneer = Deploy-Contract "src/ProcureXPioneer.sol:ProcureXPioneer" @()
$newTp = Deploy-Contract "src/ProcureXTreasuryAndPrize.sol:ProcureXTreasuryAndPrize" @($deployer, "5000")
$newFactory = Deploy-Contract "src/ProcureXPoolFactory.sol:ProcureXPoolFactory" @()

# 3. Deploy hardened Router (M-3 received-balance addLiquidity) & bind to Pioneer
Write-Host "[3/8] Deploying ProcureXRouter (M-3)..." -ForegroundColor Cyan
$newRouter = Deploy-Contract "src/ProcureXRouter.sol:ProcureXRouter" @()
Send-Tx $newRouter "setPioneer(address)" @($newPioneer)
Send-Tx $newPioneer "setAuthorizedRouter(address)" @($newRouter)

# 4. Deploy 6 hardened ProcureXPool contracts (H-1 reverse ERC-3643 multi-hop + M-1 overflow-safe _computeD)
Write-Host "[4/8] Deploying 6 hardened ProcureXPool contracts (H-1, M-1)..." -ForegroundColor Cyan
$pMyrcUsdc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($officialMyrc, $usdc, "5", "false", $zeroAddr, "true", "50", $myrcScale, $usd6Scale)
$pMyrcUsdt = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($officialMyrc, $usdt, "5", "false", $zeroAddr, "true", "50", $myrcScale, $usd6Scale)
$pTeizaMyrc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($teiza, $officialMyrc, "30", "false", $zeroAddr, "false", "0", "0", "0")
$pTeizaUsdc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($teiza, $usdc, "30", "false", $zeroAddr, "false", "0", "0", "0")
$pSukukMyrc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($sukuk, $officialMyrc, "10", "true", $registry, "false", "0", "0", "0")
$pXaumMyrc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($xaum, $officialMyrc, "15", "true", $registry, "false", "0", "0", "0")

$allPools = @(
    @{ name = "myrc-usdc"; addr = $pMyrcUsdc },
    @{ name = "myrc-usdt"; addr = $pMyrcUsdt },
    @{ name = "teiza-myrc"; addr = $pTeizaMyrc },
    @{ name = "teiza-usdc"; addr = $pTeizaUsdc },
    @{ name = "sukuk-myrc"; addr = $pSukukMyrc },
    @{ name = "xaum-myrc"; addr = $pXaumMyrc }
)
foreach ($p in $allPools) {
    Write-Host "  -> binding $($p.name) ($($p.addr))" -ForegroundColor DarkGray
    Send-Tx $p.addr "setRouter(address)" @($newRouter)
    Send-Tx $p.addr "setFeeRecipient(address)" @($newTp)
    Send-Tx $newRouter "registerPool(address)" @($p.addr)
}

# 5. Seed all 6 pools with 60,000 official MYRC + test counterparts (top up tiny rounding dust if needed)
Write-Host "[5/8] Seeding 6 hardened pools with 60,000 official MYRC..." -ForegroundColor Cyan
Send-Tx $usdc "mint(address,uint256)" @($deployer, "47630000000")
Send-Tx $usdt "mint(address,uint256)" @($deployer, "3378000000")
Send-Tx $teiza "mint(address,uint256)" @($deployer, "105362000000000000000000")
Send-Tx $sukuk "mint(address,uint256)" @($deployer, "11000000000000000000")
Send-Tx $xaum "mint(address,uint256)" @($deployer, "426500000000000000")

function Seed-Pool($tokA, $tokB, $poolAddr, $aWei, $bWei, $label) {
    Write-Host "  -> seeding $label" -ForegroundColor DarkGray
    Send-Tx $tokA "approve(address,uint256)" @($poolAddr, $aWei)
    Send-Tx $tokB "approve(address,uint256)" @($poolAddr, $bWei)
    Send-Tx $poolAddr "addLiquidity(uint256,uint256,uint256,uint256,address,uint256)" @($aWei, $bWei, $aWei, $bWei, $deployer, $deadline)
}

Seed-Pool $officialMyrc $usdc $pMyrcUsdc "25000000000000000000000" "5630000000" "myrc-usdc (25,000 MYRC + 5,630 USDC)"
Seed-Pool $officialMyrc $usdt $pMyrcUsdt "15000000000000000000000" "3378000000" "myrc-usdt (15,000 MYRC + 3,378 USDT)"
Seed-Pool $teiza $officialMyrc $pTeizaMyrc "5362000000000000000000" "10000000000000000000000" "teiza-myrc (5,362 TEIZA + 10,000 MYRC)"
Seed-Pool $teiza $usdc $pTeizaUsdc "100000000000000000000000" "42000000000" "teiza-usdc (100,000 TEIZA + 42,000 USDC)"
Seed-Pool $sukuk $officialMyrc $pSukukMyrc "11000000000000000000" "5000000000000000000000" "sukuk-myrc (11 SUKUK + 5,000 MYRC)"
Seed-Pool $xaum $officialMyrc $pXaumMyrc "426500000000000000" "5000000000000000000000" "xaum-myrc (0.4265 XAUm + 5,000 MYRC)"

# 6. Deploy hardened Buyback (C-1 onlyKeeper + minMyrcPerBuyback) & wire 20% split
Write-Host "[6/8] Deploying ProcureXBuyback (C-1) & wiring 20% split..." -ForegroundColor Cyan
$newBuyback = Deploy-Contract "src/ProcureXBuyback.sol:ProcureXBuyback" @($newRouter, $officialMyrc, $teiza)
Send-Tx $newTp "setBuybackConfig(address,uint16)" @($newBuyback, "2000")

# 7. Deploy hardened Launchpad V2.7 (C-2, M-2, L-2) & authorize on PoolFactory
Write-Host "[7/8] Deploying ProcureXLaunchpad V2.7 & seeding NXAI / ATR..." -ForegroundColor Cyan
$newLaunchpad = Deploy-Contract "src/ProcureXLaunchpad.sol:ProcureXLaunchpad" @($officialMyrc, $newTp, $newFactory, $newRouter)
Send-Tx $newFactory "setLaunchpad(address)" @($newLaunchpad)

Send-Tx $officialMyrc "approve(address,uint256)" @($newLaunchpad, "50000000000000000000")
$nxaiMeta = '{"d":"Sovereign AI and compute index on TEIZA NEXA.","w":"https://teiza.com"}'
$atrMeta = '{"d":"Digital Trade Corridor token backed by official MYRC liquidity.","w":"https://teiza.com"}'
Send-Tx $newLaunchpad "launchToken(string,string,string)" @("NEXA AI Index", "NXAI", $nxaiMeta)
Send-Tx $newLaunchpad "launchToken(string,string,string)" @("ASEAN Trade Rail", "ATR", $atrMeta)

# 8. Sync manifest & web/.env.local
Write-Host "[8/8] Syncing deployments/teiza-devnet.json and web/.env.local..." -ForegroundColor Cyan
$m.version = "v2.7"
$m.pioneer = $newPioneer
$m.treasuryPrize = $newTp
$m.poolFactory = $newFactory
$m.router = $newRouter
$m.pools."myrc-usdc" = $pMyrcUsdc
$m.pools."myrc-usdt" = $pMyrcUsdt
$m.pools."teiza-myrc" = $pTeizaMyrc
$m.pools."teiza-usdc" = $pTeizaUsdc
$m.pools."sukuk-myrc" = $pSukukMyrc
$m.pools."xaum-myrc" = $pXaumMyrc
$m.buyback = $newBuyback
$m.launchpad = $newLaunchpad
$m | ConvertTo-Json -Depth 6 | Set-Content -Path $manifestPath -Encoding UTF8

$webEnvPath = Join-Path $scriptDir "..\web\.env.local"
$updates = @{
    "NEXT_PUBLIC_ADDR_PIONEER" = $newPioneer
    "NEXT_PUBLIC_ADDR_TREASURY_PRIZE" = $newTp
    "NEXT_PUBLIC_ADDR_ROUTER" = $newRouter
    "NEXT_PUBLIC_ADDR_POOL_MYRC_USDC" = $pMyrcUsdc
    "NEXT_PUBLIC_ADDR_POOL_MYRC_USDT" = $pMyrcUsdt
    "NEXT_PUBLIC_ADDR_POOL_TEIZA_MYRC" = $pTeizaMyrc
    "NEXT_PUBLIC_ADDR_POOL_TEIZA_USDC" = $pTeizaUsdc
    "NEXT_PUBLIC_ADDR_POOL_SUKUK_MYRC" = $pSukukMyrc
    "NEXT_PUBLIC_ADDR_POOL_XAUM_MYRC" = $pXaumMyrc
    "NEXT_PUBLIC_ADDR_BUYBACK" = $newBuyback
    "NEXT_PUBLIC_ADDR_LAUNCHPAD" = $newLaunchpad
}

$existing = if (Test-Path $webEnvPath) { Get-Content $webEnvPath } else { @() }
$keysPattern = "^(" + (($updates.Keys | ForEach-Object { [regex]::Escape($_) }) -join "|") + ")="
$filtered = $existing | Where-Object { $_ -notmatch $keysPattern }
foreach ($k in $updates.Keys) {
    $filtered += "$k=$($updates[$k])"
}
Set-Content -Path $webEnvPath -Value $filtered -Encoding UTF8

Write-Host ""
Write-Host "V2_7_HARDENED_UPGRADE_DONE" -ForegroundColor Green
Write-Host "PIONEER=$newPioneer" -ForegroundColor Green
Write-Host "TREASURY_PRIZE=$newTp" -ForegroundColor Green
Write-Host "POOL_FACTORY=$newFactory" -ForegroundColor Green
Write-Host "ROUTER=$newRouter" -ForegroundColor Green
Write-Host "POOL_MYRC_USDC=$pMyrcUsdc" -ForegroundColor Green
Write-Host "POOL_MYRC_USDT=$pMyrcUsdt" -ForegroundColor Green
Write-Host "POOL_TEIZA_MYRC=$pTeizaMyrc" -ForegroundColor Green
Write-Host "POOL_TEIZA_USDC=$pTeizaUsdc" -ForegroundColor Green
Write-Host "POOL_SUKUK_MYRC=$pSukukMyrc" -ForegroundColor Green
Write-Host "POOL_XAUM_MYRC=$pXaumMyrc" -ForegroundColor Green
Write-Host "BUYBACK=$newBuyback" -ForegroundColor Green
Write-Host "LAUNCHPAD=$newLaunchpad" -ForegroundColor Green
