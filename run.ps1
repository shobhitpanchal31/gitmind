# GitMind launcher for Windows: installs on first use, then starts the app and opens the browser.
param([int]$Port = 8000, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$url = "http://127.0.0.1:$Port"

function Test-GitMind {
    try { return (Invoke-RestMethod "$url/" -TimeoutSec 2).app -eq 'GitMind' } catch { return $false }
}

if (Test-GitMind) {
    Write-Host "GitMind is already running at $url/app"
    if (-not $NoBrowser) { Start-Process "$url/app" }
    exit 0
}

# Install dependencies on first run, and again only when requirements.txt changes
$py = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
$stamp = Join-Path $PSScriptRoot '.venv\requirements.sha256'
if (-not (Test-Path -LiteralPath $py)) {
    Write-Host 'Creating virtual environment...'
    python -m venv .venv
    if ($LASTEXITCODE) { throw 'Could not create .venv. Is Python 3.10+ installed?' }
}
$hash = (Get-FileHash -LiteralPath 'requirements.txt').Hash
if (-not (Test-Path -LiteralPath $stamp) -or (Get-Content -LiteralPath $stamp) -ne $hash) {
    Write-Host 'Installing dependencies (first run takes several minutes)...'
    & $py -m pip install --disable-pip-version-check -r requirements.txt
    if ($LASTEXITCODE) { throw 'Dependency installation failed.' }
    Set-Content -LiteralPath $stamp -Value $hash
}

# Ask for the Groq key once and keep it in .env (git-ignored)
$envFile = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path -LiteralPath $envFile)) { Copy-Item '.env.example' $envFile }
$lines = @(Get-Content -LiteralPath $envFile)
$hasKey = $env:GROQ_API_KEY -or ($lines | Where-Object { $_ -match '^GROQ_API_KEY=(?!your_)\S+' })
if (-not $hasKey -and -not [Console]::IsInputRedirected) {
    Write-Host 'Chat answers need a free Groq API key: https://console.groq.com/keys'
    $key = (Read-Host 'Paste your Groq API key (or press Enter to skip)').Trim()
    if ($key) {
        $new = @($lines | Where-Object { $_ -notmatch '^GROQ_API_KEY=' }) + "GROQ_API_KEY=$key"
        [IO.File]::WriteAllLines($envFile, [string[]]$new)
    }
}

# Open the browser once the server answers
if (-not $NoBrowser) {
    Start-Job -ArgumentList $url -ScriptBlock {
        param($url)
        foreach ($i in 1..180) {
            try { Invoke-RestMethod "$url/" -TimeoutSec 2 | Out-Null; Start-Process "$url/app"; return } catch { Start-Sleep 1 }
        }
    } | Out-Null
}
Write-Host "Starting GitMind at $url/app  (Ctrl+C to stop)"
& $py -m uvicorn backend.main:app --host 127.0.0.1 --port $Port
