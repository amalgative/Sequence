/**
 * PROBE — the defects the pre-0.6.4 drive-the-app sweep found, each re-driven in the real page.
 *
 *   PORT=1481 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/sweep-fixes.steps.mjs --port 1481
 *
 * Each block is one defect, asserted the way a tester meets it:
 *   1. Schedule ▸ Scenarios ▸ New scenario… / Compare with live / Merge back… opened a raw validation
 *      dump ("Invalid params for schedule.scenario.new …"); they now open the Scenarios panel.
 *   2. Report ▸ Duplicate template… did the same; it now asks for a name and copies the template in use.
 *   3. Schedule ▸ Calculate ▸ Manually said "use Schedule ▸ Calculate" — the submenu just used; it now
 *      names Schedule ▸ Recalculate (F9).
 *   4. File ▸ Print / plot… ignored Esc; Esc now closes it (and a selected annotation takes one Esc first).
 *   5. Help ▸ Keyboard shortcuts printed "app && !editing"; it now says where in words.
 *   6. The Cost panel's "Add code" was enabled with nothing typed and did nothing; it is greyed until a
 *      code is typed, and then adds it.
 *   7. The Notifications panel named "Tools ▸ Connect"; the item is "Connect to the room".
 *   8. (1b) The Scenarios panel's note read "Sharing and commenting on oneneeds comments" outside a
 *      dev build — a section reference at a line end ate the space.
 *   9. Schedule ▸ Constraints ▸ Start no earlier than… (and five more) answered "Constraint set:
 *      startNoEarlierThan 2026-01-12." — the engine's identifier; it now says it in words.
 *
 * And from the final sweep before the 0.6.4 cut (2026-10-06):
 *  10. Insert ▸ Column… on a schedule just opened (no cell clicked yet) was refused with "No column …
 *      on this sheet" — the selection still pointed into the schedule it replaced.
 *  11. The bar menu's Link to…: after Esc ended the pick, its "Click the bar that should follow …"
 *      stayed up for eight seconds over nothing.
 *  12. The toolbar's Today on a programme the timeline does not reach today on did nothing and said
 *      nothing; it says why.
 *  13. In a 1024×700 window with a rail panel open, the view toolbar ran off the right edge (the
 *      Resource load switch outside the window); it wraps.
 *  14. The light theme's warning text (look-ahead constraint notes and others) was pale amber on
 *      white, 1.85:1; it is a dark amber now.
 * (The wall print's "Page 1 of 1" and the clipped day/month header labels are canvas and PDF text,
 * which a page cannot read back — `conductor/lookAheadPrint.test.ts` and
 * `render/gantt/timescale.test.ts` hold them; the screenshots show them.)
 */
import { openWorkedExample, restore, resultText, tidy, collectErrors, menu } from "./sweep-lib.mjs";

const railOpen = (page) => page.evaluate(() => globalThis.__sqWorkspace.getState().workspace.rail.open);
async function closeRail(page) {
  const open = await railOpen(page);
  if (open) await page.locator(`[role="toolbar"][aria-label="Panels"] [data-panel="${open}"]`).click();
}

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  let answer = null;
  page.on("dialog", (d) => (d.type() === "prompt" && answer !== null ? d.accept(answer) : d.type() === "confirm" ? d.accept() : d.dismiss()));
  await openWorkedExample(page);

  // 1 — the Scenarios submenu.
  for (const label of ["New scenario…", "Compare with live", "Merge back…"]) {
    await closeRail(page);
    await menu(page, "Schedule", "Scenarios", label);
    await page.waitForTimeout(500);
    const text = (await resultText(page)) ?? "";
    expect(!/Invalid params|invalid_type/.test(text), `Scenarios ▸ ${label}: no validation dump (${JSON.stringify(text.slice(0, 80))})`);
    expect((await railOpen(page)) === "scenarios", `Scenarios ▸ ${label}: the Scenarios panel is open`);
    if (label === "Merge back…") {
      await shot("scenarios-panel");
      // 1b — the panel's own note ran two words together outside a dev build ("on oneneeds comments").
      const note = await page.locator('[role="toolbar"][aria-label="Panels"] + .ui-scaled').innerText().catch(() => "");
      expect(/commenting on one needs comments/.test(note) && !/oneneeds/.test(note), `the Scenarios note reads "on one needs" (${JSON.stringify((note.match(/commenting on one.{0,20}/) ?? [""])[0])})`);
    }
    await tidy(page);
  }

  // 2 — Duplicate template….
  const before = await page.evaluate(() => globalThis.__sqOutput.getState().templates.map((t) => t.name));
  answer = "Sweep copy";
  await menu(page, "Report", "Duplicate template…");
  await page.waitForTimeout(500);
  answer = null;
  const dupText = (await resultText(page)) ?? "";
  const after = await page.evaluate(() => globalThis.__sqOutput.getState().templates.map((t) => t.name));
  expect(!/Invalid params|invalid_type/.test(dupText), `Duplicate template…: no validation dump (${JSON.stringify(dupText.slice(0, 80))})`);
  expect(after.length === before.length + 1 && after.includes("Sweep copy"), `Duplicate template… added "Sweep copy" (${before.length} → ${after.length})`);
  await shot("duplicate-template");
  await tidy(page);

  // 3 — the manual-calculation sentence.
  await menu(page, "Schedule", "Calculate", "Manually");
  await page.waitForTimeout(400);
  const calc = (await resultText(page)) ?? "";
  expect(/Schedule ▸ Recalculate/.test(calc) && !/Schedule ▸ Calculate\b/.test(calc), `Calculate ▸ Manually names Schedule ▸ Recalculate: ${JSON.stringify(calc.replace(/\s+/g, " ").slice(0, 160))}`);
  await tidy(page);
  await menu(page, "Schedule", "Calculate", "Automatically");
  await page.waitForTimeout(300);
  await tidy(page);

  // 4 — Esc closes Print / plot.
  const preview = page.locator('[role="dialog"][aria-label="Output preview"]');
  await menu(page, "File", "Print / plot…");
  await preview.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  expect((await preview.count()) === 1, "Print / plot… opened the preview");
  expect((await preview.getAttribute("aria-modal")) === "true", "the preview is aria-modal");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  expect((await preview.count()) === 0, "Esc closed the preview");
  // …and with a dock panel open behind it, Esc closes the PREVIEW, not that panel.
  await menu(page, "View", "Board");
  await page.waitForTimeout(400);
  const tabs = () => page.evaluate(() => [...document.querySelectorAll(".dv-default-tab")].map((t) => t.textContent.trim()).join("/"));
  const t0 = await tabs();
  await page.keyboard.press("Control+p");
  await preview.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  expect((await preview.count()) === 0 && (await tabs()) === t0, `Esc over the preview closed only the preview (dock ${t0} → ${await tabs()})`);
  await tidy(page);

  // 5 — Help ▸ Keyboard shortcuts in words.
  await menu(page, "Help", "Keyboard shortcuts");
  await page.waitForTimeout(400);
  const keysText = (await resultText(page)) ?? "";
  expect(keysText.length > 100, "the shortcuts table is on screen");
  expect(!/&&|\|\||!editing/.test(keysText), "no clause operators in the table");
  expect(/Anywhere, except while typing in a cell/.test(keysText) && /In the grid/.test(keysText), "it says where in words");
  await shot("shortcuts");
  await tidy(page);

  // 6 — Add code.
  await closeRail(page);
  await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="cost"]').click();
  const add = page.getByRole("button", { name: "Add code" });
  expect(await add.isDisabled(), "Add code is greyed with no code typed");
  await page.getByPlaceholder("Code, e.g. 01.100").fill("01.100");
  expect(!(await add.isDisabled()), "typing a code enables Add code");
  const n0 = await page.evaluate(() => globalThis.__sqCostCodes.getState().codes.length);
  await add.click();
  const n1 = await page.evaluate(() => globalThis.__sqCostCodes.getState().codes.length);
  expect(n1 === n0 + 1, `Add code added the code (${n0} → ${n1})`);
  await shot("cost-add-code");

  // 9 — a dated constraint answers in words, not "startNoEarlierThan".
  await closeRail(page);
  answer = "2026-01-12";
  await menu(page, "Schedule", "Constraints", "Start no earlier than…");
  await page.waitForTimeout(400);
  answer = null;
  const con = (await resultText(page)) ?? "";
  expect(/Constraint set: Start no earlier than 2026-01-12\./.test(con) && !/[a-z][A-Z]/.test(con), `Start no earlier than… answers in words: ${JSON.stringify(con.replace(/\s+/g, " ").slice(0, 120))}`);
  await tidy(page);

  // 7 — the Notifications panel's menu path.
  await closeRail(page);
  await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="notifications"]').click();
  await page.waitForTimeout(300);
  const notes = await page.locator('[role="toolbar"][aria-label="Panels"] + .ui-scaled').innerText();
  expect(/Tools ▸ Connect to the room/.test(notes), `the Notifications panel names Tools ▸ Connect to the room`);
  await closeRail(page);

  // ── The final sweep before 0.6.4 (2026-10-06) ────────────────────────────────────────────────
  // 10 — Insert ▸ Column… on a schedule JUST opened (no cell clicked) was refused: "No column … on
  //      this sheet" — the selection still pointed into the schedule it replaced.
  await page.keyboard.press("Control+Shift+P");
  await page.getByPlaceholder("Run a command…").fill("worked example");
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(900);
  const selOk = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    return st.sheet.columns.some((c) => c.id === st.selection.columnId) && st.sheet.rows.some((r) => r.id === st.selection.rowId);
  });
  expect(selOk, "opening the worked example again puts the selection on ITS cells");
  const cols0 = await page.evaluate(() => globalThis.__sqStore.getState().sheet.columns.length);
  await menu(page, "Insert", "Column…");
  await page.getByLabel("New column name").fill("Sweep status");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForTimeout(300);
  const added = await page.evaluate(() => globalThis.__sqStore.getState().sheet.columns.map((c) => c.name));
  expect(added.length === cols0 + 1 && added.includes("Sweep status"), `Insert ▸ Column… added the column (${cols0} → ${added.length})`);
  expect((await page.locator('[role="dialog"]', { hasText: "Add a column" }).count()) === 0, "and the dialog closed — no refusal");
  await tidy(page);
  await restore(page);

  // 11 — the bar menu's Link to…: Esc ends the pick AND its instruction.
  const barAt = (n) =>
    page.evaluate((name) => {
      const s = globalThis.__sqStore.getState();
      const id = s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === name)?.id;
      const G = globalThis.__sqGantt;
      const b = G.boxes.current.get(id);
      const r = G.canvas.current.getBoundingClientRect();
      return { x: r.left + b.x + b.width / 2, y: r.top + b.y + b.height / 2 };
    }, n);
  const cure = await barAt("Cure");
  await page.mouse.click(cure.x, cure.y, { button: "right" });
  await page.locator(".context-menu").waitFor({ state: "visible", timeout: 3000 });
  const entries = page.locator(".context-menu [role=menuitem]");
  await entries.nth(await entries.evaluateAll((els) => els.findIndex((e) => e.textContent.trim() === "Link to…"))).dispatchEvent("pointerdown");
  await page.waitForTimeout(300);
  const note0 = (await page.locator("[data-transient-notice]").innerText().catch(() => "")) ?? "";
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  expect(note0.startsWith("Click the bar that should follow Cure"), `Link to… says what to do (${JSON.stringify(note0.split("\n")[0])})`);
  expect((await page.locator("[data-transient-notice]").count()) === 0, "after Esc the instruction is gone too");
  await tidy(page);

  // 12 — Today, on a programme the timeline does not reach today on, says why.
  await page.locator('[role="toolbar"][aria-label="Toolbar"] button[aria-label="Today"]').click();
  await page.waitForTimeout(400);
  const today = (await resultText(page)) ?? "";
  expect(/Today \(\d{4}-\d{2}-\d{2}\) is (after the end|before the start) of this schedule's timeline/.test(today), `Today says why it cannot scroll (${JSON.stringify(today.replace(/\s+/g, " ").slice(0, 140))})`);
  await tidy(page);

  // 13 — 1024×700 with a rail panel open: the view toolbar wraps, nothing runs off the window.
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="lookahead"]').click();
  await page.waitForTimeout(400);
  const sw = await page.getByRole("switch", { name: "Resource load" }).boundingBox();
  expect(sw !== null && sw.x + sw.width <= 1024, `the Resource load switch is inside the window (right edge ${sw ? Math.round(sw.x + sw.width) : "none"})`);
  await shot("narrow-lookahead-toolbar");
  await closeRail(page);
  await page.setViewportSize({ width: 1600, height: 1000 });

  // 14 — the light theme's warning text is a readable amber, not the pale fallback.
  await page.getByLabel("Theme preset").click();
  await page.locator(".uisel-popup [role=option]", { hasText: /^Light$/ }).click();
  await page.waitForTimeout(300);
  const warn = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--warning").trim());
  expect(warn === "#8f5b00", `light theme --warning is the dark amber (${warn || "unset"})`);
  await page.getByLabel("Theme preset").click();
  await page.locator(".uisel-popup [role=option]", { hasText: /^Dark$/ }).click();
  await page.waitForTimeout(300);
  const warnDark = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--warning").trim());
  expect(warnDark === "#f5b301", `dark theme --warning keeps its amber (${warnDark || "unset"})`);

  expect(errors.length === 0, `no console errors${errors.length ? `: ${errors.join(" / ")}` : ""}`);
};
