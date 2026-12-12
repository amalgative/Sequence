import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { toBytes } from "./exportFile";

/**
 * The export path, and the rule that keeps it out of components.
 *
 * ⚠⚠ **This test cannot catch the defect it was written for**, and saying so is
 * the point. Three export buttons handed a blob to `<a download>`; the code ran,
 * the artifact was real, and **WebKitGTK dropped it in silence**. No DOM in this
 * suite, no filesystem, no webview — every gate was green while the app's
 * deliverable produced no file on the platform that owns it. Only driving the
 * desktop build found it, and only instrumenting the webview proved where it
 * stopped.
 *
 * ⚠ So what is asserted here is the RULE, not the behaviour: a component must
 * not roll its own download. That is checkable, it is what went wrong, and it is
 * the part a future change is most likely to undo — the browser idiom is four
 * lines and looks right in every tutorial.
 */

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(path));
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

test("⚠ the sweep is actually reading something", () => {
  const files = sources(SRC);
  assert.ok(files.length >= 50, `only ${files.length} sources found — the reader is broken`);
  assert.ok(
    files.some((f) => f.endsWith("OutputPreview.tsx")),
    "the file that had the defect is not being read",
  );
});

test("⚠⚠ only platform/ may hand a file to the browser with `<a download>`", () => {
  /**
   * ⚠ `platform/` is allowed because that is where the WEB branch legitimately
   * lives — a browser has no other way to deliver a file, and `exportFile.ts`
   * reaches it only after `hasTauri()` is false. Anywhere else, an `<a download>`
   * is a component quietly assuming it is in a browser, which on this app's
   * primary surface means the user gets nothing at all.
   */
  /**
   * ⚠ `ipc/commands.ts` is allowed for the same reason `platform/` is: its two
   * uses sit inside `if (!hasTauri())`, which is the browser branch by
   * construction. ✅ Checked rather than assumed — both are the first statement
   * of a `!hasTauri()` block. It is the platform boundary; it is not a
   * component.
   */
  const ALLOWED = ["platform", join("ipc", "commands.ts")];
  const offenders = sources(SRC)
    .filter((f) => !ALLOWED.some((a) => relative(SRC, f).startsWith(a)))
    .filter((f) => /\.download\s*=/.test(readFileSync(f, "utf8")))
    .map((f) => relative(SRC, f));
  assert.deepEqual(
    offenders,
    [],
    "these deliver a file the browser way, which writes NOTHING inside the " +
      "desktop webview — go through platform/exportFile.ts:\n  " + offenders.join("\n  "),
  );
});

test("bytes come out the same whatever the artifact arrived as", async () => {
  // The three plotters return three different shapes — `pagesToPdf` a
  // Uint8Array, `pageToSvg` a string, `pageToPng` a Blob — and all three have to
  // reach the same writer intact.
  const bytes = new Uint8Array([1, 2, 3, 250]);
  assert.deepEqual(await toBytes(bytes), bytes, "a Uint8Array should pass through");

  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  assert.equal(new TextDecoder().decode(await toBytes(svg)), svg, "a string should survive as UTF-8");

  const blob = new Blob([bytes]);
  assert.deepEqual(await toBytes(blob), bytes, "a Blob should be read to its bytes");
});

test("⚠ a multi-byte name and content survive the encoding", async () => {
  // The default template is called "Report — monthly pack", with an em dash, and
  // a title block can carry any name a firm uses. A latin-1 encode here would
  // corrupt the SVG it writes.
  const text = "Ground floor — 100% · £1,200 — Zürich";
  assert.equal(new TextDecoder().decode(await toBytes(text)), text);
});
