import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Is `REPO` the top of its OWN git work tree? ⚠ Not merely "is git happy here": a snapshot copied
 * into a folder that sits inside SOME OTHER repository has a toplevel too — that repository's —
 * and `git ls-files` there lists nothing of ours, which reads as "no collisions".
 */
export function isOwnCheckout(repo: string): boolean {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: repo, encoding: "utf8" });
  if (r.status !== 0 || !r.stdout.trim()) return false;
  return realpathSync(r.stdout.trim()) === realpathSync(repo);
}

/**
 * The file list, as forward-slash paths relative to `repo`.
 *
 * ⚠⚠ **In a checkout it is `git ls-files` — what a clone will write.** Outside one (the published
 * snapshot is a plain folder with no `.git`, and is built on macOS) it is the folder on disk, minus
 * `.git` and every directory `.gitignore` names (`node_modules/`, `dist/`, `target/`, …) — so the
 * same tree is read either way, and the control below still requires it to be a full one. Before
 * 2026-10-10 a snapshot outside git failed all three tests here on `fatal: not a git repository`,
 * which said nothing about case.
 */
export function fileList(repo: string): { source: "git" | "disk"; files: string[] } {
  if (isOwnCheckout(repo)) {
    const out = execFileSync("git", ["ls-files"], { cwd: repo, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return { source: "git", files: out.split("\n").filter(Boolean) };
  }
  let ignore = "";
  try {
    ignore = readFileSync(join(repo, ".gitignore"), "utf8");
  } catch {
    // no .gitignore: only .git is skipped
  }
  const skip = new Set([".git", ...ignore.split("\n").map((l) => l.trim()).filter((l) => /^[^#!*][^*]*\/$/.test(l)).map((l) => l.replace(/^\/|\/$/g, ""))]);
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!skip.has(e.name)) walk(join(dir, e.name));
      } else files.push(relative(repo, join(dir, e.name)).split(sep).join("/"));
    }
  };
  walk(repo);
  return { source: "disk", files };
}

let announced = false;
const tracked = () => {
  const { source, files } = fileList(REPO);
  if (source === "disk" && !announced) {
    announced = true;
    // ⚠ Said, not silent: a reader of the run must be able to tell which list was checked.
    console.log("# not a git checkout — the file list is read from disk (.git and .gitignore'd directories skipped)");
  }
  return files;
};

/**
 * ⛔⛔ **TWO NAMES THAT DIFFER ONLY IN CASE ARE ONE NAME ON WINDOWS AND ON macOS.**
 *
 * This repo is developed on Linux, where `DataDateProposal.tsx` and `dataDateProposal.ts` are two
 * ordinary files. On a case-INSENSITIVE filesystem — every default Windows install, and every
 * default macOS install — they are the same name, and TypeScript refuses the build:
 *
 *     error TS1261: Already included file name '…/panels/DataDateProposal.ts' differs from file
 *     name '…/panels/dataDateProposal.ts' only in casing.
 *     error TS2724: '"./panels/DataDateProposal"' has no exported member named 'DataDateProposal'.
 *
 * ## ⚠⚠ WHY NOTHING CAUGHT IT FOR WEEKS, AND WHAT IT COST
 *
 * Every gate here runs on Linux. `npm test`, `tsc`, `npm run build` and the Linux installer build
 * all passed, forever, because on Linux the code is CORRECT. The first machine to disagree was a
 * GitHub Windows runner — and the Windows workflow was only added on 2026-09-14. **Its very first
 * run failed**, on the first signed tag, in `beforeBuildCommand` before a single installer was
 * produced. Windows and macOS testers would have had nothing to download and no explanation.
 *
 * ⚠ The repo already had the right convention and these two files had quietly departed from it:
 * `columnRules.ts` names `fileDialogModel.ts` beside `FileChooser.tsx` as the pattern — a DISTINCT
 * stem — and then cites `convertTypeProposal.ts` beside `ConvertTypeProposal.tsx` as an example of
 * the same thing, which is the bug wearing the convention's clothes. Renamed to
 * `convertTypeProposalModel.ts` and `dataDateProposalModel.ts`.
 *
 * ## ⚠ WHY STEMS AND NOT WHOLE FILENAMES
 *
 * `DataDateProposal.tsx` and `dataDateProposal.ts` are DIFFERENT whole filenames — a check on the
 * full path finds nothing, and one was written first and found nothing. What collides is the
 * module SPECIFIER: `./panels/DataDateProposal` and `./panels/dataDateProposal` both resolve, on a
 * case-insensitive filesystem, to whichever file is actually on disk. So the comparison has to
 * drop the extension. Both checks are here, because they catch different things.
 */

test("⛔⛔ NO TWO MODULES IN A DIRECTORY DIFFER ONLY BY CASE — Windows and macOS cannot hold both", () => {
  const seen = new Map<string, string>();
  const collisions: string[] = [];
  for (const path of tracked()) {
    if (!/\.tsx?$/.test(path)) continue;
    const key = path.replace(/\.tsx?$/, "").toLowerCase();
    const first = seen.get(key);
    if (first !== undefined) collisions.push(`${first}  <->  ${path}`);
    else seen.set(key, path);
  }
  assert.deepEqual(
    collisions,
    [],
    "these module specifiers collide on a case-insensitive filesystem, so the build fails on " +
      "Windows and macOS while passing here:\n  " +
      collisions.join("\n  ") +
      "\n  Give the non-component module a distinct stem — the convention is `fileDialogModel.ts` " +
      "beside `FileChooser.tsx` (see model/columnRules.ts).",
  );
});

test("⛔ nor do any two TRACKED PATHS differ only by case — git can hold both and a checkout cannot", () => {
  /*
   * ⚠ A different failure from the one above, and worse in a way: git stores paths case-sensitively,
   * so both files exist in the repository, and a `git clone` onto Windows or macOS silently writes
   * ONE of them, leaving the working tree permanently dirty against a file it cannot check out.
   * That is not a build error; it is a checkout that never comes clean.
   *
   * ⚠ Every file, not just TypeScript — assets, workflows and fixtures collide the same way.
   */
  const seen = new Map<string, string>();
  const collisions: string[] = [];
  for (const path of tracked()) {
    const key = path.toLowerCase();
    const first = seen.get(key);
    if (first !== undefined) collisions.push(`${first}  <->  ${path}`);
    else seen.set(key, path);
  }
  assert.deepEqual(collisions, [], `paths differing only in case cannot both be checked out:\n  ${collisions.join("\n  ")}`);
});

test("⚠ the check is reading a real file list, so a green result means something", () => {
  /*
   * ⚠⚠ THE CONTROL, and it is not ceremonial. Both assertions above pass trivially against an
   * EMPTY list — a `git ls-files` that failed, a cwd that was not the repo, a filter that matched
   * nothing would each report "no collisions" and look exactly like success. This repo has been
   * caught by that shape before: a guard that could never fire reported clean for weeks.
   */
  const all = tracked();
  assert.ok(all.length > 500, `expected a full file list, got ${all.length} — the guard above was measuring nothing`);
  assert.ok(
    all.filter((p) => /\.tsx?$/.test(p)).length > 200,
    "expected hundreds of TypeScript files; the extension filter matched almost nothing",
  );

  // ⚠ And the detector itself is exercised: a known-colliding pair must be reported, or the
  // comparison could be `false` and every assertion above would still be green.
  const probe = ["a/Thing.tsx", "a/thing.ts", "b/Other.ts"];
  const seen = new Map<string, string>();
  const found: string[] = [];
  for (const p of probe) {
    const key = p.replace(/\.tsx?$/, "").toLowerCase();
    if (seen.has(key)) found.push(p);
    else seen.set(key, p);
  }
  assert.deepEqual(found, ["a/thing.ts"], "the collision detector does not detect a collision");
});

/*
 * ⚠⚠ BOTH SOURCES OF THE LIST, EACH PROVED ON A FOLDER BUILT FOR IT — whichever one THIS run used,
 * the other is still exercised. Scratch goes under node_modules/ (fixtureIsolation.test.ts).
 */
const SCRATCH = join(REPO, "node_modules");
const GIT_ABSENT = spawnSync("git", ["--version"]).status !== 0;

test("⚠ outside a git checkout the list is the folder on disk — .git and .gitignore'd directories skipped, both halves of a case pair listed", () => {
  // ⚠ This folder sits INSIDE the repo's node_modules — so when this repo is a checkout, git DOES
  // answer here, with THIS repo's toplevel. That is the "snapshot copied inside some other
  // repository" case, and it must still read the folder, not the other repo's (empty) index.
  const dir = mkdtempSync(join(SCRATCH, ".case-filelist-disk-"));
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src", "Thing.tsx"), "");
    writeFileSync(join(dir, "src", "thing.ts"), "");
    writeFileSync(join(dir, ".gitignore"), "# a comment/\nbuilt/\n*.log\n");
    mkdirSync(join(dir, "built"), { recursive: true });
    writeFileSync(join(dir, "built", "out.ts"), "");
    mkdirSync(join(dir, ".git"), { recursive: true });
    writeFileSync(join(dir, ".git", "HEAD"), "");
    const { source, files } = fileList(dir);
    assert.equal(source, "disk");
    assert.deepEqual(files.sort(), [".gitignore", "src/Thing.tsx", "src/thing.ts"], "the walk read the wrong set of files");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("⚠ in a git checkout the list is `git ls-files` — tracked files only, an untracked one is not in it", { skip: GIT_ABSENT ? "git is not installed" : false }, () => {
  const dir = mkdtempSync(join(SCRATCH, ".case-filelist-git-"));
  try {
    const git = (...args: string[]) => {
      const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
    };
    git("init", "--quiet");
    writeFileSync(join(dir, "tracked.ts"), "");
    writeFileSync(join(dir, "untracked.ts"), "");
    git("add", "tracked.ts");
    const { source, files } = fileList(dir);
    assert.equal(source, "git");
    assert.deepEqual(files, ["tracked.ts"], "the git list must be the index, not the folder");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
