import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, dirname, join, resolve } from "node:path";
// ⚠ `tools/*.mjs` ships no type declarations, and adding a `.d.mts` beside it would be a second
// file to keep in step with the first — the convention `mutationSweepKill.test.ts` already set.
// ⛔⛔ Without this the bare runner is GREEN and `npm test` is RED at `tsc`, which is this repo's
// "two routes and both lie" defect: measured 2026-09-09, exit 2 with ZERO tests run.
// @ts-expect-error — untyped tool module, imported so the REAL rendering is tested
import { renderBlock, normaliseRepoDir as toolFold, pointers } from "../tools/shared-ui-index.mjs";
import { isFamilyDir, normaliseRepoDir, resolveSiblingRepo, workspaceDirs } from "./model/siblingRepo";

/**
 * ⚠⚠ **RULING G'S GATE — `SHARED_UI.md` DID NOT EXIST WHILE FILES ACROSS THIS
 * REPO TOLD READERS TO RECORD FORK DIVERGENCE IN IT**, and two of them made
 * claims about what it already said. `panels.ts` QUOTED a sentence from it.
 * That is this repo's signature defect — a surface pointing at something that is
 * not there — at family scale, and it survived because **no instrument here had
 * ever checked that a path named in a comment resolves.**
 *
 * ⚠ No count is written here on purpose: the figure moves whenever a file gains
 * or loses a citation, and a number in a comment is this repo's most perishable
 * kind of claim. `tools/shared-ui-index.mjs` derives it.
 *
 * ## What is gated, and what is deliberately not
 *
 * | | |
 * |---|---|
 * | the fork SET | ✅ pinned exactly, both directions |
 * | each origin RESOLVES at the sibling's mainline | ✅ |
 * | every `SHARED_UI.md` pointer in `src/` resolves | ✅ **the class, not the instance** |
 * | the family document exists and lists our rows | ✅ |
 * | how far each file has DIVERGED | ⛔ **never** |
 *
 * ⚠⚠ **THE DIVERGENCE NUMBERS ARE NOT PINNED, AND THAT IS THE DESIGN.** A count
 * moves when a SIBLING commits, with nothing of ours changing. `publishDrift`'s
 * raw-line half already failed exactly that way — it went red on another repo's
 * ordinary work and invited us to paste 97 of somebody else's lines in as the
 * expected state. **A cross-repo gate pins NAMES, never numbers.** The rendered
 * numbers are a measurement carrying its own date.
 *
 * ⚠ **Origins are read from a COMMIT, `main` first, never a working tree** — the
 * other half of the same lesson. Redline sat on a feature branch 17 commits
 * ahead of `main` while this was written, so bare `HEAD` would have made our
 * measurement depend on which branch somebody else had checked out.
 *
 * ## ⚠⚠ Why the checks are SPLIT into two tests
 *
 * `--check=structure` needs nothing outside this repository, so it runs
 * everywhere including a `git worktree` under `/tmp`. The full check reads the
 * siblings and the family document, and it SKIPS with a named reason when they
 * are not there. **That split exists because a cross-repo check that skips reads
 * exactly like one that passed** — this repo lost 14 tests that way once, and
 * wrote down *read the skip count, not the fail count*. Keeping the structural
 * half unconditional means the gate can never go entirely dark.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const WORKSPACE = resolve(REPO, "..");
const TOOL = join(REPO, "tools", "shared-ui-index.mjs");
const STRUCTURE = join(REPO, "shared-ui.json");

function runTool(...args: string[]): { code: number; out: string } {
  try {
    const out = execFileSync("node", [TOOL, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? 1, out: `${err.stdout ?? ""}${err.stderr ?? ""}` };
  }
}

/**
 * ⚠⚠ **THE VACUITY CONTROL, AND IT IS NOT DECORATION.** Every assertion below is
 * shaped *"the generated set matches the pinned set"*, which passes for free if
 * the extractor finds nothing — a header regex that stopped matching would make
 * this file green and silent, which is exactly how a guard dies. So the pinned
 * set is checked against the TREE here, independently of the tool: each file
 * must exist and must really carry the header the index claims for it.
 */
test("⚠⚠ every file the index pins really carries a fork header", () => {
  assert.ok(existsSync(STRUCTURE), `shared-ui.json is not at ${STRUCTURE}`);
  const { forks } = JSON.parse(readFileSync(STRUCTURE, "utf8")) as {
    forks: Array<{ file: string; originRepo: string; originPath: string; forkedOn: string }>;
  };
  assert.ok(forks.length > 0, "shared-ui.json pins no files at all — the extractor has gone silent");
  for (const f of forks) {
    const path = join(REPO, f.file);
    assert.ok(existsSync(path), `${f.file} is pinned in shared-ui.json but is not in the tree`);
    const head = readFileSync(path, "utf8").split("\n", 3).join("\n");
    assert.ok(
      head.includes(`FORKED from ${f.originRepo} (${f.originPath}) on ${f.forkedOn}`),
      `${f.file}'s header does not match what shared-ui.json pins for it`,
    );
  }
});

/**
 * ⚠⚠⚠ **THE TWO COPIES OF THE SIBLING-NAME FOLD ARE COMPARED BY EXECUTION, NOT BY A
 * COMMENT PROMISING THEY MATCH.**
 *
 * `tools/shared-ui-index.mjs` is run by bare node — it is the first command in `npm test`
 * — so it CANNOT import `model/siblingRepo.ts`. The duplicate is forced by the runtime.
 * What is not forced is leaving the two to drift: `CLAUDE.md`'s rule for exactly this case
 * is to **make one read the other rather than trusting a comment**, and two copies of a
 * resolution rule is precisely what put a silent hole in the servers repo on 2026-08-11 —
 * only one copy was taught about directory naming and the other went on skipping.
 *
 * ⚠ The table carries **both real spellings**, because the disagreement that matters is
 * not an abstract one: it is `Amalgative Redline` on the Linux host against an underscored
 * lower-case folder on the Mac and a plain clone's `Redline`. The underscored rows use a
 * made-up product (`Zzz`): the real ones are private repository names, and this file is
 * published. ⚠ It also carries the negative case — two names that
 * must NOT fold together — since a fold that collapsed everything would satisfy an
 * equality check on positives alone.
 *
 * ⛔ This gate needs no sibling and no filesystem, so it carries no `skip`. It is the half
 * that can never go dark.
 */
test("⚠⚠⚠ the tool's forced COPY of the sibling-name fold agrees with siblingRepo.ts", () => {
  const SPELLINGS = [
    "Amalgative Redline",
    "Redline",
    "Amalgative-Redline",
    "amalgative-support",
    "Amalgative Support",
    "Amalgative_Zzz",
    "AMALGATIVE_DRAFT",
    "Amalgative Server",
    "amalgative", /* the bare family word: no product follows, so nothing is dropped */
  ];
  assert.equal(typeof toolFold, "function", "the tool no longer exports its fold — it cannot be compared");
  const disagree = SPELLINGS.filter((s) => toolFold(s) !== normaliseRepoDir(s));
  assert.deepEqual(
    disagree,
    [],
    "the copy in `tools/shared-ui-index.mjs` folds these differently from " +
      "`model/siblingRepo.ts`. One of the two resolves a sibling the other cannot, and the " +
      `loser SKIPS, which reads as green:\n  ${disagree
        .map((s) => `${s}: tool=${toolFold(s)} src=${normaliseRepoDir(s)}`)
        .join("\n  ")}`,
  );
  // ⚠ The fold really folds — an equality check between two identity functions passes too.
  assert.equal(toolFold("Amalgative Redline"), "redline");
  // ⚠ And the family prefix is DROPPED — the half that lets a public clone's `Redline` and
  // this host's `Amalgative Redline` be one sibling. A fold that kept it passes the
  // agreement check above and leaves every public-name gate skipping.
  assert.equal(toolFold("Amalgative_Zzz"), toolFold("Zzz"));
  // ⚠ And it does not collapse DIFFERENT repos into one, which would resolve the wrong tree.
  assert.notEqual(toolFold("Amalgative Redline"), toolFold("Amalgative Draft"));
});

/**
 * ⚠⚠ **THE SKIP ABOVE MUST MEAN A BARE CLONE, NOT A SPELLING WE CANNOT FOLD** — and this
 * test carries no `skip`, because a conditional guard cannot report that its own condition
 * was wrong. That is the shape that kept `chooserDrift` dark for five tests.
 */
test("⚠⚠ if the full check is SKIPPING, it is because there is no Redline", () => {
  const siblings = workspaceDirs().filter(
    (d) => isFamilyDir(d) && d !== basename(REPO),
  );
  if (siblings.length === 0) return; /* bare clone — nothing to mismatch */
  assert.ok(
    resolveSiblingRepo("Redline") !== null,
    `Redline did not resolve, but these Amalgative checkouts ARE beside us ` +
      `(${siblings.join(", ")}) — so the full \`--check\` is skipping rather than passing, ` +
      "and with it every origin, the family document and the dangling-pointer sweep.",
  );
});

test("⚠ the fork set matches the headers in the tree, both directions", () => {
  const { code, out } = runTool("--check=structure");
  assert.equal(code, 0, out);
});

/**
 * ⚠ A `.git` MARKER, NOT `existsSync` on the directory — `publishDrift`'s
 * convention, and it owes it to a vite server that recreated a husk directory
 * seconds after a rename and satisfied a name check while the gate went dark.
 *
 * ⚠⚠ **THE NAME WAS HARDCODED AS `"Amalgative Redline"` UNTIL 2026-09-19 AND THIS GATE
 * WAS DARK.** That is the Linux host's spelling; this Mac's checkout is underscored
 * and lower-case, so the `.git` marker was looked for at a path that does not
 * exist, `REDLINE_ABSENT` went true, and the full `--check` — origins resolving, the
 * family document being current, no dangling `SHARED_UI.md` pointer — **never ran**.
 * ▶ Resolution now goes through `model/siblingRepo.ts`, which folds both spellings — and,
 * since 2026-10-13, a plain clone's `Redline`.
 */
const REDLINE_REPO = resolveSiblingRepo("Redline");
const REDLINE_ABSENT = REDLINE_REPO === null || !existsSync(join(REDLINE_REPO, ".git"));
const why = `Redline is not a checkout beside us (looked in ${WORKSPACE})`;

test(
  "⚠⚠ every origin resolves, the family document is current, and no SHARED_UI.md pointer dangles",
  { skip: REDLINE_ABSENT && why },
  () => {
    const { code, out } = runTool("--check");
    assert.equal(code, 0, out);
  },
);

/* ── the divergence COLUMN, which is what a reader actually reads ──────────── */

/**
 * ⛔⛔ **`renderBlock`'s three states were unasserted until 2026-09-09.**
 *
 * The first mutation sweep over `tools/` left survivors at `:296` and `:297` — the two comparisons
 * that choose what the divergence column SAYS. The gate runs `--check=structure`, which compares
 * the four structural columns and **never renders this block at all**, so nothing could see them.
 *
 * ▶▶ The column is the tool's whole user-facing answer — *how far apart* — and the three states are
 * not interchangeable: **"not comparable" and "0 lines" mean opposite things.** One says the
 * measurement could not be taken; the other says it was taken and the files agree. Swapping them
 * turns an unmeasured fork into a pristine one on the page somebody reads to decide whether to
 * re-sync.
 *
 * ⚠ `renderBlock` is exported and pure, so this needs no fixture repository and no git.
 */

const row = (over = {}) => ({
  file: "src/common/fileDialogModel.ts",
  originRepo: "amalgative-support",
  originPath: "src/fileDialogModel.ts",
  forkedOn: "2026-08-01",
  originRef: "main",
  originSha: "abc1234",
  originState: "ok",
  diverged: 12,
  ...over,
});

test("⛔⛔ the divergence column distinguishes measured, not-comparable, and failed", () => {
  const block = renderBlock(
    [
      row({ file: "a.ts", diverged: 1234 }),
      row({ file: "b.ts", diverged: null }),
      row({ file: "c.ts", originState: "no origin checkout", diverged: null }),
    ],
    "2026-09-09",
  );

  // ⚠ Measured and non-zero — locale-formatted, which is why the assertion is on the rendered text.
  assert.match(block, /\| `a\.ts` .*\| 1,234 lines \|/, `a measured divergence must read as lines:\n${block}`);
  // ⛔ Measured-but-null is "not comparable" — NOT "0 lines". A binary file or a missing numstat
  // row lands here, and reporting it as zero would claim the files are identical.
  assert.match(block, /\| `b\.ts` .*\| not comparable \|/, `a null divergence must say so:\n${block}`);
  // ⛔ A failed origin lookup reports the STATE, not a number and not "not comparable".
  assert.match(block, /\| `c\.ts` .*\| ⚠ no origin checkout \|/, `a failed origin must show why:\n${block}`);
});

test("⚠ a measured ZERO is 'lines', never 'not comparable' — the two must not collapse", () => {
  // ⛔⛔ THE DISCRIMINATING CASE, and the reason the test above is not enough on its own. `0` and
  // `null` are both falsy; a check written as `r.diverged ? … : "not comparable"` would render an
  // identical fork as UNMEASURED. `=== null` is what keeps them apart, and this is what pins it.
  const block = renderBlock([row({ file: "z.ts", diverged: 0 })], "2026-09-09");
  assert.match(block, /\| `z\.ts` .*\| 0 lines \|/, `a measured zero must read as 0 lines:\n${block}`);
  assert.doesNotMatch(block, /not comparable/, "an identical fork was reported as unmeasured");
});

test("⚠⚠ the dangling-pointer sweep skips ITS OWN FILE — and only that one", () => {
  /*
   * ⚠ The 2026-09-23 sweep of this tool left `path === self` → `!==` alive: inverted, the walk
   * reads ONLY its own file, and nothing noticed because the full `--check` that consumes
   * `pointers()` is the half that skips without a sibling. This calls the walker directly, over
   * the real tree — which is the one place the walker meets the file it runs from.
   */
  const TOOL_REL = "tools/shared-ui-index.mjs";
  // ⚠ THE CONTROL: the tool's own docblocks DO quote pointer-shaped paths, so the skip is
  // load-bearing. Without this the first assertion below would pass against a tool with no prose.
  const own = readFileSync(join(REPO, TOOL_REL), "utf8");
  assert.ok(/\.\.[./]*SHARED_UI\.md/.test(own), "the tool's own prose no longer quotes a pointer — this test proves nothing");

  const found = pointers() as { file: string }[];
  assert.ok(
    !found.some((p) => p.file === TOOL_REL),
    "⛔ the pointer sweep listed the tool's OWN explanatory prose as pointers to resolve",
  );
  assert.ok(
    found.some((p) => p.file.startsWith("src/")),
    "⛔ and it must still read every OTHER file — `src/` carries the pointers it exists to check",
  );
});
