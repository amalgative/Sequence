import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DOMParser as XmlDomParser } from "@xmldom/xmldom";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

/**
 * ⛔ OLD ACTION NAMES STILL RUN (decided 2026-10-10: renamed, with the old names kept as aliases).
 *
 * The Schedule XML pair were named after the application that defined the format until 0.6.4. An
 * action name is an API — a saved shortcut, a script and an agent's instructions name actions — so
 * the rename keeps each old name as an alias: it dispatches to the action it now names, and nothing
 * that LISTS actions shows it.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const RENAMED = [
  ["file.importMsProject", "file.importScheduleXml"],
  ["file.exportMsProject", "file.exportScheduleXml"],
] as const;

const XML =
  '<?xml version="1.0"?><Project xmlns="http://schemas.microsoft.com/project"><Name>P</Name>' +
  "<StartDate>2026-01-05T08:00:00</StartDate><Tasks><Task><UID>1</UID><ID>1</ID><Name>NAME</Name>" +
  "<OutlineLevel>1</OutlineLevel><Duration>PT40H0M0S</Duration></Task></Tasks></Project>";

/** The importer parses with the page's `DOMParser`, which Node lacks; restored afterwards. */
async function withParser<T>(run: () => Promise<T>): Promise<T> {
  const g = globalThis as { DOMParser?: unknown };
  const had = "DOMParser" in g;
  const previous = g.DOMParser;
  if (!had) g.DOMParser = XmlDomParser;
  try {
    return await run();
  } finally {
    if (!had) delete g.DOMParser;
    else g.DOMParser = previous;
  }
}

const rowNames = () => useSheetStore.getState().sheet.rows.flatMap((r) => Object.values(r.cells));

test("⛔⛔ the OLD import name and the NEW one both import the file", async () => {
  await withParser(async () => {
    for (const [i, name] of ["file.importScheduleXml", "file.importMsProject"].entries()) {
      // A different task name per run, so the second import cannot pass on the first one's rows.
      const task = `Dig ${i}`;
      useSheetStore.getState().setSheet(demoSheet());
      assert.ok(!rowNames().includes(task), "control: the row is not there before the import");
      const r = await conductor.dispatch(name, { xml: XML.replace("NAME", task) });
      assert.equal(r.ok, true, `${name} refused: ${JSON.stringify(r)}`);
      assert.ok(rowNames().includes(task), `${name} did not import the file`);
    }
  });
});

test("⛔⛔ the OLD export name and the NEW one both return the same export", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const out: Record<string, { artifact?: string; text?: string; rows?: number }> = {};
  for (const name of ["file.exportScheduleXml", "file.exportMsProject"]) {
    const r = await conductor.dispatch(name, {});
    assert.equal(r.ok, true, `${name} refused: ${JSON.stringify(r)}`);
    out[name] = (r.ok ? r.result : {}) as (typeof out)[string];
  }
  const now = out["file.exportScheduleXml"];
  const old = out["file.exportMsProject"];
  assert.equal(now.artifact, "schedulexml");
  assert.match(now.text ?? "", /<Project xmlns=/, "control: the new name exports Schedule XML");
  // ⚠ The text carries the export time, so the documents are compared without it.
  const timeless = (s = "") => s.replace(/<(CreationDate|LastSaved)>[^<]*</g, "<$1><");
  assert.equal(timeless(old.text), timeless(now.text), "the old name exported something else");
  assert.equal(old.artifact, now.artifact);
});

test("⛔ an old name is HIDDEN: not listed, not in the manifest, not `has`", () => {
  const listed = new Set(conductor.list().map((a) => a.name));
  const manifest = new Set(conductor.manifest().map((a) => a.name));
  for (const [old, now] of RENAMED) {
    assert.ok(listed.has(now) && manifest.has(now), `control: ${now} is registered and listed`);
    assert.ok(!listed.has(old), `${old} is listed — the palette and the register would show it`);
    assert.ok(!manifest.has(old), `${old} is in the MCP manifest`);
    assert.equal(conductor.has(old), false, `${old} answers has() — a menu item naming it would enable`);
  }
});

test("⛔ every alias is recorded as an old name of its action", () => {
  const aliases = conductor.aliases();
  assert.deepEqual(
    aliases.map((a) => [a.name, a.target]).sort(),
    RENAMED.map(([o, n]) => [o, n]).sort(),
    "the alias table is not the renamed pair",
  );
  for (const a of aliases) assert.match(a.description, new RegExp(`^Old name of ${a.target.replace(".", "\\.")}`));
});

test("⛔ the surface census keeps the old names, so the rename is not a removal", () => {
  const surface = JSON.parse(readFileSync(resolve(REPO, "surface.json"), "utf8")) as { actions: string[] };
  for (const [old, now] of RENAMED) {
    assert.ok(surface.actions.includes(now), `${now} is not in surface.json`);
    assert.ok(surface.actions.includes(old), `${old} left surface.json — release would refuse it as a removal`);
  }
});

test("⛔ an alias to nothing, or onto a taken name, is refused", () => {
  assert.throws(() => conductor.alias("zz.old", "zz.noSuchAction"), /names no registered action/);
  assert.throws(() => conductor.alias("file.exportScheduleXml", "file.exportCsv"), /Duplicate action/);
  assert.throws(() => conductor.alias("file.exportMsProject", "file.exportCsv"), /Duplicate action/);
  assert.equal(conductor.aliases().some((a) => a.name.startsWith("zz.")), false);
});
