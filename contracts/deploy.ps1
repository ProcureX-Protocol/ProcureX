$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

$envFile = Join-Path $scriptDir ".env"
if (-not (Test-Path $envFile)) {
    Write-Error "Missing .env file at $envFile. Copy .env.example to .env and paste your PRIVATE_KEY."
}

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

if (-not $privateKey -or $privateKey -match "PASTE_YOUR_PRIVATE_KEY") {
    Write-Error "Please paste your funded TEIZA Devnet PRIVATE_KEY into $envFile first."
}

if (-not $privateKey.StartsWith("0x")) {
    $privateKey = "0x$privateKey"
}

if ($privateKey -notmatch "^0x[0-9a-fA-F]{64}$") {
    Write-Error "PRIVATE_KEY must be a 64-character hex string (with or without 0x prefix)."
}

$env:PRIVATE_KEY = $privateKey

New-Item -ItemType Directory -Force -Path (Join-Path $scriptDir "deployments") | Out-Null

Write-Host "Deploying ProcureX contracts to TEIZA NEXA Devnet ($rpcUrl)..." -ForegroundColor Cyan
forge script script/DeployTeiza.s.sol:DeployTeiza --rpc-url $rpcUrl --broadcast --legacy
if ($LASTEXITCODE -ne 0) {
    Write-Error "Forge deployment failed. Make sure your deployer wallet has TTT gas from https://faucet.devnet.teiza.com"
}

$manifestPath = Join-Path $scriptDir "deployments\teiza-devnet.json"
if (-not (Test-Path $manifestPath)) {
    Write-Error "Expected deployment manifest not found at $manifestPath"
}

$m = Get-Content $manifestPath -Raw | ConvertFrom-Json
$webEnvPath = Join-Path $scriptDir "..\web\.env.local"

$webEnvContent = @"
NEXT_PUBLIC_TEIZA_CHAIN_ID=36854461
NEXT_PUBLIC_TEIZA_RPC_URL=$rpcUrl
NEXT_PUBLIC_TEIZA_EXPLORER_URL=https://explorer.devnet.teiza.com
NEXT_PUBLIC_ADDR_MYRC=$($m.tokens.MYRC)
NEXT_PUBLIC_ADDR_USDC=$($m.tokens.USDC)
NEXT_PUBLIC_ADDR_USDT=$($m.tokens.USDT)
NEXT_PUBLIC_ADDR_TEIZA=$($m.tokens.TEIZA)
NEXT_PUBLIC_ADDR_SUKUK=$($m.tokens.SUKUK)
NEXT_PUBLIC_ADDR_XAUM=$($m.tokens.XAUm)
NEXT_PUBLIC_ADDR_REGISTRY=$($m.registry)
NEXT_PUBLIC_ADDR_FAUCET=$($m.faucet)
NEXT_PUBLIC_ADDR_PIONEER=$($m.pioneer)
NEXT_PUBLIC_ADDR_ROUTER=$($m.router)
NEXT_PUBLIC_ADDR_TREASURY_PRIZE=$($m.treasuryPrize)
NEXT_PUBLIC_ADDR_WTTT=$($m.wttt)
NEXT_PUBLIC_ADDR_POOL_MYRC_USDC=$($m.pools.'myrc-usdc')
NEXT_PUBLIC_ADDR_POOL_MYRC_USDT=$($m.pools.'myrc-usdt')
NEXT_PUBLIC_ADDR_POOL_TEIZA_MYRC=$($m.pools.'teiza-myrc')
NEXT_PUBLIC_ADDR_POOL_TEIZA_USDC=$($m.pools.'teiza-usdc')
NEXT_PUBLIC_ADDR_POOL_SUKUK_MYRC=$($m.pools.'sukuk-myrc')
NEXT_PUBLIC_ADDR_POOL_XAUM_MYRC=$($m.pools.'xaum-myrc')
NEXT_PUBLIC_ADDR_VAULT_MYRC=$($m.vaults.'myrc-sovereign-vault')
NEXT_PUBLIC_ADDR_VAULT_SUKUK=$($m.vaults.'tokenized-sukuk-vault')
NEXT_PUBLIC_ADDR_VAULT_XAUM=$($m.vaults.'xaum-gold-vault')
"@

Set-Content -Path $webEnvPath -Value $webEnvContent -Encoding UTF8

Write-Host ""
Write-Host "Deployment complete! Wrote live contract addresses to $webEnvPath" -ForegroundColor Green
Write-Host "MYRC:       https://explorer.devnet.teiza.com/address/$($m.tokens.MYRC)"
Write-Host "Faucet:     https://explorer.devnet.teiza.com/address/$($m.faucet)"
Write-Host "MYRC/USDC:  https://explorer.devnet.teiza.com/address/$($m.pools.'myrc-usdc')"
Write-Host "SUKUK/MYRC: https://explorer.devnet.teiza.com/address/$($m.pools.'sukuk-myrc')"
Write-Host "Router:     https://explorer.devnet.teiza.com/address/$($m.router)"
Write-Host "Treasury:   https://explorer.devnet.teiza.com/address/$($m.treasuryPrize)"
Write-Host "WTTT:       https://explorer.devnet.teiza.com/address/$($m.wttt)"
Write-Host "Pioneer:    https://explorer.devnet.teiza.com/address/$($m.pioneer)"
Write-Host ""
Write-Host "Next step: restart 'npm run dev' in d:\teiza-app\web to activate Live On-Chain mode." -ForegroundColor Cyan
