#!/usr/bin/env bash
set -euo pipefail

# Build reproducible cross-platform OpenJarvis installer packages:
#   - Linux:   .deb (via dpkg-deb), .tar.gz portable bundle, .run self-extracting installer
#   - Windows: .zip setup bundle (with clickable Install-OpenJarvis.cmd, install.ps1, jarvis-service.ps1, NSIS & WiX scripts)
#   - macOS:   .tar.gz universal bundle (with OpenJarvis.app, Info.plist, icon.icns, Install-OpenJarvis.command, LaunchAgent)
#   - Hashes:  SHA256SUMS.txt + manifest.json

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${OPENJARVIS_VERSION:-1.1.1-beta}"
DEB_VERSION="${VERSION//-/\~}"
CHANNEL="${OPENJARVIS_CHANNEL:-beta}"
OUT_DIR="${ROOT_DIR}/dist/installers"
PUBLIC_OUT_DIR="${ROOT_DIR}/public/downloads"
WORK_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

rm -rf "$OUT_DIR" "$PUBLIC_OUT_DIR"
mkdir -p "$OUT_DIR" "$PUBLIC_OUT_DIR"

echo "==> Building OpenJarvis v${VERSION} (${CHANNEL}) cross-platform installers..."

# Shared Linux/macOS CLI launcher
cat > "${WORK_DIR}/openjarvis-cli" <<LAUNCHER
#!/usr/bin/env bash
set -euo pipefail

OPENJARVIS_VERSION="${VERSION}"
OPENJARVIS_HOME="\${OPENJARVIS_HOME:-\$HOME/.openjarvis}"
LIB_DIR="/usr/lib/openjarvis"

case "\${1:-}" in
  --version|-V)
    echo "openjarvis \${OPENJARVIS_VERSION}"
    exit 0
    ;;
  --install)
    shift
    if [[ -x "\${LIB_DIR}/install.sh" ]]; then
      exec bash "\${LIB_DIR}/install.sh" "\$@"
    fi
    echo "OpenJarvis installer script not found in \${LIB_DIR}." >&2
    exit 1
    ;;
  --help|-h)
    cat <<HELP
OpenJarvis ${VERSION} — Personal AI, On Personal Devices

Usage:
  openjarvis --version       Print installed package version
  openjarvis --install       Run local environment & Ollama setup
  openjarvis [jarvis args]   Forward command to installed jarvis CLI
HELP
    exit 0
    ;;
esac

if command -v jarvis >/dev/null 2>&1; then
  exec jarvis "\$@"
elif [[ -x "\${OPENJARVIS_HOME}/.venv/bin/jarvis" ]]; then
  exec "\${OPENJARVIS_HOME}/.venv/bin/jarvis" "\$@"
else
  echo "OpenJarvis runtime is not initialized yet. Run: openjarvis --install" >&2
  exit 1
fi
LAUNCHER
chmod 0755 "${WORK_DIR}/openjarvis-cli"

cat > "${WORK_DIR}/openjarvis.desktop" <<'DESKTOP'
[Desktop Entry]
Name=OpenJarvis
Comment=Personal AI, On Personal Devices
Exec=/usr/bin/openjarvis gui
Icon=openjarvis
Terminal=false
Type=Application
Categories=Utility;Development;ArtificialIntelligence;
StartupNotify=true
DESKTOP

# ---------------------------------------------------------------------------
# 1. Linux Debian Package (.deb)
# ---------------------------------------------------------------------------
DEB_STAGE="${WORK_DIR}/openjarvis_${VERSION}_amd64"
mkdir -p \
  "${DEB_STAGE}/DEBIAN" \
  "${DEB_STAGE}/usr/bin" \
  "${DEB_STAGE}/usr/lib/openjarvis" \
  "${DEB_STAGE}/usr/share/applications" \
  "${DEB_STAGE}/usr/share/icons/hicolor/256x256/apps" \
  "${DEB_STAGE}/usr/share/doc/openjarvis"

cp "${WORK_DIR}/openjarvis-cli" "${DEB_STAGE}/usr/bin/openjarvis"
cp "${ROOT_DIR}/scripts/install/install.sh" "${DEB_STAGE}/usr/lib/openjarvis/install.sh"
cp "${ROOT_DIR}/scripts/install/jarvis-uninstall.sh" "${DEB_STAGE}/usr/lib/openjarvis/jarvis-uninstall.sh"
cp "${ROOT_DIR}/scripts/quickstart.sh" "${DEB_STAGE}/usr/lib/openjarvis/quickstart.sh"
chmod 0755 "${DEB_STAGE}/usr/bin/openjarvis" \
  "${DEB_STAGE}/usr/lib/openjarvis/install.sh" \
  "${DEB_STAGE}/usr/lib/openjarvis/jarvis-uninstall.sh" \
  "${DEB_STAGE}/usr/lib/openjarvis/quickstart.sh"

cp "${WORK_DIR}/openjarvis.desktop" "${DEB_STAGE}/usr/share/applications/openjarvis.desktop"
cp "${ROOT_DIR}/frontend/src-tauri/icons/128x128@2x.png" "${DEB_STAGE}/usr/share/icons/hicolor/256x256/apps/openjarvis.png"
cp "${ROOT_DIR}/LICENSE" "${ROOT_DIR}/NOTICE" "${ROOT_DIR}/SECURITY.md" "${ROOT_DIR}/CHANGELOG.md" "${ROOT_DIR}/README.md" \
  "${DEB_STAGE}/usr/share/doc/openjarvis/"

INSTALLED_KB="$(du -sk "${DEB_STAGE}/usr" | awk '{print $1}')"

cat > "${DEB_STAGE}/DEBIAN/control" <<EOF
Package: openjarvis
Version: ${DEB_VERSION}
Section: utils
Priority: optional
Architecture: amd64
Installed-Size: ${INSTALLED_KB}
Depends: python3 (>= 3.11), curl, git
Maintainer: OpenJarvis Contributors <openjarvis@stanford.edu>
Homepage: https://open-jarvis.github.io/OpenJarvis/
Description: Personal AI, On Personal Devices
 OpenJarvis is a modular, local-first framework for personal AI agents built
 around five composable primitives: Intelligence, Engine, Agents, Tools &
 Memory, and Learning. Includes energy telemetry and local trace debugging.
EOF

cat > "${DEB_STAGE}/DEBIAN/postinst" <<'EOF'
#!/usr/bin/env bash
set -e
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
echo "OpenJarvis installed. Run 'openjarvis --install' as your user to initialize Ollama and the Python venv."
EOF
chmod 0755 "${DEB_STAGE}/DEBIAN/postinst"

cat > "${DEB_STAGE}/DEBIAN/prerm" <<'EOF'
#!/usr/bin/env bash
set -e
exit 0
EOF
chmod 0755 "${DEB_STAGE}/DEBIAN/prerm"

DEB_FILE="${OUT_DIR}/openjarvis_${VERSION}_amd64.deb"
dpkg-deb --build --root-owner-group "${DEB_STAGE}" "${DEB_FILE}" >/dev/null
echo "  [OK] Built Linux .deb: $(basename "$DEB_FILE")"

# ---------------------------------------------------------------------------
# 2. Linux Portable Archive (.tar.gz) & Self-Extracting Installer (.run)
# ---------------------------------------------------------------------------
LINUX_STAGE="${WORK_DIR}/openjarvis-${VERSION}-linux-x86_64"
mkdir -p "${LINUX_STAGE}/bin" "${LINUX_STAGE}/scripts" "${LINUX_STAGE}/share" "${LINUX_STAGE}/packaging"
cp "${WORK_DIR}/openjarvis-cli" "${LINUX_STAGE}/bin/openjarvis"
cp "${ROOT_DIR}/scripts/install/install.sh" "${LINUX_STAGE}/scripts/install.sh"
cp "${ROOT_DIR}/scripts/install/jarvis-uninstall.sh" "${LINUX_STAGE}/scripts/jarvis-uninstall.sh"
cp "${ROOT_DIR}/scripts/quickstart.sh" "${LINUX_STAGE}/scripts/quickstart.sh"
cp "${WORK_DIR}/openjarvis.desktop" "${LINUX_STAGE}/share/openjarvis.desktop"
cp "${ROOT_DIR}/frontend/src-tauri/icons/128x128@2x.png" "${LINUX_STAGE}/share/openjarvis.png"
cp "${ROOT_DIR}/packaging/linux/openjarvis.spec" "${LINUX_STAGE}/packaging/openjarvis.spec"
cp "${ROOT_DIR}/LICENSE" "${ROOT_DIR}/NOTICE" "${ROOT_DIR}/SECURITY.md" "${ROOT_DIR}/CHANGELOG.md" "${ROOT_DIR}/README.md" "${LINUX_STAGE}/"

LINUX_TAR="${OUT_DIR}/openjarvis-${VERSION}-linux-x86_64.tar.gz"
tar -C "${WORK_DIR}" -czf "${LINUX_TAR}" "openjarvis-${VERSION}-linux-x86_64"
echo "  [OK] Built Linux .tar.gz: $(basename "$LINUX_TAR")"

LINUX_RUN="${OUT_DIR}/openjarvis-${VERSION}-linux-x86_64.run"
PAYLOAD_SHA="$(sha256sum "${LINUX_TAR}" | awk '{print $1}')"
cat > "${LINUX_RUN}" <<EOF
#!/usr/bin/env bash
set -euo pipefail
VERSION="${VERSION}"
EXPECTED_SHA="${PAYLOAD_SHA}"

extract_payload() {
  local marker_line
  marker_line="\$(awk '/^__OPENJARVIS_ARCHIVE_BELOW__\$/{print NR + 1; exit 0;}' "\$0")"
  tail -n "+\${marker_line}" "\$0" | base64 -d
}

case "\${1:-}" in
  --version)
    echo "OpenJarvis Linux Installer v\${VERSION}"
    exit 0
    ;;
  --verify)
    ACTUAL_SHA="\$(extract_payload | sha256sum | awk '{print \$1}')"
    if [[ "\$ACTUAL_SHA" == "\$EXPECTED_SHA" ]]; then
      echo "Integrity OK (SHA-256: \${ACTUAL_SHA})"
      exit 0
    else
      echo "Integrity check FAILED" >&2
      exit 1
    fi
    ;;
  --extract)
    DEST="\${2:-./openjarvis-extracted}"
    mkdir -p "\$DEST"
    extract_payload | tar -xzf - -C "\$DEST"
    echo "Extracted to \$DEST"
    exit 0
    ;;
esac

TMP_INSTALL="\$(mktemp -d)"
trap 'rm -rf "\$TMP_INSTALL"' EXIT
extract_payload | tar -xzf - -C "\$TMP_INSTALL"
bash "\$TMP_INSTALL/openjarvis-\${VERSION}-linux-x86_64/scripts/install.sh" "\$@"
exit 0
__OPENJARVIS_ARCHIVE_BELOW__
EOF
base64 "${LINUX_TAR}" >> "${LINUX_RUN}"
chmod 0755 "${LINUX_RUN}"
echo "  [OK] Built Linux self-extracting .run: $(basename "$LINUX_RUN")"

# ---------------------------------------------------------------------------
# 3. Windows Setup Bundle (.zip)
# ---------------------------------------------------------------------------
WIN_STAGE="${WORK_DIR}/openjarvis-${VERSION}-windows-x64"
mkdir -p "${WIN_STAGE}/packaging"
cp "${ROOT_DIR}/deploy/windows/install.ps1" "${WIN_STAGE}/install.ps1"
cp "${ROOT_DIR}/deploy/windows/jarvis-service.ps1" "${WIN_STAGE}/jarvis-service.ps1"
cp "${ROOT_DIR}/deploy/windows/README.md" "${WIN_STAGE}/README-WINDOWS.md"
cp "${ROOT_DIR}/packaging/windows/openjarvis.nsi" "${WIN_STAGE}/packaging/openjarvis.nsi"
cp "${ROOT_DIR}/packaging/windows/openjarvis.wxs" "${WIN_STAGE}/packaging/openjarvis.wxs"
cp "${ROOT_DIR}/LICENSE" "${ROOT_DIR}/NOTICE" "${ROOT_DIR}/SECURITY.md" "${ROOT_DIR}/CHANGELOG.md" "${WIN_STAGE}/"

cat > "${WIN_STAGE}/Install-OpenJarvis.cmd" <<WINCMD
@echo off
setlocal
title OpenJarvis ${VERSION} — Windows Installer
echo ============================================================
echo   OpenJarvis v${VERSION} — Personal AI, On Personal Devices
echo ============================================================
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set EXITCODE=%ERRORLEVEL%
if not "%EXITCODE%"=="0" (
  echo.
  echo [!] Setup exited with code %EXITCODE%. Review the output above.
  pause
)
exit /b %EXITCODE%
WINCMD

WIN_ZIP="${OUT_DIR}/openjarvis-${VERSION}-windows-x64.zip"
python3 - "${WIN_STAGE}" "${WIN_ZIP}" <<'PYZIP'
import pathlib, sys, zipfile
src = pathlib.Path(sys.argv[1])
dst = pathlib.Path(sys.argv[2])
with zipfile.ZipFile(dst, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for path in sorted(src.rglob("*")):
        if path.is_file():
            arcname = f"{src.name}/{path.relative_to(src).as_posix()}"
            zf.write(path, arcname)
PYZIP
echo "  [OK] Built Windows .zip bundle: $(basename "$WIN_ZIP")"

# ---------------------------------------------------------------------------
# 4. macOS Universal Bundle (.tar.gz containing OpenJarvis.app + installer)
# ---------------------------------------------------------------------------
MAC_STAGE="${WORK_DIR}/openjarvis-${VERSION}-macos-universal"
APP_DIR="${MAC_STAGE}/OpenJarvis.app"
mkdir -p "${APP_DIR}/Contents/MacOS" "${APP_DIR}/Contents/Resources" "${MAC_STAGE}/launchd"

cp "${ROOT_DIR}/frontend/src-tauri/icons/icon.icns" "${APP_DIR}/Contents/Resources/icon.icns"
cp "${ROOT_DIR}/scripts/install/install.sh" "${MAC_STAGE}/install.sh"
cp "${ROOT_DIR}/deploy/launchd/com.openjarvis.plist" "${MAC_STAGE}/launchd/com.openjarvis.plist"
cp "${ROOT_DIR}/LICENSE" "${ROOT_DIR}/NOTICE" "${ROOT_DIR}/SECURITY.md" "${ROOT_DIR}/CHANGELOG.md" "${MAC_STAGE}/"
chmod 0755 "${MAC_STAGE}/install.sh"

cat > "${APP_DIR}/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>OpenJarvis</string>
  <key>CFBundleExecutable</key>
  <string>OpenJarvis</string>
  <key>CFBundleIconFile</key>
  <string>icon.icns</string>
  <key>CFBundleIdentifier</key>
  <string>com.openjarvis.desktop</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>OpenJarvis</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${VERSION}</string>
  <key>CFBundleVersion</key>
  <string>${VERSION}</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>CFBundleURLTypes</key>
  <array>
    <dict>
      <key>CFBundleURLName</key>
      <string>OpenJarvis Deep Link</string>
      <key>CFBundleURLSchemes</key>
      <array>
        <string>openjarvis</string>
      </array>
    </dict>
  </array>
</dict>
</plist>
EOF

cat > "${APP_DIR}/Contents/MacOS/OpenJarvis" <<'MACBIN'
#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
if command -v jarvis >/dev/null 2>&1; then
  exec jarvis gui
elif [[ -x "$HOME/.openjarvis/.venv/bin/jarvis" ]]; then
  exec "$HOME/.openjarvis/.venv/bin/jarvis" gui
else
  osascript -e 'display dialog "OpenJarvis runtime is not installed yet. Double-click Install-OpenJarvis.command to set up OpenJarvis." buttons {"OK"} default button "OK" with title "OpenJarvis"' || true
  exit 1
fi
MACBIN
chmod 0755 "${APP_DIR}/Contents/MacOS/OpenJarvis"

cat > "${MAC_STAGE}/Install-OpenJarvis.command" <<'MACCMD'
#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
echo "Installing OpenJarvis.app into ~/Applications..."
mkdir -p "$HOME/Applications"
rm -rf "$HOME/Applications/OpenJarvis.app"
cp -R "${DIR}/OpenJarvis.app" "$HOME/Applications/OpenJarvis.app"
echo "Running OpenJarvis runtime setup..."
bash "${DIR}/install.sh"
MACCMD
chmod 0755 "${MAC_STAGE}/Install-OpenJarvis.command"

MAC_TAR="${OUT_DIR}/openjarvis-${VERSION}-macos-universal.tar.gz"
tar -C "${WORK_DIR}" -czf "${MAC_TAR}" "openjarvis-${VERSION}-macos-universal"
echo "  [OK] Built macOS universal .tar.gz: $(basename "$MAC_TAR")"

# ---------------------------------------------------------------------------
# 5. Checksums & Manifest (also mirrored to public/downloads for GitHub Pages)
# ---------------------------------------------------------------------------
(
  cd "${OUT_DIR}"
  sha256sum \
    "openjarvis_${VERSION}_amd64.deb" \
    "openjarvis-${VERSION}-linux-x86_64.run" \
    "openjarvis-${VERSION}-linux-x86_64.tar.gz" \
    "openjarvis-${VERSION}-windows-x64.zip" \
    "openjarvis-${VERSION}-macos-universal.tar.gz" \
    > SHA256SUMS.txt
)

python3 - "${OUT_DIR}" "${VERSION}" "${CHANNEL}" <<'PYMAN'
import hashlib, json, pathlib, sys
out_dir = pathlib.Path(sys.argv[1])
version = sys.argv[2]
channel = sys.argv[3]
files = [
    ("linux-deb", "Linux (Debian / Ubuntu)", f"openjarvis_{version}_amd64.deb", ".deb", "x86_64"),
    ("linux-run", "Linux Self-Extracting Installer", f"openjarvis-{version}-linux-x86_64.run", ".run", "x86_64"),
    ("linux-tar", "Linux Portable Archive", f"openjarvis-{version}-linux-x86_64.tar.gz", ".tar.gz", "x86_64"),
    ("windows-zip", "Windows Setup Bundle (CMD + PowerShell + NSIS/WiX)", f"openjarvis-{version}-windows-x64.zip", ".zip", "x64 / ARM64"),
    ("macos-tar", "macOS Universal App Bundle (.app + LaunchAgent)", f"openjarvis-{version}-macos-universal.tar.gz", ".tar.gz", "Universal (arm64 + x86_64)"),
]
entries = []
for fid, label, name, fmt, arch in files:
    p = out_dir / name
    data = p.read_bytes()
    entries.append({
        "id": fid,
        "label": label,
        "filename": name,
        "format": fmt,
        "arch": arch,
        "sizeBytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "downloadUrl": f"/downloads/{name}",
    })
manifest = {"version": version, "channel": channel, "artifacts": entries}
(out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
PYMAN

cp "${OUT_DIR}"/* "${PUBLIC_OUT_DIR}/"
echo "==> All installers built and checksummed in ${OUT_DIR} and mirrored to ${PUBLIC_OUT_DIR}."
