#!/usr/bin/env bash
# C1 for Sequence: generate Sequence's OWN updater signing key and wire it in.
#
# ⚠⚠ RUN THIS YOURSELF, IN YOUR OWN TERMINAL, from the repo root:
#
#   bash tools/setup-signing-key.sh
#
# It creates a PRIVATE SIGNING KEY and puts it in a GitHub secret. Neither may pass
# through a chat session, which is why this is a script you run. It never prints the
# private half.
#
# ⛔⛔ PORTED FROM Redline `9ca503a9:tools/setup-signing-key.sh`,
# 2026-09-14. Body kept diffable against theirs; only the repo default, the key file
# name and the prose differ. Theirs descends from Draft's `791d1237` and carries two
# corrections this session found and reported:
#   - NO heredocs anywhere. Draft's closing note was an UNQUOTED heredoc containing
#     backticks and the shell RAN the command named in the prose — measured here on
#     2026-09-14, in `setup-dreamhost.sh`, where it executed a real publish.
#   - The passphrase is typed TWICE and is now VERIFIED before any secret is set.
#
# ⚠ Owner's call, 2026-09-14: each app gets its OWN key, so one leak cannot affect
# both. `tools/updaterConfig.mjs` refuses Draft's and Redline's public keys BY NAME
# for that reason — copying a working config is exactly how the wrong key ships, and
# Draft pulled four builds after doing it with its development key.
#
# ⛔⛔ LOSING THE PRIVATE HALF IS UNRECOVERABLE. Every build trusts exactly one
# public key; without the private half no future build can be signed for anyone
# already running one, and they must reinstall by hand. It fails silently: the
# app checks for updates forever and installs none.
#
# ⚠ AFTERWARDS IS NOT AUTOMATIC, and Sequence is further back than Redline was.
# This script writes the PUBLIC key into `src-tauri/tauri.conf.json` and stops.
# Turning on signed builds needs the plugin registered, the capabilities, and
# `createUpdaterArtifacts` — none of which anything in this repo can verify, because
# NOTHING HERE BUILDS TAURI (no cargo step in `npm test`, no cargo on the machine
# this was written on). ⛔ And the updater plugin PANICS AT STARTUP if
# `plugins.updater.pubkey` is absent, so the plugin must be registered only after
# this has run — never before.

set -euo pipefail

die() { printf '\n⛔ %s\n' "$*" >&2; exit 1; }
say() { printf '\n▸ %s\n' "$*"; }
line() { printf '%s\n' "$*"; }
ask() {
  local p="$1" d="${2:-}" v
  while true; do
    if [ -n "$d" ]; then read -rp "$p [$d]: " v || die "cancelled"; printf '%s' "${v:-$d}"; return; fi
    read -rp "$p: " v || die "cancelled"
    [ -n "$v" ] && { printf '%s' "$v"; return; }
    printf '   ⚠ that cannot be empty — Ctrl-C to abort\n' >&2
  done
}
confirm() { case "$(ask "$1 (y/n)" "n")" in [yY]|[yY][eE][sS]) return 0;; *) return 1;; esac; }

command -v gh >/dev/null || die "the GitHub CLI (gh) is not installed"
[ -x node_modules/.bin/tauri ] || die "run this from the root of the Sequence repo, after npm ci"
gh auth status >/dev/null 2>&1 || die "gh is not logged in — run: gh auth login"
[ -f src-tauri/tauri.conf.json ] || die "run this from the root of the Sequence repo"

# ⚠ The default is the repository THIS checkout belongs to, read from its own remote — never a
# name written here. A port carries its source's name in and would key the wrong product, and
# this file is published, so no repository name belongs in it at all.
REPO="$(ask "GitHub repo" "$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null || true)")"
gh repo view "$REPO" >/dev/null 2>&1 || die "cannot see $REPO"

# ── refuse to clobber a key that is already there ─────────────────────────────
CUR_FP="$(node -e '
  const {createHash}=require("crypto"),fs=require("fs");
  const pk=(JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json","utf8")).plugins?.updater?.pubkey)??"";
  process.stdout.write(pk?createHash("sha256").update(pk).digest("hex").slice(0,16):"none");')"
if [ "$CUR_FP" != "none" ]; then
  say "tauri.conf.json already carries an updater key (fingerprint $CUR_FP)."
  line "   ⛔ Replacing it strands everyone running a build that trusts it."
  # ⚠⚠ Moving where releases are BUILT (to another repository, as the open release did) needs the
  # SAME key on the new repository, never a new one: every installed copy trusts this public key,
  # whichever repository built the update. So that move is two secrets set by hand from the
  # backed-up private half, and this script is the wrong tool for it.
  line "   ⚠ Releases moving to another repository? Do NOT replace the key. Set that repository's"
  line "     TAURI_SIGNING_PRIVATE_KEY (the backed-up key file's contents) and"
  line "     TAURI_SIGNING_PRIVATE_KEY_PASSWORD by hand, from the key you already have."
  confirm "replace it anyway?" || die "nothing was changed"
fi

KEYDIR="$(ask "where to write the keypair (a directory you will back up)" "$HOME/.amalgative-keys")"
mkdir -p "$KEYDIR" && chmod 700 "$KEYDIR"
KEY="$KEYDIR/sequence-updater.key"
[ -e "$KEY" ] && die "$KEY already exists — move it aside first; this script will not overwrite a key"

say "A passphrase protects the key file at rest (and in your backup)."
line "   If you set one it ALSO goes into a GitHub secret so CI can sign."
if confirm "set a passphrase?"; then USE_PASS=1; else USE_PASS=0; fi

say "Generating the keypair"
if [ "$USE_PASS" = "1" ]; then
  node_modules/.bin/tauri signer generate -w "$KEY" || die "key generation failed"
  read -rsp "Type the SAME passphrase again for the CI secret (hidden): " PASS || die "cancelled"
  printf '\n'
else
  node_modules/.bin/tauri signer generate --ci -p "" -w "$KEY" || die "key generation failed"
  PASS=""
fi
[ -f "$KEY" ] && [ -f "$KEY.pub" ] || die "expected $KEY and $KEY.pub — generation did not produce them"
chmod 600 "$KEY"

# ⚠⚠ The passphrase is typed TWICE (once for the key, once for the CI secret) and a
# typo between them would leave a good key and a WRONG secret — found much later, as
# a CI signing error nobody connects to it (the Sequence session's review,
# 2026-09-14). So sign a throwaway file with the key and the second copy NOW, before
# any secret is set. Measured: a wrong password exits 1 with "Wrong password for that key".
CHECKDIR="$(mktemp -d)"
printf 'passphrase check\n' > "$CHECKDIR/check.txt"
if ! node_modules/.bin/tauri signer sign -f "$KEY" -p "$PASS" "$CHECKDIR/check.txt" >/dev/null 2>&1; then
  rm -rf -- "$CHECKDIR"
  die "the passphrase you typed for the CI secret does NOT unlock $KEY — nothing was saved to GitHub. Move the key aside and run this again."
fi
rm -rf -- "$CHECKDIR"
line "   ✓ the passphrase unlocks the key"

# ── the stop that matters ─────────────────────────────────────────────────────
say "⛔⛔ BACK UP THE PRIVATE HALF NOW, BEFORE CONTINUING:"
line "    $KEY"
line "  Put it somewhere offline and durable — Bitwarden (as an attachment or secure"
line "  note), plus the passphrase if you set one. NOT only on this machine."
line "  ⚠ If this file is lost, every Sequence build shipped from now on can never be"
line "    updated for anyone who installed it. There is no recovery."
confirm "have you backed it up somewhere that survives this machine dying?" \
  || die "stopping — the key exists at $KEY and nothing else was changed. Back it up, then move it aside (this script will not overwrite a key) and run this again — or, to keep this key, set the secrets and pubkey by hand from it."

# ── wire it in ────────────────────────────────────────────────────────────────
# ⛔ NO --body: gh reads stdin ONLY when --body is omitted; `--body -` stores "-".
say "Setting the CI secrets on $REPO"
gh secret set TAURI_SIGNING_PRIVATE_KEY --repo "$REPO" < "$KEY" || die "could not set TAURI_SIGNING_PRIVATE_KEY"
line "   set TAURI_SIGNING_PRIVATE_KEY"
printf '%s' "$PASS" | gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --repo "$REPO" \
  || die "could not set TAURI_SIGNING_PRIVATE_KEY_PASSWORD"
if [ "$USE_PASS" = "1" ]; then line "   set TAURI_SIGNING_PRIVATE_KEY_PASSWORD"; else line "   set TAURI_SIGNING_PRIVATE_KEY_PASSWORD (empty — no passphrase)"; fi

say "Putting the PUBLIC half into src-tauri/tauri.conf.json"
node -e '
  const fs=require("fs");
  const pub=fs.readFileSync(process.argv[1],"utf8").trim();
  const p="src-tauri/tauri.conf.json", c=JSON.parse(fs.readFileSync(p,"utf8"));
  c.plugins=c.plugins||{}; c.plugins.updater=c.plugins.updater||{};
  c.plugins.updater.pubkey=pub;
  fs.writeFileSync(p, JSON.stringify(c,null,2)+"\n");
' "$KEY.pub"
node -e '
  const {createHash}=require("crypto"),fs=require("fs");
  const pk=JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json","utf8")).plugins.updater.pubkey;
  console.log("   pubkey fingerprint "+createHash("sha256").update(pk).digest("hex").slice(0,16));'

say "Done. The private half is at $KEY and was never printed."
line "  Tell Claude. It commits the public key (it belongs in git), turns on signed"
line "  builds, and then the first release can be cut."
