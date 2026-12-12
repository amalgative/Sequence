/**
 * PROBE — the Gantt bar's right-click menu and the keyboard nudge (2026-10-03).
 *
 *   PORT=1517 npx vite --config <a config whose fs.allow reaches the real node_modules> &   # see sweep-lib.mjs
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/gantt-bar-menu.steps.mjs --port 1517
 *   lsof -ti:1517 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example:
 *   1. Right-click Excavate's bar → the menu shows the task verbs above the styling items, and
 *      selects Excavate. Mark complete writes the actuals with an Undo notice; Undo restores.
 *   2. A new task with no links (Fence): Unlink… is greyed and says why.
 *   3. Fence ▸ Link to…, then click Cure's bar → Cure gains Fence as a predecessor, notice with Undo.
 *   4. Excavate ▸ Set constraint… ▸ Start no earlier than… → the prompt's date is written.
 *   5. Excavate ▸ Add a note… → the typed note is a comment on Excavate.
 *   6. Blinding ▸ Open details → Blinding selected, the Row detail panel open.
 *   7. Blinding selected, timeline focused: Alt+Shift+→ moves it a day (Start No Earlier Than) with
 *      the Undo notice; Alt+Shift+← twice stops at its logic, saying why; Alt+→ still PANS.
 *   8. Cure ▸ Trace drivers → the trace is on Cure (chip shown), the item is ticked next time and
 *      Clear trace appears; Trace successors switches direction; Clear trace clears it. On the
 *      Substructure summary both trace items are greyed with the reason.
 *   9. Schedule ▸ Move a day later is labelled "Alt+Shift+→ (Gantt)"; Schedule ▸ Move a day earlier
 *      on Blinding (already at its logic) says the refusal ONCE — in the notice, no result panel.
 *  10. The styling rows (2026-10-06): with no rule and no override, "No rule styles this bar" is a
 *      caption (not a menu item; pressing it does nothing) and Revert to rule is not offered; after
 *      Override just this bar… it is offered and live, and choosing it drops the override.
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt`. LOOK AT THE SHOTS.
 */
import { openWorkedExample, menu, resultText, tidy } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  // A note needs an author — set an identity the way a saved setting would arrive, then reload.
  await page.waitForLoadState("domcontentloaded");
  await page.evaluate(() => {
    const k = "amalgative-settings";
    const cur = JSON.parse(localStorage.getItem(k) || "{}");
    localStorage.setItem(k, JSON.stringify({ ...cur, collab: { ...(cur.collab || {}), identity: "Probe" } }));
  });
  await page.reload();
  // ⚠ The start screen renders a beat after load; wait for it before openWorkedExample.
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });

  /** Prompt answers, consumed in order; every dialog is recorded. */
  const answers = [];
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    if (d.type() === "prompt" && answers.length) await d.accept(answers.shift());
    else await d.dismiss();
  });

  await openWorkedExample(page);
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const g = () =>
    page.evaluate(() => {
      const G = globalThis.__sqGantt;
      const r = G.canvas.current.getBoundingClientRect();
      const boxes = Object.fromEntries([...G.boxes.current].map(([k, b]) => [k, { x: b.x, width: b.width, y: b.y, height: b.height }]));
      return { left: r.left, top: r.top, px: G.pxPerDay, boxes };
    });
  const idOf = (name) => page.evaluate((n) => {
    const s = globalThis.__sqStore.getState();
    return s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
  }, name);
  const cells = (id) => page.evaluate((i) => {
    const s = globalThis.__sqStore.getState();
    const c = (k) => s.sheet.columns.find((x) => x.system === k)?.id;
    const row = s.sheet.rows.find((r) => r.id === i);
    const v = (k) => row.cells[c(k)] ?? "";
    return { as: String(v("actualStart")), af: String(v("actualFinish")), constraint: String(v("constraint")), date: String(v("constraintDate")), preds: v("predecessors") || [] };
  }, id);
  const task = (id) => page.evaluate((i) => { const t = globalThis.__sqStore.getState().derived.tasks.get(i); return { start: t.start, finish: t.finish, status: t.status }; }, id);
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { tone: await n.getAttribute("data-transient-notice"), text: (await n.innerText()).split("\n")[0], undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  const undoNotice = async () => {
    await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
    await frames(3);
  };
  /** The centre of a bar, in client coordinates. */
  const at = async (id) => {
    const s = await g();
    const b = s.boxes[id];
    return { x: s.left + b.x + b.width / 2, y: s.top + b.y + b.height / 2 };
  };
  const rightClick = async (id) => {
    const p = await at(id);
    await page.mouse.click(p.x, p.y, { button: "right" });
    await page.waitForSelector('[role="menu"]', { timeout: 3000 });
  };
  const items = () => page.locator('[role="menu"] [role="menuitem"]').evaluateAll((els) => els.map((e) => ({ label: e.textContent, disabled: e.getAttribute("aria-disabled") === "true", title: e.getAttribute("title") })));
  const choose = async (label) => {
    await page.locator('[role="menu"] [role="menuitem"]', { hasText: label }).first().click();
    await frames(3);
  };

  // A working zoom, as the drag probes use.
  for (let i = 0; i < 12 && (await g()).px < 20; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  await frames(3);

  const ex = await idOf("Excavate");
  const blinding = await idOf("Blinding");
  const cure = await idOf("Cure");

  // ── 1. The menu, and Mark complete ────────────────────────────────────────────────────────────
  await page.evaluate((i) => { const st = globalThis.__sqStore.getState(); st.select(i, st.sheet.columns[0].id); }, blinding);
  await rightClick(ex);
  expect((await page.evaluate(() => globalThis.__sqStore.getState().selection.rowId)) === ex, "right-click selects the bar's row");
  const list = await items();
  console.log("menu:", JSON.stringify(list.map((i) => i.label)));
  const want = ["Mark complete", "Mark not started", "Link to…", "Unlink…", "Set constraint…", "Add a note…", "Open details", "Style rows like this…"];
  expect(want.every((w) => list.some((i) => i.label === w)), `the menu offers ${want.join(", ")}`);
  const mns = list.find((i) => i.label === "Mark not started");
  expect(mns?.disabled && mns.title === "Excavate has not been started.", `Mark not started is greyed with its reason (${mns?.title})`);
  await shot("bar-menu-excavate");
  const pastBefore = await page.evaluate(() => globalThis.__sqStore.getState().past.length);
  await choose("Mark complete");
  await frames(4);
  let c = await cells(ex);
  expect(c.as === "2026-01-05" && c.af === "2026-01-09", `Mark complete wrote the actuals (${c.as} / ${c.af})`);
  expect((await task(ex)).status === "complete", "Excavate is finished");
  let n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(n && n.undo === 1 && n.text === "Excavate marked complete.", `the notice says so, with Undo (${n?.text})`);
  await undoNotice();
  expect((await page.evaluate(() => globalThis.__sqStore.getState().past.length)) === pastBefore, "Undo took it back in one step");
  expect((await cells(ex)).as === "", "the actual start is gone again");

  // ── 2. A task with no links: Unlink… greyed, with the reason ──────────────────────────────────
  const fence = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const last = st.sheet.rows[st.sheet.rows.length - 1].id;
    const id = st.addRow(last, "below");
    const s2 = globalThis.__sqStore.getState();
    s2.setCell(id, s2.sheet.columns[0].id, "Fence");
    s2.setCell(id, s2.sheet.columns.find((x) => x.system === "duration").id, "3d");
    return id;
  });
  await frames(4);
  await rightClick(fence);
  const fl = await items();
  const unlink = fl.find((i) => i.label === "Unlink…");
  console.log("Fence unlink:", JSON.stringify(unlink));
  expect(unlink?.disabled && unlink.title === "Fence has no links to remove.", `Unlink… greyed with its reason (${unlink?.title})`);
  await page.locator('[role="menu"] [role="menuitem"]', { hasText: "Unlink…" }).hover();
  await page.waitForTimeout(300);
  await shot("bar-menu-fence-unlink-greyed");

  // ── 3. Link to… — pick Cure's bar ─────────────────────────────────────────────────────────────
  await choose("Link to…");
  n = await notice();
  expect(n && /^Click the bar that should follow Fence/.test(n.text), `pick mode says what to do (${n?.text})`);
  const cp = await at(cure);
  await page.mouse.move(cp.x, cp.y, { steps: 4 });
  await frames(3);
  await shot("link-pick-over-cure");
  await page.mouse.click(cp.x, cp.y);
  await frames(4);
  c = await cells(cure);
  console.log("Cure preds:", JSON.stringify(c.preds));
  expect(c.preds.some((p) => p.startsWith(`${fence}:FS:0`)), "Cure now depends on Fence (FS)");
  expect((await page.evaluate(() => globalThis.__sqStore.getState().past.length)) >= 0 && !(await page.evaluate(() => document.querySelector('[data-surface="timeline"]').getAttribute("data-dragging"))), "the pick click started no drag");
  n = await notice();
  expect(n && n.undo === 1 && n.text === "Linked: Fence → Cure.", `notice: ${n?.text}`);
  await shot("link-notice");
  // And now Unlink lists it.
  await rightClick(fence);
  expect(!(await items()).find((i) => i.label === "Unlink…").disabled, "Unlink… is live once Fence has a link");
  await choose("Unlink…");
  const ul = await items();
  console.log("unlink list:", JSON.stringify(ul.map((i) => i.label)));
  expect(ul.some((i) => i.label === "Fence → Cure"), "Unlink lists Fence → Cure");
  await shot("unlink-list");
  await choose("Fence → Cure");
  expect(!(await cells(cure)).preds.some((p) => p.startsWith(`${fence}:`)), "Unlink removed it");
  n = await notice();
  expect(n && n.text === "Unlinked: Fence → Cure.", `notice: ${n?.text}`);

  // ── 4. Set constraint… ────────────────────────────────────────────────────────────────────────
  await rightClick(ex);
  await choose("Set constraint…");
  const cl = await items();
  console.log("constraint list:", JSON.stringify(cl.map((i) => i.label)));
  expect(cl.length === 8 && cl[0].label === "✓ As soon as possible", "the eight constraints, the current one ticked");
  await shot("constraint-list");
  answers.push("2026-01-07");
  await choose("Start no earlier than…");
  await page.waitForTimeout(300);
  await frames(4);
  c = await cells(ex);
  expect(c.constraint === "startNoEarlierThan" && c.date === "2026-01-07", `the constraint was written (${c.constraint} ${c.date})`);
  expect((await task(ex)).start === "2026-01-07", "and the engine honours it");
  n = await notice();
  expect(n && n.undo === 1 && /^Excavate: Start no earlier than /.test(n.text), `notice: ${n?.text}`);
  await undoNotice();

  // ── 5. Add a note… ────────────────────────────────────────────────────────────────────────────
  await rightClick(ex);
  answers.push("Check the dig depth before blinding");
  await choose("Add a note…");
  await page.waitForTimeout(300);
  const notes = await page.evaluate((i) => globalThis.__sqComments.getState().comments.filter((x) => x.rowId === i).map((x) => ({ body: x.body, author: x.author })), ex);
  console.log("notes:", JSON.stringify(notes));
  expect(notes.some((x) => x.body === "Check the dig depth before blinding" && x.author === "Probe"), "the note is a comment on Excavate, by the configured identity");
  n = await notice();
  expect(n && n.text === "Note added to Excavate.", `notice: ${n?.text}`);

  // ── 6. Open details ───────────────────────────────────────────────────────────────────────────
  // The Row detail panel opens docked by default — close it first, so "it opened" means something.
  // ⚠ The rail icon TOGGLES and brings a background tab forward first, so up to two presses.
  const tabs = () => page.evaluate(() => [...document.querySelectorAll(".dv-default-tab")].map((t) => t.textContent.trim()));
  for (let i = 0; i < 2 && (await tabs()).includes("Detail"); i++) {
    await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="detail"]').click();
    await page.waitForTimeout(400);
  }
  const tabsBefore = await tabs();
  expect(!tabsBefore.includes("Detail"), `control: no Detail tab before Open details (${tabsBefore.join("/")})`);
  await rightClick(blinding);
  await choose("Open details");
  await page.waitForTimeout(400);
  expect((await page.evaluate(() => globalThis.__sqStore.getState().selection.rowId)) === blinding, "Blinding is selected");
  const heading = await page.getByText(/^Row \d+ — Blinding$/).count();
  const tabsAfter = await tabs();
  expect(tabsAfter.includes("Detail") && heading > 0, `the Row detail panel is open, on Blinding (${tabsAfter.join("/")}, heading ${heading})`);
  await shot("open-details");

  // ── 7. Alt+Shift+→ / ← on Blinding ────────────────────────────────────────────────────────────
  const bp = await at(blinding);
  await page.mouse.click(bp.x, bp.y);
  await frames(3);
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-surface="timeline"]')), "the timeline holds focus");
  const b0 = await task(blinding);
  const past0 = await page.evaluate(() => globalThis.__sqStore.getState().past.length);
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await frames(4);
  const b1 = await task(blinding);
  c = await cells(blinding);
  console.log("after Alt+Shift+→:", JSON.stringify({ b0, b1, c }));
  const nextDay = await page.evaluate((d) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); }, b0.start);
  expect(c.constraint === "startNoEarlierThan" && c.date === nextDay, `Blinding gained Start No Earlier Than ${nextDay} (${c.constraint} ${c.date})`);
  expect(b1.start === nextDay, `and the engine moved it a day (${b0.start} → ${b1.start})`);
  expect((await page.evaluate(() => globalThis.__sqStore.getState().past.length)) === past0 + 1, "one press, one undo step");
  n = await notice();
  console.log("nudge notice:", JSON.stringify(n));
  expect(n && n.undo === 1 && n.tone === "info" && /^Blinding: Start No Earlier Than .* — what follows it moves with it\.$/.test(n.text), `the Undo notice says so (${n?.text})`);
  await shot("nudge-later-notice");
  await page.keyboard.press("Alt+Shift+ArrowLeft");
  await frames(4);
  await page.keyboard.press("Alt+Shift+ArrowLeft");
  await frames(4);
  n = await notice();
  console.log("limit notice:", JSON.stringify(n));
  expect((await task(blinding)).start === b0.start, `back at its logic start (${(await task(blinding)).start})`);
  expect(n && n.tone === "refusal" && /^Can't start before .* — waiting on Excavate\.$/.test(n.text), `the second press earlier is stopped, saying why (${n?.text})`);
  await shot("nudge-limit-notice");
  // Alt+→ alone still PANS — the nudge did not take the pan's chord. Zoomed in until it can scroll.
  for (let i = 0; i < 4; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  await frames(4);
  await page.focus('[data-surface="timeline"]');
  await frames(3);
  expect(await page.evaluate(() => { const el = document.querySelector('[data-surface="timeline"]'); return el.scrollWidth > el.clientWidth + 50; }), "control: the timeline is wider than its pane");
  const scroll0 = await page.evaluate(() => document.querySelector('[data-surface="timeline"]').scrollLeft);
  const before = JSON.stringify(await cells(blinding));
  await page.keyboard.press("Alt+ArrowRight");
  await frames(3);
  const scroll1 = await page.evaluate(() => document.querySelector('[data-surface="timeline"]').scrollLeft);
  expect(scroll1 > scroll0 && JSON.stringify(await cells(blinding)) === before, `Alt+→ panned (${scroll0} → ${scroll1}) and moved nothing`);

  // ── 8. Trace drivers / successors / Clear trace ───────────────────────────────────────────────
  // Step 7 zoomed in and panned; back to the working zoom with the bars on screen.
  for (let i = 0; i < 4; i++) await page.locator('button[aria-label="Zoom out"]:not([data-action])').click();
  await page.evaluate(() => { document.querySelector('[data-surface="timeline"]').scrollLeft = 0; });
  await frames(4);
  const traceOf = () => page.evaluate(() => globalThis.__sqStore.getState().view.trace);
  expect((await traceOf()) === null, "control: no trace yet");
  await rightClick(cure);
  let tl = await items();
  expect(!tl.some((i) => i.label === "Clear trace"), "no Clear trace while nothing is traced");
  expect(tl.some((i) => i.label === "Trace drivers" && !i.disabled) && tl.some((i) => i.label === "Trace successors" && !i.disabled), "both trace items offered on a task");
  await shot("bar-menu-trace-items");
  await choose("Trace drivers");
  await frames(4);
  let tr = await traceOf();
  expect(tr && tr.rowId === cure && tr.direction === "drivers", `Cure's drivers are traced (${JSON.stringify(tr)})`);
  const chip = await page.locator("[data-trace-chip]").first().innerText().catch(() => "");
  expect(/Cure/.test(chip), `the trace chip names Cure (${chip.replace(/\s+/g, " ")})`);
  await shot("trace-drivers-from-bar-menu");
  await rightClick(cure);
  tl = await items();
  console.log("menu while tracing:", JSON.stringify(tl.filter((i) => /trace/i.test(i.label))));
  const on = tl.find((i) => i.label === "✓ Trace drivers");
  expect(on && on.title === "Shown now — choose it again to stop tracing.", `the trace that is on is ticked and says so (${on?.title})`);
  expect(tl.some((i) => i.label === "Clear trace"), "Clear trace appears while a trace is on");
  await shot("bar-menu-while-tracing");
  await choose("Trace successors");
  await frames(4);
  tr = await traceOf();
  expect(tr && tr.rowId === cure && tr.direction === "successors", `switched to Cure's successors (${JSON.stringify(tr)})`);
  await rightClick(blinding);
  await choose("Clear trace");
  await frames(4);
  expect((await traceOf()) === null, "Clear trace cleared it — from another bar's menu too");
  await rightClick(await idOf("Substructure"));
  tl = await items();
  const st = tl.find((i) => i.label === "Trace drivers");
  expect(st?.disabled && st.title === "A summary has no logic of its own — trace one of its tasks.", `summary: trace greyed with the reason (${st?.title})`);
  await page.keyboard.press("Escape");

  // ── 9. The menu bar: the chord's surface, and a refusal said once ─────────────────────────────
  await page.mouse.move(800, 980);
  const titles = await page.locator("[data-menu-title]").allInnerTexts();
  await page.locator(`[data-menu-title="${titles.indexOf("Schedule")}"]`).click();
  const later = await page.locator('[role="menu"][aria-label="Schedule"] [role="menuitem"]', { hasText: "Move a day later" }).first().innerText();
  const indentShown = await page.locator('[role="menu"][aria-label="Schedule"] [role="menuitem"]', { hasText: "Move a day earlier" }).first().innerText();
  console.log("menu labels:", JSON.stringify([later, indentShown]));
  expect(/Alt\+Shift\+→ \(Gantt\)/.test(later.replace(/\s+/g, " ")), `Move a day later says where its key works (${later.replace(/\s+/g, " ")})`);
  await shot("schedule-menu-nudge-labels");
  await page.keyboard.press("Escape");
  await page.evaluate((i) => { const s2 = globalThis.__sqStore.getState(); s2.select(i, s2.sheet.columns[0].id); }, blinding);
  const shownNotices = [];
  await page.exposeFunction("__probeNotice", (t) => shownNotices.push(t)).catch(() => {});
  await page.evaluate(() => globalThis.__sqNotice.subscribe((s2) => s2.notice && globalThis.__probeNotice(s2.notice.text)));
  await menu(page, "Schedule", "Move a day earlier");
  await page.waitForTimeout(400);
  const panel = await resultText(page);
  console.log("refusal said:", JSON.stringify({ notices: shownNotices, panel }));
  expect(shownNotices.length === 1 && /^Can't start before .* — waiting on Excavate\.$/.test(shownNotices[0]), `the notice says the refusal once (${shownNotices.join(" | ")})`);
  expect(panel === null, `and no result panel says it again (${panel})`);
  await shot("menu-nudge-refusal-once");
  // Control: the result-panel reader DOES see a panel when a menu item puts one up.
  await menu(page, "Schedule", "Mark complete");
  await page.waitForTimeout(400);
  const control = await resultText(page);
  expect(!!control && /complete/i.test(control), `control: a menu result panel is visible to the reader (${control?.replace(/\s+/g, " ").slice(0, 60)})`);

  const prompts = dialogs.filter((d) => d.startsWith("prompt"));
  expect(dialogs.length === prompts.length && prompts.length === 2, `only the two prompts asked for (${dialogs.join(" | ")})`);

  // ── 10. The styling rows (2026-10-06) ───────────────────────────────────────────────────
  // "No rule styles this bar" is a plain caption, not a greyed item; Revert to rule only with an override.
  await tidy(page);
  const captions = () => page.locator('[role="menu"] [data-menu-caption]').evaluateAll((els) => els.map((e) => ({ text: e.textContent, role: e.getAttribute("role"), disabled: e.getAttribute("aria-disabled") })));
  const overrideOf = (id) => page.evaluate((i) => globalThis.__sqStore.getState().sheet.barOverrides[i] ?? null, id);
  expect((await overrideOf(blinding)) === null, "control: Blinding has no override yet");
  await rightClick(blinding);
  let caps = await captions();
  let sl = await items();
  console.log("styling rows, no override:", JSON.stringify({ caps, items: sl.slice(-3).map((i) => i.label) }));
  expect(caps.length === 1 && caps[0].text === "No rule styles this bar" && caps[0].role === "presentation" && caps[0].disabled === null,
    `"No rule styles this bar" is a caption, not an item (${JSON.stringify(caps)})`);
  expect(!sl.some((i) => i.label === "No rule styles this bar"), "and it is not among the menu items");
  expect(!sl.some((i) => i.label === "Revert to rule"), "Revert to rule is left out with no override to revert");
  expect(sl.some((i) => i.label === "Override just this bar…" && !i.disabled), "control: Override just this bar… is offered");
  // Pressing the caption does nothing and leaves the menu open.
  await page.locator('[role="menu"] [data-menu-caption]').dispatchEvent("pointerdown");
  await frames(2);
  expect((await page.locator('[role="menu"]').count()) === 1 && (await overrideOf(blinding)) === null, "pressing the caption runs nothing and keeps the menu open");
  await shot("bar-menu-styling-caption");
  await choose("Override just this bar…");
  await frames(3);
  expect((await overrideOf(blinding)) !== null, "Override just this bar… gave Blinding an override");
  await tidy(page);
  await rightClick(blinding);
  caps = await captions();
  sl = await items();
  console.log("styling rows, override:", JSON.stringify({ caps, items: sl.slice(-3).map((i) => i.label) }));
  const revert = sl.find((i) => i.label === "Revert to rule");
  expect(revert && !revert.disabled, `Revert to rule is shown and live with an override (${JSON.stringify(revert)})`);
  expect(caps.length === 1 && caps[0].text === "Styled by: a manual override", `the override is stated as a caption (${JSON.stringify(caps)})`);
  await shot("bar-menu-styling-revert");
  await choose("Revert to rule");
  await frames(3);
  expect((await overrideOf(blinding)) === null, "Revert to rule dropped the override");
  await rightClick(blinding);
  expect(!(await items()).some((i) => i.label === "Revert to rule"), "and Revert to rule is gone again");
  await page.keyboard.press("Escape");
};
