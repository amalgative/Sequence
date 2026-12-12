/**
 * PROBE — menu items that would change nothing are GREYED with a reason, and the baseline items pick
 * from a list (ruled 2026-10-03, from the drive-the-app sweep).
 *
 *   PORT=1481 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/menu-noop-greying.steps.mjs --port 1481
 *
 * On the Worked example, driven through the real menu bar:
 *   1. Data ▸ Clear all filters / Clear sort / Clear grouping are greyed, each hovering why; set a
 *      filter, a sort and a grouping and they are live; click each and it greys again.
 *   2. View ▸ Collapse to level ▸ Expand all is greyed on an expanded sheet; Level 1 collapses and then
 *      greys itself ("Already collapsed to level 1") while Expand all comes alive.
 *   3. Schedule ▸ Baselines ▸ Compare against… and Set the primary baseline… are greyed with "Take a
 *      baseline first."; after taking two baselines each opens a picker listing both by name and date,
 *      and choosing one lands on that baseline (compare leaves the primary alone).
 */
import { openWorkedExample, tidy, collectErrors, menu } from "./sweep-lib.mjs";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Open a menu path and read the LEAF row: greyed or not, and its hover text. Leaves the menu closed. */
async function row(page, ...labels) {
  await page.mouse.move(800, 980);
  const titles = await page.locator("[data-menu-title]").allInnerTexts();
  const ti = titles.indexOf(labels[0]);
  await page.locator(`[data-menu-title="${ti}"]`).click();
  let scope = page.locator(`[role="menu"][aria-label="${labels[0]}"]`);
  let leaf;
  for (let i = 1; i < labels.length; i++) {
    const r = scope.getByRole("menuitem").filter({ hasText: new RegExp(`^${esc(labels[i])}`) }).first();
    if (i < labels.length - 1) {
      await r.hover();
      scope = page.locator(`[role="menu"][aria-label="${labels[i]}"]`);
      await scope.waitFor({ state: "visible", timeout: 2000 });
    } else leaf = r;
  }
  const greyed = (await leaf.getAttribute("aria-disabled")) === "true";
  await leaf.hover();
  const tip = page.locator('[role="tooltip"]');
  await tip.first().waitFor({ state: "visible", timeout: 1500 }).catch(() => {});
  const hover = (await tip.allInnerTexts().catch(() => [])).join(" ").trim();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.mouse.move(800, 980);
  return { greyed, hover };
}

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  let answer = null;
  page.on("dialog", (d) => (d.type() === "prompt" && answer !== null ? d.accept(answer) : d.dismiss()));
  await openWorkedExample(page);
  const st = (fn) => page.evaluate(fn);

  // 1 — the Clear items.
  const CLEAR = [
    ["Clear all filters", "Nothing is filtering"],
    ["Clear sort", "No sort is applied"],
    ["Clear grouping", "Rows are not grouped"],
  ];
  for (const [label, why] of CLEAR) {
    const r = await row(page, "Data", label);
    console.log(`  fresh   Data ▸ ${label}: ${r.greyed ? "GREYED" : "live"} — ${r.hover}`);
    expect(r.greyed && r.hover.includes(why), `Data ▸ ${label} is greyed on a fresh sheet, hovering "${why}…" (${JSON.stringify(r.hover)})`);
  }
  await shot("clear-items-greyed");
  answer = "Excavate";
  await menu(page, "Data", "Filter…");
  answer = "Finish";
  await page.waitForTimeout(200);
  await menu(page, "Data", "Sort…");
  answer = "Owner";
  await page.waitForTimeout(200);
  await menu(page, "Data", "Group by…");
  answer = null;
  await page.waitForTimeout(300);
  await tidy(page);
  const view = await st(() => {
    const v = globalThis.__sqStore.getState().view;
    return { search: v.search, sort: v.sort.length, group: v.groupBy.length };
  });
  expect(view.search === "Excavate" && view.sort === 1 && view.group === 1, `control: the filter, sort and grouping took (${JSON.stringify(view)})`);
  for (const [label] of CLEAR) {
    const r = await row(page, "Data", label);
    console.log(`  set     Data ▸ ${label}: ${r.greyed ? "GREYED" : "live"} — ${r.hover}`);
    expect(!r.greyed, `Data ▸ ${label} is live once there is something to clear`);
  }
  await shot("clear-items-live");
  for (const [label, why] of CLEAR) {
    await menu(page, "Data", label);
    await page.waitForTimeout(250);
    await tidy(page);
    const r = await row(page, "Data", label);
    console.log(`  cleared Data ▸ ${label}: ${r.greyed ? "GREYED" : "live"} — ${r.hover}`);
    expect(r.greyed && r.hover.includes(why), `Data ▸ ${label} greys again after clearing`);
  }

  // 2 — Collapse to level.
  let r = await row(page, "View", "Collapse to level", "Expand all");
  console.log(`  expanded View ▸ Collapse to level ▸ Expand all: ${r.greyed ? "GREYED" : "live"} — ${r.hover}`);
  expect(r.greyed && r.hover.includes("Nothing is collapsed"), "Expand all is greyed on an expanded sheet");
  const levels = [];
  for (let n = 1; n <= 9; n++) {
    const x = await row(page, "View", "Collapse to level", `Level ${n}`);
    levels.push(`L${n}:${x.greyed ? "grey" : "live"}`);
  }
  console.log(`  expanded levels: ${levels.join(" ")}`);
  await menu(page, "View", "Collapse to level", "Level 1");
  await page.waitForTimeout(300);
  await tidy(page);
  const folded = await st(() => globalThis.__sqStore.getState().view.collapsed.size);
  expect(folded > 0, `control: Level 1 collapsed rows (${folded})`);
  r = await row(page, "View", "Collapse to level", "Level 1");
  console.log(`  at L1   View ▸ Collapse to level ▸ Level 1: ${r.greyed ? "GREYED" : "live"} — ${r.hover}`);
  expect(r.greyed && r.hover.includes("Already collapsed to level 1"), "Level 1 greys itself once reached");
  r = await row(page, "View", "Collapse to level", "Expand all");
  expect(!r.greyed, "Expand all is live once something is collapsed");
  await shot("collapse-level-1");
  await menu(page, "View", "Collapse to level", "Expand all");
  await page.waitForTimeout(300);
  await tidy(page);

  // 3 — the baseline pickers.
  const n0 = await st(() => globalThis.__sqStore.getState().sheet.baselines.length);
  expect(n0 === 0, `control: the Worked example has no baselines (${n0})`);
  for (const label of ["Compare against…", "Set the primary baseline…"]) {
    const b = await row(page, "Schedule", "Baselines", label);
    console.log(`  none    Schedule ▸ Baselines ▸ ${label}: ${b.greyed ? "GREYED" : "live"} — ${b.hover}`);
    expect(b.greyed && b.hover === "Take a baseline first.", `Baselines ▸ ${label} is greyed with "Take a baseline first." (${JSON.stringify(b.hover)})`);
  }
  for (const name of ["Contract", "Rev B"]) {
    answer = name;
    await menu(page, "Schedule", "Baselines", "Take a baseline…");
    await page.waitForTimeout(300);
    await tidy(page);
  }
  answer = null;
  const taken = await st(() => globalThis.__sqStore.getState().sheet.baselines.map((b) => ({ id: b.id, name: b.name })));
  expect(taken.length === 2, `control: two baselines taken (${JSON.stringify(taken.map((b) => b.name))})`);
  const primary0 = await st(() => globalThis.__sqStore.getState().sheet.schedule.primaryBaselineId);

  const picker = page.locator('[role="radiogroup"][aria-label="Baselines"]');
  await menu(page, "Schedule", "Baselines", "Compare against…");
  await picker.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  const listed = await picker.locator("label").allInnerTexts().catch(() => []);
  console.log(`  picker (compare): ${listed.map((t) => t.replace(/\s+/g, " ")).join(" | ")}`);
  expect(listed.some((t) => t.includes("Contract")) && listed.some((t) => t.includes("Rev B")), "the compare picker lists both baselines");
  expect(listed.every((t) => !t.includes("Rev") || /\d{4}-\d{2}-\d{2}/.test(t)), "each baseline shows its date");
  await shot("baseline-picker-compare");
  const contract = taken.find((b) => b.name === "Contract");
  const revB = taken.find((b) => b.name === "Rev B");
  // Compare against the one that is NOT the primary.
  const other = primary0 === contract.id ? revB : contract;
  await picker.locator(`[data-baseline-choice="${other.id}"] input`).check();
  await page.getByRole("button", { name: "Compare" }).click();
  await page.waitForTimeout(400);
  const after = await st(() => {
    const s = globalThis.__sqStore.getState();
    return { comparing: s.view.compareBaselineId, primary: s.sheet.schedule.primaryBaselineId };
  });
  expect(after.comparing === other.id, `Compare against "${other.name}" landed (${after.comparing})`);
  expect(after.primary === primary0, "comparing left the primary alone");
  const resultLine = await page.evaluate(() => {
    const x = [...document.querySelectorAll("strong + span + button")].find((b) => b.textContent === "✕");
    return x ? x.parentElement.parentElement.innerText : "";
  });
  console.log(`  result: ${resultLine.replace(/\s+/g, " ").slice(0, 160)}`);
  expect(resultLine.includes(`Comparing against "${other.name}"`), "the result line names the baseline compared against");
  await tidy(page);

  await menu(page, "Schedule", "Baselines", "Set the primary baseline…");
  await picker.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  await shot("baseline-picker-primary");
  await picker.locator(`[data-baseline-choice="${other.id}"] input`).check();
  await page.getByRole("button", { name: "Set as primary" }).click();
  await page.waitForTimeout(400);
  const primary1 = await st(() => globalThis.__sqStore.getState().sheet.schedule.primaryBaselineId);
  expect(primary1 === other.id, `Set the primary baseline → "${other.name}" (${primary1})`);
  await tidy(page);

  expect(errors.length === 0, `no console errors (${errors.slice(0, 3).join(" / ")})`);
};
