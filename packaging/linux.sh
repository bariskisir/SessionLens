#!/usr/bin/env bash
set -euo pipefail
mkdir -p AppDir/usr/bin
cp "target/$TARGET/release/session-lens" AppDir/usr/bin/
ln -s usr/bin/session-lens AppDir/AppRun
cp assets/icon.png AppDir/session-lens.png
cat > AppDir/session-lens.desktop <<'EOF'
[Desktop Entry]
Type=Application
Name=Session Lens (Beta)
Exec=session-lens --show
Icon=session-lens
Categories=Utility;
EOF
desktop-file-validate AppDir/session-lens.desktop
cpu=$(uname -m)
curl --fail --location --output appimagetool "https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-$cpu.AppImage"
chmod +x appimagetool
ARCH="$cpu" ./appimagetool --appimage-extract-and-run AppDir "dist/session-lens-$VERSION-linux-$ARCH.AppImage"
