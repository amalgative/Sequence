/**
 * PROBE — Work offline, sync later (§15.4, 0.6.6).
 *
 *   PORT=1466 npx vite --port 1466 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/offline-sync.steps.mjs --port 1466 --shots /tmp/offline-sync
 *   lsof -ti:1466 -sTCP:LISTEN | xargs -r kill
 *
 * No server: the room is a fake socket installed in the page and handed to `__sqCollab.connect` as its
 * `connect` — it welcomes, answers `ping` with `pong`, and can be taken DOWN (every dial fails), made to
 * REFUSE cells for one column (`column-deleted`), and made to replay a colleague's edit on reconnect.
 * The outbox persistence is the REAL one — the browser's local storage.
 *
 *   1. Connect; the status bar says nothing (a healthy session is quiet).
 *   2. The room goes down. Edit two cells. The status bar: "Offline — 2 changes not yet sent", with
 *      Send now; its tooltip lists the two; the outbox is in local storage.
 *   3. RESTART: reload the page, open the schedule as last saved (WITHOUT the two edits), connect while
 *      the room is still down. The two edits are back on screen and still counted.
 *   4. The room comes back, refusing the second edit's column and replaying Kim's edit of the first cell
 *      made meanwhile. Tools ▸ Offline changes ▸ Send now. Status: "All changes sent"; the banner lists
 *      the refused change (in words, with its value) and Kim's replaced value with Keep theirs / Keep mine.
 *   5. Show them, Keep theirs → the cell shows Kim's value. Tools ▸ Offline changes ▸ Changes not yet sent….
 *
 * ⚠ `__sqStore` and `__sqCollab` are the app's own instances. Never import a store module here.
 * LOOK AT THE SHOTS.
 */
import { openWorkedExample, menu, resultText, tidy } from "./sweep-lib.mjs";

const ROOM_JS = () => {
  const room = (globalThis.__room = { sockets: [], down: false, refuse: null, replay: null, log: [] });
  globalThis.__roomConnect = () => {
    const s = { onopen: null, onclose: null, onerror: null, onmessage: null };
    const reply = (f) => setTimeout(() => s.onmessage?.({ data: JSON.stringify(f) }), 5);
    s.close = () => setTimeout(() => s.onclose?.(), 0);
    s.send = (d) => {
      const f = JSON.parse(d);
      room.log.push(f.t);
      if (f.t === "hello") {
        if (f.since !== undefined) {
          reply({ t: "op", ops: [], from: "server", clock: 2 });
          if (room.replay) reply({ t: "sheetOp", ops: [room.replay], from: "server", clock: 3 });
        } else {
          reply({
            t: "welcome",
            clientId: "ME",
            snapshot: { room: "project:probe", clock: 1, sheet: { [f.room === "project:probe" ? globalThis.__sqStore.getState().sheet.id : "x"]: { rows: [], cells: room.replay ? [room.replay] : [], derivedColumnIds: [] } } },
            members: [{ clientId: "PEER", presence: { name: "Kim", color: "#3a7" } }],
            clock: 1,
          });
        }
      }
      if (f.t === "ping") reply({ t: "pong" });
      if (f.t === "sheetOp" && room.refuse) {
        const refused = f.ops.filter((o) => o.kind === "cell" && o.columnId === room.refuse).map((op) => ({ op, reason: "column-deleted" }));
        if (refused.length) reply({ t: "sheetRefused", refused });
      }
    };
    room.sockets.push(s);
    // ⚠ Down: the dial fails, as a real WebSocket does with no network — a close and no open.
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

export default async ({ page, shot, expect }) => {
  // ⚠ The schedule is dirty by step 3, so the reload raises the unsaved-work `beforeunload` — accepted,
  // because the reload IS the restart being simulated. Anything else is dismissed.
  page.on("dialog", (d) => (d.type() === "beforeunload" ? d.accept() : d.dismiss()));
  await openWorkedExample(page);
  const syncText = () => page.evaluate(() => document.querySelector("[data-sync-status]")?.textContent ?? null);
  const status = () => page.evaluate(() => globalThis.__sqCollab.getState().status);
  const wait = (ms) => page.waitForTimeout(ms);

  // The schedule as "saved": a fixed id so a restart finds the same queue.
  const saved = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    st.setSheet({ ...st.sheet, id: "sht_probe_offline" });
    localStorage.clear();
    return JSON.stringify(globalThis.__sqStore.getState().sheet);
  });
  await page.evaluate(ROOM_JS);
  await page.evaluate(CONNECT_JS);
  await wait(300);
  expect((await status()) === "live", `1: connected (${await status()})`);
  expect((await syncText()) === null, `1: a healthy session says nothing (${await syncText()})`);
  await shot("1-connected");

  // 2 — the room goes down; edit offline.
  const cells = await page.evaluate(() => {
    globalThis.__room.down = true;
    globalThis.__room.sockets.at(-1).onclose?.();
    const st = globalThis.__sqStore.getState();
    const name = st.sheet.columns[0].id;
    const notes = st.sheet.columns.find((c) => !c.system && c.type === "text" && c.id !== name) ?? st.sheet.columns[0];
    const r1 = st.sheet.rows[1].id;
    const r2 = st.sheet.rows[2].id;
    st.setCell(r1, name, "Excavate — offline");
    globalThis.__sqStore.getState().setCell(r2, name, "Blinding — offline");
    return { name, notes: notes.id, r1, r2 };
  });
  await wait(200);
  expect((await status()) !== "live", "2: offline");
  expect((await syncText())?.startsWith("Offline — 2 changes not yet sent"), `2: status says offline and 2 (${await syncText()})`);
  const onDisk = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith("amalgative-collab-outbox-"));
    return k ? JSON.parse(localStorage.getItem(k)).entries.length : -1;
  });
  expect(onDisk === 2, `2: the outbox is on disk (${onDisk})`);
  await shot("2-offline-status");
  await page.locator("[data-sync-status] span[style*='help']").first().hover();
  await wait(400);
  await shot("2b-offline-tooltip");

  // 3 — restart: reload, open the schedule as last saved, connect while still down.
  await page.reload();
  await openWorkedExample(page);
  await page.evaluate((json) => globalThis.__sqStore.getState().setSheet(JSON.parse(json)), saved);
  const before = await page.evaluate((c) => globalThis.__sqStore.getState().sheet.rows.find((r) => r.id === c.r1).cells[c.name], cells);
  expect(before !== "Excavate — offline", `3: control — the saved schedule lacks the edit (${before})`);
  await page.evaluate(ROOM_JS);
  // The room, when it comes back, refuses the second edit — a colleague deleted what it was written to.
  await page.evaluate((c) => {
    const connect = globalThis.__roomConnect;
    globalThis.__roomConnect = (u) => {
      const s = connect(u);
      const send = s.send;
      s.send = (d) => {
        const f = JSON.parse(d);
        if (f.t === "sheetOp") {
          const refused = f.ops.filter((o) => o.kind === "cell" && o.rowId === c.r2).map((op) => ({ op, reason: "column-deleted" }));
          if (refused.length) setTimeout(() => s.onmessage?.({ data: JSON.stringify({ t: "sheetRefused", refused }) }), 5);
        }
        send(d);
      };
      return s;
    };
    globalThis.__room.down = true;
  }, cells);
  await page.evaluate(CONNECT_JS);
  await wait(300);
  const restored = await page.evaluate((c) => globalThis.__sqStore.getState().sheet.rows.find((r) => r.id === c.r1).cells[c.name], cells);
  expect(restored === "Excavate — offline", `3: the restored edit is back on screen (${restored})`);
  expect((await syncText())?.startsWith("Offline — 2 changes not yet sent"), `3: still counted after the restart (${await syncText()})`);
  await shot("3-after-restart");

  // 4 — the room returns: Kim changed the first cell meanwhile, and Blinding's row is refused.
  await page.evaluate((c) => {
    const st = globalThis.__sqCollab.getState();
    const mine = st.outbox.find((e) => e.op.kind === "cell" && e.op.rowId === c.r1).op;
    // Same stamp as this person's, but "kim…" loses the tie to "probe…": theirs is kept, Kim's is news.
    globalThis.__room.replay = { kind: "cell", sheetId: mine.sheetId, rowId: c.r1, columnId: c.name, value: "Excavate (Kim)", ts: mine.ts, author: "kim@example.com#k" };
    globalThis.__room.down = false;
  }, cells);
  await menu(page, "Tools", "Offline changes", "Send now");
  await wait(600);
  expect((await status()) === "live", `4: back online (${await status()})`);
  expect((await syncText()) === "All changes sent", `4: "All changes sent" (${await syncText()})`);
  const banner = await page.evaluate(() => document.querySelector("[data-refused-changes]")?.innerText ?? null);
  expect(!!banner && /refused 1 of your changes/.test(banner), `4: the refusal is listed (${banner})`);
  const notice = await page.evaluate(() => document.querySelector("[data-offline-overwrite]")?.innerText ?? null);
  expect(!!notice && /kim@example\.com/.test(notice) && /Excavate \(Kim\)/.test(notice), `4: Kim's replaced value is surfaced (${notice})`);
  await shot("4-back-online-banner");

  // 5 — the list, Keep theirs, and the menu's own listing.
  await page.getByRole("button", { name: "Show them" }).click();
  await wait(200);
  await shot("5a-refused-list");
  await page.locator("[data-offline-overwrite]").getByRole("button", { name: "Keep theirs" }).click();
  await wait(200);
  const now = await page.evaluate((c) => globalThis.__sqStore.getState().sheet.rows.find((r) => r.id === c.r1).cells[c.name], cells);
  expect(now === "Excavate (Kim)", `5: Keep theirs put Kim's value back (${now})`);
  await shot("5b-kept-theirs");
  await menu(page, "Tools", "Offline changes", "Changes not yet sent…");
  await wait(400);
  const listed = await resultText(page);
  expect(!!listed && /Refused:/.test(listed), `5: Changes not yet sent… lists the refused change (${listed})`);
  await shot("5c-pending-changes-result");
  await tidy(page);
  await page.evaluate(() => globalThis.__sqCollab.getState().disconnect());
};
