/**
 * Shared steps for the pre-release drive-the-app sweep (`sweep-*.steps.mjs`).
 *
 * ⚠ Everything here talks to the app through its OWN store instances (`window.__sqStore`,
 * `__sqWorkspace`) — an `import()` of a store module would be a second instance, and writes through
 * it read exactly like a broken feature.
 *
 * ⚠ Run from a git WORKTREE whose `node_modules` is a symlink, Vite's dev server refuses
 * `sql-wasm-browser.wasm?url` (the real path is outside the worktree's serving allow-list) and Save
 * reports "Failed to fetch dynamically imported module". That is the rig, not the app: start the
 * server with `server.fs.allow` widened to the real `node_modules`, or run from the main checkout.
 */

/**
 * Onto the start screen, into the Worked example.
 *
 * ⛔ No licence gate: Sequence is open source from 0.6.4 (2026-10-10). An overlay at start-up
 * is a regression and fails here, rather than being accepted the way the beta agreement was.
 */
export async function openWorkedExample(page) {
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  if (await page.locator(".lic-overlay").count()) throw new Error("a licence overlay is up at start-up — Sequence is open source and must start straight into the app");
  await dismissTour(page);
  await page.getByRole("button", { name: /Worked example/ }).first().click();
  await page.waitForFunction(() => globalThis.__sqStore?.getState().derived?.tasks.size > 0, null, { timeout: 15000 });
  await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    // Blinding: a leaf with a sibling above it, so Indent and Outdent both have something to do.
    const row = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === "Blinding") ?? st.sheet.rows[0];
    st.select(row.id, st.sheet.columns[0].id);
    // Kept so every step can be tried on the SAME schedule — see `restore`.
    globalThis.__sweepDemo = JSON.stringify(st.sheet);
  });
  await stubPickers(page);
}

/**
 * Skip the first-run welcome tour if it is up. ⚠ A DEV build never opens it by itself (`src/ui/tour.ts`
 * — only `?tour=first-run` does), so against `npm run dev` this is a no-op; it is here for a probe
 * pointed at a built page, where a fresh context IS a first launch and the tour's modal would sit over
 * everything the probe goes on to click.
 */
export async function dismissTour(page) {
  const skip = page.locator("[data-tour-skip]");
  if (await skip.count()) await skip.click();
}

/**
 * Chrome's File System Access pickers do not raise Playwright's `filechooser` event, so a headless
 * run would read Open… as an item that does nothing. Wrapped to RECORD the call and then behave
 * exactly as a person pressing Cancel does (an AbortError).
 */
export async function stubPickers(page) {
  await page.evaluate(() => {
    globalThis.__sweepPickers = [];
    for (const name of ["showOpenFilePicker", "showSaveFilePicker", "showDirectoryPicker"]) {
      globalThis[name] = async () => {
        globalThis.__sweepPickers.push(name);
        throw new DOMException("The user aborted a request.", "AbortError");
      };
    }
  });
}

/** Pickers called since the last ask. */
export const pickersCalled = (page) => page.evaluate(() => globalThis.__sweepPickers?.splice(0) ?? []);

/** Put the worked example back exactly as it opened, if a step changed it. */
export async function restore(page) {
  const doc = await page.evaluate(() => !!globalThis.__sqStore?.getState().documentOpen && !!globalThis.__sweepDemo);
  if (!doc && (await page.locator('[data-surface="start-screen"]').count())) return openWorkedExample(page);
  await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    if (JSON.stringify(st.sheet) !== globalThis.__sweepDemo) st.setSheet(JSON.parse(globalThis.__sweepDemo));
    const s2 = globalThis.__sqStore.getState();
    const row = s2.sheet.rows.find((r) => r.cells[s2.sheet.columns[0].id] === "Blinding") ?? s2.sheet.rows[0];
    s2.select(row.id, s2.sheet.columns[0].id);
  });
}

/** The result panel — found by its ✕ beside a <strong> title (it carries no data attribute). */
export async function resultText(page) {
  return page.evaluate(() => {
    const x = [...document.querySelectorAll("strong + span + button")].find((b) => b.textContent === "✕");
    return x ? x.parentElement.parentElement.innerText : null;
  });
}

/** Close whatever a step left open. */
export async function tidy(page) {
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(80);
  }
  const preview = page.locator('[role="dialog"][aria-label="Output preview"]');
  if (await preview.count()) await preview.getByRole("button", { name: "Close preview" }).click().catch(() => {});
  const x = page.locator("strong + span + button", { hasText: "✕" });
  if (await x.count()) await x.first().click().catch(() => {});
  // A rail drawer left open would make the NEXT step that opens it look like it did nothing.
  const open = await page.evaluate(() => globalThis.__sqWorkspace?.getState().workspace.rail.open ?? null);
  if (open && open !== "schedule" && open !== "detail" && open !== "settings") {
    await page.locator(`[role="toolbar"][aria-label="Panels"] [data-panel="${open}"]`).click().catch(() => {});
  }
  await page.mouse.move(800, 980);
}

/** Console errors and page errors, collected from the moment this is called. */
export function collectErrors(page) {
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/**
 * The result panel's Save button for an export: clicks it and returns the bytes the browser
 * downloaded, or null. This is the file a tester gets.
 */
export async function saveFromResult(page) {
  const btn = page.getByRole("button", { name: /^Save .+…/ }).first();
  if (!(await btn.count())) return null;
  const dl = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await btn.click();
  const file = await dl;
  if (!file) return null;
  const path = await file.path().catch(() => null);
  if (!path) return null;
  const { readFileSync } = await import("node:fs");
  return { name: file.suggestedFilename(), bytes: readFileSync(path) };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Click a menu path by its visible labels — hovering for submenus, as a person does. Menus are found
 * by LABEL, never by a remembered index (a workspace profile can hide one), and a row matches when its
 * text STARTS with the label (the shortcut follows it) — so "Calculate" never matches "Recalculate".
 */
export async function menu(page, ...labels) {
  await page.mouse.move(800, 980);
  const titles = await page.locator("[data-menu-title]").allInnerTexts();
  const ti = titles.indexOf(labels[0]);
  if (ti < 0) throw new Error(`no ${labels[0]} menu (have ${titles.join(", ")})`);
  await page.locator(`[data-menu-title="${ti}"]`).click();
  let scope = page.locator(`[role="menu"][aria-label="${labels[0]}"]`);
  for (let i = 1; i < labels.length; i++) {
    const row = scope.getByRole("menuitem").filter({ hasText: new RegExp(`^${esc(labels[i])}`) }).first();
    if (i < labels.length - 1) {
      await row.hover();
      scope = page.locator(`[role="menu"][aria-label="${labels[i]}"]`);
      await scope.waitFor({ state: "visible", timeout: 2000 });
    } else await row.click();
  }
}
