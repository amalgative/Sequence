import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { typedNameAnswers, typedOpenOutcome } from "./chooserTypedOpen.ts";
import { typedTarget } from "./fileDialogTyped.ts";

/**
 * ⛔⛔ **A NAME TYPED IN OPEN MODE WENT NOWHERE AND SAID NOTHING** — found in
 * Draft by its PM driving the built app on 2026-10-03, and Sequence's chooser
 * had it identically. `chooserTypedOpen.ts` has the account.
 *
 * ⚠⚠ **Ported from Draft's `chooserTypedName.test.tsx`, which MOUNTS the
 * chooser under jsdom. This suite has no DOM** (no jsdom, and `npm test` runs
 * `*.test.ts` only), so the decisions those tests reach through the component
 * were lifted into `chooserTypedOpen.ts` and are driven here against a fake
 * filesystem. What only a mounted chooser can show — the Open button's
 * `disabled`, `nameTyped` being cleared by a row click, one Enter being one
 * accept — is driven in the running app by
 * `tools/probes/chooser-typed-name.steps.mjs`; the last block here only pins
 * that the wiring is still in the source.
 */

/* ── A small disk — Draft's, so the two suites read the same ─────────────── */

const FILES = new Set(["/work/doors.dxf", "/work/notes.txt", "/work/sub/inner.dxf", "/other/far.dxf"]);
const DIRS = new Set(["/", "/work", "/work/sub", "/other"]);

function makeFs() {
  const calls = { isDir: [] as string[], pathExists: [] as string[] };
  return {
    calls,
    fs: {
      isDir: async (p: string) => {
        calls.isDir.push(p);
        return DIRS.has(p);
      },
      pathExists: async (p: string) => {
        calls.pathExists.push(p);
        return FILES.has(p) || DIRS.has(p);
      },
    },
  };
}

/* ── typedTarget — Draft's model, copied byte-for-byte ───────────────────── */

test("typedTarget: a bare name is in the folder on screen", () => {
  assert.deepEqual(typedTarget("/work", "doors.dxf"), { path: "/work/doors.dxf", typed: "doors.dxf", bare: true });
  assert.deepEqual(typedTarget("/work", "  doors.dxf  "), { path: "/work/doors.dxf", typed: "doors.dxf", bare: true });
});

test("typedTarget: an absolute path stands as written; a relative one joins the folder", () => {
  assert.equal(typedTarget("/work", "/other/far.dxf")?.path, "/other/far.dxf");
  assert.equal(typedTarget("/work", "/other/far.dxf")?.bare, false);
  assert.equal(typedTarget("/work", "sub/inner.dxf")?.path, "/work/sub/inner.dxf");
  assert.equal(typedTarget("/work/", "sub/inner.dxf")?.path, "/work/sub/inner.dxf");
  assert.equal(typedTarget("/work", "sub/inner.dxf")?.bare, false);
});

test("typedTarget: folds . and .. so the answer is a path a person would write", () => {
  assert.equal(typedTarget("/work/sub", "../../other/./far.dxf")?.path, "/other/far.dxf");
  assert.equal(typedTarget("/", "..")?.path, "/");
  assert.equal(typedTarget("/work", ".")?.path, "/work");
  assert.equal(typedTarget("/work", "/a/b/../c//d")?.path, "/a/c/d");
});

test("typedTarget: nothing typed asks nothing", () => {
  assert.equal(typedTarget("/work", "   "), null);
  assert.equal(typedTarget("/work", ""), null);
});

/* ── Windows — the shared rule, through Sequence's call path ──────────── */

/*
 * ⚠⚠ These were `resolveTyped`'s tests: Sequence's wrapper that guarded a
 * POSIX-only `typedTarget`. Draft's `typedTarget` now handles Windows itself
 * and the wrapper is gone, so the same cases are driven through
 * `typedOpenOutcome` — what the name field calls — against a Windows disk.
 * The answers are the SHARED rule's: relative text in the folder's own style
 * (`C:\Users\me\plan.amsq`, where the wrapper wrote `C:\Users\me/plan.amsq`).
 */
const WIN_FILES = new Set([
  "C:\\Users\\me\\plan.amsq",
  "C:\\Users\\me\\sub\\plan.amsq",
  "D:\\jobs\\a.amsq",
  "D:/jobs/a.amsq",
  "\\\\server\\share\\x.amsq",
]);
const WIN_DIRS = new Set(["C:\\", "C:\\Users", "C:\\Users\\me", "C:\\Users\\me\\sub", "D:\\jobs", "\\\\server\\share"]);
function makeWinFs() {
  const calls: string[] = [];
  return {
    calls,
    fs: {
      isDir: async (p: string) => (calls.push(p), WIN_DIRS.has(p)),
      pathExists: async (p: string) => WIN_FILES.has(p) || WIN_DIRS.has(p),
    },
  };
}

test("⚠⚠ on a WINDOWS folder a bare name opens from it, in the folder's style", async () => {
  const { fs, calls } = makeWinFs();
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "plan.amsq"), { kind: "open", path: "C:\\Users\\me\\plan.amsq" });
  assert.deepEqual(calls, ["C:\\Users\\me\\plan.amsq"], "never /C:\\Users\\me/plan.amsq, never C:\\Users\\me/plan.amsq");
});

test("⚠⚠ a DRIVE path stands as typed — it is not joined onto the folder", async () => {
  const { fs } = makeWinFs();
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "D:\\jobs"), { kind: "enter", path: "D:\\jobs" });
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "D:\\jobs\\a.amsq"), { kind: "open", path: "D:\\jobs\\a.amsq" });
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "D:/jobs/a.amsq"), { kind: "open", path: "D:/jobs/a.amsq" });
});

test("⚠⚠ a UNC path stands as typed", async () => {
  const { fs } = makeWinFs();
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "\\\\server\\share"), { kind: "enter", path: "\\\\server\\share" });
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "\\\\server\\share\\x.amsq"), { kind: "open", path: "\\\\server\\share\\x.amsq" });
});

test("⚠ RELATIVE text on a Windows folder joins it in the folder's style, whatever was typed; .. stops at C:\\", async () => {
  const { fs } = makeWinFs();
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "sub/plan.amsq"), { kind: "open", path: "C:\\Users\\me\\sub\\plan.amsq" });
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "sub\\plan.amsq"), { kind: "open", path: "C:\\Users\\me\\sub\\plan.amsq" });
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", ".."), { kind: "enter", path: "C:\\Users" });
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "..\\..\\..\\.."), { kind: "enter", path: "C:\\" });
});

test("on a Windows folder a bare name that is not there says 'here'; a path quotes itself", async () => {
  const { fs } = makeWinFs();
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "nope.amsq"), { kind: "refuse", message: "No file called nope.amsq here" });
  assert.deepEqual(await typedOpenOutcome(fs, "C:\\Users\\me", "sub\\nope.amsq"), {
    kind: "refuse",
    message: "No such file or folder: C:\\Users\\me\\sub\\nope.amsq",
  });
});

test("Windows control: a POSIX folder still reads a backslash as part of a name", async () => {
  const { fs } = makeFs();
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "a\\b.dxf"), { kind: "refuse", message: "No file called a\\b.dxf here" });
});

/* ── typedNameAnswers — when the typed name is the answer ────────────────── */

test("⛔ a name TYPED in open mode answers, with nothing selected — the button was disabled for it", () => {
  assert.equal(typedNameAnswers("open", true, "doors.dxf"), true);
  assert.equal(typedNameAnswers("open", true, "   "), false, "whitespace is not a name");
  assert.equal(typedNameAnswers("open", false, "doors.dxf"), false, "a leaf a row click put there is the SELECTION, not an answer");
  assert.equal(typedNameAnswers("save", true, "plan"), false, "save keeps its own rules");
  assert.equal(typedNameAnswers("folder", true, "x"), false);
});

/* ── typedOpenOutcome — what the chooser does with the name ──────────────── */

test("⛔ a NAME in the folder opens", async () => {
  const { fs, calls } = makeFs();
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "doors.dxf"), { kind: "open", path: "/work/doors.dxf" });
  assert.deepEqual(calls.isDir, ["/work/doors.dxf"], "one stat per accept, of the resolved path");
});

test("an ABSOLUTE path to a file opens it; a RELATIVE one opens from the folder on screen, .. included", async () => {
  const { fs } = makeFs();
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "/other/far.dxf"), { kind: "open", path: "/other/far.dxf" });
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "sub/inner.dxf"), { kind: "open", path: "/work/sub/inner.dxf" });
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "../other/far.dxf"), { kind: "open", path: "/other/far.dxf" });
});

test("a typed FOLDER is somewhere to go — never the answer in open mode", async () => {
  const { fs, calls } = makeFs();
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "sub"), { kind: "enter", path: "/work/sub" });
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "/other"), { kind: "enter", path: "/other" });
  assert.deepEqual(calls.pathExists, [], "a folder is settled by isDir; it is not then looked up as a file");
});

test("the folder ALREADY on screen is a refresh, not a move", async () => {
  const { fs } = makeFs();
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "."), { kind: "refresh" });
  assert.deepEqual(await typedOpenOutcome(fs, "/work/sub", ".."), { kind: "enter", path: "/work" });
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "sub/.."), { kind: "refresh" });
});

test("⛔ a NAME that is not here SAYS so, and says 'here'", async () => {
  const { fs } = makeFs();
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "door.dxf"), {
    kind: "refuse",
    message: "No file called door.dxf here",
  });
});

test("⛔ a PATH that does not exist quotes the path, not 'here'", async () => {
  const { fs } = makeFs();
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "/nowhere/x.dxf"), {
    kind: "refuse",
    message: "No such file or folder: /nowhere/x.dxf",
  });
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "sub/../gone.dxf"), {
    kind: "refuse",
    message: "No such file or folder: /work/gone.dxf",
  });
});

test("⛔ a host that cannot stat REPORTS, rather than doing nothing — either stat", async () => {
  const deniedDir = { isDir: async () => Promise.reject(new Error("permission denied")), pathExists: async () => true };
  const out1 = await typedOpenOutcome(deniedDir, "/work", "doors.dxf");
  assert.equal(out1.kind, "refuse");
  assert.match((out1 as { message: string }).message, /permission denied/);

  const deniedExists = { isDir: async () => false, pathExists: async () => Promise.reject(new Error("io error")) };
  const out2 = await typedOpenOutcome(deniedExists, "/work", "doors.dxf");
  assert.equal(out2.kind, "refuse");
  assert.match((out2 as { message: string }).message, /io error/);
});

test("the type FILTER is a view, not a refusal: a file no row shows still opens", async () => {
  // `notes.txt` is hidden by a DXF filter; nothing here consults the filter.
  const { fs } = makeFs();
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "notes.txt"), { kind: "open", path: "/work/notes.txt" });
});

test("nothing typed asks the host nothing", async () => {
  const { fs, calls } = makeFs();
  assert.deepEqual(await typedOpenOutcome(fs, "/work", "  "), { kind: "none" });
  assert.deepEqual(calls, { isDir: [], pathExists: [] });
});

/* ── The wiring, pinned as source — the probe is what proves it ──────────── */

const CHOOSER = readFileSync(fileURLToPath(new URL("./FileChooser.tsx", import.meta.url)), "utf8");

/** The text of the JSX element that carries `marker`, from its `<` to its `/>`. */
function elementWith(marker: string): string {
  const at = CHOOSER.indexOf(marker);
  assert.ok(at >= 0, `FileChooser.tsx no longer carries ${marker}`);
  const start = CHOOSER.lastIndexOf("<input", at);
  const end = CHOOSER.indexOf("/>", at);
  return CHOOSER.slice(start, end);
}

test("⚠ the NAME field claims its Enter — or one press accepts twice", () => {
  const field = elementWith('aria-label="File name"');
  const enter = field.slice(field.indexOf("onKeyDown"));
  assert.match(enter, /ev\.preventDefault\(\);\s*void accept\(\);/, "the name field's Enter must preventDefault before accepting");
  assert.match(field, /setNameTyped\(true\)/, "typing in the name field must mark it as typed");
});

test("⚠ the LOCATION BAR resolves against the folder on screen, and Open honours a typed name", () => {
  const goToTyped = CHOOSER.slice(CHOOSER.indexOf("const goToTyped = async"));
  assert.match(goToTyped.slice(0, 1200), /typedTarget\(dir, pathText\)/, "goToTyped hands the host the text as typed again");
  assert.match(CHOOSER, /if \(typedOpen\) return openTyped\(\);/, "accept no longer lets a typed name outrank the selection");
  assert.match(CHOOSER, /disabled=\{\s*!typedOpen &&\s*!acceptEnabled\(/, "Open is disabled under a typed name again");
  assert.match(CHOOSER, /typedOpenOutcome\(fs, dir, name\)/);
});
