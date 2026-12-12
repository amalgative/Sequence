/**
 * PROBE — the contact and symbol cell pickers (decided 2026-10-02: a picker for `contact` and
 * `symbol` instead of free text).
 *
 *   PORT=1478 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/contact-symbol-pickers.steps.mjs --port 1478
 *
 * What a unit test cannot say, and this does, in the real page, on the Worked example:
 *   1. a SYMBOL column can be added from Insert ▸ Column…, with its icon set chosen there;
 *   2. its cell editor opens a PALETTE drawing the set's marks; Down-Down-Down then Enter
 *      writes "Green", and the cell then draws the same mark the palette did;
 *   3. typing "y" then Enter writes "Yellow" (a closed list highlights its first match);
 *   4. the OWNER (a contact column) offers a person from the resource pool; the KEYBOARD picks
 *      them and the cell shows the name;
 *   5. a NEW name typed into Owner is accepted (free entry), and is then OFFERED on the next row
 *      — filtered by typing, picked with the arrows.
 *   6. after a keyboard pick the grid still has focus, so the next key keeps working.
 *
 * ⚠ The pool person is put in through `window.__sqResourcePool` — the app's OWN store (dev
 * builds only). An `import()` of the store module would give a second instance.
 */
export default async ({ page, shot, expect }) => {
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await page.getByRole("button", { name: "Worked example" }).click();
  await page.waitForSelector(".grid-root [role=gridcell]", { timeout: 15000 });

  const handles = await page.evaluate(
    () => typeof globalThis.__sqStore?.getState === "function" && typeof globalThis.__sqResourcePool?.setState === "function",
  );
  expect(handles, "the app's own sheet and pool stores are reachable (dev build)");

  // A person in the resource pool — one of the three places a contact is known from.
  await page.evaluate(() => {
    const p = globalThis.__sqResourcePool;
    p.setState({
      pool: [
        ...p.getState().pool,
        {
          id: "res_probepicker00000000001", kind: "person", name: "Sam Reid", contact: "", role: "",
          calendarId: null, costCode: "", tags: [], rates: [], capacity: [], leadTimeDays: 0,
          unitOfMeasure: "", supplier: "", external: false,
        },
      ],
    });
  });

  const cellText = (id) => page.evaluate((i) => document.getElementById(i)?.innerText.trim() ?? null, id);
  const highlighted = () =>
    page.evaluate(() => document.querySelector('[data-cell-picker] [role=option][aria-selected="true"]')?.getAttribute("data-choice") ?? null);
  const focusIsGrid = () => page.evaluate(() => document.activeElement?.classList.contains("grid-root") ?? false);
  /** The first `n` rendered cells of a column, top to bottom. */
  const cellsOf = (columnId, n) =>
    page.evaluate(([c, k]) => [...document.querySelectorAll(`[role=gridcell][id$="-${c}"]`)].slice(0, k).map((e) => e.id), [columnId, n]);
  const columnId = (pred) =>
    page.evaluate((src) => {
      const f = new Function("c", `return ${src}`);
      return globalThis.__sqStore.getState().sheet.columns.find((c) => f(c))?.id ?? null;
    }, pred);
  /** Press a key until the highlighted choice is `want`, at most `max` times. */
  const arrowTo = async (want, max = 12) => {
    for (let i = 0; i < max && (await highlighted()) !== want; i++) await page.keyboard.press("ArrowDown");
    return (await highlighted()) === want;
  };

  // ── 1. Insert ▸ Column… — a symbol column, the traffic light ────────────────────────────
  const hadSymbol = await columnId(`c.type === "symbol"`);
  if (!hadSymbol) {
    await page.locator(".menubar").getByText("Insert", { exact: true }).click();
    await page.getByText("Column…", { exact: true }).click();
    await page.getByLabel("New column name").fill("Status");
    await page.getByLabel("New column type").click();
    await page.locator(".uisel-popup [role=option]", { hasText: /^symbol$/ }).click();
    const setChooser = page.getByLabel("Symbol set");
    expect((await setChooser.count()) === 1, "choosing the symbol type asks which set");
    await shot("insert-symbol-column");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.waitForTimeout(300);
  }
  const statusId = await columnId(`c.type === "symbol"`);
  expect(statusId !== null, "the sheet has a symbol column");
  const storedSet = await page.evaluate((id) => globalThis.__sqStore.getState().sheet.columns.find((c) => c.id === id)?.options.symbolSet, statusId);
  expect(hadSymbol || storedSet === "ryg", `the new column stores its set — "${storedSet}"`);

  // ── 2. The palette, by keyboard ──────────────────────────────────────────────────────────
  const [s1, s2] = await cellsOf(statusId, 2);
  expect(Boolean(s1 && s2), "two Status cells are rendered");
  await page.locator(`[id="${s1}"]`).click();
  await page.keyboard.press("Enter");
  const palette = await page.waitForSelector("[data-cell-picker]", { timeout: 3000 }).catch(() => null);
  expect(palette !== null, "Enter opens the editor WITH the palette");
  const options = await page.evaluate(() =>
    [...document.querySelectorAll("[data-cell-picker] [role=option]")].map((o) => ({
      value: o.getAttribute("data-choice"),
      mark: o.querySelector("[data-symbol-mark]")?.textContent ?? null,
      color: o.querySelector("[data-symbol-mark]") ? getComputedStyle(o.querySelector("[data-symbol-mark]")).color : null,
    })),
  );
  expect(options.map((o) => o.value).join(",") === "Red,Yellow,Green", `the palette is the traffic light — ${options.map((o) => o.value).join(",")}`);
  expect(options.every((o) => o.mark === "●"), "every choice draws its mark");
  expect(new Set(options.map((o) => o.color)).size === 3, `three different colours — ${options.map((o) => o.color).join(" | ")}`);
  const combobox = await page.evaluate(() => {
    const i = document.activeElement;
    return i?.getAttribute("role") === "combobox" && i.getAttribute("aria-expanded") === "true";
  });
  expect(combobox, "the editor is announced as a combobox with its list open");
  await shot("symbol-palette-open");
  expect(await arrowTo("Green"), "the arrows reach Green");
  const active = await page.evaluate(() => {
    const i = document.activeElement;
    const ref = i?.getAttribute("aria-activedescendant");
    return ref ? document.getElementById(ref)?.getAttribute("data-choice") : null;
  });
  expect(active === "Green", `aria-activedescendant names the highlighted choice — "${active}"`);
  await shot("symbol-palette-green");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  expect((await page.locator("[data-cell-picker]").count()) === 0, "the palette closes on Enter");
  const s1Text = await cellText(s1);
  expect(s1Text === "●Green" || s1Text === "● Green" || s1Text?.endsWith("Green"), `the cell shows the pick — "${s1Text}"`);
  const s1Mark = await page.evaluate((id) => {
    const m = document.getElementById(id)?.querySelector("[data-symbol-mark]");
    return m ? { text: m.textContent, color: getComputedStyle(m).color } : null;
  }, s1);
  const greenColor = options.find((o) => o.value === "Green")?.color;
  expect(s1Mark?.text === "●" && s1Mark.color === greenColor, `the cell draws the palette's own mark — ${JSON.stringify(s1Mark)} vs ${greenColor}`);
  const s1Stored = await page.evaluate((id) => {
    const st = globalThis.__sqStore.getState();
    const [, rowId] = id.match(/^gc-(.+)-(col_.+)$/) ?? [];
    return st.sheet.rows.find((r) => r.id === rowId)?.cells[st.sheet.columns.find((c) => c.type === "symbol").id];
  }, s1);
  expect(s1Stored === "Green", `the stored value is the NAME — ${JSON.stringify(s1Stored)}`);
  expect(await focusIsGrid(), "after a keyboard pick the grid has focus again");

  // ── 3. Type "y", Enter — a closed list highlights its first match ────────────────────────
  await page.locator(`[id="${s2}"]`).click();
  await page.keyboard.press("y");
  await page.waitForTimeout(100);
  expect((await highlighted()) === "Yellow", `typing "y" highlights Yellow — "${await highlighted()}"`);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  expect((await cellText(s2))?.endsWith("Yellow"), `"y" then Enter writes Yellow — "${await cellText(s2)}"`);
  await shot("symbol-cells");

  // ── 4. Owner — a pool person, by keyboard ────────────────────────────────────────────────
  const ownerId = await columnId(`c.system === "owner"`);
  expect(ownerId !== null, "the Worked example has an Owner column");
  const [o1, o2, o3] = await cellsOf(ownerId, 3);
  await page.locator(`[id="${o1}"]`).click();
  await page.keyboard.press("Enter");
  await page.waitForSelector("[data-cell-picker]", { timeout: 3000 }).catch(() => {});
  const people = await page.evaluate(() =>
    [...document.querySelectorAll("[data-cell-picker] [role=option]")].map((o) => o.innerText.replace(/\s+/g, " ").trim()),
  );
  expect(people.some((p) => p.startsWith("Sam Reid")), `the pool's person is offered — ${JSON.stringify(people)}`);
  await shot("owner-picker-open");
  expect(await arrowTo("Sam Reid"), "the arrows reach Sam Reid");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  expect((await cellText(o1)) === "Sam Reid", `the Owner cell shows the pick — "${await cellText(o1)}"`);

  // ── 5. A NEW person by typing; then offered, filtered and picked on the next row ─────────
  await page.locator(`[id="${o2}"]`).click();
  await page.keyboard.type("Dana Whitfield", { delay: 40 });
  expect((await highlighted()) === null, "typing a new name on a FREE list highlights nothing");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  expect((await cellText(o2)) === "Dana Whitfield", `a new name is accepted — "${await cellText(o2)}"`);

  await page.locator(`[id="${o3}"]`).click();
  await page.keyboard.type("whit", { delay: 40 });
  await page.waitForTimeout(100);
  const filtered = await page.evaluate(() =>
    [...document.querySelectorAll("[data-cell-picker] [role=option]")].map((o) => o.getAttribute("data-choice")),
  );
  expect(filtered.length === 1 && filtered[0] === "Dana Whitfield", `typing filters to the name already used — ${JSON.stringify(filtered)}`);
  await shot("owner-picker-filtered");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  expect((await cellText(o3)) === "Dana Whitfield", `picked from the list — "${await cellText(o3)}"`);
  expect(await focusIsGrid(), "the grid still has focus");

  // ── 6. The next key still works: Down moves the selection ────────────────────────────────
  const before = await page.evaluate(() => globalThis.__sqStore.getState().selection.rowId);
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(100);
  const after = await page.evaluate(() => globalThis.__sqStore.getState().selection.rowId);
  expect(before !== after, "an arrow after the pick moves the selection");
  await shot("owner-cells");
};
