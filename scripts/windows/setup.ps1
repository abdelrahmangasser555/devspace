#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Root

function Write-Step($Message) {
  Write-Host ""
  Write-Host "==> $Message"
}

function Refresh-Path {
  $machine = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
  $user = [System.Environment]::GetEnvironmentVariable("Path", "User")
  $extra = @(
    "$env:USERPROFILE\.cargo\bin",
    "C:\Program Files\Go\bin",
    "$env:LOCALAPPDATA\DevSpace\pgsql\bin"
  ) -join ";"
  $env:Path = "$extra;$machine;$user"
}

function Test-Command($Name) {
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Ensure-WingetPackage($Id, $CommandName) {
  if (Test-Command $CommandName) { return }
  if (-not (Test-Command "winget")) {
    throw "$CommandName is missing and winget is not available. Install $Id, then rerun setup."
  }
  Write-Step "Installing $Id"
  winget install -e --id $Id --accept-package-agreements --accept-source-agreements --disable-interactivity
  Refresh-Path
  if (-not (Test-Command $CommandName)) {
    throw "$CommandName is still missing after installing $Id. Open a new terminal and rerun setup."
  }
}

Refresh-Path

Write-Step "Checking Windows tools"
if (-not (Test-Command "node")) { throw "Node 22 is required. Install it from https://nodejs.org and rerun setup." }
$nodeMajor = [int]((node -v) -replace "^v", "").Split(".")[0]
if ($nodeMajor -lt 22) { throw "Node 22 or newer is required. Found $(node -v)." }

if (-not (Test-Command "pnpm")) {
  Write-Step "Enabling pnpm 10.15.0"
  corepack enable
  corepack prepare pnpm@10.15.0 --activate
  Refresh-Path
}

Ensure-WingetPackage "GoLang.Go" "go"

if (-not (Test-Command "rustc")) {
  Write-Step "Installing Rust"
  $rustup = Join-Path $env:TEMP "rustup-init.exe"
  Invoke-WebRequest -Uri "https://win.rustup.rs/x86_64" -OutFile $rustup
  & $rustup -y --default-toolchain stable
  Refresh-Path
}

$vsWhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$hasMsvc = $false
if (Test-Path $vsWhere) {
  $install = & $vsWhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
  $hasMsvc = [bool]$install
}
if (-not $hasMsvc) {
  Write-Step "Installing Visual Studio C++ Build Tools"
  winget install -e --id Microsoft.VisualStudio.2022.BuildTools --accept-package-agreements --accept-source-agreements --disable-interactivity --override "--quiet --wait --norestart --nocache --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
}

$webview = "C:\Program Files (x86)\Microsoft\EdgeWebView\Application"
if (-not (Test-Path $webview)) {
  Write-Step "Installing Microsoft Edge WebView2"
  winget install -e --id Microsoft.EdgeWebView2Runtime --accept-package-agreements --accept-source-agreements --disable-interactivity
}

Write-Step "Preparing local PostgreSQL 16"
$pgHome = Join-Path $env:LOCALAPPDATA "DevSpace"
$pgRoot = Join-Path $pgHome "pgsql"
$pgData = Join-Path $pgHome "pgdata"
$pgLog = Join-Path $pgHome "pg.log"
New-Item -ItemType Directory -Force -Path $pgHome | Out-Null

if (-not (Test-Path (Join-Path $pgRoot "bin\postgres.exe"))) {
  $zip = Join-Path $env:TEMP "postgresql-16-windows-x64-binaries.zip"
  Write-Host "Downloading PostgreSQL binaries..."
  Invoke-WebRequest -Uri "https://get.enterprisedb.com/postgresql/postgresql-16.6-1-windows-x64-binaries.zip" -OutFile $zip
  $extract = Join-Path $pgHome "pg-extract"
  if (Test-Path $extract) { Remove-Item $extract -Recurse -Force }
  Expand-Archive -Path $zip -DestinationPath $extract -Force
  if (Test-Path (Join-Path $extract "pgsql")) {
    if (Test-Path $pgRoot) { Remove-Item $pgRoot -Recurse -Force }
    Move-Item (Join-Path $extract "pgsql") $pgRoot
    Remove-Item $extract -Recurse -Force
  } else {
    throw "Unexpected PostgreSQL zip layout."
  }
}

Refresh-Path
$initdb = Join-Path $pgRoot "bin\initdb.exe"
$pgCtl = Join-Path $pgRoot "bin\pg_ctl.exe"
$psql = Join-Path $pgRoot "bin\psql.exe"
$pgIsReady = Join-Path $pgRoot "bin\pg_isready.exe"

if (-not (Test-Path (Join-Path $pgData "PG_VERSION"))) {
  Write-Host "Initializing Postgres data directory..."
  $pwFile = Join-Path $env:TEMP "devspace-pg-pw.txt"
  Set-Content -Path $pwFile -Value "postgres" -NoNewline
  & $initdb -D $pgData -U postgres -A scram-sha-256 --pwfile=$pwFile
  Remove-Item $pwFile -Force
}

& $pgIsReady -h 127.0.0.1 -p 5432 | Out-Null
if ($LASTEXITCODE -ne 0) {
  & $pgCtl -D $pgData -l $pgLog start
  Start-Sleep -Seconds 2
}

function Invoke-Psql($User, $Password, $Database, $Sql) {
  $env:PGPASSWORD = $Password
  & $psql -h 127.0.0.1 -U $User -d $Database -v ON_ERROR_STOP=1 -c $Sql
  if ($LASTEXITCODE -ne 0) { throw "psql failed for user $User" }
}

$ready = $false
try {
  Invoke-Psql "devspace" "devspace" "postgres" "SELECT 1"
  $ready = $true
} catch {
  $ready = $false
}

if (-not $ready) {
  Invoke-Psql "postgres" "postgres" "postgres" "DO `$`$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'devspace') THEN CREATE USER devspace WITH PASSWORD 'devspace' SUPERUSER; END IF; END `$`$;"
  Invoke-Psql "postgres" "postgres" "postgres" "SELECT 'CREATE DATABASE devspace OWNER devspace' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'devspace')"
  $dbExists = & $psql -h 127.0.0.1 -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'devspace'"
  if (-not $dbExists) {
    Invoke-Psql "postgres" "postgres" "postgres" "CREATE DATABASE devspace OWNER devspace"
  }
  $testExists = & $psql -h 127.0.0.1 -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'devspace_test'"
  if (-not $testExists) {
    Invoke-Psql "postgres" "postgres" "postgres" "CREATE DATABASE devspace_test OWNER devspace"
  }
}

Write-Step "Writing .env"
$envFile = Join-Path $Root ".env"
$example = Join-Path $Root ".env.example"
if (-not (Test-Path $envFile)) {
  Copy-Item $example $envFile
}
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 32
$rng.GetBytes($bytes)
$secret = [Convert]::ToBase64String($bytes)
$envText = Get-Content $envFile -Raw
if ($envText -match "BETTER_AUTH_SECRET=replace-with-at-least-32-random-characters") {
  $envText = $envText -replace "BETTER_AUTH_SECRET=replace-with-at-least-32-random-characters", "BETTER_AUTH_SECRET=$secret"
  Set-Content -Path $envFile -Value $envText -NoNewline
}

Write-Step "Installing workspace dependencies"
pnpm install
if ($LASTEXITCODE -ne 0) { throw "pnpm install failed" }

Write-Step "Migrating and creating the local admin"
pnpm migrate
if ($LASTEXITCODE -ne 0) { throw "pnpm migrate failed" }
pnpm create-admin
if ($LASTEXITCODE -ne 0) { throw "pnpm create-admin failed" }
pnpm seed
if ($LASTEXITCODE -ne 0) { throw "pnpm seed failed" }

Write-Host ""
Write-Host "Windows setup is ready."
Write-Host "  1. pnpm dev"
Write-Host "  2. pnpm dev-box:dev"
Write-Host "  3. pnpm admin:dev"
Write-Host "Sign in with admin@devspace.local / change-me-admin"
