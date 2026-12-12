/**
 * PROBE — Zoom to fit and Zoom to selection (2026-10-06): zoomed in far, Zoom to fit brings
 * the first and the last bar both on screen; with Cure selected, Zoom to selection makes Cure fill
 * most of the timeline; with nothing selected the button is greyed and its tooltip says why;
 * double-clicking the Substructure summary bar fits its span; double-clicking a TASK bar does not
 * zoom; `Mod+0` and `Mod+Shift+0` with the timeline focused do what the buttons do.
 *
 *   PORT=1497 npx vite --port 1497 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/gantt-zoom-fit.steps.mjs --port 1497
 *   lsof -ti:1497 -sTCP:LISTEN | xargs -r kill
 *
 * ⚠ The Gantt is a CANVAS: geometry comes from `__sqGantt` (`boxes` — each bar in content
 * coordinates, x = 0 at the timeline's first day; `pxPerDay` — the zoom drawn), never from the
 * raster. A bar is ON SCREEN when it lies inside [scrollLeft, scrollLeft + clientWidth] of the
 * timeline's scroller. LOOK AT THE SHOTS.
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  await openWorkedExample(page);
  const ids = await page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    const id = (n) => s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
    return { sub: id("Substructure"), cure: id("Cure"), excavate: id("Excavate"), done: id("Substructure complete") };
  });
  expect(ids.sub && ids.cure && ids.excavate, `the Worked example's rows are found (${JSON.stringify(ids)})`);

  const g = () =>
    page.evaluate(() => {
      const G = globalThis.__sqGantt;
      const r = G.canvas.current.getBoundingClientRect();
      const w = document.querySelector('[data-surface="timeline"]');
      const boxes = Object.fromEntries([...G.boxes.current].map(([k, b]) => [k, { x: b.x, width: b.width, y: b.y, height: b.height }]));
      return { left: r.left, top: r.top, px: G.pxPerDay, scrollLeft: w.scrollLeft, width: w.clientWidth, boxes };
    });
  /** Until the zoom, the scroll and the notice have held still for three frames. */
  const settled = () =>
    page.evaluate(
      () =>
        new Promise((res) => {
          const sig = () => {
            const G = globalThis.__sqGantt;
            const w = document.querySelector('[data-surface="timeline"]');
            const boxes = [...G.boxes.current.values()].map((b) => `${b.x.toFixed(2)},${b.width.toFixed(2)}`).join(";");
            const note = document.querySelector("[data-transient-notice]")?.textContent ?? "";
            return [G.pxPerDay, w.scrollLeft, boxes, note].join("|");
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
  const onScreen = (s, id) => {
    const b = s.boxes[id];
    return !!b && b.x >= s.scrollLeft - 0.5 && b.x + b.width <= s.scrollLeft + s.width + 0.5;
  };
  const fill = (s, id) => s.boxes[id].width / s.width;
  const all = (s) => Object.keys(s.boxes);
  const first = (s) => all(s).reduce((a, k) => (s.boxes[k].x < s.boxes[a].x ? k : a));
  const last = (s) => all(s).reduce((a, k) => (s.boxes[k].x + s.boxes[k].width > s.boxes[a].x + s.boxes[a].width ? k : a));
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? await n.innerText() : "";
  };
  const zoomInFar = async () => {
    // ⚠ The VIEW toolbar's +, not the app toolbar's (`data-action`) — both exist.
    for (let i = 0; i < 6; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
    // ⚠ Blurred after: a FOCUSED button keeps its tooltip up, which would sit over the next hover.
    await page.evaluate(() => { document.querySelector('[data-surface="timeline"]').scrollLeft = 0; document.activeElement?.blur?.(); });
    await settled();
  };
  const fitButton = page.locator('button[data-action="view.zoomToFit"]');
  const selButton = page.locator('button[data-action="view.zoomToSelection"]');

  // ── Zoom to fit ──────────────────────────────────────────────────────────────────────────────
  await zoomInFar();
  let s = await g();
  const firstId = first(s);
  const lastId = last(s);
  // The control: zoomed in this far the programme does NOT fit, so the fit has something to do.
  expect(!onScreen(s, lastId), `zoomed in to ${s.px.toFixed(1)} px/day, the last bar is off screen (the control)`);
  await shot("zoomed-in-far");

  await fitButton.click();
  await settled();
  s = await g();
  expect(onScreen(s, firstId) && onScreen(s, lastId), `Zoom to fit: the first and the last bar are both on screen (${s.px.toFixed(2)} px/day, scroll ${s.scrollLeft})`);
  expect(all(s).every((k) => onScreen(s, k)), "Zoom to fit: EVERY bar is on screen");
  const lastRight = s.boxes[lastId].x + s.boxes[lastId].width - s.scrollLeft;
  expect(lastRight > s.width * 0.6, `and the programme spans the width, not a corner of it (last bar ends at ${lastRight.toFixed(0)} of ${s.width}px)`);
  const fitted = s.px;
  await shot("zoom-to-fit");

  // ── Zoom to selection: Cure ──────────────────────────────────────────────────────────────────
  await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); st.select(id, st.sheet.columns[0].id); }, ids.cure);
  expect((await selButton.getAttribute("aria-disabled")) === "false", "with Cure selected, Zoom to selection is live");
  await selButton.click();
  await settled();
  s = await g();
  expect(onScreen(s, ids.cure), `Zoom to selection: Cure is on screen (scroll ${s.scrollLeft})`);
  expect(fill(s, ids.cure) > 0.7, `and Cure fills most of the width (${(fill(s, ids.cure) * 100).toFixed(0)}% at ${s.px.toFixed(1)} px/day)`);
  const cureLeft = s.boxes[ids.cure].x - s.scrollLeft;
  expect(cureLeft >= 0 && cureLeft < s.width * 0.2, `its start near the LEFT edge (${cureLeft.toFixed(0)} px in)`);
  await shot("zoom-to-selection-cure");

  // ── a range of rows: Excavate down to Cure ───────────────────────────────────────────────────
  await page.evaluate(({ a, b }) => { const st = globalThis.__sqStore.getState(); st.select(a, st.sheet.columns[0].id); st.extendSelection(b, st.sheet.columns[0].id); }, { a: ids.excavate, b: ids.cure });
  await selButton.click();
  await settled();
  s = await g();
  expect(onScreen(s, ids.excavate) && onScreen(s, ids.cure), "a selected RANGE fits all of it — Excavate and Cure both on screen");
  const spanPx = s.boxes[ids.cure].x + s.boxes[ids.cure].width - s.boxes[ids.excavate].x;
  expect(spanPx / s.width > 0.8, `and the range fills most of the width (${((spanPx / s.width) * 100).toFixed(0)}%)`);
  await shot("zoom-to-selection-range");

  // ── bars PICKED with Ctrl-click: Excavate and Cure, nothing between ──────────────────────────
  await fitButton.click();
  await settled();
  s = await g();
  const centre = (st, id) => [st.left + st.boxes[id].x + st.boxes[id].width / 2, st.top + st.boxes[id].y + st.boxes[id].height / 2];
  await page.mouse.click(...centre(s, ids.excavate));
  await page.keyboard.down("Control");
  await page.mouse.click(...centre(s, ids.cure));
  await page.keyboard.up("Control");
  await settled();
  const picked = await page.evaluate(() => globalThis.__sqStore.getState().selection.rows ?? []);
  expect(picked.length === 2 && picked.includes(ids.excavate) && picked.includes(ids.cure), `Ctrl-click picked Excavate and Cure (${picked.length} rows)`);
  await page.evaluate(() => document.activeElement?.blur?.());
  await selButton.click();
  await settled();
  s = await g();
  expect(onScreen(s, ids.excavate) && onScreen(s, ids.cure), "Ctrl-picked bars fit together — Excavate and Cure both on screen");
  const pickedPx = s.boxes[ids.cure].x + s.boxes[ids.cure].width - s.boxes[ids.excavate].x;
  expect(pickedPx / s.width > 0.8, `and their span fills most of the width (${((pickedPx / s.width) * 100).toFixed(0)}%)`);
  await shot("zoom-to-selection-ctrl-picked");
  // The two clicks must not have moved anything.
  await page.evaluate(() => { const st = globalThis.__sqStore.getState(); if (globalThis.__sweepDemo && JSON.stringify(st.sheet) !== globalThis.__sweepDemo) st.setSheet(JSON.parse(globalThis.__sweepDemo)); });

  // ── nothing selected: greyed, and says why ───────────────────────────────────────────────────
  await page.evaluate(() => globalThis.__sqStore.setState({ selection: { rowId: null, columnId: null } }));
  await settled();
  expect((await selButton.getAttribute("aria-disabled")) === "true", "with nothing selected, Zoom to selection is greyed");
  await page.mouse.move(800, 980);
  await selButton.hover();
  await page.locator('[role="tooltip"]').first().waitFor({ state: "visible", timeout: 1500 }).catch(() => {});
  const reason = ((await page.locator('[role="tooltip"] [data-greyed-why]').allInnerTexts().catch(() => [])).join(" ")).trim();
  expect(/Nothing is selected/.test(reason), `and its tooltip says why ("${reason}")`);
  await shot("zoom-to-selection-greyed");
  const pxBefore = (await g()).px;
  // ⚠ `force`: an `aria-disabled` button is one Playwright will not click unforced — a person can.
  await selButton.click({ force: true });
  await settled();
  expect((await g()).px === pxBefore, "a click on the greyed button does nothing");
  await page.mouse.move(5, 5);

  // ── double-click the Substructure summary bar ────────────────────────────────────────────────
  await zoomInFar();
  await fitButton.click();
  await settled();
  s = await g();
  let b = s.boxes[ids.sub];
  await page.mouse.dblclick(s.left + b.x + b.width / 2, s.top + b.y + b.height / 2);
  await settled();
  s = await g();
  expect(onScreen(s, ids.sub), "double-clicking Substructure: its whole span is on screen");
  expect(fill(s, ids.sub) > 0.8, `and fills the width (${(fill(s, ids.sub) * 100).toFixed(0)}% at ${s.px.toFixed(2)} px/day)`);
  const said = await notice();
  expect(/^Zoomed to Substructure/.test(said), `the notice says what it zoomed to ("${said}")`);
  const subSel = await page.evaluate(() => globalThis.__sqStore.getState().selection.rowId);
  expect(subSel === ids.sub, "and the summary is the selected row");
  await shot("double-click-summary");

  // ── double-clicking a TASK bar does not zoom ─────────────────────────────────────────────────
  const before = await g();
  b = before.boxes[ids.excavate];
  await page.mouse.dblclick(before.left + b.x + b.width / 2, before.top + b.y + b.height / 2);
  await page.mouse.move(5, 5);
  await settled();
  const after = await g();
  expect(after.px === before.px && after.scrollLeft === before.scrollLeft, `double-clicking a task bar leaves the zoom alone (${before.px.toFixed(2)} → ${after.px.toFixed(2)})`);
  // ⚠ The press may have nudged it if it was a drag; put the schedule back regardless.
  await page.evaluate(() => { const st = globalThis.__sqStore.getState(); if (globalThis.__sweepDemo && JSON.stringify(st.sheet) !== globalThis.__sweepDemo) st.setSheet(JSON.parse(globalThis.__sweepDemo)); });

  // ── the chords, with the timeline focused ────────────────────────────────────────────────────
  await zoomInFar();
  await page.locator('[data-surface="timeline"]').focus();
  await page.keyboard.press("Control+0");
  await settled();
  s = await g();
  expect(all(s).every((k) => onScreen(s, k)) && Math.abs(s.px - fitted) < 1e-6, `Ctrl+0 is Zoom to fit (${s.px.toFixed(2)} px/day, the button gave ${fitted.toFixed(2)})`);
  await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); st.select(id, st.sheet.columns[0].id); }, ids.cure);
  await page.locator('[data-surface="timeline"]').focus();
  await page.keyboard.press("Control+Shift+0");
  await settled();
  s = await g();
  expect(onScreen(s, ids.cure) && fill(s, ids.cure) > 0.7, `Ctrl+Shift+0 is Zoom to selection (Cure ${(fill(s, ids.cure) * 100).toFixed(0)}%)`);
  await shot("chords");
};
