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
$registry = $m.registry
$buyback = $m.buyback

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

Write-Host "Upgrading ProcureX Devnet to V2.8 Multi-Quote & Stock/RWA Pairing..." -ForegroundColor Cyan
Write-Host "Deployer: $deployer" -ForegroundColor DarkGray

# 1. Deploy ProcureXTreasuryAndPrize V2.8 (with buybackAsset gate)
Write-Host "[1/6] Deploying ProcureXTreasuryAndPrize V2.8..." -ForegroundColor Cyan
$newTreasury = Deploy-Contract "src/ProcureXTreasuryAndPrize.sol:ProcureXTreasuryAndPrize" @($deployer, "5000")
Send-Tx $newTreasury "setBuybackConfig(address,uint16)" @($buyback, "2000")
Send-Tx $newTreasury "setBuybackAsset(address)" @($officialMyrc)
Write-Host "  -> TreasuryAndPrize V2.8: $newTreasury" -ForegroundColor Green

# 2. Repoint all 6 existing pools' feeRecipient -> newTreasury (preserving 60,000 official MYRC liquidity!)
Write-Host "[2/6] Updating feeRecipient on all 6 existing pools..." -ForegroundColor Cyan
$m.pools.PSObject.Properties | ForEach-Object {
    Write-Host "  -> $($_.Name) ($($_.Value))" -ForegroundColor DarkGray
    Send-Tx $_.Value "setFeeRecipient(address)" @($newTreasury)
}

# 3. Deploy ProcureXPoolFactory V2.8 & ProcureXLaunchpad V2.8
Write-Host "[3/6] Deploying ProcureXPoolFactory V2.8 & ProcureXLaunchpad V2.8..." -ForegroundColor Cyan
$newFactory = Deploy-Contract "src/ProcureXPoolFactory.sol:ProcureXPoolFactory" @()
$newLaunchpad = Deploy-Contract "src/ProcureXLaunchpad.sol:ProcureXLaunchpad" @($officialMyrc, $newTreasury, $newFactory, $router, $registry)
Send-Tx $newFactory "setLaunchpad(address)" @($newLaunchpad)
Write-Host "  -> PoolFactory V2.8: $newFactory" -ForegroundColor Green
Write-Host "  -> Launchpad V2.8:   $newLaunchpad" -ForegroundColor Green

# 4. Register new contracts + deployer as verified in ComplianceRegistry
Write-Host "[4/6] Verifying Launchpad, Treasury, and Deployer in ComplianceRegistry..." -ForegroundColor Cyan
Send-Tx $registry "setVerified(address,bool,string)" @($newLaunchpad, "true", "did:teiza:procurex-launchpad-v28")
Send-Tx $registry "setVerified(address,bool,string)" @($newTreasury, "true", "did:teiza:procurex-treasury-v28")
Send-Tx $registry "setVerified(address,bool,string)" @($deployer, "true", "did:teiza:procurex-deployer")

# 5. Configure multi-quote assets (MYRC already registered in constructor)
Write-Host "[5/6] Configuring quote assets (USDC, TEIZA, SUKUK, XAUm)..." -ForegroundColor Cyan
$cfgSig = "configureQuoteAsset(address,bool,bool,uint8,string,uint256,uint256,uint256,uint256,uint256,uint256)"
# USDC (6 dec, open)
Send-Tx $newLaunchpad $cfgSig @($usdc, "true", "false", "6", "USDC", "3500000000", "11000000000", "1100000000", "1100000000", "5000000", "100000000")
# TEIZA (18 dec, open)
Send-Tx $newLaunchpad $cfgSig @($teiza, "true", "false", "18", "TEIZA", "8000000000000000000000", "25000000000000000000000", "2500000000000000000000", "2500000000000000000000", "12000000000000000000", "250000000000000000000")
# SUKUK (18 dec, ERC-3643 / SSDID)
Send-Tx $newLaunchpad $cfgSig @($sukuk, "true", "true", "18", "SUKUK", "35000000000000000000", "110000000000000000000", "11000000000000000000", "11000000000000000000", "50000000000000000", "1000000000000000000")
# XAUm (18 dec, ERC-3643 / SSDID)
Send-Tx $newLaunchpad $cfgSig @($xaum, "true", "true", "18", "XAUm", "1500000000000000000", "4500000000000000000", "450000000000000000", "450000000000000000", "2000000000000000", "50000000000000000")

# 6. Seed 3 live multi-quote demo launches (MYRC, USDC, XAUm)
Write-Host "[6/6] Seeding 3 live multi-quote demo launches (NXAI/MYRC, ADS/USDC, AGAI/XAUm)..." -ForegroundColor Cyan
Send-Tx $usdc "mint(address,uint256)" @($deployer, "2000000000")
Send-Tx $xaum "mint(address,uint256)" @($deployer, "1000000000000000000")

Send-Tx $officialMyrc "approve(address,uint256)" @($newLaunchpad, "500000000000000000000")
Send-Tx $usdc "approve(address,uint256)" @($newLaunchpad, "2000000000")
Send-Tx $xaum "approve(address,uint256)" @($newLaunchpad, "1000000000000000000")

$lbSig = "launchAndBuyWithQuote(address,string,string,string,address,uint256,uint256)"
# NXAI paired with Official MYRC
Send-Tx $newLaunchpad $lbSig @($officialMyrc, "NEXA AI Index", "NXAI", '{"d":"Flagship AI index paired with official MYRC on TEIZA NEXA"}', $deployer, "250000000000000000000", $deadline)
# ADS paired with USDC (6 decimals)
Send-Tx $newLaunchpad $lbSig @($usdc, "ASEAN Dollar Synth", "ADS", '{"d":"Regional dollar liquidity token paired natively with 6-dec USDC"}', $deployer, "100000000", $deadline)
# AGAI paired with XAUm (ERC-3643 / SSDID compliance-gated)
Send-Tx $newLaunchpad $lbSig @($xaum, "Aurelia Gold AI", "AGAI", '{"d":"Compliant RWA launch paired with allocated gold XAUm (SSDID)"}', $deployer, "50000000000000000", $deadline)

# Update deployment manifest
$m.version = "v2.8"
$m.treasuryPrize = $newTreasury
$m.poolFactory = $newFactory
$m.launchpad = $newLaunchpad
$m | ConvertTo-Json -Depth 5 | Set-Content -Path $manifestPath -Encoding UTF8

Write-Host "`nV2.8 Multi-Quote Upgrade Complete!" -ForegroundColor Green
Write-Host "  TreasuryAndPrize V2.8: $newTreasury"
Write-Host "  PoolFactory V2.8:      $newFactory"
Write-Host "  Launchpad V2.8:        $newLaunchpad"
