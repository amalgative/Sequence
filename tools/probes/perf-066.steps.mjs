/**
 * PROBE — 0.6.6's features on a large programme in the real page, each timed from the browser's own
 * frames: the levelling review (propose, a tick, a re-proposal after an edit, Apply), working offline
 * (a 1,000-cell paste and a fill with the outbox written to the browser's storage, a restored queue on
 * connect, a colleague's 1,000 edits arriving), a colleague's shared scenario (open it to look at, the
 * grid scrolling with its comment counts, Compare), the Board by person, a Calendar drag, a saved view
 * applied — and the 0.6.5 pass's rows (edit, Undo/Redo, a scenario in and out, Compare).
 *
 *   PORT=1488 npx vite --port 1488 --strictPort &
 *   DISPLAY=:96 ROWS=5000 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/perf-066.steps.mjs --port 1488 --shots /tmp/perf-066
 *   lsof -ti:1488 -sTCP:LISTEN | xargs -r kill
 *
 * The programme is `test/perf/schedule066.ts` (the 0.6.5 fixture plus forty people, a Stage dropdown,
 * comments and a colleague's shared scenario), opened through `window.__sqStore.replaceSheet`. Driven
 * through the app's own dev handles (`__sqStore`, `__sqCollab`, `__sqComments`, `__sqLevelling`,
 * `__sqBoardView`, `__sqCalendarView`, `__sqResourcePool`, `__sqScenarioCompare`); the conductor is
 * the app's own module instance (Vite serves one copy per URL). A dev build: compare runs on the same
 * machine and build, never against another's numbers.
 *
 * ⚠ The collaboration rows use a socket driven from the page — never opened ("offline"), or opened
 * with a welcome and handshake pong ("live") — and the browser's real local storage for the outbox
 * (`defaultOutboxPersistence`), cleared at the end.
 *
 * Latency is from the change to the second frame after it — the change is on screen by then.
 * Prints one JSON line prefixed `PERF `.
 */
export default async ({ page, shot, expect }) => {
  const rows = Number(process.env.ROWS ?? 5000);
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });

  const open = await page.evaluate(async (n) => {
    const { schedule066 } = await import("/test/perf/schedule066.ts");
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
    const fx = schedule066({ rows: n });
    globalThis.__perfFixture = fx;
    globalThis.__sqResourcePool.setState({ pool: fx.pool });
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

  // ── helpers in the page ─────────────────────────────────────────────────────────────────────
  await page.evaluate(() => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
    const stats = (xs) => {
      const s = [...xs].sort((a, b) => a - b);
      const at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
      return { n: s.length, median: +at(0.5).toFixed(1), p95: +at(0.95).toFixed(1), max: +s[s.length - 1].toFixed(1) };
    };
    globalThis.__perfStats = stats;
    globalThis.__perfFrame = frame;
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
        await act(i);
        await frame();
        await frame();
        xs.push(performance.now() - t0);
      }
      return stats(xs);
    };
    /** Until `done()` is true, then two frames — from `t0`. */
    globalThis.__perfUntil = async (t0, done) => {
      for (let i = 0; i < 20000 && !done(); i++) await new Promise((r) => setTimeout(r, 2));
      await frame();
      await frame();
      return +(performance.now() - t0).toFixed(1);
    };
    /** A socket the page drives. `open()` is the room's handshake — the welcome, then the pong. */
    globalThis.__perfSocket = (sheetId) => {
      const s = {
        onopen: null,
        onclose: null,
        onerror: null,
        onmessage: null,
        send(data) {
          if (JSON.parse(data).t === "ping") queueMicrotask(() => s.deliver({ t: "pong" }));
        },
        close() {},
        deliver(frame) {
          s.onmessage?.({ data: JSON.stringify(frame) });
        },
        open() {
          s.onopen?.();
          s.deliver({ t: "welcome", clientId: "ME", snapshot: { room: "project:perf066", clock: 1, sheet: { [sheetId]: { rows: [], cells: [], derivedColumnIds: [], columns: [] } } }, members: [], clock: 1 });
        },
      };
      return s;
    };
    globalThis.__perfConnect = (socket) =>
      globalThis.__sqCollab.getState().connect({
        store: globalThis.__sqStore,
        url: "ws://perf066",
        room: "project:perf066",
        sheetId: String(globalThis.__sqStore.getState().sheet.id),
        token: "",
        author: "perf066@example.com#a1",
        clientId: "ME",
        identity: "perf066@example.com",
        name: "Perf",
        color: "#f00",
        connect: () => socket,
        timer: { set: () => 0, clear: () => {} },
      });
  });
  // ── levelling ───────────────────────────────────────────────────────────────────────────────
  const levelling = await page.evaluate(async () => {
    const { conductor } = await import("/src/conductor/actions.ts");
    const st = () => globalThis.__sqStore.getState();
    const lv = () => globalThis.__sqLevelling.getState();
    // Open the review: it proposes for the sheet on screen.
    let t0 = performance.now();
    await conductor.dispatch("schedule.levelReview", {});
    const propose = await globalThis.__perfUntil(t0, () => lv().proposal !== null);
    const moves = lv().proposal?.moves.length ?? 0;
    const ids = lv().proposal?.moves.map((m) => m.rowId) ?? [];
    const tick = await globalThis.__perfLatency(6, (i) => lv().toggle(ids[i % Math.max(1, ids.length)]));
    // An edit while reviewing: the review proposes again for the new sheet, keeping the ticks.
    const was = lv().proposal;
    const { col, leafIds } = globalThis.__perfFixture;
    t0 = performance.now();
    st().setCell(leafIds[7], col.trade, "Edited while reviewing");
    const repropose = await globalThis.__perfUntil(t0, () => lv().proposal !== was && lv().basis?.sheet === st().sheet);
    globalThis.__perfBeforeApply = st().sheet;
    return { moves, propose, tick, repropose };
  });
  expect(levelling.moves > 0, `levelling proposed moves (${levelling.moves})`);
  await shot("levelling");
  // Apply — the review's own button, its web confirmation accepted — until the review has closed.
  page.once("dialog", (d) => void d.accept());
  await page.evaluate(() => (globalThis.__perfT0 = performance.now()));
  await page.click("[data-levelling-apply]");
  const applied = await page.evaluate(async () => {
    const apply = await globalThis.__perfUntil(globalThis.__perfT0, () => !globalThis.__sqLevelling.getState().open);
    const st = globalThis.__sqStore.getState();
    const changed = st.sheet !== globalThis.__perfBeforeApply;
    st.undo();
    return { apply, changed };
  });
  levelling.apply = applied.apply;
  expect(applied.changed, "levelling applied");

  // ── offline ─────────────────────────────────────────────────────────────────────────────────
  const offline = await page.evaluate(async () => {
    const st = () => globalThis.__sqStore.getState();
    const collab = () => globalThis.__sqCollab.getState();
    const { leafIds, col, sheet } = globalThis.__perfFixture;
    const tsv = (k) => Array.from({ length: 1000 }, (_, i) => `${((i + k) % 9) + 1}d`).join("\n");
    const out = {};
    // No session, for comparison.
    out.pasteNoSession = await globalThis.__perfLatency(3, (i) => st().pasteAt(tsv(i), leafIds[200], col.duration));
    st().replaceSheet(sheet);
    globalThis.__perfConnect(globalThis.__perfSocket(String(sheet.id))); // never opened: offline
    out.pasteOffline = await globalThis.__perfLatency(3, (i) => st().pasteAt(tsv(i + 5), leafIds[200], col.duration));
    out.fillOffline = await globalThis.__perfLatency(3, (i) => st().fillDown(leafIds[100 + i], col.trade, 1000));
    out.storageKB = Math.round(Object.keys(localStorage).filter((k) => k.startsWith("amalgative-collab-outbox")).reduce((n, k) => n + localStorage.getItem(k).length, 0) / 1024);
    collab().disconnect();
    for (const k of Object.keys(localStorage)) if (k.startsWith("amalgative-collab-outbox")) localStorage.removeItem(k);
    // One 1,000-cell paste offline, left waiting when the session ends; a new session restores it.
    st().replaceSheet(sheet);
    globalThis.__perfConnect(globalThis.__perfSocket(String(sheet.id)));
    st().pasteAt(tsv(11), leafIds[200], col.duration);
    out.waiting = collab().pendingCount;
    collab().disconnect();
    st().replaceSheet(sheet);
    let t0 = performance.now();
    globalThis.__perfConnect(globalThis.__perfSocket(String(sheet.id)));
    out.restore = await globalThis.__perfUntil(t0, () => true);
    out.restored = collab().pendingCount;
    collab().disconnect();
    for (const k of Object.keys(localStorage)) if (k.startsWith("amalgative-collab-outbox")) localStorage.removeItem(k);
    // Live: a colleague's 1,000 edits arrive as two 500-op frames.
    st().replaceSheet(sheet);
    const sock = globalThis.__perfSocket(String(sheet.id));
    globalThis.__perfConnect(sock);
    sock.open();
    await new Promise((r) => setTimeout(r, 20));
    const ops = (j) =>
      Array.from({ length: 500 }, (_, i) => ({ kind: "cell", sheetId: String(sheet.id), rowId: leafIds[(j * 500 + i) % leafIds.length], columnId: i % 2 ? col.trade : col.duration, value: i % 2 ? `Kim ${j}.${i}` : `${(i % 9) + 1}d`, ts: 9000 + j * 500 + i, author: "kim@example.com#k" }));
    t0 = performance.now();
    sock.deliver({ t: "sheetOp", ops: ops(0), from: "kim", clock: 2 });
    sock.deliver({ t: "sheetOp", ops: ops(1), from: "kim", clock: 3 });
    out.colleague1000 = await globalThis.__perfUntil(t0, () => true);
    collab().disconnect();
    for (const k of Object.keys(localStorage)) if (k.startsWith("amalgative-collab-outbox")) localStorage.removeItem(k);
    st().replaceSheet(sheet);
    return out;
  });
  expect(offline.waiting >= 900, `the offline paste was queued (${offline.waiting})`);
  expect(offline.restored === offline.waiting, `the queue was restored on connect (${offline.restored} of ${offline.waiting})`);
  await shot("offline");

  // ── a colleague's shared scenario ───────────────────────────────────────────────────────────
  const shared = await page.evaluate(async () => {
    const { assembleSharedScenario } = await import("/src/model/scenarioShare.ts");
    const st = () => globalThis.__sqStore.getState();
    const fx = globalThis.__perfFixture;
    globalThis.__sqComments.getState().load(fx.comments);
    const parts = new Map(fx.shared.parts.map((p, i) => [i + 1, p]));
    parts.set(0, fx.shared.header);
    const a = assembleSharedScenario(fx.shared.scenarioId, fx.shared.header, parts);
    // A colleague's copy of the first scenario's id, so the comment threads fixture applies.
    const theirs = { ...a.shared, scenario: { ...a.shared.scenario } };
    let t0 = performance.now();
    st().applyRemoteScenario(fx.shared.scenarioId, theirs, false);
    const arrive = await globalThis.__perfUntil(t0, () => true);
    t0 = performance.now();
    const refused = st().viewScenario(fx.shared.scenarioId);
    const look = await globalThis.__perfUntil(t0, () => true);
    // The timeline's vertical scroll carries the grid's rows with it (perf-065's scroll).
    const scroller = document.querySelector('[data-surface="timeline"]');
    scroller.scrollTop = 0;
    const scroll = await globalThis.__perfDrive(90, () => (scroller.scrollTop += 90));
    scroller.scrollTop = 0;
    const leave = await globalThis.__perfLatency(1, () => st().stopEditingScenario());
    // Compare against the room's scenario.
    const cmp = globalThis.__sqScenarioCompare;
    cmp.getState().close();
    await globalThis.__perfFrame();
    const compare = await globalThis.__perfLatency(1, () => cmp.getState().show(["current", fx.shared.scenarioId]));
    cmp.getState().close();
    return { arrive, look, refused, scroll, leave, compare };
  });
  expect(shared.refused === null, `the room's scenario opened to look at (${shared.refused})`);
  await shot("shared");

  // ── Board, Calendar, a saved view ───────────────────────────────────────────────────────────
  const views = await page.evaluate(async () => {
    const { conductor } = await import("/src/conductor/actions.ts");
    const st = () => globalThis.__sqStore.getState();
    const board = globalThis.__sqBoardView.getState;
    let t0 = performance.now();
    await conductor.dispatch("view.board", {});
    const openBoard = await globalThis.__perfUntil(t0, () => !!document.querySelector("[data-board], [data-surface='board']"));
    const people = await globalThis.__perfLatency(1, () => board().setSwimlanesBy("@people"));
    const lanesOnly = await globalThis.__perfLatency(1, () => board().setSwimlanesBy(""));
    board().setSwimlanesBy("@people");
    await conductor.dispatch("view.save", { name: "Perf by person" });
    board().setSwimlanesBy("");
    const view = st().sheet.views.find((v) => v.name === "Perf by person");
    const applyView = view ? await globalThis.__perfLatency(1, () => st().applyView(view.id)) : null;
    await conductor.dispatch("view.board", {});
    t0 = performance.now();
    await conductor.dispatch("view.calendar", {});
    const openCalendar = await globalThis.__perfUntil(t0, () => !!document.querySelector("[data-cal-row]"));
    return { openBoard, people, lanesOnly, applyView, openCalendar };
  });
  await shot("calendar");
  // A drag across six days on the busiest week shown: each day the pointer reaches is a re-plan.
  const span = await page.$("[data-cal-row]");
  let drag = null;
  if (span) {
    const box = await span.boundingBox();
    const cell = await page.$("[data-day]");
    const cellBox = await cell.boundingBox();
    const x0 = box.x + Math.min(20, box.width / 2);
    const y0 = box.y + box.height / 2;
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    const deltas = [];
    for (let i = 1; i <= 6; i++) {
      const t = await page.evaluate(() => performance.now());
      await page.mouse.move(x0 + i * cellBox.width, y0, { steps: 2 });
      const done = await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now())))));
      deltas.push(done - t);
    }
    await shot("calendar-drag");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    drag = await page.evaluate((xs) => globalThis.__perfStats(xs), deltas);
  }
  expect(drag !== null, "a calendar span was there to drag");
  await page.evaluate(async () => {
    const { conductor } = await import("/src/conductor/actions.ts");
    await conductor.dispatch("view.calendar", {});
  });

  // ── the 0.6.5 pass's rows, re-checked ───────────────────────────────────────────────────────
  const recheck = await page.evaluate(async () => {
    const st = () => globalThis.__sqStore.getState();
    const { leafIds, col } = globalThis.__perfFixture;
    const target = leafIds[Math.floor(leafIds.length / 3)];
    const edit = await globalThis.__perfLatency(8, (i) => st().setCell(target, col.duration, i % 2 ? "4d" : "9d"));
    const undo = await globalThis.__perfLatency(8, (i) => (i % 2 ? st().redo() : st().undo()));
    const enter = await globalThis.__perfLatency(1, () => st().editScenario(st().sheet.scenarios[1].id));
    const leave = await globalThis.__perfLatency(1, () => st().stopEditingScenario());
    const cmp = globalThis.__sqScenarioCompare;
    const ids = ["current", ...st().sheet.scenarios.map((s) => s.id)];
    const xs = [];
    for (let i = 0; i < 3; i++) {
      cmp.getState().close();
      await globalThis.__perfLatency(1, () => {});
      xs.push((await globalThis.__perfLatency(1, () => cmp.getState().show(ids))).median);
    }
    cmp.getState().close();
    return { edit, undo, enter, leave, compare: xs };
  });

  console.log("PERF " + JSON.stringify({ open, levelling, offline, shared, views, drag, recheck }));
};
