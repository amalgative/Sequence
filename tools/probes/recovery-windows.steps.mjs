/**
 * PROBE — the Impact and recovery panel's Windows section, on the worked example.
 *
 *   PORT=1478 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/recovery-windows.steps.mjs --port 1478
 *
 * What a unit test cannot say, and this does, in the real page:
 *   1. with ONE baseline the section says it needs two, rather than showing an empty list;
 *   2. three baselines, two windows: Rebar and formwork +3 days between Rev A and Rev B, Strip formwork +2
 *      between Rev B and Rev C — each window shows its movement in working days and charges the
 *      row that slipped, by name, and lists the driving rows;
 *   3. the windows run in the order the baselines were taken.
 *
 * ⚠ The baselines and the edits go through `window.__sqStore` — the app's OWN store instance
 * (dev builds only). An `import()` of the store module would give a second instance.
 */
export default async ({ page, shot, expect }) => {
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await page.getByRole("button", { name: /Worked example/ }).first().click();
  await page.waitForFunction(() => globalThis.__sqStore?.getState().derived?.tasks.size > 0, null, { timeout: 15000 });

  const lengthen = (name, days) =>
    page.evaluate(
      ([name, days]) => {
        const s = globalThis.__sqStore.getState();
        const nameCol = s.sheet.columns[0].id;
        const durCol = s.sheet.columns.find((c) => c.system === "duration").id;
        const row = s.sheet.rows.find((r) => r.cells[nameCol] === name);
        s.setCell(row.id, durCol, `${days}d`);
        return !!row;
      },
      [name, days],
    );
  const baseline = (name, takenAt) =>
    page.evaluate(([name, takenAt]) => globalThis.__sqStore.getState().takeBaseline(name, takenAt, "probe"), [name, takenAt]);

  // 1 — one baseline.
  await baseline("Rev A", "2026-01-02T09:00:00.000Z");
  await page.locator('[data-panel="recovery"]').first().click();
  const section = page.locator("[data-recovery-windows]");
  await section.waitFor({ state: "attached", timeout: 5000 });
  await section.scrollIntoViewIfNeeded();
  expect((await section.innerText()).includes("needs two whole-schedule baselines"), "one baseline → says it needs two");
  await shot("windows-one-baseline");

  // 2 — slip a critical row 3 days, baseline; slip another 2, baseline.
  expect(await lengthen("Rebar and formwork", 9), "Rebar and formwork found (6d → 9d)");
  await baseline("Rev B", "2026-01-16T09:00:00.000Z");
  // ⚠ Not Cure: it is 7 ELAPSED days, so "9d" would also change its unit and read +4 working days.
  expect(await lengthen("Strip formwork", 4), "Strip formwork found (2d → 4d)");
  await baseline("Rev C", "2026-01-30T09:00:00.000Z");
  await page.waitForTimeout(300);
  await section.scrollIntoViewIfNeeded();

  const windows = page.locator("[data-window]");
  expect((await windows.count()) === 2, `two windows, found ${await windows.count()}`);
  const first = await windows.nth(0).innerText();
  const second = await windows.nth(1).innerText();
  expect(first.includes("Rev A → Rev B") && first.includes("+3 wd"), `window 1 is Rev A → Rev B, +3 wd: ${JSON.stringify(first)}`);
  expect(first.includes("Rebar and formwork"), "window 1 charges Rebar and formwork");
  expect(!first.split("Driving at close")[0].includes("Strip formwork"), "window 1 does not charge Strip formwork");
  expect(second.includes("Rev B → Rev C") && second.includes("+2 wd"), `window 2 is Rev B → Rev C, +2 wd: ${JSON.stringify(second)}`);
  expect(second.split("Driving at close")[0].includes("Strip formwork"), "window 2 charges Strip formwork");
  expect(second.includes("Driving at close: Excavate → Blinding"), "the driving rows are listed");
  await shot("windows-two-windows");
};
