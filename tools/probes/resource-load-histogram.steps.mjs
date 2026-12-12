/**
 * PROBE — the resource-load chart under the Gantt, on the worked example.
 *
 *   PORT=1493 npm run dev &      # any free port; from a worktree see sweep-lib.mjs's header
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/resource-load-histogram.steps.mjs --port 1493
 *
 * What a unit test cannot say, and this does, in the real page:
 *   1. the toolbar's "Resource load" switch opens the pane, and with resourcing OFF it explains how
 *      to turn it on — never an empty chart; with resourcing on and an empty pool it says to add a
 *      resource; with a resource and nothing assigned it says how to assign;
 *   2. two OVERLAPPING tasks assigned to one person at 100% through the Resources panel's own
 *      "Assign to row" buttons draw a RED bucket under the days they share, lined up under the
 *      Gantt's bars, and the header says how many days are over;
 *   3. pointing at the red bucket lists both tasks, and clicking one selects it in the schedule;
 *   4. by week, the week holding the clash is still red and the count of over days is unchanged;
 *   5. a dashboard with the Resource load widget shows the same clash as a red heatmap cell.
 *
 * ⚠ The worked example's rows run one after another, so nothing overlaps as shipped. Blinding's
 * predecessor is cleared through `window.__sqStore` (the app's own store, dev builds only) so it
 * starts with Excavate on Mon 5 Jan — exactly what deleting the cell's text in the grid does.
 * Everything else — the switch, resourcing on, the resource, both assignments — is clicked.
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  await openWorkedExample(page);
  const blocker = page.locator("[data-load-blocker]");

  // 1 — the switch, and the three ways of having nothing to chart.
  await page.locator('[data-panel="resources"]').first().click();
  await page.getByRole("switch", { name: "Resource load" }).or(page.getByLabel("Resource load")).first().click();
  await page.locator("[data-resource-load]").waitFor({ state: "visible", timeout: 5000 });
  const said = async () => ((await blocker.innerText().catch(() => "")) || "").trim();
  expect(/Resourcing is off/.test(await said()) && /Resourcing on this project/.test(await said()), `resourcing off is explained: ${JSON.stringify(await said())}`);
  expect((await page.locator("[data-load-chart]").count()) === 0, "no chart is drawn while resourcing is off");
  await shot("resourcing-off");

  await page.getByLabel("Resourcing on this project").check({ timeout: 3000 });
  await page.waitForTimeout(150);
  expect(/No resources yet/.test(await said()), `an empty pool says to add one: ${JSON.stringify(await said())}`);

  await page.getByPlaceholder("Name…").fill("A. Mason");
  await page.getByRole("button", { name: "Add resource" }).click();
  await page.waitForTimeout(150);
  expect(/Nothing is assigned yet/.test(await said()), `no assignments says how to assign: ${JSON.stringify(await said())}`);

  // 2 — make Blinding overlap Excavate, then assign both to A. Mason with the panel's buttons.
  const dates = await page.evaluate(() => {
    const st = () => globalThis.__sqStore.getState();
    const name = st().sheet.columns[0].id;
    const row = (n) => st().sheet.rows.find((r) => r.cells[name] === n);
    const pred = st().sheet.columns.find((c) => c.system === "predecessors").id;
    st().setCell(row("Blinding").id, pred, null);
    const t = (n) => st().derived.tasks.get(String(row(n).id));
    return { excavate: [t("Excavate").start, t("Excavate").finish], blinding: [t("Blinding").start, t("Blinding").finish] };
  });
  expect(dates.blinding[0] === dates.excavate[0], `Blinding now starts with Excavate: ${JSON.stringify(dates)}`);

  for (const task of ["Excavate", "Blinding"]) {
    await page.evaluate((n) => {
      const st = globalThis.__sqStore.getState();
      const row = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === n);
      st.select(row.id, st.sheet.columns[0].id);
    }, task);
    await page.getByRole("button", { name: /^Assign to row \d+$/ }).first().click();
    await page.waitForTimeout(100);
  }
  const assigned = await page.evaluate(() => Object.values(globalThis.__sqStore.getState().sheet.assignments).flat().length);
  expect(assigned === 2, `two assignments made through the panel (found ${assigned})`);

  await page.locator("[data-load-chart]").waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(250);
  const summary = (await page.locator("[data-load-summary]").innerText().catch(() => "")).trim();
  expect(/Peak 200%/.test(summary) && /over capacity on 2 days/.test(summary), `the header names the clash: ${JSON.stringify(summary)}`);

  // Where the clash is drawn, and where the Gantt draws Blinding's bar — both read off the screen.
  const geo = await page.evaluate(() => {
    const canvas = document.querySelector("[data-load-chart]");
    const box = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const c = canvas.getContext("2d");
    // Red in the chart: scan the upper half of the bars, where the over-capacity part is drawn.
    let redLeft = Infinity;
    let redRight = -Infinity;
    for (let f = 0.2; f <= 0.5; f += 0.05) {
      const y = Math.round(canvas.height * f);
      const px = c.getImageData(0, y, canvas.width, 1).data;
      for (let x = 0; x < canvas.width; x++) {
        const [r, g, b] = [px[x * 4], px[x * 4 + 1], px[x * 4 + 2]];
        if (r > 180 && g < 130 && b < 130) {
          redLeft = Math.min(redLeft, x / dpr);
          redRight = Math.max(redRight, x / dpr);
        }
      }
    }
    // The Gantt's Blinding bar: the grid row's centre line, scanned across the timeline canvas.
    const cell = [...document.querySelectorAll(".grid-root *")].find((e) => e.childElementCount === 0 && e.textContent.trim() === "Blinding");
    const rowY = cell ? (cell.getBoundingClientRect().top + cell.getBoundingClientRect().bottom) / 2 : null;
    let barLeft = null;
    if (rowY !== null) {
      for (const gc of document.querySelectorAll('[data-surface="timeline"] canvas')) {
        const r = gc.getBoundingClientRect();
        if (rowY < r.top || rowY > r.bottom || r.width < 50) continue;
        const k = gc.width / r.width;
        const px = gc.getContext("2d").getImageData(0, Math.round((rowY - r.top) * k), gc.width, 1).data;
        for (let x = 0; x < gc.width; x++) {
          const [cr, cg, cb] = [px[x * 4], px[x * 4 + 1], px[x * 4 + 2]];
          if (Math.max(cr, cg, cb) - Math.min(cr, cg, cb) > 60) {
            barLeft = r.left + x / k;
            break;
          }
        }
        if (barLeft !== null) break;
      }
    }
    return { top: box.top, height: box.height, redLeft: box.left + redLeft, redRight: box.left + redRight, barLeft, found: redLeft !== Infinity };
  });
  expect(geo.found, "red is drawn in the chart");
  expect(
    geo.barLeft !== null && Math.abs(geo.redLeft - geo.barLeft) <= 2,
    `the red bucket starts under Blinding's bar on the Gantt (chart red at x=${geo.redLeft.toFixed(1)}, bar at x=${geo.barLeft?.toFixed(1)})`,
  );
  await shot("over-allocated");

  // 3 — point at the red bucket: both tasks listed; click one to select it.
  const mid = (geo.redLeft + Math.min(geo.redRight, geo.redLeft + 10)) / 2;
  await page.mouse.move(mid, geo.top + geo.height - 12);
  await page.waitForTimeout(150);
  const detail = page.locator("[data-load-detail]");
  const detailText = (await detail.innerText().catch(() => "")).trim();
  expect((await detail.getAttribute("data-over").catch(() => null)) === "true", "the bucket under the pointer is over-allocated");
  expect(/Excavate/.test(detailText) && /Blinding/.test(detailText), `both tasks are listed: ${JSON.stringify(detailText)}`);
  expect(/Peak 200% of 100%/.test(detailText), `the figure is shown, not just the colour: ${JSON.stringify(detailText)}`);
  await shot("bucket-detail");
  await page.mouse.click(mid, geo.top + geo.height - 12);
  await page.waitForTimeout(100);
  await detail.locator("[data-load-row]").filter({ hasText: "Excavate" }).click();
  await page.waitForTimeout(150);
  const selected = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const row = st.sheet.rows.find((r) => r.id === st.selection.rowId);
    return row ? row.cells[st.sheet.columns[0].id] : null;
  });
  expect(selected === "Excavate", `clicking a task in the list selects it (selected ${JSON.stringify(selected)})`);

  // 4 — by week: the week is red and the over-day count does not change.
  await page.getByRole("combobox", { name: "Load bucket size" }).click();
  await page.getByRole("option", { name: "By week" }).click();
  await page.waitForTimeout(200);
  const weekSummary = (await page.locator("[data-load-summary]").innerText().catch(() => "")).trim();
  expect(/over capacity on 2 days/.test(weekSummary), `by week, still 2 over days: ${JSON.stringify(weekSummary)}`);
  await shot("by-week");

  // 5 — the dashboard widget: the same clash as a red heatmap cell.
  await page.locator('[data-panel="dashboards"]').first().click();
  await page.getByRole("button", { name: "New dashboard" }).click();
  await page.getByLabel("Dashboard name").fill("Resourcing");
  await page.getByRole("combobox", { name: "Add a widget" }).click();
  await page.getByRole("option", { name: "Resource load — who is over capacity, and when" }).click();
  await page.getByRole("button", { name: "Save and open" }).click();
  const view = page.locator("[data-dashboard-view]");
  await view.waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(300);
  const overCells = await page.locator('[data-load-cell="over"]').count();
  const cellText = (await page.locator('[data-load-cell="over"]').first().innerText().catch(() => "")).trim();
  expect(overCells >= 1 && cellText === "200%", `the heatmap has a red cell reading 200% (cells ${overCells}, text ${JSON.stringify(cellText)})`);
  expect(/This schedule only/.test(await view.innerText()), "the widget says it covers this schedule only");
  await shot("dashboard-heatmap");
  const download = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.getByRole("button", { name: "Export as PDF…" }).click();
  const pdf = await download;
  expect(pdf !== null, "Export as PDF… produced a download with the widget on it");
  // ⚠ To LOOK at the printed heatmap: set PROBE_PDF_OUT to a path and rasterise it (pdftoppm).
  if (pdf && process.env.PROBE_PDF_OUT) await pdf.saveAs(process.env.PROBE_PDF_OUT);
};
