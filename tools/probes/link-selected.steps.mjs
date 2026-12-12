/**
 * PROBE — Link selected tasks / Unlink selected tasks (2026-10-07).
 *
 *   PORT=1497 npx vite --port 1497 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/link-selected.steps.mjs --port 1497 --shots /tmp/link-selected
 *   lsof -ti:1497 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example with every link cleared first (so Excavate, Blinding and Pour slab all start
 * on the first day):
 *   1. Click Pour slab's bar, Ctrl-click Excavate's, Ctrl-click Blinding's — clicked OUT of display
 *      order. Right-click Blinding: the selection is KEPT and the menu offers "Link 3 selected tasks".
 *   2. Choose it → the Predecessors column reads the chain in DISPLAY order (Blinding ← Excavate's row
 *      number, Pour slab ← Blinding's), Blinding and Pour slab start later, ONE undo step, ONE notice
 *      "Linked 3 tasks in a chain (2 links)." with Undo. Undo → the sheet is back exactly.
 *   3. Ctrl+L with the timeline focused → the same chain. Schedule ▸ Unlink selected tasks → both links
 *      gone, one notice. Ctrl+Shift+U again → refused in words ("not linked to each other").
 *   4. One bar selected → Schedule ▸ Link selected tasks is greyed, with the reason on hover.
 *   5. In the grid: Ctrl-click two task names, right-click one → the row menu offers "Link 2 selected tasks".
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt`. LOOK AT THE SHOTS.
 */
import { menu, openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    await d.dismiss();
  });
  await openWorkedExample(page);

  // Every link cleared, the undo stack emptied — three unlinked tasks to chain.
  await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const pred = st.sheet.columns.find((c) => c.system === "predecessors").id;
    st.setCells(st.sheet.rows.map((r) => ({ rowId: r.id, columnId: pred, value: [] })));
    globalThis.__sqStore.setState({ past: [], future: [] });
  });
  const ids = await page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    const id = (n) => s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
    return { excavate: id("Excavate"), blinding: id("Blinding"), pour: id("Pour slab"), cure: id("Cure") };
  });

  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const sheetJson = () => page.evaluate(() => JSON.stringify(globalThis.__sqStore.getState().sheet));
  const past = () => page.evaluate(() => globalThis.__sqStore.getState().past.length);
  const start = (id) => page.evaluate((i) => globalThis.__sqStore.getState().derived.tasks.get(i).start, id);
  /** The Predecessors cell as the GRID draws it. */
  const predText = (id) =>
    page.evaluate((rowId) => {
      const s = globalThis.__sqStore.getState();
      const col = s.sheet.columns.find((c) => c.system === "predecessors");
      const el = document.getElementById(`gc-${rowId}-${col.id}`);
      if (!el) return null;
      el.scrollIntoView({ inline: "nearest", block: "nearest" });
      return el.innerText.trim();
    }, id);
  const rowNumber = (id) => page.evaluate((i) => globalThis.__sqStore.getState().sheet.rows.findIndex((r) => r.id === i) + 1, id);
  const selected = () =>
    page.evaluate(() => {
      const s = globalThis.__sqStore.getState();
      const order = s.sheet.rows.map((r) => r.id);
      const sel = s.selection;
      const set = new Set(sel.rows ?? []);
      if (sel.rowId) {
        const a = order.indexOf(sel.anchorRowId ?? sel.rowId);
        const b = order.indexOf(sel.rowId);
        if (a >= 0 && b >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) set.add(order[i]);
      }
      return order.filter((id) => set.has(id));
    });
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { tone: await n.getAttribute("data-transient-notice"), text: await n.innerText(), undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  const centre = (id) =>
    page.evaluate((i) => {
      const G = globalThis.__sqGantt;
      const r = G.canvas.current.getBoundingClientRect();
      const b = G.boxes.current.get(i);
      return { x: r.left + b.x + Math.min(b.width / 2, 20), y: r.top + b.y + b.height / 2 };
    }, id);
  const click = async (id, opts = {}) => {
    const c = await centre(id);
    if (opts.ctrl) await page.keyboard.down("Control");
    await page.mouse.click(c.x, c.y, opts.button ? { button: opts.button } : {});
    if (opts.ctrl) await page.keyboard.up("Control");
    await frames(2);
  };
  const items = () =>
    page.locator('[role="menu"] [role="menuitem"]').evaluateAll((els) => els.map((e) => ({ label: e.textContent, disabled: e.getAttribute("aria-disabled") === "true", title: e.getAttribute("title") })));

  // ── 1. Ctrl-click three bars out of order; right-click keeps the selection ──────────────────────
  await click(ids.pour);
  await click(ids.excavate, { ctrl: true });
  await click(ids.blinding, { ctrl: true });
  let sel = await selected();
  expect(sel.length === 3, `three bars selected (${sel.length})`);
  const original = await sheetJson();
  const starts0 = { excavate: await start(ids.excavate), blinding: await start(ids.blinding), pour: await start(ids.pour) };
  expect(starts0.excavate === starts0.blinding && starts0.blinding === starts0.pour, `control: unlinked, all three start together (${JSON.stringify(starts0)})`);
  await shot("1-three-selected-unlinked");
  await click(ids.blinding, { button: "right" });
  expect((await selected()).length === 3, `the right-click kept all three selected (${(await selected()).length})`);
  const offered = await items();
  console.log("bar menu:", JSON.stringify(offered.map((i) => i.label)));
  expect(offered.some((i) => i.label === "Link 3 selected tasks" && !i.disabled), "the bar menu offers Link 3 selected tasks, live");
  expect(offered.some((i) => i.label === "Unlink selected tasks" && i.disabled && /not linked to each other/.test(i.title ?? "")), "Unlink is greyed with the reason — nothing links them yet");
  await shot("1-bar-menu");

  // ── 2. Link them: the Predecessors column shows the chain, the dates move, Undo restores ────────
  await page.locator('[role="menu"] [role="menuitem"]', { hasText: "Link 3 selected tasks" }).first().click();
  await frames(4);
  const nEx = await rowNumber(ids.excavate);
  const nBl = await rowNumber(ids.blinding);
  const shown = { excavate: await predText(ids.excavate), blinding: await predText(ids.blinding), pour: await predText(ids.pour) };
  console.log("Predecessors column:", JSON.stringify(shown), "rows", nEx, nBl);
  expect(shown.excavate === "" && shown.blinding === String(nEx) && shown.pour === String(nBl), `the chain in DISPLAY order: Excavate → Blinding → Pour slab (${JSON.stringify(shown)})`);
  const starts1 = { excavate: await start(ids.excavate), blinding: await start(ids.blinding), pour: await start(ids.pour) };
  console.log("starts:", JSON.stringify(starts0), "→", JSON.stringify(starts1));
  expect(starts1.excavate === starts0.excavate && starts1.blinding > starts0.blinding && starts1.pour > starts1.blinding, "Blinding waits for Excavate, Pour slab for Blinding");
  expect((await past()) === 1, `ONE undo step (${await past()})`);
  let n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(n && n.undo === 1 && n.text.startsWith("Linked 3 tasks in a chain (2 links)."), `one notice, with Undo (${n?.text})`);
  await shot("2-linked-chain");
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(3);
  expect((await sheetJson()) === original, "Undo restored the sheet exactly");
  expect((await predText(ids.pour)) === "", "and the Predecessors column is empty again");
  await shot("2-undone");

  // ── 3. The chords and the Schedule menu ─────────────────────────────────────────────────────────
  await click(ids.pour);
  await click(ids.excavate, { ctrl: true });
  await click(ids.blinding, { ctrl: true });
  expect((await selected()).length === 3, "three selected again");
  await page.keyboard.press("Control+l");
  await frames(4);
  expect((await predText(ids.pour)) === String(nBl) && (await predText(ids.blinding)) === String(nEx), "Ctrl+L chained them the same way");
  n = await notice();
  expect(n && n.text.startsWith("Linked 3 tasks in a chain (2 links)."), `Ctrl+L: one notice (${n?.text})`);
  await shot("3-ctrl-l");
  const p3 = await past();
  await menu(page, "Schedule", "Unlink selected tasks");
  await frames(4);
  expect((await predText(ids.pour)) === "" && (await predText(ids.blinding)) === "", "Schedule ▸ Unlink selected tasks removed both links");
  expect((await past()) === p3 + 1, "one undo step");
  n = await notice();
  console.log("unlink notice:", JSON.stringify(n));
  expect(n && n.text.startsWith("Removed 2 links between the 3 selected tasks."), `one notice (${n?.text})`);
  await shot("3-unlinked-via-menu");
  await page.locator('[data-surface="timeline"]').first().focus();
  await page.keyboard.press("Control+Shift+U");
  await frames(3);
  n = await notice();
  console.log("refusal notice:", JSON.stringify(n));
  expect(n && n.tone === "refusal" && /not linked to each other/.test(n.text), `Ctrl+Shift+U with nothing to remove is refused in words (${n?.text})`);
  await shot("3-unlink-refused");

  // ── 4. One bar selected: the Schedule menu greys Link selected, with the reason ─────────────────
  await click(ids.cure);
  await page.mouse.move(800, 980);
  const titles = await page.locator("[data-menu-title]").allInnerTexts();
  await page.locator(`[data-menu-title="${titles.indexOf("Schedule")}"]`).click();
  const linkItem = page.locator('[role="menu"][aria-label="Schedule"] [role="menuitem"]', { hasText: "Link selected tasks" }).first();
  const greyed = { disabled: await linkItem.getAttribute("aria-disabled"), title: await linkItem.getAttribute("title"), text: await linkItem.innerText() };
  console.log("Schedule ▸ Link selected tasks:", JSON.stringify(greyed));
  expect(greyed.disabled === "true", "greyed with one task selected");
  await linkItem.hover();
  // The reason is the menu's hover tooltip (not a `title`), shown after its delay.
  const reason = page.getByText("Select two or more tasks to link.", { exact: true });
  await reason.first().waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  expect((await reason.count()) > 0, "hovering the greyed item says why: Select two or more tasks to link.");
  await shot("4-greyed-one-selected");
  await page.keyboard.press("Escape");
  await frames(2);

  // ── 5. The grid's row menu ──────────────────────────────────────────────────────────────────────
  await page.getByText("Excavate", { exact: true }).first().click();
  await page.getByText("Pour slab", { exact: true }).first().click({ modifiers: ["Control"] });
  await frames(2);
  sel = await selected();
  expect(sel.length === 2, `two rows selected in the grid (${sel.length})`);
  await page.getByText("Pour slab", { exact: true }).first().click({ button: "right" });
  await frames(2);
  expect((await selected()).length === 2, "the grid right-click kept both");
  const rowItems = await items();
  console.log("row menu:", JSON.stringify(rowItems.map((i) => i.label)));
  expect(rowItems.some((i) => i.label === "Link 2 selected tasks" && !i.disabled), "the row menu offers Link 2 selected tasks");
  await shot("5-grid-row-menu");
  await page.locator('[role="menu"] [role="menuitem"]', { hasText: "Link 2 selected tasks" }).first().click();
  await frames(4);
  expect((await predText(ids.pour)) === String(nEx), `from the grid: Pour slab now follows Excavate (${await predText(ids.pour)})`);
  await shot("5-grid-linked");

  expect(dialogs.length === 0, `no dialog at any point (${dialogs.join(" | ")})`);
};
