/**
 * Shared steps for the accessibility probes (`a11y-axe.steps.mjs`, `a11y-keyboard.steps.mjs`).
 *
 * ⚠ axe-core is a DEV dependency and never ships: it is injected into the page under test from
 * `node_modules`, the way a person would paste it into DevTools. Nothing in `src/` imports it.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(fileURLToPath(new URL("../../package.json", import.meta.url)));
const AXE = require.resolve("axe-core/axe.min.js");

/**
 * Rules axe reports that are NOT this app's to fix, with why. Anything else serious or critical fails.
 *
 * ⚠ Kept short on purpose, and every entry is a reason rather than a rule id alone.
 */
export const AXE_SKIP = {
  // A desktop application window, not a web page: there is no <main>/<nav> page structure to land
  // in, and the "landmark" rules are best-practice tags, not WCAG success criteria.
  region: "an application window, not a document — no page landmarks",
  "landmark-one-main": "an application window, not a document",
  "page-has-heading-one": "an application window, not a document",
};

/** Run axe on the page (or `scope`), returning violations at `minImpact` and above. */
export async function axe(page, { scope = null, minImpact = "serious" } = {}) {
  if (!(await page.evaluate(() => !!globalThis.axe))) await page.addScriptTag({ path: AXE });
  const order = ["minor", "moderate", "serious", "critical"];
  const res = await page.evaluate(async ({ scope, skip }) => {
    const ctx = scope ? document.querySelector(scope) ?? document : document;
    const rules = Object.fromEntries(skip.map((id) => [id, { enabled: false }]));
    const r = await globalThis.axe.run(ctx, { resultTypes: ["violations"], rules });
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.map((n) => ({
        target: n.target.join(" "),
        html: n.html.slice(0, 160),
        why: (n.failureSummary || "").replace(/\s+/g, " ").slice(0, 240),
      })),
    }));
  }, { scope, skip: Object.keys(AXE_SKIP) });
  return res.filter((v) => order.indexOf(v.impact) >= order.indexOf(minImpact));
}

/** One line per violation node, for the log. */
export function describe(violations) {
  const out = [];
  for (const v of violations) {
    out.push(`  [${v.impact}] ${v.id} — ${v.help} (${v.nodes.length})`);
    for (const n of v.nodes.slice(0, 5)) out.push(`      ${n.target} :: ${n.html} :: ${n.why}`);
  }
  return out.join("\n");
}

/** Switch the theme preset through the menu bar's own Theme select, as a person does. */
export async function setTheme(page, label) {
  const sel = page.getByRole("combobox", { name: "Theme preset" });
  if (!(await sel.count())) return false;
  await sel.click();
  await page.getByRole("option", { name: label, exact: true }).click();
  await page.waitForTimeout(250);
  return true;
}

/**
 * Onto the start screen, without opening a schedule.
 *
 * ⛔ There is no licence gate to get past: Sequence is open source from 0.6.4 (decided 2026-10-10:
 * nothing at all at start-up). This used to scroll an agreement and accept it when one was up;
 * now an overlay at start-up is a REGRESSION, and it fails here loudly rather than being clicked through.
 */
export async function toStartScreen(page) {
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  if (await page.locator(".lic-overlay").count()) throw new Error("a licence overlay is up at start-up — Sequence is open source and must start straight into the app");
  const skip = page.locator("[data-tour-skip]");
  if (await skip.count()) await skip.click();
}

/** What has focus, described: tag, role, name, and whether it sits inside `scope`. */
export function focused(page, scope = null) {
  return page.evaluate((scope) => {
    const a = document.activeElement;
    if (!a || a === document.body) return { tag: "body", name: "", inside: false };
    const name = a.getAttribute("aria-label") || a.getAttribute("title") || (a.textContent || "").trim().slice(0, 40) || a.getAttribute("placeholder") || "";
    return {
      tag: a.tagName.toLowerCase(),
      role: a.getAttribute("role") || "",
      name,
      inside: scope ? !!a.closest(scope) : true,
    };
  }, scope);
}
