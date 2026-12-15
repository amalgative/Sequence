/**
 * PROBE — a saved view remembers the Board's lanes and swimlanes and the Calendar's person (§6.3,
 * §6.4, §6.8; 0.6.6). Saved and applied through the Views panel a person uses (View ▸ Saved views…),
 * taken through the file format in between, and checked on the Board and the Calendar themselves.
 *
 *   PORT=1498 npx vite --port 1498 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/saved-views-board-calendar.steps.mjs --port 1498 --shots <dir>
 *   lsof -ti:1498 -sTCP:LISTEN | xargs -r kill
 *
 * Driven through `__sqStore` / `__sqResourcePool` / `__sqBoardView` / `__sqCalendarView` (the app's
 * own handles — never a second store module). `io/amsq.ts` IS imported, because it holds no state:
 * it is the pure `Sheet` ⇄ file text the save and open paths use.
 *
 * LOOK AT THE SHOTS: after Apply, the board in swimlanes per person with Status lanes; the calendar
 * header saying "Showing A. Mason's tasks".
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  await openWorkedExample(page);
  const frames = (n = 3) =>
    page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const axes = () =>
    page.evaluate(() => ({ ...globalThis.__sqBoardView.getState(), person: globalThis.__sqCalendarView.getState().person }));

  // ── Setup: Mason on two tasks, a Status dropdown ─────────────────────────────────────────────
  const ids = await page.evaluate(() => {
    const mason = globalThis.__sqResourcePool.getState().add("person", "A. Mason");
    const st = globalThis.__sqStore.getState();
    const name = st.sheet.columns[0].id;
    const row = (n) => st.sheet.rows.find((r) => r.cells[name] === n);
    st.setResourcingEnabled(true);
    const a = () => ({ id: `asg_${Math.random().toString(36).slice(2, 12)}`, resourceId: mason.id, units: 100, unitKind: "percent", rateName: "standard", driving: true, from: null, to: null });
    globalThis.__sqStore.getState().assign(row("Blinding").id, a());
    globalThis.__sqStore.getState().assign(row("Rebar and formwork").id, a());
    const status = globalThis.__sqStore.getState().addColumn("Status", "dropdown");
    globalThis.__sqStore.getState().setColumnValues(status, ["Not started", "In progress", "Done"]);
    globalThis.__sqStore.getState().setCell(row("Excavate").id, status, "In progress");
    return { mason: mason.id, status, excavate: String(row("Excavate").id) };
  });

  // ── 1. Choose the axes and the person, then save a view from the Views panel ────────────────
  await page.evaluate(([status, mason]) => {
    globalThis.__sqBoardView.getState().setLanesBy(status);
    globalThis.__sqBoardView.getState().setSwimlanesBy("@people");
    globalThis.__sqCalendarView.getState().setPerson(mason);
  }, [ids.status, ids.mason]);
  await page.click("text=View");
  await page.getByRole("menuitem", { name: /^Saved views/ }).first().click();
  const nameBox = page.getByRole("textbox", { name: "New view name" });
  await nameBox.waitFor();
  await nameBox.fill("Mason's board");
  // ⚠ The panel's own Save, beside the name box — the toolbar has a "Save" (the file) too.
  await nameBox.locator("xpath=following-sibling::button[1]").click();
  await frames(3);
  const saved = await page.evaluate(() => globalThis.__sqStore.getState().sheet.views.find((v) => v.name === "Mason's board") ?? null);
  expect(saved !== null, "the Views panel saved the view");
  expect(JSON.stringify(saved?.board) === JSON.stringify({ lanes: ids.status, swimlanes: { by: "people" } }), `the view holds the board's axes (${JSON.stringify(saved?.board)})`);
  expect(JSON.stringify(saved?.calendar) === JSON.stringify({ person: { show: "person", resourceId: ids.mason } }), `the view holds the calendar's person (${JSON.stringify(saved?.calendar)})`);

  // ── 2. Through the file format, then move every axis somewhere else ─────────────────────────
  const fileOk = await page.evaluate(async () => {
    const { serialize, deserialize } = await import("/src/io/amsq.ts");
    const text = serialize(globalThis.__sqStore.getState().sheet);
    globalThis.__sqStore.getState().setSheet(deserialize(text));
    return text.includes('"board":{"lanes"') && !text.includes("@people");
  });
  expect(fileOk, "the file carries the board settings in the file's shape, never the screen's '@people'");
  await page.evaluate(() => {
    globalThis.__sqBoardView.getState().setLanesBy(null);
    globalThis.__sqBoardView.getState().setSwimlanesBy("");
    globalThis.__sqCalendarView.getState().setPerson(null);
  });
  const before = await axes();
  expect(before.lanesBy === null && before.swimlanesBy === "" && before.person === null, "the axes were moved away first");

  // ── 3. Apply it from the panel ───────────────────────────────────────────────────────────────
  await page.getByRole("button", { name: "Apply", exact: true }).first().click();
  await frames(3);
  const after = await axes();
  expect(after.lanesBy === ids.status, `Apply restored the lanes (${after.lanesBy})`);
  expect(after.swimlanesBy === "@people", `Apply restored swimlanes by people (${after.swimlanesBy})`);
  expect(after.person === ids.mason, `Apply restored the calendar's person (${after.person})`);

  // ── 4. On the Board and the Calendar themselves ──────────────────────────────────────────────
  await page.click("text=View");
  await page.getByRole("menuitem", { name: /^Board(?!\s+(swimlanes|without))/ }).first().click();
  await page.waitForSelector("[data-surface='board']");
  await frames(4);
  const groups = await page.locator("[data-surface='board'] [role='group'][aria-label]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  expect(groups.includes("A. Mason") && groups.includes("Nobody assigned"), `the board shows swimlanes per person (${groups.filter((l) => !/card/.test(l)).join(", ")})`);
  const laneSelect = await page.locator("[data-surface='board']").getByRole("combobox", { name: "Group by" }).innerText().catch(() => "");
  expect(/Status/.test(laneSelect), `the board's lanes picker says Status (${laneSelect})`);
  await shot("board-after-apply");

  await page.click("text=View");
  await page.getByRole("menuitem", { name: /^Calendar/ }).first().click();
  await page.waitForSelector("[data-surface='calendar']");
  await frames(4);
  const header = await page.locator("[data-surface='calendar']").innerText();
  expect(/Showing A\. Mason's tasks/.test(header), "the calendar's header says whose tasks are showing");
  expect(!(await page.locator(`[data-cal-row="${ids.excavate}"]`).count()), "Excavate (nobody's) is filtered out");
  await shot("calendar-after-apply");

  // ── 5. A lane column deleted since: Apply falls back to the first column that can be lanes ──
  await page.evaluate((status) => {
    const st = globalThis.__sqStore.getState();
    st.setSheet({ ...st.sheet, columns: st.sheet.columns.filter((c) => c.id !== status) });
    globalThis.__sqBoardView.getState().setSwimlanesBy("");
  }, ids.status);
  // The Views panel may still be docked (the menu item could TOGGLE it shut) — open it only if gone.
  const apply = page.getByRole("button", { name: "Apply", exact: true }).first();
  if (!(await apply.isVisible().catch(() => false))) {
    await page.click("text=View");
    await page.getByRole("menuitem", { name: /^Saved views/ }).first().click();
  }
  await apply.click();
  await frames(3);
  const fallback = await axes();
  expect(fallback.lanesBy === null, `a deleted lane column fell back to auto (${fallback.lanesBy})`);
  expect(fallback.swimlanesBy === "@people", `swimlanes by people still restored (${fallback.swimlanesBy})`);
};
