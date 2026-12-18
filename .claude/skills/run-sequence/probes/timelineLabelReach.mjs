/**
 * Defect 3 of 2026-09-28: the timeline ended 7 days after the last finish, whatever the zoom, so
 * the right-hand labels of the last bars ran off the end of the canvas and could not be scrolled to.
 * §6.2's right slot "has the rest of the timeline to itself", so the timescale must run on far
 * enough to hold it (`viewport.drawnWindow`).
 *
 *   node .claude/skills/run-sequence/scripts/drive.mjs .claude/skills/run-sequence/probes/timelineLabelReach.mjs --port <N>
 *
 * ⚠ Canvas text is not in the DOM, so this measures with the Gantt's own hit boxes (`__sqGantt`)
 * and the label font, and the screenshot is the visual half. Look at it.
 */
import { passGate, twoPhaseXml, tempFile, importThroughMenu } from "./_common.mjs";

const LAST = "Commissioning, witness testing and handover to the operator";

export default async ({ page, shot, expect }) => {
  await passGate(page);
  await importThroughMenu(page, /Schedule XML/, tempFile("probe.xml", twoPhaseXml({ lastName: LAST, lastDays: 400 })));
  const close = page.getByRole("button", { name: "✕", exact: true });
  if (await close.count()) await close.last().click();

  // ⚠ The case that bites: a programme LONGER than the pane, fitted to it (the hero's zoom), so
  // the window is exactly the pane and the last bar ends near its right edge. A programme that fits
  // at any zoom proves nothing — the canvas is never narrower than the pane.
  const tl = page.locator('[data-surface="timeline"]').first();
  const r = await tl.boundingBox();
  await page.mouse.click(r.x + r.width / 2, r.y + r.height - 20);
  await page.keyboard.press("ControlOrMeta+0"); // keymap.md: Fit the programme
  await page.waitForTimeout(600);

  const m = await page.evaluate((LAST) => {
    const g = globalThis.__sqGantt;
    const st = globalThis.__sqStore?.getState();
    if (!g || !st) return { error: "no __sqGantt / __sqStore" };
    const row = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === LAST);
    const box = row && g.boxes.current.get(row.id);
    const canvas = g.canvas.current;
    if (!box || !canvas) return { error: "no bar box for the last row" };
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.font = "11px system-ui, -apple-system, sans-serif";
    const labelEnd = box.x + box.width + 6 + ctx.measureText(LAST).width;
    // The scroller the timeline pans in: the nearest ancestor that scrolls sideways.
    let sc = canvas.parentElement;
    while (sc && !(sc.scrollWidth > sc.clientWidth && /(auto|scroll)/.test(getComputedStyle(sc).overflowX))) sc = sc.parentElement;
    const pane = (sc ?? canvas.parentElement).clientWidth;
    if (sc) sc.scrollLeft = sc.scrollWidth;
    // How far right a person can actually see, scrolled all the way.
    const reach = sc ? sc.scrollLeft + sc.clientWidth - (canvas.getBoundingClientRect().left - sc.getBoundingClientRect().left + sc.scrollLeft) : pane;
    return { labelEnd, barEnd: box.x + box.width, canvasWidth: parseFloat(canvas.style.width), pane, reach };
  }, LAST);
  await page.waitForTimeout(400);
  await shot("timeline-scrolled-to-the-end");

  expect(!m.error, `measured the last bar (${JSON.stringify(m)})`);
  expect(m.barEnd > m.pane * 0.8 && m.barEnd < m.pane, `control: fitted — the last bar ends near the pane's right edge (${Math.round(m.barEnd)} of ${m.pane}px), so its label would run past it`);
  expect(m.labelEnd - m.barEnd > 100, `control: the label is long at this zoom (${Math.round(m.labelEnd - m.barEnd)}px past the bar)`);
  expect(
    m.canvasWidth >= m.labelEnd,
    `the timeline runs past the last bar's label: canvas ${Math.round(m.canvasWidth)}px, label ends at ${Math.round(m.labelEnd)}px`,
  );
  expect(m.reach >= m.labelEnd, `…and scrolling reaches it: visible to ${Math.round(m.reach)}px`);
};
