/**
 * XLSX import.
 *
 * ⚠⚠ **THE ROUND TRIP IS NOT ENOUGH HERE, AND THE REASON IS THE INTERESTING
 * PART.** `export/xlsx.ts` writes every cell as `t="inlineStr"`, ships no
 * shared-string table, and — per `export/zip.ts` — **stores every entry
 * uncompressed**. The desktop spreadsheets do the opposite on all three counts. So an importer
 * tested only against our own export would pass while being unable to open a
 * single real workbook, which is exactly the "test that is true in both states"
 * this repo keeps finding.
 *
 * The fixtures below are therefore built to be UNLIKE ours on each axis: a
 * DEFLATED archive, a shared-string table, and sparse rows that skip columns.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { deflateRawSync } from "node:zlib";
import { colIndex, importProjectXlsx, importXlsx, xlsxGrid } from "./xlsx";
import { readZip } from "./zipRead";
import { exportProjectXlsx, toScheduleXlsx } from "../export/xlsx";
import { zip, crc32 } from "../export/zip";
import { demoSheet } from "../../model/factory";
import { scheduleSheet } from "../../engine/bridge";
import { childrenOf } from "../../model/row";
import { conductor } from "../../conductor/actions";
import { useSheetStore } from "../../store/sheetStore";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;

/* ── the reference arithmetic ─────────────────────────────────────────────── */

test("⚠⚠ a cell reference is PARSED, because a desktop spreadsheet omits empty cells", () => {
  assert.equal(colIndex("A1"), 0);
  assert.equal(colIndex("B7"), 1);
  assert.equal(colIndex("Z1"), 25);
  // ⚠ The two-letter case is where a counter and a parser diverge, and it is
  // the one a 27-column sheet reaches.
  assert.equal(colIndex("AA1"), 26);
  assert.equal(colIndex("AB100"), 27);
  assert.equal(colIndex("BA1"), 52);
});

/* ── a DEFLATED archive, which our own writer cannot produce ──────────────── */

/**
 * A ZIP built with real DEFLATE, by hand.
 *
 * ⚠⚠ **`export/zip.ts` is store-only on purpose, so it cannot make this
 * fixture** — and that is precisely why the fixture has to exist. Node's
 * `deflateRawSync` stands in for a desktop spreadsheet here; the importer's own inflate is the
 * platform's `DecompressionStream`, so this test exercises a real compressed
 * entry end to end.
 */
function deflatedZip(entries: { name: string; text: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const locals: number[] = [];
  const chunks: number[] = [];
  const central: number[] = [];

  const push = (arr: number[], ...bytes: number[]) => arr.push(...bytes);
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];

  for (const e of entries) {
    const raw = enc.encode(e.text);
    const comp = new Uint8Array(deflateRawSync(Buffer.from(raw)));
    const nameBytes = enc.encode(e.name);
    const crc = crc32(raw);
    locals.push(chunks.length);
    push(chunks, ...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(8), ...u16(0), ...u16(0));
    push(chunks, ...u32(crc), ...u32(comp.length), ...u32(raw.length));
    push(chunks, ...u16(nameBytes.length), ...u16(0));
    push(chunks, ...nameBytes, ...comp);
  }

  entries.forEach((e, i) => {
    const raw = enc.encode(e.text);
    const comp = new Uint8Array(deflateRawSync(Buffer.from(raw)));
    const nameBytes = enc.encode(e.name);
    push(central, ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(8), ...u16(0), ...u16(0));
    push(central, ...u32(crc32(raw)), ...u32(comp.length), ...u32(raw.length));
    push(central, ...u16(nameBytes.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0));
    push(central, ...u32(locals[i]));
    push(central, ...nameBytes);
  });

  const centralOffset = chunks.length;
  const out = [...chunks, ...central];
  push(out, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length));
  push(out, ...u32(central.length), ...u32(centralOffset), ...u16(0));
  return new Uint8Array(out);
}

const SHARED = `<?xml version="1.0"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="6" uniqueCount="6">
  <si><t>Name</t></si>
  <si><t>Duration</t></si>
  <si><t>Substructure</t></si>
  <si><t>Excavate</t></si>
  <si><t>Blinding</t></si>
  <si><t>Note</t></si>
</sst>`;

/**
 * ⚠ Row 3 deliberately SKIPS column B — a desktop spreadsheet writes no `<c>` at all for an
 * empty cell — and row 4 carries a formula, so the fidelity report has
 * something real to say.
 */
const SHEET = `<?xml version="1.0"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>5</v></c></row>
    <row r="2"><c r="A2" t="s"><v>2</v></c></row>
    <row r="3" outlineLevel="1"><c r="A3" t="s"><v>3</v></c><c r="C3" t="inlineStr"><is><t>dug</t></is></c></row>
    <row r="4" outlineLevel="1"><c r="A4" t="s"><v>4</v></c><c r="B4"><f>SUM(1,1)</f><v>2</v></c></row>
  </sheetData>
</worksheet>`;

const WORKBOOK = `<?xml version="1.0"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Programme" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

const WORKBOOK_RELS = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

const workbookLike = () =>
  deflatedZip([
    { name: "xl/workbook.xml", text: WORKBOOK },
    { name: "xl/_rels/workbook.xml.rels", text: WORKBOOK_RELS },
    { name: "xl/sharedStrings.xml", text: SHARED },
    { name: "xl/worksheets/sheet1.xml", text: SHEET },
  ]);

test("⚠⚠ a DEFLATED archive really does inflate — our own writer cannot make one", async () => {
  const bytes = workbookLike();
  const read = await readZip(bytes);
  const wb = read.files.get("xl/workbook.xml");
  assert.ok(wb, "the workbook part is present");
  assert.match(new TextDecoder().decode(wb!), /<sheets>/, "and it decompressed to real XML");
});

test("⚠ shared strings, sparse rows and outlineLevel all read", async () => {
  const { grid, depths, formulas } = await xlsxGrid(workbookLike(), { parser });

  assert.deepEqual(grid[0], ["Name", "Duration", "Note"], "the header comes from the shared table");
  assert.deepEqual(grid[1], ["Substructure"]);
  // ⚠⚠ The whole point of parsing the reference: "dug" is in column C, and a
  // counter would have put it in B.
  assert.deepEqual(grid[2], ["Excavate", "", "dug"]);
  assert.equal(grid[3][1], "2", "a formula cell yields its last value");

  assert.deepEqual(depths, [null, null, 1, 1], "outlineLevel is read where stated");
  assert.equal(formulas, 1, "and the formula is counted for the report");
});

test("⚠ the workbook's own relationships choose the sheet, not the filename", async () => {
  // The part is named unconventionally; only the rels can find it.
  const bytes = deflatedZip([
    { name: "xl/workbook.xml", text: WORKBOOK },
    {
      name: "xl/_rels/workbook.xml.rels",
      text: WORKBOOK_RELS.replace("worksheets/sheet1.xml", "worksheets/odd-name.xml"),
    },
    { name: "xl/sharedStrings.xml", text: SHARED },
    { name: "xl/worksheets/odd-name.xml", text: SHEET },
  ]);
  const { grid } = await xlsxGrid(bytes, { parser });
  assert.deepEqual(grid[0], ["Name", "Duration", "Note"]);
});

test("⚠ hierarchy comes from outlineLevel, and the report names the formula", async () => {
  const { sheet, report } = await importXlsx(workbookLike(), { parser });

  assert.equal(sheet.rows.length, 3, "three body rows");
  const [substructure, excavate, blinding] = sheet.rows;
  assert.equal(String(substructure.cells[sheet.columns[0].id]), "Substructure");
  assert.equal(childrenOf(sheet.rows, substructure.id).length, 2, "the outline levels re-parented");
  assert.equal(excavate.parentId, substructure.id);
  assert.equal(blinding.parentId, substructure.id);

  assert.ok(
    report.entries.some((e) => e.level === "approximated" && e.what === "formula"),
    "a formula is approximated, not silently dropped — the value landed",
  );
});

/* ── and the round trip through our own export ────────────────────────────── */

test("⚠⚠ ROUND TRIP — a workbook we wrote reads back with its hierarchy intact", async () => {
  const before = demoSheet();
  const bytes = toScheduleXlsx({
    sheet: before,
    result: scheduleSheet(before),
    now: Date.UTC(2026, 7, 30, 12, 0, 0),
  });

  const { sheet: after } = await importXlsx(bytes, { parser });

  assert.equal(after.rows.length, before.rows.length, "every row returns");

  const nameOf = (s: typeof after, r: (typeof after.rows)[number]) =>
    String(r.cells[s.columns[0].id] ?? "").trim();
  assert.deepEqual(
    after.rows.map((r) => nameOf(after, r)),
    before.rows.map((r) => nameOf(before, r)),
    "and with the same names, in the same order",
  );

  // ⚠ The CONTROL for the hierarchy assertion: the demo sheet must actually
  // have some, or "the parents match" is true of two flat lists.
  const parentsBefore = before.rows.filter((r) => r.parentId !== null).length;
  assert.ok(parentsBefore > 0, "the demo sheet has hierarchy to lose");
  assert.equal(
    after.rows.filter((r) => r.parentId !== null).length,
    parentsBefore,
    "and none of it was lost",
  );
});

test("⚠ a file that is not a ZIP is refused by name, not by a stack trace", async () => {
  await assert.rejects(
    () => importXlsx(new TextEncoder().encode("Name,Duration\nExcavate,5d\n"), { parser }),
    /not a ZIP archive/,
    "a CSV renamed .xlsx is the commonest way this is reached",
  );
});

test("⚠ an unsupported compression method names itself rather than reading empty", async () => {
  // Method 99 is AES-encrypted, which real password-protected workbooks use.
  const bytes = zip([{ name: "xl/workbook.xml", data: new TextEncoder().encode(WORKBOOK) }], 0);
  const patched = new Uint8Array(bytes);
  // ⚠ The method lives at +8 in the local header and +10 in the central one.
  patched[8] = 99;
  const eocd = patched.length - 22;
  const centralOffset =
    patched[eocd + 16] | (patched[eocd + 17] << 8) | (patched[eocd + 18] << 16) | (patched[eocd + 19] << 24);
  patched[centralOffset + 10] = 99;

  await assert.rejects(() => readZip(patched), /compression method 99/);
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────────
 *
 * ⚠⚠ **AN IMPORTER'S FAILURE MODE IS WORSE THAN AN EXPORTER'S, and
 * `outlineDepth.test.ts` says why: *"Nothing fails, nothing is reported, and the
 * file opens: the person sees a structure and has no way to know it is not
 * theirs."* An export defect produces a file somebody else's tool rejects or
 * renders oddly. **An import defect silently rewrites the user's own programme.**
 */

test("⛔⛔ A BOOLEAN CELL IMPORTS WITH THE VALUE IT HAS, not its opposite", () => {
  // ⚠ The mutant: `text = v === "1" ? "TRUE" : "FALSE"` → `!==`, which **inverts
  // every boolean cell in the workbook.** Every ticked box arrives unticked and
  // every unticked one arrives ticked, with nothing failing and nothing reported.
  //
  // ⚠⚠ **THE FIXTURE IS THE GAP.** `SHEET` above carries shared strings, an
  // inline string, a formula and outline levels — and **not one `t="b"` cell**,
  // so this branch had never executed in any test.
  const xml = `<?xml version="1.0"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Done</t></is></c></row>
    <row r="2"><c r="A2" t="b"><v>1</v></c></row>
    <row r="3"><c r="A3" t="b"><v>0</v></c></row>
  </sheetData>
</worksheet>`;
  const bytes = deflatedZip([
    { name: "xl/workbook.xml", text: WORKBOOK },
    { name: "xl/_rels/workbook.xml.rels", text: WORKBOOK_RELS },
    { name: "xl/worksheets/sheet1.xml", text: xml },
  ]);
  return xlsxGrid(bytes, { parser }).then(({ grid }) => {
    // ⚠ BOTH values, because a mutant that inverts them passes any test that
    // only ever looks at one.
    assert.equal(grid[1][0], "TRUE", "a set boolean imported as FALSE");
    assert.equal(grid[2][0], "FALSE", "a clear boolean imported as TRUE");
  });
});

/**
 * ⚠⚠ **EQUIVALENT, PROVEN BY CONTROL RATHER THAN BY READING.**
 *
 * **`xlsx.ts:177`** — `while (cells.length < at) cells.push("")` → `<=`. It looks
 * like a column shift and is not: the extra pad lands at index `at`, and the very
 * next statement is `cells[at] = text`, which overwrites it. Both readings end
 * with the same length and the same values. ⚠ **It reads as the most alarming
 * survivor in the file and is the one thing here that cannot go wrong**, which is
 * exactly why a survivor is classified rather than fixed.
 */

test("⚠⚠ the worksheet is found by CONVENTION only after the relationships fail — and it is a WORKSHEET", () => {
  // ⚠ Two mutants in `firstSheetPart`, both `&&` → `||`:
  //
  //   `:97`  `if (wb && rels)` — with `||` the relationship lookup runs with
  //          `rels` undefined, on a workbook that has no `_rels` part at all.
  //   `:110` `n.startsWith("xl/worksheets/") && n.endsWith(".xml")` — with `||`
  //          the fallback returns **the first entry ending `.xml`**, which in a
  //          real archive is `xl/workbook.xml`. The importer then reads the
  //          workbook part as if it were a sheet and produces an empty grid,
  //          having found a file and read the wrong one.
  //
  // ⚠⚠ **Both live in the branch nothing had ever taken.** Every fixture above
  // is `workbookLike()`, which has workbook.xml, its rels, and a sheet at the
  // conventional `sheet1.xml` — so the code returns from the first block and the
  // two fallbacks below it are dead in every existing test. The module's own
  // docblock says the name "is a convention, not a rule"; nothing tested the
  // case it was written for.
  const sheetXml = `<?xml version="1.0"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Task</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Excavate</t></is></c></row>
  </sheetData>
</worksheet>`;
  // ⚠ No `_rels`, and the sheet is NOT `sheet1.xml` — the only shape that
  // reaches the last line of `firstSheetPart`.
  const bytes = deflatedZip([
    { name: "xl/workbook.xml", text: WORKBOOK },
    { name: "xl/worksheets/data.xml", text: sheetXml },
  ]);
  return xlsxGrid(bytes, { parser }).then(({ grid }) => {
    assert.deepEqual(grid, [["Task"], ["Excavate"]], "the wrong part was read as the worksheet");
  });
});

test("multi-sheet XLSX export & import round-trips tabs, outline hierarchy, and deduplicates 31-char names", async () => {
  const s1 = { ...demoSheet(), name: "Foundation Phase Very Long Tab Alpha" };
  const s2Base = demoSheet();
  const s2 = {
    ...s2Base,
    id: "sht_second" as typeof s1.id,
    name: "Foundation Phase Very Long Tab Alpha",
    rows: s2Base.rows.slice(0, 4),
  };

  const bytes = exportProjectXlsx(
    [
      { sheet: s1, result: scheduleSheet(s1), now: 1_700_000_000_000 },
      { sheet: s2, result: scheduleSheet(s2), now: 1_700_000_000_000 },
    ],
    1_700_000_000_000,
  );

  const archive = await readZip(bytes);
  assert.ok(archive.files.has("xl/worksheets/sheet1.xml"));
  assert.ok(archive.files.has("xl/worksheets/sheet2.xml"));

  const imported = await importProjectXlsx(bytes, { parser });
  assert.equal(imported.sheets.length, 2);
  assert.equal(imported.sheets[0]!.rows.length, s1.rows.length);
  assert.equal(imported.sheets[1]!.rows.length, s2.rows.length);
  assert.ok(imported.sheetNames[0]!.length <= 31);
  assert.ok(imported.sheetNames[1]!.length <= 31);
  assert.notEqual(imported.sheetNames[0], imported.sheetNames[1]);
  assert.ok(imported.sheetNames[1]!.endsWith("(2)"));
  // Hierarchy outline survives across tabs
  assert.ok(childrenOf(imported.sheets[0]!.rows, imported.sheets[0]!.rows[0]!.id).length > 0);
});

test("importProjectXlsx reads all tabs from a deflated external multi-sheet workbook", async () => {
  const rels = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/alpha.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/beta.xml"/>
</Relationships>`;
  const wb = `<?xml version="1.0"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="North Wing" sheetId="1" r:id="rId1"/>
    <sheet name="South Wing" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;
  const sheetA = `<?xml version="1.0"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Task Name</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Piling</t></is></c></row>
  </sheetData>
</worksheet>`;
  const sheetB = `<?xml version="1.0"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Task Name</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Cladding</t></is></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>Glazing</t></is></c></row>
  </sheetData>
</worksheet>`;

  const bytes = deflatedZip([
    { name: "xl/workbook.xml", text: wb },
    { name: "xl/_rels/workbook.xml.rels", text: rels },
    { name: "xl/worksheets/alpha.xml", text: sheetA },
    { name: "xl/worksheets/beta.xml", text: sheetB },
  ]);

  const imported = await importProjectXlsx(bytes, { parser });
  assert.deepEqual(imported.sheetNames, ["North Wing", "South Wing"]);
  assert.equal(imported.sheets[0]!.rows.length, 1);
  assert.equal(imported.sheets[1]!.rows.length, 2);
});

test("conductor file.exportXlsx(allSheets) and file.importProjectXlsx round-trip multi-sheet project", async () => {
  const s1 = demoSheet();
  useSheetStore.getState().openProject([s1], s1.id, {}, null);
  useSheetStore.getState().addSheet("Fit-out Phase", true, false);
  assert.equal(useSheetStore.getState().sheets.length, 2);

  const exported = await conductor.dispatch("file.exportXlsx", { allSheets: true });
  assert.equal(exported.ok, true, exported.ok === false ? exported.error : "");
  const out = exported.ok ? (exported.result as { base64: string; fidelity?: { direction: string } }) : null;
  assert.ok(out?.base64);
  assert.equal(out?.fidelity?.direction, "export");

  const prevDomParser = (globalThis as { DOMParser?: unknown }).DOMParser;
  (globalThis as { DOMParser?: unknown }).DOMParser = DOMParser;
  try {
    const imported = await conductor.dispatch("file.importProjectXlsx", { base64: out!.base64 });
    assert.equal(imported.ok, true, imported.ok === false ? imported.error : "");
    const res = imported.ok ? (imported.result as { importedSheets: number; sheetNames: string[]; report: { direction: string } }) : null;
    assert.equal(res?.importedSheets, 2);
    assert.equal(res?.report.direction, "import");
    assert.equal(useSheetStore.getState().sheets.length, 2);
  } finally {
    (globalThis as { DOMParser?: unknown }).DOMParser = prevDomParser;
  }
});
