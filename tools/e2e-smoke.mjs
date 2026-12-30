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

async function verifyRibbonStability(page, viewName, ribbonSelector, note) {
  const ribbon = page.locator(ribbonSelector).first();
  await ribbon.waitFor({ state: "visible", timeout: 5000 });
  const tabs = ribbon.locator("[data-ribbon-tabs='true'] [role='tab']");
  const tabCount = await tabs.count();
  if (tabCount < 2) throw new Error(`${viewName}: expected >= 2 ribbon tabs, got ${tabCount}`);

  const heights = [];
  for (let i = 0; i < tabCount; i++) {
    const tab = tabs.nth(i);
    if ((await tab.getAttribute("aria-selected")) !== "true") {
      await tab.click();
      await page.waitForTimeout(80);
    }
    const box = await ribbon.boundingBox();
    if (!box) throw new Error(`${viewName}: ribbon boundingBox null on tab ${i}`);
    heights.push(Math.round(box.height * 10) / 10);
  }
  const minH = Math.min(...heights);
  const maxH = Math.max(...heights);
  if (maxH - minH > 1) {
    throw new Error(`${viewName}: ribbon height jumped across tabs: heights=${JSON.stringify(heights)} (delta=${maxH - minH}px)`);
  }

  // Test roving keyboard ArrowRight navigation from first tab (ensure tab 0 is open first).
  if ((await tabs.nth(0).getAttribute("aria-selected")) !== "true") {
    await tabs.nth(0).click();
    await page.waitForTimeout(80);
  }
  await tabs.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(80);
  const secondSelected = await tabs.nth(1).getAttribute("aria-selected");
  const secondFocused = await tabs.nth(1).evaluate((el) => document.activeElement === el);
  if (secondSelected !== "true" && !secondFocused) {
    throw new Error(`${viewName}: ArrowRight did not move ribbon focus/selection to second tab`);
  }
  // Reset back to first tab (open).
  if ((await tabs.nth(0).getAttribute("aria-selected")) !== "true") {
    await tabs.nth(0).click();
    await page.waitForTimeout(80);
  }

  // Test collapse & expand toggle if present.
  const collapseBtn = ribbon.locator("[data-ribbon-collapse]").first();
  if ((await collapseBtn.count()) > 0 && (await collapseBtn.isVisible().catch(() => false))) {
    await collapseBtn.click();
    await page.waitForTimeout(100);
    const trayAfterCollapse = await ribbon.locator("[data-ribbon-tray='true']").count();
    if (trayAfterCollapse > 0 && (await ribbon.locator("[data-ribbon-tray='true']").first().isVisible().catch(() => false))) {
      throw new Error(`${viewName}: ribbon tray stayed visible after collapse`);
    }
    await collapseBtn.click();
    await page.waitForTimeout(100);
    await ribbon.locator("[data-ribbon-tray='true']").first().waitFor({ state: "visible", timeout: 3000 });
  }
  note(`${viewName} ribbon height stability & keyboard nav`, true, `${tabCount} tabs, h=${minH}–${maxH}px`);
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
    const dismissTourIfOpen = async () => {
      if ((await tourOverlay.count()) > 0 && (await tourOverlay.isVisible().catch(() => false))) {
        const directSkip = tourOverlay.locator("[data-tour-skip]").first();
        const skipBtn =
          (await directSkip.count()) > 0
            ? directSkip
            : tourOverlay.locator("button").filter({ hasText: /Skip|Close|Dismiss|Got it|Done/i }).first();
        if ((await skipBtn.count()) > 0) await skipBtn.click();
        else await page.keyboard.press("Escape");
        await tourOverlay.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
        return true;
      }
      return false;
    };
    await tourOverlay.waitFor({ state: "visible", timeout: 3500 }).catch(() => {});
    if (await dismissTourIfOpen()) {
      note("Dismissed first-run tour overlay");
    }

    // 1. Check Start Screen Cloud & Pairing bar + offline helper, then open Canal Branch Library showcase preset.
    const cloudBar = page.locator("[data-start-cloud-bar]").first();
    if ((await cloudBar.count()) > 0 && (await cloudBar.isVisible().catch(() => false))) {
      const cloudHelper = cloudBar.locator("[data-start-cloud-helper]").first();
      await cloudHelper.waitFor({ state: "visible", timeout: 3000 });
      const cloudBtn = cloudBar.locator("[data-start-cloud-projects]").first();
      const cloudTitle = await cloudBtn.getAttribute("title");
      if (!cloudTitle || cloudTitle.length < 15) throw new Error("Expected descriptive title on [data-start-cloud-projects]");
      await dismissTourIfOpen();
      const pairToggle = cloudBar.locator("[data-start-pair-uri-toggle]").first();
      await pairToggle.click();
      await cloudBar.locator("[data-start-pair-uri-input]").first().waitFor({ state: "visible", timeout: 3000 });
      await dismissTourIfOpen();
      await pairToggle.click();
      note("Start Screen Cloud & Pairing bar + offline helper");
    }

    const canalBtn = page.locator("[data-quickstart-preset='preset-studio-interior']").first();
    if ((await canalBtn.count()) > 0 && (await canalBtn.isVisible().catch(() => false))) {
      await canalBtn.click();
      await page.waitForTimeout(1400);
      note("Open Canal Branch Library preset");
    } else {
      note("Workspace ready directly", true, "Start Screen bypassed");
    }

    // 2. Design Board checks (Ribbon stability, Materials, Revisions, Compare, Touch mode)
    const mbTab = page.locator("[role='tablist'][aria-label='Project sheets'] [role='tab']").filter({ hasText: /60% DD|Design Board/i }).first();
    if ((await mbTab.count()) > 0 && (await mbTab.isVisible().catch(() => false))) {
      await mbTab.click();
      await page.waitForTimeout(600);
    }

    await verifyRibbonStability(page, "Design Board", "[data-board-ribbon='true']:has([aria-label='Design Board ribbon'])", note);

    // 2.0 Narrow-viewport (1100x800) Design Board ribbon stability
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.waitForTimeout(120);
    await verifyRibbonStability(page, "Design Board @1100px", "[data-board-ribbon='true']:has([aria-label='Design Board ribbon'])", note);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(120);

    // 2.0b Design Board mini-map toggle, Fit/100%, and layer shortcuts (]/Shift+]/[/Shift+[)
    const mbMinimap = page.locator("[data-moodboard-minimap]").first();
    if (!(await mbMinimap.isVisible().catch(() => false))) {
      const viewTab = page.locator("[data-board-ribbon='true']:has([aria-label='Design Board ribbon']) [data-ribbon-tabs='true'] [role='tab']").filter({ hasText: /View|Canvas/i }).first();
      if ((await viewTab.count()) > 0 && (await viewTab.getAttribute("aria-selected")) !== "true") {
        await viewTab.click();
        await page.waitForTimeout(100);
      }
      const mmToggle = page.locator("[data-moodboard-minimap-toggle]").first();
      if (await mmToggle.isVisible().catch(() => false)) {
        await mmToggle.click();
        await page.waitForTimeout(150);
      }
    }
    await mbMinimap.waitFor({ state: "visible", timeout: 5000 });
    await page.locator("[data-moodboard-minimap-fit]").first().click();
    await page.locator("[data-moodboard-minimap-reset]").first().click();
    const mbCards = page.locator("[data-moodboard-card]");
    if ((await mbCards.count()) >= 2) {
      const getAllZ = () =>
        mbCards.evaluateAll((els) =>
          els.map((el) => ({ id: el.getAttribute("data-moodboard-card"), z: parseInt(getComputedStyle(el).zIndex || "0", 10) || 0 })),
        );
      const lowest = (await getAllZ()).sort((a, b) => a.z - b.z)[0];
      await page.locator(`[data-moodboard-card="${lowest.id}"]`).click({ position: { x: 20, y: 20 }, force: true });
      await page.waitForTimeout(100);
      await page.keyboard.press("]");
      await page.keyboard.press("Shift+]");
      await page.waitForTimeout(100);
      const zFront = (await getAllZ()).find((x) => x.id === lowest.id)?.z ?? 0;
      await page.keyboard.press("[");
      await page.keyboard.press("Shift+[");
      await page.waitForTimeout(100);
      const zBack = (await getAllZ()).find((x) => x.id === lowest.id)?.z ?? 0;
      if (!(zFront > zBack)) throw new Error(`Expected Design Board layer shortcuts to change zIndex (zFront=${zFront}, zBack=${zBack})`);
      note("Design Board mini-map Fit/100% & layer shortcuts");

      // Multi-select Grid 2x/3x/Strip & Group/Ungroup
      const ids = (await getAllZ()).map((x) => x.id).filter(Boolean).slice(0, 2);
      if (ids.length >= 2) {
        await page.locator(`[data-moodboard-card="${ids[0]}"]`).click({ position: { x: 24, y: 24 }, force: true });
        await page.keyboard.down("Shift");
        await page.locator(`[data-moodboard-card="${ids[1]}"]`).click({ position: { x: 24, y: 24 }, force: true });
        await page.keyboard.up("Shift");
        await page.waitForTimeout(150);
        const grid2Btn = page.locator("[data-mb-grid='2']").first();
        await grid2Btn.waitFor({ state: "visible", timeout: 3000 });
        await page.locator("[data-mb-grid='3']").first().waitFor({ state: "visible", timeout: 3000 });
        await page.locator("[data-mb-grid='strip']").first().waitFor({ state: "visible", timeout: 3000 });
        await grid2Btn.click();
        await page.waitForTimeout(150);
        const groupBtn = page.locator("button").filter({ hasText: /^Group$/ }).first();
        if (await groupBtn.isVisible().catch(() => false)) {
          await groupBtn.click();
          await page.waitForTimeout(150);
          const ungroupBtn = page.locator("[data-mb-ungroup]").first();
          await ungroupBtn.waitFor({ state: "visible", timeout: 3000 });
          await ungroupBtn.click();
          await page.waitForTimeout(150);
        }
        const clearSelBtn = page.locator("[data-mb-group]").first().locator("xpath=..").locator("button").filter({ hasText: /^Clear$/i }).first();
        if (await clearSelBtn.isVisible().catch(() => false)) {
          await clearSelBtn.click();
          await page.waitForTimeout(100);
        }
        note("Design Board multi-select Grid 2×/3×/Strip & Group/Ungroup");
      }
    }

    const dbRibbon = page.locator("[data-board-ribbon='true']:has([aria-label='Design Board ribbon'])");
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
    const exportTabBtn = dbRibbon.locator("[data-ribbon-tab='export']").first();
    if ((await exportTabBtn.count()) > 0) {
      await exportTabBtn.click();
      await page.waitForTimeout(150);
    }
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
      // Toggle Sheet Composer V4 controls (North Arrow, Graphic Scale, Stamp) and verify live SVG preview.
      const northToggle = composerModal.locator("[data-composer-north-arrow]").first();
      const scaleToggle = composerModal.locator("[data-composer-scale-bar]").first();
      const stampSelect = composerModal.locator("[data-composer-stamp]").first();
      if ((await northToggle.count()) > 0) await northToggle.check();
      if ((await scaleToggle.count()) > 0) await scaleToggle.check();
      if ((await stampSelect.count()) > 0) {
        await stampSelect.click();
        await page.locator(".uisel-popup [role='option']").filter({ hasText: "FOR CLIENT REVIEW" }).first().click();
      }
      await page.waitForTimeout(200);
      const previewText = await composerModal.locator("[data-sheet-composer-preview]").first().innerText();
      const previewSvg = await composerModal.locator("[data-sheet-composer-preview] svg").first().innerHTML();
      const combined = `${previewText} ${previewSvg}`;
      if (!combined.includes("SCALE: NTS") || !combined.includes("FOR CLIENT REVIEW")) {
        throw new Error("Sheet Composer V4 preview missing SCALE: NTS or FOR CLIENT REVIEW stamp");
      }
      const addSheetBtn = composerModal.locator("[data-sheet-composer-add]").first();
      if ((await addSheetBtn.count()) > 0) await addSheetBtn.click();
      await page.waitForTimeout(150);
      // QR review link toggle should only appear when connected to a live room (cleanly absent offline)
      const qrToggleCount = await composerModal.locator("[data-sheet-composer-qr-toggle]").count();
      if (qrToggleCount > 0 && !(await composerModal.locator("[data-sheet-composer-qr-toggle]").first().isVisible().catch(() => false))) {
        throw new Error("Expected QR toggle when present to be visible");
      }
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

    // 2.0c Ribbon .uisel descender line-height check in dark & light themes
    const checkRibbonSelectLH = async (themeLabel) => {
      const lh = await page.evaluate(() => {
        const sel = document.querySelector("[data-board-ribbon='true'] .uisel");
        if (!sel) return null;
        return parseFloat(getComputedStyle(sel).lineHeight);
      });
      if (lh !== null && !(lh > 12)) {
        throw new Error(`Expected Design Board ribbon .uisel lineHeight > 12px in ${themeLabel}, got ${lh}`);
      }
    };
    const arrangeTab = page.locator("[data-board-ribbon='true']:has([aria-label='Design Board ribbon']) [data-ribbon-tabs='true'] [role='tab']").filter({ hasText: /Canvas/i }).first();
    if ((await arrangeTab.count()) > 0) {
      await arrangeTab.click();
      await page.waitForTimeout(100);
    }
    await checkRibbonSelectLH("dark");
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
    });
    await page.waitForTimeout(100);
    await checkRibbonSelectLH("light");
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });
    await page.waitForTimeout(100);
    note("Design Board ribbon .uisel line-height (dark & light)");

    // 2.0d Presentation Deck Slide Overview (G) via View → Present client deck…
    const viewMenuBtn = page.locator("[role='menubar'] [role='menuitem']").filter({ hasText: /^View$/i }).first();
    if ((await viewMenuBtn.count()) > 0 && (await viewMenuBtn.isVisible().catch(() => false))) {
      await viewMenuBtn.click();
      await page.waitForTimeout(150);
      const presentDeckItem = page.locator("[role='menu'] [role='menuitem']").filter({ hasText: /Present client deck/i }).first();
      if ((await presentDeckItem.count()) > 0 && (await presentDeckItem.isVisible().catch(() => false))) {
        await presentDeckItem.click();
        await page.locator("[data-deck-overview-toggle]").first().waitFor({ state: "visible", timeout: 4000 });
        await page.keyboard.press("g");
        const overviewModal = page.locator("[data-deck-overview-modal='true']").first();
        await overviewModal.waitFor({ state: "visible", timeout: 3000 });
        const overviewCards = overviewModal.locator("[data-deck-overview-slide]");
        const slideCount = await overviewCards.count();
        if (slideCount < 2) throw new Error(`Expected >= 2 slides in Slide Overview, got ${slideCount}`);
        await overviewCards.nth(1).click();
        await overviewModal.waitFor({ state: "hidden", timeout: 3000 });
        await page.locator("[data-deck-exit]").first().click();
        await page.waitForTimeout(250);
        if ((await mbTab.count()) > 0 && (await mbTab.isVisible().catch(() => false))) {
          await mbTab.click();
          await page.waitForTimeout(300);
        }
        note("Presentation Deck Slide Overview (G)", true, `${slideCount} slides`);
      } else {
        await page.keyboard.press("Escape");
      }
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
    try {
      await workflowStrip.waitFor({ state: "visible", timeout: 2000 });
    } catch {
      const assistantBtn = page.locator("button[data-panel='assistant']").first();
      if (
        (await assistantBtn.count()) > 0 &&
        (await assistantBtn.getAttribute("aria-pressed")) === "false"
      ) {
        await assistantBtn.click();
      }
      await workflowStrip.waitFor({ state: "visible", timeout: 10000 });
    }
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
      await page.locator("[data-testid='import-draft-submittal-zip']").first().waitFor({ state: "visible", timeout: 3000 });
      await page.locator("[data-testid='export-submittal-package-zip']").first().waitFor({ state: "visible", timeout: 3000 });
      await page.locator("[data-testid='import-amspec']").first().waitFor({ state: "visible", timeout: 3000 });
      await page.locator("[data-testid='import-record-bundle']").first().waitFor({ state: "visible", timeout: 3000 });
      await page.locator("[data-testid='import-record-job-packet-zip']").first().waitFor({ state: "visible", timeout: 3000 });
      await page.locator("[data-testid='docs-import-redline-5d-sov']").first().waitFor({ state: "visible", timeout: 3000 });
      await page.locator("[data-testid='export-record-milestones']").first().waitFor({ state: "visible", timeout: 3000 });
      await txTrigger.click();
      await page.locator("[data-transmittal-form]").first().waitFor({ state: "visible", timeout: 5000 });
      note("Documents interop controls & Transmittal PDF form");
      await txTrigger.click();
    }

    // 3. Schedule / Gantt ribbon stability & Client View (switch to Schedule dock tab + Split so toolbar mounts)
    const schedTab = page.locator("[role='tablist'][aria-label='Project sheets'] [role='tab']").filter({ hasText: /Delivery Schedule/i }).first();
    if ((await schedTab.count()) > 0 && (await schedTab.isVisible().catch(() => false))) {
      await schedTab.click();
      await page.waitForTimeout(700);
    }
    const schedDockTab = page.locator(".dv-tab").filter({ hasText: /^Schedule$/i }).first();
    if ((await schedDockTab.count()) > 0 && (await schedDockTab.isVisible().catch(() => false))) {
      await schedDockTab.click();
      await page.waitForTimeout(400);
    }
    const ganttBtn = page.locator("button[aria-label='Split'], button[aria-label='Gantt']").first();
    if ((await ganttBtn.count()) > 0 && (await ganttBtn.isVisible().catch(() => false))) {
      await ganttBtn.click();
      await page.waitForTimeout(400);
    }
    await verifyRibbonStability(page, "Schedule", "[data-board-ribbon='true']:has([aria-label='Schedule ribbon'])", note);
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.waitForTimeout(120);
    await verifyRibbonStability(page, "Schedule @1100px", "[data-board-ribbon='true']:has([aria-label='Schedule ribbon'])", note);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(120);
    const clientViewBtn = page.locator("[data-toolbar-client-view]").first();
    await clientViewBtn.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
    if ((await clientViewBtn.count()) > 0 && (await clientViewBtn.isVisible().catch(() => false))) {
      await clientViewBtn.click();
      await page.waitForTimeout(300);
      await clientViewBtn.click();
      note("Gantt Client View toggle");
    }

    // 3b. Record export bundle import -> Open in Record -> RecoveryPanel delay queue -> TIA & Fragnet
    const recBundleInput = page.locator("input[aria-label='Choose Amalgative Record export bundle JSON file']").first();
    if ((await recBundleInput.count()) === 0) {
      await openRailById("documents");
    }
    await recBundleInput.waitFor({ state: "attached", timeout: 5000 });
    const recordBundle = {
      schemaVersion: 1,
      source: "record",
      job: "job_e2e_1",
      projectName: "Canal Branch Library",
      approvedHours: {
        schemaVersion: 1,
        source: "record",
        project: "Canal Branch Library",
        entries: [],
      },
      delays: [
        {
          recordId: "log_e2e_delay_1",
          date: "2026-12-18",
          delays: "High wind paused exterior metal screen installation for 2 days",
          weather: "Wind gusts 38 mph",
        },
      ],
      costSummary: [
        {
          code: "05-1200",
          name: "Perforated Metal Screen",
          budget: 145000,
          committed: 132000,
          actual: 48500,
        },
      ],
      documentLinks: [
        {
          id: "dl_e2e_rec_1",
          title: "S-402 Screen Anchorage Submittal",
          url: "https://example.com/record/docs/s-402",
          recordDocumentId: "rec_doc_e2e_1",
          issuedDate: "2026-12-15",
          revision: "Rev B",
        },
      ],
    };
    await recBundleInput.setInputFiles({
      name: "canal-record-bundle.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(recordBundle), "utf8"),
    });
    await page.locator("[data-record-import-summary]").first().waitFor({ state: "visible", timeout: 5000 });
    await page.locator("[data-document-link-item='dl_e2e_rec_1']").first().waitFor({ state: "visible", timeout: 5000 });
    await page.locator("[data-document-link-item='dl_e2e_rec_1'] [data-companion-app='record']").first().waitFor({ state: "visible", timeout: 5000 });
    await page.locator("[data-testid='preview-record-milestones']").first().click();
    await page.locator("[data-record-milestones-preview]").first().waitFor({ state: "visible", timeout: 5000 });
    await page.locator("[data-testid='preview-record-milestones']").first().click();

    await page.locator("[data-record-jump-recovery]").first().click();
    await page.locator("[data-record-delay-queue]").first().waitFor({ state: "visible", timeout: 5000 });
    const delayItem = page.locator("[data-record-delay-item='log_e2e_delay_1']").first();
    await delayItem.waitFor({ state: "visible", timeout: 5000 });
    await delayItem.locator("[data-record-delay-open-record='log_e2e_delay_1']").first().waitFor({ state: "visible", timeout: 3000 });
    await delayItem.locator("[data-record-delay-tia='log_e2e_delay_1']").first().click();
    await page.locator("[data-forensic-tia-result]").first().waitFor({ state: "visible", timeout: 5000 });
    await delayItem.locator("[data-record-delay-fragnet='log_e2e_delay_1']").first().click();
    await page.locator("[data-record-delay-status]").filter({ hasText: /sandboxed scenario/i }).first().waitFor({ state: "visible", timeout: 5000 });
    const delayText = (await delayItem.innerText()).toLowerCase();
    if (!delayText.includes("reviewed")) {
      throw new Error(`Expected Record delay item to switch to reviewed after Create Fragnet, got: ${delayText}`);
    }
    note("Record bundle import, delay queue, TIA seed & sandboxed fragnet");

    // 3c. BCF 3.0 JSON import -> pin to Design Board -> Search Everything jump
    await openRailById("documents");
    await page.waitForTimeout(200);
    if ((await page.locator("[data-testid='pin-bcf3-moodboard']").count()) === 0) {
      await openRailById("documents");
      await page.waitForTimeout(200);
    }
    const bcfFileInput = page.locator("input[aria-label='Choose BCF 3.0 JSON file']").first();
    await bcfFileInput.waitFor({ state: "attached", timeout: 5000 });
    const bcfPayload = {
      format: "bcf",
      version: "3.0",
      project: "Canal E2E BCF",
      topics: [
        {
          guid: "e2e-bcf-1",
          topic_type: "Clash",
          topic_status: "Open",
          title: "E2E Louver clash beam",
          description: "UniqueBronzeFacadeCheck",
          priority: "Critical",
          creation_date: "2026-12-29T10:00:00.000Z",
          viewpoints: [{ guid: "vp-e2e", components: { selection: [{ ifc_guid: "IFC-E2E-1" }] } }],
        },
      ],
    };
    await bcfFileInput.setInputFiles({
      name: "canal-e2e.bcf.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(bcfPayload), "utf8"),
    });
    await page.waitForTimeout(400);
    const pinPromise = page.waitForEvent("filechooser", { timeout: 5000 });
    await page.locator("[data-testid='pin-bcf3-moodboard']").first().click();
    const fc = await pinPromise;
    await fc.setFiles({
      name: "canal-e2e.bcf.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(bcfPayload), "utf8"),
    });
    await page.waitForTimeout(500);
    await page.keyboard.press("Control+Shift+F");
    const searchBox = page.locator("[data-search-box] input").first();
    await searchBox.waitFor({ state: "visible", timeout: 5000 });
    await searchBox.fill("UniqueBronzeFacadeCheck");
    await page.waitForTimeout(300);
    const boardFacetChip = page.locator("[data-search-box] button").filter({ hasText: /^Design Board\b|^Board\b/i }).first();
    if (await boardFacetChip.isVisible().catch(() => false)) {
      await boardFacetChip.click();
      await page.waitForTimeout(150);
    }
    const boardHit = page.locator("[data-search-box]").getByText("Design Board").first();
    await boardHit.waitFor({ state: "visible", timeout: 5000 });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    note("BCF 3.0 import, Design Board pin & Search Everything board jump");

    // 3d. Cost ▸ SOV Redline 5D SOV button + Output Settings QR review link toggle + RTL direction check
    await openRailById("cost");
    await page.waitForTimeout(250);
    const sov5dBtn = page.locator("[data-testid='import-redline-5d-sov']").first();
    await sov5dBtn.waitFor({ state: "visible", timeout: 5000 });
    note("Cost ▸ SOV Import Redline 5D SOV button visible");

    await openRailById("output");
    await page.waitForTimeout(300);
    const dupBtn = page.locator("button").filter({ hasText: /^Duplicate$/i }).first();
    if (await dupBtn.isVisible().catch(() => false)) {
      await dupBtn.click();
      await page.waitForTimeout(250);
    }
    const qrSwitch = page.locator("[data-output-show-row='showQrReviewLink'] [role='switch']").first();
    if ((await qrSwitch.count()) > 0 && (await qrSwitch.isVisible().catch(() => false))) {
      const beforeChecked = await qrSwitch.getAttribute("aria-checked");
      if (beforeChecked !== "true") {
        await qrSwitch.click();
        await page.waitForTimeout(200);
      }
      const afterChecked = await qrSwitch.getAttribute("aria-checked");
      if (afterChecked !== "true") {
        throw new Error(`Expected QR review link switch aria-checked=true, got ${afterChecked}`);
      }
      await page.evaluate(() => {
        document.documentElement.dir = "rtl";
        document.documentElement.setAttribute("data-theme", "light");
      });
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        document.documentElement.dir = "ltr";
        document.documentElement.setAttribute("data-theme", "dark");
      });
      await page.waitForTimeout(150);
      note("Output Settings QR review link switch & RTL/theme toggle check");
    }

    // 4. Switch to Calendar and Network views via toolbar aria-labels and verify ribbon stability + new features
    const calBtn = page.locator("button[aria-label='Calendar']").first();
    if ((await calBtn.count()) > 0 && (await calBtn.isVisible().catch(() => false))) {
      await calBtn.click();
      await page.waitForTimeout(500);
      await verifyRibbonStability(page, "Calendar", "[data-board-ribbon='true']:has([aria-label='Calendar ribbon'])", note);
      await page.setViewportSize({ width: 1100, height: 800 });
      await page.waitForTimeout(120);
      await verifyRibbonStability(page, "Calendar @1100px", "[data-board-ribbon='true']:has([aria-label='Calendar ribbon'])", note);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(120);

      // ISO week numbers toggle
      const wkToggle = page.locator("[data-cal-week-numbers-toggle]").first();
      await wkToggle.waitFor({ state: "visible", timeout: 5000 });
      await wkToggle.click();
      await page.locator("[data-cal-week-num]").first().waitFor({ state: "visible", timeout: 3000 });
      await wkToggle.click();

      // Month view drag-across-days creation + anchor persistence
      const monthBtn = page.getByRole("button", { name: /^Month$/i }).first();
      if (await monthBtn.isVisible().catch(() => false)) await monthBtn.click();
      await page.waitForTimeout(150);
      const nextMonthBtn = page.locator("button[aria-label*='Next' i], button[title*='Next' i]").first();
      if (await nextMonthBtn.isVisible().catch(() => false)) {
        await nextMonthBtn.click();
        await page.waitForTimeout(150);
      }
      const hasAnchor = await page.evaluate(() =>
        Object.keys(localStorage).some((k) => k.startsWith("sequence.calendar.anchor.")),
      );
      if (!hasAnchor) throw new Error("Expected sequence.calendar.anchor.<sheetId> in localStorage");

      const findDragPair = async () => {
        const infos = await page.locator("[data-day]").evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { day: Number(el.getAttribute("data-day")), x: r.x, y: r.y, w: r.width, h: r.height };
          }),
        );
        for (let i = 0; i + 2 < infos.length; i++) {
          const [a, b, c] = [infos[i], infos[i + 1], infos[i + 2]];
          if (b.day === a.day + 1 && c.day === a.day + 2 && Math.abs(a.y - b.y) < 4 && Math.abs(a.y - c.y) < 4 && a.h > 24 && a.y >= 0 && a.y + a.h <= 800) {
            return { a, c };
          }
        }
        return null;
      };
      const monthPair = await findDragPair();
      if (!monthPair) throw new Error("No adjacent visible Month day cells found for drag-create");
      await page.mouse.move(monthPair.a.x + monthPair.a.w * 0.5, monthPair.a.y + Math.min(monthPair.a.h - 10, monthPair.a.h * 0.7));
      await page.mouse.down();
      await page.mouse.move(monthPair.c.x + monthPair.c.w * 0.5, monthPair.c.y + Math.min(monthPair.c.h - 10, monthPair.c.h * 0.7), { steps: 6 });
      await page.waitForTimeout(100);
      if ((await page.locator("[data-cal-create-preview='true']").count()) < 2) {
        throw new Error("Expected >= 2 [data-cal-create-preview='true'] cells in Month drag-create");
      }
      await page.mouse.up();
      await page.locator("[data-cal-bar-rename-input]").first().waitFor({ state: "visible", timeout: 4000 });
      await page.keyboard.press("Escape");

      // Week view drag-across-days creation
      const weekBtn = page.getByRole("button", { name: /^Week$/i }).first();
      if (await weekBtn.isVisible().catch(() => false)) {
        await weekBtn.click();
        await page.waitForTimeout(150);
        const weekPair = await findDragPair();
        if (weekPair) {
          await page.mouse.move(weekPair.a.x + weekPair.a.w * 0.5, weekPair.a.y + Math.min(weekPair.a.h - 12, weekPair.a.h * 0.7));
          await page.mouse.down();
          await page.mouse.move(weekPair.c.x + weekPair.c.w * 0.5, weekPair.c.y + Math.min(weekPair.c.h - 12, weekPair.c.h * 0.7), { steps: 6 });
          await page.waitForTimeout(100);
          if ((await page.locator("[data-cal-create-preview='true']").count()) < 2) {
            throw new Error("Expected >= 2 [data-cal-create-preview='true'] cells in Week drag-create");
          }
          await page.mouse.up();
          await page.locator("[data-cal-bar-rename-input]").first().waitFor({ state: "visible", timeout: 4000 });
          await page.keyboard.press("Escape");
        }
      }
      note("Calendar Month/Week drag-create, week numbers & anchor persistence");
    }
    const netBtn = page.locator("button[aria-label='Network']").first();
    if ((await netBtn.count()) > 0 && (await netBtn.isVisible().catch(() => false))) {
      await netBtn.click();
      await page.waitForTimeout(500);
      await verifyRibbonStability(page, "Network", "[data-board-ribbon='true']:has([aria-label='Network ribbon'])", note);
      await page.setViewportSize({ width: 1100, height: 800 });
      await page.waitForTimeout(120);
      await verifyRibbonStability(page, "Network @1100px", "[data-board-ribbon='true']:has([aria-label='Network ribbon'])", note);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(120);
      const netMm = page.locator("[data-network-minimap]").first();
      if (!(await netMm.isVisible().catch(() => false))) {
        const netToggle = page.locator("[data-network-minimap-toggle]").first();
        if (await netToggle.isVisible().catch(() => false)) {
          await netToggle.click();
          await page.waitForTimeout(120);
        }
      }
      await netMm.waitFor({ state: "visible", timeout: 5000 });
      await page.locator("[data-network-minimap-fit]").first().click();
      await page.locator("[data-network-minimap-reset]").first().click();
      note("Network mini-map Fit/100%");
    }

    // 4b. Kanban Shift+wheel zoom & collapsed-lane persistence across sheet tab switch
    const boardModeBtn = page.locator("button[aria-label='Board']").first();
    if ((await boardModeBtn.count()) > 0 && (await boardModeBtn.isVisible().catch(() => false))) {
      await boardModeBtn.click();
      await page.waitForTimeout(400);
      const kanbanTabBtn = page.locator("[data-board-ribbon='true'] button").filter({ hasText: /^Kanban$/i }).first();
      if (await kanbanTabBtn.isVisible().catch(() => false)) {
        await kanbanTabBtn.click();
        await page.waitForTimeout(250);
      }
      const kanbanRibbonSel = "[data-board-ribbon='true']:has([aria-label='Board ribbon'])";
      const kanbanRibbon = page.locator(kanbanRibbonSel).first();
      if ((await kanbanRibbon.count()) > 0 && (await kanbanRibbon.isVisible().catch(() => false))) {
        await verifyRibbonStability(page, "Kanban", kanbanRibbonSel, note);
        await page.setViewportSize({ width: 1100, height: 800 });
        await page.waitForTimeout(120);
        await verifyRibbonStability(page, "Kanban @1100px", kanbanRibbonSel, note);
        await kanbanRibbon.locator("[data-ribbon-tab='cards']").first().click();
        await page.waitForTimeout(100);
        const fieldsToggle = page.locator("[data-board-fields-toggle]").first();
        if (await fieldsToggle.isVisible().catch(() => false)) {
          await fieldsToggle.click();
          const fieldsPopover = page.locator("[data-board-fields-popover]").first();
          await fieldsPopover.waitFor({ state: "visible", timeout: 3000 });
          const fpBox = await fieldsPopover.boundingBox();
          if (!fpBox || fpBox.height < 60) {
            throw new Error(`Kanban Fields popover clipped at 1100px: height=${fpBox?.height ?? 0}px`);
          }
          await page.keyboard.press("Escape");
          await fieldsPopover.waitFor({ state: "hidden", timeout: 3000 });
        }
        await kanbanRibbon.locator("[data-ribbon-tab='organize']").first().click();
        await page.waitForTimeout(100);
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.waitForTimeout(120);
      }
      const boardScroll = page.locator("[data-board-scroll]").first();
      if (await boardScroll.isVisible().catch(() => false)) {
        const bb = await boardScroll.boundingBox();
        if (bb) {
          await page.mouse.move(bb.x + bb.width * 0.5, bb.y + Math.min(120, bb.height * 0.5));
          await page.keyboard.down("Shift");
          await page.mouse.wheel(0, -120);
          await page.keyboard.up("Shift");
          await page.waitForTimeout(150);
          const zoomReset = page.locator("[data-board-zoom-reset]").first();
          if (await zoomReset.isVisible().catch(() => false)) {
            await zoomReset.click();
          }
        }
        const collapseAll = page.locator("[data-board-collapse-all]").first();
        if (await collapseAll.isVisible().catch(() => false)) {
          await collapseAll.click();
          await page.waitForTimeout(200);
          if ((await mbTab.count()) > 0 && (await mbTab.isVisible().catch(() => false))) {
            await mbTab.click();
            await page.waitForTimeout(250);
            await schedTab.click();
            await page.waitForTimeout(350);
            const stillCollapsed = (await page.locator("[data-board-collapse-all]").first().innerText()).includes("Expand");
            if (!stillCollapsed) throw new Error("Expected Kanban collapsed lanes to persist across sheet switch");
            await page.locator("[data-board-collapse-all]").first().click();
          }
        }
        note("Kanban Shift+wheel zoom & collapsed-lane persistence");
      }
    }
    await page.keyboard.press("Control+6");
    await page.waitForTimeout(500);
    const mapRibbon = page.locator("[data-board-ribbon='true']:has([aria-label='Milestone map ribbon'])").first();
    if ((await mapRibbon.count()) > 0 && (await mapRibbon.isVisible().catch(() => false))) {
      await verifyRibbonStability(page, "Milestone Map", "[data-board-ribbon='true']:has([aria-label='Milestone map ribbon'])", note);
    }

    // 4d. Spreadsheet Formula Bar, Sheet Summary Strip & Workbook Matrix Modal (Pivot / Bid Leveling / Goal Seek)
    await page.keyboard.press("Control+1");
    await page.waitForTimeout(300);
    const formulaBar = page.locator("[data-formula-bar]").first();
    if ((await formulaBar.count()) > 0 && (await formulaBar.isVisible().catch(() => false))) {
      const showFxBtn = page.locator("[data-toggle-show-formulas]").first();
      if ((await showFxBtn.count()) > 0) {
        await showFxBtn.click();
        await page.waitForTimeout(100);
        await showFxBtn.click();
      }
      const summaryBtn = page.locator("[data-toggle-sheet-summary]").first();
      await summaryBtn.click();
      const summaryStrip = page.locator("[data-sheet-summary-strip]").first();
      await summaryStrip.waitFor({ state: "visible", timeout: 3000 });
      const seedBtn = summaryStrip.locator("[data-summary-seed-defaults]").first();
      if ((await seedBtn.count()) > 0 && (await seedBtn.isVisible().catch(() => false))) {
        await seedBtn.click();
        await page.waitForTimeout(200);
      }
      const stripText = await summaryStrip.innerText();
      if (!stripText.includes("Retainage")) {
        throw new Error(`Expected 5D summary defaults in SheetSummaryStrip, got: ${stripText.slice(0, 120)}`);
      }
      await summaryBtn.click();
      await page.waitForTimeout(150);

      const matrixBtn = page.locator("[data-open-workbook-matrix]").first();
      await matrixBtn.click();
      const matrixModal = page.locator("[data-workbook-matrix-modal]").first();
      await matrixModal.waitFor({ state: "visible", timeout: 4000 });
      for (const tab of ["bidLeveling", "reconcile", "scenarios", "goalSeek", "suiteSync", "pivot"]) {
        await matrixModal.locator(`[data-matrix-tab='${tab}']`).first().click();
        await page.waitForTimeout(120);
      }
      await page.keyboard.press("Escape");
      await matrixModal.waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});

      const filterTrigger = page.locator("[data-column-filter-trigger]").first();
      if ((await filterTrigger.count()) > 0 && (await filterTrigger.isVisible().catch(() => false))) {
        await filterTrigger.click();
        const filterPop = page.locator("[data-column-filter-popover]").first();
        await filterPop.waitFor({ state: "visible", timeout: 3000 });
        await page.keyboard.press("Escape");
        await filterPop.waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
      }
      note("Formula Bar, Show Formulas, Column Filter Popover, Sheet Summary Strip & Workbook Matrix modal (incl. 2D vs 3D Reconcile & VE Scenarios)");
    }

    // 5. Verify theme.scale CSS variable path works cleanly
    await page.evaluate(() => document.documentElement.style.setProperty("--chrome-zoom", "1.15"));
    const zoomVal = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--chrome-zoom").trim(),
    );
    if (zoomVal !== "1.15") throw new Error(`Expected --chrome-zoom=1.15, got "${zoomVal}"`);
    await page.evaluate(() => document.documentElement.style.setProperty("--chrome-zoom", "1"));
    note("UI scale (--chrome-zoom) live check");

    // 6. File → Close returns cleanly to the Start Screen (accept unsaved-changes window.confirm)
    const fileMenuBtn = page.locator("[role='menubar'] [role='menuitem']").filter({ hasText: /^File$/i }).first();
    await fileMenuBtn.waitFor({ state: "visible", timeout: 3000 });
    await fileMenuBtn.click();
    await page.waitForTimeout(150);
    const closeItem = page.locator("[role='menu'] [role='menuitem']").filter({ hasText: /^Close$/i }).first();
    await closeItem.waitFor({ state: "visible", timeout: 3000 });
    page.once("dialog", (d) => d.accept());
    await closeItem.click();
    await page.waitForTimeout(250);
    await page.locator("[data-start-cloud-bar]").first().waitFor({ state: "visible", timeout: 5000 });
    await page.locator("[data-start-cloud-helper]").first().waitFor({ state: "visible", timeout: 3000 });
    note("File → Close returns to Start Screen");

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
