/**
 * PROBE — Share and discuss scenarios (0.6.6, wire 1.4.0).
 *
 *   PORT=1467 npx vite --port 1467 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/share-scenarios.steps.mjs --port 1467 --shots /tmp/share-scenarios
 *   lsof -ti:1467 -sTCP:LISTEN | xargs -r kill
 *
 * No server: the room is a fake socket installed in the page and handed to `__sqCollab.connect` as its
 * `connect` (`offline-sync.steps.mjs`'s). It welcomes, answers `ping` with `pong`, LOGS every frame this
 * client sends, can be taken DOWN, and can play a colleague, Kim, sharing a scenario and commenting.
 *
 *   1. Fork "Recovery" (Strip formwork 2d → 6d inside it). Connect. The Scenarios panel's row has Share.
 *   2. Share → the room receives the scenario as `scenario` ops, row parts then the header, EACH in a
 *      frame of its own; the row says "shared with the room"; the live region says so.
 *   3. Kim shares "Kim's resequence" → it is listed under SHARED WITH THE ROOM, "shared by Kim", and is
 *      NOT in this file's scenarios.
 *   4. Compare scenarios… lists it ("shared by Kim"); Show on the Gantt draws its ghost bars.
 *   5. Look at → the banner says whose and read-only; an edit is refused and said; Return to live.
 *   6. Open it in the panel: its conversation. Post a comment → a `commentOp` on `scenario:<id>`. Kim
 *      replies → it shows.
 *   7. Adopt it (Compare ▸ Adopt this scenario… ▸ Adopt) → the room receives ordinary cell ops, and the
 *      scenario's conversation records "Adopted it into the live schedule."
 *   8. The room goes down; edit the shared "Recovery" → the status bar counts it as not yet sent; the
 *      room comes back → the scenario part and header are sent.
 *   9. Unshare "Recovery" → the room receives the header's null first. Kim unshares hers → it goes.
 *  10. Kim shares a second plan; comments on one task's live thread (1) and its scenario thread (2).
 *      The grid's gutter badge says 1 on the live schedule and 2 while Kim's plan is open to look at.
 *  11. Focus on the banner's Return button; Kim unshares → focus lands on the grid, not <body>, and the
 *      polite region says "Kim unshared “Kim's second plan”, …".
 *  12. Share "Recovery" again; the room refuses it `not-sharer` and Kim's scenario with the SAME id
 *      arrives → the refusal says why and offers Share as a copy, the panel says so beside it and its
 *      button reads Share as a copy. The refusal's button shares "Recovery (copy)" under a new id.
 *
 * ⚠ `__sqStore`, `__sqCollab`, `__sqComments` are the app's own instances. Never import a store module.
 * LOOK AT THE SHOTS.
 */
import { openWorkedExample, collectErrors, menu, tidy } from "./sweep-lib.mjs";

const ROOM_JS = () => {
  const room = (globalThis.__room = { sockets: [], down: false, log: [] });
  globalThis.__roomConnect = () => {
    const s = { onopen: null, onclose: null, onerror: null, onmessage: null };
    const reply = (f) => setTimeout(() => s.onmessage?.({ data: JSON.stringify(f) }), 5);
    s.close = () => setTimeout(() => s.onclose?.(), 0);
    s.send = (d) => {
      const f = JSON.parse(d);
      room.log.push(f);
      if (f.t === "hello") {
        if (f.since !== undefined) reply({ t: "op", ops: [], from: "server", clock: 2 });
        else
          reply({
            t: "welcome",
            clientId: "ME",
            snapshot: { room: "project:probe", clock: 1, sheet: { [globalThis.__sqStore.getState().sheet.id]: { rows: [], cells: [], derivedColumnIds: [] } } },
            members: [{ clientId: "PEER", presence: { name: "Kim", color: "#3a7" } }],
            clock: 1,
          });
      }
      if (f.t === "ping") reply({ t: "pong" });
    };
    s.deliver = reply;
    room.sockets.push(s);
    setTimeout(() => (room.down ? s.onclose?.() : s.onopen?.()), 10);
    return s;
  };
};

const CONNECT_JS = () =>
  globalThis.__sqCollab.getState().connect({
    store: globalThis.__sqStore,
    url: "ws://probe.invalid",
    room: "project:probe",
    sheetId: String(globalThis.__sqStore.getState().sheet.id),
    token: "",
    author: "probe@example.com#p1",
    clientId: "ME",
    identity: "probe@example.com",
    name: "Probe",
    color: "#36c",
    connect: globalThis.__roomConnect,
  });

/** Kim's scenario as the two ops it travels as (one row part, then the header), and her ts. */
const KIM_SHARES_JS = ({ ts, id = "scn_kimsresequence0000000001", title = "Kim's resequence" }) => {
  const st = globalThis.__sqStore.getState();
  const live = st.scenarioEdit ? { ...st.sheet, ...st.scenarioEdit.live } : st.sheet;
  const name = live.columns[0].id;
  const dur = live.columns.find((c) => c.system === "duration").id;
  const rows = JSON.parse(JSON.stringify(live.rows)).map((r) => (r.cells[name] === "Strip formwork" ? { ...r, cells: { ...r.cells, [dur]: "9d" } } : r));
  const rev = `kimrev${ts}`;
  const header = {
    v: 1,
    name: title,
    note: "",
    createdAt: "2026-10-20T09:00:00Z",
    createdBy: "",
    sharedBy: "kim@example.com",
    sharedByName: "Kim",
    sharedAt: Date.now(),
    columns: live.columns,
    schedule: live.schedule,
    recurrences: {},
    parts: [rev],
  };
  const ops = [
    { kind: "scenario", sheetId: String(live.id), scenarioId: id, part: 1, value: { rev, rows }, ts, author: "kim@example.com#k" },
    { kind: "scenario", sheetId: String(live.id), scenarioId: id, part: 0, value: header, ts: ts + 1, author: "kim@example.com#k" },
  ];
  globalThis.__room.sockets.at(-1).deliver({ t: "sheetOp", ops, from: "PEER", clock: ts + 1 });
  return id;
};

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  page.on("dialog", (d) => (d.type() === "beforeunload" ? d.accept() : d.dismiss()));
  // A comment needs an author — set an identity the way a saved setting arrives, then reload
  // (`gantt-bar-menu.steps.mjs`'s way: there is no settings handle on the page).
  await page.waitForLoadState("domcontentloaded");
  await page.evaluate(() => {
    const k = "amalgative-settings";
    const cur = JSON.parse(localStorage.getItem(k) || "{}");
    localStorage.setItem(k, JSON.stringify({ ...cur, collab: { ...(cur.collab || {}), identity: "probe@example.com" } }));
  });
  await page.reload();
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await openWorkedExample(page);
  const wait = (ms) => page.waitForTimeout(ms);
  const sent = () => page.evaluate(() => globalThis.__room.log);
  const st = () =>
    page.evaluate(() => {
      const s = globalThis.__sqStore.getState();
      return {
        shares: Object.keys(s.scenarioShares),
        room: s.sharedScenarios.map((r) => ({ id: r.scenario.id, by: r.sharedByName, mine: r.mine })),
        own: s.sheet.scenarios.map((x) => x.id),
        editing: s.scenarioEdit?.scenarioId ?? null,
        readOnly: s.scenarioEdit?.readOnly === true,
      };
    });

  // 1 — fork "Recovery" and make it differ; then join the room.
  const scn = await page.evaluate(() => {
    const st0 = globalThis.__sqStore.getState();
    st0.setSheet({ ...st0.sheet, id: "sht_probe_share" });
    for (const k of Object.keys(localStorage)) if (k.startsWith("amalgative-collab-outbox-")) localStorage.removeItem(k);
    const created = globalThis.__sqStore.getState().forkScenario("Recovery", new Date().toISOString());
    const s = globalThis.__sqStore.getState();
    s.editScenario(created.id);
    const s2 = globalThis.__sqStore.getState();
    const name = s2.sheet.columns[0].id;
    const dur = s2.sheet.columns.find((c) => c.system === "duration").id;
    const strip = s2.sheet.rows.find((r) => r.cells[name] === "Strip formwork");
    s2.setCell(strip.id, dur, "6d");
    globalThis.__sqStore.getState().stopEditingScenario();
    return created.id;
  });
  await page.evaluate(ROOM_JS);
  await page.evaluate(CONNECT_JS);
  await wait(300);
  expect((await page.evaluate(() => globalThis.__sqCollab.getState().status)) === "live", "1: connected");
  await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="scenarios"]').click();
  await wait(300);
  const shareBtn = page.locator(`[data-scenario-share="${scn}"]`);
  expect((await shareBtn.count()) === 1 && (await shareBtn.innerText()) === "Share", "1: the scenario's row offers Share");
  await shot("1-panel-share-button");

  // 2 — Share.
  const mark = (await sent()).length;
  await shareBtn.click();
  await wait(700);
  const frames = (await sent()).slice(mark).filter((f) => f.t === "sheetOp" && f.ops.some((o) => o.kind === "scenario"));
  expect(frames.length >= 2, `2: scenario frames sent (${frames.length})`);
  expect(frames.every((f) => f.ops.length === 1), "2: each scenario op in a frame of its own");
  expect(frames.at(-1)?.ops[0].part === 0 && frames.at(-1)?.ops[0].value.sharedBy === "probe@example.com", "2: the header last, saying who shared it");
  expect((await page.locator(`[data-scenario-shared-badge="${scn}"]`).count()) === 1, "2: the row says shared with the room");
  const said = await page.locator("[data-scenario-share-said]").innerText();
  expect(/shared with the room/.test(said), `2: the live region says so (${said})`);
  expect((await shareBtn.innerText()) === "Unshare" && (await shareBtn.getAttribute("aria-label")) === "Unshare Recovery — stop sharing it with the room", "2: the same button now Unshare, its name saying so (and starting with its words)");
  const kept = await page.evaluate(() => document.activeElement?.getAttribute("data-scenario-share") ?? document.activeElement?.tagName);
  expect(kept === scn, `2: focus stayed on it (${kept})`);
  await shot("2-shared");

  // 3 — Kim shares hers.
  const kim = await page.evaluate(KIM_SHARES_JS, { ts: 50 });
  await wait(300);
  const s3 = await st();
  expect(s3.room.some((r) => r.id === kim && r.by === "Kim" && !r.mine), "3: Kim's scenario is held from the room");
  expect(!s3.own.includes(kim), "3: and is NOT in this file's scenarios");
  const by = await page.locator(`[data-scenario-shared-by="${kim}"]`).innerText().catch(() => "");
  expect(/shared by Kim/.test(by), `3: listed as shared by Kim (${by})`);
  await shot("3-kims-scenario-listed");

  // 4 — Compare, and ghost bars.
  await page.getByRole("button", { name: "Compare scenarios…" }).click();
  await wait(600);
  const cmpText = await page.locator("[data-scenario-compare]").innerText();
  expect(/Kim's resequence/.test(cmpText), "4: Compare shows Kim's scenario");
  await shot("4a-compare");
  await page.evaluate((id) => globalThis.__sqStore.getState().setCompareScenario(id), kim);
  await tidy(page);
  await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="scenarios"]').click();
  await wait(500);
  const status = await page.evaluate(() => document.querySelector("[data-compare-scenario], [data-ghost-scenario]")?.textContent ?? document.body.innerText.match(/Kim's resequence[^\n]*/)?.[0] ?? "");
  expect(/Kim's resequence/.test(status), `4: the ghost bars are Kim's (${status})`);
  await shot("4b-ghost-bars");
  await page.evaluate(() => globalThis.__sqStore.getState().setCompareScenario(null));

  // 5 — Look at it: read-only.
  await page.locator(`[data-scenario-view="${kim}"]`).click();
  await wait(500);
  const s5 = await st();
  expect(s5.editing === kim && s5.readOnly, "5: open to look at, read-only");
  const banner = await page.locator("[data-scenario-read-only]").innerText().catch(() => "");
  expect(/Looking at shared scenario “Kim's resequence”/.test(banner) && /Shared by Kim/.test(banner), `5: the banner says whose (${banner})`);
  const focused = await page.evaluate(() => document.activeElement?.getAttribute("data-scenario-return") ?? document.activeElement?.tagName);
  expect(focused === kim, `5: focus followed to Return to live (${focused})`);
  const refused = await page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    const before = s.sheet;
    s.setCell(s.sheet.rows[1].id, s.sheet.columns[0].id, "typed into Kim's");
    return { same: globalThis.__sqStore.getState().sheet === before, notice: globalThis.__sqNotice?.getState().notice?.text ?? "" };
  });
  expect(refused.same, "5: the edit was refused");
  expect(/Kim's, shared with the room to look at/.test(refused.notice), `5: and said (${refused.notice})`);
  await shot("5-looking-read-only");
  await page.locator(`[data-scenario-return="${kim}"]`).first().click();
  await wait(400);
  expect((await st()).editing === null, "5: back on the live schedule");

  // 6 — discuss it.
  await page.locator(`[data-room-scenario="${kim}"] button[aria-expanded]`).click();
  await wait(400);
  const convo = page.locator(`[data-scenario-conversation="${kim}"]`);
  expect((await convo.count()) === 1, "6: its conversation is shown");
  const identity = "probe@example.com";
  const markC = (await sent()).length;
  // Through the panel's own box, as a person posts.
  await convo.getByRole("textbox", { name: "Comment on scenario Kim's resequence" }).fill("Does this keep the pour on the 14th? @kim@example.com");
  await convo.getByRole("button", { name: "Post" }).click();
  await wait(400);
  const posts = (await sent()).slice(markC).filter((f) => f.t === "commentOp").flatMap((f) => f.ops);
  expect(posts.some((o) => o.kind === "post" && o.rowId === `scenario:${kim}`), `6: the comment went to the room on the scenario's thread (${JSON.stringify(posts.map((o) => o.rowId))})`);
  await page.evaluate((id) =>
    globalThis.__room.sockets.at(-1).deliver({
      t: "commentOp",
      ops: [{ kind: "post", commentId: "cmt_kimreply000000000000001", stamp: { ts: 90, author: "kim@example.com#k" }, rowId: `scenario:${id}`, parentId: null, author: "kim@example.com", at: Date.now(), body: "Yes — and it frees the crane a week early." }],
      from: "PEER",
      clock: 90,
    }), kim);
  await wait(300);
  expect(/frees the crane a week early/.test(await convo.innerText()), "6: Kim's reply shows in the conversation");
  await shot("6-conversation");

  // 7 — adopt it, through Compare's confirmation.
  const markA = (await sent()).length;
  await page.evaluate((id) => globalThis.__sqScenarioCompare.getState().show(["current", id]), kim);
  await wait(600);
  await page.locator("[data-scenario-compare]").getByRole("button", { name: "Adopt this scenario…" }).first().click();
  await wait(400);
  await shot("7a-adopt-confirm");
  await page.locator("[data-adopt-confirm]").getByRole("button", { name: /^Adopt/ }).first().click();
  await wait(700);
  const after = (await sent()).slice(markA);
  const cells = after.filter((f) => f.t === "sheetOp").flatMap((f) => f.ops).filter((o) => o.kind === "cell");
  expect(cells.some((o) => o.value === "9d"), `7: the adoption reached the room as cell edits (${cells.length})`);
  const record = await page.evaluate((id) => globalThis.__sqComments.getState().comments.find((c) => c.rowId === `scenario:${id}` && /Adopted it/.test(c.body)) ?? null, kim);
  expect(!!record && record.author === identity, `7: the conversation records who adopted it (${JSON.stringify(record)})`);
  expect(after.some((f) => f.t === "commentOp" && f.ops.some((o) => o.kind === "post" && /Adopted it/.test(o.body))), "7: and that record went to the room");
  await shot("7b-adopted");
  await tidy(page);
  await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="scenarios"]').click();
  await wait(300);

  // 8 — offline: edit the shared scenario while the room is down.
  await page.evaluate(() => {
    globalThis.__room.down = true;
    globalThis.__room.sockets.at(-1).onclose?.();
  });
  await wait(200);
  await page.evaluate((id) => {
    const s = globalThis.__sqStore.getState();
    s.editScenario(id);
    const s2 = globalThis.__sqStore.getState();
    const name = s2.sheet.columns[0].id;
    const dur = s2.sheet.columns.find((c) => c.system === "duration").id;
    const pour = s2.sheet.rows.find((r) => r.cells[name] === "Pour slab") ?? s2.sheet.rows[3];
    s2.setCell(pour.id, dur, "4d");
    globalThis.__sqStore.getState().stopEditingScenario();
  }, scn);
  await wait(600);
  const waiting = await page.evaluate(() => globalThis.__sqCollab.getState().outbox.filter((e) => e.op.kind === "scenario").length);
  expect(waiting >= 2, `8: the scenario's part and header wait in the outbox (${waiting})`);
  const syncWords = await page.evaluate(() => document.querySelector("[data-sync-status]")?.textContent ?? "");
  expect(/not yet sent/.test(syncWords), `8: the status bar counts them (${syncWords})`);
  await shot("8a-offline-edit-waiting");
  const markO = (await sent()).length;
  await page.evaluate(() => (globalThis.__room.down = false));
  await menu(page, "Tools", "Offline changes", "Send now");
  await wait(900);
  const replay = (await sent()).slice(markO).filter((f) => f.t === "sheetOp").flatMap((f) => f.ops).filter((o) => o.kind === "scenario");
  expect(replay.some((o) => o.part === 0), `8: sent when the room came back (${replay.length})`);
  await shot("8b-back-online");

  // 9 — unshare mine; Kim unshares hers.
  const markU = (await sent()).length;
  await page.locator(`[data-scenario-share="${scn}"]`).click();
  await wait(600);
  const un = (await sent()).slice(markU).filter((f) => f.t === "sheetOp").flatMap((f) => f.ops).filter((o) => o.kind === "scenario");
  expect(un[0]?.part === 0 && un[0]?.value === null, `9: the header's null first (${JSON.stringify(un.map((o) => [o.part, o.value === null]))})`);
  await page.evaluate((id) =>
    globalThis.__room.sockets.at(-1).deliver({
      t: "sheetOp",
      ops: [{ kind: "scenario", sheetId: "sht_probe_share", scenarioId: id, part: 0, value: null, ts: 900, author: "kim@example.com#k" }],
      from: "PEER",
      clock: 900,
    }), kim);
  await wait(400);
  expect((await page.locator(`[data-room-scenario="${kim}"]`).count()) === 0, "9: Kim's scenario has gone from the panel");
  await shot("9-unshared");

  // 10 — the grid's comment counts while Kim's scenario is open to look at are ITS tasks' threads.
  const kim2 = await page.evaluate(KIM_SHARES_JS, { ts: 1000, id: "scn_kimssecondplan0000000001", title: "Kim's second plan" });
  await wait(300);
  const counted = await page.evaluate((id) => {
    const s = globalThis.__sqStore.getState();
    const row = s.sheet.rows[1].id;
    const add = (rowId, body) => globalThis.__sqComments.getState().add({ rowId, author: "probe@example.com", body, at: Date.now(), sheetId: null });
    add(row, "on the live task");
    add(`scenario:${id}:${row}`, "on Kim's task, one");
    add(`scenario:${id}:${row}`, "on Kim's task, two");
    return row;
  }, kim2);
  await wait(300);
  const badges = () => page.evaluate(() => [...document.querySelectorAll('.grid-root span[title*="on this row"]')].map((e) => e.textContent));
  const liveBadges = await badges();
  expect(liveBadges.includes("1") && !liveBadges.includes("2"), `10: on the live schedule the row's badge counts the live task's 1 (${liveBadges})`);
  await page.locator(`[data-scenario-view="${kim2}"]`).click();
  await wait(500);
  const lookBadges = await badges();
  expect(lookBadges.includes("2") && !lookBadges.includes("1"), `10: looking at Kim's, the badge counts ITS task's 2 (${lookBadges}, row ${counted})`);
  await shot("10-grid-counts-scenario-thread");

  // 11 — Kim unshares it while focus is on its banner: focus lands on the grid, and it is said politely.
  const bannerReturn = page.locator("[data-scenario-read-only] button", { hasText: "Return to the live schedule" });
  await bannerReturn.focus();
  expect((await page.evaluate(() => document.activeElement?.textContent)) === "Return to the live schedule", "11: the control: focus is on the banner");
  await page.evaluate((id) =>
    globalThis.__room.sockets.at(-1).deliver({
      t: "sheetOp",
      ops: [{ kind: "scenario", sheetId: "sht_probe_share", scenarioId: id, part: 0, value: null, ts: 1100, author: "kim@example.com#k" }],
      from: "PEER",
      clock: 1100,
    }), kim2);
  await wait(500);
  expect((await st()).editing === null, "11: it closed");
  const landed = await page.evaluate(() => ({ body: document.activeElement === document.body, grid: !!document.activeElement?.closest?.(".grid-root") }));
  expect(!landed.body && landed.grid, `11: focus rescued to the grid, not lost to <body> (${JSON.stringify(landed)})`);
  // ⚠ Said ONCE (0.6.6 accessibility walk): the notice — a polite live region — says it for an open
  // scenario; the unshare region stays quiet rather than saying it a second time.
  const unsharedSaid = await page.locator("[data-transient-notice-live]").innerText();
  expect(/^“Kim's second plan” is no longer shared — Kim unshared it — so it has closed/.test(unsharedSaid), `11: said politely, naming Kim (${unsharedSaid})`);
  expect((await page.locator("[data-transient-notice-live]").getAttribute("aria-live")) === "polite", "11: a polite region");
  expect((await page.locator("[data-scenario-unshared-said]").innerText()) === "", "11: and not a second time by the unshare region");
  await shot("11-unshared-while-looking");

  // 12 — the same scenario id in two places: my share refused `not-sharer`, Kim's copy arrives; Share as a copy.
  const markR = (await sent()).length;
  await page.locator(`[data-scenario-share="${scn}"]`).click();
  await wait(600);
  const myHeader = (await sent()).slice(markR).filter((f) => f.t === "sheetOp").flatMap((f) => f.ops).find((o) => o.kind === "scenario" && o.part === 0);
  expect(!!myHeader, "12: the control: my share was sent");
  await page.evaluate((op) => globalThis.__room.sockets.at(-1).deliver({ t: "sheetRefused", refused: [{ op, reason: "not-sharer" }] }), myHeader);
  await page.evaluate(KIM_SHARES_JS, { ts: 1200, id: scn, title: "Recovery" });
  await wait(500);
  const refusedBanner = await page.locator("[data-refused-changes]").innerText().catch(() => "");
  expect(/a colleague already shares a scenario with the same id/.test(refusedBanner), `12: the refusal says why (${refusedBanner.slice(0, 200)})`);
  expect((await page.locator(`[data-share-copy-of="${scn}"]`).count()) === 1, "12: and offers Share as a copy");
  const sameIdLine = await page.locator(`[data-scenario-same-id="${scn}"]`).innerText().catch(() => "");
  expect(/^Kim already shares a scenario with the same id as “Recovery”/.test(sameIdLine), `12: the panel says so beside the scenario (${sameIdLine})`);
  expect((await page.locator(`[data-scenario-share="${scn}"]`).innerText()) === "Share as a copy", "12: and its Share button is Share as a copy");
  await shot("12a-same-id");
  const markCopy = (await sent()).length;
  await page.locator(`[data-share-copy-of="${scn}"]`).click();
  await wait(700);
  const copyOps = (await sent()).slice(markCopy).filter((f) => f.t === "sheetOp").flatMap((f) => f.ops).filter((o) => o.kind === "scenario");
  const copyHeader = copyOps.find((o) => o.part === 0 && o.value);
  expect(!!copyHeader && copyHeader.scenarioId !== scn && copyHeader.value.name === "Recovery (copy)", `12: a copy went, under a new id (${copyHeader?.scenarioId})`);
  const s12 = await st();
  expect(!!copyHeader && s12.shares.includes(copyHeader.scenarioId) && !s12.shares.includes(scn) && s12.own.includes(scn), "12: the copy is shared; the original stays, unshared");
  expect((await page.locator(`[data-share-copy-of="${scn}"]`).count()) === 0, "12: offered once");
  await shot("12b-shared-as-copy");

  expect(errors.length === 0, `no console errors (${errors.join(" | ")})`);
  await page.evaluate(() => globalThis.__sqCollab.getState().disconnect());
};
