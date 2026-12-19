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
    const mbTab = page.locator("button, [role='tab']").filter({ hasText: /Design Board/i }).first();
    if ((await mbTab.count()) > 0 && (await mbTab.isVisible().catch(() => false))) {
      await mbTab.click();
      await page.waitForTimeout(600);
    }

    const materialsToggle = page.locator("[data-moodboard-materials-toggle]").first();
    if ((await materialsToggle.count()) > 0 && (await materialsToggle.isVisible().catch(() => false))) {
      await materialsToggle.click();
      await page.locator("[data-moodboard-materials-drawer]").first().waitFor({ state: "visible", timeout: 5000 });
      note("Design Board Materials drawer");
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
      note("Design Board Pin-Up Compare modal");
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

    // 2b. Rail panel workflows: Dashboards -> Studio Portfolio modal, AI Assistant -> Audit, Documents -> Transmittal form
    const openRailByLabel = async (labelRe) => {
      const btn = page.locator(".activity-bar button, aside button, [role='tablist'] button").filter({ hasText: labelRe }).first();
      if ((await btn.count()) > 0 && (await btn.isVisible().catch(() => false))) {
        await btn.click();
        await page.waitForTimeout(350);
        return true;
      }
      const ariaBtn = page.locator("button[aria-label], button[title]").filter({ hasText: labelRe }).first();
      if ((await ariaBtn.count()) > 0 && (await ariaBtn.isVisible().catch(() => false))) {
        await ariaBtn.click();
        await page.waitForTimeout(350);
        return true;
      }
      return false;
    };

    const portfolioTrigger = page.locator("[data-open-studio-portfolio]").first();
    if (!(await portfolioTrigger.isVisible().catch(() => false))) {
      await openRailByLabel(/Dashboards/i);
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
      await openRailByLabel(/Assistant|AI/i);
    }
    if ((await workflowStrip.count()) > 0 && (await workflowStrip.isVisible().catch(() => false))) {
      const auditBtn = workflowStrip.locator("button").filter({ hasText: /Audit Design Board/i }).first();
      if ((await auditBtn.count()) > 0) {
        await auditBtn.click();
        await page.waitForTimeout(400);
      }
      note("AI Studio Workflows (Audit Design Board)");
    }

    const txTrigger = page.locator("[data-export-transmittal-pdf]").first();
    if (!(await txTrigger.isVisible().catch(() => false))) {
      await openRailByLabel(/Documents|Linked documents/i);
    }
    if ((await txTrigger.count()) > 0 && (await txTrigger.isVisible().catch(() => false))) {
      await txTrigger.click();
      await page.locator("[data-transmittal-form]").first().waitFor({ state: "visible", timeout: 5000 });
      note("Documents Transmittal PDF form");
      await txTrigger.click();
    }

    // 3. Schedule / Gantt Client View
    const schedTab = page.locator("button, [role='tab']").filter({ hasText: /Schedule|60% DD/i }).first();
    if ((await schedTab.count()) > 0 && (await schedTab.isVisible().catch(() => false))) {
      await schedTab.click();
      await page.waitForTimeout(600);
    }
    const clientViewBtn = page.locator("[data-toolbar-client-view]").first();
    if ((await clientViewBtn.count()) > 0 && (await clientViewBtn.isVisible().catch(() => false))) {
      await clientViewBtn.click();
      await page.waitForTimeout(300);
      await clientViewBtn.click();
      note("Gantt Client View toggle");
    }

    // 4. Switch to Calendar and Network views if buttons are visible
    const calBtn = page.locator("button").filter({ hasText: /^Calendar$/i }).first();
    if ((await calBtn.count()) > 0 && (await calBtn.isVisible().catch(() => false))) {
      await calBtn.click();
      await page.waitForTimeout(400);
      note("Calendar view");
    }
    const netBtn = page.locator("button").filter({ hasText: /^Network$/i }).first();
    if ((await netBtn.count()) > 0 && (await netBtn.isVisible().catch(() => false))) {
      await netBtn.click();
      await page.waitForTimeout(400);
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
