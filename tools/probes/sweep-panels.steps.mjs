/**
 * PROBE — the pre-release drive-the-app sweep, part 2: EVERY rail panel, and every button in it.
 *
 *   PORT=1481 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/sweep-panels.steps.mjs --port 1481
 *   # SWEEP_PANEL=cost   one panel only
 *
 * For each icon on the activity rail (`[data-panel]`), on the Worked example:
 *   1. a GREYED icon must say why on hover;
 *   2. an enabled one is opened, screenshotted, and must show something — an empty drawer is a
 *      broken panel, and a panel that only says "nothing here" must say what would put something
 *      there (checked by eye from the screenshot; the text is printed);
 *   3. every enabled BUTTON in the drawer is clicked on a freshly reopened panel and the probe
 *      watches the whole page for a reaction: a DOM mutation, a native dialog, a download, a file
 *      picker, a store change. A button that moves nothing at all is flagged, and so is any console
 *      error a click caused.
 *
 * Then the surfaces that are NOT on the rail (`SURFACES`, 2026-10-06): the resource load pane, the
 * New schedule (templates) chooser, Save as template and the welcome tour — `SWEEP_PANEL=surfaces`.
 *
 * ⚠ Schedule and Row detail are DOCK panels (their icons toggle a dock tab); Settings opens as a
 * modal. Both are checked for what they do rather than for a drawer.
 */
import { openWorkedExample, restore, tidy, collectErrors, pickersCalled, menu, dismissTour } from "./sweep-lib.mjs";

/**
 * Buttons that are RIGHT to move nothing on a freshly opened worked example, with why. Anything else
 * that moves nothing is flagged.
 */
const EXPECTED_STILL = {
  // The preset already chosen — the window is three weeks when the panel opens. (No aria-pressed on
  // these presets; the selection is drawn by colour, so the probe cannot tell from the DOM.)
  lookahead: ["3 weeks"],
};

const drawer = (page) => page.locator('[role="toolbar"][aria-label="Panels"] + .ui-scaled');

async function ensureOpen(page, id) {
  const icon = page.locator(`[role="toolbar"][aria-label="Panels"] [data-panel="${id}"]`);
  if ((await icon.getAttribute("aria-pressed")) === "true") await icon.click();
  await icon.click();
  await page.waitForTimeout(350);
}

/** Watch the page for any reaction to `act` — DOM, store, dialogs, downloads, pickers. */
async function reaction(page, act, events) {
  await page.evaluate(() => {
    globalThis.__sweepMut = 0;
    globalThis.__sweepObs?.disconnect();
    globalThis.__sweepObs = new MutationObserver((m) => (globalThis.__sweepMut += m.length));
    globalThis.__sweepObs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const st = globalThis.__sqStore.getState();
    globalThis.__sweepState = [st.sheet, st.view, globalThis.__sqWorkspace?.getState().workspace];
  });
  events.length = 0;
  await act();
  await page.waitForTimeout(600);
  const r = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const [s, v, w] = globalThis.__sweepState;
    globalThis.__sweepObs.disconnect();
    return { mut: globalThis.__sweepMut, store: st.sheet !== s || st.view !== v || globalThis.__sqWorkspace?.getState().workspace !== w };
  });
  const picks = await pickersCalled(page);
  return { ...r, events: [...events, ...picks.map((p) => `picker ${p}`)] };
}

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  const events = [];
  page.on("dialog", (d) => { events.push(`${d.type()}: ${d.message().slice(0, 80)}`); d.type() === "prompt" ? d.dismiss() : d.accept(); });
  page.on("download", (d) => events.push(`download ${d.suggestedFilename()}`));
  page.on("filechooser", () => events.push("file picker"));
  page.context().on("page", (p) => { events.push(`new window ${p.url()}`); p.close().catch(() => {}); });

  await openWorkedExample(page);
  const ids = await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel]').evaluateAll((els) =>
    els.map((e) => ({ id: e.getAttribute("data-panel"), label: e.getAttribute("aria-label"), live: e.getAttribute("aria-disabled") !== "true" })),
  );
  expect(ids.length > 10, `${ids.length} rail panels: ${ids.map((p) => p.id).join(", ")}`);
  const only = process.env.SWEEP_PANEL;
  const report = [];

  for (const p of ids) {
    if (only && p.id !== only) continue;
    await restore(page);
    await tidy(page);
    const icon = page.locator(`[role="toolbar"][aria-label="Panels"] [data-panel="${p.id}"]`);
    if (!p.live) {
      await icon.hover();
      const tip = (await page.locator('[role="tooltip"]').allInnerTexts().catch(() => [])).join(" ");
      expect(/not built yet/.test(tip), `[${p.id}] greyed and says why: ${JSON.stringify(tip)}`);
      report.push(`[${p.id}] GREYED — ${tip}`);
      continue;
    }
    const errAt = errors.length;
    if (p.id === "schedule" || p.id === "detail") {
      const tabs = () => page.evaluate(() => [...document.querySelectorAll(".dv-default-tab")].map((t) => t.textContent.trim()));
      // ⚠ The dock never closes its LAST panel ("never leave the window empty"), so the Schedule icon
      // can only be seen to toggle with a second panel open — open Detail first.
      if (p.id === "schedule" && !(await tabs()).includes("Detail")) {
        await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="detail"]').click();
        await page.waitForTimeout(300);
      }
      // ⚠ The icon TOGGLES: a tab that is open but not in front is brought to the front by the first
      // press and closed by the next, so "it did something" is judged over two presses.
      const before = await tabs();
      await icon.click();
      await page.waitForTimeout(400);
      const after = await tabs();
      await icon.click();
      await page.waitForTimeout(400);
      const again = await tabs();
      const moved = JSON.stringify(before) !== JSON.stringify(after) || JSON.stringify(after) !== JSON.stringify(again);
      expect(moved, `[${p.id}] two presses of the icon open or close its dock tab (${before.join("/")} → ${after.join("/")} → ${again.join("/")})`);
      report.push(`[${p.id}] dock toggle: ${before.join("/")} → ${after.join("/")} → ${again.join("/")}`);
      // Put the Schedule back for the panels after this one.
      if (!(await tabs()).includes("Schedule")) {
        await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="schedule"]').click();
        await page.waitForTimeout(300);
      }
      continue;
    }
    if (p.id === "settings") {
      await icon.click();
      const modal = await page.waitForSelector('[aria-modal="true"]', { timeout: 3000 }).catch(() => null);
      expect(modal !== null, "[settings] opens as a modal");
      await shot("panel-settings");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      expect((await page.locator('[aria-modal="true"]').count()) === 0, "[settings] Escape closes it");
      report.push(`[settings] modal ${modal ? "opened" : "MISSING"}`);
      continue;
    }
    await ensureOpen(page, p.id);
    const box = drawer(page);
    const text = ((await box.innerText().catch(() => "")) || "").trim();
    expect(text.length > 20, `[${p.id}] the drawer shows something (${text.length} chars)`);
    await shot(`panel-${p.id}`);
    // ⚠ A toggle already ON (`aria-pressed="true"` — "3 weeks" when the look-ahead shows three) is
    // expected to move nothing when pressed again; it is listed, not clicked.
    const pressed = await box.locator('button[aria-pressed="true"]').evaluateAll((bs) => bs.map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim()));
    const labels = await box.locator('button:not([disabled]):not([aria-pressed="true"])').evaluateAll((bs) =>
      bs.filter((b) => b.offsetParent !== null && b.getAttribute("aria-disabled") !== "true").map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim()),
    );
    const seen = new Map();
    const lines = [];
    for (const label of labels.slice(0, 40)) {
      const n = seen.get(label) ?? 0;
      seen.set(label, n + 1);
      await restore(page);
      await tidy(page);
      await ensureOpen(page, p.id);
      const btns = drawer(page).locator("button:not([disabled])").filter({ visible: true });
      const all = await btns.evaluateAll((bs) => bs.map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim()));
      const idx = all.map((l, i) => [l, i]).filter(([l]) => l === label)[n]?.[1];
      if (idx === undefined) {
        lines.push(`   ${label} — (not present on reopen)`);
        continue;
      }
      const e0 = errors.length;
      const r = await reaction(page, () => btns.nth(idx).click({ timeout: 2000 }).catch((e) => events.push(`click failed: ${e.message.split("\n")[0]}`)), events);
      const err = errors.slice(e0);
      const did = r.events.length || r.store || r.mut > 0;
      const still = (EXPECTED_STILL[p.id] ?? []).includes(label);
      const line = `${did || still ? "  " : "!!"} ${label || "(unlabelled)"} — ${[r.mut ? `${r.mut} DOM changes` : "", r.store ? "store changed" : "", ...r.events].filter(Boolean).join(", ") || (still ? "nothing (expected — already selected)" : "NOTHING")}${err.length ? `  CONSOLE: ${err.join(" / ").slice(0, 200)}` : ""}`;
      lines.push(line);
      expect(did || still, `[${p.id}] button "${label}" reacts`);
      expect(err.length === 0, `[${p.id}] button "${label}" logs nothing to the console${err.length ? `: ${err.join(" / ").slice(0, 200)}` : ""}`);
    }
    const newErr = errors.slice(errAt);
    for (const on of pressed) lines.push(`   ${on} — already on, not clicked`);
    report.push(`[${p.id}] ${text.replace(/\s+/g, " ").slice(0, 160)}\n${lines.join("\n")}`);
    expect(newErr.length === 0, `[${p.id}] no console errors${newErr.length ? `: ${newErr.join(" / ").slice(0, 300)}` : ""}`);
  }
  // ── Surfaces that are not on the rail (added 2026-10-06) ─────────────────────────────────────
  /**
   * The resource load pane under the Gantt, the New schedule (templates) chooser, Save as template,
   * and the welcome tour: each opened the way a person opens it, shown, and every enabled button in
   * it pressed on a freshly opened copy — the same rule as a rail panel's buttons.
   * `SWEEP_PANEL=surfaces` runs these alone.
   */
  const SURFACES = [
    {
      id: "resource-load",
      open: async () => {
        await page.getByRole("switch", { name: "Resource load" }).click();
        await page.locator("[data-resource-load]").waitFor({ state: "visible", timeout: 3000 });
      },
      scope: () => page.locator("[data-resource-load]"),
    },
    {
      id: "new-schedule",
      open: async () => {
        await menu(page, "File", "New…");
        await page.locator('[role="dialog"]', { hasText: "New schedule" }).waitFor({ state: "visible", timeout: 3000 });
      },
      scope: () => page.locator('[role="dialog"]', { hasText: "New schedule" }),
    },
    {
      id: "save-as-template",
      open: async () => {
        await menu(page, "File", "Save as template…");
        await page.locator('[role="dialog"]', { hasText: "Save as template" }).waitFor({ state: "visible", timeout: 3000 });
      },
      scope: () => page.locator('[role="dialog"]', { hasText: "Save as template" }),
    },
    {
      id: "welcome-tour",
      open: async () => {
        await menu(page, "Help", "Take the tour");
        await page.locator("[data-tour-callout]").waitFor({ state: "visible", timeout: 3000 });
      },
      scope: () => page.locator("[data-tour-callout]"),
    },
  ];
  const closeSurfaces = async () => {
    await dismissTour(page);
    if (await page.locator("[data-resource-load]").count()) await page.locator('[aria-label="Close the resource load chart"]').click().catch(() => {});
  };
  for (const s of SURFACES) {
    if (only && only !== "surfaces" && only !== s.id) continue;
    await restore(page);
    await tidy(page);
    await closeSurfaces();
    const errAt = errors.length;
    let opened = true;
    await s.open().catch((e) => {
      opened = false;
      expect(false, `[${s.id}] opens (${e.message.split("\n")[0]})`);
    });
    if (!opened) continue;
    const text = ((await s.scope().innerText().catch(() => "")) || "").trim();
    expect(text.length > 20, `[${s.id}] shows something (${text.length} chars)`);
    await shot(`surface-${s.id}`);
    const labels = await s.scope().locator('button:not([disabled])').evaluateAll((bs) =>
      bs.filter((b) => b.offsetParent !== null && b.getAttribute("aria-disabled") !== "true").map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim()),
    );
    const lines = [];
    const seen = new Map();
    for (const label of labels.slice(0, 30)) {
      const n = seen.get(label) ?? 0;
      seen.set(label, n + 1);
      await restore(page);
      await tidy(page);
      await closeSurfaces();
      await s.open();
      const btns = s.scope().locator("button:not([disabled])").filter({ visible: true });
      const all = await btns.evaluateAll((bs) => bs.map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim()));
      const idx = all.map((l, i) => [l, i]).filter(([l]) => l === label)[n]?.[1];
      if (idx === undefined) {
        lines.push(`   ${label} — (not present on reopen)`);
        continue;
      }
      const e0 = errors.length;
      const r = await reaction(page, () => btns.nth(idx).click({ timeout: 2000 }).catch((e) => events.push(`click failed: ${e.message.split("\n")[0]}`)), events);
      const err = errors.slice(e0);
      const did = r.events.length || r.store || r.mut > 0;
      lines.push(`${did ? "  " : "!!"} ${label || "(unlabelled)"} — ${[r.mut ? `${r.mut} DOM changes` : "", r.store ? "store changed" : "", ...r.events].filter(Boolean).join(", ") || "NOTHING"}${err.length ? `  CONSOLE: ${err.join(" / ").slice(0, 200)}` : ""}`);
      expect(did, `[${s.id}] button "${label}" reacts`);
      expect(err.length === 0, `[${s.id}] button "${label}" logs nothing to the console${err.length ? `: ${err.join(" / ").slice(0, 200)}` : ""}`);
    }
    await tidy(page);
    await closeSurfaces();
    report.push(`[${s.id}] ${text.replace(/\s+/g, " ").slice(0, 160)}\n${lines.join("\n")}`);
    const newErr = errors.slice(errAt);
    expect(newErr.length === 0, `[${s.id}] no console errors${newErr.length ? `: ${newErr.join(" / ").slice(0, 300)}` : ""}`);
  }
  console.log("\n" + report.join("\n"));
};
