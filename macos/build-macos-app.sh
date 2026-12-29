#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$ROOT_DIR/dist/SAP Logon 800.app"
BIN_DIR="$APP_DIR/Contents/MacOS"

mkdir -p "$BIN_DIR"
swiftc -O \
  "$ROOT_DIR/macos-native/Models.swift" \
  "$ROOT_DIR/macos-native/AbapParser.swift" \
  "$ROOT_DIR/macos-native/SqliteEngine.swift" \
  "$ROOT_DIR/macos-native/AbapCodeEditor.swift" \
  "$ROOT_DIR/macos-native/AppState.swift" \
  "$ROOT_DIR/macos-native/BlueCrystalUI.swift" \
  "$ROOT_DIR/macos-native/main.swift" \
  -framework Cocoa -framework SwiftUI -lsqlite3 \
  -o "$BIN_DIR/SapLogon800"

cat > "$APP_DIR/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>SAP Logon 800</string>
  <key>CFBundleDisplayName</key><string>SAP Logon 800</string>
  <key>CFBundleIdentifier</key><string>com.plagur2.sap-logon-800</string>
  <key>CFBundleVersion</key><string>2.0</string>
  <key>CFBundleShortVersionString</key><string>8.00</string>
  <key>CFBundleExecutable</key><string>SapLogon800</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
EOF

echo "Built 100% Native SwiftUI + SQLite 3 macOS app (zero JS/WebView): $APP_DIR"
