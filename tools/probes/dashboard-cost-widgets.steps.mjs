/**
 * PROBE — the dashboard's cost widgets on the worked example: costing OFF, then costed.
 *
 *   PORT=1479 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/dashboard-cost-widgets.steps.mjs --port 1479
 *
 * What a unit test cannot say, and this does, in the real page:
 *   1. a dashboard written through the Dashboards panel — "Add a widget…" → Cost, Cost and schedule
 *      performance, S-curve — with costing OFF shows, in BOTH cost tiles, that costing is off and
 *      where to turn it on, and no 0.00 anywhere;
 *   2. costing switched on with the Resources panel's own checkbox, then the worked example costed:
 *      Excavate 1,500 fixed, a baseline, data date Wed 7 Jan 2026, 30% physical, 300 spent, and
 *      Blinding priced at 500 after the baseline. The tiles read BAC 1,500.00 · total 2,000.00 ·
 *      PV 900.00 · EV 450.00 · AC 300.00 and CPI 1.50 (green) · SPI 0.50 (red) · EAC 1,000.00
 *      with its formula named;
 *   3. "Export as PDF…" produces a PDF download.
 *
 * ⚠ The cells, the baseline and the data date go through `window.__sqStore` — the app's OWN store
 * instance (dev builds only). The cost columns are hidden by default, so typing into them would
 * first mean showing four columns from the Views panel; the data date's own action applies exactly
 * this `setSheet` once its proposal is accepted. Costing ON and the dashboard itself are clicked.
 */
export default async ({ page, shot, expect }) => {
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await page.getByRole("button", { name: /Worked example/ }).first().click();
  await page.waitForFunction(() => globalThis.__sqStore?.getState().derived?.tasks.size > 0, null, { timeout: 15000 });

  const costingOn = () => page.evaluate(() => globalThis.__sqStore.getState().sheet.costingEnabled);
  expect((await costingOn()) === false, "the worked example opens with costing OFF");

  // 1 — write the dashboard through the panel.
  await page.locator('[data-panel="dashboards"]').first().click();
  await page.getByRole("button", { name: "New dashboard" }).click();
  await page.getByLabel("Dashboard name").fill("Commercial");
  const addWidget = async (label) => {
    await page.getByRole("combobox", { name: "Add a widget" }).click();
    await page.getByRole("option", { name: label }).click();
  };
  await addWidget("Cost — budget, planned, earned, actual");
  await addWidget("Cost and schedule performance — CPI, SPI, EAC");
  await addWidget("S-curve (cost over time)");
  expect((await page.locator("[data-widget-editor]").count()) === 3, "three widgets in the editor");
  await shot("editor");
  await page.getByRole("button", { name: "Save and open" }).click();
  const view = page.locator("[data-dashboard-view]");
  await view.waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(300);

  const off = page.locator("[data-costing-off]");
  expect((await off.count()) === 2, `both cost tiles say costing is off (found ${await off.count()})`);
  for (let i = 0; i < (await off.count()); i++) {
    const t = await off.nth(i).innerText();
    expect(/Costing is not enabled/.test(t) && /Resources panel/.test(t) && /Costing on this project/.test(t), `tile ${i + 1} says off and how: ${JSON.stringify(t)}`);
  }
  const offText = await view.innerText();
  expect(!/(^|\s)0\.00(\s|$)/.test(offText), "no 0.00 anywhere on the costing-off dashboard");
  expect((await page.locator("[data-cost-figure]").count()) === 0, "no cost figures while costing is off");
  await shot("costing-off");
  await page.keyboard.press("Escape");
  await view.waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});

  // 2 — costing ON, with the Resources panel's own checkbox.
  await page.locator('[data-panel="resources"]').first().click();
  await page.getByLabel("Costing on this project").check({ timeout: 3000 });
  expect((await costingOn()) === true, "the Resources panel's checkbox switched costing on");

  const costed = await page.evaluate(() => {
    const st = () => globalThis.__sqStore.getState();
    const col = (system) => st().sheet.columns.find((c) => c.system === system).id;
    const row = (name) => st().sheet.rows.find((r) => r.cells[st().sheet.columns[0].id] === name)?.id;
    if (!row("Excavate") || !row("Blinding")) return false;
    st().setCell(row("Excavate"), col("fixedCost"), 1500);
    st().takeBaseline("Rev A", "2026-01-02T09:00:00.000Z", "probe");
    st().setSheet({ ...st().sheet, schedule: { ...st().sheet.schedule, dataDate: "2026-01-07" } });
    st().setCell(row("Excavate"), col("percentCompletePhysical"), 0.3);
    st().setCell(row("Excavate"), col("actualCost"), 300);
    st().setCell(row("Blinding"), col("fixedCost"), 500);
    return true;
  });
  expect(costed, "Excavate and Blinding found and costed");

  await page.locator('[data-panel="dashboards"]').first().click();
  await page.locator("[data-dashboard-item]").filter({ hasText: "Commercial" }).getByRole("button", { name: "Open" }).click();
  await view.waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(400);

  const fig = async (key) => ((await page.locator(`[data-cost-figure="${key}"] td`).nth(1).innerText().catch(() => "")) || "").trim();
  const want = { bac: "1,500.00", scheduled: "2,000.00", pv: "900.00", ev: "450.00", ac: "300.00" };
  for (const [k, v] of Object.entries(want)) {
    const got = await fig(k);
    expect(got === v, `${k} reads ${JSON.stringify(got)}, expected ${v}`);
  }
  const perf = async (k) => {
    const el = page.locator(`[data-performance="${k}"]`);
    return { text: (await el.innerText().catch(() => "")).split("\n")[0].trim(), status: await el.getAttribute("data-metric-status").catch(() => null) };
  };
  const cpi = await perf("cpi");
  const spi = await perf("spi");
  expect(cpi.text === "1.50" && cpi.status === "good", `CPI ${JSON.stringify(cpi)}`);
  expect(spi.text === "0.50" && spi.status === "bad", `SPI ${JSON.stringify(spi)}`);
  const eac = (await page.locator("[data-eac]").innerText().catch(() => "")).trim();
  expect(eac.includes("1,000.00"), `EAC reads ${JSON.stringify(eac)}`);
  const formula = (await page.locator("[data-eac-formula]").innerText().catch(() => "")).trim();
  expect(formula.includes("BAC ÷ CPI"), `the EAC formula is named: ${JSON.stringify(formula)}`);
  expect((await off.count()) === 0, "no costing-off message once costing is on");
  await shot("costed");

  // 3 — Export as PDF… produces a PDF.
  const download = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.getByRole("button", { name: "Export as PDF…" }).click();
  const file = await download;
  expect(file !== null, "Export as PDF… produced a download");
  if (file) {
    const name = file.suggestedFilename();
    expect(name.endsWith(".pdf"), `the download is a PDF: ${name}`);
    const path = await file.path().catch(() => null);
    if (path) {
      const { readFileSync } = await import("node:fs");
      const head = readFileSync(path).subarray(0, 5).toString("latin1");
      expect(head === "%PDF-", `the file starts with %PDF- (got ${JSON.stringify(head)})`);
    }
    // To LOOK at the printed page: `PROBE_PDF=/some/where.pdf`, then e.g. `pdftoppm -png` it.
    if (process.env.PROBE_PDF) await file.saveAs(process.env.PROBE_PDF);
  }
  await page.waitForTimeout(300);
  await shot("exported");
};
