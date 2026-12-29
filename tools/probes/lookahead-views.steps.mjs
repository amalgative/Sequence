/**
 * PROBE — the look-ahead, fleshed out (2026-10-03): presets, a labelled custom length, a window
 * that starts from the data date / today / next Monday and steps a week either way, "Show in Gantt"
 * and "Show in Calendar" with an exact Exit (button and Esc), a row clicked in the panel selected in
 * the schedule, the wall print (PDF), and the settings surviving a real save and reopen.
 *
 * And the four rough edges after it (2026-10-03): the data-date line visible over the progress
 * line in both themes (read off the canvas), group headings for a plain TEXT grouping column in
 * look-ahead mode (and not in the normal view), and opening the Worked example / File ▸ New with
 * the mode on leaving it — banner gone, export message gone. The fourth, the printed label, is a
 * geometry test (`output/plot.test.ts`); render the saved wall print to look at it.
 *
 *   PORT=1488 npm run dev &      # any free port — from a WORKTREE, see sweep-lib.mjs on the wasm
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/lookahead-views.steps.mjs --port 1488
 *   lsof -ti:1488 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example: no data date (so the window rolls from the project start, 2026-01-05), the
 * chain Excavate (01-05→01-09) → Blinding (01-12→13) → Rebar and formwork (01-14→21) → Pour slab
 * (01-22) → Cure (01-23→29) → Strip formwork (01-30→02-02) → Substructure complete (02-03), nothing
 * progressed.
 *
 * ⚠ The Gantt is a CANVAS: what is drawn is read through `__sqGantt.boxes` (the geometry the Gantt
 * itself hit-tests with) and the screenshots, never through `innerText`. LOOK AT THE SHOTS.
 * ⚠ The saved `.amsq` and the PDF land in `$PROBE_OUT` (default: the system temp directory).
 */
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWorkedExample, menu } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const outDir = process.env.PROBE_OUT ?? tmpdir();
  await openWorkedExample(page);
  // ⚠ openWorkedExample stubs the pickers to CANCEL; this probe wants the real web fallbacks
  // (a download to save, a file input to open), which are what Firefox and Safari use.
  await page.evaluate(() => {
    delete globalThis.showSaveFilePicker;
    delete globalThis.showOpenFilePicker;
  });

  const st = (fn) => page.evaluate(fn);
  const header = () => page.locator("[data-lookahead-window]").innerText();
  const ids = () =>
    st(() => {
      const s = globalThis.__sqStore.getState();
      const id = (n) => s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
      return { excavate: id("Excavate"), blinding: id("Blinding"), rebar: id("Rebar and formwork"), strip: id("Strip formwork") };
    });
  const row = await ids();

  // ── the panel ───────────────────────────────────────────────────────────────
  await menu(page, "Schedule", "Look-ahead…");
  await page.waitForTimeout(600);
  expect((await page.locator("body").innerText()).includes("LOOK-AHEAD · WHAT GETS BUILT NEXT"), "the Look-ahead panel opened");
  for (const label of ["Window length", "Custom length", "Starts from", "Group by", "See it full size", "Wall print size"]) {
    expect((await page.locator("label", { hasText: label }).count()) > 0, `the "${label}" control is labelled`);
  }
  const presets = await page.locator("[data-preset]").evaluateAll((bs) => bs.map((b) => Number(b.getAttribute("data-preset"))));
  expect(JSON.stringify(presets) === "[1,2,3,4,6,8,12]", `presets 1, 2, 3, 4, 6, 8, 12 weeks (found ${presets})`);
  expect((await header()).includes("3 weeks · 2026-01-05 → 2026-01-25"), "opens on 3 weeks from the data date");
  expect((await header()).includes("Anchored to the project start (2026-01-05) — no data date is set"), "the header names the anchor");
  await shot("panel-default");

  // ── presets change the window ───────────────────────────────────────────────
  await page.locator('[data-preset="6"]').click();
  await page.waitForTimeout(250);
  expect((await header()).includes("6 weeks · 2026-01-05 → 2026-02-15"), "6 weeks → to 02-15");
  await page.locator('[data-preset="1"]').click();
  await page.waitForTimeout(250);
  expect((await header()).includes("1 week · 2026-01-05 → 2026-01-11"), "1 week → to 01-11");
  const oneWeekRows = await page.locator("[data-lookahead-row]").count();
  expect(oneWeekRows === 1, `one week holds only Excavate (found ${oneWeekRows} rows)`);

  const chooseSelect = async (selector, label) => {
    await page.locator(selector).click();
    await page.locator(".uisel-popup [role='option']").filter({ hasText: label }).first().click();
  };

  // ── custom, in days ─────────────────────────────────────────────────────────
  await page.locator("#la-custom").fill("10");
  await chooseSelect('[aria-label="Custom length unit"]', /^days$/);
  await page.locator("#la-custom").blur();
  await page.waitForTimeout(250);
  expect((await header()).includes("10 days · 2026-01-05 → 2026-01-14"), `custom 10 days (${(await header()).split("\n")[0]})`);
  await page.locator("#la-custom").fill("0");
  await page.waitForTimeout(150);
  expect((await page.locator("body").innerText()).includes("A whole number of days, from 1 to 366."), "a zero length is refused out loud");
  expect((await header()).includes("10 days"), "and the refused value did not change the window");
  await page.locator("#la-custom").blur();
  await shot("panel-custom-days");

  // ── step forward and back ───────────────────────────────────────────────────
  await page.locator('[data-preset="1"]').click();
  await page.getByRole("button", { name: "Week later ›" }).first().click();
  await page.waitForTimeout(250);
  expect((await header()).includes("1 week · 2026-01-12 → 2026-01-18"), "a week later");
  expect((await header()).includes("stepped 1 week later"), "the header says the window was stepped");
  const predecessorShown = (await page.locator("body").innerText()).includes("Not started — holding up Blinding");
  expect(predecessorShown, "stepped, Excavate is pulled in as what holds Blinding up");
  await shot("panel-stepped");
  await page.getByRole("button", { name: "‹ Week earlier" }).first().click();
  await page.waitForTimeout(250);
  expect((await header()).includes("1 week · 2026-01-05 → 2026-01-11") && !(await header()).includes("stepped"), "and back");

  // ── start choices ───────────────────────────────────────────────────────────
  const today = await st(() => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  });
  await chooseSelect("#la-start", /^Today$/i);
  await page.waitForTimeout(250);
  expect((await header()).includes(`Anchored to today (${today})`), `starts today (${today})`);
  await chooseSelect("#la-start", /^Next Monday$/i);
  await page.waitForTimeout(250);
  const nm = await header();
  expect(/Anchored to next Monday \(\d{4}-\d{2}-\d{2}\)/.test(nm), "starts next Monday");
  const monday = nm.match(/next Monday \((\d{4}-\d{2}-\d{2})\)/)?.[1];
  expect(monday && new Date(`${monday}T00:00:00Z`).getUTCDay() === 1 && monday > today, `next Monday is a Monday after today (${monday})`);
  await chooseSelect("#la-start", /data date/i);
  await page.locator('[data-preset="3"]').click();
  await page.waitForTimeout(250);

  // ── Show in Gantt ───────────────────────────────────────────────────────────
  const before = await st(() => {
    const s = globalThis.__sqStore.getState();
    const g = globalThis.__sqGantt;
    const b = g.boxes.current.get(s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === "Blinding").id);
    return { gridRows: document.querySelectorAll('[role="row"][aria-rowindex]').length, blindingWidth: b?.width, bars: g.boxes.current.size };
  });
  await page.getByRole("button", { name: "Show in Gantt" }).click();
  await page.waitForTimeout(900);
  const banner = page.locator("[data-lookahead-banner]");
  expect((await banner.count()) === 1, "a banner on the view");
  const bannerText = (await banner.first().innerText()).replace(/\s+/g, " ");
  expect(bannerText.includes("Look-ahead · 3 weeks from 2026-01-05"), `the banner reads "${bannerText.slice(0, 60)}…"`);
  expect(bannerText.includes("Exit"), "with an Exit");
  const lens = await st(() => {
    const s = globalThis.__sqStore.getState();
    const g = globalThis.__sqGantt;
    const timeline = document.querySelector('[data-surface="timeline"]');
    const name = (id) => s.sheet.rows.find((r) => r.id === id)?.cells[s.sheet.columns[0].id];
    const blinding = s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === "Blinding").id;
    return {
      gridNames: [...document.querySelectorAll('[role="row"][aria-rowindex]')].map((r) => r.innerText.split("\n").find((t) => t.trim().length > 1)),
      gridRows: document.querySelectorAll('[role="row"][aria-rowindex]').length,
      bars: [...g.boxes.current.keys()].map(name),
      blindingWidth: g.boxes.current.get(blinding)?.width,
      paneWidth: timeline?.clientWidth ?? 0,
    };
  });
  expect(lens.bars.length === 5 && !lens.bars.includes("Strip formwork") && !lens.bars.includes("Substructure"), `only the look-ahead's bars are drawn (${lens.bars.join(", ")})`);
  expect(lens.gridRows < before.gridRows, `the grid follows: ${lens.gridRows} rows, was ${before.gridRows}`);
  // Fitted: the window plus a day either side (23 days) fills the timeline, so a 2-day bar is 2/23 of it.
  const expected = (2 * lens.paneWidth) / 23;
  expect(Math.abs(lens.blindingWidth - expected) < expected * 0.15, `the timescale is fitted to the window (Blinding ${Math.round(lens.blindingWidth)}px, expected ≈${Math.round(expected)}px of ${lens.paneWidth})`);
  expect(lens.blindingWidth > before.blindingWidth, "and zoomed in from where it was");
  await shot("gantt-lookahead");

  // ── Exit restores ───────────────────────────────────────────────────────────
  await banner.getByRole("button", { name: "Exit" }).click();
  await page.waitForTimeout(700);
  const after = await st(() => {
    const s = globalThis.__sqStore.getState();
    const g = globalThis.__sqGantt;
    const b = g.boxes.current.get(s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === "Blinding").id);
    return { gridRows: document.querySelectorAll('[role="row"][aria-rowindex]').length, blindingWidth: b?.width, bars: g.boxes.current.size, showing: s.view.lookAhead.showing };
  });
  expect((await banner.count()) === 0, "Exit removes the banner");
  expect(after.gridRows === before.gridRows && after.bars === before.bars, `every row is back (${after.gridRows} rows, ${after.bars} bars)`);
  expect(Math.abs(after.blindingWidth - before.blindingWidth) < 0.5, `the zoom is back exactly (${after.blindingWidth} vs ${before.blindingWidth})`);
  await shot("gantt-exited");

  // ── Esc leaves it too ───────────────────────────────────────────────────────
  await page.getByRole("button", { name: "Show in Gantt" }).click();
  await page.waitForTimeout(600);
  // ⚠ A DATA row's cell (aria-rowindex 2 is the first line under the header) — clicking the header
  // row would sort by Task name, which is a different thing entirely.
  await page.locator('[role="row"][aria-rowindex="2"] [role="gridcell"]').first().click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  expect((await banner.count()) === 0, "Esc in the grid leaves the look-ahead");
  expect((await page.locator('[role="row"][aria-rowindex]').count()) === before.gridRows, "and every row is back");

  // ── a predecessor, distinguishable ─────────────────────────────────────────
  await page.locator('[data-preset="1"]').click();
  await page.getByRole("button", { name: "Week later ›" }).first().click();
  await page.getByRole("button", { name: "Show in Gantt" }).click();
  await page.waitForTimeout(800);
  const pred = await st(() => {
    const rows = [...document.querySelectorAll('[role="row"][aria-rowindex]')];
    const ex = rows.find((r) => r.innerText.includes("Excavate"));
    return { marked: !!ex?.querySelector('[role="rowheader"][title*="holding up"]'), rows: rows.length };
  });
  expect(pred.marked, "the pulled-in predecessor is marked in the grid");
  await shot("gantt-predecessor-ring");
  await banner.getByRole("button", { name: "Exit" }).click();
  await page.locator('[data-preset="3"]').click();
  await page.getByRole("button", { name: "Back to the data date" }).click().catch(() => {});
  await page.waitForTimeout(300);

  // ── Show in Calendar ────────────────────────────────────────────────────────
  const calOpenBefore = await page.locator('button[aria-pressed][aria-label], button:has-text("Agenda")').count();
  await page.getByRole("button", { name: "Show in Calendar" }).click();
  await page.waitForTimeout(900);
  const calText = await page.locator("body").innerText();
  expect(calText.includes("2026-01-05 → 2026-01-25"), "the calendar opens on the window's span");
  const calWeeks = await page.locator("[data-day]").count();
  expect(calWeeks === 21, `three whole weeks of days (found ${calWeeks})`);
  await shot("calendar-lookahead");
  await page.locator("[data-lookahead-banner]").first().getByRole("button", { name: "Exit" }).click();
  await page.waitForTimeout(700);
  expect((await page.locator("[data-lookahead-banner]").count()) === 0, "Exit leaves the calendar look-ahead");
  const calOpenAfter = await page.locator('button:has-text("Agenda")').count();
  expect(calOpenAfter === 0 || calOpenBefore > 0, "the calendar the look-ahead opened is closed again");
  await shot("calendar-exited");

  // ── a row clicked in the panel is selected in the schedule ─────────────────
  await page.locator(`[data-lookahead-row="${row.rebar}"]`).click();
  await page.waitForTimeout(500);
  const sel = await st(() => globalThis.__sqStore.getState().selection.rowId);
  expect(sel === row.rebar, "clicking Rebar in the panel selects it");
  const gridSel = await page.locator('[role="row"][aria-selected="true"]').innerText().catch(() => "");
  expect(gridSel.includes("Rebar and formwork"), "and the grid shows it selected");
  await shot("row-selected");

  // ── with a real data date: the line is on the look-ahead's Gantt ───────────
  // Set as `schedule.setDataDate` sets it once accepted. Unstarted work moves to it, so Excavate now
  // starts on the 12th and the window rolls from there.
  await st(() => {
    const s = globalThis.__sqStore.getState();
    s.setSheet({ ...s.sheet, schedule: { ...s.sheet.schedule, dataDate: "2026-01-12" } });
  });
  await page.getByRole("button", { name: "Show in Gantt" }).click();
  await page.waitForTimeout(800);
  const dd = (await page.locator("[data-lookahead-banner]").first().innerText()).replace(/\s+/g, " ");
  expect(dd.includes("3 weeks from 2026-01-12") && dd.includes("anchored to the data date (2026-01-12)"), `anchored to the real data date (${dd.slice(0, 90)}…)`);
  await shot("gantt-data-date");

  // ── the data-date line is VISIBLE, over the progress line (2026-10-03) ─────────────────
  // Nothing is progressed, so every row is on plan and §4.7's progress line runs straight down the
  // data date — the case where it used to cover the data-date line completely. Read the canvas
  // down the data date's column: the danger colour must be there, in dashes.
  const dataDateColumn = () =>
    st(() => {
      const s = globalThis.__sqStore.getState();
      const g = globalThis.__sqGantt;
      // Excavate was moved to the data date, so its bar's left edge IS the data date's x.
      const ex = s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === "Excavate").id;
      const box = g.boxes.current.get(ex);
      // ⚠ `g.canvas` is the CONTENT box (bars are measured against it); the body CANVAS is the
      // viewport-sized one over it. Go through client coordinates to find the pixel column.
      const content = g.canvas.current.getBoundingClientRect();
      const clientX = content.left + box.x;
      const canvas = [...document.querySelectorAll('[data-surface="timeline"] canvas')].find((c) => {
        const r = c.getBoundingClientRect();
        return r.left <= clientX && clientX <= r.right && r.height > 100;
      });
      const rect = canvas.getBoundingClientRect();
      const k = canvas.width / rect.width;
      const danger = getComputedStyle(document.documentElement).getPropertyValue("--danger").trim();
      const want = [1, 3, 5].map((i) => parseInt(danger.slice(i, i + 2), 16));
      const x0 = Math.round((clientX - rect.left) * k) - 3;
      const data = canvas.getContext("2d").getImageData(x0, 0, 7, canvas.height).data;
      let hit = 0;
      for (let y = 0; y < canvas.height; y++) {
        let any = false;
        for (let dx = 0; dx < 7; dx++) {
          const i = (y * 7 + dx) * 4;
          if (want.every((v, c) => Math.abs(data[i + c] - v) < 40)) any = true;
        }
        if (any) hit++;
      }
      return { fraction: hit / canvas.height, danger, x: box.x };
    });
  const darkLine = await dataDateColumn();
  expect(darkLine.fraction > 0.35, `dark theme: the data-date line shows in ${darkLine.danger} down ${Math.round(darkLine.fraction * 100)}% of its column (x=${Math.round(darkLine.x)})`);
  await page.getByRole("combobox", { name: "Theme preset" }).click();
  await page.getByRole("option", { name: "Light" }).click();
  await page.waitForTimeout(600);
  const lightLine = await dataDateColumn();
  expect(lightLine.danger.toLowerCase() !== darkLine.danger.toLowerCase(), `control: the light theme's danger colour differs (${lightLine.danger})`);
  expect(lightLine.fraction > 0.35, `light theme: the data-date line shows in ${lightLine.danger} down ${Math.round(lightLine.fraction * 100)}% of its column`);
  await shot("gantt-data-date-light");
  await page.getByRole("combobox", { name: "Theme preset" }).click();
  await page.getByRole("option", { name: "Dark" }).click();
  await page.waitForTimeout(400);
  await page.locator("[data-lookahead-banner]").first().getByRole("button", { name: "Exit" }).click();
  await page.waitForTimeout(400);

  // ── grouped by a plain TEXT column: headings in the main view too (2026-10-03) ─────────
  const areaId = await st(() => {
    const s = globalThis.__sqStore.getState();
    const id = s.addColumn("Area", "text");
    const name = (n) => s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
    for (const [n, area] of [["Excavate", "Zone A"], ["Blinding", "Zone A"], ["Rebar and formwork", "Zone B"], ["Pour slab", "Zone B"]]) {
      globalThis.__sqStore.getState().setCell(name(n), id, area);
    }
    return id;
  });
  await chooseSelect("#la-group", /^Area$/);
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Show in Gantt" }).click();
  await page.waitForTimeout(900);
  const headings = await page.locator('[role="row"] [aria-expanded]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  expect(headings.some((h) => h.endsWith("Zone A")) && headings.some((h) => h.endsWith("Zone B")), `the grid draws Area headings in look-ahead mode (${headings.join(" | ")})`);
  const panelGroups = await page.locator("body").innerText();
  expect(panelGroups.includes("Zone A") && panelGroups.includes("Zone B"), "and the panel groups by it too");
  await shot("gantt-lookahead-grouped-by-text");
  await page.locator("[data-lookahead-banner]").first().getByRole("button", { name: "Exit" }).click();
  await page.waitForTimeout(400);
  // ⚠ By label: a summary row's own twisty carries `aria-expanded` too.
  const plainHeadings = (await page.locator('[role="row"] [aria-expanded]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).filter((h) => /Zone [AB]$/.test(h ?? ""));
  expect(plainHeadings.length === 0, `control: the normal view is not grouped by the text column (${plainHeadings.join(" | ")})`);
  await chooseSelect("#la-group", /^No grouping$/);
  await page.waitForTimeout(200);

  // ── the wall print ──────────────────────────────────────────────────────────
  const [pdf] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    page.getByRole("button", { name: "Export wall print (PDF)…" }).click(),
  ]);
  const pdfPath = join(outDir, "probe-lookahead-wall.pdf");
  await pdf.saveAs(pdfPath);
  const pdfBytes = readFileSync(pdfPath);
  expect(pdfBytes.subarray(0, 5).toString() === "%PDF-", `the wall print is a PDF (${pdfBytes.length} bytes at ${pdfPath}, ${pdf.suggestedFilename()})`);
  await page.waitForTimeout(300);
  expect((await page.locator("body").innerText()).includes(`Downloaded ${pdf.suggestedFilename()}.`), "the panel says where it went");

  // ── replacing the schedule leaves the mode, and the export message goes (2026-10-03) ───
  const modeState = () => st(() => ({ showing: globalThis.__sqStore.getState().view.lookAhead.showing, epoch: globalThis.__sqStore.getState().documentEpoch }));
  await page.getByRole("button", { name: "Show in Gantt" }).click();
  await page.waitForTimeout(700);
  expect((await page.locator("[data-lookahead-banner]").count()) === 1, "control: in look-ahead mode before opening the Worked example");
  // The Worked example, through the command palette — the start screen's door, reached from a document.
  await page.keyboard.press("Control+Shift+P");
  await page.getByPlaceholder("Run a command…").fill("worked example");
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(900);
  const afterDemo = await modeState();
  expect(afterDemo.showing === null, "opening the Worked example left look-ahead mode");
  expect((await page.locator("[data-lookahead-banner]").count()) === 0, "and the banner is gone");
  const bodyAfterDemo = await page.locator("body").innerText();
  expect(!bodyAfterDemo.includes(`Downloaded ${pdf.suggestedFilename()}.`), "and the panel no longer reports the OLD schedule's export");
  const gridAfterDemo = await page.locator('[role="row"][aria-rowindex]').count();
  expect(gridAfterDemo === before.gridRows, `every row of the Worked example is shown (${gridAfterDemo})`);
  await shot("replaced-worked-example");

  await page.getByRole("button", { name: "Show in Gantt" }).click();
  await page.waitForTimeout(700);
  expect((await page.locator("[data-lookahead-banner]").count()) === 1, "control: in look-ahead mode before File ▸ New");
  // ⚠ File ▸ New… opens the New schedule chooser (templates, 2026-10-03); Blank is its first choice.
  await menu(page, "File", "New…");
  await page.getByRole("button", { name: /^(Discard changes and create|Create)$/ }).click();
  await page.waitForTimeout(800);
  const afterNew = await modeState();
  expect(afterNew.showing === null && afterNew.epoch > afterDemo.epoch, "File ▸ New left look-ahead mode");
  expect((await page.locator("[data-lookahead-banner]").count()) === 0, "and the banner is gone");
  await shot("replaced-new");

  // Back onto the Worked example for the rest of the probe.
  await page.keyboard.press("Control+Shift+P");
  await page.getByPlaceholder("Run a command…").fill("worked example");
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(900);
  if ((await page.locator("[data-lookahead-window]").count()) === 0) await menu(page, "Schedule", "Look-ahead…").catch(() => {});
  await page.waitForTimeout(500);

  // ── remembered with the schedule: a real save and reopen ───────────────────
  await page.locator('[data-preset="2"]').click();
  await chooseSelect("#la-start", /^Next Monday$/i);
  await page.getByLabel("Show what is holding it up").uncheck().catch(async () => {
    await page.locator("label", { hasText: "Show what is holding it up" }).locator("input").uncheck();
  });
  await chooseSelect("#la-print", /^A0\b/i);
  await page.waitForTimeout(250);
  const saved = await st(() => globalThis.__sqStore.getState().sheet.lookAhead);
  const [amsq] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    st(() => globalThis.__sqStore.getState().saveAs()),
  ]);
  const amsqPath = join(outDir, "probe-lookahead.amsq");
  await amsq.saveAs(amsqPath);
  expect(readFileSync(amsqPath).subarray(0, 15).toString() === "SQLite format 3", `saved a real .amsq (${amsqPath})`);
  // Change the settings in memory WITHOUT saving, then reopen: what comes back must be the file's.
  await st(() => {
    const s = globalThis.__sqStore.getState();
    s.setLookAheadSettings({ length: 12, start: "dataDate", includePredecessors: true, printSize: "a3" });
    globalThis.__sqStore.setState({ dirty: false });
  });
  const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10000 }), st(() => void globalThis.__sqStore.getState().openFile())]);
  await chooser.setFiles(amsqPath);
  await page.waitForTimeout(1200);
  const reopened = await st(() => globalThis.__sqStore.getState().sheet.lookAhead);
  expect(JSON.stringify(reopened) === JSON.stringify(saved), `the settings came back from the file: ${JSON.stringify(reopened)}`);
  await menu(page, "Schedule", "Look-ahead…").catch(() => {});
  await page.waitForTimeout(600);
  const h = await header().catch(() => "");
  expect(h.includes("2 weeks") && h.includes("next Monday"), `the reopened panel opens on the remembered window (${h.split("\n").slice(0, 2).join(" / ")})`);
  await shot("reopened-remembered");
};
