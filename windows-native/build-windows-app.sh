#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WIN_DIR="$ROOT_DIR/windows-native"
OUT_DIR="$ROOT_DIR/dist/windows"

dotnet test "$WIN_DIR/SapLogon800.Tests/SapLogon800.Tests.csproj" -c Release

dotnet publish "$WIN_DIR/SapLogon800.Wpf/SapLogon800.Wpf.csproj" \
  -c Release \
  -r win-x64 \
  --self-contained true \
  -p:PublishSingleFile=true \
  -p:IncludeNativeLibrariesForSelfExtract=true \
  -o "$OUT_DIR"

echo "Built 100% Native Windows WPF + SQLite 3 app (zero JS/WebView): $OUT_DIR/SapLogon800.exe"
