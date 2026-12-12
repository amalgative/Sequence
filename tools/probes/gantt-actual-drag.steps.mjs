/**
 * PROBE — dragging a STARTED or FINISHED bar moves its ACTUAL dates (decided 2026-10-03: edit the
 * actual start). Before, the drag wrote a Start No Earlier Than the engine ignored, because actual
 * dates win — the cell changed and the bar did not.
 *
 *   PORT=1494 npx vite --config <a config whose fs.allow reaches the real node_modules> &   # see sweep-lib.mjs
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/gantt-actual-drag.steps.mjs --port 1494
 *   lsof -ti:1494 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example (no data date, so actuals are stated as of TODAY; Excavate planned
 * 01-05→01-09, Blinding 01-12→13):
 *   1. Schedule ▸ Mark complete on Excavate → actuals 01-05 / 01-09. Drag its bar 2 days EARLIER →
 *      ghost mid-drag, no dialog; release writes BOTH actuals two days earlier (01-03 / 01-07), no
 *      constraint; the notice says "Actual start moved to …" with Undo; Undo restores the sheet.
 *   2. Blinding started (actual start 01-12): drag 2 days later → actual start 01-14, no constraint.
 *   3. With a data date of 01-15: drag Blinding 10 days later → the ghost stops AT 01-15 and the
 *      notice says why ("that is the data date").
 *   4. The started row's FINISH edge still changes the duration and writes no actual finish.
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt` (`boxes`, `ghosts`, `pxPerDay`). LOOK AT THE SHOTS.
 */
import { openWorkedExample, menu } from "./sweep-lib.mjs";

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
    return { excavate: id("Excavate"), blinding: id("Blinding"), rebar: id("Rebar and formwork") };
  });

  const g = () =>
    page.evaluate(() => {
      const G = globalThis.__sqGantt;
      const r = G.canvas.current.getBoundingClientRect();
      const boxes = Object.fromEntries([...G.boxes.current].map(([k, b]) => [k, { x: b.x, width: b.width, y: b.y, height: b.height }]));
      const ghosts = Object.fromEntries([...G.ghosts.current].map(([k, v]) => [k, v]));
      return { left: r.left, top: r.top, px: G.pxPerDay, boxes, ghosts };
    });
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const sheetJson = () => page.evaluate(() => JSON.stringify(globalThis.__sqStore.getState().sheet));
  const cells = (id) => page.evaluate((i) => {
    const s = globalThis.__sqStore.getState();
    const c = (k) => s.sheet.columns.find((x) => x.system === k)?.id;
    const row = s.sheet.rows.find((r) => r.id === i);
    const v = (k) => String(row.cells[c(k)] ?? "");
    return { as: v("actualStart"), af: v("actualFinish"), constraint: v("constraint"), date: v("constraintDate"), duration: v("duration") };
  }, id);
  const task = (id) => page.evaluate((i) => { const t = globalThis.__sqStore.getState().derived.tasks.get(i); return { start: t.start, finish: t.finish, status: t.status }; }, id);
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { tone: await n.getAttribute("data-transient-notice"), text: await n.innerText(), undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  /** Press on a bar point, move by `days` in steps, and return the mid-drag state (still held). */
  const hold = async (id, days, where = "middle") => {
    const s = await g();
    const b = s.boxes[id];
    const sx = s.left + (where === "finish" ? b.x + b.width - 2 : b.x + b.width / 2);
    const sy = s.top + b.y + b.height / 2;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(sx + (days * s.px * i) / 6, sy);
      await frames(1);
    }
    await frames(3);
    return { before: s, mid: await g() };
  };
  const release = async () => {
    await page.mouse.up();
    await frames(4);
  };

  // A working zoom: the view toolbar's + until a day is wide enough to drag by.
  for (let i = 0; i < 12 && (await g()).px < 20; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  await frames(3);
  expect((await g()).px >= 20, `zoomed to a draggable scale (${(await g()).px.toFixed(1)} px/day)`);

  // ── 1. Finished: Schedule ▸ Mark complete, then drag 2 days earlier ───────────────────────────
  await page.evaluate((i) => { const st = globalThis.__sqStore.getState(); st.select(i, st.sheet.columns[0].id); }, ids.excavate);
  await menu(page, "Schedule", "Mark complete");
  await frames(4);
  await page.keyboard.press("Escape");
  const marked = await cells(ids.excavate);
  console.log("marked complete:", JSON.stringify(marked));
  expect(marked.as === "2026-01-05" && marked.af === "2026-01-09", `Mark complete wrote the actuals (${marked.as} / ${marked.af})`);
  expect((await task(ids.excavate)).status === "complete", "Excavate is finished");
  const finishedSheet = await sheetJson();
  const pastBefore = await page.evaluate(() => globalThis.__sqStore.getState().past.length);

  let { before: s0, mid } = await hold(ids.excavate, -2);
  const gx = mid.ghosts[ids.excavate];
  expect(gx && gx.to.x < gx.from.x - s0.px * 1.5, `mid-drag Excavate's ghost sits two days earlier (from ${gx?.from.x.toFixed(1)} to ${gx?.to.x.toFixed(1)})`);
  expect((await cells(ids.excavate)).as === "2026-01-05", "nothing is written while the drag is held");
  await shot("finished-drag-mid-ghost");
  await release();
  let c = await cells(ids.excavate);
  console.log("finished after drag:", JSON.stringify(c));
  expect(c.as === "2026-01-03" && c.af === "2026-01-07", `BOTH actuals moved two days earlier (${c.as} / ${c.af})`);
  expect(c.constraint === "" && c.date === "", `and no constraint was written (${c.constraint} ${c.date})`);
  const t = await task(ids.excavate);
  expect(t.start === "2026-01-03" && t.finish === "2026-01-07", `the bar is drawn from the new actuals (${t.start}→${t.finish})`);
  expect((await page.evaluate(() => globalThis.__sqStore.getState().past.length)) === pastBefore + 1, "one undo step");
  let n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(n && n.undo === 1 && n.text.startsWith("Excavate: Actual start moved to 2026-01-03, actual finish to 2026-01-07."), `the notice says so, with Undo (${n?.text})`);
  expect(n && !/§|spec\.md|ROADMAP/.test(n.text), "no doc reference in the notice");
  await shot("finished-drag-notice");
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(3);
  expect((await sheetJson()) === finishedSheet, "Undo restored both actuals exactly");
  await shot("finished-drag-undone");

  // ── 2. Started: Blinding with an actual start, dragged 2 days later ───────────────────────────
  await page.evaluate((i) => {
    const st = globalThis.__sqStore.getState();
    st.setCell(i, st.sheet.columns.find((x) => x.system === "actualStart").id, "2026-01-12");
  }, ids.blinding);
  await frames(3);
  expect((await task(ids.blinding)).status === "inProgress", "Blinding is started");
  ({ mid } = await hold(ids.blinding, 2));
  expect(mid.ghosts[ids.blinding] && mid.ghosts[ids.blinding].to.x > mid.ghosts[ids.blinding].from.x, "mid-drag Blinding's ghost sits later");
  await shot("started-drag-mid-ghost");
  await release();
  c = await cells(ids.blinding);
  expect(c.as === "2026-01-14" && c.af === "" && c.constraint === "", `the actual start moved to 2026-01-14, nothing else (${JSON.stringify(c)})`);
  expect((await task(ids.blinding)).start === "2026-01-14", "and the bar moved with it");
  n = await notice();
  expect(n && n.undo === 1 && n.text.startsWith("Blinding: Actual start moved to 2026-01-14."), `notice: ${n?.text}`);
  await shot("started-drag-notice");
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(3);
  expect((await cells(ids.blinding)).as === "2026-01-12", "Undo put the actual start back");

  // ── 3. The data date stops it ─────────────────────────────────────────────────────────────────
  await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    st.setSheet({ ...st.sheet, schedule: { ...st.sheet.schedule, dataDate: "2026-01-15" } });
  });
  await frames(4);
  let held;
  ({ before: s0, mid: held } = await hold(ids.blinding, 10));
  const gb = held.ghosts[ids.blinding];
  const dataDateX = s0.boxes[ids.blinding].x + 3 * s0.px; // 01-12 + 3 days
  expect(gb && Math.abs(gb.to.x - dataDateX) < 1, `the ghost stops AT the data date, not at the pointer (ghost x ${gb?.to.x.toFixed(1)}, data date ${dataDateX.toFixed(1)})`);
  await shot("started-drag-data-date-limit-mid");
  await release();
  c = await cells(ids.blinding);
  expect(c.as === "2026-01-15", `released past it, the actual start is the data date (${c.as})`);
  n = await notice();
  console.log("limit notice:", JSON.stringify(n));
  expect(n && n.tone === "refusal" && n.undo === 1 && n.text.startsWith("The actual start can't be later than 2026-01-15 — that is the data date"), `the notice says why, with Undo (${n?.text})`);
  await shot("started-drag-data-date-limit-notice");
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(3);

  // ── 4. The started row's FINISH edge still changes duration — never an actual finish ──────────
  ({ mid } = await hold(ids.blinding, 2, "finish"));
  await shot("started-finish-edge-mid");
  await release();
  c = await cells(ids.blinding);
  expect(c.duration === "4d" && c.af === "" && c.as === "2026-01-12", `finish edge: duration 4d, no actual finish (${JSON.stringify(c)})`);
  n = await notice();
  expect(n && /Blinding: duration 4d/.test(n.text), `notice: ${n?.text}`);

  expect(dialogs.length === 0, `no dialog at any point (${dialogs.join(" | ")})`);
};
