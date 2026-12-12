/**
 * PROBE — Gantt timescale and bar interaction (2026-10-03): Ctrl+wheel zooms anchored at the
 * pointer and walks the header tiers; Shift+wheel pans; Ctrl+wheel over the GRID does not zoom the
 * Gantt; a bar drag commits with no dialog, shows ghosts of everything that follows while held, and
 * leaves a notice with Undo; a drag earlier than logic allows stops at the limit and says why; a
 * finish-edge drag ghosts the successors; Escape mid-drag leaves no trace; the progress handle and
 * a link drag still work.
 *
 *   PORT=1493 npx vite --config <a config whose fs.allow reaches the real node_modules> &   # see sweep-lib.mjs
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/gantt-wheel-drag.steps.mjs --port 1493
 *   lsof -ti:1493 -sTCP:LISTEN | xargs -r kill
 *
 * The Worked example: Excavate (01-05→01-09) → Blinding (01-12→13) → Rebar and formwork → Pour slab
 * → Cure → Strip formwork → Substructure complete, all under the Substructure summary.
 *
 * ⚠ The Gantt is a CANVAS: geometry comes from `__sqGantt` (`boxes` — the bars the Gantt hit-tests
 * with; `ghosts` — during a drag, each row that would move, `from` its drawn original `to` the
 * ghost; `pxPerDay` — the zoom drawn), never from the raster. LOOK AT THE SHOTS.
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
    return { sub: id("Substructure"), excavate: id("Excavate"), blinding: id("Blinding"), rebar: id("Rebar and formwork"), done: id("Substructure complete") };
  });

  const wrapSel = '[data-surface="timeline"]';
  const g = () =>
    page.evaluate(() => {
      const G = globalThis.__sqGantt;
      const r = G.canvas.current.getBoundingClientRect();
      const w = document.querySelector('[data-surface="timeline"]');
      const boxes = Object.fromEntries([...G.boxes.current].map(([k, b]) => [k, { x: b.x, width: b.width, y: b.y, height: b.height }]));
      const ghosts = Object.fromEntries([...G.ghosts.current].map(([k, v]) => [k, v]));
      return { left: r.left, top: r.top, px: G.pxPerDay, scrollLeft: w.scrollLeft, scrollTop: w.scrollTop, boxes, ghosts };
    });
  const scaleLabel = async () => (await page.locator('[aria-label="Timescale columns"]').first().innerText()).replace(/\s*▾\s*$/, "").trim();
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  /**
   * ⚠ Waits for the Gantt to STOP CHANGING, not for a fixed count of frames (2026-10-06). The probe
   * passed alone and failed in a loaded batch run: a drag's preview is planned on one frame, set as
   * React state, rendered on a scheduler task and drawn after that — on a busy machine that chain
   * outran "three frames", and the assertion read the canvas a beat early. Everything an assertion
   * here reads (zoom, scroll, bar and ghost boxes, the header label, the notice, the undo stack) is
   * sampled each frame until it has held still for three in a row, after at least three frames.
   * Nothing is asserted any more loosely; a state that never arrives still fails, after 8 s.
   */
  const settled = () =>
    page.evaluate(
      () =>
        new Promise((res) => {
          const sig = () => {
            const G = globalThis.__sqGantt;
            const w = document.querySelector('[data-surface="timeline"]');
            const boxes = [...G.boxes.current.values()].map((b) => `${b.x.toFixed(2)},${b.width.toFixed(2)}`).join(";");
            const ghosts = [...G.ghosts.current].map(([k, v]) => `${k}:${v.to.x.toFixed(2)},${v.to.width.toFixed(2)}`).join(";");
            const label = document.querySelector('[aria-label="Timescale columns"]')?.textContent ?? "";
            const note = document.querySelector("[data-transient-notice]")?.textContent ?? "";
            const title = w.querySelector("canvas[title]")?.getAttribute("title") ?? "";
            return [G.pxPerDay, w.scrollLeft, w.scrollTop, boxes, ghosts, label, note, title, globalThis.__sqStore.getState().past.length].join("|");
          };
          let last = sig();
          let same = 0;
          let n = 0;
          const t0 = performance.now();
          const tick = () => {
            const s = sig();
            same = s === last ? same + 1 : 0;
            last = s;
            if ((++n >= 3 && same >= 3) || performance.now() - t0 > 8000) return res();
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
  const wrapBox = await page.locator(wrapSel).boundingBox();

  // ── Ctrl+wheel: anchored zoom ─────────────────────────────────────────────────────────────────
  let s0 = await g();
  // The pointer on the middle of Blinding's bar: a known date (2026-01-12/13).
  const bl = s0.boxes[ids.blinding];
  const px0 = s0.left + bl.x + bl.width / 2;
  const py0 = s0.top + bl.y + bl.height / 2;
  const dayAt = (s, clientX) => (clientX - s.left) / s.px; // days from the timeline's origin
  const anchor0 = dayAt(s0, px0);
  await page.mouse.move(px0, py0);
  await page.keyboard.down("Control");
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, -100);
    await settled();
  }
  await page.keyboard.up("Control");
  await settled();
  let s1 = await g();
  expect(s1.px > s0.px * 2.5, `three Ctrl+wheel notches up zoomed in (${s0.px.toFixed(2)} → ${s1.px.toFixed(2)} px/day)`);
  const anchor1 = dayAt(s1, px0);
  expect(Math.abs(anchor1 - anchor0) < 0.05, `the date under the pointer stayed under it (day ${anchor0.toFixed(3)} → ${anchor1.toFixed(3)})`);
  const zoomedIn = await scaleLabel();
  expect(/week \/ day/.test(zoomedIn), `zoomed in, the header shows days (${zoomedIn})`);
  await shot("ctrl-wheel-zoomed-in");

  // A trackpad pinch: many small ctrl deltas, fired faster than frames — smooth, and still anchored.
  // ⚠ Pinching IN: zoomed OUT this far, a short programme fits the pane and there is nothing left to
  // scroll, so the anchor can only slide (the left/right-edge case `wheelZoom.zoomAt` documents).
  const before = await g();
  const anchorB = dayAt(before, px0);
  await page.keyboard.down("Control");
  for (let i = 0; i < 25; i++) await page.mouse.wheel(0, -3);
  await page.keyboard.up("Control");
  await settled();
  const pinch = await g();
  expect(pinch.px > before.px && pinch.px < before.px * 3, `25 small pinch deltas zoomed in proportionally, not a cliff (${before.px.toFixed(2)} → ${pinch.px.toFixed(2)})`);
  expect(Math.abs(dayAt(pinch, px0) - anchorB) < 0.05, `and the pinch held the anchor (day ${anchorB.toFixed(3)} → ${dayAt(pinch, px0).toFixed(3)})`);

  // Walk out to years, recording the header as it goes.
  const labels = [await scaleLabel()];
  await page.keyboard.down("Control");
  for (let i = 0; i < 20; i++) {
    await page.mouse.wheel(0, 100);
    await settled();
    const l = await scaleLabel();
    if (l !== labels[labels.length - 1]) labels.push(l);
  }
  await page.keyboard.up("Control");
  const out = await g();
  console.log(`TIERS ${labels.join(" → ")}  (px/day ${out.px})`);
  expect(labels.some((l) => /month/.test(l)) && labels.some((l) => /year/.test(l)), `the tiers walked days → months → years (${labels.join(" → ")})`);
  expect(Math.abs(out.px - 0.4) < 1e-9, `and stopped at the floor, 0.4 px/day (${out.px})`);
  await shot("ctrl-wheel-zoomed-out-years");

  // Ctrl+wheel over the GRID never zooms the Gantt.
  const grid = await page.locator(".grid-root").first().boundingBox();
  await page.mouse.move(grid.x + 120, grid.y + 120);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await settled();
  expect((await g()).px === out.px, "Ctrl+wheel over the grid left the Gantt's zoom alone");

  // Back to a working zoom (the + button — the same zoom state, so the label follows it too).
  // ⚠ The VIEW toolbar's +, not the app toolbar's Zoom in (`data-action="view.zoom"`) — both exist.
  for (let i = 0; i < 11; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  await settled();
  const work = await g();
  expect(work.px > 20, `the + button zooms the same state the wheel does (${work.px.toFixed(2)} px/day)`);

  // ── Shift+wheel pans; plain wheel does not ────────────────────────────────────────────────────
  await page.evaluate(() => { document.querySelector('[data-surface="timeline"]').scrollLeft = 0; });
  await settled();
  await page.mouse.move(wrapBox.x + wrapBox.width / 2, wrapBox.y + wrapBox.height / 2);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 200);
  await page.keyboard.up("Shift");
  await settled();
  const panned = await g();
  expect(panned.scrollLeft === 200 && panned.px === work.px, `Shift+wheel panned 200 px sideways at the same zoom (scrollLeft ${panned.scrollLeft})`);
  await page.mouse.wheel(0, 120);
  await settled();
  const plain = await g();
  expect(plain.scrollLeft === 200 && plain.px === work.px, `a plain wheel neither pans nor zooms (scrollLeft ${plain.scrollLeft})`);
  await page.evaluate(() => { const w = document.querySelector('[data-surface="timeline"]'); w.scrollLeft = 0; w.scrollTop = 0; });
  await settled();

  // ── Drag Excavate right 3 days: ghosts while held, commit with no dialog, notice with Undo ────
  const sheetJson = () => page.evaluate(() => JSON.stringify(globalThis.__sqStore.getState().sheet));
  const task = (id) => page.evaluate((i) => { const t = globalThis.__sqStore.getState().derived.tasks.get(i); return { start: t.start, finish: t.finish }; }, id);
  const cells = (id) => page.evaluate((i) => {
    const s = globalThis.__sqStore.getState();
    const c = (k) => s.sheet.columns.find((x) => x.system === k)?.id;
    const row = s.sheet.rows.find((r) => r.id === i);
    return { constraint: row.cells[c("constraint")] ?? "", date: row.cells[c("constraintDate")] ?? "", duration: row.cells[c("duration")] ?? "" };
  }, id);
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { tone: await n.getAttribute("data-transient-notice"), text: await n.innerText(), undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  const original = await sheetJson();
  const blindingBefore = await task(ids.blinding);
  let s = await g();
  let ex = s.boxes[ids.excavate];
  let sx = s.left + ex.x + ex.width / 2;
  let sy = s.top + ex.y + ex.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(sx + (3 * s.px * i) / 6, sy);
    await frames(1);
  }
  await settled();
  const mid = await g();
  const ghostIds = Object.keys(mid.ghosts);
  expect(ghostIds.includes(ids.excavate) && ghostIds.includes(ids.blinding) && ghostIds.includes(ids.done), `mid-drag, Excavate and every successor ghost (${ghostIds.length} rows)`);
  expect(mid.ghosts[ids.blinding] && mid.ghosts[ids.blinding].to.x > mid.ghosts[ids.blinding].from.x, "Blinding's ghost sits LATER than its original");
  expect((await cells(ids.excavate)).constraint === "", "nothing is written while the drag is held");
  await shot("drag-move-mid-ghosts");
  await page.mouse.up();
  await settled();
  const moved = await cells(ids.excavate);
  expect(moved.constraint === "startNoEarlierThan" && moved.date === "2026-01-08", `release wrote Start No Earlier Than 2026-01-08 (${moved.constraint} ${moved.date})`);
  const blindingAfter = await task(ids.blinding);
  expect(blindingAfter.start > blindingBefore.start, `Blinding followed by logic (${blindingBefore.start} → ${blindingAfter.start})`);
  expect(dialogs.length === 0, `no dialog was raised (${dialogs.join(" | ")})`);
  let n = await notice();
  expect(n && n.undo === 1 && /Excavate: Start No Earlier Than 2026-01-08/.test(n.text), `a notice with Undo says what was written (${n?.text})`);
  await shot("drag-move-notice-undo");
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await settled();
  expect((await sheetJson()) === original, "Undo restored the sheet exactly");
  expect((await task(ids.blinding)).start === blindingBefore.start, "and Blinding is back");
  expect((await notice()) === null, "and the notice went with it");

  // ── Drag Blinding earlier than Excavate allows: it is already at its logic start ──────────────
  s = await g();
  let b = s.boxes[ids.blinding];
  sx = s.left + b.x + b.width / 2;
  sy = s.top + b.y + b.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(sx - (3 * s.px * i) / 6, sy);
    await frames(1);
  }
  await settled();
  const held = await g();
  expect(Object.keys(held.ghosts).length === 0 && Math.abs(held.boxes[ids.blinding].x - b.x) < 0.5, "held earlier, Blinding does not move — it stops at the limit");
  await shot("drag-earlier-limit-mid");
  await page.mouse.up();
  await settled();
  n = await notice();
  expect(n && n.tone === "refusal" && n.text.includes("Can't start before 2026-01-12 — waiting on Excavate."), `the notice says why (${n?.text})`);
  expect(n && n.undo === 0, "and offers no Undo — nothing was written");
  expect((await sheetJson()) === original, "nothing was written");
  await shot("drag-earlier-limit-notice");

  // Pushed later first, then dragged back past the limit: stops AT the limit, with the reason.
  s = await g();
  b = s.boxes[ids.blinding];
  sx = s.left + b.x + b.width / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 4 * s.px, sy, { steps: 6 });
  await settled();
  await page.mouse.up();
  await settled();
  const pushed = await cells(ids.blinding);
  expect(pushed.date === "2026-01-16", `Blinding pushed 4 days later (SNET ${pushed.date})`);
  s = await g();
  b = s.boxes[ids.blinding];
  sx = s.left + b.x + b.width / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx - 8 * s.px, sy, { steps: 8 });
  await settled();
  const back = await g();
  const gb = back.ghosts[ids.blinding];
  const limitX = s.boxes[ids.excavate].x + s.boxes[ids.excavate].width + 2 * s.px; // Mon 01-12, after the weekend
  expect(gb && Math.abs(gb.to.x - limitX) < 1, `the ghost stops at 2026-01-12, not at the pointer (ghost x ${gb?.to.x.toFixed(1)}, limit ${limitX.toFixed(1)})`);
  await shot("drag-back-past-limit-mid");
  await page.mouse.up();
  await settled();
  const clamped = await cells(ids.blinding);
  expect(clamped.date === "2026-01-12", `released past the limit, the constraint is AT the limit (${clamped.date})`);
  n = await notice();
  expect(n && n.undo === 1 && n.text.startsWith("Can't start before 2026-01-12 — waiting on Excavate."), `the notice gives the reason and Undo (${n?.text})`);
  await page.evaluate(() => { const st = globalThis.__sqStore.getState(); st.undo(); st.undo(); });
  await settled();
  expect((await sheetJson()) === original, "two undos put both Blinding drags back");

  // ── Excavate's FINISH edge: the duration changes and the successors ghost mid-drag ────────────
  s = await g();
  ex = s.boxes[ids.excavate];
  sx = s.left + ex.x + ex.width - 2;
  sy = s.top + ex.y + ex.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 2 * s.px, sy, { steps: 6 });
  await settled();
  const rs = await g();
  const rIds = Object.keys(rs.ghosts);
  expect(rIds.includes(ids.excavate) && rIds.includes(ids.blinding) && rIds.includes(ids.rebar), `mid-resize the successors ghost (${rIds.length} rows)`);
  expect(rs.ghosts[ids.excavate] && Math.abs(rs.ghosts[ids.excavate].to.x - rs.ghosts[ids.excavate].from.x) < 0.5 && rs.ghosts[ids.excavate].to.width > rs.ghosts[ids.excavate].from.width, "Excavate's ghost keeps its start and is longer");
  await shot("drag-finish-edge-mid-ghosts");
  await page.mouse.up();
  await settled();
  expect((await cells(ids.excavate)).duration === "7d", `release set the duration to 7d (${(await cells(ids.excavate)).duration})`);
  n = await notice();
  expect(n && n.undo === 1 && /Excavate: duration 7d/.test(n.text), `the notice says so, with Undo (${n?.text})`);
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await settled();
  expect((await sheetJson()) === original, "Undo restored it");

  // ── Escape mid-drag leaves no trace ───────────────────────────────────────────────────────────
  const pastBefore = await page.evaluate(() => globalThis.__sqStore.getState().past.length);
  s = await g();
  ex = s.boxes[ids.excavate];
  sx = s.left + ex.x + ex.width / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 3 * s.px, sy, { steps: 6 });
  await settled();
  const esc0 = Object.keys((await g()).ghosts).length;
  await page.keyboard.press("Escape");
  await settled();
  await page.mouse.up();
  await settled();
  const escAfter = await g();
  expect(esc0 > 0 && Object.keys(escAfter.ghosts).length === 0, `Escape cleared the ghosts (${esc0} → 0)`);
  expect((await sheetJson()) === original, "Escape wrote nothing");
  expect((await page.evaluate(() => globalThis.__sqStore.getState().past.length)) === pastBefore, "and left no undo step");
  await shot("drag-escape-no-trace");

  // ── The progress handle and a link drag still work ───────────────────────────────────────────
  await page.evaluate((i) => {
    const st = globalThis.__sqStore.getState();
    const c = st.sheet.columns.find((x) => x.system === "percentCompleteDuration").id;
    st.setCell(i, c, 0.5);
  }, ids.excavate);
  await settled();
  s = await g();
  ex = s.boxes[ids.excavate];
  const hx = s.left + ex.x + ex.width * 0.5;
  await page.mouse.move(hx, s.top + ex.y + ex.height / 2);
  await page.mouse.down();
  await page.mouse.move(s.left + ex.x + ex.width * 0.8, s.top + ex.y + ex.height / 2, { steps: 5 });
  await page.mouse.up();
  await settled();
  const pct = await page.evaluate((i) => {
    const st = globalThis.__sqStore.getState();
    const c = st.sheet.columns.find((x) => x.system === "percentCompleteDuration").id;
    return st.sheet.rows.find((r) => r.id === i).cells[c];
  }, ids.excavate);
  expect(Math.abs(Number(pct) - 0.8) < 0.03, `the progress handle set % complete (${pct})`);

  s = await g();
  ex = s.boxes[ids.excavate];
  const dn = s.boxes[ids.done];
  await page.mouse.move(s.left + ex.x + ex.width + 4, s.top + ex.y + ex.height / 2);
  await page.mouse.down();
  await page.mouse.move(s.left + dn.x + 2, s.top + dn.y + dn.height / 2, { steps: 8 });
  await page.mouse.up();
  await settled();
  const linked = await page.evaluate(([to, from]) => {
    const st = globalThis.__sqStore.getState();
    const c = st.sheet.columns.find((x) => x.system === "predecessors").id;
    return JSON.stringify(st.sheet.rows.find((r) => r.id === to).cells[c]).includes(from);
  }, [ids.done, ids.excavate]);
  expect(linked, "a link drag from Excavate's handle onto Substructure complete wrote the predecessor");

  // ── A summary is refused, and says why ────────────────────────────────────────────────────────
  s = await g();
  const sb = s.boxes[ids.sub];
  await page.mouse.move(s.left + sb.x + sb.width / 2, s.top + sb.y + sb.height / 2);
  await settled();
  const title = await page.locator(`${wrapSel} canvas`).getAttribute("title");
  expect(/children/.test(title ?? ""), `hovering the summary says why it will not drag (${title})`);
  await page.mouse.down();
  await page.mouse.up();
  await settled();
  n = await notice();
  expect(n && n.tone === "refusal" && /children/.test(n.text), `clicking it says so as a notice (${n?.text})`);
  await shot("summary-refused");
  expect(dialogs.length === 0, `no dialog at any point (${dialogs.join(" | ")})`);
};
