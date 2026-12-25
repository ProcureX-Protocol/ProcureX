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
$m = Get-Content $manifestPath -Raw | ConvertFrom-Json

$officialMyrc = $m.tokens.MYRC
$usdc = $m.tokens.USDC
$teiza = $m.tokens.TEIZA
$sukuk = $m.tokens.SUKUK
$xaum = $m.tokens.XAUm
$router = $m.router
$buyback = $m.buyback
$registry = $m.registry

# Reuse already-deployed Pioneer V2 from initial run (or override via PIONEER_V2 env var)
$newPioneer = if ($env:PIONEER_V2) { $env:PIONEER_V2 } else { "0x659Cc65b9B15Cf06571aeF10b2E9E1449ABD879C" }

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

Write-Host "Upgrading ProcureX Devnet to V2.9 (Option A: preserving existing Router, Buyback & 6 pools)..." -ForegroundColor Cyan
Write-Host "Deployer: $deployer" -ForegroundColor DarkGray
Write-Host "Existing Router:  $router" -ForegroundColor DarkGray
Write-Host "Existing Buyback: $buyback" -ForegroundColor DarkGray

# 1. Link existing Router -> Pioneer V2 (already deployed & configured)
Write-Host "[1/6] Wiring existing Router -> Pioneer V2 ($newPioneer)..." -ForegroundColor Cyan
Send-Tx $router "setPioneer(address)" @($newPioneer)
Send-Tx $newPioneer "setAuthorizedRouter(address)" @($router)
Write-Host "  -> Pioneer V2 wired: $newPioneer" -ForegroundColor Green

# 2. Deploy ProcureXTreasuryAndPrize V2.9 & repoint feeRecipient on all 6 existing pools
Write-Host "[2/6] Deploying ProcureXTreasuryAndPrize V2.9 & repointing all 6 pools..." -ForegroundColor Cyan
$newTreasury = Deploy-Contract "src/ProcureXTreasuryAndPrize.sol:ProcureXTreasuryAndPrize" @($deployer, "5000")
Send-Tx $newTreasury "setBuybackConfig(address,uint16)" @($buyback, "2000")
Send-Tx $newTreasury "setBuybackAsset(address)" @($officialMyrc)
$m.pools.PSObject.Properties | ForEach-Object {
    Write-Host "  -> Updating feeRecipient on $($_.Name) ($($_.Value))" -ForegroundColor DarkGray
    Send-Tx $_.Value "setFeeRecipient(address)" @($newTreasury)
}
Write-Host "  -> TreasuryPrize V2.9: $newTreasury" -ForegroundColor Green

# 3. Deploy 3 TWAB ProcureXVault V2 contracts & wire Pioneer + Treasury eligibility
Write-Host "[3/6] Deploying 3 TWAB ProcureXVault V2 vaults..." -ForegroundColor Cyan
$vMyrc = Deploy-Contract "src/ProcureXVault.sol:ProcureXVault" @("MYRC Sovereign Vault", "pxMYRC", $officialMyrc, "20000")
$vSukuk = Deploy-Contract "src/ProcureXVault.sol:ProcureXVault" @("Tokenized Sukuk Vault", "pxSUKUK", $sukuk, "25000")
$vXaum = Deploy-Contract "src/ProcureXVault.sol:ProcureXVault" @("XAUm Gold Prize Vault", "pxXAUm", $xaum, "15000")

foreach ($pair in @(@($vMyrc, $officialMyrc), @($vSukuk, $sukuk), @($vXaum, $xaum))) {
    $vAddr = $pair[0]
    $aAddr = $pair[1]
    Send-Tx $vAddr "setPioneer(address)" @($newPioneer)
    Send-Tx $newPioneer "setAuthorizedRecorder(address,bool)" @($vAddr, "true")
    Send-Tx $newTreasury "setPrizeVault(address,address)" @($aAddr, $vAddr)
}
Write-Host "  -> MYRC Vault V2:  $vMyrc" -ForegroundColor Green
Write-Host "  -> SUKUK Vault V2: $vSukuk" -ForegroundColor Green
Write-Host "  -> XAUm Vault V2:  $vXaum" -ForegroundColor Green

# 4. Deploy ProcureXPoolFactory V2.9 & ProcureXLaunchpad V2.9 (pointing to existing Router + new Treasury)
Write-Host "[4/6] Deploying ProcureXPoolFactory V2.9 & ProcureXLaunchpad V2.9..." -ForegroundColor Cyan
$newFactory = Deploy-Contract "src/ProcureXPoolFactory.sol:ProcureXPoolFactory" @()
$newLaunchpad = Deploy-Contract "src/ProcureXLaunchpad.sol:ProcureXLaunchpad" @($officialMyrc, $newTreasury, $newFactory, $router, $registry)
Send-Tx $newFactory "setLaunchpad(address)" @($newLaunchpad)
Send-Tx $registry "setVerified(address,bool,string)" @($newLaunchpad, "true", "did:teiza:procurex-launchpad-v29")
Send-Tx $registry "setVerified(address,bool,string)" @($newTreasury, "true", "did:teiza:procurex-treasury-v29")
Send-Tx $registry "setVerified(address,bool,string)" @($vSukuk, "true", "did:teiza:procurex-vault-sukuk-v29")
Send-Tx $registry "setVerified(address,bool,string)" @($vXaum, "true", "did:teiza:procurex-vault-xaum-v29")
Send-Tx $registry "setVerified(address,bool,string)" @($deployer, "true", "did:teiza:procurex-deployer")
Write-Host "  -> PoolFactory V2.9: $newFactory" -ForegroundColor Green
Write-Host "  -> Launchpad V2.9:   $newLaunchpad" -ForegroundColor Green

# 5. Configure multi-quote assets on Launchpad V2.9
Write-Host "[5/6] Configuring quote assets (USDC, TEIZA, SUKUK, XAUm)..." -ForegroundColor Cyan
$cfgSig = "configureQuoteAsset(address,bool,bool,uint8,string,uint256,uint256,uint256,uint256,uint256,uint256)"
Send-Tx $newLaunchpad $cfgSig @($usdc, "true", "false", "6", "USDC", "3500000000", "11000000000", "1100000000", "1100000000", "5000000", "100000000")
Send-Tx $newLaunchpad $cfgSig @($teiza, "true", "false", "18", "TEIZA", "8000000000000000000000", "25000000000000000000000", "2500000000000000000000", "2500000000000000000000", "12000000000000000000", "250000000000000000000")
Send-Tx $newLaunchpad $cfgSig @($sukuk, "true", "true", "18", "SUKUK", "35000000000000000000", "110000000000000000000", "11000000000000000000", "11000000000000000000", "50000000000000000", "1000000000000000000")
Send-Tx $newLaunchpad $cfgSig @($xaum, "true", "true", "18", "XAUm", "1500000000000000000", "4500000000000000000", "450000000000000000", "450000000000000000", "2000000000000000", "50000000000000000")

# 6. Seed 3 live multi-quote launches (NXAI/MYRC, ADS/USDC, AGAI/XAUm)
Write-Host "[6/6] Seeding 3 live multi-quote launches..." -ForegroundColor Cyan
$myrcBalRaw = (cast call $officialMyrc "balanceOf(address)(uint256)" $deployer --rpc-url $rpcUrl).Trim().Split(" ")[0]
$myrcBalWei = [System.Numerics.BigInteger]::Parse($myrcBalRaw)
$minBuyMyrc = [System.Numerics.BigInteger]::Parse("275000000000000000000")
$nxaiBuyWei = if ($myrcBalWei -ge $minBuyMyrc) { "250000000000000000000" } else { "0" }

Send-Tx $usdc "mint(address,uint256)" @($deployer, "2000000000")
Send-Tx $xaum "mint(address,uint256)" @($deployer, "1000000000000000000")
Send-Tx $officialMyrc "approve(address,uint256)" @($newLaunchpad, "500000000000000000000")
Send-Tx $usdc "approve(address,uint256)" @($newLaunchpad, "2000000000")
Send-Tx $xaum "approve(address,uint256)" @($newLaunchpad, "1000000000000000000")

$lbSig = "launchAndBuyWithQuote(address,string,string,string,address,uint256,uint256)"
Send-Tx $newLaunchpad $lbSig @($officialMyrc, "NEXA AI Index", "NXAI", '{"d":"Flagship AI index paired with official MYRC on TEIZA NEXA"}', $deployer, $nxaiBuyWei, $deadline)
Send-Tx $newLaunchpad $lbSig @($usdc, "ASEAN Dollar Synth", "ADS", '{"d":"Regional dollar liquidity token paired natively with 6-dec USDC"}', $deployer, "100000000", $deadline)
Send-Tx $newLaunchpad $lbSig @($xaum, "Aurelia Gold AI", "AGAI", '{"d":"Compliant RWA launch paired with allocated gold XAUm (SSDID)"}', $deployer, "50000000000000000", $deadline)

# Persist updated manifest
$m.version = "v2.9"
$m.pioneer = $newPioneer
$m.treasuryPrize = $newTreasury
$m.poolFactory = $newFactory
$m.launchpad = $newLaunchpad
$m.vaults."myrc-sovereign-vault" = $vMyrc
$m.vaults."tokenized-sukuk-vault" = $vSukuk
$m.vaults."xaum-gold-vault" = $vXaum
$m | ConvertTo-Json -Depth 10 | Set-Content -Path $manifestPath -Encoding UTF8

# Live on-chain verification
Write-Host "Verifying live V2.9 state on-chain..." -ForegroundColor Cyan
Write-Host "  minHoldSeconds(MYRC vault):       $(cast call $vMyrc 'minHoldSeconds()(uint64)' --rpc-url $rpcUrl)"
Write-Host "  requireRealActivityForReferral:   $(cast call $newPioneer 'requireRealActivityForReferral()(bool)' --rpc-url $rpcUrl)"
Write-Host "  prizeVaultByToken(MYRC):          $(cast call $newTreasury 'prizeVaultByToken(address)(address)' $officialMyrc --rpc-url $rpcUrl)"
Write-Host "  launchCount():                    $(cast call $newLaunchpad 'launchCount()(uint256)' --rpc-url $rpcUrl)"
Write-Host "V2.9 Upgrade Complete! Manifest updated at $manifestPath" -ForegroundColor Green
