/**
 * PROBE — moving several bars at once (2026-10-06).
 *
 *   PORT=1496 npx vite --port 1496 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/gantt-multi-select.steps.mjs --port 1496 --shots /tmp/multi-select
 *   lsof -ti:1496 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example (Excavate → Blinding → Rebar and formwork → Pour slab → …, all unstarted):
 *   1. Click Excavate, Ctrl-click Rebar and formwork → both selected (rings on both bars, both rows
 *      washed in the grid). Drag REBAR 2 days later — it is downstream of Excavate, so only the group
 *      can move Excavate (dragging Excavate would carry Rebar by logic and prove nothing) → ghosts
 *      for BOTH while held, nothing written; release → both moved, ONE undo step, one notice "Moved
 *      2 tasks 2 days later." with Undo; Undo puts the sheet back exactly.
 *   2. A rubber band from empty space left of Blinding's bar to Pour slab's → Blinding, Rebar and
 *      Pour selected (and the grid shows them). Alt+Shift+→ → all three one day later, one step.
 *   3. Ctrl-click two bars, drag, press Esc while held → nothing written, no undo step.
 *   4. A band, Esc while held → the selection it started from is back.
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt` (`boxes`, `ghosts`, `pxPerDay`). LOOK AT THE SHOTS.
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
    return { excavate: id("Excavate"), blinding: id("Blinding"), rebar: id("Rebar and formwork"), pour: id("Pour slab"), cure: id("Cure") };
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
  const past = () => page.evaluate(() => globalThis.__sqStore.getState().past.length);
  const start = (id) => page.evaluate((i) => globalThis.__sqStore.getState().derived.tasks.get(i).start, id);
  /** The selected rows, as the app reads them — the range plus the picked set, in display order. */
  const selected = () =>
    page.evaluate(() => {
      const s = globalThis.__sqStore.getState();
      const order = s.sheet.rows.map((r) => r.id);
      const sel = s.selection;
      const set = new Set(sel.rows ?? []);
      if (sel.rowId) {
        const a = order.indexOf(sel.anchorRowId ?? sel.rowId);
        const b = order.indexOf(sel.rowId);
        if (a >= 0 && b >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) set.add(order[i]);
      }
      return order.filter((id) => set.has(id));
    });
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { tone: await n.getAttribute("data-transient-notice"), text: await n.innerText(), undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  const centre = async (id) => {
    const s = await g();
    const b = s.boxes[id];
    return { x: s.left + b.x + b.width / 2, y: s.top + b.y + b.height / 2 };
  };
  const click = async (id, modifiers = []) => {
    const c = await centre(id);
    for (const m of modifiers) await page.keyboard.down(m);
    await page.mouse.click(c.x, c.y);
    for (const m of modifiers) await page.keyboard.up(m);
    await frames(2);
  };
  /** Press on a bar, move by `days` in steps — still held. */
  const hold = async (id, days) => {
    const s = await g();
    const c = await centre(id);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(c.x + (days * s.px * i) / 6, c.y);
      await frames(1);
    }
    await frames(3);
    return { before: s, mid: await g() };
  };

  // A working zoom: the view toolbar's + until a day is wide enough to drag by.
  for (let i = 0; i < 12 && (await g()).px < 20; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  await frames(3);
  expect((await g()).px >= 20, `zoomed to a draggable scale (${(await g()).px.toFixed(1)} px/day)`);

  // ── 1. Click + Ctrl-click two bars, drag one: both move, one undo step ──────────────────────────
  await click(ids.excavate);
  await click(ids.rebar, ["Control"]);
  let sel = await selected();
  expect(sel.length === 2 && sel.includes(ids.excavate) && sel.includes(ids.rebar), `Ctrl-click: Excavate and Rebar both selected (${sel.length})`);
  await shot("1-two-selected");
  const original = await sheetJson();
  const pastBefore = await past();
  const startsBefore = { excavate: await start(ids.excavate), rebar: await start(ids.rebar) };
  const { before: s0, mid } = await hold(ids.rebar, 2);
  const ge = mid.ghosts[ids.excavate];
  const gr = mid.ghosts[ids.rebar];
  expect(ge && ge.to.x > ge.from.x + s0.px * 1.5, `mid-drag Excavate — UPSTREAM of the bar held, so moved only as one of the group — has a ghost ~2 days later (${ge?.from.x.toFixed(0)} → ${ge?.to.x.toFixed(0)})`);
  expect(gr && gr.to.x > gr.from.x + s0.px * 1.5, `mid-drag Rebar (the bar held) has its ghost ~2 days later (${gr?.from.x.toFixed(0)} → ${gr?.to.x.toFixed(0)})`);
  expect((await sheetJson()) === original, "nothing is written while the drag is held");
  await shot("1-group-drag-mid-ghosts");
  await page.mouse.up();
  await frames(4);
  const startsAfter = { excavate: await start(ids.excavate), rebar: await start(ids.rebar) };
  console.log("starts:", JSON.stringify(startsBefore), "→", JSON.stringify(startsAfter));
  expect(startsAfter.excavate !== startsBefore.excavate && startsAfter.rebar !== startsBefore.rebar, "both bars moved (Excavate is upstream of Rebar: only the group moves it)");
  expect((await past()) === pastBefore + 1, `ONE undo step (${(await past()) - pastBefore})`);
  let n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(n && n.undo === 1 && n.text.startsWith("Moved 2 tasks 2 days later.\n"), `one notice, with Undo (${n?.text})`);
  expect(n && !/§|spec\.md|ROADMAP/.test(n.text), "no doc reference in the notice");
  await shot("1-group-drag-notice");
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(3);
  expect((await sheetJson()) === original, "Undo restored BOTH rows exactly");
  await shot("1-group-drag-undone");

  // ── 2. Rubber band over three bars, then Alt+Shift+→ ────────────────────────────────────────────
  {
    const s = await g();
    const bl = s.boxes[ids.blinding];
    const po = s.boxes[ids.pour];
    const from = { x: s.left + bl.x - 20, y: s.top + bl.y + 2 };
    const to = { x: s.left + po.x + 6, y: s.top + po.y + po.height - 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
      await frames(1);
    }
    await frames(2);
    expect((await page.locator("[data-gantt-band]").count()) === 1, "the band is drawn while held");
    await shot("2-rubber-band-mid");
    await page.mouse.up();
    await frames(3);
    expect((await page.locator("[data-gantt-band]").count()) === 0, "and gone on release");
  }
  sel = await selected();
  expect(sel.length === 3 && [ids.blinding, ids.rebar, ids.pour].every((i) => sel.includes(i)), `the band selected Blinding, Rebar and Pour (${sel.length})`);
  await shot("2-band-selected");
  const focused = await page.evaluate(() => !!document.activeElement?.closest('[data-surface="timeline"]'));
  expect(focused, "the timeline holds focus after the band");
  const bandSheet = await sheetJson();
  const p2 = await past();
  const s2 = { blinding: await start(ids.blinding), rebar: await start(ids.rebar), pour: await start(ids.pour) };
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await frames(4);
  const s3 = { blinding: await start(ids.blinding), rebar: await start(ids.rebar), pour: await start(ids.pour) };
  console.log("nudge:", JSON.stringify(s2), "→", JSON.stringify(s3));
  expect(s3.blinding > s2.blinding && s3.rebar > s2.rebar && s3.pour > s2.pour, "Alt+Shift+→ moved all three later");
  expect((await past()) === p2 + 1, "one undo step for the three");
  n = await notice();
  console.log("nudge notice:", JSON.stringify(n));
  expect(n && n.undo === 1 && n.text.startsWith("Moved 3 tasks 1 day later.\n"), `notice: ${n?.text}`);
  await shot("2-nudge-all-three");
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(3);
  expect((await sheetJson()) === bandSheet, "Undo restored all three");

  // ── 3. Esc cancels a group drag mid-gesture ────────────────────────────────────────────────────
  await click(ids.excavate);
  await click(ids.cure, ["Control"]);
  const escSheet = await sheetJson();
  const p3 = await past();
  const held = await hold(ids.cure, 3);
  expect(Object.keys(held.mid.ghosts).length >= 2, `ghosts while held (${Object.keys(held.mid.ghosts).length})`);
  await page.keyboard.press("Escape");
  await frames(2);
  await shot("3-esc-cancelled");
  await page.mouse.up();
  await frames(3);
  expect((await sheetJson()) === escSheet && (await past()) === p3, "Esc: nothing written, no undo step");
  expect(Object.keys((await g()).ghosts).length === 0, "and no ghosts left on the canvas");
  sel = await selected();
  expect(sel.length === 2, `the selection survives the cancelled drag (${sel.length})`);

  // ── 4. Esc cancels a band, putting back the selection it started from ───────────────────────────
  {
    const before = await selected();
    const s = await g();
    const bl = s.boxes[ids.blinding];
    const from = { x: s.left + bl.x - 20, y: s.top + bl.y + 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 200, from.y + 60, { steps: 6 });
    await frames(2);
    const during = await selected();
    await page.keyboard.press("Escape");
    await frames(2);
    await page.mouse.up();
    await frames(2);
    const after = await selected();
    expect(JSON.stringify(during) !== JSON.stringify(before), "control: the band changed the selection while held");
    expect(JSON.stringify(after) === JSON.stringify(before), "Esc put back the selection the band started from");
    expect((await page.locator("[data-gantt-band]").count()) === 0, "and the band is gone");
  }

  // ── 5. A plain click on one of several selected bars picks that one ─────────────────────────────
  expect((await selected()).length === 2, "control: still two selected");
  await click(ids.cure);
  sel = await selected();
  expect(sel.length === 1 && sel[0] === ids.cure, `a plain click is one bar again (${sel.length})`);

  // ── 6. The grid is the same selection: Ctrl-click a cell adds its row, and the bars show it ─────────
  await page.getByText("Excavate", { exact: true }).first().click({ modifiers: ["Control"] });
  await frames(3);
  sel = await selected();
  expect(sel.length === 2 && sel.includes(ids.excavate) && sel.includes(ids.cure), `Ctrl-click in the grid added Excavate to Cure (${sel.length})`);
  await shot("6-grid-ctrl-click");
  await page.getByText("Strip formwork", { exact: true }).first().click();
  await frames(2);
  expect((await selected()).length === 1, "a plain grid click is one row again");

  expect(dialogs.length === 0, `no dialog at any point (${dialogs.join(" | ")})`);
};
