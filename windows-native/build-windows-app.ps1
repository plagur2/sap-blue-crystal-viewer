$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$ProjPath = Join-Path $PSScriptRoot "SapLogon800.Wpf\SapLogon800.Wpf.csproj"
$OutDir = Join-Path $RootDir "dist\windows"

Write-Host "Running unit tests..." -ForegroundColor Cyan
dotnet test (Join-Path $PSScriptRoot "SapLogon800.Tests\SapLogon800.Tests.csproj") -c Release

Write-Host "Publishing 100% Native Windows WPF + SQLite 3 single-file executable..." -ForegroundColor Cyan
dotnet publish $ProjPath `
  -c Release `
  -r win-x64 `
  --self-contained true `
  -p:PublishSingleFile=true `
  -p:IncludeNativeLibrariesForSelfExtract=true `
  -o $OutDir

Write-Host "Built 100% Native Windows WPF + SQLite 3 app (zero JS/WebView): $OutDir\SapLogon800.exe" -ForegroundColor Green
