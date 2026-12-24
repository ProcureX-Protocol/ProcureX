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

$m = Get-Content $manifestPath -Raw | ConvertFrom-Json
$myrcAddr = $m.tokens.MYRC
$teizaAddr = $m.tokens.TEIZA
$routerAddr = $m.router

Write-Host "Deploying upgraded ProcureXTreasuryAndPrize (50% Treasury / 30% Prize / 20% Buyback)..." -ForegroundColor Cyan
$tpJson = forge create src/ProcureXTreasuryAndPrize.sol:ProcureXTreasuryAndPrize --rpc-url $rpcUrl --private-key $privateKey --legacy --broadcast --json --constructor-args $deployer 5000
if ($LASTEXITCODE -ne 0) { Write-Error "TreasuryAndPrize V2.6 forge create failed" }
$tpAddr = ($tpJson | ConvertFrom-Json).deployedTo

Write-Host "Deploying ProcureXBuyback (TWAP Burn Flywheel)..." -ForegroundColor Cyan
$bbJson = forge create src/ProcureXBuyback.sol:ProcureXBuyback --rpc-url $rpcUrl --private-key $privateKey --legacy --broadcast --json --constructor-args $routerAddr $myrcAddr $teizaAddr
if ($LASTEXITCODE -ne 0) { Write-Error "Buyback forge create failed" }
$bbAddr = ($bbJson | ConvertFrom-Json).deployedTo

Write-Host "Wiring 20% auto-buyback split on ProcureXTreasuryAndPrize..." -ForegroundColor Cyan
cast send $tpAddr "setBuybackConfig(address,uint16)" $bbAddr 2000 --rpc-url $rpcUrl --private-key $privateKey --legacy | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to setBuybackConfig on TreasuryAndPrize" }

Write-Host "Updating feeRecipient on all 6 core pools to upgraded TreasuryAndPrize..." -ForegroundColor Cyan
$m.pools.PSObject.Properties | ForEach-Object {
    $poolName = $_.Name
    $poolAddr = $_.Value
    Write-Host "  -> $poolName ($poolAddr)" -ForegroundColor DarkGray
    cast send $poolAddr "setFeeRecipient(address)" $tpAddr --rpc-url $rpcUrl --private-key $privateKey --legacy | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Error "Failed to setFeeRecipient on pool $poolName" }
}

Write-Host "Deploying ProcureXPoolFactory V2.6..." -ForegroundColor Cyan
$factoryJson = forge create src/ProcureXPoolFactory.sol:ProcureXPoolFactory --rpc-url $rpcUrl --private-key $privateKey --legacy --broadcast --json
if ($LASTEXITCODE -ne 0) { Write-Error "PoolFactory V2.6 forge create failed" }
$factoryAddr = ($factoryJson | ConvertFrom-Json).deployedTo

Write-Host "Deploying ProcureXLaunchpad V2.6 (price-continuous grad, overbuy refund, 2-way zap, anti-spam fee)..." -ForegroundColor Cyan
$lpJson = forge create src/ProcureXLaunchpad.sol:ProcureXLaunchpad --rpc-url $rpcUrl --private-key $privateKey --legacy --broadcast --json --constructor-args $myrcAddr $tpAddr $factoryAddr $routerAddr
if ($LASTEXITCODE -ne 0) { Write-Error "Launchpad V2.6 forge create failed" }
$lpAddr = ($lpJson | ConvertFrom-Json).deployedTo

Write-Host "Authorizing Launchpad V2.6 on PoolFactory..." -ForegroundColor Cyan
cast send $factoryAddr "setLaunchpad(address)" $lpAddr --rpc-url $rpcUrl --private-key $privateKey --legacy | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to setLaunchpad on PoolFactory" }

# Ensure deployer has at least 100 MYRC to cover 2 x 25 MYRC anti-spam launch fee
$myrcBalRaw = (cast call $myrcAddr "balanceOf(address)(uint256)" $deployer --rpc-url $rpcUrl).Trim()
$balNumStr = ($myrcBalRaw -split "\s+")[0]
$myrcBal = [System.Numerics.BigInteger]::Parse($balNumStr)
$minRequired = [System.Numerics.BigInteger]::Parse("100000000000000000000")
if ($myrcBal -lt $minRequired) {
    Write-Host "Minting 100 MYRC to deployer for seed launch fees..." -ForegroundColor Cyan
    cast send $myrcAddr "mint(address,uint256)" $deployer "100000000000000000000" --rpc-url $rpcUrl --private-key $privateKey --legacy | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Error "Failed to mint MYRC to deployer" }
}

Write-Host "Approving 100 MYRC & seeding NXAI, ATR..." -ForegroundColor Cyan
cast send $myrcAddr "approve(address,uint256)" $lpAddr "100000000000000000000" --rpc-url $rpcUrl --private-key $privateKey --legacy | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to approve MYRC to Launchpad" }

$nxaiMeta = '{"d":"Sovereign AI and compute index on TEIZA NEXA.","w":"https://teiza.com"}'
$atrMeta = '{"d":"Digital Trade Corridor token backed by MYRC liquidity.","w":"https://teiza.com"}'

cast send $lpAddr "launchToken(string,string,string)" "NEXA AI Index" "NXAI" $nxaiMeta --rpc-url $rpcUrl --private-key $privateKey --legacy | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to seed NXAI launch" }

cast send $lpAddr "launchToken(string,string,string)" "ASEAN Trade Rail" "ATR" $atrMeta --rpc-url $rpcUrl --private-key $privateKey --legacy | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Error "Failed to seed ATR launch" }

$m | Add-Member -NotePropertyName "treasuryPrize" -NotePropertyValue $tpAddr -Force
$m | Add-Member -NotePropertyName "poolFactory" -NotePropertyValue $factoryAddr -Force
$m | Add-Member -NotePropertyName "launchpad" -NotePropertyValue $lpAddr -Force
$m | Add-Member -NotePropertyName "buyback" -NotePropertyValue $bbAddr -Force
$m | ConvertTo-Json -Depth 6 | Set-Content -Path $manifestPath -Encoding UTF8

$webEnvPath = Join-Path $scriptDir "..\web\.env.local"
$existing = if (Test-Path $webEnvPath) { Get-Content $webEnvPath } else { @() }
$filtered = $existing | Where-Object { $_ -notmatch "^NEXT_PUBLIC_ADDR_(TREASURY_PRIZE|LAUNCHPAD|BUYBACK)=" }
$filtered += "NEXT_PUBLIC_ADDR_TREASURY_PRIZE=$tpAddr"
$filtered += "NEXT_PUBLIC_ADDR_LAUNCHPAD=$lpAddr"
$filtered += "NEXT_PUBLIC_ADDR_BUYBACK=$bbAddr"
Set-Content -Path $webEnvPath -Value $filtered -Encoding UTF8

Write-Host ""
Write-Host "TreasuryAndPrize V2.6: https://explorer.devnet.teiza.com/address/$tpAddr" -ForegroundColor Green
Write-Host "PoolFactory V2.6:      https://explorer.devnet.teiza.com/address/$factoryAddr" -ForegroundColor Green
Write-Host "ProcureXLaunchpad V2.6: https://explorer.devnet.teiza.com/address/$lpAddr" -ForegroundColor Green
Write-Host "ProcureXBuyback:       https://explorer.devnet.teiza.com/address/$bbAddr" -ForegroundColor Green
Write-Host "Synced NEXT_PUBLIC_ADDR_TREASURY_PRIZE, LAUNCHPAD, BUYBACK into $webEnvPath" -ForegroundColor Green
