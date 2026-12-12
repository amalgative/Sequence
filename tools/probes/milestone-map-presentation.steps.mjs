/**
 * PROBE — the Milestone Map's presentation mode (owner, 2026-09-28; `spec.md` §6.5): a map shown to
 * a room or captured for a slide is the schedule, not its editor.
 *
 *   PORT=1491 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/milestone-map-presentation.steps.mjs --port 1491
 *
 * What a unit test cannot say, and this does, in the real page, on the Worked example:
 *   1. editing: all three control rows are there (name/export, the marker line, the underlay /
 *      hidden row — made to appear by hiding a marker) and placeholder hints are on screen;
 *   2. the map's own Present button enters presentation: the rows are GONE, NO placeholder text is
 *      on screen (map fields or the toolbar's "Filter rows…"), the page is TALLER by roughly the
 *      rows' height, the selected marker loses its selection ring, and "Done presenting" is
 *      invisible until the pointer is over the map;
 *   3. Esc in the map leaves it and the panel STAYS OPEN — the rows and hints are back, the page is
 *      its old height;
 *   4. the command palette reaches the same action (`map.present`) without a result panel opening
 *      under the map, and "Done presenting" leaves;
 *   5. View ▸ Present milestone map enters it too;
 *   6. nothing reached the console (the driver fails the run if anything did).
 *
 * ⚠ The rows are found by their own data attributes, never by text that also appears elsewhere —
 *   "Milestone map" is a menu label and a map name; `[data-map-controls]` is one row.
 */
export default async ({ page, shot, expect }) => {
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await page.getByRole("button", { name: "Worked example" }).click();
  await page.waitForSelector('[data-surface="start-screen"]', { state: "detached", timeout: 15000 });

  // Open the map the way a person does from the keys — Mod+6.
  // ⚠ Focus the GRID, not a point on the page: (5, 500) was empty when this was written and is
  // the Look-ahead icon on the rail now — the click opened that drawer, the map shrank beside it,
  // and the marker click below missed (found re-running this in the 0.6.4 sweep).
  await page.locator(".grid-root").first().focus();
  await page.keyboard.press("Control+6");
  const panel = page.locator("[data-milestone-map]");
  await panel.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  expect((await panel.count()) === 1, "Mod+6 opened the milestone map");

  // Hide one marker so the third row (underlay / hidden / connectors / notes) exists, then select
  // another so the marker line holds its tools — and its "Note on this marker" field.
  // ⚠ A marker is several elements (stem, glyph, label) sharing one `data-from`, and the stem is a
  //   zero-width line Playwright will not click — so aim at the centre of the LARGEST piece.
  const markerTargets = () =>
    page.evaluate(() => {
      const best = new Map();
      for (const el of document.querySelectorAll('[data-milestone-map] svg [data-from^="marker:"]')) {
        const r = el.getBoundingClientRect();
        const id = el.getAttribute("data-from");
        if (r.width * r.height > (best.get(id)?.area ?? 0)) best.set(id, { id, area: r.width * r.height, x: r.x + r.width / 2, y: r.y + r.height / 2 });
      }
      return [...best.values()];
    });
  const targets = await markerTargets();
  expect(targets.length >= 2, `the Worked example puts at least two markers on the map (${targets.length})`);
  if (targets[0]) await page.mouse.click(targets[0].x, targets[0].y);
  await page.locator("[data-map-selection]").getByRole("button", { name: "Hide" }).click({ timeout: 3000 });
  await page.waitForTimeout(200);
  const rest = await markerTargets();
  if (rest[0]) await page.mouse.click(rest[0].x, rest[0].y);
  await page.waitForTimeout(200);

  const measure = () =>
    page.evaluate(() => {
      const root = document.querySelector("[data-milestone-map]");
      const svg = root?.querySelector("svg[data-map-page]");
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
      };
      // Every visible, EMPTY field on screen that would show a hint — the map's and the toolbar's.
      const hints = [...document.querySelectorAll("input, textarea")]
        .filter((el) => visible(el) && !el.value && (el.getAttribute("placeholder") ?? "") !== "")
        .map((el) => el.getAttribute("placeholder"));
      const exit = root?.querySelector("[data-map-present-exit]");
      return {
        presenting: root?.getAttribute("data-presenting"),
        controls: root?.querySelectorAll("[data-map-controls]").length ?? -1,
        selection: root?.querySelectorAll("[data-map-selection]").length ?? -1,
        underlayRow: root?.querySelectorAll("[data-map-underlay-row]").length ?? -1,
        status: root?.querySelectorAll('[role="status"]').length ?? -1,
        hints,
        mapHints: hints.filter((h) => root?.querySelector(`input[placeholder="${h}"]`)),
        svgHeight: svg ? Math.round(svg.getBoundingClientRect().height) : -1,
        exitOpacity: exit ? getComputedStyle(exit).opacity : null,
        filterPlaceholder: document.querySelector('input[aria-label="Filter rows"]')?.getAttribute("placeholder") ?? null,
      };
    });

  // 1 — editing.
  const before = await measure();
  // The selected marker's pieces: its selection ring is one more `data-from="marker:<id>"` element.
  const selectedId = rest[0]?.id ?? "";
  const piecesOf = (id) => page.evaluate((from) => document.querySelectorAll(`[data-milestone-map] svg [data-from="${from}"]`).length, id);
  const piecesEditing = await piecesOf(selectedId);
  console.log("editing:", JSON.stringify(before));
  expect(before.presenting === "false", "not presenting to begin with");
  expect(before.controls === 1 && before.selection === 1 && before.underlayRow === 1, "all three control rows are on screen while editing");
  expect(before.hints.includes("Filter rows…") && before.hints.includes("New map name"), `placeholder hints are on screen while editing: ${before.hints.join(", ")}`);
  await shot("editing");

  // 2 — the map's own Present button.
  await panel.locator("[data-map-controls]").getByRole("button", { name: "Present" }).click({ timeout: 3000 });
  await page.waitForTimeout(250);
  await page.mouse.move(2, 2); // pointer off the map, as a capture would have it
  await page.waitForTimeout(250);
  const on = await measure();
  console.log("presenting:", JSON.stringify(on));
  expect(on.presenting === "true", "the Present button entered presentation mode");
  expect(on.controls === 0, "the name/export row is gone");
  expect(on.selection === 0, "the instruction / marker line is gone");
  expect(on.underlayRow === 0, "the underlay / hidden row is gone");
  expect(on.status === 0, "the status line is gone");
  // ⚠ The MAP's hints and the toolbar's "Filter rows…" — the two the owner named. Other panels'
  //   hints (the row detail's "add…") are theirs: §6.5 makes this the map's mode, not the window's.
  expect(on.mapHints.length === 0, `no placeholder text in the map panel (found: ${on.mapHints.join(", ") || "none"})`);
  expect(!on.hints.includes("Filter rows…") && !on.hints.includes("New map name"), `neither "Filter rows…" nor "New map name" is on screen (on screen: ${on.hints.join(", ") || "none"})`);
  expect(on.filterPlaceholder === null, `the toolbar's empty filter field has no hint (${on.filterPlaceholder})`);
  expect(on.svgHeight > before.svgHeight + 60, `the page is TALLER: ${before.svgHeight}px → ${on.svgHeight}px`);
  expect(on.exitOpacity === "0", `"Done presenting" is invisible with the pointer off the map (opacity ${on.exitOpacity})`);
  // ⚠ The selection ring is editor chrome: the same marker, still selected in the grid, loses it.
  const piecesPresenting = await piecesOf(selectedId);
  expect(piecesPresenting === piecesEditing - 1, `the selection ring is not drawn while presenting (marker pieces ${piecesEditing} → ${piecesPresenting})`);
  await shot("presenting");

  const box = await panel.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(250);
  const hovered = await measure();
  expect(hovered.exitOpacity === "1", `"Done presenting" shows with the pointer over the map (opacity ${hovered.exitOpacity})`);
  await shot("presenting-hover");

  // ⛔ For looking at: a drag on a marker while presenting moves nothing.
  const grab = (await markerTargets()).find((t) => t.id === selectedId);
  expect(Boolean(grab), "the selected marker is on the presenting map to grab");
  if (grab) {
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(grab.x, grab.y - 40, { steps: 4 });
    await page.mouse.move(grab.x, grab.y - 80, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = (await markerTargets()).find((t) => t.id === selectedId);
    expect(after && Math.abs(after.y - grab.y) < 1, `a drag while presenting did not move the marker (y ${Math.round(grab.y)} → ${after ? Math.round(after.y) : "gone"})`);
  }

  // 3 — Esc in the map leaves presentation and does NOT close the panel.
  await panel.locator('[data-surface="timeline"]').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  const off = await measure();
  console.log("after Esc:", JSON.stringify(off));
  expect((await panel.count()) === 1, "Esc left presentation WITHOUT closing the map panel");
  expect(off.presenting === "false", "Esc left presentation mode");
  expect(off.controls === 1 && off.underlayRow === 1 && off.selection === 1, "the control rows are back");
  expect(off.hints.includes("Filter rows…") && off.hints.includes("New map name"), `the hints are back: ${off.hints.join(", ")}`);
  expect(Math.abs(off.svgHeight - before.svgHeight) <= 2, `the page is its editing height again: ${off.svgHeight}px (was ${before.svgHeight}px)`);
  await shot("after-esc");

  // 4 — the command palette reaches the same action; "Done presenting" leaves.
  await page.keyboard.press("Control+Shift+P");
  await page.waitForTimeout(200);
  await page.keyboard.type("Present milestone map");
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const viaPalette = await measure();
  expect(viaPalette.presenting === "true" && viaPalette.controls === 0, "the command palette entered presentation mode");
  // ⚠ Found by driving: the palette's result panel printed `{ "presenting": true }` under the map —
  //   editor chrome back on the presenting screen. The quoted key is in that dump and nowhere else.
  expect(!(await page.locator("body").innerText()).includes('"presenting"'), "no raw result panel opened under the presenting map");
  await shot("presenting-via-palette");

  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await panel.locator("[data-map-present-exit]").click({ timeout: 3000 });
  await page.waitForTimeout(250);
  const done = await measure();
  expect(done.presenting === "false" && done.controls === 1, '"Done presenting" left presentation mode');

  // 5 — and the View menu, the door a person who never opens the palette uses.
  await page.getByText("View", { exact: true }).first().click();
  await page.waitForTimeout(200);
  await page.getByText("Present milestone map", { exact: true }).first().click({ timeout: 3000 });
  await page.waitForTimeout(250);
  const viaMenu = await measure();
  expect(viaMenu.presenting === "true" && viaMenu.controls === 0, "View ▸ Present milestone map entered presentation mode");
  await shot("presenting-via-menu");
};
