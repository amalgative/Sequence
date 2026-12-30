#!/usr/bin/env bash
# Build a FUSE-free single-file Flatpak bundle from a built Amalgative Sequence AppImage.
# Usage: bash packaging/build-flatpak.sh <path-to-AppImage> <version> <x86_64|aarch64> [out-dir]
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
OUT_DIR="${OUT_DIR_ARG:-${REPO_ROOT}/src-tauri/target/release/bundle/flatpak}"
mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"
OUT_FLATPAK="${OUT_DIR}/Amalgative-Sequence_${VERSION}_${ARCH}.flatpak"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

chmod +x "$APPIMAGE_ABS"
(
  cd "$WORK"
  APPIMAGE_EXTRACT_AND_RUN=1 "$APPIMAGE_ABS" --appimage-extract >/dev/null
)

cp "${REPO_ROOT}/packaging/com.amalgative.sequence.yml" "${WORK}/com.amalgative.sequence.yml"
cp "${REPO_ROOT}/packaging/com.amalgative.sequence.metainfo.xml" "${WORK}/com.amalgative.sequence.metainfo.xml"
sed -i 's|<launchable type="desktop-id">amalgative-sequence.desktop</launchable>|<launchable type="desktop-id">com.amalgative.sequence.desktop</launchable>|' "${WORK}/com.amalgative.sequence.metainfo.xml"

RELEASE_DATE="$(node -e '
const fs = require("fs");
try {
  const v = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  process.stdout.write(v.releasedOn || new Date().toISOString().slice(0, 10));
} catch {
  process.stdout.write(new Date().toISOString().slice(0, 10));
}
' "${REPO_ROOT}/version.json")"

node -e '
const fs = require("fs");
const p = process.argv[1];
const ver = process.argv[2];
const date = process.argv[3];
let xml = fs.readFileSync(p, "utf8");
const block = `  <releases>\n    <release version="${ver}" date="${date}" />\n  </releases>\n</component>`;
xml = xml.replace("</component>", block);
fs.writeFileSync(p, xml);
' "${WORK}/com.amalgative.sequence.metainfo.xml" "$VERSION" "$RELEASE_DATE"

cp "${REPO_ROOT}/packaging/amalgative-sequence.desktop" "${WORK}/com.amalgative.sequence.desktop"
sed -i 's|^Icon=.*|Icon=com.amalgative.sequence|' "${WORK}/com.amalgative.sequence.desktop"

ICON_SRC="${REPO_ROOT}/src-tauri/icons/128x128@2x.png"
if [ -f "$ICON_SRC" ]; then
  cp "$ICON_SRC" "${WORK}/icon.png"
else
  echo "Icon not found: $ICON_SRC" >&2
  exit 2
fi

USER_ARGS=(--user)
if ! flatpak info --user org.gnome.Sdk//50 >/dev/null 2>&1 && flatpak info --system org.gnome.Sdk//50 >/dev/null 2>&1; then
  USER_ARGS=()
fi

flatpak-builder \
  "${USER_ARGS[@]}" \
  --force-clean \
  --disable-rofiles-fuse \
  --state-dir="${WORK}/state" \
  --arch="$ARCH" \
  --repo="${WORK}/repo" \
  "${WORK}/build" \
  "${WORK}/com.amalgative.sequence.yml"

flatpak build-bundle \
  --arch="$ARCH" \
  "${WORK}/repo" \
  "$OUT_FLATPAK" \
  com.amalgative.sequence

echo "Built: ${OUT_FLATPAK} ($(du -h "$OUT_FLATPAK" | cut -f1))"
