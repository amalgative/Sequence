import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { folderLabel, listedPath, nameIn, saveTarget, selectedLeaf } from "./chooserPaths.ts";
import { leafOf } from "./fileDialogTyped.ts";
import type { DirEntry } from "./fileDialogModel.ts";

/**
 * ⛔⛔ **ON WINDOWS THE CHOOSER WROTE `C:\Users\me/plan.amsq`** — save, New
 * Folder, New File and rename all joined with `/`, and every leaf was taken
 * with `split("/")`, so a selected file's "name" was its whole path.
 * `chooserPaths.ts` has the account; Draft fixed its own copy in d19e25b0.
 *
 * ⚠ Each Windows case has a POSIX CONTROL beside it: the fix must change the
 * Windows answer and leave the POSIX one exactly as it was.
 */

const row = (path: string, name: string, isDir = false): DirEntry => ({
  name,
  path,
  isDir,
  size: 0,
  modified: 0,
  hidden: false,
});

/* ── Save ─────────────────────────────────────────────────────────────────── */

test("⛔ Save in a WINDOWS folder lands in it, in its own style — not C:\\Users\\me/x.amsq", () => {
  assert.equal(saveTarget("C:\\Users\\me", "x", "amsq"), "C:\\Users\\me\\x.amsq");
  assert.equal(saveTarget("C:\\Users\\me", "x.amsq", "amsq"), "C:\\Users\\me\\x.amsq", "a name with its extension is kept");
  assert.equal(saveTarget("C:\\", "x", "amsq"), "C:\\x.amsq", "a drive root is not doubled");
  assert.equal(saveTarget("C:/Users/me", "x", "amsq"), "C:/Users/me/x.amsq", "a folder written with / keeps /");
});

test("Save control: a POSIX folder is unchanged", () => {
  assert.equal(saveTarget("/home/me", "x", "amsq"), "/home/me/x.amsq");
  assert.equal(saveTarget("/home/me/", "x", "amsq"), "/home/me/x.amsq");
  assert.equal(saveTarget("/", "x", "amsq"), "/x.amsq");
  assert.equal(saveTarget("/home/me", "a\\b", "amsq"), "/home/me/a\\b.amsq", "on Linux a backslash is part of a name");
});

test("Save with no name does nothing", () => {
  assert.equal(saveTarget("C:\\Users\\me", "   ", "amsq"), null);
  assert.equal(saveTarget("/home/me", "", "amsq"), null);
});

/**
 * ⛔ Draft 09d3d5bb: Save joined the typed text BELOW the folder on screen, so a full path typed
 * in Save As was saved inside the current folder — `/home/me/var/home/me/plan.amsq`.
 */
test("⛔ Save of a typed ABSOLUTE path goes where it was typed, not below the folder on screen", () => {
  assert.equal(saveTarget("/home/me/Docs", "/var/home/me/plan", "amsq"), "/var/home/me/plan.amsq");
  assert.equal(saveTarget("/home/me/Docs", "/tmp/x.amsq", "amsq"), "/tmp/x.amsq", "its own extension is kept");
  assert.equal(saveTarget("C:\\Users\\me", "D:\\work\\plan", "amsq"), "D:\\work\\plan.amsq", "a drive path stands as typed");
  assert.equal(saveTarget("C:\\Users\\me", "\\\\server\\share\\plan", "amsq"), "\\\\server\\share\\plan.amsq", "a UNC path stands as typed");
  // CONTROL: a relative path still lands in the folder on screen.
  assert.equal(saveTarget("/home/me/Docs", "sub/plan", "amsq"), "/home/me/Docs/sub/plan.amsq");
});

test("⚠ Save adds the extension to the FILE name, not to a dotted folder on the way", () => {
  assert.equal(saveTarget("/home/me", "sub.d/plan", "amsq"), "/home/me/sub.d/plan.amsq");
  assert.equal(saveTarget("C:\\Users\\me", "v1.2\\plan", "amsq"), "C:\\Users\\me\\v1.2\\plan.amsq");
});

test("Save of a typed ROOT does nothing — there is no file name to save under", () => {
  assert.equal(saveTarget("/home/me", "/", "amsq"), null);
  assert.equal(saveTarget("C:\\Users\\me", "D:\\", "amsq"), null);
});

/* ── New Folder / New File / Rename ──────────────────────────────────────── */

test("⛔ New Folder in a UNC folder is made inside the share, with backslashes", () => {
  assert.equal(nameIn("\\\\server\\share\\jobs", "New folder"), "\\\\server\\share\\jobs\\New folder");
  assert.equal(nameIn("\\\\server\\share", "  jobs  "), "\\\\server\\share\\jobs", "the share root, name trimmed");
});

test("⛔ a rename (and New File) keeps the FOLDER'S style", () => {
  assert.equal(nameIn("D:\\jobs", "renamed.amsq"), "D:\\jobs\\renamed.amsq");
  assert.equal(nameIn("D:/jobs", "renamed.amsq"), "D:/jobs/renamed.amsq");
  assert.equal(nameIn("C:\\", "a.amsq"), "C:\\a.amsq");
});

test("New Folder / rename control: POSIX unchanged; a blank name is refused", () => {
  assert.equal(nameIn("/home/me", "New folder"), "/home/me/New folder");
  assert.equal(nameIn("/", "tmp"), "/tmp");
  assert.equal(nameIn("/home/me", "  "), null);
  assert.equal(nameIn("C:\\Users\\me", ""), null);
});

test("after a create or rename, the HOST'S spelling of the row is selected", () => {
  const rows = [row("C:\\Users\\me\\a.amsq", "a.amsq"), row("C:\\Users\\me\\b.amsq", "b.amsq")];
  assert.equal(listedPath(rows, "b.amsq", "C:/Users/me/b.amsq"), "C:\\Users\\me\\b.amsq");
  assert.equal(listedPath(rows, "gone.amsq", "C:\\Users\\me\\gone.amsq"), "C:\\Users\\me\\gone.amsq", "not listed: the built path");
  assert.equal(listedPath(null, "a.amsq", "/x/a.amsq"), "/x/a.amsq", "a failed listing: the built path");
});

/* ── Leaves ──────────────────────────────────────────────────────────────── */

test("⛔ the leaf of a WINDOWS path is its last name, not the whole path", () => {
  assert.equal(leafOf("C:\\Users\\me\\doors.dxf"), "doors.dxf");
  assert.equal(leafOf("\\\\server\\share\\jobs\\plan.amsq"), "plan.amsq");
  assert.equal(leafOf("/home/me/plan.amsq"), "plan.amsq", "POSIX control");
  assert.equal(leafOf("/home/me/a\\b.amsq"), "a\\b.amsq", "POSIX keeps a backslash in the name");
});

test("⛔ Rename's leaf for an unlisted Windows selection is its name — so Rename is not offered for the same name", () => {
  // A Recent pick outside the filter is selected but not in the listing.
  assert.equal(selectedLeaf([], "C:\\Users\\me\\a.amsq"), "a.amsq");
  assert.equal(selectedLeaf([], "/home/me/a.amsq"), "a.amsq", "POSIX control");
  assert.equal(selectedLeaf([row("C:\\x\\a.amsq", "A.amsq")], "C:\\x\\a.amsq"), "A.amsq", "the host's name wins when listed");
  assert.equal(selectedLeaf([], null), "");
});

test("⛔ a folder's label: its last name, and a ROOT shows itself (C:\\ is not '/')", () => {
  assert.equal(folderLabel("C:\\Users\\me"), "me");
  assert.equal(folderLabel("C:\\"), "C:\\");
  assert.equal(folderLabel("\\\\server\\share"), "\\\\server\\share");
  assert.equal(folderLabel("/home/me"), "me", "POSIX control");
  assert.equal(folderLabel("/home/me/"), "me", "POSIX control, trailing slash");
  assert.equal(folderLabel("/"), "/", "POSIX root control");
});

/* ── The wiring, pinned as source — no DOM in this suite ─────────────────── */

const CHOOSER = readFileSync(fileURLToPath(new URL("./FileChooser.tsx", import.meta.url)), "utf8");
/** The code with comments stripped, so prose about the old way cannot satisfy or trip a pin. */
const CODE = CHOOSER.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("⚠ FileChooser builds no path with joinPath and takes none apart with split(\"/\")", () => {
  assert.doesNotMatch(CODE, /\bjoinPath\b/, "joinPath is POSIX-only; use nameIn / saveTarget");
  assert.doesNotMatch(CODE, /\.split\(\s*["']\/["']\s*\)/, "split(\"/\") is POSIX-only; use leafOf / folderLabel");
});

test("⚠ every create and rename site goes through chooserPaths", () => {
  assert.match(CODE, /saveTarget\(dir, name, /, "Save");
  const sites = CODE.match(/nameIn\(dir, /g) ?? [];
  assert.equal(sites.length, 4, "doRename, doCreateFile, the name-bar Rename, New Folder");
  assert.equal((CODE.match(/listedPath\(rows, leaf, target\)/g) ?? []).length, 2, "rename and New File select the host's row");
});

test("⚠ the name-bar Rename RE-READS the folder — goTo(dir, dir) returned early", () => {
  const at = CODE.indexOf("await fs.rename(selected, target);");
  assert.ok(at >= 0, "the name-bar Rename no longer renames to the built target");
  const after = CODE.slice(at, at + 200);
  assert.match(after, /await load\(dir\);/);
  assert.doesNotMatch(after, /goTo\(dir, dir\)/);
});
