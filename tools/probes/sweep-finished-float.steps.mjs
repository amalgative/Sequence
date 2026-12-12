/**
 * PROBE — the pre-release drive-the-app sweep, part 4a: a FINISHED task's float is blank, end to end.
 *
 *   PORT=1481 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/sweep-finished-float.steps.mjs --port 1481
 *
 * Ruled 2026-10-02: blank, as the established schedulers show it. What a unit test of the engine cannot say, and this
 * does, in the real page — Excavate given an Actual finish:
 *   1. the grid's Total float cell for Excavate is EMPTY, while Blinding's (not finished) shows a
 *      number — the control that makes "empty" mean something;
 *   2. the Row detail for Excavate shows no float figure (and never the word "null");
 *   3. File ▸ Export ▸ CSV… writes an empty Total float for Excavate and a number for Blinding;
 *   4. File ▸ Export ▸ Spreadsheet… likewise, read out of the workbook's own sheet XML.
 */
import { inflateRawSync } from "node:zlib";
import { openWorkedExample, resultText, saveFromResult, tidy, collectErrors, menu } from "./sweep-lib.mjs";

/** The entries of a ZIP, by name — enough of the format to read an .xlsx back. */
function unzip(buf) {
  const out = {};
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    out[name] = (method === 8 ? inflateRawSync(data) : data).toString("utf8");
    p += 46 + nameLen + extra + comment;
  }
  return out;
}


export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await openWorkedExample(page);

  /** The grid's text in column `header` on the row whose first data cell reads `name`. */
  const gridCell = (name, header) =>
    page.evaluate(({ name, header }) => {
      const heads = [...document.querySelectorAll('[role="columnheader"]')];
      const h = heads.find((x) => x.textContent.trim().startsWith(header));
      if (!h) return { error: `no ${header} column` };
      const col = h.getAttribute("aria-colindex");
      const row = [...document.querySelectorAll('[role="row"]')].find((r) =>
        [...r.querySelectorAll('[role="gridcell"]')].some((c) => c.textContent.trim() === name),
      );
      if (!row) return { error: `no row ${name}` };
      const cell = row.querySelector(`[role="gridcell"][aria-colindex="${col}"]`);
      return { text: cell ? cell.textContent.trim() : null };
    }, { name, header });

  const before = await gridCell("Excavate", "Total float");
  expect(before.text === "0", `before: Excavate's Total float reads ${JSON.stringify(before)}`);

  /*
   * Mark Excavate finished. ⚠ NOT by typing into % Complete: the grid treats that column as the
   * engine's (read-only — see the sweep's design questions), and the bar's progress handle cannot be
   * grabbed at 0%. A finished task is one with an Actual finish, so Actual start and Actual finish
   * (hidden columns) are written through the app's own store, exactly as typing them would.
   */
  await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const col = (system) => st.sheet.columns.find((c) => c.system === system).id;
    const row = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === "Excavate").id;
    st.setCell(row, col("actualStart"), "2026-01-05");
    globalThis.__sqStore.getState().setCell(row, col("actualFinish"), "2026-01-09");
  });
  await page.waitForTimeout(500);
  const cell = page.locator('[role="row"]').filter({ has: page.locator('[role="gridcell"]', { hasText: /^Excavate$/ }) }).locator('[role="gridcell"]').first();
  const status = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const nameCol = st.sheet.columns[0].id;
    const row = st.sheet.rows.find((r) => r.cells[nameCol] === "Excavate");
    const t = st.derived.tasks.get(row.id);
    return { status: t?.status, totalFloat: t?.totalFloat, freeFloat: t?.freeFloat };
  });
  expect(status.status === "complete", `an Actual finish finished Excavate: ${JSON.stringify(status)}`);
  expect(status.totalFloat === null && status.freeFloat === null, "the engine's float is null for it");

  const after = await gridCell("Excavate", "Total float");
  const control = await gridCell("Blinding", "Total float");
  expect(after.text === "", `grid: Excavate's Total float is blank (${JSON.stringify(after)})`);
  expect(/^-?\d/.test(control.text ?? ""), `grid control: Blinding's Total float still shows a number (${JSON.stringify(control)})`);
  await shot("grid-finished");

  // Row detail — the field row whose label reads exactly "Total float"; its value is the next div.
  const detailIcon = page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="detail"]');
  const tabs = await page.evaluate(() => [...document.querySelectorAll(".dv-default-tab")].map((t) => t.textContent.trim()));
  if (!tabs.includes("Detail")) await detailIcon.click();
  await page.waitForTimeout(300);
  const detailField = (rowName, field) =>
    page.evaluate(({ rowName, field }) => {
      const st = globalThis.__sqStore.getState();
      const row = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === rowName);
      st.select(row.id, st.sheet.columns[0].id);
      return new Promise((done) => setTimeout(() => {
        const label = [...document.querySelectorAll("div")].find((d) => d.firstChild?.nodeType === 3 && d.firstChild.textContent === field && d.nextElementSibling);
        done(label ? label.nextElementSibling.textContent.trim() : null);
      }, 300));
    }, { rowName, field });
  const detEx = await detailField("Excavate", "Total float");
  const detFree = await detailField("Excavate", "Free float");
  const detBl = await detailField("Blinding", "Total float");
  expect(detEx === "—", `row detail: Excavate's Total float is the no-value dash (${JSON.stringify(detEx)})`);
  expect(detFree === "—", `row detail: Excavate's Free float is the no-value dash (${JSON.stringify(detFree)})`);
  expect(/^-?\d/.test(detBl ?? ""), `row detail control: Blinding's Total float is a number (${JSON.stringify(detBl)})`);
  await detailField("Excavate", "Total float");
  await shot("row-detail-finished");

  // Schedule ▸ Why is this date? on the finished row: never "null".
  await menu(page, "Schedule", "Why is this date?");
  await page.waitForTimeout(800);
  const why = (await resultText(page)) ?? (await page.locator("body").innerText());
  expect(!/\bnull\b|NaN|undefined/.test(why), "Why is this date? prints no null / NaN / undefined");
  // ⚠ It opens in the Row detail (checked above), so this asserts only that nothing reads "null".
  await shot("why-finished");
  await tidy(page);

  // CSV.
  await menu(page, "File", "Export", "CSV…");
  await page.waitForTimeout(800);
  const csv = await saveFromResult(page);
  expect(csv !== null, "CSV downloaded");
  if (csv) {
    const lines = csv.bytes.toString("utf8").split(/\r?\n/).map((l) => l.split(/","/).map((c) => c.replace(/^"|"$/g, "")));
    const at = lines[0].indexOf("Total float");
    const ex = lines.find((l) => l.includes("Excavate"));
    const bl = lines.find((l) => l.includes("Blinding"));
    expect(at >= 0 && ex?.[at] === "", `CSV: Excavate's Total float is empty (${JSON.stringify(ex?.[at])})`);
    expect(/^-?\d/.test(bl?.[at] ?? ""), `CSV control: Blinding's is a number (${JSON.stringify(bl?.[at])})`);
  }
  await tidy(page);

  // XLSX.
  await menu(page, "File", "Export", "Spreadsheet…");
  await page.waitForTimeout(800);
  const xl = await saveFromResult(page);
  expect(xl !== null, "XLSX downloaded");
  if (xl) {
    const z = unzip(xl.bytes);
    const shared = [...(z["xl/sharedStrings.xml"] ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));
    const sheet = z["xl/worksheets/sheet1.xml"] ?? "";
    const rows = [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((m) =>
      Object.fromEntries([...m[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
        const v = /<v>([\s\S]*?)<\/v>/.exec(c[3] ?? "")?.[1] ?? /<t[^>]*>([\s\S]*?)<\/t>/.exec(c[3] ?? "")?.[1] ?? "";
        return [c[1], /t="s"/.test(c[2]) ? shared[Number(v)] : v];
      })),
    );
    const header = rows.find((r) => Object.values(r).includes("Total float"));
    const colOf = header ? Object.entries(header).find(([, v]) => v === "Total float")?.[0] : undefined;
    const ex = rows.find((r) => Object.values(r).includes("Excavate"));
    const bl = rows.find((r) => Object.values(r).includes("Blinding"));
    expect(colOf !== undefined, `XLSX has a Total float column (${colOf})`);
    expect((ex?.[colOf] ?? "") === "", `XLSX: Excavate's Total float is empty (${JSON.stringify(ex?.[colOf])})`);
    expect(/^-?\d/.test(bl?.[colOf] ?? ""), `XLSX control: Blinding's is a number (${JSON.stringify(bl?.[colOf])})`);
  }
  expect((await resultText(page)) !== null, "the export result is on screen");
  expect(errors.length === 0, `no console errors${errors.length ? `: ${errors.join(" / ")}` : ""}`);
};
