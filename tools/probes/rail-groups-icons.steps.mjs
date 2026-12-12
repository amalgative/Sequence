/**
 * PROBE — the activity rail regrouped, with new icons (2026-10-03).
 *
 *   PORT=1487 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/rail-groups-icons.steps.mjs --port 1487
 *
 * On the Worked example, in the dev build (every panel shown, the planned one greyed):
 *   1. the shipped rail draws the ruled grouped order with a thin line between groups, and
 *      Backups and Settings in their own area at the BOTTOM, below a flexible space;
 *   2. every icon is ONE svg, and every svg's box is the same size — and none of the
 *      drawings is shrunk inside it (the ink of each is measured with `getBBox`, which is
 *      what was wrong with the old `⚙`: a box of the right size around a small glyph);
 *   3. a rail stored under the old build (Settings dragged to third place) keeps its own
 *      order, with Settings moved to the bottom area — and its stored order is not rewritten;
 *   4. a pointer drag moves a panel within the top area; a drag of Settings toward the top
 *      leaves it in the bottom area;
 *   5. right-click ▸ Reset the rail gives the grouped order back;
 *   6. screenshots of the rail in Dark and Light, at rail size and at 3× for reading.
 *
 * ⚠ The 3× shots are a SECOND browser context at deviceScaleFactor 3, opened on the same
 * server — the driver's own context is fixed at 1×, and an upscaled 1× image would show
 * the resampler's blur rather than the icons.
 */
import { dirname } from "node:path";
import { openWorkedExample } from "./sweep-lib.mjs";

const RAIL = '[role="toolbar"][aria-label="Panels"]';

/** The 2026-10-03 ruling, with the separator each group draws above its first panel. */
const GROUPED = [
  "schedule", "detail", "views", "rules", "automation",
  "|", "baselines", "lookahead", "quality", "recovery", "scenarios",
  "|", "resources", "cost",
  "|", "reports", "dashboards", "packs",
  "|", "comments", "notifications", "history", "permissions", "documents",
];

/** A rail dragged under 0.6.3 — `fullOrder` wrote every id, Settings third, Backups where it shipped. */
const DRAGGED_UNDER_063 = [
  "cost", "schedule", "settings", "detail", "quality", "baselines", "views", "reports",
  "dashboards", "packs", "backups", "rules", "resources", "scenarios", "lookahead", "recovery",
  "documents", "comments", "notifications", "history", "permissions", "automation",
];

/** Each area as `id` and `|` tokens, in DOM order. */
const railTokens = (page) =>
  page.evaluate((sel) => {
    const area = (name) =>
      [...(document.querySelector(`${sel} [data-rail-area="${name}"]`)?.querySelectorAll("[data-panel], [data-rail-separator]") ?? [])].map(
        (el) => el.getAttribute("data-panel") ?? "|",
      );
    return { top: area("top"), bottom: area("bottom") };
  }, RAIL);

const setRail = (page, rail) =>
  page.evaluate((r) => {
    const st = globalThis.__sqWorkspace.getState();
    st.setWorkspace({ ...st.workspace, rail: { ...st.workspace.rail, ...r } });
  }, rail);

const storedOrder = (page) => page.evaluate(() => globalThis.__sqWorkspace.getState().workspace.rail.order);

async function setTheme(page, label) {
  await page.locator('[role="combobox"][aria-label="Theme preset"]').click();
  await page.getByRole("option", { name: label, exact: true }).click();
  await page.waitForTimeout(300);
}

/** The rail alone, clipped from the page. */
async function railShot(page, path) {
  const box = await page.locator(RAIL).boundingBox();
  await page.screenshot({ path, clip: { x: box.x, y: box.y, width: box.width + 1, height: box.height } });
  console.log(`[shot] ${path}`);
}

async function drag(page, fromId, toY) {
  const b = await page.locator(`${RAIL} [data-panel="${fromId}"]`).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + (toY > b.y ? 8 : -8), { steps: 2 });
  await page.mouse.move(b.x + b.width / 2, toY, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(250);
}

export default async ({ page, shot, expect }) => {
  await openWorkedExample(page);
  await page.evaluate(() => globalThis.__sqWorkspace.getState().reset());
  await page.waitForTimeout(200);

  // ── 1. the shipped rail ──────────────────────────────────────────────────
  const rendered = new Set(await page.locator(`${RAIL} [data-panel]`).evaluateAll((els) => els.map((e) => e.getAttribute("data-panel"))));
  const want = GROUPED.filter((t) => t === "|" || rendered.has(t));
  const shipped = await railTokens(page);
  expect(JSON.stringify(shipped.top) === JSON.stringify(want), `the top area is the grouped order with four lines: ${shipped.top.join(" ")}`);
  expect(JSON.stringify(shipped.bottom) === JSON.stringify(["backups", "settings"]), `the bottom area is Backups then Settings: ${shipped.bottom.join(" ")}`);

  const geo = await page.evaluate((sel) => {
    const rail = document.querySelector(sel).getBoundingClientRect();
    const top = [...document.querySelectorAll(`${sel} [data-rail-area="top"] [data-panel]`)].map((e) => e.getBoundingClientRect());
    const bottom = [...document.querySelectorAll(`${sel} [data-rail-area="bottom"] [data-panel]`)].map((e) => e.getBoundingClientRect());
    const seps = [...document.querySelectorAll(`${sel} [data-rail-separator]`)].map((e) => e.getBoundingClientRect());
    return {
      railBottom: rail.bottom,
      lastTop: top[top.length - 1].bottom,
      firstBottom: bottom[0].top,
      lastBottom: bottom[bottom.length - 1].bottom,
      seps: seps.map((r) => ({ w: r.width, h: r.height })),
    };
  }, RAIL);
  expect(geo.railBottom - geo.lastBottom <= 12, `Settings sits at the very bottom of the rail (${(geo.railBottom - geo.lastBottom).toFixed(1)}px above its edge)`);
  expect(geo.firstBottom - geo.lastTop >= 24, `a flexible space separates the two areas (${(geo.firstBottom - geo.lastTop).toFixed(1)}px)`);
  expect(geo.seps.length === 4 && geo.seps.every((s) => s.h >= 1 && s.w >= 10), `four thin separator lines are drawn: ${JSON.stringify(geo.seps)}`);

  // ── 2. every icon an svg, one size, none shrunk ─────────────────────────
  const icons = await page.evaluate((sel) =>
    [...document.querySelectorAll(`${sel} [data-panel]`)].map((btn) => {
      const svgs = btn.querySelectorAll("svg");
      const svg = svgs[0];
      const r = svg?.getBoundingClientRect();
      const ink = svg?.getBBox();
      return {
        id: btn.getAttribute("data-panel"),
        svgs: svgs.length,
        text: btn.textContent.trim(),
        w: r?.width, h: r?.height,
        ink: ink ? { w: +ink.width.toFixed(1), h: +ink.height.toFixed(1) } : null,
        disabled: btn.getAttribute("aria-disabled") === "true",
        opacity: getComputedStyle(btn).opacity,
      };
    }), RAIL);
  expect(icons.every((i) => i.svgs === 1 && i.text === ""), `every rail button holds exactly one svg and no text (${icons.length} buttons)`);
  const sizes = new Set(icons.map((i) => `${i.w}x${i.h}`));
  expect(sizes.size === 1, `every icon's svg box is the same size: ${[...sizes].join(", ")}`);
  // ⚠ The ink, in viewBox units (24 across): an icon whose drawing spans less than 14 of the 24
  // would read as small beside the others, which is the defect that started this.
  const smallest = icons.reduce((a, b) => (Math.max(b.ink.w, b.ink.h) < Math.max(a.ink.w, a.ink.h) ? b : a));
  expect(icons.every((i) => Math.max(i.ink.w, i.ink.h) >= 14), `no drawing is shrunk inside its box — smallest is ${smallest.id} at ${Math.max(smallest.ink.w, smallest.ink.h)}/24`);
  console.log("ink extents (w×h of 24): " + icons.map((i) => `${i.id} ${i.ink.w}×${i.ink.h}`).join(", "));
  const planned = icons.filter((i) => i.disabled);
  expect(planned.every((i) => +i.opacity < 0.5), `a planned panel is drawn greyed: ${planned.map((i) => `${i.id} @${i.opacity}`).join(", ") || "(none in this build)"}`);

  // ── 6a. screenshots at rail size, dark then light ───────────────────────
  const dir = dirname(await shot("rail-shipped-dark"));
  await railShot(page, `${dir}/rail-dark-1x.png`);
  await setTheme(page, "Light");
  await railShot(page, `${dir}/rail-light-1x.png`);
  await shot("rail-shipped-light");
  await setTheme(page, "Dark");

  // ── 3. a rail stored under the old build ────────────────────────────────
  await setRail(page, { order: DRAGGED_UNDER_063, hidden: [] });
  await page.waitForTimeout(200);
  const old = await railTokens(page);
  const oldTop = old.top.filter((t) => t !== "|");
  const wantOld = DRAGGED_UNDER_063.filter((id) => id !== "settings" && id !== "backups" && rendered.has(id));
  expect(JSON.stringify(oldTop) === JSON.stringify(wantOld), `the old custom order is kept in the top area: ${old.top.join(" ")}`);
  expect(JSON.stringify(old.bottom) === JSON.stringify(["settings", "backups"]), `Settings moved to the bottom area, above Backups as it was dragged: ${old.bottom.join(" ")}`);
  expect(JSON.stringify(await storedOrder(page)) === JSON.stringify(DRAGGED_UNDER_063), "drawing the old order did not rewrite it");
  await shot("rail-old-custom-order");

  // ── 4. pointer drags ────────────────────────────────────────────────────
  // Views to the very top of the rail.
  const firstBox = await page.locator(`${RAIL} [data-rail-area="top"] [data-panel]`).first().boundingBox();
  await drag(page, "views", firstBox.y + 2);
  const afterDrag = (await railTokens(page)).top.filter((t) => t !== "|");
  expect(afterDrag[0] === "views", `a drag put Views at the top of the rail: ${afterDrag.slice(0, 4).join(" ")}`);
  const writtenOrder = await storedOrder(page);
  expect(JSON.stringify(writtenOrder.slice(-2)) === JSON.stringify(["settings", "backups"]), `the drag wrote the order back with the pinned pair last: …${writtenOrder.slice(-3).join(" ")}`);
  // Settings toward the top: it stays in the bottom area.
  const firstTop = await page.locator(`${RAIL} [data-rail-area="top"] [data-panel]`).first().boundingBox();
  await drag(page, "settings", firstTop.y + 2);
  const afterPinnedDrag = await railTokens(page);
  expect(!afterPinnedDrag.top.includes("settings") && afterPinnedDrag.bottom.includes("settings"), `a drag of Settings toward the top left it in the bottom area: ${afterPinnedDrag.bottom.join(" ")}`);
  // Within the pinned pair: Backups above Settings.
  const settingsBox = await page.locator(`${RAIL} [data-panel="settings"]`).boundingBox();
  await drag(page, "backups", settingsBox.y + 2);
  const swapped = (await railTokens(page)).bottom;
  expect(JSON.stringify(swapped) === JSON.stringify(["backups", "settings"]), `the pinned pair can be reordered between themselves: ${swapped.join(" ")}`);
  await page.keyboard.press("Escape");

  // ── 5. right-click ▸ Reset the rail ─────────────────────────────────────
  await page.locator(`${RAIL} [data-rail-area="top"]`).click({ button: "right", position: { x: 20, y: 5 } });
  await page.getByText("Reset the rail", { exact: true }).click();
  await page.waitForTimeout(200);
  const reset = await railTokens(page);
  expect(
    JSON.stringify(reset.top) === JSON.stringify(want) && JSON.stringify(reset.bottom) === JSON.stringify(["backups", "settings"]),
    `Reset the rail gives the grouped order back: ${reset.top.join(" ")} / ${reset.bottom.join(" ")}`,
  );

  // ── 6b. 3× screenshots, for reading the icons ───────────────────────────
  const ctx = await page.context().browser().newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 3 });
  try {
    const zoom = await ctx.newPage();
    await zoom.goto(page.url(), { waitUntil: "domcontentloaded" });
    await zoom.waitForSelector("text=File", { timeout: 30000 });
    await openWorkedExample(zoom);
    await zoom.locator(`${RAIL} [data-panel="schedule"]`).waitFor();
    await railShot(zoom, `${dir}/rail-dark-3x.png`);
    await setTheme(zoom, "Light");
    await railShot(zoom, `${dir}/rail-light-3x.png`);
  } finally {
    await ctx.close();
  }
};
