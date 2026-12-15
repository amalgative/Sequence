/**
 * PROBE — splitting a task: pause and resume (2026-10-07).
 *
 *   PORT=1497 npx vite --port 1497 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/gantt-split.steps.mjs --port 1497 --shots /tmp/gantt-split
 *   lsof -ti:1497 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example (Cure is 7ed, Fri 01-23 → Thu 01-29; Strip formwork follows on Fri 01-30):
 *   1. Right-click Cure's bar on its 4th day (Mon 01-26) ▸ Split task here → the Splits cell reads
 *      "1ed after 3ed", the bar is drawn in two pieces (Fri–Sun, Tue–Fri) joined across the gap,
 *      Cure finishes Fri 01-30 and Strip formwork moves to Mon 02-02; a notice with Undo.
 *   2. Drag the SECOND piece two days later → while held, Cure's ghost is longer, nothing written;
 *      release → "3ed after 3ed" (Cure ends Sun 02-01, so Strip stays Mon 02-02), ONE undo step, a
 *      notice with Undo; Undo puts the one-day pause back exactly. Then four days later → ghosts for
 *      Strip formwork and the milestone while held; release → "5ed after 3ed", Strip on Wed 02-04.
 *   3. The details panel lists the pause with − / + / Remove.
 *   4. Right-click the GAP ▸ Remove split → the cell is empty, the bar is whole, Strip is back
 *      on Fri 01-30.
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt` (`boxes`, `ghosts`, `pieces`, `pxPerDay`).
 * LOOK AT THE SHOTS.
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    await d.dismiss();
  });
  await openWorkedExample(page);
  const ids = await page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    const id = (n) => s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
    return { cure: id("Cure"), strip: id("Strip formwork"), done: id("Substructure complete") };
  });
  const g = () =>
    page.evaluate(() => {
      const G = globalThis.__sqGantt;
      const r = G.canvas.current.getBoundingClientRect();
      const boxes = Object.fromEntries([...G.boxes.current].map(([k, b]) => [k, { x: b.x, width: b.width, y: b.y, height: b.height }]));
      const ghosts = Object.fromEntries([...G.ghosts.current].map(([k, v]) => [k, v]));
      const pieces = Object.fromEntries([...G.pieces.current].map(([k, v]) => [k, v]));
      return { left: r.left, top: r.top, px: G.pxPerDay, boxes, ghosts, pieces };
    });
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const sheetJson = () => page.evaluate(() => JSON.stringify(globalThis.__sqStore.getState().sheet));
  const past = () => page.evaluate(() => globalThis.__sqStore.getState().past.length);
  const splits = (id) => page.evaluate((i) => {
    const s = globalThis.__sqStore.getState();
    const c = s.sheet.columns.find((x) => x.system === "splits").id;
    return String(s.sheet.rows.find((r) => r.id === i).cells[c] ?? "");
  }, id);
  const task = (id) => page.evaluate((i) => { const t = globalThis.__sqStore.getState().derived.tasks.get(i); return { start: t.start, finish: t.finish, pieces: (t.segments ?? []).map((s) => `${s.start}..${s.finish}`) }; }, id);
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { tone: await n.getAttribute("data-transient-notice"), text: (await n.innerText()).split("\n")[0], undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  const choose = async (label) => {
    await page.locator('[role="menu"] [role="menuitem"]', { hasText: label }).first().click();
    await frames(4);
  };

  for (let i = 0; i < 12 && (await g()).px < 20; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  await frames(3);
  expect((await g()).px >= 20, `zoomed to a draggable scale (${(await g()).px.toFixed(1)} px/day)`);
  expect(JSON.stringify(await task(ids.cure)) === JSON.stringify({ start: "2026-01-23", finish: "2026-01-29", pieces: [] }), "control: Cure 01-23 → 01-29, whole");

  // ── 1. Right-click Cure on its 4th day ▸ Split task here ─────────────────────────────────────
  let s = await g();
  let b = s.boxes[ids.cure];
  await page.mouse.click(s.left + b.x + 3.5 * s.px, s.top + b.y + b.height / 2, { button: "right" });
  await page.waitForSelector('[role="menu"]', { timeout: 3000 });
  await shot("menu-split-task-here");
  await choose("Split task here");
  expect((await splits(ids.cure)) === "1ed after 3ed", `the Splits cell reads "1ed after 3ed" (${await splits(ids.cure)})`);
  let cure = await task(ids.cure);
  console.log("after split:", JSON.stringify(cure));
  expect(cure.finish === "2026-01-30" && cure.pieces.join() === "2026-01-23..2026-01-25,2026-01-27..2026-01-30", "Cure in two pieces, finishing a day later");
  expect((await task(ids.strip)).start === "2026-02-02", "Strip formwork follows to Mon 02-02");
  let n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(n && n.undo === 1 && n.text.startsWith("Cure: split — a 1-calendar-day pause after 3 days of work."), `notice with Undo (${n?.text})`);
  expect(n && !/§|spec\.md|ROADMAP/.test(n.text), "no doc reference in the notice");
  s = await g();
  expect(s.pieces[ids.cure]?.length === 2, "the Gantt drew two pieces");
  await shot("split-drawn");

  // ── 2. Drag the second piece two days later ─────────────────────────────────────────────────
  const oneDay = await sheetJson();
  const pastBefore = await past();
  const p2 = s.pieces[ids.cure][1];
  b = s.boxes[ids.cure];
  const sx = s.left + p2.x + p2.width / 2;
  const sy = s.top + b.y + b.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(sx + (2.1 * s.px * i) / 6, sy);
    await frames(1);
  }
  await frames(3);
  const mid = await g();
  expect(!!mid.ghosts[ids.cure] && mid.ghosts[ids.cure].to.width > mid.ghosts[ids.cure].from.width, `mid-drag Cure's ghost is longer (${JSON.stringify(mid.ghosts[ids.cure])})`);
  expect((await splits(ids.cure)) === "1ed after 3ed", "nothing written while held");
  await shot("drag-second-piece-mid");
  await page.mouse.up();
  await frames(4);
  expect((await splits(ids.cure)) === "3ed after 3ed", `the pause is now three days (${await splits(ids.cure)})`);
  cure = await task(ids.cure);
  expect(cure.finish === "2026-02-01", `Cure finishes Sun 02-01 (${cure.finish})`);
  expect((await task(ids.strip)).start === "2026-02-02", `Strip formwork still Mon 02-02 — Sat/Sun finish (${(await task(ids.strip)).start})`);
  expect((await past()) === pastBefore + 1, "one undo step");
  n = await notice();
  console.log("drag notice:", JSON.stringify(n));
  expect(n && n.undo === 1 && /now 3 days/.test(n.text), `notice: ${n?.text}`);
  await shot("drag-second-piece-done");
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(4);
  expect((await sheetJson()) === oneDay, "Undo put the one-day pause back exactly");

  // Further: four days later moves Strip formwork.
  s = await g();
  const p2b = s.pieces[ids.cure][1];
  await page.mouse.move(s.left + p2b.x + p2b.width / 2, sy);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(s.left + p2b.x + p2b.width / 2 + (4.1 * s.px * i) / 6, sy);
    await frames(1);
  }
  await frames(3);
  const mid4 = await g();
  expect(!!mid4.ghosts[ids.strip] && !!mid4.ghosts[ids.done], `mid-drag ghosts for Strip formwork and the milestone (${Object.keys(mid4.ghosts).length} ghosts)`);
  await shot("drag-four-days-mid");
  await page.mouse.up();
  await frames(4);
  expect((await splits(ids.cure)) === "5ed after 3ed", `a 5-day pause (${await splits(ids.cure)})`);
  expect((await task(ids.strip)).start === "2026-02-04", `Strip formwork follows to Wed 02-04 (${(await task(ids.strip)).start})`);
  await shot("drag-four-days-successors-moved");
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(4);
  expect((await sheetJson()) === oneDay, "Undo again");

  // ── 3. The details panel lists the pause ────────────────────────────────────────────────────
  await page.evaluate((i) => { const st = globalThis.__sqStore.getState(); st.select(i, st.sheet.columns[0].id); }, ids.cure);
  await page.keyboard.press("Escape");
  /*
   * ⚠⚠ Opened from the rail, NOT by `import("/src/conductor/actions.ts")` + dispatch: after any Vite
   * hot update a bare import is a SECOND actions.ts, whose dev-only guard reloads the page — and with
   * the sheet dirty the unsaved-work guard raises a `beforeunload` dialog. See
   * `resource-calendars.steps.mjs`. Row detail is docked by default and follows the selection, so the
   * rail is pressed only if the pause list is not already showing; ⚠ the icon TOGGLES and may first
   * bring a background tab forward, hence up to two presses.
   */
  const pauseRow = page.locator("[data-row-split='0']");
  for (let i = 0; i < 2 && (await pauseRow.count()) === 0; i++) {
    await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="detail"]').click();
    await frames(6);
  }
  const openDetails = (await pauseRow.count()) > 0;
  const shown = (await pauseRow.count()) ? await pauseRow.first().innerText() : "";
  console.log("details pause:", JSON.stringify(shown), "opened:", openDetails);
  expect(/A 1-calendar-day pause after 3 days of work/.test(shown) && /resumes 2026-01-27/.test(shown), `the details list the pause (${shown})`);
  if (await pauseRow.count()) await pauseRow.first().scrollIntoViewIfNeeded();
  await frames(2);
  await shot("details-pauses");

  // ── 4. Right-click the GAP ▸ Remove split ───────────────────────────────────────────────────
  s = await g();
  const [a1, a2] = s.pieces[ids.cure];
  b = s.boxes[ids.cure];
  await page.mouse.click(s.left + (a1.x + a1.width + a2.x) / 2, s.top + b.y + b.height / 2, { button: "right" });
  await page.waitForSelector('[role="menu"]', { timeout: 3000 });
  await shot("menu-remove-split");
  await choose("Remove split");
  expect((await splits(ids.cure)) === "", "the Splits cell is empty");
  cure = await task(ids.cure);
  expect(cure.finish === "2026-01-29" && cure.pieces.length === 0, `Cure is whole again (${JSON.stringify(cure)})`);
  expect((await task(ids.strip)).start === "2026-01-30", "Strip formwork is back on Fri 01-30");
  await shot("split-removed");
  expect(dialogs.length === 0, `no browser dialog (${dialogs.join(" | ")})`);
};
