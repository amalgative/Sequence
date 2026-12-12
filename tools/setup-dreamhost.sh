#!/usr/bin/env bash
# Set up GitHub's automatic upload to DreamHost — for BOTH targets.
#
#   sequence.amalgative.com   the web preview
#   dl.amalgative.com         the downloads, under sequence/
#
# ⛔⛔ **COPIED FROM `Amalgative Draft/tools/setup-dreamhost.sh` (bbad24ef, 2026-09-14)
# AND ADAPTED.** Keep the STRUCTURE diffable against Draft's: it is the more careful of
# the two scripts in the family and the differences below are Sequence's facts, not
# improvements. ⚠ A third variant existed in a Redline session's scratch folder and had a
# real defect Draft's cannot have — its `fail()` wrote to stdout while being called inside
# `$(…)`, so its failures were swallowed and the script died silently. Draft's `die()`
# writes to stderr and `setup_user` is called as a statement. **That is why this is a copy
# of Draft's and not of that one.**
#
# ⚠⚠ **RUN THIS YOURSELF, IN YOUR OWN TERMINAL.** It asks for your DreamHost
# password once (via `ssh-copy-id`) and it writes a PRIVATE KEY into a GitHub
# secret. Neither must pass through a chat session, which is why this is a
# script you run rather than something an assistant does for you. It never
# prints the private key, and it never sends it anywhere except `gh secret set`.
#
#   bash tools/setup-dreamhost.sh
#
# ⛔⛔ **NOTHING IN THIS REPOSITORY CONSUMES THESE SECRETS YET, AND THAT IS THE ONE
# DIFFERENCE FROM DRAFT WORTH READING TWICE.** Draft's copy tells you the web preview
# publishes on the next push to main; here it does not, because Sequence has NO
# `.github/workflows/web-deploy.yml` and no `release.yml` — only `couplings.yml` and
# `gate.yml`. `tools/publish.mjs` still targets DreamObjects over S3/SigV4, a path
# confirmed dead on 2026-09-14, and `tools/publishSsh.mjs` is ported but wired to nothing.
# ▶▶ **Running this is still worth doing** — the secrets are correct and waiting when the
# workflows land — **but it will not publish anything today.** A secret that exists and is
# unused is better than one missing when the workflow arrives; believing it is wired would
# be worse than either.
#
# ⚠ What it needs first, from the DreamHost panel:
#   - the SERVER name for the site      (Manage Websites -> the site -> server)
#   - a user with SSH ENABLED           (Websites -> Files Access -> the user)
#   - the server's ED25519 FINGERPRINT  (same Files Access page)
#
# ⛔ SNAGS THAT HAVE ALREADY COST TIME — Draft's, kept verbatim because they are the
# family's and not one product's:
#  (a) "Connection closed by <host>" immediately after the password is a WRONG
#      PASSWORD, or a password changed in the panel and never saved — it is NOT
#      the symptom of an SFTP-only user. Reset it in the panel and try again.
#  (b) The site folder is /home/<user>/<site> — e.g. /home/<web user>/sequence.amalgative.com
#  (c) `rsync` and `ssh` in CI need the user to have SHELL access (SSH), not just
#      SFTP. The toggle is on that user's Files Access page.
#
# ⛔⛔ NO ACCOUNT, SERVER OR FOLDER OF THE OWNER'S IS WRITTEN IN THIS FILE (owner's ruling,
# 2026-10-13: they are one deployment's settings, not source). The questions below take
# their DEFAULTS from the untracked `tools/hosting.local.json` when it exists — `host`,
# `hostFingerprint`, `web.user`, `downloads.user` (see `tools/hosting.example.json`) — and
# otherwise ask with no default.

set -euo pipefail

die() { printf '\n⛔ %s\n' "$*" >&2; exit 1; }
say() { printf '\n▸ %s\n' "$*"; }
# ⚠ RE-PROMPTS rather than dying on an empty answer. Dying meant one stray Enter
# threw away every answer already given and sent you back to the first question —
# which is a poor trade for a script whose whole job is to be run once, carefully.
ask() {
  local p="$1" d="${2:-}" v
  while true; do
    if [ -n "$d" ]; then read -rp "$p [$d]: " v || die "cancelled"; echo "${v:-$d}"; return; fi
    read -rp "$p: " v || die "cancelled"
    [ -n "$v" ] && { echo "$v"; return; }
    printf '   ⚠ that cannot be empty — Ctrl-C to abort\n' >&2
  done
}

# A setting from the untracked local file, or nothing. `node` because the file is JSON and this is
# a node repository; a missing file, a missing key or a missing node all print nothing.
LOCAL_SETTINGS="$(cd "$(dirname "$0")" && pwd)/hosting.local.json"
local_setting() {
  [ -f "$LOCAL_SETTINGS" ] || return 0
  node -e 'const v = String(process.argv[2]).split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))); if (typeof v === "string") process.stdout.write(v)' \
    "$LOCAL_SETTINGS" "$1" 2>/dev/null || true
}

command -v gh  >/dev/null || die "the GitHub CLI (gh) is not installed"
command -v ssh >/dev/null || die "ssh is not installed"
gh auth status >/dev/null 2>&1 || die "gh is not logged in — run: gh auth login"

# ⚠ The default is the repository THIS checkout belongs to, read from its own remote (from the
# script's folder, so it holds wherever this is run from) — never a name written here. A re-copy
# carries its source's name in and would send these secrets to the wrong product, and this file
# is published, so no repository name belongs in it at all.
REPO=$(ask "GitHub repo" "$(cd "$(dirname "$0")" && gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null || true)")
gh repo view "$REPO" >/dev/null 2>&1 || die "cannot see $REPO — check the name and your gh login"

say "Which target?"
echo "   1) sequence.amalgative.com — the web preview"
echo "   2) dl.amalgative.com    — the downloads"
echo "   3) both"
CHOICE=$(ask "choose 1, 2 or 3" "3")
case "$CHOICE" in 1|2|3) ;; *) die "choose 1, 2 or 3" ;; esac

# ⚠ The server was MEASURED, not assumed: on 2026-09-14 the reverse DNS for dl / draft /
# redline / amalgative.com all resolved to the SAME shared server. Its name is the `host` in
# tools/hosting.local.json, offered as the default when that file exists. Override it if the
# panel says otherwise.
HOST=$(ask "DreamHost SERVER for these sites" "$(local_setting host)")

# ── the server's host key, checked against the panel ───────────────────────────
# ⚠⚠ This is the ONE step that cannot be skipped safely. Without it the first
# connection trusts whatever answers on that name, and a green deploy would mean
# only that SOMETHING accepted the upload.
say "Fetching the host key for $HOST"
KEYSCAN=$(ssh-keyscan -t ed25519 "$HOST" 2>/dev/null) || die "could not reach $HOST"
[ -n "$KEYSCAN" ] || die "$HOST returned no ED25519 host key"
FP=$(printf '%s\n' "$KEYSCAN" | ssh-keygen -lf - | awk '{print $2}')
printf '\n   fingerprint: %s\n' "$FP"
echo "   ⚠ Compare that with the ED25519 fingerprint on the DreamHost panel's"
echo "     Files Access page. If they differ, STOP."
# ⚠ For the family's server this was independently seen twice on 2026-09-14 — by a
# keyscan here and from the panel by the Redline session — and is kept as
# `hostFingerprint` in tools/hosting.local.json, shown only when `host` there is the
# server being set up. It is a convenience for comparison, NOT a substitute for
# looking: a value printed by the same script that fetched the key proves nothing on
# its own.
EXPECTED_FP=$(local_setting hostFingerprint)
if [ -n "$EXPECTED_FP" ] && [ "$HOST" = "$(local_setting host)" ]; then
  echo "     (expected for this server, from hosting.local.json: $EXPECTED_FP)"
fi
# ⚠ Accepts y/yes in any case, and NOTHING else. The default stays "no" and an
# unrecognised answer still refuses: this is the one gate that decides whether a
# key gets installed on a host, so it must be easy to AGREE with deliberately and
# impossible to pass by accident. Rejecting "y" was strictness with no safety in
# it — it just made the careful answer look like the wrong one.
CONF=$(ask "does it match? (y/n)" "n")
case "${CONF,,}" in
  y | yes) ;;
  *) die "not confirmed — nothing was changed" ;;
esac

# ── one deploy key per user, reused if present ────────────────────────────────
setup_user() {           # $1 = ssh user, $2 = a folder that must exist
  local user="$1" folder="$2" key="$HOME/.ssh/dreamhost_deploy_$1"
  if [ -f "$key" ]; then say "Reusing existing key $key"
  else say "Creating $key"; ssh-keygen -t ed25519 -N "" -C "github-deploy-$user" -f "$key" >/dev/null; fi

  # ⚠ Only ask for the password if the key does not ALREADY log in — re-running
  # this script must not demand the password every time.
  if ssh -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new \
         "$user@$HOST" true 2>/dev/null; then
    say "The key already logs in as $user — no password needed"
  else
    say "Installing the public key. DreamHost will ask for ${user}'s password ONCE."
    echo "   ⚠ 'Connection closed' here means a wrong or unsaved password, NOT an SFTP-only user."
    if ! ssh-copy-id -i "$key.pub" -o StrictHostKeyChecking=accept-new "$user@$HOST"; then
      # ⛔⛔ THIS USED TO BLAME SNAG (a) — A WRONG PASSWORD — AND THAT IS A GUESS, NOT A
      # DIAGNOSIS. Measured on 2026-09-14: the web user failed here with a password its owner
      # was certain of, while the downloads user and a third account authenticated from the
      # same machine seconds later. `ssh-copy-id` has to authenticate AND THEN RUN A SHELL COMMAND to append
      # to `~/.ssh/authorized_keys`; those two fail differently and ssh's own message does not
      # always separate them. A script that names one cause sends the reader to re-type a
      # password that was never the problem.
      echo "" >&2
      # ⚠ Evidence first, and it is cheap: if ANY other DreamHost key on this machine logs in,
      # the host, the network and the key format are all exonerated in one line.
      for other in "$HOME"/.ssh/dreamhost_deploy_*; do
        [ -f "$other" ] || continue
        case "$other" in *.pub) continue ;; esac
        [ "$other" = "$key" ] && continue
        o_user="$(basename "$other" | sed 's/^dreamhost_deploy_//')"
        if ssh -i "$other" -o IdentitiesOnly=yes -o BatchMode=yes "$o_user@$HOST" true 2>/dev/null; then
          echo "   ℹ $o_user already logs in to $HOST from this machine, so the host, the network" >&2
          echo "     and the key format are NOT the problem — this is specific to $user." >&2
          break
        fi
      done
      cat >&2 <<HINT

   Two causes look the same here. Tell them apart with ONE command — it will ask
   for ${user}'s password again:

       ssh -o PubkeyAuthentication=no $user@$HOST 'echo SHELL_OK'

     prints SHELL_OK      the password is right and the shell works, so something
                          else failed — re-run this script, it is safe to repeat
     no SHELL_OK, or
     'Connection closed'  SFTP-ONLY (snag c). The password is fine; the account
                          has no shell to append the key with. Turn SHELL access
                          on for $user: DreamHost panel -> Websites -> Files
                          Access -> $user, then re-run this script.
     'Permission denied'  the password really is being rejected (snag a)
HINT
      die "ssh-copy-id failed for $user — read the two causes above before re-typing anything"
    fi
    ssh -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes "$user@$HOST" true \
      || die "the key still does not log in — does $user have SHELL access, not just SFTP? (snag c)"
  fi

  # ⚠ Check the folder BEFORE writing secrets: a deploy that authenticates and
  # then writes into a path that does not exist is the harder failure to read.
  ssh -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes "$user@$HOST" "test -d '$folder'" \
    || die "$folder does not exist on $HOST — the site folder is /home/<user>/<site> (snag b)"
  say "Confirmed $folder exists"
  DEPLOY_KEY_FILE="$key"
}

# ⛔⛔ NO `--body`. `gh secret set` reads stdin ONLY when --body is omitted;
# `--body -` sets the secret to the literal string "-". This shipped that way on
# 2026-09-14 and wrote "-" into all eight secrets. The tell was in the failed
# deploy log: GitHub masks secret VALUES, so every "-" in the script was redacted
# and `rsync -rlzc` appeared as `rsync ***rlzc`. A masked hyphen means a secret
# whose value is a hyphen.
# ⚠ `%s\n` keeps the trailing newline an OpenSSH private key needs; `$(cat …)`
# strips it.
set_secret() {
  printf '%s\n' "$2" | gh secret set "$1" --repo "$REPO" || die "could not set $1"
  echo "   set $1"
}

if [ "$CHOICE" = "1" ] || [ "$CHOICE" = "3" ]; then
  say "── sequence.amalgative.com (web preview) ──"
  # ⚠ The two users were provisioned on 2026-09-14 and are DIFFERENT accounts on the
  # SAME server. Defaulted from tools/hosting.local.json (`web.user`) when it exists,
  # because the folder default below is derived from this answer and a typo here
  # produces a path that does not exist.
  WEB_USER=$(ask "SSH user for sequence.amalgative.com" "$(local_setting web.user)")
  WEB_PATH=$(ask "site folder" "/home/$WEB_USER/sequence.amalgative.com")
  setup_user "$WEB_USER" "$WEB_PATH"
  set_secret DREAMHOST_SSH_HOST "$HOST"
  set_secret DREAMHOST_SSH_USER "$WEB_USER"
  set_secret DREAMHOST_SSH_KEY  "$(cat "$DEPLOY_KEY_FILE")"
  set_secret DREAMHOST_WEB_PATH "$WEB_PATH"
  set_secret DREAMHOST_KNOWN_HOSTS "$KEYSCAN"
fi

if [ "$CHOICE" = "2" ] || [ "$CHOICE" = "3" ]; then
  say "── dl.amalgative.com (downloads) ──"
  # ⚠⚠ DL-PREFIXED NAMES, deliberately. dl.amalgative.com may belong to a
  # DIFFERENT DreamHost user from the web preview, and this repo already holds
  # the web deploy's DREAMHOST_SSH_USER/KEY. Overwriting those would break it.
  DL_USER=$(ask "SSH user for dl.amalgative.com" "$(local_setting downloads.user)")
  DL_PATH=$(ask "downloads folder" "/home/$DL_USER/dl.amalgative.com")
  setup_user "$DL_USER" "$DL_PATH"
  set_secret DREAMHOST_DL_SSH_USER "$DL_USER"
  # ⚠⚠ NOTHING READS THIS YET, and in this repo for a second reason on top of Draft's:
  # no workflow runs `tools/publish.mjs`, AND `publish.mjs` here has not been ported to
  # the SSH backend at all — it still targets DreamObjects over S3/SigV4, a path
  # confirmed dead on 2026-09-14. So this secret is set for a future automated publish
  # and has no consumer today. Recorded rather than quietly omitted: a secret that
  # exists and is unused is better than one that is missing when the workflow
  # arrives, but believing it is wired would be worse than either.
  set_secret DREAMHOST_DL_SSH_KEY  "$(cat "$DEPLOY_KEY_FILE")"
  DL_KEY_FILE="$DEPLOY_KEY_FILE"
  set_secret DREAMHOST_DL_PATH     "$DL_PATH"
  set_secret DREAMHOST_SSH_HOST    "$HOST"
  set_secret DREAMHOST_KNOWN_HOSTS "$KEYSCAN"
fi

say "Done. Secrets now on $REPO:"
gh secret list --repo "$REPO" | grep -i dreamhost || true
cat <<'NEXT'

▸ What happens now

  ℹ GitHub Actions CI now deploys the web version to GitHub Pages (web-deploy.yml)
    and publishes desktop releases and update feeds to GitHub Releases (linux.yml,
    windows.yml), without DreamHost secrets. These SSH keys and settings are only
    used for manual deploys via tools/deploy-web.mjs or legacy hosting fallback.

▸ This script never printed the private key and never sent it anywhere but
  `gh secret set`. To rotate: delete ~/.ssh/dreamhost_deploy_<user> and re-run.
NEXT

# ⚠⚠ THE LOCAL HALF, and it matters most when the two sites have DIFFERENT users.
# `publish.mjs` runs on this machine, not in CI, and `publishSsh.mjs` only passes
# `-i` when DREAMHOST_SSH_KEY_FILE is set. Without it ssh offers the DEFAULT key —
# which, with separate logins, belongs to the OTHER account and is refused.
if [ -n "${DL_KEY_FILE:-}" ]; then
  cat <<LOCAL

▸ To publish a release to dl.amalgative.com from THIS machine, put these in the
  UNTRACKED tools/hosting.local.json (copy tools/hosting.example.json) — publish.mjs
  and deploy-web.mjs read it for every variable the environment leaves unset:

    "host": "$HOST",
    "downloads": { "user": "$DL_USER", "path": "$DL_PATH", "keyFile": "$DL_KEY_FILE" }

  or export the same settings in the shell you publish from:

    export DREAMHOST_SSH_HOST=$HOST
    export DREAMHOST_DL_SSH_USER=$DL_USER
    export DREAMHOST_DL_PATH=$DL_PATH
    export DREAMHOST_SSH_KEY_FILE=$DL_KEY_FILE
    npm run publish:release

  ⚠ The key file is REQUIRED when the two sites use different logins. Leaving it
    out makes ssh offer your default key, which is the web user's, and the
    download host refuses it.
  ⚠ .env is gitignored, but nothing loads it automatically; hosting.local.json is
    read by the tools themselves.
LOCAL
fi
