import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = join(REPO, "tools", "shared-ui-index.mjs");

/**
 * `shared-ui-index.mjs` DRIVEN AGAINST A SYNTHETIC WORKSPACE.
 *
 * ## ⛔⛔ THE RULING THIS FILE IMPLEMENTS (2026-09-10)
 *
 * The first sweep of `tools/` (2026-09-09) left survivors in `divergence()` and in the full
 * `--check`, and stopped there rather than guess: **`FAMILY_FILE` is `join(WORKSPACE,
 * "SHARED_UI.md")` — the PARENT DIRECTORY, outside this repository**, in a tree four other
 * repositories share. Driving those paths would have a test write into a sibling's file, and
 * `divergence()` needs sibling ORIGIN CHECKOUTS to run at all.
 *
 * ▶▶ **Ruled: NO — the suite never touches anything outside its own checkout.** The two roots are
 * injected by explicit flag instead (`--repo=`, `--workspace=`), and this file builds a whole fake
 * workspace under `node_modules/`: a fake checkout carrying a fork header, and a fake ORIGIN
 * repository with real commits for `git show` to read.
 *
 * ⛔ **A FLAG, NEVER AN ENVIRONMENT VARIABLE** — an inherited env var would silently retarget the
 * gate, which is the same defect family as the entry-guard mutant that switches it off in silence.
 *
 * ## ⚠ What a synthetic origin buys that the real one cannot
 *
 * The real siblings move when somebody else commits. Every number measured against them is
 * somebody else's work in progress — the tool's own docblock says *"pin names, never numbers"* for
 * exactly that reason. A synthetic origin is committed by this file, so **the divergence is an
 * exact figure this test may pin**, which is what makes `divergence()` testable at all.
 *
 * ⚠ Scratch lives under `node_modules/` — `fixtureIsolation.test.ts` enforces it, because the
 * repo-root walkers `readFileSync` every path they list.
 */

// ⚠ A host's family-prefixed folder for the key `ORIGIN_REPOS` maps `Redline` to — so the fold's
// prefix-drop is exercised by every test here, not only the plain-clone spelling.
const ORIGIN_DIR = "Amalgative Redline";
const FORK_HEADER = "// FORKED from Redline (src/thing.ts) on 2026-07-27.";
/** A second host spelling of the same origin, for the linked-checkout case — the fold's other half. */
const LINK_DIR = "Amalgative-Redline";

/** Three lines at the origin; the fork adds a header and one line, so divergence is exactly 2. */
const ORIGIN_TEXT = "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n";
const FORK_TEXT = `${FORK_HEADER}\nexport const a = 1;\nexport const b = 2;\nexport const c = 3;\nexport const d = 4;\n`;

interface Scratch {
  ws: string;
  repo: string;
  run: (...args: string[]) => { status: number | null; out: string };
  family: () => string;
}

function inWorkspace(body: (s: Scratch) => void): void {
  const ws = mkdtempSync(join(REPO, "node_modules", ".shared-ui-ws-"));
  try {
    const repo = join(ws, "Sequence");
    const origin = join(ws, ORIGIN_DIR);

    mkdirSync(join(origin, "src"), { recursive: true });
    writeFileSync(join(origin, "src/thing.ts"), ORIGIN_TEXT);
    const git = (...args: string[]) => {
      const r = spawnSync("git", ["-C", origin, ...args], { encoding: "utf8" });
      assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
    };
    // ⚠ `-b main` on purpose: `originAt` tries `main` before `HEAD`, and the rendered block prints
    // the ref it actually read. Letting the default branch name decide would make the assertion
    // depend on the git version installed.
    git("init", "--quiet", "-b", "main");
    git("config", "user.email", "scratch@example.invalid");
    git("config", "user.name", "Scratch");
    git("add", "src/thing.ts");
    git("-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "origin");

    mkdirSync(join(repo, "src"), { recursive: true });
    writeFileSync(join(repo, "src/thing.ts"), FORK_TEXT);

    const run = (...args: string[]) => {
      const r = spawnSync("node", [TOOL, `--repo=${repo}`, `--workspace=${ws}`, ...args], {
        encoding: "utf8",
        cwd: REPO,
      });
      return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
    };
    const family = () => readFileSync(join(ws, "SHARED_UI.md"), "utf8");

    // Generate both artefacts once, so the scratch starts in sync.
    // ⚠ `--write` since 2026-09-10 — writing is opt-in, see the no-flag test below.
    const first = run("--write");
    assert.equal(first.status, 0, `the write run must succeed. output:\n${first.out}`);

    body({ ws, repo, run, family });
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
}

test("⚠ CONTROL — the synthetic workspace is IN SYNC, or every alarm below proves nothing", () => {
  inWorkspace(({ run }) => {
    // ⛔⛔ Load-bearing. Without it, a scratch tree the tool could not read would make every case
    // below "fail correctly" for entirely the wrong reason — the lesson `versionSyncAlarm.test.ts`
    // wrote down and this file inherits.
    const { status, out } = run("--check");
    assert.equal(status, 0, `a freshly generated workspace must be in sync. output:\n${out}`);
    assert.match(out, /shared-ui: in sync — 1 forked files/, "and it must say so, having found the fork");
  });
});

test("⛔⛔ divergence is MEASURED against the origin commit, not reported as unmeasurable", () => {
  inWorkspace(({ family }) => {
    const doc = family();
    // The fork adds a header line and one declaration to a 3-line origin: exactly 2 added, 0
    // deleted. Pinnable only because this origin is committed by this test — the real siblings
    // move when somebody else commits, which is why the tool refuses to pin their numbers.
    assert.match(doc, /2 lines/, `the block must carry the measured divergence. document:\n${doc}`);
    assert.doesNotMatch(
      doc,
      /not comparable/,
      "⛔ `not comparable` and a number mean OPPOSITE things — one says the measurement could not be taken",
    );
    assert.match(doc, /at `main`/, "and it must name the ref it read, so a reader knows which commit was measured");
  });
});

test("⛔ an origin the tool cannot read is reported as such, and does NOT read as zero divergence", () => {
  inWorkspace(({ ws, run, family }) => {
    // ⚠ The known negative for the test above: if `divergence()` returned a number here too, the
    // "2 lines" assertion would be about nothing. Rename the sibling out of the way.
    rmSync(join(ws, ORIGIN_DIR), { recursive: true, force: true });
    const written = run("--write");
    assert.equal(written.status, 0, `the write run must still succeed with the sibling gone:\n${written.out}`);
    assert.match(family(), /⚠ repo-absent/, "an absent origin is named in the block, not silently 0");

    const { status, out } = run("--check");
    assert.equal(status, 1, "and the full check fails rather than passing over it");
    assert.match(out, /origin repo-absent/, `the alarm must say which state. output:\n${out}`);
  });
});

/**
 * ⚠ A checkout LINKED into the workspace is a checkout. `siblingRepo.ts` already resolved
 * through a symlink (it matches on names); the tool's copy listed directories only, so the same
 * sibling was present to one and `repo-absent` to the other — found 2026-10-13 by simulating
 * this machine's workspace with linked siblings. The two copies must not pick different trees.
 */
test("⚠ an origin LINKED into the workspace resolves by the fold", () => {
  inWorkspace(({ ws, run }) => {
    renameSync(join(ws, ORIGIN_DIR), join(ws, "elsewhere"));
    // ⚠ NOT named `Redline`: the tool falls back to the bare key as a path, so a link under the
    // key itself would be read through that fallback and prove nothing about the listing.
    symlinkSync(join(ws, "elsewhere"), join(ws, LINK_DIR), "dir");
    const { status, out } = run("--check");
    assert.equal(status, 0, `a linked origin must resolve, and the workspace stay in sync. output:\n${out}`);
  });
});

test("⛔⛔ a block listing a file that no longer carries a fork header raises the alarm", () => {
  inWorkspace(({ ws, run }) => {
    const p = join(ws, "SHARED_UI.md");
    const doc = readFileSync(p, "utf8");
    // A row for a file that is not forked — what is left behind when a fork header is deleted and
    // nobody regenerates. The tool must notice its own block has gone stale.
    writeFileSync(p, doc.replace(/\| `src\/thing\.ts`/, "| `src/vanished.ts` | x | y | z |\n| `src/thing.ts`"));

    const { status, out } = run("--check");
    assert.equal(status, 1, `a stale listing must fail the gate. output:\n${out}`);
    assert.match(out, /src\/vanished\.ts/, "and NAME the file, or nobody can act on it");
  });
});

test("⛔ CONTROL — a block listing only files that ARE forked is silent", () => {
  inWorkspace(({ run }) => {
    // The other direction, and it is the half that catches the inverted reading: a comparison that
    // reported EVERY listed row as vanished would satisfy the test above and destroy the gate.
    const { status, out } = run("--check");
    assert.equal(status, 0, `output:\n${out}`);
    assert.doesNotMatch(out, /no longer carries a fork header/, "nothing is stale here");
  });
});

test("⛔⛔ WRITING IS OPT-IN — and here the file a stray run would clobber is a SIBLING'S", () => {
  /**
   * ## ⛔⛔ THE MEASUREMENT, TAKEN THE SAME DAY THE OUTSIDE-CHECKOUT RULING WAS MADE
   *
   * A mutation sweep of `shared-ui-index.mjs` mutated its own CLI ENTRY GUARD. Three test files
   * import this module for its helpers; with the guard inverted, the CLI block ran at IMPORT TIME
   * with the REAL roots — and `FAMILY_FILE` is `join(WORKSPACE, "SHARED_UI.md")`, **a file at the
   * workspace root that four other repositories share.**
   * ▶▶ Measured: it carried the sweep's own timestamp afterwards. `--check` confirmed the content
   * was undamaged, but nothing about that was guaranteed, and **`git status` cannot see it** — the
   * file is outside this checkout, which is the whole reason the ruling exists.
   *
   * ⚠ It is not new today. Yesterday's sweep recorded that entry guard as a SURVIVOR, so the same
   * write happened then and nobody looked. **It became visible only because the guard is now killed
   * and somebody checked what the kill cost.**
   *
   * ⚠⚠ A guard cannot defend against its own mutation, so the destructive path takes a flag.
   */
  inWorkspace(({ ws, run }) => {
    const p = join(ws, "SHARED_UI.md");
    // Drift the block first, so a run has something it WOULD write. Against an in-sync copy
    // "nothing changed" is true whether the guard works or not.
    writeFileSync(p, readFileSync(p, "utf8").replace(/\| `src\/thing\.ts`/, "| `src/stale.ts`"));
    const before = readFileSync(p, "utf8");

    const { status, out } = run();
    assert.equal(status, 2, `a run with no flag must refuse. output:\n${out}`);
    assert.match(out, /nothing written/, "and say why");
    assert.equal(readFileSync(p, "utf8"), before, "⛔ the family document must be byte-identical");

    // ⛔ KNOWN NEGATIVE — or this passes equally well against a tool that does nothing at all.
    const w = run("--write");
    assert.equal(w.status, 0, `--write must still work:\n${w.out}`);
    assert.notEqual(readFileSync(p, "utf8"), before, "and must actually regenerate the block");
  });
});
