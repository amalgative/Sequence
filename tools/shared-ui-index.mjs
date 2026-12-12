#!/usr/bin/env node
/**
 * The SHARED-UI FORK INDEX — which files Sequence forked, from where, how far
 * they have drifted.
 *
 * ⚠⚠ **This exists because 12 files in `src/` told the reader to record fork
 * divergence in `SHARED_UI.md` and NO SUCH FILE EXISTED** — in any of the five
 * repositories. Two of them went further and made claims about its CONTENTS.
 * That is this repo's signature defect (a surface pointing at something that is
 * not there) at family scale, and it is ruling **G**.
 *
 * ⚠ **Ruling G chose the INDEX, not the divergence LOG.** The headers promise a
 * log — *what changed in each copy, and why*. That is not writable: `tokens.css`
 * has diverged from its origin by thousands of lines, and a hand-maintained
 * prose account of that is stale the day after it is written. An index — which
 * file, from where, how far — is eight rows and is GENERATED, so it cannot rot.
 * **It answers *what* is forked and deliberately never *why*.**
 *
 * ## Two artefacts, and they are gated differently on purpose
 *
 * 1. `shared-ui.json` (this repo, committed) — the STRUCTURAL facts: file,
 *    origin repo, origin path, fork date. These change only when SEQUENCE edits
 *    one of its own headers, so `npm test` pins them exactly, in the shape
 *    `surface.json` already uses.
 * 2. `../SHARED_UI.md` (the WORKSPACE root, beside `SHARED_ENV.md`) — the human
 *    family document the 10 in-code pointers actually name, and where `plan.md`
 *    A11/A14/D7 put it. Sequence's rows live in a marked block so the other four
 *    repos can add their own without collision.
 *
 * ⚠⚠ **THE DIVERGENCE COUNTS ARE RENDERED BUT NEVER PINNED, AND THAT IS THE
 * WHOLE DESIGN.** A count moves when a SIBLING commits, with nothing of ours
 * changing. `publishDrift`'s raw-line half already failed exactly that way — it
 * went red on another repo's ordinary work and invited us to paste 97 of
 * somebody else's lines in as the expected state. **A cross-repo gate pins
 * NAMES, never numbers.** The cost, stated rather than buried: the numbers in
 * the rendered document are a MEASUREMENT WITH A DATE, and they go stale between
 * runs. The structure cannot.
 *
 * ⚠ **Origins are read at the sibling's `HEAD`, never from its working tree** —
 * the second half of the same lesson. A sibling session's half-written edit is a
 * question no session here can answer and none controls.
 *
 * Usage:  npm run shared-ui                        (writes both artefacts)
 *         npm run shared-ui -- --check=structure   (this repo only; in `npm test`)
 *         npm run shared-ui -- --check             (also siblings + family document)
 * Exit:   0 in sync (or written) | 1 drifted
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

/**
 * ⚠⚠ **THE TWO ROOTS ARE OVERRIDABLE, AND ONLY BY AN EXPLICIT FLAG.**
 *
 * Ruled 2026-09-10, on the question the first `tools/` sweep left open — *may the
 * suite touch anything OUTSIDE its own checkout?* **No.** `FAMILY_FILE` is
 * `join(WORKSPACE, "SHARED_UI.md")`, a file at the workspace root that four other
 * repositories share; driving the write path or `divergence()` against the real
 * one would have a test write into a sibling's tree. So the roots are injected
 * instead and the tests build a SYNTHETIC workspace — a fake checkout and a fake
 * origin repo — under `node_modules/`.
 *
 * ⛔ **A FLAG, NEVER AN ENVIRONMENT VARIABLE.** An env var inherited from a shell
 * silently retargets a gate that decides whether the tree is correct; it is the
 * same family as the entry-guard mutant that switches the gate off without
 * saying so. `process.argv` cannot arrive by accident.
 *
 * ⚠ Absent both flags this resolves exactly as it always has, which is what
 * `npm test` and every `import` of this module get.
 */
const flag = (name) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};

const REPO = resolve(flag("repo") ?? resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const WORKSPACE = resolve(flag("workspace") ?? resolve(REPO, ".."));

/**
 * Header repo token → the sibling key `resolveRepoDir` folds.
 *
 * ⚠⚠ **THE HEADERS NAME THE ORIGIN BY ITS PUBLIC REPOSITORY SINCE 2026-10-13.** They used
 * to carry the family's private repository names — Redline's under two of them, the one it
 * had before 2026-08-26 and the one after — and this table mapped the old to the new. Those
 * names are not published, and this repository is, so every header now says `Redline` and
 * the table maps the one token it reads.
 *
 * ⚠ It stays a TABLE, not a pass-through: a header naming a repo it does not list renders
 * as `unknown-repo` — a state on the page — rather than as a path nobody can find.
 *
 * ⚠ The registry (`amalgative-support/site/status.json`) is the authority for live
 * `repo` → `dir`. It is NOT read here: it is a branch checkout that may be absent, and a
 * gate that needs a seventh repository present to run is a gate that skips.
 */
const ORIGIN_REPOS = {
  Redline: "Redline",
};

/**
 * ⚠⚠ **THE VALUES ABOVE WERE FOLDER NAMES — `"Amalgative Redline"` — UNTIL 2026-09-19,
 * AND THAT IS WHY `--check` WAS DARK ON THE MAC.** They are KEYS now, and the folder is
 * found by folding, because the folder name is a property of the HOST and not of this
 * repository. The Linux host checks out `~/Dev/Amalgative Redline`; the Mac uses an
 * underscored lower-case folder; a plain clone makes `Redline`. None is wrong, and a table
 * naming one is blind on the others — `originAt` returned `repo-absent`, which the rendered
 * block reports as a state rather than a failure, so the divergence column read
 * *"⚠ repo-absent"* and nothing was compared.
 *
 * ## ⚠⚠ Why this fold is DUPLICATED from `src/model/siblingRepo.ts` rather than imported
 *
 * This file is run by **bare node** — `node tools/shared-ui-index.mjs --check=structure`,
 * the first command in `npm test` — so it cannot import a `.ts` module. The copy is
 * forced. **What is NOT forced is trusting a comment to keep the two in step**, which is
 * how the copy nobody looks at goes stale: `sharedUiIndex.test.ts` imports `normaliseRepoDir`
 * from BOTH and asserts they agree on a table of spellings, including the two real ones.
 * ▶ One reads the other. Do not replace that with a note saying "keep these in sync".
 *
 * ⚠ The copy is of the FOLD only. `siblingRepo.ts` also honours an untracked
 * `sibling-repos.local.json`; this tool reads one origin, Redline, which the fold reaches
 * under every name it has on any machine here, so it does not need the map.
 */
export const normaliseRepoDir = (name) =>
  name.toLowerCase().replace(/[\s-]+/g, "_").replace(/^amalgative_(?=.)/, "");

/**
 * The directory under `WORKSPACE` whose name folds to `repo`, or `null`.
 * ⚠ A symlink to a directory counts, and the FIRST match in sorted order wins — both as
 * `siblingRepo.ts`'s `locateSibling` decides, so the two copies cannot pick different trees.
 */
export function resolveRepoDir(repo, workspace = WORKSPACE) {
  const want = normaliseRepoDir(repo);
  const isDir = (name) => {
    try {
      return statSync(join(workspace, name)).isDirectory();
    } catch {
      return false;
    }
  };
  try {
    return (
      readdirSync(workspace, { withFileTypes: true })
        .filter((e) => e.isDirectory() || (e.isSymbolicLink() && isDir(e.name)))
        .map((e) => e.name)
        .sort()
        .find((name) => normaliseRepoDir(name) === want) ?? null
    );
  } catch {
    return null;
  }
}

/**
 * A fork header, as it is actually written:
 *
 *     // FORKED from Redline (src/ui/common/Toggle.tsx) on 2026-07-27.
 *     /* FORKED from Redline (src/theme/tokens.css) on 2026-07-27.
 *
 * ⚠ All three parts are REQUIRED, and that is what defines the set. There is a
 * prose "⚠ FORKED from the editor" in `state/recentFilesStore.ts` naming no
 * repo, no path and no date — it is a remark, not a header, and it is out of the
 * set BY SHAPE rather than by an exception list. `--check` reports the count, so
 * a header gaining or losing its structure is visible rather than silent.
 */
const HEADER = /FORKED from ([A-Za-z_]+) \(([^)]+)\) on (\d{4}-\d{2}-\d{2})/;

/** Only the first few lines: a fork header is a file header, not a remark. */
const HEADER_LINES = 3;

/**
 * ⚠⚠ **THE WALK IS REPO-WIDE, NOT `src/`, AND THAT IS A CORRECTION.** The first
 * version of this tool scanned `src/` only — inherited from ruling G's note,
 * which reported **eight** forked files. There are **nine**:
 * `mcp-server/server.mjs` carries a header too and sits outside `src/`.
 * ⚠ `ROADMAP.md` had said *"nine forked modules"* the whole time. **The answer
 * was already in the tree**, and a sweep that takes its scope from the prose it
 * is checking inherits that prose's blind spot.
 */
// ⚠ `.claude` too (2026-10-02): agent worktrees live at `.claude/worktrees/<id>/`, each a whole copy
// of the repo, and the walk indexed every one of their forked files as if they were this tree's —
// 270 phantom lines and a red gate while any agent was running.
const SKIP = new Set(["node_modules", ".git", "dist", "target", ".vite", "reconciliation", ".claude"]);
const CODE = /\.(ts|tsx|mjs|js|jsx|css|rs)$/;

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (SKIP.has(e.name)) return [];
    const path = join(dir, e.name);
    return e.isDirectory() ? walk(path) : CODE.test(e.name) ? [path] : [];
  });

/** Read the fork set from the TREE, never from a list retyped here. */
export function forkSet() {
  const found = [];
  for (const path of walk(REPO)) {
    const head = readFileSync(path, "utf8").split("\n", HEADER_LINES).join("\n");
    const m = HEADER.exec(head);
    if (!m) continue;
    found.push({
      file: relative(REPO, path).split("\\").join("/"),
      originRepo: m[1],
      originPath: m[2],
      forkedOn: m[3],
    });
  }
  return found.sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * The origin file, read from a COMMIT in the sibling repository.
 *
 * ⚠⚠ **`main` FIRST, then `HEAD` — not `HEAD` alone.** A sibling is often on a
 * feature branch: Redline sat on `i18n/portable-text`, 17 commits ahead of
 * `main`, while this was written. Reading bare `HEAD` makes our measurement
 * depend on which branch somebody else happens to have checked out, and makes
 * the gate fail if they check out a branch predating the file. **The mainline is
 * both the more stable reference and the more meaningful one** — "the origin" is
 * the shared history, not one session's branch.
 *
 * ⚠ Never the working tree. That was `publishDrift`'s first design fault: it
 * asked *what is in your editor right now?*, which no session here controls.
 *
 * ⚠⚠ **`main` HERE MEANS THE SIBLING'S LOCAL `main`, WHICH CAN LAG
 * `origin/main`.** Redline reported exactly that on 2026-08-29: its local `main`
 * sat at `2432a09` while `origin/main` was `5ef9753`, never fast-forwarded, and
 * **every Redline handoff asserted the origin sha while the local branch said
 * something else.** ⚠ Harmless for these figures — that commit touched two
 * documents and no code — but the general case is not harmless.
 * **This is why the rendered block prints the ref AND the short sha**: a reader
 * can tell which commit was measured instead of assuming. ⚠ `origin/main` is
 * deliberately NOT read: it requires a fetch, which makes the measurement depend
 * on the network and on how recently somebody synced.
 */
function originAt(entry) {
  const repo = ORIGIN_REPOS[entry.originRepo];
  if (!repo) return { state: "unknown-repo" };
  /** ⚠ The canonical name is the FALLBACK, so `repo-absent` can still say where it looked
   *  — a state that cannot name a path is one nobody ever fixes. */
  const root = join(WORKSPACE, resolveRepoDir(repo) ?? repo);
  if (!existsSync(root)) return { state: "repo-absent", root };
  for (const ref of ["main", "HEAD"]) {
    try {
      // ⚠ `stderr: "pipe"` — git prints `fatal: path ... does not exist` for the
      // ordinary case of trying `main` before `HEAD`, and that noise would read
      // like a failure in a green run.
      const text = execFileSync("git", ["-C", root, "show", `${ref}:${entry.originPath}`], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const sha = execFileSync("git", ["-C", root, "rev-parse", "--short", ref], {
        encoding: "utf8",
      }).trim();
      return { state: "ok", root, text, ref, sha };
    } catch {
      /* try the next ref; a repo with no `main` is normal for a fresh clone */
    }
  }
  return { state: "path-absent", root };
}

/**
 * Changed lines between the origin at HEAD and our copy.
 *
 * ⚠ `git diff --no-index` exits 1 when the files DIFFER, which is the normal
 * case here and is not an error. Reading that exit code as failure is how this
 * measurement would silently become zero.
 */
function divergence(entry, origin) {
  if (origin.state !== "ok") return null;
  const ours = join(REPO, entry.file);
  const tmp = join(tmpdir(), `shared-ui-origin-${process.pid}-${basename(entry.file)}`);
  writeFileSync(tmp, origin.text);
  let out = "";
  try {
    out = execFileSync("git", ["diff", "--no-index", "--numstat", "--", tmp, ours], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (e) {
    if (e.status !== 1) throw e;
    out = e.stdout ?? "";
  } finally {
    rmSync(tmp, { force: true });
  }
  const line = out.trim().split("\n")[0] ?? "";
  const [added, deleted] = line.split("\t");
  if (added === undefined || added === "-") return null;
  return Number(added) + Number(deleted);
}

/**
 * ⚠⚠ **THE DEFECT CLASS, NOT THE INSTANCE.** Ruling G exists because files told
 * readers to record divergence in a document that did not exist. Creating the
 * document fixes the instance; **this fixes the class** — every relative
 * `SHARED_UI.md` reference in `src/` must resolve to a file that is really
 * there.
 *
 * ⚠ It found three the moment it was written. Ten pointers said
 * `../../../SHARED_UI.md` and resolved to the workspace root, which is correct
 * and is where `plan.md` A11/A14/D7 put it; three others said `../../` or `../`
 * and resolved to this repo's root and to `src/ui/`. **The majority were right
 * and the minority were wrong, which is the opposite of what a first reading
 * suggested** — a pointer that resolves outside the repository looks like a
 * mistake and was in fact the convention, `SHARED_ENV.md` being the sibling that
 * proves it.
 *
 * ⚠ Comments are NOT excluded here, deliberately — unlike every source-scanning
 * guard in this repo. Every one of these pointers IS a comment; that is the
 * whole population, and the sweep that missed this class family-wide missed it
 * by scanning string literals only.
 */
const POINTER = /(\.\.[./]*)(SHARED_UI\.md)/g;

export function pointers() {
  const out = [];
  const self = fileURLToPath(import.meta.url);
  for (const path of walk(REPO)) {
    /**
     * ⚠⚠ **THIS FILE IS EXCLUDED FROM ITS OWN SWEEP, AND IT CAUGHT ITSELF
     * FIRST.** The docblocks above quote `../SHARED_UI.md` and
     * `../../../SHARED_UI.md` to explain which depths were right and which were
     * wrong, and the scan dutifully reported all three as dangling. **Two guards
     * in this repo matched their own explanatory comment within an hour of being
     * written**; this is the third, and the rule it keeps proving is *exclude
     * the guard's own prose first*.
     */
    if (path === self) continue;
    const text = readFileSync(path, "utf8");
    for (const m of text.matchAll(POINTER)) {
      const ref = m[1] + m[2];
      const target = resolve(dirname(path), ref);
      out.push({
        file: relative(REPO, path).split("\\").join("/"),
        ref,
        target,
        resolves: existsSync(target),
      });
    }
  }
  return out;
}

export function measure() {
  return forkSet().map((entry) => {
    const origin = originAt(entry);
    return {
      ...entry,
      originState: origin.state,
      originRef: origin.ref ?? null,
      originSha: origin.sha ?? null,
      diverged: divergence(entry, origin),
    };
  });
}

/** The committed, gated artefact: STRUCTURE ONLY. No number a sibling can move. */
export function structure() {
  return (
    JSON.stringify(
      { forks: forkSet().map(({ file, originRepo, originPath, forkedOn }) => ({ file, originRepo, originPath, forkedOn })) },
      null,
      2,
    ) + "\n"
  );
}

export const BEGIN = "<!-- BEGIN GENERATED: Amalgative Sequence -->";
export const END = "<!-- END GENERATED: Amalgative Sequence -->";

/** The row a reader sees. `structuralRow` is the half the gate compares. */
export const structuralRow = (r) => `\`${r.file}\` | \`${r.originRepo}\` | \`${r.originPath}\` | ${r.forkedOn}`;

export function renderBlock(rows, measuredOn) {
  const refs = [...new Set(rows.filter((r) => r.originSha).map((r) => `${r.originRepo} at \`${r.originRef}\` \`${r.originSha}\``))];
  const body = rows.map((r) => {
    const d =
      r.originState === "ok"
        ? r.diverged === null
          ? "not comparable"
          : `${r.diverged.toLocaleString("en-GB")} lines`
        : `⚠ ${r.originState}`;
    return `| ${structuralRow(r)} | ${d} |`;
  });
  return [
    BEGIN,
    "",
    "## Amalgative Sequence",
    "",
    "⚠ **Generated by `tools/shared-ui-index.mjs`. Do not edit this block by hand** —",
    "`npm test` regenerates it and compares. Add other repositories in their own blocks.",
    "",
    "**This is an INDEX, not a divergence log.** It answers *which file, from where,",
    "how far apart* — never *why they differ*. That was ruling G's choice, because a",
    "prose log of a fork that has drifted by thousands of lines is stale the day after",
    "it is written. **The reasoning for each divergence stays in the file that diverged.**",
    "",
    `⚠⚠ **The divergence column is a MEASUREMENT DATED ${measuredOn}, and nothing gates it.**`,
    "It moves when a sibling commits, with nothing in Sequence changing — so pinning it",
    "would turn a green suite red for somebody else's ordinary work. The four structural",
    "columns ARE gated, exactly. Re-run the tool to refresh the numbers.",
    "",
    "⚠⚠ **The metric is `git diff --no-index --numstat` — added + deleted lines, git's",
    "default Myers. REPRODUCE IT WITH THE SAME TOOL OR YOU WILL GET A DIFFERENT NUMBER**,",
    "and not by a little: a minimal edit script is NOT unique, so GNU `diff`, `--histogram`,",
    "`--patience` and `--minimal` all disagree — by **13%** on `tokens.css`, the one file",
    "here big enough for the ambiguity to bite. A reader who checks with GNU `diff` and gets",
    "a different figure has found the algorithm, not a stale document.",
    "",
    "| file | origin repo | origin path | forked | diverged |",
    "|---|---|---|---|---|",
    ...body,
    "",
    "⚠ **Origins are read from a COMMIT, `main` first, never from a sibling's working",
    "tree** — a sibling is often on a feature branch, and which branch somebody else has",
    "checked out is not a fact about this fork. Read for this measurement:",
    "",
    ...refs.map((r) => `- ${r}`),
    "",
    END,
  ].join("\n");
}

export const STRUCTURE_FILE = join(REPO, "shared-ui.json");
export const FAMILY_FILE = join(WORKSPACE, "SHARED_UI.md");

/**
 * The family document's preamble, written once when the file does not exist.
 *
 * ⚠ It sits at the WORKSPACE root beside `SHARED_ENV.md`, which is where
 * `plan.md` A11/A14/D7 put it (`../SHARED_UI.md`) and where most of Sequence's
 * in-code pointers already resolved. **Those pointers were right and were left
 * untouched**; the three that resolved elsewhere were corrected.
 *
 * ⚠⚠ **WRITE-ONCE, AND THAT IS DELIBERATE — BUT IT MEANS EDITING THIS CONSTANT
 * DOES NOTHING TO AN EXISTING FILE.** The preamble is FAMILY prose: four other
 * repositories may add to it, and refreshing it on every run would clobber their
 * words. Only the block between the markers is regenerated. ⚠ It is written down
 * because the failure is silent: change this text, run the tool, watch nothing
 * happen, and conclude the tool is broken. **To adopt a new preamble, delete the
 * file and regenerate — after checking no other repo has written into it.**
 */
const PREAMBLE = [
  "# SHARED_UI.md — the fork index for the Amalgative UI seam",
  "",
  "**`plan.md` A14: no shared UI package is planned.** Each product forks the",
  "others' UI and modifies it freely; the *seam* is kept wired by identical file",
  "paths, a `FORKED from` header on every copied file, and this index — so",
  "extraction stays possible if it ever becomes worth doing. It is a maybe, not a",
  "roadmap item.",
  "",
  "⚠⚠ **This file did not exist while files across the family told readers to record",
  "divergence in it**, some of them making claims about what it already said. Ruling G",
  "created it as a GENERATED index rather than a hand-written log, because only a",
  "generated one cannot rot. ⚠ No count is written here deliberately: a figure in prose",
  "is stale the moment the thing it counts changes, which is this family's",
  "most-repeated documentation failure. Re-derive it.",
  "",
  "⚠ **Each repository owns its own block and generates it.** Sequence's comes",
  // ⚠ The folder name is READ, never typed. `src/selfRepoName.test.ts` refuses a
  // path written through this repo's own folder name, because a rename breaks it
  // silently — which is exactly what a one-character misspelling of this folder
  // did on 2026-08-26, sending 31 registry claims to `unverifiable` while the
  // check still exited 0.
  `from \`${basename(REPO)}/tools/shared-ui-index.mjs\` and is gated by its`,
  "`npm test`. Add a block per repo; do not edit another repo's.",
  "",
  "---",
  "",
];

/**
 * Splice this repo's generated block into the family document.
 *
 * ⚠⚠ **EXPORTED SO ITS THREE BRANCHES CAN BE TESTED WITHOUT WRITING ANYTHING.**
 * The 2026-09-09 sweep of `tools/` left three survivors in here and filed them
 * as "the WRITE path", reachable only by a run that writes `SHARED_UI.md` — a
 * file at the WORKSPACE root, OUTSIDE this repository, in a sibling's tree.
 * ▶▶ **That framing was wrong about this function: it is PURE.** Nothing about
 * the three branches needs a filesystem at all; only the CALLER writes. Exported
 * exactly as `renderBlock` is, and for the same reason.
 *
 * ⛔ The branches are not interchangeable and the tests keep them apart:
 *   `existing === null`  — no file yet: write the PREAMBLE once.
 *   markers ABSENT       — a family document another repo started: APPEND, never
 *                          clobber, because four other repositories own the rest.
 *   markers PRESENT      — replace only what lies between them.
 * Confusing the last two either duplicates our block on every run or overwrites
 * words this repository did not write.
 */
export function familyDocument(existing, block) {
  if (existing === null) return [...PREAMBLE, block, ""].join("\n");
  const i = existing.indexOf(BEGIN);
  const j = existing.indexOf(END);
  if (i === -1 || j === -1) return `${existing.replace(/\s*$/, "")}\n\n${block}\n`;
  return existing.slice(0, i) + block + existing.slice(j + END.length);
}

const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const rows = measure();
  const struct = structure();
  const today = new Date().toISOString().slice(0, 10);
  const existingFamily = read(FAMILY_FILE);

  /**
   * ⚠⚠ **TWO CHECK MODES, AND THE SPLIT IS THE POINT.**
   *
   * `--check=structure` needs NOTHING outside this repository, so it is safe in
   * `npm test`'s chain and in a `git worktree` under `/tmp`. The full `--check`
   * also reads the siblings and the family document, and it is run from
   * `src/sharedUiIndex.test.ts`, where an absent sibling becomes a NAMED SKIP
   * that shows in the skip count rather than a silent pass.
   *
   * ⚠ That split exists because **a cross-repo check that skips reads exactly
   * like one that passed** — this repo lost 14 tests that way once, and the rule
   * it wrote down was *read the skip count, not the fail count*.
   */
  const mode = process.argv.find((a) => a.startsWith("--check"));
  if (mode) {
    const structureOnly = mode === "--check=structure";
    const problems = [];
    if (read(STRUCTURE_FILE) !== struct) {
      problems.push(`${relative(REPO, STRUCTURE_FILE)} has drifted from the headers in src/ — run \`npm run shared-ui\``);
    }
    if (!structureOnly) {
      for (const r of rows) {
        if (r.originState !== "ok") {
          problems.push(`${r.file}: origin ${r.originState} (${r.originRepo} → ${r.originPath})`);
        }
      }
      for (const p of pointers()) {
        if (!p.resolves) {
          problems.push(`${p.file} points at \`${p.ref}\`, which resolves to ${p.target} — no such file`);
        }
      }
      if (existingFamily === null) {
        problems.push(`${FAMILY_FILE} does not exist. Ruling G created it; run \`npm run shared-ui\``);
      } else if (!existingFamily.includes(BEGIN) || !existingFamily.includes(END)) {
        problems.push(`${FAMILY_FILE} has no Sequence block — run \`npm run shared-ui\``);
      } else {
        /**
         * ⚠⚠ **THE STRUCTURAL ROWS ARE COMPARED; THE DIVERGENCE COLUMN IS NOT.**
         * A number moves when a SIBLING commits, with nothing of ours changing.
         * `publishDrift`'s raw-line half already went red exactly that way and
         * invited us to pin someone else's work-in-progress as the expected
         * state. **Pin names, never numbers.**
         */
        const block = existingFamily.slice(existingFamily.indexOf(BEGIN), existingFamily.indexOf(END));
        for (const r of rows) {
          if (!block.includes(structuralRow(r))) {
            problems.push(`${FAMILY_FILE}'s Sequence block does not list ${r.file} with its current origin — run \`npm run shared-ui\``);
          }
        }
        for (const line of block.split("\n").filter((l) => l.startsWith("| `src/"))) {
          const file = /^\| `([^`]+)`/.exec(line)?.[1];
          if (file && !rows.some((r) => r.file === file)) {
            problems.push(`${FAMILY_FILE}'s Sequence block lists ${file}, which no longer carries a fork header — run \`npm run shared-ui\``);
          }
        }
      }
    }
    if (problems.length) {
      console.error("shared-ui: OUT OF SYNC");
      for (const p of problems) console.error(`  - ${p}`);
      process.exit(1);
    }
    console.log(
      structureOnly
        ? `shared-ui: structure in sync — ${rows.length} forked files`
        : `shared-ui: in sync — ${rows.length} forked files, origins read at main, family document current`,
    );
    process.exit(0);
  }


  /**
   * ⛔⛔ **WRITING IS OPT-IN, AND THE REASON IS MEASURED RATHER THAN CAUTIOUS.**
   *
   * On 2026-09-10 a mutation sweep of this file mutated its own CLI entry guard. A test IMPORTS
   * this module for its helpers; with the guard inverted, `the CLI block` ran at IMPORT TIME, inside the
   * test process, with the real roots, so `FAMILY_FILE` was the real workspace `SHARED_UI.md` — a SIBLING'S FILE, outside this checkout, which is exactly what the same day's ruling forbids.
   * ▶▶ **Measured — the workspace `SHARED_UI.md` and `src/version.ts` both carry timestamps from inside that
   * sweep.** The content was undamaged, but nothing about that was guaranteed.
   *
   * ⚠⚠ **A GUARD CANNOT DEFEND AGAINST ITS OWN MUTATION**, so the defence is not another guard: the
   * DESTRUCTIVE path now needs a flag nobody sets by accident. A stray `main()` finds neither
   * `--check` nor `--write` and stops having written nothing.
   *
   * ⚠ `npm run shared-ui` is unchanged as a command — only `package.json`'s body of it gained the
   * flag — so every message in this file that says "run `npm run shared-ui`" is still correct.
   */
  if (!process.argv.includes("--write")) {
    console.error(
      `shared-ui: nothing written — pass --write to write, --check to verify.\n` +
        `  (writing is opt-in: an inverted entry guard once made an IMPORT write these files)`,
    );
    process.exit(2);
  }
  writeFileSync(STRUCTURE_FILE, struct);
  writeFileSync(FAMILY_FILE, familyDocument(existingFamily, renderBlock(rows, today)));
  console.log(`shared-ui: wrote ${relative(REPO, STRUCTURE_FILE)} and ${FAMILY_FILE}`);
  for (const r of rows) {
    console.log(`  ${String(r.diverged ?? "?").padStart(6)}  ${r.file}  ←  ${r.originRepo}/${r.originPath}`);
  }
}
