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
if ($LASTEXITCODE -ne 0 -or -not $deployer) { Write-Error "Failed to resolve deployer address" }

$officialMyrc = "0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e"
$zeroAddr = "0x0000000000000000000000000000000000000000"
$myrcScale = "225199864880081072"
$usd6Scale = "1000000000000000000000000000000"

$m = Get-Content $manifestPath -Raw | ConvertFrom-Json
$usdc = $m.tokens.USDC
$usdt = $m.tokens.USDT
$teiza = $m.tokens.TEIZA
$sukuk = $m.tokens.SUKUK
$xaum = $m.tokens.XAUm
$registry = $m.registry
$pioneer = $m.pioneer
$treasuryPrize = $m.treasuryPrize
$poolFactory = $m.poolFactory
$poolTeizaUsdc = $m.pools."teiza-usdc"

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

Write-Host "Migrating ProcureX Devnet to OFFICIAL MYRC: $officialMyrc" -ForegroundColor Cyan
Write-Host "Deployer: $deployer" -ForegroundColor DarkGray

# 1. Verify deployer holds >= 60,050 official MYRC
$balRaw = (cast call $officialMyrc "balanceOf(address)(uint256)" $deployer --rpc-url $rpcUrl).Trim()
$balStr = ($balRaw -split "\s+")[0]
$myrcBal = [System.Numerics.BigInteger]::Parse($balStr)
$needWei = [System.Numerics.BigInteger]::Parse("60050000000000000000000")
if ($myrcBal -lt $needWei) {
    Write-Error "Deployer official MYRC balance ($balStr) is below required 60,050 MYRC"
    exit 1
}

# 2. Deploy new ProcureXFaucet (skips minting official MYRC; mints USDC/USDT/TEIZA/SUKUK/XAUm + SSDID)
Write-Host "[1/8] Deploying ProcureXFaucet (official MYRC compatible)..." -ForegroundColor Cyan
$newFaucet = Deploy-Contract "src/ProcureXFaucet.sol:ProcureXFaucet" @($zeroAddr, $usdc, $usdt, $teiza, $sukuk, $xaum, $registry)
Send-Tx $registry "setAuthorizedFaucet(address)" @($newFaucet)
Send-Tx $usdc "setMinter(address,bool)" @($newFaucet, "true")
Send-Tx $usdt "setMinter(address,bool)" @($newFaucet, "true")
Send-Tx $teiza "setMinter(address,bool)" @($newFaucet, "true")
Send-Tx $sukuk "setMinter(address,bool)" @($newFaucet, "true")
Send-Tx $xaum "setMinter(address,bool)" @($newFaucet, "true")

# 3. Deploy new ProcureXRouter
Write-Host "[2/8] Deploying ProcureXRouter..." -ForegroundColor Cyan
$newRouter = Deploy-Contract "src/ProcureXRouter.sol:ProcureXRouter" @()
Send-Tx $newRouter "setPioneer(address)" @($pioneer)
Send-Tx $pioneer "setAuthorizedRouter(address)" @($newRouter)

# 4. Deploy 5 new MYRC pools
Write-Host "[3/8] Deploying 5 official-MYRC ProcureXPool contracts..." -ForegroundColor Cyan
$pMyrcUsdc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($officialMyrc, $usdc, "5", "false", $zeroAddr, "true", "50", $myrcScale, $usd6Scale)
$pMyrcUsdt = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($officialMyrc, $usdt, "5", "false", $zeroAddr, "true", "50", $myrcScale, $usd6Scale)
$pTeizaMyrc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($teiza, $officialMyrc, "30", "false", $zeroAddr, "false", "0", "0", "0")
$pTeizaUsdc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($teiza, $usdc, "30", "false", $zeroAddr, "false", "0", "0", "0")
$pSukukMyrc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($sukuk, $officialMyrc, "10", "true", $registry, "false", "0", "0", "0")
$pXaumMyrc = Deploy-Contract "src/ProcureXPool.sol:ProcureXPool" @($xaum, $officialMyrc, "15", "true", $registry, "false", "0", "0", "0")

# Bind all 6 fresh pools to new router & treasuryPrize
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
    Send-Tx $p.addr "setFeeRecipient(address)" @($treasuryPrize)
    Send-Tx $newRouter "registerPool(address)" @($p.addr)
}

# 5. Mint counterpart test tokens & seed 5 official-MYRC pools (60,000 MYRC total)
Write-Host "[4/8] Minting counterpart test tokens & seeding 60,000 official MYRC..." -ForegroundColor Cyan
$amtUsdc = "5630000000"
$amtUsdt = "3378000000"
$amtTeiza = "5362000000000000000000"
$amtSukuk = "11000000000000000000"
$amtXaum = "426500000000000000"

$mMyrcUsdc = "25000000000000000000000"
$mMyrcUsdt = "15000000000000000000000"
$mTeizaMyrc = "10000000000000000000000"
$mSukukMyrc = "5000000000000000000000"
$mXaumMyrc = "5000000000000000000000"

Send-Tx $usdc "mint(address,uint256)" @($deployer, $amtUsdc)
Send-Tx $usdt "mint(address,uint256)" @($deployer, $amtUsdt)
Send-Tx $teiza "mint(address,uint256)" @($deployer, $amtTeiza)
Send-Tx $sukuk "mint(address,uint256)" @($deployer, $amtSukuk)
Send-Tx $xaum "mint(address,uint256)" @($deployer, $amtXaum)

$deadline = ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 3600).ToString()

function Seed-Pool($tokA, $tokB, $poolAddr, $aWei, $bWei, $label) {
    Write-Host "  -> seeding $label" -ForegroundColor DarkGray
    Send-Tx $tokA "approve(address,uint256)" @($poolAddr, $aWei)
    Send-Tx $tokB "approve(address,uint256)" @($poolAddr, $bWei)
    Send-Tx $poolAddr "addLiquidity(uint256,uint256,uint256,uint256,address,uint256)" @($aWei, $bWei, $aWei, $bWei, $deployer, $deadline)
}

Seed-Pool $officialMyrc $usdc $pMyrcUsdc $mMyrcUsdc $amtUsdc "myrc-usdc (25,000 MYRC + 5,630 USDC)"
Seed-Pool $officialMyrc $usdt $pMyrcUsdt $mMyrcUsdt $amtUsdt "myrc-usdt (15,000 MYRC + 3,378 USDT)"
Seed-Pool $teiza $officialMyrc $pTeizaMyrc $amtTeiza $mTeizaMyrc "teiza-myrc (5,362 TEIZA + 10,000 MYRC)"
Seed-Pool $sukuk $officialMyrc $pSukukMyrc $amtSukuk $mSukukMyrc "sukuk-myrc (11 SUKUK + 5,000 MYRC)"
Seed-Pool $xaum $officialMyrc $pXaumMyrc $amtXaum $mXaumMyrc "xaum-myrc (0.4265 XAUm + 5,000 MYRC)"

# 6. Deploy new MYRC Sovereign Vault
Write-Host "[5/8] Deploying MYRC Sovereign Vault (official MYRC)..." -ForegroundColor Cyan
$newVaultMyrc = Deploy-Contract "src/ProcureXVault.sol:ProcureXVault" @("MYRC Sovereign Vault", "pxMYRC", $officialMyrc, "20000")

# 7. Deploy new ProcureXBuyback & wire to TreasuryAndPrize
Write-Host "[6/8] Deploying ProcureXBuyback & wiring 20% split..." -ForegroundColor Cyan
$newBuyback = Deploy-Contract "src/ProcureXBuyback.sol:ProcureXBuyback" @($newRouter, $officialMyrc, $teiza)
Send-Tx $treasuryPrize "setBuybackConfig(address,uint16)" @($newBuyback, "2000")

# 8. Deploy new ProcureXLaunchpad V2.6, authorize on PoolFactory, seed NXAI & ATR
Write-Host "[7/8] Deploying ProcureXLaunchpad V2.6 & seeding NXAI / ATR..." -ForegroundColor Cyan
$newLaunchpad = Deploy-Contract "src/ProcureXLaunchpad.sol:ProcureXLaunchpad" @($officialMyrc, $treasuryPrize, $poolFactory, $newRouter)
Send-Tx $poolFactory "setLaunchpad(address)" @($newLaunchpad)

$seedFeeTotal = "50000000000000000000"
Send-Tx $officialMyrc "approve(address,uint256)" @($newLaunchpad, $seedFeeTotal)
$nxaiMeta = '{"d":"Sovereign AI and compute index on TEIZA NEXA.","w":"https://teiza.com"}'
$atrMeta = '{"d":"Digital Trade Corridor token backed by official MYRC liquidity.","w":"https://teiza.com"}'
Send-Tx $newLaunchpad "launchToken(string,string,string)" @("NEXA AI Index", "NXAI", $nxaiMeta)
Send-Tx $newLaunchpad "launchToken(string,string,string)" @("ASEAN Trade Rail", "ATR", $atrMeta)

# 9. Sync manifest & web/.env.local
Write-Host "[8/8] Syncing deployments/teiza-devnet.json and web/.env.local..." -ForegroundColor Cyan
$m.tokens.MYRC = $officialMyrc
$m.faucet = $newFaucet
$m.router = $newRouter
$m.pools."myrc-usdc" = $pMyrcUsdc
$m.pools."myrc-usdt" = $pMyrcUsdt
$m.pools."teiza-myrc" = $pTeizaMyrc
$m.pools."sukuk-myrc" = $pSukukMyrc
$m.pools."xaum-myrc" = $pXaumMyrc
$m.vaults."myrc-sovereign-vault" = $newVaultMyrc
$m.launchpad = $newLaunchpad
$m.buyback = $newBuyback
$m | ConvertTo-Json -Depth 6 | Set-Content -Path $manifestPath -Encoding UTF8

$webEnvPath = Join-Path $scriptDir "..\web\.env.local"
$updates = @{
    "NEXT_PUBLIC_ADDR_MYRC" = $officialMyrc
    "NEXT_PUBLIC_ADDR_FAUCET" = $newFaucet
    "NEXT_PUBLIC_ADDR_ROUTER" = $newRouter
    "NEXT_PUBLIC_ADDR_POOL_MYRC_USDC" = $pMyrcUsdc
    "NEXT_PUBLIC_ADDR_POOL_MYRC_USDT" = $pMyrcUsdt
    "NEXT_PUBLIC_ADDR_POOL_TEIZA_MYRC" = $pTeizaMyrc
    "NEXT_PUBLIC_ADDR_POOL_SUKUK_MYRC" = $pSukukMyrc
    "NEXT_PUBLIC_ADDR_POOL_XAUM_MYRC" = $pXaumMyrc
    "NEXT_PUBLIC_ADDR_VAULT_MYRC" = $newVaultMyrc
    "NEXT_PUBLIC_ADDR_LAUNCHPAD" = $newLaunchpad
    "NEXT_PUBLIC_ADDR_BUYBACK" = $newBuyback
}

$existing = if (Test-Path $webEnvPath) { Get-Content $webEnvPath } else { @() }
$keysPattern = "^(" + (($updates.Keys | ForEach-Object { [regex]::Escape($_) }) -join "|") + ")="
$filtered = $existing | Where-Object { $_ -notmatch $keysPattern }
foreach ($k in $updates.Keys) {
    $filtered += "$k=$($updates[$k])"
}
Set-Content -Path $webEnvPath -Value $filtered -Encoding UTF8

Write-Host ""
Write-Host "MIGRATION COMPLETE!" -ForegroundColor Green
Write-Host "OFFICIAL_MYRC=$officialMyrc" -ForegroundColor Green
Write-Host "FAUCET=$newFaucet" -ForegroundColor Green
Write-Host "ROUTER=$newRouter" -ForegroundColor Green
Write-Host "POOL_MYRC_USDC=$pMyrcUsdc" -ForegroundColor Green
Write-Host "POOL_MYRC_USDT=$pMyrcUsdt" -ForegroundColor Green
Write-Host "POOL_TEIZA_MYRC=$pTeizaMyrc" -ForegroundColor Green
Write-Host "POOL_SUKUK_MYRC=$pSukukMyrc" -ForegroundColor Green
Write-Host "POOL_XAUM_MYRC=$pXaumMyrc" -ForegroundColor Green
Write-Host "VAULT_MYRC=$newVaultMyrc" -ForegroundColor Green
Write-Host "LAUNCHPAD=$newLaunchpad" -ForegroundColor Green
Write-Host "BUYBACK=$newBuyback" -ForegroundColor Green
