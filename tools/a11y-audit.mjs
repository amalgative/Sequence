#!/usr/bin/env node
/**
 * Automated dual-theme WCAG accessibility audit using Playwright + axe-core against `dist/`.
 *
 * Audits Dark & Light themes across Start Screen, Design Board, Pin-Up Compare,
 * Sheet Composer modal, Studio Portfolio modal, Report Packs, Settings, and
 * Schedule / Gantt. Reports violations grouped by impact and exits non-zero on
 * any `critical` violation.
 *
 * Usage: npm run test:a11y
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import process from "node:process";
import { chromium } from "playwright";

const PORT = 4181;
const URL = `http://127.0.0.1:${PORT}/`;
const AXE_PATH = "node_modules/axe-core/axe.min.js";

if (!existsSync("dist/index.html")) {
  console.error("a11y-audit: dist/index.html not found. Run `npm run build` first.");
  process.exit(1);
}
if (!existsSync(AXE_PATH)) {
  console.error("a11y-audit: axe-core not found at", AXE_PATH);
  process.exit(1);
}

const axeSource = readFileSync(AXE_PATH, "utf8");

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not respond at ${url} within ${timeoutMs}ms`);
}

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    document.documentElement.dataset.theme = t;
  }, theme);
  await page.waitForTimeout(150);
}

async function runAxe(page, surfaceName) {
  await page.evaluate(axeSource);
  const { results, nodeCount } = await page.evaluate(async () => {
    const r = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return { results: r, nodeCount: document.querySelectorAll("*").length };
  });
  const byImpact = { critical: [], serious: [], moderate: [], minor: [] };
  for (const v of results.violations) {
    const key = v.impact && byImpact[v.impact] ? v.impact : "minor";
    byImpact[key].push({
      id: v.id,
      help: v.help,
      nodes: v.nodes.length,
      sample: v.nodes[0]?.target?.join(" ") ?? "",
    });
  }
  console.log(
    `a11y-audit: [${surfaceName}] nodes=${nodeCount} passes=${results.passes.length} critical=${byImpact.critical.length} serious=${byImpact.serious.length} moderate=${byImpact.moderate.length} minor=${byImpact.minor.length}`,
  );
  for (const impact of ["critical", "serious"]) {
    for (const item of byImpact[impact]) {
      console.log(`  [${impact.toUpperCase()}] ${item.id} (${item.nodes} node(s)): ${item.help} — e.g. ${item.sample}`);
    }
  }
  return byImpact;
}

async function main() {
  const server = spawn(
    process.execPath,
    ["./node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  let browser;
  const totals = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  const criticalHits = [];

  try {
    await waitForServer(URL);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForTimeout(1000);

    // Dismiss first-run welcome tour if present.
    const tourOverlay = page.locator("[data-tour-overlay='true']").first();
    if ((await tourOverlay.count()) > 0 && (await tourOverlay.isVisible().catch(() => false))) {
      const skipBtn = tourOverlay.locator("button").filter({ hasText: /Skip|Close|Dismiss|Got it|Done/i }).first();
      if ((await skipBtn.count()) > 0) await skipBtn.click();
      else await page.keyboard.press("Escape");
      await tourOverlay.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    }

    const record = (surface, res) => {
      for (const k of Object.keys(totals)) totals[k] += res[k].length;
      for (const c of res.critical) criticalHits.push({ surface, ...c });
    };

    const openPanel = async (panelId) => {
      let btn = page.locator(`button[data-panel='${panelId}']`).first();
      if (!(await btn.isVisible().catch(() => false))) {
        const morePanels = page.locator("button[aria-label='More panels']").first();
        if (await morePanels.isVisible().catch(() => false)) {
          await morePanels.click();
          await page.waitForTimeout(200);
          btn = page.locator(`button[data-panel='${panelId}']`).first();
        }
      }
      if ((await btn.count()) > 0 && (await btn.isVisible().catch(() => false))) {
        await btn.click();
        await page.waitForTimeout(450);
        return true;
      }
      return false;
    };

    // Dismiss first-run Welcome Tour if present so it does not intercept Start Screen clicks.
    const skipTour = page.locator("[data-tour-skip]").first();
    if (await skipTour.waitFor({ state: "visible", timeout: 2500 }).then(() => true).catch(() => false)) {
      await skipTour.click();
      await page.waitForTimeout(250);
    }

    // 1. Start Screen (Dark & Light)
    await setTheme(page, "dark");
    record("Start Screen (dark)", await runAxe(page, "Start Screen (dark)"));
    await setTheme(page, "light");
    record("Start Screen (light)", await runAxe(page, "Start Screen (light)"));
    await setTheme(page, "dark");

    // 2. Open Canal Branch Library preset -> Design Board (Dark & Light)
    if (await skipTour.isVisible().catch(() => false)) {
      await skipTour.click();
      await page.waitForTimeout(300);
    }
    const canalBtn = page.locator("[data-quickstart-preset='preset-studio-interior']").first();
    if ((await canalBtn.count()) > 0 && (await canalBtn.isVisible().catch(() => false))) {
      await canalBtn.click();
      await page.waitForTimeout(1200);
    }
    const mbTab = page.locator("[role='tablist'][aria-label='Project sheets'] [role='tab']").filter({ hasText: /60% DD|Design Board/i }).first();
    if ((await mbTab.count()) > 0 && (await mbTab.isVisible().catch(() => false))) {
      await mbTab.click();
      await page.waitForTimeout(500);
    }
    await setTheme(page, "dark");
    record("Design Board (dark)", await runAxe(page, "Design Board (dark)"));
    await setTheme(page, "light");
    record("Design Board (light)", await runAxe(page, "Design Board (light)"));
    await setTheme(page, "dark");

    // 3. Pin-Up Compare modal
    const compareToggle = page.locator("[data-moodboard-compare-toggle]").first();
    if ((await compareToggle.count()) > 0 && (await compareToggle.isVisible().catch(() => false))) {
      await compareToggle.click();
      const cmpModal = page.locator("[data-moodboard-compare-modal='true']").first();
      await cmpModal.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(250);
      record("Pin-Up Compare Modal", await runAxe(page, "Pin-Up Compare Modal"));
      const closeBtn = cmpModal.locator("button").filter({ hasText: /^Close$|^×$/i }).first();
      if ((await closeBtn.count()) > 0) await closeBtn.click();
      else await page.keyboard.press("Escape");
      await cmpModal.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    }

    // 4. Sheet Composer modal
    const exportMenuToggle = page.locator("[data-moodboard-export-menu-toggle]").first();
    if ((await exportMenuToggle.count()) > 0 && (await exportMenuToggle.isVisible().catch(() => false))) {
      await exportMenuToggle.click();
      await page.waitForTimeout(200);
    }
    const composerBtn = page.locator("[data-moodboard-sheet-composer]").first();
    if ((await composerBtn.count()) > 0 && (await composerBtn.isVisible().catch(() => false))) {
      await composerBtn.click();
      await page.locator("[data-sheet-composer-modal]").first().waitFor({ state: "visible", timeout: 5000 });
      await page.waitForTimeout(300);
      record("Sheet Composer Modal", await runAxe(page, "Sheet Composer Modal"));
      await page.keyboard.press("Escape");
      await page.locator("[data-sheet-composer-modal]").first().waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    }

    // 5. Studio Portfolio modal
    await openPanel("dashboards");
    const pfTrigger = page.locator("[data-open-studio-portfolio]").first();
    if ((await pfTrigger.count()) > 0 && (await pfTrigger.isVisible().catch(() => false))) {
      await pfTrigger.click();
      await page.locator("[data-studio-portfolio-modal]").first().waitFor({ state: "visible", timeout: 5000 });
      await page.waitForTimeout(300);
      record("Studio Portfolio Modal", await runAxe(page, "Studio Portfolio Modal"));
      await page.keyboard.press("Escape");
      await page.locator("[data-studio-portfolio-modal]").first().waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    }

    // 6. Report Packs panel
    if (await openPanel("packs")) {
      record("Report Packs Panel", await runAxe(page, "Report Packs Panel"));
    }

    // 7. Settings panel
    if (await openPanel("settings")) {
      record("Settings Panel", await runAxe(page, "Settings Panel"));
      await page.keyboard.press("Escape");
      await page.locator(".modal-backdrop").first().waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    }

    // 8. Schedule / Gantt (Dark & Light)
    const schedTab = page.locator("[role='tablist'][aria-label='Project sheets'] [role='tab']").filter({ hasText: /Delivery Schedule/i }).first();
    if ((await schedTab.count()) > 0 && (await schedTab.isVisible().catch(() => false))) {
      await schedTab.click();
      await page.waitForTimeout(700);
    }
    await setTheme(page, "dark");
    record("Schedule / Gantt (dark)", await runAxe(page, "Schedule / Gantt (dark)"));
    await setTheme(page, "light");
    record("Schedule / Gantt (light)", await runAxe(page, "Schedule / Gantt (light)"));

    // 9. Calendar (Dark & Light)
    const calBtn = page.locator("button[aria-label='Calendar']").first();
    if ((await calBtn.count()) > 0 && (await calBtn.isVisible().catch(() => false))) {
      await calBtn.click();
      await page.waitForTimeout(500);
      await setTheme(page, "dark");
      record("Calendar (dark)", await runAxe(page, "Calendar (dark)"));
      await setTheme(page, "light");
      record("Calendar (light)", await runAxe(page, "Calendar (light)"));
    }

    // 10. Network (Dark & Light)
    const netBtn = page.locator("button[aria-label='Network']").first();
    if ((await netBtn.count()) > 0 && (await netBtn.isVisible().catch(() => false))) {
      await netBtn.click();
      await page.waitForTimeout(500);
      await setTheme(page, "dark");
      record("Network (dark)", await runAxe(page, "Network (dark)"));
      await setTheme(page, "light");
      record("Network (light)", await runAxe(page, "Network (light)"));
    }

    const ensurePanelOpen = async (panelId) => {
      let btn = page.locator(`button[data-panel='${panelId}']`).first();
      if (!(await btn.isVisible().catch(() => false))) {
        const morePanels = page.locator("button[aria-label='More panels']").first();
        if (await morePanels.isVisible().catch(() => false)) {
          await morePanels.click();
          await page.waitForTimeout(200);
          btn = page.locator(`button[data-panel='${panelId}']`).first();
        }
      }
      if ((await btn.count()) === 0 || !(await btn.isVisible().catch(() => false))) return false;
      if ((await btn.getAttribute("aria-pressed")) !== "true") {
        await btn.click();
        await page.waitForTimeout(450);
      }
      return true;
    };

    const checkRailSelectOverflow = async (surfaceName) => {
      const hits = await page.evaluate(() => {
        const bad = [];
        for (const el of document.querySelectorAll(".rail-panel-body .uisel, [data-rail-body] .uisel")) {
          const box = el.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          const container = el.closest(".rail-panel-body, [data-rail-body], .dv-content-container");
          if (!container) continue;
          const cbox = container.getBoundingClientRect();
          if (cbox.width === 0) continue;
          const over = box.right - cbox.right;
          if (over > 2) {
            bad.push({ label: el.getAttribute("aria-label") || el.textContent?.trim() || "(select)", over: Math.round(over * 10) / 10 });
          }
        }
        return bad;
      });
      if (hits.length > 0) {
        console.log(`  [OVERFLOW] ${surfaceName}: ${JSON.stringify(hits)}`);
      }
      return hits;
    };

    const railOverflows = [];

    // 11. Kanban (Dark & Light)
    const boardBtn = page.locator("button[aria-label='Board']").first();
    if ((await boardBtn.count()) > 0 && (await boardBtn.isVisible().catch(() => false))) {
      await boardBtn.click();
      await page.waitForTimeout(400);
      const kanbanModeBtn = page.locator("[data-board-ribbon='true'] button").filter({ hasText: /^Kanban$/i }).first();
      if (await kanbanModeBtn.isVisible().catch(() => false)) {
        await kanbanModeBtn.click();
        await page.waitForTimeout(400);
      }
      await setTheme(page, "dark");
      record("Kanban (dark)", await runAxe(page, "Kanban (dark)"));
      await setTheme(page, "light");
      record("Kanban (light)", await runAxe(page, "Kanban (light)"));
    }

    // 12. Rail panels converted to themed <Select> (Dark & Light) + right-edge overflow check
    for (const [panelId, label] of [
      ["documents", "Documents Panel"],
      ["recovery", "Recovery Panel"],
      ["cost", "Cost Panel"],
      ["lookahead", "Look-Ahead Panel"],
      ["history", "History Panel"],
    ]) {
      if (await ensurePanelOpen(panelId)) {
        await setTheme(page, "dark");
        record(`${label} (dark)`, await runAxe(page, `${label} (dark)`));
        railOverflows.push(...(await checkRailSelectOverflow(`${label} (dark)`)));
        await setTheme(page, "light");
        record(`${label} (light)`, await runAxe(page, `${label} (light)`));
        railOverflows.push(...(await checkRailSelectOverflow(`${label} (light)`)));
      }
    }

    console.log(
      `a11y-audit: TOTAL critical=${totals.critical} serious=${totals.serious} moderate=${totals.moderate} minor=${totals.minor} railSelectOverflows=${railOverflows.length}`,
    );
    if (criticalHits.length > 0 || railOverflows.length > 0) {
      console.error(`a11y-audit: FAILED — ${criticalHits.length} critical violation(s), ${railOverflows.length} rail select overflow(s).`);
      process.exitCode = 1;
    } else {
      console.log("a11y-audit: OK (0 critical violations)");
    }
  } finally {
    await browser?.close().catch(() => {});
    server.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error("a11y-audit: FAILED —", err);
  process.exit(1);
});
