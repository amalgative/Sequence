/**
 * PROBE — the critical path tools (2026-10-03): Highlight critical path mutes the
 * non-critical bars and links on the Gantt (never hides them); Show only critical drops the grid and
 * the Gantt to the critical set with the summary kept as greyed context, and Clear all filters brings
 * every row back; Trace drivers on Cure lights Excavate → Blinding → Rebar and formwork → Pour slab →
 * Cure and mutes the rest; Esc clears the trace. Dark and light.
 *
 *   PORT=1494 npx vite --config <a config whose fs.allow reaches the real node_modules> &   # see sweep-lib.mjs
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/critical-path-tools.steps.mjs --port 1494
 *   lsof -ti:1494 -sTCP:LISTEN | xargs -r kill
 *
 * The Worked example is critical end to end, so nothing in it could be muted. The probe adds the two
 * rows a real programme always has: "Inspect rebar" (5d after Blinding, into Pour slab — ONE day of
 * float, near-critical) and "Order steel" (3d after Excavate, driving nothing — slack).
 *
 * ⚠ The Gantt is a CANVAS: what was painted comes from `__sqGantt` — `boxes` (the bars it hit-tests
 * with) and `drawnAlpha` (the emphasis each bar and link was PAINTED with on the last frame) — and
 * the bar's own pixels are read back off the canvas as a second witness. LOOK AT THE SHOTS.
 */
import { openWorkedExample, menu, tidy } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  await openWorkedExample(page);
  const st = (fn, arg) => page.evaluate(fn, arg);
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

  // ── the two rows the Worked example lacks ───────────────────────────────────────────────────
  const ids = await st(() => {
    const s = () => globalThis.__sqStore.getState();
    const col = (k) => s().sheet.columns.find((c) => c.system === k).id;
    const name = s().sheet.columns[0].id;
    const id = (n) => s().sheet.rows.find((r) => r.cells[name] === n)?.id;
    const inspect = s().addRow(id("Rebar and formwork"), "below");
    s().setCell(inspect, name, "Inspect rebar");
    s().setCell(inspect, col("duration"), "5d");
    s().setCell(inspect, col("predecessors"), [`${id("Blinding")}:FS:0`]);
    const pour = id("Pour slab");
    const pourPreds = s().sheet.rows.find((r) => r.id === pour).cells[col("predecessors")];
    s().setCell(pour, col("predecessors"), [...pourPreds, `${inspect}:FS:0`]);
    const order = s().addRow(id("Strip formwork"), "below");
    s().setCell(order, name, "Order steel");
    s().setCell(order, col("duration"), "3d");
    s().setCell(order, col("predecessors"), [`${id("Excavate")}:FS:0`]);
    const out = {};
    for (const n of ["Substructure", "Excavate", "Blinding", "Rebar and formwork", "Inspect rebar", "Pour slab", "Cure", "Strip formwork", "Order steel", "Substructure complete"]) out[n] = id(n);
    return out;
  });
  const facts = await st((ids) => {
    const t = (n) => globalThis.__sqStore.getState().derived.tasks.get(ids[n]);
    return { inspectFloat: t("Inspect rebar").totalFloat, inspectCrit: t("Inspect rebar").critical, orderCrit: t("Order steel").critical, cureCrit: t("Cure").critical };
  }, ids);
  expect(facts.inspectFloat === 1 && !facts.inspectCrit, `the control: Inspect rebar is near-critical — 1 day of float (${facts.inspectFloat})`);
  expect(!facts.orderCrit && facts.cureCrit, "the control: Order steel is slack and Cure is critical");
  await page.evaluate(() => { const w = document.querySelector('[data-surface="timeline"]'); w.scrollLeft = 0; w.scrollTop = 0; });
  await frames(4);

  /** The emphasis the canvas painted each row and link with, by NAME. */
  const painted = () =>
    st((ids) => {
      const G = globalThis.__sqGantt;
      const byId = Object.fromEntries(Object.entries(ids).map(([n, i]) => [i, n]));
      const rows = {};
      for (const [k, v] of G.drawnAlpha.current.rows) rows[byId[k] ?? k] = v;
      const links = {};
      for (const [k, v] of G.drawnAlpha.current.links) {
        const [a, b] = k.split(">");
        links[`${byId[a] ?? a}→${byId[b] ?? b}`] = v;
      }
      return { rows, links, boxes: [...G.boxes.current.keys()].map((k) => byId[k] ?? k) };
    }, ids);

  /**
   * How much a task bar covers the canvas — its painted alpha, read back off the canvas. A muted
   * bar is mostly see-through; a highlighted one is not.
   */
  const ink = (rowName) =>
    st(({ id }) => {
      const G = globalThis.__sqGantt;
      const box = G.boxes.current.get(id);
      const content = G.canvas.current.getBoundingClientRect();
      const cx = content.left + box.x + Math.min(box.width / 2, 12);
      const cy = content.top + box.y + box.height / 2;
      const canvas = [...document.querySelectorAll('[data-surface="timeline"] canvas')].find((c) => {
        const r = c.getBoundingClientRect();
        return r.left <= cx && cx <= r.right && r.top <= cy && cy <= r.bottom && r.height > 100;
      });
      const rect = canvas.getBoundingClientRect();
      const k = canvas.width / rect.width;
      const px = (x, y) => Array.from(canvas.getContext("2d").getImageData(Math.round((x - rect.left) * k), Math.round((y - rect.top) * k), 1, 1).data);
      /*
       * ⚠⚠ The canvas is TRANSPARENT where nothing is painted — the panel's colour is CSS behind it —
       * and `getImageData` returns UN-premultiplied colour, so a bar painted at 12% reads back as the
       * full accent colour with a low ALPHA. The first two runs compared RGB and measured nothing.
       * The coverage is the alpha channel, measured against the background ABOVE the bar in the same
       * column (not beside it, where the arrowhead of the link into the bar sits).
       */
      const bar = px(cx, cy);
      const bg = px(cx, content.top + box.y - 2);
      return bar[3] - bg[3];
    }, { id: ids[rowName] });

  const toolbarButton = (action) => page.locator(`[role="toolbar"][aria-label="Toolbar"] button[data-action="${action}"]`).first();
  await shot("worked-example-plus-two-rows");

  // ── 1. Highlight critical path ──────────────────────────────────────────────────────────────
  const plainInk = { excavate: await ink("Excavate"), order: await ink("Order steel") };
  await toolbarButton("view.highlightCritical").click();
  await frames(4);
  expect((await toolbarButton("view.highlightCritical").getAttribute("aria-pressed")) === "true", "the Highlight button shows pressed");
  let p = await painted();
  console.log(`  painted rows: ${JSON.stringify(p.rows)}`);
  const critical = ["Excavate", "Blinding", "Rebar and formwork", "Pour slab", "Cure", "Strip formwork", "Substructure complete"];
  expect(critical.every((n) => p.rows[n] === 1), `every critical bar is painted at full strength (${critical.map((n) => p.rows[n]).join(", ")})`);
  expect(p.rows["Inspect rebar"] < 0.3 && p.rows["Order steel"] < 0.3, `the near-critical and slack bars are MUTED (${p.rows["Inspect rebar"]}, ${p.rows["Order steel"]})`);
  expect(p.boxes.includes("Inspect rebar") && p.boxes.includes("Order steel"), "…and still drawn — muted, not hidden");
  expect(p.links["Rebar and formwork→Pour slab"] === 1 && p.links["Pour slab→Cure"] === 1, "the critical driving links are bright");
  expect(p.links["Inspect rebar→Pour slab"] < 0.3 && p.links["Excavate→Order steel"] < 0.3, `the other links are muted (${p.links["Inspect rebar→Pour slab"]}, ${p.links["Excavate→Order steel"]})`);
  const hiInk = { excavate: await ink("Excavate"), order: await ink("Order steel") };
  console.log(`  bar coverage (canvas alpha over the background): plain ${JSON.stringify(plainInk)} → highlighted ${JSON.stringify(hiInk)}`);
  expect(Math.abs(hiInk.excavate - plainInk.excavate) < 3, "on the canvas: the critical bar is drawn exactly as before");
  expect(hiInk.order < plainInk.order * 0.5, `on the canvas: the slack bar faded toward the background (${plainInk.order.toFixed(0)} → ${hiInk.order.toFixed(0)})`);
  await shot("highlight-critical-dark");
  // Light theme.
  await page.getByRole("combobox", { name: "Theme preset" }).click();
  await page.getByRole("option", { name: "Light" }).click();
  await page.waitForTimeout(600);
  await frames(3);
  const lightInk = { excavate: await ink("Excavate"), order: await ink("Order steel") };
  expect(lightInk.order < lightInk.excavate * 0.5, `light theme: the slack bar is muted against the critical one (${lightInk.order.toFixed(0)} vs ${lightInk.excavate.toFixed(0)})`);
  await shot("highlight-critical-light");
  await page.getByRole("combobox", { name: "Theme preset" }).click();
  await page.getByRole("option", { name: "Dark" }).click();
  await page.waitForTimeout(400);
  await toolbarButton("view.highlightCritical").click();
  await frames(4);
  p = await painted();
  expect(Object.values(p.rows).every((a) => a === 1) && (await toolbarButton("view.highlightCritical").getAttribute("aria-pressed")) === "false", "pressed again: nothing is muted and the button is up");

  // ── 2. Show only critical, then Clear all filters ───────────────────────────────────────────
  const countText = () => page.locator("text=/\\d+ of \\d+ rows/").first().innerText().catch(() => "");
  const before = (await painted()).boxes.length;
  await toolbarButton("view.criticalOnly").click();
  await frames(4);
  p = await painted();
  const gridRows = await page.locator(".grid-root").first().innerText();
  console.log(`  rows drawn: ${before} → ${p.boxes.length} (${p.boxes.join(", ")}); toolbar: ${await countText()}`);
  expect(before === 10 && p.boxes.length === 8, `the Gantt drops from 10 rows to the 7 critical tasks plus their summary (${before} → ${p.boxes.length})`);
  expect(!p.boxes.includes("Inspect rebar") && !p.boxes.includes("Order steel"), "the near-critical and slack rows are gone from the Gantt");
  expect(!gridRows.includes("Inspect rebar") && !gridRows.includes("Order steel") && gridRows.includes("Cure"), "…and from the grid");
  expect(/7 of 10 rows · 1 shown for context/.test(await countText()), `the toolbar counts the critical tasks, not the summary (${await countText()})`);
  expect((await page.locator('[data-filter-chip="critical"]').count()) === 1, "a 'Critical only' chip says the filter is on");
  await shot("show-only-critical");
  await menu(page, "Data", "Clear all filters");
  await page.waitForTimeout(300);
  await tidy(page);
  await frames(4);
  p = await painted();
  expect(p.boxes.length === 10 && (await page.locator('[data-filter-chip="critical"]').count()) === 0, `Clear all filters brings every row back (${p.boxes.length}) and the chip goes`);
  expect((await toolbarButton("view.criticalOnly").getAttribute("aria-pressed")) === "false", "…and the Show only critical button is up again");
  // Now there is nothing to clear: the menu item greys.
  await page.locator('[data-menu-title]').filter({ hasText: /^Data$/ }).click();
  const clearRow = page.locator('[role="menu"][aria-label="Data"]').getByRole("menuitem").filter({ hasText: /^Clear all filters/ }).first();
  expect((await clearRow.getAttribute("aria-disabled")) === "true", "with every row back, Data ▸ Clear all filters greys");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await tidy(page);

  // ── 3. Trace drivers on Cure, then Esc ──────────────────────────────────────────────────────
  await page.locator(".grid-root").getByText("Cure", { exact: true }).first().click();
  await page.waitForTimeout(200);
  await toolbarButton("view.trace").click();
  await frames(4);
  p = await painted();
  const chain = ["Excavate", "Blinding", "Rebar and formwork", "Pour slab", "Cure"];
  const off = ["Substructure", "Inspect rebar", "Strip formwork", "Order steel", "Substructure complete"];
  console.log(`  traced rows: ${JSON.stringify(p.rows)}`);
  expect(chain.every((n) => p.rows[n] === 1), `Trace drivers on Cure: Excavate → … → Cure all bright (${chain.map((n) => p.rows[n]).join(", ")})`);
  expect(off.every((n) => p.rows[n] < 0.3), `everything off the chain is muted — Strip formwork too, though it is critical (${off.map((n) => `${n} ${p.rows[n]}`).join(", ")})`);
  const chainLinks = ["Excavate→Blinding", "Blinding→Rebar and formwork", "Rebar and formwork→Pour slab", "Pour slab→Cure"];
  expect(chainLinks.every((k) => p.links[k] === 1), `the four driving links of the chain are bright (${chainLinks.map((k) => p.links[k]).join(", ")})`);
  expect(p.links["Cure→Strip formwork"] < 0.3 && p.links["Inspect rebar→Pour slab"] < 0.3, "the links off the chain are muted");
  const chip = await page.locator("[data-trace-chip]").first().innerText().catch(() => "");
  expect(/Tracing what drives Cure/.test(chip), `the chip names the trace (${chip.replace(/\s+/g, " ")})`);
  expect((await toolbarButton("view.trace").getAttribute("aria-pressed")) === "true", "the Trace drivers button shows pressed");
  await shot("trace-drivers-cure-dark");
  await page.getByRole("combobox", { name: "Theme preset" }).click();
  await page.getByRole("option", { name: "Light" }).click();
  await page.waitForTimeout(600);
  await frames(3);
  await shot("trace-drivers-cure-light");
  await page.getByRole("combobox", { name: "Theme preset" }).click();
  await page.getByRole("option", { name: "Dark" }).click();
  await page.waitForTimeout(400);

  // Esc, with focus back in the grid where a person's hands are.
  await page.locator(".grid-root").getByText("Cure", { exact: true }).first().click();
  await page.waitForTimeout(150);
  await page.keyboard.press("Escape");
  await frames(4);
  const afterEsc = await st(() => ({ trace: globalThis.__sqStore.getState().view.trace, panels: globalThis.__sqWorkspace?.getState().workspace?.rail?.open ?? null }));
  p = await painted();
  expect(afterEsc.trace === null, "Esc cleared the trace");
  expect(Object.values(p.rows).every((a) => a === 1), "…and nothing is muted any more");
  expect((await page.locator("[data-trace-chip]").count()) === 0, "…and the chip is gone");
  expect((await page.locator('[data-surface="timeline"]').count()) === 1, "…and the schedule is still open — Esc closed nothing");
  await shot("trace-cleared-by-esc");
};
