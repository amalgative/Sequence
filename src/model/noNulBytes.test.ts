import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * ⚠ **No source file may contain a literal NUL byte.** This is a repo-wide guard,
 * and it exists because the same bug has now been found FOUR times in this family
 * and cost real time on at least three of them.
 *
 * A literal `\0` in a template string is legal TypeScript and does exactly what
 * the author intended at runtime. What it also does is make the file **binary** to
 * `rg` — which prints no lines at all — and silent to `grep`, which prints nothing
 * and exits as though the identifier simply is not there. So a search comes back
 * empty and reads as "that symbol does not exist in this file", which is a
 * confident, wrong answer rather than an error.
 *
 * Where it has bitten:
 *
 * - the Server repo's `sync-core/room.ts` — five of them, in a composite
 *   `docId + NUL + markupId` key. Fixed by making the map nested instead.
 * - the control plane's `pool.ts` — one, in rendezvous hashing.
 * - `engine/formula/evaluate.ts` — three.
 * - `model/formatting.ts` — one, found 2026-07-29 while looking for `barShape`.
 *   `grep barShape src/model/formatting.ts` returned nothing on the file that
 *   DEFINES the property, and the next step would have been to add a field that
 *   was already there.
 * - Redline's `engine/attachments/attachments.ts` — one, and **already
 *   fixed**: verified 2026-07-29, the file uses the escape and a scan of the
 *   editor's whole `src/` found none anywhere. This line used to say "still open at
 *   the time of writing", which was stale the moment it was written — it was copied
 *   from a 2026-07-28 sweep note rather than checked. ⚠ Twice in one session a
 *   recorded finding turned out to be already fixed; **re-verify before repeating a
 *   claim, including one of your own.**
 *
 * ⚠ **This guard covers Sequence only.** The other two repos account for four of the
 * five instances and have no equivalent test. Copying this file into
 * Redline and the Server repo is ~40 lines each, and it is
 * on the workspace's to-do list.
 *
 * The fix is always the same and always free: write `\u0000` as an escape. The
 * string value and any hash of it are byte-identical; only the source encoding
 * changes. So there is no reason to ever have the literal, and that is what makes
 * this worth a test rather than a note in HANDOFF.
 */

/**
 * ⚠⚠ **`fileURLToPath`, never `.pathname`.** A file URL is percent-encoded, so
 * `.pathname` hands back `Amalgative%20Manage` for a directory named `Amalgative
 * Sequence` — and `%20` is a literal, non-existent filename to `readdirSync`, which
 * fails `ENOENT` on a path that is plainly right there. Any space ANYWHERE above
 * this repo breaks it, so it survives review on one machine and fails on the next.
 * `fileURLToPath` decodes; `settingsTree.test.ts` and both `.drift.test.ts` files
 * in this directory already use it.
 */
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SKIP = new Set(["node_modules", "dist", "target", ".git", "build", ".claude"]); // ⚠ .claude: agent worktrees are whole repo copies

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx|rs|css|json|md)$/.test(entry)) out.push(full);
  }
  return out;
}

test("⚠ no source file contains a literal NUL byte — it makes grep lie", () => {
  const offenders: string[] = [];
  for (const file of sourceFiles(join(ROOT, "src"))) {
    const text = readFileSync(file, "utf8");
    const at = text.indexOf("\u0000");
    if (at !== -1) {
      const line = text.slice(0, at).split("\n").length;
      offenders.push(`${file.slice(ROOT.length)}:${line}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `literal NUL byte(s) found — write \\u0000 as an escape instead:\n  ${offenders.join("\n  ")}`,
  );
});

test("the guard is actually looking — it finds a NUL in a string it is given", () => {
  // ⚠ The control. A test that walks a tree and asserts an empty array passes
  // just as happily when the walk found no files at all, which is exactly the
  // failure mode HANDOFF records as "a green suite can mean the suite is not
  // looking". So: prove the detection works, and prove the walk found files.
  assert.notEqual("a\u0000b".indexOf("\u0000"), -1);
  const files = sourceFiles(join(ROOT, "src"));
  assert.ok(files.length > 100, `the walk only found ${files.length} files — it is not looking`);
  assert.ok(
    files.some((f) => f.endsWith("formatting.ts")),
    "the walk missed model/formatting.ts, the file that prompted this guard",
  );
});
