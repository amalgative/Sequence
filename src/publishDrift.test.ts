import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { siblingPath } from "./model/siblingRepo";

/**
 * ⚠⚠ **`tools/publish.mjs` SAYS AT LINE 19 THAT IT IS "vendored into three
 * repositories", AND UNTIL 2026-08-28 NOTHING ENFORCED THAT.**
 *
 * The three copies drifted for ten days in BOTH directions and no instrument
 * said a word. Measured on 2026-08-28:
 *
 * - **Redline never forked at all** — its copy is byte-identical to our
 *   `5369001` (2026-08-18), frozen at the common ancestor. It lacks all four
 *   guards.
 * - **Draft was AHEAD of us**, not behind: its `d560064` (2026-08-19) added the
 *   orphan-`.sig` guard, which we did not have until it was ported here.
 * - **We** added three guards on 2026-08-26/27 that neither sibling has.
 *
 * ⚠⚠ **THE STANDING NOTE HAD ONLY ONE DIRECTION OF THAT** — *"Redline and Draft
 * have none of our three guards"* — and being ahead is invisible to a note
 * written from here. **A drift gate is the only thing that sees both ways.**
 *
 * ## ⚠ Why this is a PINNED LIST and not a byte-compare
 *
 * `common/chooserDrift.test.ts` asserts byte-identity because the chooser is
 * *supposed* to be identical. This file is NOT identical and will not be until
 * propagation is ruled on — a byte-compare would go red immediately and stay
 * red, and **`npm test` is the release gate**, so that would hold the suite
 * hostage to a decision no session can make.
 *
 * So the divergence is PINNED, in the shape this repo already uses for
 * `MODEL_REACHES_UP` and `LAYER_CYCLES_ALLOWED`: an exception list with a
 * **shrinking-direction half**. It fails when a gap **appears** — a new
 * divergence — and equally when a listed gap **closes** without the list being
 * updated. ⚠⚠ **The shrinking half is the half that finds things**: every guard
 * written on 2026-08-23 caught something within the hour, twice catching its own
 * author, and **a stale exemption is a hole nobody is watching** — which is
 * precisely the state this file was written to end.
 *
 * ## ⚠ What it does NOT do, written down before someone assumes otherwise
 *
 * It compares **four named guards and the sibling's surplus lines**, not
 * behaviour. A guard could be present and broken, or rewritten under another
 * name, and this stays green. **It raises the floor; it does not close the
 * class.**
 *
 * ⚠⚠ **THE REVERSE DIRECTION — what the sibling has that WE do not — IS PINNED BY
 * NAME, AND THIS PARAGRAPH USED TO DESCRIBE A RAW-LINE SET COMPARISON.** That
 * mechanism is gone as of 2026-08-29; see the `gained` test below for what
 * replaced it and, more importantly, **for what the replacement no longer
 * catches.**
 *
 * ⚠ The short version, because an unstated limit is how a partial guard becomes
 * an assumed-total one: it now compares **named markers**, so it sees a sibling
 * gaining something **we have written down** and is blind to a sibling gaining
 * anything **we have not**. The old set comparison had that property and lost it
 * to false alarms — a sibling's ordinary commit turned this repo's release gate
 * red, which is the failure mode this same docblock had already predicted for a
 * positional diff two paragraphs above.
 *
 * ⚠ It also does not propagate anything. Nothing here writes to a sibling — it
 * only refuses to let the divergence be silent, which is the rule Redline's and
 * Draft's own drift tests follow.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
/** Our own copy — anchored on `import.meta.url`, never on this repo's folder name
 *  (`selfRepoName.test.ts` lints exactly that).
 *  ⚠ The workspace `ROOT` that used to sit here is gone: the only thing that read it was
 *  the pair of hardcoded sibling names below, and `siblingPath` derives its own. */
const OURS = resolve(HERE, "..", "tools", "publish.mjs");

/**
 * ⚠⚠ **THIS PARAGRAPH USED TO DEFEND THE LITERALS, AND IT WAS WRONG IN A WAY THAT COST
 * FOUR TESTS.** It said the sibling paths were spelled as literals *"deliberately: that is
 * the shape `siblingRepoNames.test.ts` scans for, so these two names get rename protection
 * for free."* **The protection was never free and it was never protection.** That gate
 * scans for `"Amalgative X"` beside a `join(`, then checks the workspace for directories
 * whose names start with `Amalgative` — and on a host that spells its checkouts with
 * underscores it finds NONE, takes its own bare-clone escape, and verifies nothing. So the
 * literals below resolved to nothing, both siblings read as absent, and **all four tests
 * here skipped while the gate that was supposed to notice passed.** Measured 2026-09-19.
 *
 * ▶ **A shape a linter can see is not the same as a path that resolves.** The names now go
 * through `model/siblingRepo.ts`, which folds case, spaces and dashes and drops the family
 * prefix, so `Amalgative Redline` and a plain clone's `Redline` are the same repo;
 * `siblingRepoNames.test.ts` was inverted in the same commit and now refuses a hardcoded
 * spelling rather than trying to validate one.
 */
const REDLINE = siblingPath("Redline/tools/publish.mjs");
const DRAFT = siblingPath("Draft/tools/publish.mjs");

/**
 * ⚠⚠ **COMMENTS ARE STRIPPED BEFORE ANY MARKER IS MATCHED.** Two guards written
 * on 2026-08-23 matched their own explanatory comment within one hour of each
 * other, and this file is a live example of the risk: the docblock above names
 * every guard it looks for.
 *
 * ⚠ Line-based on purpose. A general comment stripper has to know that `//` inside
 * `https://dl.amalgative.com` is not a comment, and `publish.mjs` is full of such
 * URLs. Dropping whole comment LINES cannot make that mistake. Its limit: a
 * trailing `// note` after real code survives, which no marker here is affected by.
 */
const codeOnly = (source: string) =>
  source
    .split("\n")
    .filter((line) => {
      const t = line.trimStart();
      return !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
    })
    .join("\n");

/**
 * ⚠⚠ **A SIBLING IS READ AT ITS COMMITTED `HEAD`, NEVER FROM ITS WORKING TREE —
 * and this was changed on 2026-08-29 because the working-tree read went red on
 * another session's HALF-FINISHED EDIT.**
 *
 * Draft's session was mid-way through writing its own stale-artefact guard. Its
 * working tree carried **97** surplus lines against our seven pinned ones, so
 * this gate failed here **with nothing of ours changed** — and the "fix" it
 * invited was to pin somebody's uncommitted work-in-progress as the expected
 * state, which would have gone red again the moment they committed, reverted, or
 * kept typing.
 *
 * ⚠⚠ **The gate was asking a question no session can answer: *what is in your
 * editor right now?*** The question worth asking is ***what has this sibling
 * LANDED?*** — which is stable, is what a reader of that repo would see, and is
 * the thing a divergence note is actually about. **A cross-repo gate must read a
 * COMMIT; a working tree belongs to whoever is typing in it.**
 *
 * ⚠ The cost, stated rather than discovered later: a guard a sibling has written
 * but **not committed** reads here as ABSENT. That is correct for this gate — an
 * uncommitted guard protects nobody's release — but it means a `lacks` entry can
 * be momentarily pessimistic, and closing one is gated on that repo committing.
 */
function committed(file: string): string {
  const repo = dirname(dirname(file));
  const rel = file.slice(repo.length + 1);
  return execFileSync("git", ["-C", repo, "show", `HEAD:${rel}`], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
}

/** The four guards, by the one line of CODE that cannot be present without them. */
const GUARDS: Record<string, string> = {
  "stale-version-token (2026-08-29; ported from Draft) — refuses an artefact whose filename version token is not this version":
    "const VERSIONS_IN_NAME = /\\d+\\.\\d+\\.\\d+/g;",
  "partial-set (2026-08-27) — refuses a platform family missing a member":
    "const PLATFORM_FAMILIES = [",
  "stale-artefact (2026-08-27) — refuses an artefact built before the cut":
    'const cutAt = statSync("version.json").mtimeMs;',
  "orphan-sig (Draft, 2026-08-19; ported here 2026-08-28) — refuses a signed artefact that is not an update target":
    "const orphanSigs = all",
};

const SIBLINGS = [
  {
    name: "Redline",
    file: REDLINE,
    lacks: [
      "stale-version-token (2026-08-29; ported from Draft) — refuses an artefact whose filename version token is not this version",
    ] as string[],
    gained: {
      "name-mismatch (2026-08-26) — refuses an artefact whose filename disagrees with tauri.conf":
        "const PRODUCT_IN_NAME = new RegExp(",
    } as Record<string, string>,
    note:
      "uses PRODUCT_IN_NAME instead of VERSIONS_IN_NAME; shares partial-set, stale-artefact, and orphan-sig",
  },
  {
    name: "Draft",
    file: DRAFT,
    lacks: [] as string[],
    gained: {} as Record<string, string>,
    note:
      "aligned with Draft on all four guards and GitHub Releases publishing",
  },
];

/**
 * ⚠⚠ **THE VACUITY CONTROL, AND IT IS NOT DECORATION.** Every assertion below is
 * shaped *"the sibling LACKS x"*, which passes for free if the marker matches
 * nothing anywhere. A typo in one `GUARDS` value would report a hole that does
 * not exist and, worse, would keep reporting it after the guard travelled.
 */
test("⚠⚠ every guard marker is present EXACTLY ONCE in our own copy", () => {
  assert.ok(existsSync(OURS), `our own tools/publish.mjs is not at ${OURS}`);
  const ours = codeOnly(readFileSync(OURS, "utf8"));
  assert.ok(ours.includes("const UPDATABLE = ["), "that file is not publish.mjs");
  for (const [guard, marker] of Object.entries(GUARDS)) {
    assert.equal(
      ours.split(marker).length - 1,
      1,
      `the marker for "${guard}" appears ${ours.split(marker).length - 1} times in our own ` +
        `publish.mjs, not once. Every "the sibling lacks this" assertion below is only as ` +
        `true as this marker is.`,
    );
  }
});

for (const { name, file, lacks, gained, note } of SIBLINGS) {
  /**
   * ⚠⚠ **A `.git` MARKER, NOT `existsSync` ON THE DIRECTORY.** On 2026-08-26 a
   * vite server holding a stale cwd recreated `~/Dev/Amalgative Editor/.vite/deps/`
   * seconds after the rename, and that empty husk satisfied a directory check
   * while the gate it guarded went dark. **A build cache is enough to forge a
   * repository to a name check.**
   */
  const absent = !existsSync(join(dirname(dirname(file)), ".git")) || !existsSync(file);
  const why = `${name} is not a checkout beside us (looked for ${file})`;

  test(`⚠⚠ ${name}'s publish.mjs lacks EXACTLY the guards we have pinned`, { skip: absent && why }, () => {
    const theirs = committed(file);
    // ⚠ The reality control chooserDrift owes its shape to: a drift test that
    // reads an empty file passes forever.
    assert.ok(theirs.includes("const UPDATABLE = ["), `${file} is not publish.mjs`);

    const code = codeOnly(theirs);
    const missing = Object.entries(GUARDS)
      .filter(([, marker]) => !code.includes(marker))
      .map(([guard]) => guard)
      .sort();
    const pinned = [...lacks].sort();

    const closed = pinned.filter((g) => !missing.includes(g));
    const opened = missing.filter((g) => !pinned.includes(g));

    assert.deepEqual(
      missing,
      pinned,
      (closed.length
        ? `✅ GOOD NEWS, AND THE LIST IS NOW STALE. ${name} has GAINED:\n` +
          closed.map((g) => `    ${g}`).join("\n") +
          `\n  A guard travelled. Remove it from this file's \`lacks\` for ${name}, and check ` +
          `whether the other copies got it too — a propagation that stops at one repo is how ` +
          `this fork started.\n`
        : "") +
        (opened.length
          ? `⚠⚠ A NEW DIVERGENCE. ${name} is missing something it was not missing before:\n` +
            opened.map((g) => `    ${g}`).join("\n") +
            `\n  Either the sibling dropped a guard, or WE added one they never got. ` +
            `The second is how all three copies came apart in the first place.\n`
          : "") +
        `  Context: ${name} was ${note}.\n` +
        `  ⚠ Nothing here propagates anything — publishing to another repo is a ruling, not a test.`,
    );
  });

  /**
   * ⚠⚠ **THIS WAS A RAW-LINE SET COMPARISON UNTIL 2026-08-29, AND IT FAILED THE
   * WAY THIS FILE'S OWN DOCBLOCK PREDICTED A POSITIONAL DIFF WOULD.** That
   * docblock rejects a positional diff because it *"would fail on every ported
   * commit and teach people to re-pin it"* — and the set comparison did exactly
   * that: Draft landed one guard of its own and the surplus went **7 → 97
   * lines**, turning this repo's release gate red with nothing of ours changed.
   *
   * ⚠⚠ **The invited "fix" was to paste 97 of somebody else's lines in here as
   * the expected state** — which would go red again on their next commit, and
   * teach the next reader that re-pinning is the ritual. **A gate that cries wolf
   * on every sibling commit gets silenced, and then it is worse than absent.**
   *
   * ✅ So the divergence is pinned **BY NAME, against a marker line**, the same
   * shape `GUARDS` already uses. ⚠ **What that COSTS, stated plainly: it no
   * longer catches an UNKNOWN gain.** The raw-line check would have noticed
   * Draft's new guard without being told; this notices only what it is told to
   * look for. **That property is genuinely lost, not relocated** — the trade is a
   * gate that stays green under a sibling's normal work, and the honest way to
   * recover coverage is to read a sibling's log, which no test can do for you.
   */
  test(`⚠⚠ ${name}'s publish.mjs has EXACTLY the divergence we have named`, { skip: absent && why }, () => {
    const theirCode = codeOnly(committed(file));
    const ourCode = codeOnly(readFileSync(OURS, "utf8"));

    for (const [what, marker] of Object.entries(gained)) {
      assert.ok(
        theirCode.includes(marker),
        `⚠ ${name} no longer has "${what}".\n` +
          `  Either it was REMOVED there, or it moved to us and this entry should go.\n` +
          `  marker: ${marker}`,
      );
      assert.ok(
        !ourCode.includes(marker),
        `✅ GOOD NEWS — WE now have "${what}", which is pinned as ${name}'s.\n` +
          `  It travelled. Remove the entry from \`gained\` for ${name}.\n` +
          `  ⚠ And check the OTHER copies: a propagation that stops at one repo is how ` +
          `this fork started.`,
      );
    }
    assert.ok(
      theirCode.includes("const UPDATABLE = ["),
      `${file} is not publish.mjs — a drift test that reads the wrong file passes forever`,
    );
  });
}
