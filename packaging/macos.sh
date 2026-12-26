#!/usr/bin/env bash
set -euo pipefail
bundle="build/Session Lens.app"
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources" icon.iconset
cp "target/$TARGET/release/session-lens" "$bundle/Contents/MacOS/"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" assets/icon.png --out "icon.iconset/icon_${size}x${size}.png"
  sips -z "$((size*2))" "$((size*2))" assets/icon.png --out "icon.iconset/icon_${size}x${size}@2x.png"
done
iconutil -c icns icon.iconset -o "$bundle/Contents/Resources/icon.icns"
cat > "$bundle/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
 <key>CFBundleIdentifier</key><string>com.bariskisir.sessionlens</string>
 <key>CFBundleName</key><string>Session Lens</string>
 <key>CFBundleDisplayName</key><string>Session Lens (Beta)</string>
 <key>CFBundleIconFile</key><string>icon</string>
 <key>CFBundlePackageType</key><string>APPL</string>
 <key>CFBundleExecutable</key><string>session-lens</string>
 <key>CFBundleVersion</key><string>$VERSION</string>
 <key>CFBundleShortVersionString</key><string>$VERSION</string>
 <key>NSHighResolutionCapable</key><true/>
</dict></plist>
EOF
plutil -lint "$bundle/Contents/Info.plist"
codesign --force --sign - "$bundle"
ln -s /Applications build/Applications
hdiutil create -volname "Session Lens Beta" -srcfolder build -format UDZO "dist/session-lens-$VERSION-mac-$ARCH.dmg"
