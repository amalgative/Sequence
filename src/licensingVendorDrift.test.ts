import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { basename, dirname, join, resolve } from "node:path";

/**
 * ⚠⚠ **THE VENDORED LICENSING TREE WAS INVISIBLE TO EVERY GATE IN THIS REPO.**
 * `npm test`, `npm run build` and `npm run audit` all pass over an edited
 * vendored file without a murmur; the only detector was `sync.mjs --check`,
 * which lives in the OTHER repository and never runs here. On 2026-08-26 a
 * bare-"Manage" prose sweep rewrote four of these files and the tree carried
 * the drift through **two green gate runs**.
 *
 * ⚠⚠ **THE FILE LIST IS DERIVED FROM THE BANNERS, NEVER DECLARED.** Each
 * vendored file's banner names its OWN source, so this gate cannot disagree
 * with the tool about which files are vendored. **A hand-written list is a
 * CLAIM.** The Draft session wrote theirs by walking `src/licensing/` and it
 * covered 13 of 14 — `src-tauri/src/licensing.rs` lives outside that directory,
 * which is precisely why a directory-shaped list missed it. Mine had the same
 * hole for the same reason until they said so.
 *
 * ⚠⚠ **STRIP BY FILE TYPE, NEVER BY A BLANKET COUNT.** `licensing.rs` takes a
 * ONE-line banner and the line beneath it is `//!` — a Rust doc comment that
 * starts with `//`. Draft shipped a strip that ate "up to two more `//` lines",
 * swallowed it, and got a FALSE POSITIVE reading as genuine drift. A strip that
 * guesses how much to remove eventually removes something that matters.
 *
 * ⚠ Exact-text matching is only safe because the banner is FROZEN: rewording it
 * drifts 12 files across 3 repos, 36 files needing coordinated re-sync, and
 * `sync.mjs` says so in its own comment. That fact is what makes this strict.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const WORKSPACE = resolve(REPO, "..");

/**
 * ⚠⚠ **THE SOURCE MOVED REPOSITORIES ON 2026-08-28 AND THIS GATE WENT RED, WHICH
 * IS THE ONLY REASON ANYONE NOTICED.** `amalgative-licence` was a standalone
 * repository **with no git remote at all** — 22 commits on one disk, while three
 * applications carried copies whose banners said *"fix it in that repo"*. It is a
 * `git subtree` of `amalgative-support` now, at `licence/`, and pushed.
 *
 * ⚠ The Draft session made the move and reported the shape; this repo's copy of
 * the gate was the last thing pointing at the old place. **It failed on the
 * VACUITY CONTROL** — *"found NO file carrying a vendoring banner"* — rather than
 * on a drift comparison, because the banner prefix it matched no longer existed.
 * **A gate that had quietly compared zero files would have said nothing at all.**
 *
 * ⚠⚠ **THE HARDCODED SIBLING DIRECTORY NAME IS GONE, AND THAT IS THE REAL
 * IMPROVEMENT.** This used to resolve against a literal
 * `"Amalgative Licence Startup Eula"`. **The banner already names its own source
 * path** — the tool writes it — so the path is now taken from the banner and
 * resolved workspace-relative. The gate cannot disagree with `sync.mjs` about
 * WHERE the source is, for the same reason it already could not disagree about
 * WHICH files are vendored. ⚠ One fewer literal sibling name is one fewer thing
 * `siblingRepoNames.test.ts` has to catch after a rename — and a gate naming a
 * stale sibling SKIPS, which reads as green.
 */

/**
 * ⚠ Deliberately just `"VENDORED from "`. Matching the PREFIX of a source path
 * is what pinned this to one repository; matching the marker alone follows the
 * tool wherever it points. The path that follows is checked to exist, so a
 * banner naming somewhere unreachable fails loudly and by name.
 */
const MARK = "VENDORED from ";
/** Banner size by file type, per `sync.mjs`. ⚠ `.rs` and `.css` take ONE line. */
const bannerLines = (f: string) => (/\.(css|rs)$/.test(f) ? 1 : 3);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") walk(p, out); }
    else if (/\.(ts|tsx|css|rs)$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Every file HERE that declares itself vendored, mapped to the hub path its own banner names. */
function vendored(): Array<{ mine: string; from: string }> {
  const found: Array<{ mine: string; from: string }> = [];
  for (const p of [...walk(join(REPO, "src")), ...walk(join(REPO, "src-tauri", "src"))]) {
    const first = readFileSync(p, "utf8").split("\n", 1)[0];
    const i = first.indexOf(MARK);
    if (i === -1) continue;
    found.push({ mine: p, from: first.slice(i + MARK.length).split(" ")[0] });
  }
  return found;
}

test("⚠⚠ the vendored licensing files have not been edited here", () => {
  const files = vendored();

  // VACUITY CONTROL. A comparison over zero files passes for free.
  assert.ok(files.length > 0, "found NO file carrying a vendoring banner — this gate checks nothing");

  /**
   * ⚠ The source repositories are whatever the banners' FIRST path segment
   * names — read, not declared. Today that is one repo; it was a different one
   * yesterday, and this line is why that cost a constant rather than a rewrite.
   */
  const roots = [...new Set(files.map((f) => f.from.split("/")[0]))];
  const missing = roots.filter((r) => !existsSync(join(WORKSPACE, r)));
  if (missing.length) {
    /**
     * A bare clone has no siblings and skipping is honest. A workspace that HAS
     * siblings but not this one has RENAMED it, and skipping there disarms the
     * gate exactly when it is needed.
     *
     * ⚠ **Matched case-INSENSITIVELY**, because the source repo is now
     * `amalgative-support` — lowercase, hyphenated — where the old one was
     * `Amalgative Licence Startup Eula`.
     * ⚠⚠ **AND THE FIRST VERSION OF THIS COMMENT OVERCLAIMED IT.** It said a
     * `startsWith("Amalgative")` test *"would have found no siblings and taken
     * the bare-clone escape"*. **Measured against this workspace: false** — the
     * capitalised siblings alone (`Amalgative Build`, `Amalgative Draft`, …) make
     * the list non-empty either way, so the assertion still fires here. What the
     * fold actually buys is a workspace whose Amalgative repos are ALL
     * lowercase, and a truthful list in the failure message. **Kept because it
     * is right, corrected because the reason given for it was not.**
     * ⚠ And presence is tested on the DIRECTORY, never on a top-level `src/`:
     * `amalgative-support` has none — the source is a level down at
     * `licence/src/`. The Draft session hit exactly that an hour ago.
     */
    /**
     * ⛔⛔ **A DIRECTORY CANNOT BE ITS OWN SIBLING, AND CI IS WHERE THAT STOPPED BEING PEDANTRY.**
     * GitHub checks out to `…/work/<repo>/<repo>`, so `WORKSPACE` is a
     * directory whose ONLY entry is this repo's own checkout — named after the private repository,
     * which starts with "amalgative". Without this filter the rule read that as *"siblings ARE here, so
     * this is a rename"*, refused to skip, and **failed every CI run**: measured 2026-09-14, run
     * 34902219699, the first gate to get past the billing limit in days.
     * ⚠ It still catches the case it exists for — a real workspace where the source has been
     * renamed — because a genuine sibling has a different name from this checkout.
     */
    const self = basename(REPO);
    const siblings = readdirSync(WORKSPACE, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name.toLowerCase().startsWith("amalgative"))
      .map((e) => e.name)
      .filter((name) => name !== self);
    assert.equal(
      siblings.length,
      0,
      `the vendoring source(s) ${missing.join(", ")} are missing, but Amalgative siblings ARE here ` +
        `(${siblings.join(", ")}) — so this is a rename or a move, not a bare clone, and skipping now ` +
        "would disarm the gate at the one moment it matters.",
    );
    return;
  }

  /**
   * ## ⛔⛔ A NAMED REF, NOT THE SIBLING'S WORKING TREE
   *
   * This read `readFileSync(join(WORKSPACE, from))` — whatever is on disk next
   * door **right now**. So this repo's gate went red or green according to
   * somebody else's uncommitted edit, or according to which branch that
   * checkout happened to be on. Measured 2026-09-16: `amalgative-support` was
   * on `claude/amalgative-docs-website-amxuvu`, so the comparison was against a
   * feature branch nobody here had heard of.
   *
   * ⚠⚠ **`origin/main` is the contract**, and it is the same ref `sync.mjs` is
   * run with (`--ref origin/main --hub-repo`). A vendored copy is supposed to
   * match what is PUBLISHED upstream, so a source change that is committed next
   * door but unpushed SHOULD read as drift here — that is the state where the
   * two repositories genuinely disagree about what the shared code is.
   *
   * ⚠ A missing ref is a REFUSAL, never a fall-back to the working tree: falling
   * back would restore the bug silently and pass, which is how this gate spent
   * weeks measuring the wrong thing.
   */
  const REF = "origin/main";
  const atRef = (root: string, pathInRepo: string): string => {
    try {
      return execFileSync("git", ["-C", join(WORKSPACE, root), "show", `${REF}:${pathInRepo}`], {
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      });
    } catch (e) {
      assert.fail(
        `${root}: could not read ${pathInRepo} at ${REF} — ${(e as Error).message.split("\n")[0]}\n` +
          `  The vendored copy is compared against the PUBLISHED source, not against whatever is\n` +
          `  checked out next door. Fetch that repository, or fix the ref this gate names.`,
      );
    }
  };

  const drifted: string[] = [];
  for (const { mine, from } of files) {
    const [root, ...rest] = from.split("/");
    const pathInRepo = rest.join("/");
    assert.ok(pathInRepo !== "", `${from}: a banner must name a path inside its repository`);

    const lines = readFileSync(mine, "utf8").split("\n");
    const n = bannerLines(mine);
    assert.match(lines.slice(0, n).join("\n"), /VENDORED/, `${from}: expected a ${n}-line banner — has it been reworded upstream?`);
    if (lines.slice(n).join("\n") !== atRef(root, pathInRepo)) drifted.push(from);
  }

  /**
   * ⚠⚠ **THE REMEDIATION NAMED THE WRONG TOOL, AND ONLY A SECOND MODULE COULD
   * SHOW IT.** This gate follows the BANNER wherever it points — which is why it
   * picked up `amalgative-support/updater/` on 2026-08-30 without being told —
   * but its failure message was still a hardcoded `licence/tools/sync.mjs`. The
   * first updater drift it caught sent the reader to the licence module's sync
   * tool for an updater file. **A gate general enough to find a new module is
   * not automatically general enough to explain it**, and the message is the
   * half nobody re-reads once the assertion works. The tool is derived from the
   * same first path segment the source is.
   *
   * ⚠ Each drifted file names its own tool, because two modules can drift in one
   * run and one instruction would be wrong for at least one of them.
   */
  const fix = (from: string) => {
    const [root, module] = from.split("/");
    return `${from} → \`node ${module}/tools/sync.mjs "<this app>"\` from \`${root}\``;
  };
  assert.deepEqual(
    drifted,
    [],
    `EDITED HERE. Fix each at its source and re-sync:\n  ${drifted.map(fix).join("\n  ")}`,
  );
});

/**
 * ⚠ **`sequenceHost.ts` is the ONE file in that directory this app owns** — the
 * module's single seam, and its own header says so. Everything beside it is
 * vendored.
 *
 * ⚠⚠ **The exemption is asserted to still COVER something.** A stale exemption
 * naming a file that no longer exists is a hole nobody is watching: the list
 * would go on excusing a name while a real un-bannered file slipped in beside
 * it. Guards check both directions.
 */
const LOCALLY_OWNED = ["src/licensing/sequenceHost.ts"];

test("⚠ every file under src/licensing/ is vendored, bar the one documented seam", () => {
  for (const f of LOCALLY_OWNED) {
    assert.ok(existsSync(join(REPO, f)), `${f} is exempted here but does not exist — stale exemption`);
  }
  const banners = new Set(vendored().map((v) => v.mine));
  const unbannered = walk(join(REPO, "src", "licensing"))
    .filter((p) => !banners.has(p))
    .map((p) => p.slice(REPO.length + 1))
    .filter((p) => !LOCALLY_OWNED.includes(p));
  assert.deepEqual(
    unbannered,
    [],
    "these sit in the vendored tree without a banner — either locally authored (they belong " +
      "elsewhere) or vendored files that LOST their banner, which would make them invisible above",
  );
});
