/**
 * PROBE — the pre-release drive-the-app sweep, part 3: EVERY export, as the file a tester gets.
 *
 *   PORT=1481 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/sweep-exports.steps.mjs --port 1481
 *
 * For each export reachable from a menu, on the Worked example:
 *   1. run it from the menu, wait for the result panel;
 *   2. check the fidelity summary shows where the format loses anything (`N rows to X · …`);
 *   3. press the result's own "Save …" button and read the DOWNLOADED bytes — magic bytes per format
 *      (a PDF starts `%PDF-`, an XLSX is a ZIP holding `xl/workbook.xml`, an ICS `BEGIN:VCALENDAR`…);
 *   4. where an importer exists (CSV, Schedule XML, Spreadsheet, XER), feed the file back through
 *      File ▸ Import and check the task names come back.
 *
 * ⚠ A result panel is not a saved file: these actions RETURN their payload and the shell offers a
 * Save. The Save is what writes, so it is what this checks.
 *
 * Then the exports that live on a PANEL rather than a menu (`PANEL_EXPORTS`, added 2026-10-06 for the
 * look-ahead's wall print): the panel's own button writes the file straight away (a download on the
 * web), so the download is caught directly and the panel's status line must say where it went. The
 * wall print's text is read back with `pdftotext`: one wall sheet, so no "Sheet 1 of 1" (`wallCaption`).
 */
import { openWorkedExample, restore, resultText, saveFromResult, tidy, collectErrors, menu } from "./sweep-lib.mjs";

const has = (buf, s) => buf.includes(Buffer.from(s, "latin1"));

const EXPORTS = [
  { path: ["File", "Export", "PDF…"], ext: ".pdf", magic: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" && has(b, "%%EOF") },
  {
    path: ["File", "Export", "Spreadsheet…"], ext: ".xlsx", fidelity: true,
    magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && has(b, "xl/workbook.xml"),
    reimport: ["File", "Import", "Spreadsheet…"],
  },
  { path: ["File", "Export", "Schedule XML…"], ext: ".xml", fidelity: true, magic: (b) => /^(﻿)?<\?xml/.test(b.toString("utf8")) && has(b, "<Project"), reimport: ["File", "Import", "Schedule XML…"] },
  { path: ["File", "Export", "XER…"], ext: ".xer", fidelity: true, magic: (b) => b.toString("utf8").startsWith("ERMHDR") && has(b, "%T\tTASK"), reimport: ["File", "Import", "XER…"] },
  { path: ["File", "Export", "CSV…"], ext: ".csv", fidelity: true, magic: (b) => b.toString("utf8").split(/\r?\n/)[0].includes(","), reimport: ["File", "Import", "CSV or TSV…"] },
  { path: ["File", "Export", "Image…"], ext: ".png", magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { path: ["File", "Export", "Calendar file (ICS)…"], ext: ".ics", fidelity: true, magic: (b) => b.toString("utf8").startsWith("BEGIN:VCALENDAR") && has(b, "END:VCALENDAR") && has(b, "BEGIN:VEVENT") },
  { path: ["File", "Export", "Schedule status for Build…"], ext: ".json", magic: (b) => { try { return typeof JSON.parse(b.toString("utf8")) === "object"; } catch { return false; } } },
  { path: ["Report", "Export as PDF…"], ext: ".pdf", magic: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { path: ["Report", "Export as SVG…"], ext: ".svg", magic: (b) => b.toString("utf8").includes("<svg") && b.toString("utf8").includes("</svg>") },
  {
    path: ["Schedule", "Look-ahead as a spreadsheet…"], ext: ".xlsx",
    magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && has(b, "xl/workbook.xml"),
  },
];

const PDF = (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" && has(b, "%%EOF");
const XLSX = (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && has(b, "xl/workbook.xml");

/**
 * The wall print's sheet caption (2026-10-06): the Worked example's look-ahead is ONE wall
 * sheet, so its PDF must carry no "Sheet 1 of 1" (nor the plotter's "Page 1 of 1"). Read with
 * poppler's `pdftotext`, which reads the PDF's embedded text back; page 1 is also rendered to a PNG
 * beside the shots, to LOOK at. ⚠ Without poppler the check is said to be skipped, never passed.
 */
async function wallCaption(path, expect) {
  const { execFileSync } = await import("node:child_process");
  let text;
  try {
    text = execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" });
  } catch (e) {
    console.log(`wall print caption: NOT CHECKED — pdftotext unavailable (${e.message.split("\n")[0]})`);
    return;
  }
  const sheets = text.split("\f").filter((p) => p.trim()).length;
  console.log(`wall print: ${sheets} page(s); captions found: ${JSON.stringify(text.match(/(Sheet|Page) \d+ of \d+[^\n]*/g) ?? [])}`);
  expect(/Excavate|Blinding/.test(text), "control: the wall print's text reads back (a task name is found)");
  expect(!/\b(Sheet|Page) 1 of 1\b/.test(text), "a one-sheet wall print carries no \"Sheet 1 of 1\"");
  try {
    const shots = process.env.SHOTS_DIR ?? "/tmp/sequence-shots";
    execFileSync("pdftoppm", ["-png", "-r", "40", "-f", "1", "-l", "1", path, `${shots}/wall-print-page1`]);
    console.log(`wall print page 1 rendered to ${shots}/wall-print-page1-1.png`);
  } catch {
    /* the text check above is the assertion; the picture is for looking */
  }
}

/** Buttons on a rail panel that write a file themselves. `panel` is the rail's `data-panel`. */
const PANEL_EXPORTS = [
  { panel: "lookahead", button: "Export wall print (PDF)…", ext: ".pdf", magic: PDF, wallCaption },
  { panel: "lookahead", button: "Export as a spreadsheet…", ext: ".xlsx", magic: XLSX },
];

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await openWorkedExample(page);
  const names = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const nameCol = st.sheet.columns[0].id;
    return st.sheet.rows.filter((r) => st.derived.tasks.has(r.id)).map((r) => String(r.cells[nameCol] ?? ""));
  });
  expect(names.length > 3, `worked example has tasks: ${names.join(", ")}`);
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(`${tmpdir()}/sweep-exports-`);

  for (const ex of EXPORTS) {
    const label = ex.path.join(" ▸ ");
    await restore(page);
    const errAt = errors.length;
    await menu(page, ...ex.path);
    // A raster or a PDF plot can take a moment — wait for the panel, not a fixed time.
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /^Save .+…$/.test(b.textContent ?? "")), null, { timeout: 20000 }).catch(() => {});
    const text = (await resultText(page)) ?? "";
    expect(text.length > 0, `${label}: the result panel shows`);
    if (ex.fidelity) expect(/\d+ (rows?|events?) to /.test(text), `${label}: the fidelity summary shows (${JSON.stringify(text.split("\n").find((l) => / to /.test(l)) ?? "")})`);
    await shot(`export-${ex.path.at(-1)}`.replace(/[^\w.-]/g, "_"));
    const file = await saveFromResult(page);
    expect(file !== null, `${label}: Save produced a download`);
    if (file) {
      expect(file.name.endsWith(ex.ext), `${label}: named ${file.name}`);
      expect(ex.magic(file.bytes), `${label}: the bytes are a real ${ex.ext} (${file.bytes.length} bytes, starts ${JSON.stringify(file.bytes.subarray(0, 12).toString("latin1"))})`);
      const saved = `${dir}/${file.name.replace(/[^\w.-]/g, "_")}`;
      writeFileSync(saved, file.bytes);
      const note = await resultText(page);
      expect(/Downloaded /.test(note ?? ""), `${label}: the panel says where the file went`);
      if (ex.reimport) {
        await tidy(page);
        // A different schedule in front, so a re-import that silently did nothing cannot pass.
        await page.evaluate(() => {
          const st = globalThis.__sqStore.getState();
          const col = st.sheet.columns[0].id;
          st.setSheet({ ...st.sheet, rows: st.sheet.rows.map((r) => ({ ...r, cells: { ...r.cells, [col]: "placeholder" } })) });
        });
        const chooser = page.waitForEvent("filechooser", { timeout: 5000 }).catch(() => null);
        await menu(page, ...ex.reimport);
        const fc = await chooser;
        expect(fc !== null, `${label}: the importer opened a file picker`);
        if (fc) {
          await fc.setFiles(saved);
          await page.waitForTimeout(1500);
          const back = await page.evaluate(() => {
            const st = globalThis.__sqStore.getState();
            const col = st.sheet.columns.find((c) => c.system === "name")?.id ?? st.sheet.columns[0].id;
            return st.sheet.rows.map((r) => String(r.cells[col] ?? ""));
          });
          const missing = names.filter((n) => !back.includes(n));
          expect(missing.length === 0, `${label}: re-imported, every task name came back${missing.length ? ` — missing ${missing.join(", ")}` : ""}`);
          const imp = (await resultText(page)) ?? "";
          expect(imp.length > 0, `${label}: the import shows its own report (${JSON.stringify(imp.split("\n").slice(0, 2).join(" "))})`);
          await shot(`reimport-${ex.path.at(-1)}`.replace(/[^\w.-]/g, "_"));
        }
      }
    }
    const newErr = errors.slice(errAt);
    expect(newErr.length === 0, `${label}: no console errors${newErr.length ? ` — ${newErr.join(" / ")}` : ""}`);
    await tidy(page);
  }

  // ── The panel exports ───────────────────────────────────────────────────────────────────────
  for (const ex of PANEL_EXPORTS) {
    const label = `${ex.panel} panel ▸ ${ex.button}`;
    await restore(page);
    await tidy(page);
    const errAt = errors.length;
    await page.locator(`[role="toolbar"][aria-label="Panels"] [data-panel="${ex.panel}"]`).click();
    const box = page.locator('[role="toolbar"][aria-label="Panels"] + .ui-scaled');
    const btn = box.getByRole("button", { name: ex.button, exact: true });
    expect((await btn.count()) === 1, `${label}: the button is on the panel`);
    if (await btn.count()) {
      const dl = page.waitForEvent("download", { timeout: 30000 }).catch(() => null);
      await btn.click();
      const file = await dl;
      expect(file !== null, `${label}: it produced a download`);
      if (file) {
        const path = await file.path().catch(() => null);
        const { readFileSync } = await import("node:fs");
        const bytes = path ? readFileSync(path) : Buffer.alloc(0);
        expect(file.suggestedFilename().endsWith(ex.ext), `${label}: named ${file.suggestedFilename()}`);
        expect(ex.magic(bytes), `${label}: the bytes are a real ${ex.ext} (${bytes.length} bytes, starts ${JSON.stringify(bytes.subarray(0, 12).toString("latin1"))})`);
        const savedAt = `${dir}/${file.suggestedFilename().replace(/[^\w.-]/g, "_")}`;
        writeFileSync(savedAt, bytes);
        if (ex.wallCaption) await ex.wallCaption(savedAt, expect);
        await page.waitForFunction(() => /Downloaded /.test(document.querySelector('[role="toolbar"][aria-label="Panels"] + .ui-scaled [role="status"]')?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
        const status = await box.locator('[role="status"]').innerText().catch(() => "");
        expect(/Downloaded /.test(status), `${label}: the panel says where the file went (${JSON.stringify(status)})`);
      }
      await shot(`panel-export-${ex.ext.slice(1)}`);
    }
    const newErr = errors.slice(errAt);
    expect(newErr.length === 0, `${label}: no console errors${newErr.length ? ` — ${newErr.join(" / ")}` : ""}`);
    await tidy(page);
  }
  console.log(`exports kept in ${dir}`);
};
