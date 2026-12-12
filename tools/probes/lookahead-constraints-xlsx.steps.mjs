/**
 * PROBE — the look-ahead's constraint flags and its spreadsheet export, in the real page.
 *
 *   PORT=1488 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/lookahead-constraints-xlsx.steps.mjs --port 1488
 *   lsof -ti:1488 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example (a five-task chain, nothing progressed, resourcing off):
 *   1. Schedule ▸ Look-ahead… opens the panel, and each task after Excavate shows "⚑ Waiting on <the one
 *      before> to finish"; the counts line says how many rows carry constraints; the note at the bottom
 *      says open RFIs, submittals and permits are Record's and not flagged here.
 *   2. "Export as a spreadsheet…" DOWNLOADS an .xlsx (the web build's save), and the panel says so.
 *   3. Schedule ▸ Look-ahead as a spreadsheet… shows the result panel's Save button and the report's
 *      note on the flags.
 *
 * ⚠ The workbook is saved to `$PROBE_OUT` (default: the system temp directory) as
 * `probe-lookahead.xlsx`. This file runs under bare node and cannot import the app's TypeScript, so it
 * checks only that the download is a ZIP; read the cells back with the app's own importer
 * (`xlsxGrid` in `src/io/import/xlsx.ts`, under tsx) — the Constraints column is the last one.
 */
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default async ({ page, shot, expect }) => {
  const out = join(process.env.PROBE_OUT ?? tmpdir(), "probe-lookahead.xlsx");

  await page.waitForTimeout(1500);
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await page.getByRole("button", { name: /Worked example/ }).first().click();
  await page.waitForTimeout(1200);

  // 1 — the panel and its flags.
  await page.locator("text=Schedule").first().click();
  await page.waitForTimeout(300);
  expect((await page.locator("text=Look-ahead as a spreadsheet…").count()) > 0, "the Schedule menu offers the spreadsheet");
  await page.locator("text=Look-ahead…").first().click();
  await page.waitForTimeout(800);
  const body = await page.locator("body").innerText();
  expect(body.includes("LOOK-AHEAD · WHAT GETS BUILT NEXT"), "the Look-ahead panel opened");
  // Five tasks in the three-week window, and Excavate — first in the chain — waits on nothing.
  const flags = await page.locator("[data-flag]").count();
  expect(flags === 4, `four flags for five tasks (found ${flags})`);
  expect(body.includes("⚑ Waiting on Excavate to finish"), "Blinding waits on Excavate");
  expect(body.includes("⚑ Waiting on Blinding to finish"), "Rebar waits on Blinding");
  expect(/\d+ with constraints/.test(body), "the counts line names the flagged rows");
  expect(body.includes("Open RFIs, submittals, permits and document approvals are kept in"), "the panel says what it does not flag");
  await shot("panel-flags");

  // 2 — the panel's export.
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.getByRole("button", { name: "Export as a spreadsheet…" }).click(),
  ]);
  const name = dl.suggestedFilename();
  expect(name.endsWith(".xlsx"), `downloaded ${name}`);
  await dl.saveAs(out);
  const bytes = readFileSync(out);
  expect(bytes[0] === 0x50 && bytes[1] === 0x4b, `the download is a ZIP package (${bytes.length} bytes at ${out})`);
  await page.waitForTimeout(400);
  expect((await page.locator("body").innerText()).includes(`Downloaded ${name}.`), "the panel says where it went");
  await shot("panel-exported");

  // 3 — the menu path.
  await page.locator("text=Schedule").first().click();
  await page.waitForTimeout(300);
  await page.locator("text=Look-ahead as a spreadsheet…").first().click();
  await page.waitForTimeout(800);
  expect((await page.locator("button", { hasText: /^Save .*look-ahead.*\.xlsx…$/ }).count()) > 0, "a Save button for the workbook");
  expect((await page.locator("body").innerText()).includes("Constraint flags"), "the report's note on the flags is shown");
  await shot("menu-result");
};
