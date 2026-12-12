/**
 * PROBE — a 10,000-row programme in the real page: first render, grid scroll, timeline scroll and
 * zoom, a selection and an edit, each timed from the browser's own frames.
 *
 *   PORT=1488 npm run dev &      # any free port
 *   DISPLAY=:96 ROWS=10000 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/large-schedule-perf.steps.mjs --port 1488
 *
 * ⚠⚠ **And against a PRODUCTION build** — `large-schedule-perf.vite.config.mjs` has the commands.
 * React's dev build and `StrictMode` multiply render cost several times over, so a dev number alone
 * overstates what a tester waits for. Report both; the JSON says which build it came from.
 *
 * ⚠ The programme is `test/perf/largeSchedule.ts` — the SAME deterministic fixture the headless
 * budgets (`src/largeSchedulePerf.test.ts`) are measured on, imported through Vite (bundled in as
 * `window.__perfLargeSchedule` in the production build — a static server cannot `import()` a `.ts`
 * file). It is opened through `window.__sqStore.replaceSheet`, the app's own store instance (dev
 * builds, and the probe's production build) and the door every importer uses.
 *
 * ⚠ Frame times are `requestAnimationFrame` deltas while the page is driven one step per frame:
 * a delta is how long that frame actually took to produce, so a median near 16.7 ms is "keeping
 * up" and the max is the worst hitch. Headless Chromium on a shared machine is noisy — compare
 * runs on the same machine, never against a number from somewhere else.
 *
 * Prints one JSON line prefixed `PERF ` for a caller to collect.
 */
export default async ({ page, shot, expect }) => {
  const rows = Number(process.env.ROWS ?? 10000);
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  expect(await page.evaluate(() => typeof globalThis.__sqStore?.getState === "function"), "the app's own sheet store is reachable");
  const build = await page.evaluate(() => (typeof globalThis.__perfLargeSchedule === "function" ? "production" : "dev"));

  // ── open ─────────────────────────────────────────────────────────────────────────────────────
  const open = await page.evaluate(async (n) => {
    const largeSchedule = globalThis.__perfLargeSchedule ?? (await import("/test/perf/largeSchedule.ts")).largeSchedule;
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
    const g0 = performance.now();
    const fx = largeSchedule({ rows: n });
    const generate = performance.now() - g0;
    globalThis.__perfFixture = fx;
    const t0 = performance.now();
    globalThis.__sqStore.getState().replaceSheet(fx.sheet);
    const store = performance.now() - t0;
    let painted = null;
    for (let i = 0; i < 2000; i++) {
      await frame();
      const row = document.querySelector('.grid-root [role="row"][aria-rowindex="2"]');
      const canvas = document.querySelector('[data-surface="timeline"] canvas');
      if (row && canvas && canvas.width > 0) {
        await frame();
        painted = performance.now() - t0;
        break;
      }
    }
    return { generate, store, firstRender: painted };
  }, rows);
  expect(open.firstRender !== null, `the grid and the timeline painted a ${rows}-row programme`);
  await page.waitForTimeout(500);
  await shot("opened");

  // ── helpers in the page ───────────────────────────────────────────────────────────────────────
  await page.evaluate(() => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
    const stats = (xs) => {
      const s = [...xs].sort((a, b) => a - b);
      const at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
      return { frames: s.length, median: +at(0.5).toFixed(1), p95: +at(0.95).toFixed(1), max: +s[s.length - 1].toFixed(1), over50: s.filter((x) => x > 50).length };
    };
    /** Drive `step` once per frame and keep each frame's duration. */
    globalThis.__perfDrive = async (count, step) => {
      let last = await frame();
      const deltas = [];
      for (let i = 0; i < count; i++) {
        step(i);
        const now = await frame();
        deltas.push(now - last);
        last = now;
      }
      return stats(deltas);
    };
    /** From a change to the second frame after it — the change is on screen by then. */
    globalThis.__perfLatency = async (count, act) => {
      const xs = [];
      for (let i = 0; i < count; i++) {
        await frame();
        const t0 = performance.now();
        act(i);
        await frame();
        await frame();
        xs.push(performance.now() - t0);
      }
      return stats(xs);
    };
    globalThis.__perfScroller = (root) => {
      const all = [root, ...root.querySelectorAll("div")];
      return all.find((el) => el.scrollHeight > el.clientHeight * 5 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) ?? null;
    };
  });

  // ── grid scroll ───────────────────────────────────────────────────────────────────────────────
  const gridScroll = await page.evaluate(async () => {
    const el = globalThis.__perfScroller(document.querySelector(".grid-root"));
    if (!el) return null;
    el.scrollTop = 0;
    return globalThis.__perfDrive(240, () => (el.scrollTop += 90));
  });
  expect(gridScroll !== null, "found the grid's scroller");

  // ── timeline scroll (vertical, then horizontal) ───────────────────────────────────────────────
  const timelineV = await page.evaluate(async () => {
    const el = document.querySelector('[data-surface="timeline"]');
    el.scrollTop = 0;
    return globalThis.__perfDrive(120, () => (el.scrollTop += 90));
  });
  const timelineH = await page.evaluate(async () => {
    const el = document.querySelector('[data-surface="timeline"]');
    el.scrollLeft = 0;
    return globalThis.__perfDrive(120, () => (el.scrollLeft += 40));
  });

  // ── zoom ──────────────────────────────────────────────────────────────────────────────────────
  const zoom = await page.evaluate(async () => {
    const zin = document.querySelector('button[aria-label="Zoom in"]');
    const zout = document.querySelector('button[aria-label="Zoom out"]');
    if (!zin || !zout) return null;
    return globalThis.__perfLatency(6, (i) => (i % 2 ? zout : zin).click());
  });
  expect(zoom !== null, "found the zoom buttons");

  // ── select a row, and edit a duration ────────────────────────────────────────────────────────
  const select = await page.evaluate(async () => {
    const { leafIds, col } = globalThis.__perfFixture;
    const st = globalThis.__sqStore;
    return globalThis.__perfLatency(8, (i) => st.getState().select(leafIds[100 + i], col.name));
  });
  const edit = await page.evaluate(async () => {
    const { leafIds, col } = globalThis.__perfFixture;
    const st = globalThis.__sqStore;
    const target = leafIds[Math.floor(leafIds.length / 3)];
    return globalThis.__perfLatency(8, (i) => st.getState().setCell(target, col.duration, i % 2 ? "4d" : "9d"));
  });

  // ── is the timeline actually DRAWN? ──────────────────────────────────────────────────────────
  const canvas = await page.evaluate(() => {
    const c = document.querySelector('[data-surface="timeline"] canvas');
    return c ? { width: c.width, height: c.height, styleHeight: c.style.height } : null;
  });
  await page.evaluate(() => { document.querySelector('[data-surface="timeline"]').scrollTop = 0; });
  await page.waitForTimeout(300);
  await shot("end");

  console.log("PERF " + JSON.stringify({ build, rows, open, gridScroll, timelineV, timelineH, zoom, select, edit, canvas }));
};
