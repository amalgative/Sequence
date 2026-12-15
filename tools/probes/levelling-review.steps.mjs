/**
 * PROBE — Levelling you approve (0.6.6): the review, the ghost bars, the load chart, Apply, Undo,
 * and a scenario.
 *
 *   PORT=1499 npx vite --port 1499 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/levelling-review.steps.mjs --port 1499 --shots /tmp/levelling-review
 *   lsof -ti:1499 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example, made to over-allocate through the app's own store (`__sqStore`,
 * `__sqResourcePool`): resourcing on; A. Mason on Excavate, Blinding (its predecessor cleared, so it
 * starts with Excavate) and Rebar and formwork; B. Carter on two new unlinked 3-day tasks.
 *   1. The load chart under the Gantt lists A. Mason's over-capacity periods IN WORDS and marks them.
 *   2. Its "Level this person…" opens the review for A. Mason only: one move, Excavate, inside float.
 *      Focus is in the review. Esc closes it and nothing changed.
 *   3. Schedule ▸ Level resources… opens it for everyone: two moves, both ticked, the summary says so,
 *      and the Gantt draws a ghost bar under each moved row.
 *      axe finds nothing serious in the review or the load pane, in the light and the dark theme.
 *   4. Unticking one: the summary says 1 of 2 and the ghost bars follow; the load chart shows the
 *      proposal with the load now dashed.
 *   5. Apply: the web asks first (accepted here); one move lands as one undo step; the notice says so;
 *      Undo puts it back.
 *   6. Inside a scenario: the review says it is the scenario; applying leaves the live rows alone.
 *
 * LOOK AT THE SHOTS: the ghost bars must sit under the rows that move, at their new dates, and the
 * review must not cover what it is about.
 */
import { openWorkedExample, collectErrors, menu } from "./sweep-lib.mjs";
import { axe, describe as describeAxe, setTheme } from "./a11y-lib.mjs";

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.accept();
  });
  await openWorkedExample(page);
  const frames = (n = 4) =>
    page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

  // ── set-up, through the app's own store ──────────────────────────────────────
  const ids = await page.evaluate(() => {
    const st = () => globalThis.__sqStore.getState();
    const pool = globalThis.__sqResourcePool.getState();
    const mason = pool.add("person", "A. Mason");
    const carter = pool.add("person", "B. Carter");
    st().setResourcingEnabled(true);
    const name = st().sheet.columns[0].id;
    const dur = st().sheet.columns.find((c) => c.system === "duration").id;
    const pred = st().sheet.columns.find((c) => c.system === "predecessors").id;
    const row = (n) => st().sheet.rows.find((r) => r.cells[name] === n);
    st().setCell(row("Blinding").id, pred, null);
    const last = st().sheet.rows[st().sheet.rows.length - 1].id;
    const scaffold = st().addRow(last, "below");
    st().setCell(scaffold, name, "Scaffold");
    st().setCell(scaffold, dur, "3d");
    const hoarding = st().addRow(scaffold, "below");
    st().setCell(hoarding, name, "Hoarding");
    st().setCell(hoarding, dur, "3d");
    const asg = (rid) => ({ id: "asg_" + Math.random().toString(16).slice(2, 14), resourceId: rid, unitKind: "percent", units: 100, driving: true, rate: null, from: null, to: null });
    for (const n of ["Excavate", "Blinding", "Rebar and formwork"]) st().assign(row(n).id, asg(mason.id));
    for (const n of ["Scaffold", "Hoarding"]) st().assign(row(n).id, asg(carter.id));
    return { mason: mason.id, carter: carter.id, excavate: String(row("Excavate").id), scaffold: String(scaffold), hoarding: String(hoarding), past: st().past.length };
  });
  const assigned = await page.evaluate(() => Object.values(globalThis.__sqStore.getState().sheet.assignments).flat().length);
  expect(assigned === 5, `five assignments made (found ${assigned})`);

  // ── 1. the load chart, in words ──────────────────────────────────────────────
  await page.evaluate((id) => {
    const lv = globalThis.__sqResourceLoad.getState();
    lv.setResource(id);
    lv.setUnit("day");
    lv.setShown(true);
  }, ids.mason);
  await page.locator("[data-resource-load]").waitFor({ state: "visible", timeout: 5000 });
  await frames();
  const periods = (await page.locator("[data-load-over-periods]").innerText().catch(() => "")).trim();
  expect(/Over capacity:/.test(periods) && /2026-01-05/.test(periods) && /200% of 100%/.test(periods), `over-capacity periods are listed in words: ${JSON.stringify(periods)}`);
  const chartName = await page.locator("[data-load-chart]").getAttribute("aria-label");
  expect(/over capacity 2026-01-05/.test(chartName ?? ""), `the chart's accessible name says it too: ${JSON.stringify(chartName)}`);
  await shot("1-load-chart-before");

  // ── 2. Level this person — and Esc cancels ───────────────────────────────────
  await page.locator("[data-load-level-person]").click();
  const review = page.locator("[data-levelling-review]");
  await review.waitFor({ state: "visible", timeout: 5000 });
  await page.waitForFunction(() => globalThis.__sqLevelling.getState().proposal !== null, null, { timeout: 5000 });
  await frames();
  const personMoves = await page.evaluate(() => globalThis.__sqLevelling.getState().proposal.moves.map((m) => m.name));
  expect(JSON.stringify(personMoves) === JSON.stringify(["Excavate"]), `Level this person: A. Mason's one move (${JSON.stringify(personMoves)})`);
  const focusIn = await page.evaluate(() => !!document.activeElement?.closest("[data-levelling-review]"));
  expect(focusIn, "focus moved into the review when it opened");
  const people = await page.evaluate(() => globalThis.__sqLevelling.getState().options.resourceIds);
  expect(people.length === 1 && people[0] === ids.mason, "the review is for A. Mason only");
  await shot("2-level-this-person");
  const panelsBefore = await page.locator(".dv-tab").count();
  await page.keyboard.press("Escape");
  await frames();
  expect((await review.count()) === 0, "Esc inside the review closed it");
  expect((await page.locator(".dv-tab").count()) === panelsBefore, "and closed no dock panel under it");
  const unchanged = await page.evaluate((n) => globalThis.__sqStore.getState().past.length === n, ids.past);
  expect(unchanged, "cancelling changed nothing — no undo entry");

  // ── 3. Schedule ▸ Level resources… ───────────────────────────────────────────
  await menu(page, "Schedule", "Level resources…");
  await review.waitFor({ state: "visible", timeout: 5000 });
  await page.waitForFunction(() => globalThis.__sqLevelling.getState().proposal?.moves.length >= 1, null, { timeout: 5000 });
  await frames(6);
  const moves = await page.evaluate(() => globalThis.__sqLevelling.getState().proposal.moves.map((m) => ({ id: m.rowId, name: m.name, after: m.after.start, wd: m.delayWorkingDays })));
  expect(moves.length === 2, `two moves for everyone: ${JSON.stringify(moves)}`);
  const summary1 = (await page.locator("[data-levelling-summary]").innerText()).trim();
  expect(/^2 of 2 moves accepted\./.test(summary1), `the summary says both are ticked: ${JSON.stringify(summary1)}`);
  const ghosts1 = await page.evaluate(() => [...globalThis.__sqGantt.baselineBars.current.keys()]);
  expect(moves.every((m) => ghosts1.includes(m.id)), `a ghost bar under each moved row (${JSON.stringify(ghosts1)})`);
  await shot("3-review-all-ticked");

  // The timeline's sentence speaks of the move the ghost bar draws — not a variance against it.
  const spoken = await page.evaluate((ex) => {
    const st = globalThis.__sqStore.getState();
    st.select(ex, st.sheet.columns[0].id);
    return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res(document.querySelector('[data-surface="timeline"]')?.getAttribute("aria-label") ?? ""))));
  }, ids.excavate);
  expect(/levelling would finish it \d+ days later/.test(spoken) && !/against the levelling proposal/.test(spoken), `the timeline says what levelling would do to the selected row: ${JSON.stringify(spoken)}`);

  // axe on the review and the load pane, in both themes (the 0.6.5 re-walk's standard).
  for (const theme of ["Light", "Dark"]) {
    expect(await setTheme(page, theme), `the ${theme} theme can be chosen`);
    await frames();
    for (const scope of ["[data-levelling-review]", "[data-resource-load]"]) {
      const v = await axe(page, { scope });
      expect(v.length === 0, `axe (${theme}) finds nothing serious in ${scope}${v.length ? `:\n${describeAxe(v)}` : ""}`);
    }
    if (theme === "Light") await shot("3b-review-light");
  }

  // ── 4. untick one ────────────────────────────────────────────────────────────
  const carterMove = moves.find((m) => m.id === ids.scaffold || m.id === ids.hoarding);
  expect(!!carterMove, "one of B. Carter's tasks is a move");
  await review.getByRole("checkbox", { name: new RegExp(`^${carterMove.name}`) }).uncheck();
  await frames(6);
  const summary2 = (await page.locator("[data-levelling-summary]").innerText()).trim();
  expect(/^1 of 2 moves accepted\./.test(summary2) && /over-allocated day/.test(summary2), `the summary follows the tick: ${JSON.stringify(summary2)}`);
  const ghosts2 = await page.evaluate(() => [...globalThis.__sqGantt.baselineBars.current.keys()]);
  expect(!ghosts2.includes(carterMove.id) && ghosts2.includes(ids.excavate), `the unticked move's ghost went, Excavate's stayed (${JSON.stringify(ghosts2)})`);
  const left = (await page.locator("[data-levelling-unresolved]").innerText().catch(() => "")).trim();
  expect(/You left out the move of/.test(left), `what the unticked move leaves is listed, with why: ${JSON.stringify(left.slice(0, 200))}`);
  expect((await page.locator("[data-load-proposal-toggle]").count()) === 1, "the load chart offers the proposal view");
  const proposalNote = (await page.locator("[data-load-proposal]").innerText().catch(() => "")).trim();
  expect(/With the levelling moves you have accepted/.test(proposalNote), `the load chart is showing the proposal: ${JSON.stringify(proposalNote)}`);
  await shot("4-one-unticked");

  // ── 5. Apply, then Undo ──────────────────────────────────────────────────────
  const pastBefore = await page.evaluate(() => globalThis.__sqStore.getState().past.length);
  await page.locator("[data-levelling-apply]").click();
  await page.waitForFunction(() => !globalThis.__sqLevelling.getState().open, null, { timeout: 5000 });
  await frames();
  expect(dialogs.some((m) => /Apply 1 move from the levelling proposal/.test(m)), `the web asked first: ${JSON.stringify(dialogs)}`);
  const after = await page.evaluate((ex) => {
    const s = globalThis.__sqStore.getState();
    const c = s.sheet.columns.find((x) => x.system === "constraint").id;
    const row = (id) => s.sheet.rows.find((r) => String(r.id) === id);
    return { past: s.past.length, excavate: row(ex).cells[c] ?? null, start: s.derived.tasks.get(ex).start };
  }, ids.excavate);
  expect(after.past === pastBefore + 1, `one undo step (${pastBefore} → ${after.past})`);
  expect(after.excavate === "startNoEarlierThan" && after.start === moves.find((m) => m.id === ids.excavate).after, `Excavate moved where the review said: ${JSON.stringify(after)}`);
  const notice = (await page.locator("body").innerText()).match(/Levelling applied[^\n]*/)?.[0] ?? "";
  expect(/Levelling applied — 1 task moved/.test(notice), `the notice says what happened: ${JSON.stringify(notice)}`);
  const focusAfter = await page.evaluate(() => document.activeElement && document.activeElement !== document.body);
  expect(focusAfter, "focus did not drop to <body> when the review went");
  await shot("5-applied");
  await page.evaluate(() => globalThis.__sqStore.getState().undo());
  await frames();
  const undone = await page.evaluate((ex) => {
    const s = globalThis.__sqStore.getState();
    const c = s.sheet.columns.find((x) => x.system === "constraint").id;
    return s.sheet.rows.find((r) => String(r.id) === ex).cells[c] ?? null;
  }, ids.excavate);
  expect(undone !== "startNoEarlierThan", `one Undo put it back (${JSON.stringify(undone)})`);

  // ── 6. inside a scenario ─────────────────────────────────────────────────────
  const liveRows = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const scn = st.forkScenario("Recovery", "2026-10-20T00:00:00Z");
    st.editScenario(scn.id);
    return JSON.stringify(globalThis.__sqStore.getState().scenarioEdit.live.rows);
  });
  await menu(page, "Schedule", "Level resources…");
  await review.waitFor({ state: "visible", timeout: 5000 });
  await page.waitForFunction(() => globalThis.__sqLevelling.getState().proposal?.moves.length >= 1, null, { timeout: 5000 });
  await frames();
  const scope = (await page.locator("[data-levelling-scope]").innerText()).trim();
  expect(/^On scenario “Recovery”/.test(scope), `the review says it is levelling the scenario: ${JSON.stringify(scope)}`);
  await shot("6-scenario-review");
  await page.locator("[data-levelling-apply]").click();
  await page.waitForFunction(() => !globalThis.__sqLevelling.getState().open, null, { timeout: 5000 });
  const iso = await page.evaluate((live) => {
    const s = globalThis.__sqStore.getState();
    const c = s.sheet.columns.find((x) => x.system === "constraint").id;
    return {
      liveSame: JSON.stringify(s.scenarioEdit.live.rows) === live,
      scenarioMoved: s.sheet.rows.some((r) => r.cells[c] === "startNoEarlierThan"),
    };
  }, liveRows);
  expect(iso.scenarioMoved, "the scenario took the moves");
  expect(iso.liveSame, "the live schedule's rows are untouched");
  await page.evaluate(() => globalThis.__sqStore.getState().stopEditingScenario());

  expect(errors.length === 0, `no console errors: ${JSON.stringify(errors)}`);
};
