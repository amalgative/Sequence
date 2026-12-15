/**
 * PROBE — Compare scenarios (0.6.5): the current schedule beside a scenario, the scenario drawn on
 * the Gantt as ghost bars, and Adopt as one undo step.
 *
 *   PORT=1497 npx vite --port 1497 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/scenario-compare.steps.mjs --port 1497 --shots /tmp/scenario-compare
 *   lsof -ti:1497 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example:
 *   1. Scenarios panel ▸ fork "As planned" through its own field and button.
 *   2. Lengthen Strip formwork in the CURRENT schedule (2d → 5d), so the two differ near the end
 *      and the tasks before it do not.
 *   3. Scenarios panel ▸ Compare scenarios… → the view: both finishes, "N days earlier" on the
 *      scenario, Strip formwork in the task list; unticking "Only changed tasks" lists more rows.
 *   4. Show on the Gantt → the view closes, the status bar names the ghost bars, and the Gantt's
 *      thin bar under Strip formwork is the scenario's 2 days, shorter than the live 5-day bar.
 *   5. Status bar ▸ Compare… ▸ Adopt this scenario… → the confirmation says what changes; Adopt →
 *      the finish is the scenario's again. One Undo → back to the lengthened schedule.
 *
 * LOOK AT THE SHOTS: the summary table must read as a table, the task list must say what changed in
 * words, and nothing on screen may cite a document.
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    await d.dismiss();
  });
  await openWorkedExample(page);
  const frames = (n = 3) =>
    page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const finish = () => page.evaluate(() => globalThis.__sqStore.getState().derived.projectFinish);
  const stripId = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    return st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === "Strip formwork").id;
  });

  // ── 1. Fork through the panel ───────────────────────────────────────────────────────────────
  await page.locator('[data-panel="scenarios"]').first().click();
  await page.getByPlaceholder("Recovery — 6 week pull…").fill("As planned");
  await page.getByRole("button", { name: "Fork this schedule" }).click();
  const scenarios = await page.evaluate(() => globalThis.__sqStore.getState().sheet.scenarios.map((s) => s.name));
  expect(scenarios.includes("As planned"), `the scenario was forked (${scenarios.join(", ")})`);
  const plannedFinish = await finish();

  // ── 2. The current schedule moves on ────────────────────────────────────────────────────────
  await page.evaluate((id) => {
    const st = globalThis.__sqStore.getState();
    st.setCell(id, st.sheet.columns.find((c) => c.system === "duration").id, "5d");
  }, stripId);
  await frames(4);
  const lengthened = await finish();
  expect(lengthened > plannedFinish, `lengthening Strip formwork moves the finish (${plannedFinish} → ${lengthened})`);

  // ── 3. The Compare view ─────────────────────────────────────────────────────────────────────
  await page.getByRole("button", { name: "Compare scenarios…" }).click();
  const view = page.locator("[data-scenario-compare]");
  await view.waitFor({ state: "visible", timeout: 3000 });
  const summary = (await view.locator("[data-compare-summary]").innerText()).replace(/\s+/g, " ");
  expect(/Current schedule/.test(summary) && /As planned/.test(summary), `the summary names both versions (${summary.slice(0, 160)})`);
  expect(summary.includes(lengthened) && summary.includes(plannedFinish), `both finishes are shown (${summary.slice(0, 240)})`);
  expect(/\d+ days? earlier/.test(summary), "the scenario's finish says how much earlier it is");
  const tasks = view.locator("[data-compare-tasks]");
  const changedRows = await tasks.locator("[data-task-row]").count();
  expect((await tasks.locator(`[data-task-row="${stripId}"]`).count()) === 1, "Strip formwork is in the list of changed tasks");
  const stripWords = (await tasks.locator(`[data-task-row="${stripId}"] [data-change]`).innerText()).trim();
  expect(/duration −3d/.test(stripWords), `Strip formwork's change is said in words (${stripWords})`);
  await view.getByLabel("Only changed tasks").uncheck();
  const allRows = await tasks.locator("[data-task-row]").count();
  expect(allRows > changedRows, `unticking Only changed tasks lists the rest (${changedRows} → ${allRows})`);
  const text = await view.innerText();
  expect(!/§|spec\.md|ROADMAP/.test(text), "plain words, no document reference");
  await shot("compare-view");

  // ── 4. On the Gantt ─────────────────────────────────────────────────────────────────────────
  await view.getByRole("button", { name: "Show on the Gantt" }).click();
  await view.waitFor({ state: "detached", timeout: 3000 });
  const overlay = page.locator("[data-scenario-overlay]");
  await overlay.waitFor({ state: "visible", timeout: 3000 });
  expect(/As planned/.test(await overlay.innerText()), "the status bar names the scenario the ghost bars are");
  await frames(6);
  const bars = await page.evaluate((id) => {
    const g = globalThis.__sqGantt;
    return { live: g.boxes.current.get(id)?.width ?? null, ghost: g.baselineBars.current.get(id)?.width ?? null, px: g.pxPerDay };
  }, stripId);
  expect(bars.ghost !== null && bars.live !== null, `Strip formwork has a ghost bar under it (${JSON.stringify(bars)})`);
  expect(bars.ghost < bars.live, `the ghost is the scenario's shorter Strip formwork (${JSON.stringify(bars)})`);
  await shot("gantt-ghost");

  // ── 5. Adopt, then Undo ─────────────────────────────────────────────────────────────────────
  await overlay.getByRole("button", { name: "Compare…" }).click();
  await view.waitFor({ state: "visible", timeout: 3000 });
  await view.getByRole("button", { name: "Adopt this scenario…" }).first().click();
  const confirm = view.locator("[data-adopt-confirm]");
  await confirm.waitFor({ state: "visible", timeout: 3000 });
  const said = (await confirm.innerText()).replace(/\s+/g, " ");
  expect(/Adopting "As planned"/.test(said) && /finish moves/.test(said) && /One Undo puts it back/.test(said), `the confirmation says what changes (${said})`);
  await shot("adopt-confirm");
  await confirm.getByRole("button", { name: 'Adopt "As planned"' }).click();
  await frames(6);
  expect((await finish()) === plannedFinish, `adopting puts the scenario's finish back (${await finish()})`);
  const note = (await view.locator("[data-compare-note]").innerText()).trim();
  expect(/Adopted "As planned"/.test(note), `the view says what it did (${note})`);
  await shot("adopted");
  await view.getByRole("button", { name: "Close" }).click();
  await page.evaluate(() => globalThis.__sqStore.getState().undo());
  await frames(6);
  expect((await finish()) === lengthened, `one Undo brings the lengthened schedule back (${await finish()})`);
  await page.locator("[data-scenario-overlay]").getByRole("button", { name: "Stop showing the scenario on the Gantt" }).click();
  expect((await page.locator("[data-scenario-overlay]").count()) === 0, "Stop takes the ghost bars off");
  expect(dialogs.length === 0, `no browser dialog (${dialogs.join(" | ")})`);
};
