/**
 * PROBE — Recurring tasks (0.6.5): Insert ▸ Recurring task…, Insert ▸ Change how it repeats…
 *
 *   PORT=1541 npm run dev &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/recurring-tasks.steps.mjs --port 1541
 *   lsof -ti:1541 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example (starts Mon 5 Jan 2026), with Blinding selected:
 *   1. Insert ▸ Recurring task… → name "Site meeting", Weekly, tick Thursday as well as Monday, from
 *      2026-01-05, 6 times → the preview lists 2026-01-05, 01-08, 01-12, 01-15, 01-19, 01-22; Insert.
 *      → one new line "Site meeting" with ↻ beside it (the pattern in words on hover), folded, with
 *      six marks on its Gantt line; six occurrence rows under it, each scheduled on its date; one
 *      undo step; a notice in plain words.
 *   2. Unfold it, record progress on the first occurrence (an actual start), then Insert ▸ Change how
 *      it repeats… with the THIRD occurrence selected → the dialog opens filled in; untick Thursday,
 *      tick Wednesday, Change → the first stays on 2026-01-05, the rest move to Mondays and
 *      Wednesdays after it, keeping their rows; one undo step.
 *   3. Undo → back to Mondays and Thursdays.
 *   4. With an ordinary row selected, Change how it repeats… says to select a recurring task.
 *
 * ⚠ The Gantt is a CANVAS: marks come from `recurringMarks`-shaped geometry; LOOK AT THE SHOTS.
 */
import { openWorkedExample, menu, tidy, collectErrors } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    await d.dismiss();
  });
  await openWorkedExample(page);
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

  const series = () =>
    page.evaluate(() => {
      const s = globalThis.__sqStore.getState();
      const name = s.sheet.columns[0].id;
      const entry = Object.entries(s.sheet.recurrences)[0];
      if (!entry) return null;
      const [id, rec] = entry;
      return {
        id,
        past: s.past.length,
        collapsed: s.view.collapsed.has(id),
        weekdays: rec.weekdays,
        occurrences: s.sheet.rows
          .filter((r) => r.parentId === id)
          .map((r) => ({ id: r.id, name: r.cells[name], start: s.derived?.tasks.get(r.id)?.start ?? null })),
      };
    });
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? (await n.innerText()).split("\n")[0] : null;
  };
  const recurrenceDialog = page.locator('[role="dialog"]').filter({ has: page.locator("[data-recurrence-dialog]") });

  // ── 1. Insert one ────────────────────────────────────────────────────────────────────────────
  const pastBefore = await page.evaluate(() => globalThis.__sqStore.getState().past.length);
  await menu(page, "Insert", "Recurring task…");
  await recurrenceDialog.waitFor({ timeout: 3000 });
  await page.getByLabel("Recurring task name").fill("Site meeting");
  await recurrenceDialog.getByLabel("Weekly").check();
  await recurrenceDialog.getByLabel("Thursday", { exact: true }).check();
  await page.getByLabel("Starts").fill("2026-01-05");
  await page.getByLabel("Number of times").fill("6");
  const preview = (await page.locator("[data-recurrence-preview]").innerText()).trim();
  console.log("preview:", preview);
  expect(preview.includes("Weekly on Monday and Thursday") && preview.includes("6 occurrences: 2026-01-05, 2026-01-08, 2026-01-12, 2026-01-15, 2026-01-19, 2026-01-22"), `the preview lists the dates (${preview})`);
  const dialogText = await recurrenceDialog.innerText();
  expect(!/§|spec\.md|ROADMAP|plan\.md/.test(dialogText), "plain words, no document reference");
  await shot("recurring-dialog");
  await recurrenceDialog.getByRole("button", { name: "Insert", exact: true }).click();
  await frames(6);
  let s = await series();
  console.log("after insert:", JSON.stringify(s));
  expect(!!s, "a recurring task exists");
  expect(s.past === pastBefore + 1, `one undo step (${s.past - pastBefore})`);
  expect(s.collapsed, "inserted folded");
  expect(s.occurrences.length === 6, `six occurrences (${s.occurrences.length})`);
  expect(
    s.occurrences.map((o) => o.start).join() === "2026-01-05,2026-01-08,2026-01-12,2026-01-15,2026-01-19,2026-01-22",
    `each scheduled on its date (${s.occurrences.map((o) => o.start).join()})`,
  );
  const marker = page.locator("[data-row-repeats]");
  expect((await marker.count()) === 1, "the grid shows ↻ beside the recurring task");
  const hover = await marker.first().getAttribute("title");
  expect(/^Repeats: Weekly on Monday and Thursday, from 2026-01-05, 6 times, 1 day each/.test(hover ?? ""), `its hover says the pattern (${hover})`);
  const n1 = await notice();
  console.log("notice:", n1);
  expect(/^Inserted "Site meeting" with 6 occurrences/.test(n1 ?? ""), `the notice says it (${n1})`);
  const bar = await page.evaluate((id) => globalThis.__sqGantt?.boxes.current.get(id) ?? null, s.id);
  expect(!!bar && bar.role === "summary", "the recurring task has its line on the Gantt");
  await shot("recurring-inserted-folded");
  await tidy(page);

  // ── 2. Progress the first, then change the pattern from an occurrence ───────────────────────
  await page.evaluate((id) => {
    const st = globalThis.__sqStore.getState();
    const c = new Set(st.view.collapsed);
    c.delete(id);
    st.setCollapsed(c);
  }, s.id);
  await page.evaluate(({ first }) => {
    const st = globalThis.__sqStore.getState();
    const col = st.sheet.columns.find((c) => c.system === "actualStart").id;
    st.setCell(first, col, "2026-01-05");
  }, { first: s.occurrences[0].id });
  await page.evaluate((third) => {
    const st = globalThis.__sqStore.getState();
    st.select(third, st.sheet.columns[0].id);
  }, s.occurrences[2].id);
  await frames(3);
  await shot("recurring-unfolded");
  const pastMid = (await series()).past;
  await menu(page, "Insert", "Change how it repeats…");
  await recurrenceDialog.waitFor({ timeout: 3000 });
  expect((await recurrenceDialog.getByLabel("Thursday", { exact: true }).isChecked()) === true, "the dialog opens with the task's own pattern");
  await recurrenceDialog.getByLabel("Thursday", { exact: true }).uncheck();
  await recurrenceDialog.getByLabel("Wednesday", { exact: true }).check();
  await shot("recurring-change-dialog");
  await recurrenceDialog.getByRole("button", { name: "Change", exact: true }).click();
  await frames(6);
  const edited = await series();
  console.log("after change:", JSON.stringify(edited));
  expect(edited.past === pastMid + 1, "the change is one undo step");
  expect(edited.occurrences[0].id === s.occurrences[0].id && edited.occurrences[0].start === "2026-01-05", "the started one stays where it was");
  expect(
    edited.occurrences.map((o) => o.start).join() === "2026-01-05,2026-01-07,2026-01-12,2026-01-14,2026-01-19,2026-01-21",
    `the rest move to Mondays and Wednesdays (${edited.occurrences.map((o) => o.start).join()})`,
  );
  expect(edited.occurrences.slice(1).map((o) => o.id).join() === s.occurrences.slice(1).map((o) => o.id).join(), "the same rows, moved");
  const n2 = await notice();
  console.log("notice:", n2);
  expect(/now repeats: Weekly on Monday and Wednesday/.test(n2 ?? "") && /1 already started or finished was kept/.test(n2 ?? ""), `the notice says what moved and what was kept (${n2})`);
  await shot("recurring-changed");

  // ── 3. Undo ─────────────────────────────────────────────────────────────────────────────────
  await page.evaluate(() => globalThis.__sqStore.getState().undo());
  await frames(4);
  const undone = await series();
  expect(undone.weekdays.join() === "1,4", `Undo puts Mondays and Thursdays back (${undone.weekdays})`);
  expect(undone.occurrences.map((o) => o.start).join() === "2026-01-05,2026-01-08,2026-01-12,2026-01-15,2026-01-19,2026-01-22", "with their dates");

  // ── 4. Change… on an ordinary row ───────────────────────────────────────────────────────────
  await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const row = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === "Blinding");
    st.select(row.id, st.sheet.columns[0].id);
  });
  await menu(page, "Insert", "Change how it repeats…");
  await frames(3);
  const n3 = await notice();
  expect(/Select a recurring task/.test(n3 ?? "") && (await recurrenceDialog.count()) === 0, `it says to select one, and opens nothing (${n3})`);

  expect(dialogs.length === 0, `no browser dialog (${dialogs.join(" | ")})`);
  expect(errors.length === 0, `no console errors (${errors.join(" | ")})`);
};
