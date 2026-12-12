/**
 * PROBE — §13.4's retention window, Settings ▸ Advanced ▸ Data (chosen for 0.6.4,
 * 2026-10-02: a time window instead of a fixed count).
 *
 *   PORT=1479 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/history-retention-window.steps.mjs --port 1479
 *
 * What a unit test cannot say, and this does, in the real page:
 *   1. with the shipped default (0) the History panel holds a 40-day-old entry and says
 *      "No time limit";
 *   2. the setting is FINDABLE by search in Settings, sits in Advanced ▸ Data, and typing 30
 *      into it reaches the app's own log — the 40-day-old entry goes, the 29-day-old one and a
 *      real edit made in the grid stay;
 *   3. the History panel says "Kept for 30 days" and "1 entry older than that dropped";
 *   4. the CSV the panel's Export button downloads states the window in its header and does not
 *      carry the dropped entry;
 *   5. a LOCKED workspace policy of 7 days wins over the person's 30, and the Settings row shows
 *      the control as locked rather than as a knob that does nothing.
 *
 * ⚠ The seeded entries go in through `window.__sqHistory` — the app's OWN store (dev builds
 * only); an `import()` of the module would give a second instance. They are STRUCTURE entries
 * with a summary, so the panel prints the summary verbatim and the probe can find them by text.
 * ⚠ The workspace policy goes in through `window.__sqWorkspaceSettings`, the same store the
 * panel's "Set as standard" and lock write to.
 */
import { readFileSync } from "node:fs";

const DAY = 86_400_000;

export default async ({ page, shot, expect }) => {
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await page.getByRole("button", { name: /Worked example/ }).first().click();
  await page.waitForFunction(() => globalThis.__sqStore?.getState().derived?.tasks.size > 0, null, { timeout: 15000 });
  const hasHistory = await page.evaluate(() => typeof globalThis.__sqHistory?.setState === "function");
  expect(hasHistory, "the app's own history store is reachable (dev build)");

  // Seed: one entry 40 days old, one 29 days old. Then a REAL edit through the grid's store,
  // which the app's recorder files — the proof the window is applied to recorded entries too.
  await page.evaluate((DAY) => {
    const now = Date.now();
    const s = (id, at, summary) => ({ id, at, author: null, kind: "structure", summary });
    globalThis.__sqHistory.setState({
      entries: [s("probe_40", now - 40 * DAY, "Probe: forty days ago"), s("probe_29", now - 29 * DAY, "Probe: twenty-nine days ago")],
    });
    const st = globalThis.__sqStore.getState();
    const nameCol = st.sheet.columns[0].id;
    st.setCell(st.sheet.rows[0].id, nameCol, "Probe edit today");
  }, DAY);
  const ids = () => page.evaluate(() => globalThis.__sqHistory.getState().entries.map((e) => e.id));
  const before = await ids();
  expect(before.includes("probe_40") && before.includes("probe_29"), `seeded: ${JSON.stringify(before)}`);
  expect(before.some((id) => !id.startsWith("probe_")), "the real edit was recorded by the app's recorder");

  // ⚠ Opening Settings takes the rail's slot, so the History panel is re-opened after it —
  // and only when it is not already showing, because the rail button TOGGLES.
  const retention = page.locator("[data-retention]");
  const openHistory = async () => {
    if ((await retention.count()) === 0) await page.locator('[data-panel="history"]').first().click();
    await retention.waitFor({ state: "attached", timeout: 5000 });
  };

  // 1 — the shipped default: no window.
  await openHistory();
  const r0 = (await retention.innerText()).trim();
  expect(r0.startsWith("No time limit"), `default says no time limit: ${JSON.stringify(r0)}`);
  let body = await page.locator("body").innerText();
  expect(body.includes("Probe: forty days ago"), "default keeps the 40-day-old entry");
  await shot("history-default");

  // 2 — Settings: find it by search, set 30.
  await page.click("text=Tools");
  await page.locator("text=Settings…").first().click();
  const search = page.getByLabel("Search settings");
  await search.waitFor({ state: "visible", timeout: 5000 });
  await search.fill("keep activity");
  const input = page.getByLabel("Keep activity for (days)", { exact: true });
  await input.waitFor({ state: "visible", timeout: 5000 });
  const dialogText = await page.locator('[aria-labelledby="settings-title"]').innerText();
  expect(/Advanced/.test(dialogText) && /Data/.test(dialogText), "the search result names Advanced ▸ Data");
  expect(dialogText.includes("workspace setting"), "the row says it is a workspace setting");
  await input.fill("30");
  await page.waitForTimeout(200);
  const days = await page.evaluate(() => globalThis.__sqHistory.getState().retentionDays);
  expect(days === 30, `typing 30 reached the log's window: ${days}`);
  await shot("settings-advanced-data");
  await page.getByLabel("Close settings").click();

  // 3 — the panel: the 40-day entry is gone, the 29-day one and today's edit stay.
  const after = await ids();
  expect(!after.includes("probe_40"), `40 days old dropped: ${JSON.stringify(after)}`);
  expect(after.includes("probe_29"), "29 days old kept");
  expect(after.some((id) => !id.startsWith("probe_")), "today's real edit kept");
  await openHistory();
  await page.waitForTimeout(200);
  body = await page.locator("body").innerText();
  expect(!body.includes("Probe: forty days ago"), "the panel no longer lists the 40-day-old entry");
  expect(body.includes("Probe: twenty-nine days ago"), "the panel still lists the 29-day-old entry");
  const r1 = (await retention.innerText()).trim();
  expect(r1.startsWith("Kept for 30 days"), `the panel names the window: ${JSON.stringify(r1)}`);
  expect(r1.includes("1 entry older than that dropped"), `the panel counts the age drop: ${JSON.stringify(r1)}`);
  expect(r1.includes("saved file keeps them"), "the panel says the saved file keeps them");
  await shot("history-30-days");

  // 4 — the export the person actually downloads.
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.getByRole("button", { name: "Export as CSV…" }).click(),
  ]);
  const csv = readFileSync(await download.path(), "utf8");
  const retentionLine = csv.split("\n").find((l) => l.startsWith("# Retention:")) ?? "";
  expect(/^# Retention: 30 days — entries before \d{4}-\d{2}-\d{2}T/.test(retentionLine), `the CSV states its window: ${JSON.stringify(retentionLine)}`);
  expect(retentionLine.includes("1 dropped by age"), "the CSV counts the age drop");
  expect(!csv.includes("forty days ago"), "the CSV does not carry the dropped entry");
  expect(csv.includes("twenty-nine days ago"), "the CSV carries the kept entry");
  console.log(`[probe] ${retentionLine}`);

  // 5 — a firm's LOCKED policy of 7 days wins over the person's 30.
  await page.evaluate(() => globalThis.__sqWorkspaceSettings.getState().set("history.retentionDays", 7, true));
  await page.waitForTimeout(200);
  const locked = await page.evaluate(() => globalThis.__sqHistory.getState().retentionDays);
  expect(locked === 7, `the locked workspace policy is the window: ${locked}`);
  await openHistory();
  const r2 = (await retention.innerText()).trim();
  expect(r2.startsWith("Kept for 7 days"), `the panel follows the policy: ${JSON.stringify(r2)}`);
  expect(!(await page.locator("body").innerText()).includes("twenty-nine days ago"), "the 29-day entry goes under a 7-day policy");
  await shot("history-7-day-policy");

  await page.click("text=Tools");
  await page.locator("text=Settings…").first().click();
  await page.getByLabel("Search settings").fill("keep activity");
  await page.waitForTimeout(200);
  const lockedRow = await page.locator('[aria-labelledby="settings-title"]').innerText();
  expect(lockedRow.includes("7 · locked"), "the Settings row shows the value as locked, not as a live control");
  expect((await page.getByLabel("Keep activity for (days)", { exact: true }).count()) === 0, "no live number box under a policy");
  await shot("settings-locked");

  // Leave the throwaway profile as found.
  await page.evaluate(() => globalThis.__sqWorkspaceSettings.getState().clear("history.retentionDays"));
};
