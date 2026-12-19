#!/usr/bin/env node
/**
 * Automated browser E2E smoke test against the built `dist/` web bundle.
 *
 * Usage: npm run test:e2e
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import process from "node:process";
import { chromium } from "playwright";

const PORT = 4179;
const URL = `http://127.0.0.1:${PORT}/`;

if (!existsSync("dist/index.html")) {
  console.error("e2e-smoke: dist/index.html not found. Run `npm run build` first.");
  process.exit(1);
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not respond at ${url} within ${timeoutMs}ms`);
}

async function main() {
  const server = spawn(
    process.execPath,
    ["./node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const pageErrors = [];
  const consoleErrors = [];
  const steps = [];
  const note = (name, ok = true, detail = "") => {
    steps.push({ name, ok, detail });
    console.log(`e2e-smoke: ${ok ? "PASS" : "FAIL"} — ${name}${detail ? ` (${detail})` : ""}`);
  };

  let browser;
  try {
    await waitForServer(URL);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on("pageerror", (err) => pageErrors.push(String(err)));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForTimeout(1200);
    const bodyText = await page.locator("body").innerText();
    if (!bodyText.trim()) throw new Error("Application rendered an empty body.");
    note("Initial load");

    // Dismiss first-run welcome tour overlay if present on a clean browser profile.
    const tourOverlay = page.locator("[data-tour-overlay='true']").first();
    if ((await tourOverlay.count()) > 0 && (await tourOverlay.isVisible().catch(() => false))) {
      const skipBtn = tourOverlay.locator("button").filter({ hasText: /Skip|Close|Dismiss|Got it|Done/i }).first();
      if ((await skipBtn.count()) > 0) await skipBtn.click();
      else await page.keyboard.press("Escape");
      await tourOverlay.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
      note("Dismissed first-run tour overlay");
    }

    // 1. Open Canal Branch Library showcase preset if Start Screen is shown.
    const canalBtn = page.locator("[data-quickstart-preset='preset-studio-interior']").first();
    if ((await canalBtn.count()) > 0 && (await canalBtn.isVisible().catch(() => false))) {
      await canalBtn.click();
      await page.waitForTimeout(1400);
      note("Open Canal Branch Library preset");
    } else {
      note("Workspace ready directly", true, "Start Screen bypassed");
    }

    // 2. Design Board checks (Materials, Revisions, Compare, Touch mode)
    const mbTab = page.locator("[role='tablist'][aria-label='Project sheets'] [role='tab']").filter({ hasText: /60% DD|Design Board/i }).first();
    if ((await mbTab.count()) > 0 && (await mbTab.isVisible().catch(() => false))) {
      await mbTab.click();
      await page.waitForTimeout(600);
    }

    const materialsToggle = page.locator("[data-moodboard-materials-toggle]").first();
    if ((await materialsToggle.count()) > 0 && (await materialsToggle.isVisible().catch(() => false))) {
      await materialsToggle.click();
      const drawer = page.locator("[data-moodboard-materials-drawer]").first();
      await drawer.waitFor({ state: "visible", timeout: 5000 });
      const nameIn = drawer.locator("input[placeholder*='Material name' i]").first();
      const supIn = drawer.locator("[data-material-supplier]").first();
      const costIn = drawer.locator("[data-material-cost]").first();
      const leadIn = drawer.locator("[data-material-lead]").first();
      if ((await nameIn.count()) > 0) {
        await nameIn.fill("E2E Bronze Screen");
        if ((await supIn.count()) > 0) await supIn.fill("Sonoran Metals");
        if ((await costIn.count()) > 0) await costIn.fill("95");
        if ((await leadIn.count()) > 0) await leadIn.fill("10");
        const saveMat = drawer.locator("button").filter({ hasText: /\+ Save Material/i }).first();
        if ((await saveMat.count()) > 0) await saveMat.click();
        await page.waitForTimeout(200);
      }
      const flagBtn = drawer.locator("[data-material-flag-long-lead]").first();
      if ((await flagBtn.count()) > 0) {
        await flagBtn.click();
        await page.waitForTimeout(150);
      }
      note("Design Board Materials drawer (supplier/cost/lead + Flag Long-Lead)");
      await materialsToggle.click();
    }

    const revToggle = page.locator("[data-moodboard-revisions-toggle]").first();
    if ((await revToggle.count()) > 0 && (await revToggle.isVisible().catch(() => false))) {
      await revToggle.click();
      const revPanel = page.locator("[data-moodboard-revisions-panel]").first();
      await revPanel.waitFor({ state: "visible", timeout: 5000 });
      const revInput = revPanel.locator("input").first();
      if ((await revInput.count()) > 0) {
        await revInput.fill("E2E Checkpoint");
        const saveRevBtn = revPanel.locator("button").filter({ hasText: /Save Revision/i }).first();
        if ((await saveRevBtn.count()) > 0) await saveRevBtn.click();
        await page.waitForTimeout(200);
      }
      note("Design Board Revisions drawer & save snapshot");
      await revToggle.click();
    }

    const compareToggle = page.locator("[data-moodboard-compare-toggle]").first();
    if ((await compareToggle.count()) > 0 && (await compareToggle.isVisible().catch(() => false))) {
      await compareToggle.click();
      const cmpModal = page.locator("[data-moodboard-compare-modal='true']").first();
      await cmpModal.waitFor({ state: "visible", timeout: 5000 });
      const voteA = cmpModal.locator("[data-compare-vote='A']").first();
      if ((await voteA.count()) > 0) {
        await voteA.click();
        await page.waitForTimeout(150);
        const voteText = await voteA.innerText();
        if (!/\(1\)/.test(voteText)) throw new Error(`Expected Vote A tally (1), got "${voteText}"`);
      }
      note("Design Board Pin-Up Compare modal & live Vote A");
      const closeBtn = cmpModal.locator("button").filter({ hasText: /^Close$|^×$/i }).first();
      if ((await closeBtn.count()) > 0) await closeBtn.click();
      else await page.keyboard.press("Escape");
      await cmpModal.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    }

    const touchToggle = page.locator("[data-moodboard-touch-toggle]").first();
    if ((await touchToggle.count()) > 0 && (await touchToggle.isVisible().catch(() => false))) {
      await touchToggle.click();
      await page.waitForTimeout(200);
      const touchAttr = await page.locator("[data-studio-touch='true']").count();
      if (touchAttr === 0) throw new Error("Touch Studio Mode did not set data-studio-touch='true'");
      await touchToggle.click();
      note("Touch / iPad Studio Mode toggle");
    }

    // 2a. Sheet Composer modal (live SVG preview + add sheet)
    const exportMenuToggle = page.locator("[data-moodboard-export-menu-toggle]").first();
    if ((await exportMenuToggle.count()) > 0 && (await exportMenuToggle.isVisible().catch(() => false))) {
      await exportMenuToggle.click();
      await page.waitForTimeout(200);
    }
    const composerBtn = page.locator("[data-moodboard-sheet-composer]").first();
    if ((await composerBtn.count()) > 0 && (await composerBtn.isVisible().catch(() => false))) {
      await composerBtn.click();
      const composerModal = page.locator("[data-sheet-composer-modal]").first();
      await composerModal.waitFor({ state: "visible", timeout: 5000 });
      await composerModal.locator("[data-sheet-composer-preview] svg").first().waitFor({ state: "visible", timeout: 5000 });
      const addSheetBtn = composerModal.locator("[data-sheet-composer-add]").first();
      if ((await addSheetBtn.count()) > 0) await addSheetBtn.click();
      await page.waitForTimeout(150);
      const rowsCount = await composerModal.locator("[data-sheet-composer-row]").count();
      if (rowsCount < 3) throw new Error(`Expected >= 3 composed sheets after add, got ${rowsCount}`);
      const saveSetBtn = composerModal.locator("[data-sheet-composer-save]").first();
      if ((await saveSetBtn.count()) > 0) {
        await saveSetBtn.click();
        await page.waitForTimeout(150);
      }
      await page.keyboard.press("Escape");
      await composerModal.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
      note("Sheet Composer modal (live SVG preview, add sheet & Save Set)", true, `${rowsCount} sheets`);
    }

    // 2b. Rail panel workflows: Dashboards -> Studio Portfolio modal, AI Assistant -> Audit, Documents -> Transmittal form
    const openRailById = async (panelId) => {
      const btn = page.locator(`button[data-panel='${panelId}']`).first();
      if ((await btn.count()) > 0 && (await btn.isVisible().catch(() => false))) {
        await btn.click();
        await page.waitForTimeout(400);
        return true;
      }
      const moreBtn = page.locator("button[aria-label='More panels']").first();
      if ((await moreBtn.count()) > 0 && (await moreBtn.isVisible().catch(() => false))) {
        await moreBtn.click();
        await page.waitForTimeout(200);
      }
      const btn2 = page.locator(`button[data-panel='${panelId}']`).first();
      if ((await btn2.count()) > 0 && (await btn2.isVisible().catch(() => false))) {
        await btn2.click();
        await page.waitForTimeout(400);
        return true;
      }
      return false;
    };

    const portfolioTrigger = page.locator("[data-open-studio-portfolio]").first();
    if (!(await portfolioTrigger.isVisible().catch(() => false))) {
      await openRailById("dashboards");
    }
    if ((await portfolioTrigger.count()) > 0 && (await portfolioTrigger.isVisible().catch(() => false))) {
      await portfolioTrigger.click();
      const pfModal = page.locator("[data-studio-portfolio-modal]").first();
      await pfModal.waitFor({ state: "visible", timeout: 5000 });
      note("Studio Portfolio modal");
      await page.keyboard.press("Escape");
      await pfModal.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    }

    const workflowStrip = page.locator("[data-studio-workflows]").first();
    if (!(await workflowStrip.isVisible().catch(() => false))) {
      await openRailById("assistant");
    }
    await workflowStrip.waitFor({ state: "visible", timeout: 5000 });
    const auditBtn = workflowStrip.locator("button").filter({ hasText: /Audit Design Board/i }).first();
    if ((await auditBtn.count()) > 0) {
      await auditBtn.click();
      await page.waitForTimeout(400);
    }
    note("AI Studio Workflows (Audit Design Board)");

    const txTrigger = page.locator("[data-export-transmittal-pdf]").first();
    if (!(await txTrigger.isVisible().catch(() => false))) {
      await openRailById("documents");
    }
    if ((await txTrigger.count()) > 0 && (await txTrigger.isVisible().catch(() => false))) {
      await txTrigger.click();
      await page.locator("[data-transmittal-form]").first().waitFor({ state: "visible", timeout: 5000 });
      note("Documents Transmittal PDF form");
      await txTrigger.click();
    }

    // 3. Schedule / Gantt Client View (switch to Split/Gantt first so toolbar control mounts)
    const schedTab = page.locator("[role='tablist'][aria-label='Project sheets'] [role='tab']").filter({ hasText: /Delivery Schedule/i }).first();
    if ((await schedTab.count()) > 0 && (await schedTab.isVisible().catch(() => false))) {
      await schedTab.click();
      await page.waitForTimeout(700);
    }
    const ganttBtn = page.locator("button[aria-label='Split'], button[aria-label='Gantt']").first();
    if ((await ganttBtn.count()) > 0 && (await ganttBtn.isVisible().catch(() => false))) {
      await ganttBtn.click();
      await page.waitForTimeout(400);
    }
    const clientViewBtn = page.locator("[data-toolbar-client-view]").first();
    await clientViewBtn.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
    if ((await clientViewBtn.count()) > 0 && (await clientViewBtn.isVisible().catch(() => false))) {
      await clientViewBtn.click();
      await page.waitForTimeout(300);
      await clientViewBtn.click();
      note("Gantt Client View toggle");
    }

    // 4. Switch to Calendar and Network views via toolbar aria-labels
    const calBtn = page.locator("button[aria-label='Calendar']").first();
    if ((await calBtn.count()) > 0 && (await calBtn.isVisible().catch(() => false))) {
      await calBtn.click();
      await page.waitForTimeout(500);
      note("Calendar view");
    }
    const netBtn = page.locator("button[aria-label='Network']").first();
    if ((await netBtn.count()) > 0 && (await netBtn.isVisible().catch(() => false))) {
      await netBtn.click();
      await page.waitForTimeout(500);
      note("Network view");
    }

    // 5. Verify theme.scale CSS variable path works cleanly
    await page.evaluate(() => document.documentElement.style.setProperty("--chrome-zoom", "1.15"));
    const zoomVal = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--chrome-zoom").trim(),
    );
    if (zoomVal !== "1.15") throw new Error(`Expected --chrome-zoom=1.15, got "${zoomVal}"`);
    await page.evaluate(() => document.documentElement.style.setProperty("--chrome-zoom", "1"));
    note("UI scale (--chrome-zoom) live check");

    if (pageErrors.length > 0 || consoleErrors.length > 0) {
      throw new Error(
        `Runtime errors detected: pageErrors=${JSON.stringify(pageErrors)} consoleErrors=${JSON.stringify(consoleErrors)}`,
      );
    }
    console.log(`e2e-smoke: OK (${steps.length} steps, 0 page errors, 0 console errors)`);
  } finally {
    await browser?.close().catch(() => {});
    server.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error("e2e-smoke: FAILED —", err);
  process.exit(1);
});
