/**
 * PROBE — 0.6.5's features on a large programme in the real page: timeline scroll with recurring
 * tasks, an edit, Undo/Redo, the same with a scenario's ghost bars on the Gantt, and opening Compare
 * scenarios with four versions. Each timed from the browser's own frames.
 *
 *   PORT=1488 npx vite --port 1488 --strictPort &
 *   DISPLAY=:96 ROWS=5000 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/perf-065.steps.mjs --port 1488 --shots /tmp/perf-065
 *   lsof -ti:1488 -sTCP:LISTEN | xargs -r kill
 *
 * The programme is `test/perf/schedule065.ts` (the large-schedule fixture plus resource calendars,
 * recurring series and three scenarios), opened through `window.__sqStore.replaceSheet`. A dev
 * build: compare runs on the same machine and build, never against another's numbers (see
 * `large-schedule-perf.steps.mjs` on why a dev number overstates what a tester waits for).
 *
 * Latency is from the change to the second frame after it — the change is on screen by then.
 * Prints one JSON line prefixed `PERF `.
 */
export default async ({ page, shot, expect }) => {
  const rows = Number(process.env.ROWS ?? 5000);
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });

  const open = await page.evaluate(async (n) => {
    const { schedule065 } = await import("/test/perf/schedule065.ts");
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
    const fx = schedule065({ rows: n });
    globalThis.__perfFixture = fx;
    const t0 = performance.now();
    globalThis.__sqStore.getState().replaceSheet(fx.sheet);
    for (let i = 0; i < 2000; i++) {
      await frame();
      const canvas = document.querySelector('[data-surface="timeline"] canvas');
      if (canvas && canvas.width > 0 && document.querySelector('.grid-root [role="row"][aria-rowindex="2"]')) break;
    }
    await frame();
    return { rows: fx.sheet.rows.length, firstRender: +(performance.now() - t0).toFixed(1) };
  }, rows);
  await page.waitForTimeout(500);

  await page.evaluate(() => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
    const stats = (xs) => {
      const s = [...xs].sort((a, b) => a - b);
      const at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
      return { n: s.length, median: +at(0.5).toFixed(1), p95: +at(0.95).toFixed(1), max: +s[s.length - 1].toFixed(1) };
    };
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
    globalThis.__perfScroll = async () => {
      const el = document.querySelector('[data-surface="timeline"]');
      el.scrollTop = 0;
      el.scrollLeft = 0;
      const v = await globalThis.__perfDrive(90, () => (el.scrollTop += 90));
      const h = await globalThis.__perfDrive(90, () => (el.scrollLeft += 40));
      el.scrollTop = 0;
      el.scrollLeft = 0;
      return { v, h };
    };
    const st = () => globalThis.__sqStore.getState();
    globalThis.__perfEdits = async () => {
      const { leafIds, col } = globalThis.__perfFixture;
      const target = leafIds[Math.floor(leafIds.length / 3)];
      const edit = await globalThis.__perfLatency(8, (i) => st().setCell(target, col.duration, i % 2 ? "4d" : "9d"));
      const undo = await globalThis.__perfLatency(8, (i) => (i % 2 ? st().redo() : st().undo()));
      return { edit, undo };
    };
  });

  const plain = await page.evaluate(async () => ({ scroll: await globalThis.__perfScroll(), ...(await globalThis.__perfEdits()) }));
  await shot("plain");

  // ── a scenario's ghost bars on the Gantt ──
  const ghost = await page.evaluate(async () => {
    const st = () => globalThis.__sqStore.getState();
    const show = await globalThis.__perfLatency(1, () => st().setCompareScenario(st().sheet.scenarios[0].id));
    return { show, scroll: await globalThis.__perfScroll(), ...(await globalThis.__perfEdits()) };
  });
  await shot("ghost");
  await page.evaluate(() => globalThis.__sqStore.getState().setCompareScenario(null));

  // ── editing inside a scenario ──
  const inScenario = await page.evaluate(async () => {
    const st = () => globalThis.__sqStore.getState();
    const enter = await globalThis.__perfLatency(1, () => st().editScenario(st().sheet.scenarios[1].id));
    const edits = await globalThis.__perfEdits();
    const leave = await globalThis.__perfLatency(1, () => st().stopEditingScenario());
    return { enter, ...edits, leave };
  });

  // ── Compare scenarios, four versions ──
  const compare = await page.evaluate(async () => {
    const cmp = globalThis.__sqScenarioCompare;
    if (!cmp) return null;
    const ids = ["current", ...globalThis.__sqStore.getState().sheet.scenarios.map((s) => s.id)];
    const xs = [];
    for (let i = 0; i < 3; i++) {
      cmp.getState().close();
      await globalThis.__perfLatency(1, () => {});
      xs.push((await globalThis.__perfLatency(1, () => cmp.getState().show(ids))).median);
    }
    return xs;
  });
  expect(compare !== null, "the Compare view's store is reachable");
  await shot("compare");

  // ── the long task list draws the rows in view, and every row is reachable by scrolling ──
  const list = await page.evaluate(async () => {
    const frames = (n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    const view = document.querySelector("[data-scenario-compare]");
    const table = view.querySelector("[data-compare-tasks]");
    const drawn = () => [...table.querySelectorAll("[data-task-row]")];
    const total = Number(table.getAttribute("aria-rowcount") ?? 0) - 1;
    const atTop = drawn().length;
    const body = table.closest("div[style*='overflow']");
    body.scrollTop = body.scrollHeight;
    await frames(6);
    body.scrollTop = body.scrollHeight;
    await frames(6);
    const rows = drawn();
    const last = rows[rows.length - 1];
    const lastIndex = Number(last?.getAttribute("aria-rowindex") ?? 0) - 1;
    const r = last?.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    return { total, atTop, atBottom: rows.length, lastIndex, lastInView: !!r && r.bottom <= b.bottom + 1 && r.top >= b.top - 1 };
  });
  expect(list.total > 200 && list.atTop > 0 && list.atTop < list.total, `a long list draws some rows, not all (${list.atTop} of ${list.total})`);
  expect(list.lastIndex === list.total && list.lastInView, `scrolled to the end, the last task is drawn and in view (row ${list.lastIndex} of ${list.total})`);
  await shot("compare-bottom");

  console.log("PERF " + JSON.stringify({ open, plain, ghost, inScenario, compare, list }));
};
