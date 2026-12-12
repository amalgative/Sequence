/**
 * PROBE — File ▸ New…'s template chooser and File ▸ Save as template… (2026-10-03).
 *
 *   PORT=1477 npm run dev &      # from a worktree, see sweep-lib.mjs's header about the wasm
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/new-from-template.steps.mjs --port 1477
 *
 * What the unit tests cannot say, and this does, in the real page:
 *   1. the start screen's New schedule… opens the chooser, listing Blank and the three starters;
 *   2. choosing Building fit-out with a start date puts a schedule on screen WITH BARS, from that date;
 *   3. File ▸ Save as template… saves it, and File ▸ New… then lists it under Your templates;
 *   4. Delete → Delete removes it from the chooser and from storage.
 *
 * ⚠ The store is read through `window.__sqStore` — the app's OWN instance (dev builds only).
 */
import { menu } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  // A throwaway profile, but say so: no saved templates left from an earlier run.
  await page.evaluate(() => localStorage.removeItem("amalgative-schedule-templates"));

  // 1 — the start screen's door.
  await page.getByRole("button", { name: /New schedule/ }).first().click();
  const chooser = page.locator('[data-surface="new-schedule"]');
  await chooser.waitFor({ state: "visible", timeout: 5000 });
  const listed = await page.locator("[data-template-choice]").evaluateAll((els) =>
    els.map((e) => [e.getAttribute("data-template-kind"), e.querySelector("span span")?.textContent ?? ""]),
  );
  expect(
    JSON.stringify(listed) ===
      JSON.stringify([
        ["blank", "Blank"],
        ["starter", "Building fit-out"],
        ["starter", "Earthworks and drainage package"],
        ["starter", "Programme with 5-day and 7-day calendars"],
      ]),
    `the chooser lists Blank and the three starters: ${JSON.stringify(listed)}`,
  );
  const startValue = await page.getByLabel("Start date").inputValue();
  expect(/^\d{4}-\d{2}-\d{2}$/.test(startValue) && new Date(`${startValue}T00:00:00Z`).getUTCDay() === 1, `the start defaults to a Monday (${startValue})`);
  await page.locator('[data-template-choice="starter-fit-out"]').click();
  await shot("chooser");

  // 2 — create from Building fit-out, starting 2026-11-02.
  await page.getByLabel("Start date").fill("2026-11-02");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForFunction(() => globalThis.__sqStore?.getState().derived?.tasks.size > 20, null, { timeout: 15000 });
  const made = await page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    return { open: s.documentOpen, name: s.sheet.name, start: s.sheet.schedule.projectStart, first: s.derived.projectStart, rows: s.sheet.rows.length, path: s.path };
  });
  expect(made.open && made.name === "Building fit-out", `the schedule is open: ${JSON.stringify(made)}`);
  expect(made.start === "2026-11-02" && made.first === "2026-11-02", "it starts on the chosen date");
  expect(made.path === null, "a new document has no file");
  expect((await chooser.count()) === 0, "the chooser closed");
  // Bars: the Gantt's own laid-out boxes, one per row.
  await page.waitForFunction(() => (globalThis.__sqGantt?.boxes.current.size ?? 0) > 20, null, { timeout: 10000 }).catch(() => {});
  const bars = await page.evaluate(() => globalThis.__sqGantt?.boxes.current.size ?? 0);
  expect(bars >= made.rows - 1, `the Gantt drew bars (${bars} for ${made.rows} rows)`);
  await shot("fit-out-created");

  // 3 — File ▸ Save as template….
  await menu(page, "File", "Save as template…");
  const save = page.locator('[data-surface="save-template"]');
  await save.waitFor({ state: "visible", timeout: 5000 });
  await page.getByLabel("Template name").fill("Probe fit-out");
  await page.getByLabel("Description").fill("Made by the probe");
  await shot("save-template");
  await page.getByRole("button", { name: "Save template" }).click();
  await save.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  const stored = await page.evaluate(() => localStorage.getItem("amalgative-schedule-templates") ?? "");
  expect(stored.includes("Probe fit-out"), "the template is in workspace storage");

  await menu(page, "File", "New…");
  await chooser.waitFor({ state: "visible", timeout: 5000 });
  const mine = page.locator('[data-template-kind="saved"]');
  expect((await mine.count()) === 1 && (await mine.innerText()).includes("Probe fit-out"), "File ▸ New… lists it under Your templates");
  await shot("chooser-with-saved");

  // 4 — delete it from the chooser.
  await page.locator("[data-template-delete]").click();
  await page.locator("[data-template-confirm-delete]").click();
  await page.waitForFunction(() => !document.querySelector('[data-template-kind="saved"]'), null, { timeout: 5000 }).catch(() => {});
  expect((await mine.count()) === 0, "deleted from the chooser");
  const after = await page.evaluate(() => localStorage.getItem("amalgative-schedule-templates") ?? "");
  expect(!after.includes("Probe fit-out"), "and from storage");
  await shot("chooser-after-delete");
  await page.keyboard.press("Escape");
};
