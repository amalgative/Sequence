/**
 * PROBE — "Why is this date?" names each pause that moved a split task's finish (2026-10-18).
 *
 *   PORT=1498 npx vite --port 1498 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/why-pauses.steps.mjs --port 1498 --shots /tmp/why-pauses
 *   lsof -ti:1498 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example (Cure is 7ed, Fri 01-23 → Thu 01-29):
 *   0. Control: Cure selected, Schedule ▸ Why is this date? (`schedule.explain`) opens the details —
 *      the Why section has NO "Paused" line.
 *   1. Right-click Cure's bar on Mon 01-26 ▸ Split task here → the Why section reads
 *      "After 3 days of work (to 2026-01-25) it stops for 1 calendar day and resumes on 2026-01-27
 *      — that moves the finish 1 calendar day later." and the date line reads 2026-01-23 → 2026-01-30.
 *      (That `schedule.explain` returns the SAME sentence is `conductor/explainPausesAction.test.ts`'s.)
 *   2. The details' Lengthen pause 1, twice → the sentence follows: 3 calendar days, resumes 2026-01-29.
 *   3. Right-click the bar on 01-30 ▸ Split task here → one sentence each and a "Together…" line.
 *   4. Right-click the bar ▸ Remove all splits → the line is gone again.
 *
 * ⚠⚠ Driven through the menus and the panel, NOT by `import("/src/conductor/actions.ts")` + dispatch.
 * After any Vite hot update the app holds actions.ts as `actions.ts?t=…`, so a bare import is a SECOND
 * instance; its dev-only guard (`HOT_REEXECUTION`) sees the actions already registered and calls
 * `location.reload()`, and with the sheet dirty the unsaved-work guard raises a `beforeunload` dialog.
 * See `resource-calendars.steps.mjs`. `__sqStore` and `__sqGantt` are the app's own instances, so
 * reading them (and selecting a row through the store) is safe.
 *
 * ⚠ The Gantt is a CANVAS: bar geometry from `__sqGantt`. LOOK AT THE SHOTS: the sentence must sit
 * inside the Why section, under the float lines.
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    await d.dismiss();
  });
  await openWorkedExample(page);
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const cure = await page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    return s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === "Cure")?.id;
  });
  const splits = () =>
    page.evaluate((i) => {
      const s = globalThis.__sqStore.getState();
      const c = s.sheet.columns.find((x) => x.system === "splits").id;
      return String(s.sheet.rows.find((r) => r.id === i).cells[c] ?? "");
    }, cure);
  const g = () =>
    page.evaluate((id) => {
      const G = globalThis.__sqGantt;
      const r = G.canvas.current.getBoundingClientRect();
      const b = G.boxes.current.get(id);
      return { left: r.left, top: r.top, px: G.pxPerDay, box: b ? { x: b.x, y: b.y, height: b.height } : null };
    }, cure);
  /** Right-click Cure's bar `days` calendar days after its start (Fri 01-23) and choose `label`. */
  const barMenu = async (days, label) => {
    const s = await g();
    await page.mouse.click(s.left + s.box.x + days * s.px, s.top + s.box.y + s.box.height / 2, { button: "right" });
    await page.waitForSelector('[role="menu"]', { timeout: 3000 });
    const item = page.locator('[role="menu"] [role="menuitem"]', { hasText: label }).first();
    const found = (await item.count()) > 0;
    expect(found, `the bar menu offers ${label}`);
    if (found) await item.click();
    else await page.keyboard.press("Escape");
    await frames(6);
  };
  const whyLines = async () => {
    const lines = page.locator("[data-why-pause]");
    const n = await lines.count();
    const out = [];
    for (let i = 0; i < n; i++) out.push((await lines.nth(i).innerText()).trim());
    return out;
  };

  for (let i = 0; i < 12 && (await g()).px < 20; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  await frames(3);
  expect((await g()).px >= 20, `zoomed so a day is a target (${(await g()).px.toFixed(1)} px/day)`);

  await page.evaluate((i) => { const st = globalThis.__sqStore.getState(); st.select(i, st.sheet.columns[0].id); }, cure);
  await page.keyboard.press("Escape");
  await page.getByRole("menubar").getByRole("menuitem", { name: "Schedule", exact: true }).click();
  await page.locator('[role="menu"] [role="menuitem"]', { hasText: "Why is this date?" }).first().click();
  await frames(6);
  expect((await page.getByText("Why is this date?").count()) > 0, "Schedule ▸ Why is this date? put the Why section on screen");

  // ── 0. Control ──────────────────────────────────────────────────────────────────────────────
  expect((await page.locator("[data-why-pauses]").count()) === 0, "control: no Paused line on a task that runs straight through");
  await shot("why-no-pause");

  // ── 1. One pause — the bar menu ─────────────────────────────────────────────────────────────
  await barMenu(3.5, "Split task here");
  expect((await splits()) === "1ed after 3ed", `Cure split on Mon 01-26 (${await splits()})`);
  let lines = await whyLines();
  console.log("why, one pause:", JSON.stringify(lines));
  const one = "After 3 days of work (to 2026-01-25) it stops for 1 calendar day and resumes on 2026-01-27 — that moves the finish 1 calendar day later.";
  expect(lines.length === 1 && lines[0] === one, `the Why section names the pause (${lines.join(" | ")})`);
  expect((await page.getByText("2026-01-23 → 2026-01-30").count()) > 0, "the date line shows the finish the pause moved");
  expect(lines.every((l) => !/§|spec\.md|ROADMAP/.test(l)), "plain words, no document reference");
  const label = page.locator("[data-why-pauses]").first();
  if (await label.count()) await label.scrollIntoViewIfNeeded();
  await frames(2);
  await shot("why-one-pause");

  // ── 2. Longer — the details' + button ───────────────────────────────────────────────────────
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Lengthen pause 1" }).click();
    await frames(4);
  }
  expect((await splits()) === "3ed after 3ed", `the pause is three days (${await splits()})`);
  lines = await whyLines();
  console.log("why, longer:", JSON.stringify(lines));
  expect(lines.length === 1 && /stops for 3 calendar days and resumes on 2026-01-29 — that moves the finish 3 calendar days later\.$/.test(lines[0]), `the sentence follows the edit (${lines.join(" | ")})`);
  await shot("why-longer-pause");

  // ── 3. Two pauses — the bar menu again ──────────────────────────────────────────────────────
  // Cure now runs 01-23..01-25 and 01-29..02-01; Fri 01-30 is seven calendar days in.
  await barMenu(7.5, "Split task here");
  expect((await page.locator("[data-row-split]").count()) === 2, `a second pause (${await splits()})`);
  lines = await whyLines();
  console.log("why, two pauses:", JSON.stringify(lines));
  expect(lines.length === 3 && /^Together the pauses put the finish \d+ calendar days later than the work alone would\.$/.test(lines[2]), `one line each and a total (${lines.join(" | ")})`);
  await shot("why-two-pauses");

  // ── 4. Removed — the bar menu, on a piece rather than a gap ─────────────────────────────────
  await barMenu(1.5, "Remove all splits");
  expect((await splits()) === "", `every pause removed (${JSON.stringify(await splits())})`);
  expect((await page.locator("[data-why-pauses]").count()) === 0, "the Paused line is gone with the pauses");
  await shot("why-pauses-removed");
  expect(dialogs.length === 0, `no browser dialog (${dialogs.join(" | ")})`);
};
