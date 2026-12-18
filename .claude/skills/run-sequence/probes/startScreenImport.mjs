/**
 * Defect 1 of 2026-09-28 (and defect 4, which the same import shows):
 *
 * 1. An import made FROM THE START SCREEN must close it. It installed the rows behind the start
 *    screen, which stayed up over them (`replaceSheet` did not raise `documentOpen`).
 * 4. A summary's Duration is the working days of its span (§4.8), not the `1d` left in its cell.
 *
 *   node .claude/skills/run-sequence/scripts/drive.mjs .claude/skills/run-sequence/probes/startScreenImport.mjs --port <N>
 */
import { passGate, twoPhaseXml, tempFile, importThroughMenu, gridCell } from "./_common.mjs";

export default async ({ page, shot, expect }) => {
  await passGate(page);
  const start = page.locator('[data-surface="start-screen"]');
  expect((await start.count()) === 1, "control: the start screen is up before the import");

  await importThroughMenu(page, /Schedule XML/, tempFile("probe.xml", twoPhaseXml()));
  // The import report's own close button.
  const close = page.getByRole("button", { name: "✕", exact: true });
  if (await close.count()) await close.last().click();
  await page.waitForTimeout(500);
  await shot("after-import-from-start-screen");

  expect((await start.count()) === 0, "the start screen closed once the import opened a schedule");
  const erect = await gridCell(page, "Erect", "Duration");
  expect(erect.text === "10d", `the imported rows are on screen (Erect's Duration reads ${JSON.stringify(erect)})`);

  const ground = await gridCell(page, "Groundworks", "Duration");
  expect(ground.text === "8d", `Groundworks' Duration is its span, 8 working days (reads ${JSON.stringify(ground)})`);
  expect(ground.readonly, "…and it is read-only, like every derived cell");
  const frame = await gridCell(page, "Frame", "Duration");
  expect(frame.text === "10d", `Frame's Duration is its span, 10 working days (reads ${JSON.stringify(frame)})`);
  const dig = await gridCell(page, "Dig", "Duration");
  expect(dig.text === "5d" && !dig.readonly, `a task's Duration is still its own, editable cell (reads ${JSON.stringify(dig)})`);
};
