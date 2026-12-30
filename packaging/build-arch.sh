#!/usr/bin/env bash
# Build a FUSE-free Arch Linux .pkg.tar.zst package from a built Amalgative Sequence AppImage.
# Usage: bash packaging/build-arch.sh <path-to-AppImage> <version> <x86_64|aarch64> [out-dir]
set -euo pipefail

APPIMAGE="${1:-}"
VERSION="${2:-}"
ARCH="${3:-x86_64}"
OUT_DIR_ARG="${4:-}"

if [ -z "$APPIMAGE" ] || [ -z "$VERSION" ]; then
  echo "Usage: $0 <path-to-AppImage> <version> [x86_64|aarch64] [out-dir]" >&2
  exit 2
fi
[ -f "$APPIMAGE" ] || { echo "AppImage not found: $APPIMAGE" >&2; exit 2; }

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APPIMAGE_ABS="$(readlink -f "$APPIMAGE")"
OUT_DIR="${OUT_DIR_ARG:-${REPO_ROOT}/src-tauri/target/release/bundle/arch}"
mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"
OUT_PKG="${OUT_DIR}/amalgative-sequence-${VERSION}-1-${ARCH}.pkg.tar.zst"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

chmod +x "$APPIMAGE_ABS"
(
  cd "$WORK"
  APPIMAGE_EXTRACT_AND_RUN=1 "$APPIMAGE_ABS" --appimage-extract >/dev/null
)

STAGE="${WORK}/pkg"
mkdir -p \
  "${STAGE}/opt/amalgative-sequence" \
  "${STAGE}/usr/bin" \
  "${STAGE}/usr/share/applications" \
  "${STAGE}/usr/share/icons/hicolor/256x256/apps" \
  "${STAGE}/usr/share/metainfo"

cp -a "${WORK}/squashfs-root/." "${STAGE}/opt/amalgative-sequence/"
chmod 755 "${STAGE}/opt/amalgative-sequence/AppRun" "${STAGE}/opt/amalgative-sequence/usr/bin/amalgative-sequence"
ln -s /opt/amalgative-sequence/AppRun "${STAGE}/usr/bin/amalgative-sequence"

install -Dm644 "${REPO_ROOT}/packaging/amalgative-sequence.desktop" "${STAGE}/usr/share/applications/amalgative-sequence.desktop"
sed -i 's|^Exec=amalgative-sequence|Exec=/usr/bin/amalgative-sequence|g' "${STAGE}/usr/share/applications/amalgative-sequence.desktop"

ICON_SRC="${REPO_ROOT}/src-tauri/icons/128x128@2x.png"
if [ -f "$ICON_SRC" ]; then
  install -Dm644 "$ICON_SRC" "${STAGE}/usr/share/icons/hicolor/256x256/apps/amalgative-sequence.png"
else
  echo "Icon not found: $ICON_SRC" >&2
  exit 2
fi

install -Dm644 "${REPO_ROOT}/packaging/com.amalgative.sequence.metainfo.xml" "${STAGE}/usr/share/metainfo/com.amalgative.sequence.metainfo.xml"

SIZE_BYTES="$(du -sb "${STAGE}" | awk '{print $1}')"
BUILD_DATE="$(date +%s)"

cat > "${STAGE}/.PKGINFO" <<EOF
pkgname = amalgative-sequence
pkgbase = amalgative-sequence
pkgver = ${VERSION}-1
pkgdesc = Construction scheduling, critical path, resource/cost tracking, and Design Board studio
url = https://github.com/amalgative/Sequence
builddate = ${BUILD_DATE}
packager = Amalgative <support@amalgative.com>
size = ${SIZE_BYTES}
arch = ${ARCH}
license = Apache-2.0
provides = amalgative-sequence
conflicts = amalgative-sequence-appimage
depend = glibc
depend = gtk3
depend = webkit2gtk-4.1
depend = libayatana-appindicator
depend = hicolor-icon-theme
EOF

(
  cd "$STAGE"
  tar --numeric-owner --owner=0 --group=0 --zstd -cf "$OUT_PKG" .PKGINFO opt usr
)
echo "Built: ${OUT_PKG} ($(du -h "$OUT_PKG" | cut -f1))"
