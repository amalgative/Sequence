/**
 * PROBE — the 0.6.6 accessibility walk: every surface new or changed in 0.6.6, by KEYBOARD, with
 * axe-core over each in the dark AND the light theme. The 0.6.5 re-walk's standard
 * (`a11y-065.steps.mjs`, `spec.md` §3.1).
 *
 *   PORT=1566 npx vite --port 1566 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/a11y-066.steps.mjs --port 1566 --shots /tmp/a11y-066
 *   lsof -ti:1566 -sTCP:LISTEN | xargs -r kill
 *
 * `A11Y066_ONLY=levelling,calendar` runs only those sections (each opens its own Worked example).
 *
 * On the Worked example, keys only from the moment each surface is opened (state that is not under
 * test — people, a room, a colleague — is set up through the app's own `window.__sq*` handles):
 *   levelling  Schedule ▸ Level resources… by F10 and the arrows: focus lands in the review, every
 *              control is reached by Tab and ringed; Space on a move's checkbox and the summary (a
 *              live region there before it speaks) says so; Reject all / Accept all, which disable
 *              THEMSELVES, leave focus on something; Esc → focus back where it came from. The load
 *              chart: its over-capacity periods in words with ▲, the canvas named, Level this person…
 *              by Enter and Esc back onto it; the proposal switch; its ✕ by Enter does not drop focus.
 *              The Gantt's levelling ghost bars are said by the timeline.
 *   calendar   View ▸ Calendar: a task by Tab, ringed, named with its own days off; Alt+Shift+→ and
 *              Alt+Shift+= move and lengthen it — focus stays on it and ONE live region that was there
 *              before says so; the hatch has a legend in words; the person filter by keys.
 *   board      View ▸ Board, swimlanes by person: a card by Tab, ringed; Alt+Shift+→ moves it a lane,
 *              focus follows, and ONE live region says so.
 *   offline    A fake room (`offline-sync.steps.mjs`'s): offline, the status bar's words are a live
 *              region there before it speaks; Send now by Enter; the refused-changes banner and the
 *              Keep theirs / Keep mine notice: announced, every button by keys, and Keep theirs, Clear
 *              — which take themselves away — leave focus on something.
 *   share      Share by Enter (focus kept, said); a colleague's scenario in "Shared with the room";
 *              Look at by Enter → focus on Return to live; the read-only banner; its conversation —
 *              Post by keys leaves focus in the box; the colleague unshares while it is open → said
 *              ONCE (not by the notice and the unshare region both) and focus on the grid. Compare
 *              lists the room's scenario; its ghost bars are named by the timeline.
 *   views      View ▸ Saved views… by keys opens the panel (focus stays on the grid — app-wide for a
 *              panel opened from the menu, left as it is); the rail's icon then Tab reaches its name
 *              field; Enter saves a view with the board's people swimlanes; axe.
 *   spot       Help ▸ Keyboard shortcuts lists the Calendar's and the Board's keys; the command palette
 *              finds Level resources; reduced motion.
 *   Also: Tools ▸ Offline changes ▸ Changes not yet sent… and Schedule ▸ Scenarios ▸ Share a scenario
 *   with the room… by keys.
 *
 * LOOK AT THE SHOTS: rings on the focused control; the hatch and ▲ legible in both themes.
 */
import { openWorkedExample, collectErrors, tidy } from "./sweep-lib.mjs";
import { axe, describe as describeAxe } from "./a11y-lib.mjs";

const settle = (page, ms = 200) => page.waitForTimeout(ms);

/** axe findings known and not this walk's, keyed `rule @ selector fragment` — `a11y-065`'s, with why. */
const KNOWN = {
  "scrollable-region-focusable @ .grid-root > div": "scrolled by the grid's own keys from its focusable container",
};

/** A fake collaboration room (`offline-sync` and `share-scenarios`' sockets, merged). */
const ROOM_JS = () => {
  const room = (globalThis.__room = { sockets: [], down: false, log: [], replay: null, refuseRow: null });
  globalThis.__roomConnect = () => {
    const s = { onopen: null, onclose: null, onerror: null, onmessage: null };
    const reply = (f) => setTimeout(() => s.onmessage?.({ data: JSON.stringify(f) }), 5);
    s.close = () => setTimeout(() => s.onclose?.(), 0);
    s.send = (d) => {
      const f = JSON.parse(d);
      room.log.push(f);
      if (f.t === "hello") {
        if (f.since !== undefined) {
          reply({ t: "op", ops: [], from: "server", clock: 2 });
          if (room.replay) reply({ t: "sheetOp", ops: [room.replay], from: "server", clock: 3 });
        } else
          reply({
            t: "welcome",
            clientId: "ME",
            snapshot: { room: "project:probe", clock: 1, sheet: { [globalThis.__sqStore.getState().sheet.id]: { rows: [], cells: [], derivedColumnIds: [] } } },
            members: [{ clientId: "PEER", presence: { name: "Kim", color: "#3a7" } }],
            clock: 1,
          });
      }
      if (f.t === "ping") reply({ t: "pong" });
      if (f.t === "sheetOp" && room.refuseRow) {
        const refused = f.ops.filter((o) => o.kind === "cell" && o.rowId === room.refuseRow).map((op) => ({ op, reason: "column-deleted" }));
        if (refused.length) reply({ t: "sheetRefused", refused });
      }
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

/** Kim shares a scenario: one row part, then the header (`share-scenarios.steps.mjs`'s). */
const KIM_SHARES_JS = ({ ts, id, title }) => {
  const st = globalThis.__sqStore.getState();
  const live = st.scenarioEdit ? { ...st.sheet, ...st.scenarioEdit.live } : st.sheet;
  const name = live.columns[0].id;
  const dur = live.columns.find((c) => c.system === "duration").id;
  const rows = JSON.parse(JSON.stringify(live.rows)).map((r) => (r.cells[name] === "Strip formwork" ? { ...r, cells: { ...r.cells, [dur]: "9d" } } : r));
  const rev = `kimrev${ts}`;
  const header = {
    v: 1, name: title, note: "", createdAt: "2026-10-20T09:00:00Z", createdBy: "", sharedBy: "kim@example.com", sharedByName: "Kim",
    sharedAt: Date.now(), columns: live.columns, schedule: live.schedule, recurrences: {}, parts: [rev],
  };
  const ops = [
    { kind: "scenario", sheetId: String(live.id), scenarioId: id, part: 1, value: { rev, rows }, ts, author: "kim@example.com#k" },
    { kind: "scenario", sheetId: String(live.id), scenarioId: id, part: 0, value: header, ts: ts + 1, author: "kim@example.com#k" },
  ];
  globalThis.__room.sockets.at(-1).deliver({ t: "sheetOp", ops, from: "PEER", clock: ts + 1 });
  return id;
};

const LIVE = '[aria-live], [role="status"], [role="alert"], [role="log"]';

export default async ({ page, shot, expect }) => {
  const only = (process.env.A11Y066_ONLY ?? "").split(",").filter(Boolean);
  const run = (s) => only.length === 0 || only.includes(s);
  const errors = collectErrors(page);
  page.on("dialog", (d) => (d.type() === "beforeunload" || d.type() === "confirm" ? d.accept() : d.dismiss()).catch(() => {}));
  const frames = (n = 4) =>
    page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

  /** The focused element, described. */
  const here = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return { key: "body", name: "body", ring: false, tag: "body", grid: false, text: "" };
      const cs = getComputedStyle(a);
      const outline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 1;
      const shadow = cs.boxShadow && cs.boxShadow !== "none";
      const by = a.getAttribute("aria-labelledby");
      const name = (a.getAttribute("aria-label") || (by && document.getElementById(by)?.textContent) || a.getAttribute("title") || a.textContent || a.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ").slice(0, 70);
      const path = [];
      for (let n = a; n && n !== document.body; n = n.parentElement) path.unshift([...(n.parentElement?.children ?? [])].indexOf(n));
      return {
        key: path.join("."),
        name,
        text: (a.textContent || "").trim().replace(/\s+/g, " ").slice(0, 70),
        tag: a.tagName.toLowerCase() + (a.getAttribute("role") ? `[${a.getAttribute("role")}]` : "") + (a.getAttribute("type") ? `[${a.getAttribute("type")}]` : ""),
        ring: outline || !!shadow,
        grid: !!a.closest(".grid-root"),
      };
    });
  const notBody = async (label) => {
    const h = await here();
    expect(h.key !== "body", `${label} — focus is not dropped on <body> (on ${h.tag} "${h.name}")`);
    return h;
  };

  const stopsIn = (scope) =>
    page.evaluate((scope) => {
      const root = document.querySelector(scope);
      if (!root) return -1;
      const els = [...root.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]')].filter((el) => {
        if (el.disabled || el.tabIndex < 0 || el.closest("[inert]") || el.getClientRects().length === 0) return false;
        return getComputedStyle(el).visibility !== "hidden";
      });
      const seen = new Set();
      return els.filter((el) => {
        if (!(el instanceof HTMLInputElement) || el.type !== "radio" || !el.name) return true;
        if (seen.has(el.name)) return false;
        seen.add(el.name);
        return true;
      }).length;
    }, scope);

  const noRing = [];
  /**
   * Tab forward from the first control of `scope` and back: every stop reached and ringed. A modal
   * keeps Tab inside; a NON-modal surface may let it go on, and that is not a failure.
   */
  const walk = async (label, scope, { modal = true } = {}) => {
    const n = await stopsIn(scope);
    expect(n > 0, `[${label}] has controls to Tab to (${n})`);
    const seen = new Map();
    let escaped = null;
    for (const shift of [false, true]) {
      if (!modal) {
        // Start inside again — on the FIRST control going forward, the LAST going back: a non-modal
        // surface lets Tab out, and coming back is the person's choice.
        await page.evaluate(
          ([s, back]) => {
            const all = [...(document.querySelector(s)?.querySelectorAll("button:not(:disabled), input:not(:disabled), [tabindex='0'], textarea") ?? [])].filter((e) => e.getClientRects().length);
            (back ? all.at(-1) : all[0])?.focus();
          },
          [scope, shift],
        );
        const h0 = await here();
        seen.set(h0.key, h0);
      }
      for (let i = 0; i < n * 3 + 2; i++) {
        await page.keyboard.press(shift ? "Shift+Tab" : "Tab");
        const h = await here();
        const inside = await page.evaluate((s) => !!document.activeElement?.closest(s), scope);
        if (!inside && !escaped) escaped = `${shift ? "Shift+Tab" : "Tab"} ${i + 1} → ${h.tag} "${h.name}"`;
        if (inside) seen.set(h.key, h);
        if (!inside && !modal) break;
      }
    }
    if (modal) expect(!escaped, `[${label}] Tab and Shift+Tab never leave it${escaped ? ` (left: ${escaped})` : ""}`);
    expect(seen.size >= n, `[${label}] every control is reached by Tab (${seen.size} of ${n})`);
    for (const h of seen.values()) if (!h.ring) noRing.push(`${label}: ${h.tag} "${h.name}"`);
  };

  /** Open a menu item by KEYS: F10, → to the title, ↓ into it, ↓ to the row, → for a submenu, Enter. */
  const menuKeys = async (...labels) => {
    await page.keyboard.press("F10");
    await settle(page, 150);
    for (let i = 0; i < 14; i++) {
      const t = await page.evaluate(() => (document.activeElement?.getAttribute("data-menu-title") !== null ? document.activeElement.textContent.trim() : null));
      if (t === labels[0]) break;
      await page.keyboard.press("ArrowRight");
      await settle(page, 60);
    }
    await page.keyboard.press("ArrowDown");
    await settle(page, 150);
    for (let d = 1; d < labels.length; d++) {
      let found = false;
      for (let i = 0; i < 70; i++) {
        const row = await page.evaluate(() => (document.activeElement?.querySelector("span")?.textContent ?? document.activeElement?.textContent ?? "").trim());
        if (row.startsWith(labels[d])) {
          found = true;
          break;
        }
        await page.keyboard.press("ArrowDown");
        await settle(page, 30);
      }
      if (!found) throw new Error(`no "${labels[d]}" in ${labels.slice(0, d).join(" ▸ ")}`);
      await page.keyboard.press(d < labels.length - 1 ? "ArrowRight" : "Enter");
      await settle(page, 350);
    }
  };

  const toGrid = async (name) => {
    await page.evaluate((name) => {
      const st = globalThis.__sqStore.getState();
      const row = name ? st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === name) : st.sheet.rows[0];
      st.select(row.id, st.sheet.columns[0].id);
      document.querySelector(".grid-root")?.focus();
    }, name ?? null);
    await settle(page);
  };

  // ── live regions: there BEFORE they speak, and ONE of them ────────────────────────────────────
  /** Mark every live region on the page now, so one that arrives later holding its words is told apart. */
  const markLive = () => page.evaluate((sel) => document.querySelectorAll(sel).forEach((el) => el.setAttribute("data-a11y066-pre", "")), LIVE);
  /** The OUTERMOST live regions whose text matches — each with whether it was there before. */
  const spokenBy = (re) =>
    page.evaluate(
      ([src, sel]) => {
        const rx = new RegExp(src);
        return [...document.querySelectorAll(sel)]
          .filter((el) => !el.parentElement?.closest(sel) && el.getAttribute("aria-live") !== "off" && rx.test(el.textContent ?? ""))
          .map((el) => ({ pre: el.hasAttribute("data-a11y066-pre"), how: el.getAttribute("aria-live") || el.getAttribute("role"), text: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 140) }));
      },
      [re.source, LIVE],
    );
  /** Said once, by a region that was waiting for it. */
  const saidOnce = async (label, re) => {
    const s = await spokenBy(re);
    expect(s.length === 1, `${label} — said by exactly ONE live region (${s.length}: ${JSON.stringify(s)})`);
    expect(s.length > 0 && s.every((r) => r.pre), `${label} — by a live region that was there BEFORE it spoke (${JSON.stringify(s)})`);
  };

  // ── axe, both themes ─────────────────────────────────────────────────────────────────────────
  const setTokens = (p) =>
    page.evaluate(async (p) => {
      const m = await import("/src/theme/themes.ts");
      m.applyTheme(m.THEME_PRESETS[p]);
    }, p);
  const known = (v, n) => Object.keys(KNOWN).some((k) => k.split(" @ ")[0] === v.id && n.target.includes(k.split(" @ ")[1]));
  const scan = async (surface, scope = null) => {
    const dark = (await axe(page, { scope, minImpact: "moderate" })).map((v) => ({ ...v, nodes: v.nodes.filter((n) => !known(v, n)) })).filter((v) => v.nodes.length);
    await shot(`${surface.replace(/\W+/g, "-")}-dark`);
    await setTokens("light");
    await settle(page, 80);
    const light = (await axe(page, { scope, minImpact: "moderate" })).filter((v) => v.id === "color-contrast");
    await shot(`${surface.replace(/\W+/g, "-")}-light`);
    await setTokens("dark");
    await settle(page, 80);
    const all = [...dark.map((v) => ({ ...v, theme: "dark" })), ...light.map((v) => ({ ...v, theme: "light" }))];
    console.log(`${all.length ? "!!" : "  "} axe ${surface}${all.length ? `\n${describeAxe(all)}` : ""}`);
    expect(all.length === 0, `[${surface}] axe: no moderate-or-worse violation in either theme (${all.map((v) => `${v.theme}:${v.id}`).join(", ")})`);
  };

  const fresh = async () => {
    if (page.url().includes("localhost")) {
      await page.reload();
    }
    await openWorkedExample(page);
    await page.mouse.move(800, 995);
  };

  // ════ levelling ══════════════════════════════════════════════════════════════════════════════
  if (run("levelling")) {
    await fresh();
    const ids = await page.evaluate(() => {
      const st = () => globalThis.__sqStore.getState();
      const pool = globalThis.__sqResourcePool.getState();
      const mason = pool.add("person", "A. Mason");
      const carter = pool.add("person", "B. Carter");
      st().setResourcingEnabled(true);
      const name = st().sheet.columns[0].id;
      const dur = st().sheet.columns.find((c) => c.system === "duration").id;
      const pred = st().sheet.columns.find((c) => c.system === "predecessors").id;
      const row = (n) => st().sheet.rows.find((r) => r.cells[name] === n);
      st().setCell(row("Blinding").id, pred, null);
      const last = st().sheet.rows[st().sheet.rows.length - 1].id;
      const scaffold = st().addRow(last, "below");
      st().setCell(scaffold, name, "Scaffold");
      st().setCell(scaffold, dur, "3d");
      const hoarding = st().addRow(scaffold, "below");
      st().setCell(hoarding, name, "Hoarding");
      st().setCell(hoarding, dur, "3d");
      const asg = (rid) => ({ id: "asg_" + Math.random().toString(16).slice(2, 14), resourceId: rid, unitKind: "percent", units: 100, driving: true, rate: null, from: null, to: null });
      for (const n of ["Excavate", "Blinding", "Rebar and formwork"]) st().assign(row(n).id, asg(mason.id));
      for (const n of ["Scaffold", "Hoarding"]) st().assign(row(n).id, asg(carter.id));
      const lv = globalThis.__sqResourceLoad.getState();
      lv.setResource(mason.id);
      lv.setUnit("day");
      lv.setShown(true);
      return { mason: mason.id, excavate: String(row("Excavate").id) };
    });
    await page.locator("[data-resource-load]").waitFor({ state: "visible", timeout: 5000 });
    await frames();

    // The load chart in words: periods, ▲, the canvas named.
    const periods = (await page.locator("[data-load-over-periods]").innerText().catch(() => "")).trim();
    expect(/▲ Over capacity:/.test(periods) && /200% of 100%/.test(periods), `[load chart] over-capacity periods in words, marked ▲ (${JSON.stringify(periods.slice(0, 120))})`);
    const legend = await page.locator("[data-resource-load]").innerText();
    expect(/▲/.test(legend) && /triangle|▲/.test(legend.split("Over capacity:")[0] ?? ""), `[load chart] the legend names the triangle drawn over a red bar, not only the red (${JSON.stringify(legend.slice(0, 300))})`);
    const chartName = (await page.locator("[data-load-chart]").getAttribute("aria-label")) ?? "";
    expect(/over capacity/.test(chartName), `[load chart] the canvas is named with what it draws (${chartName.slice(0, 120)})`);

    // Schedule ▸ Level resources… by keys.
    await toGrid("Excavate");
    await menuKeys("Schedule", "Level resources…");
    const review = page.locator("[data-levelling-review]");
    await review.waitFor({ state: "visible", timeout: 5000 });
    await page.waitForFunction(() => globalThis.__sqLevelling.getState().proposal?.moves.length >= 2, null, { timeout: 5000 });
    await frames();
    let h = await here();
    expect(await page.evaluate(() => !!document.activeElement?.closest("[data-levelling-review]")), `[levelling] focus lands in the review (${h.tag} "${h.name}")`);
    const named = await page.evaluate(() => {
      const d = document.querySelector("[data-levelling-review]");
      return { role: d.getAttribute("role"), name: document.getElementById(d.getAttribute("aria-labelledby") ?? "")?.textContent ?? d.getAttribute("aria-label") };
    });
    expect(named.role === "dialog" && named.name === "Level resources", `[levelling] a named non-modal dialog (${JSON.stringify(named)})`);
    await walk("Levelling review", "[data-levelling-review]", { modal: false });
    await scan("Levelling review", "[data-levelling-review]");
    await scan("Resource load pane with a proposal", "[data-resource-load]");

    // Space on a move's checkbox: the summary speaks, from a region that was waiting.
    await markLive();
    await review.getByRole("checkbox").last().focus();
    await page.keyboard.press("Space");
    await frames(6);
    await saidOnce("[levelling] Space on a move", /1 of 2 moves accepted/);
    // Reject all, then Accept all — each disables itself when pressed.
    for (const [btn, re] of [["Reject all", /0 of 2/], ["Accept all", /2 of 2/]]) {
      await review.getByRole("button", { name: btn }).focus();
      await page.keyboard.press("Enter");
      await frames(6);
      expect(re.test(await page.locator("[data-levelling-summary]").innerText()), `[levelling] ${btn} by Enter`);
      await notBody(`[levelling] ${btn} disables itself`);
    }
    // The proposal switch on the load chart.
    const toggle = page.locator("[data-load-proposal-toggle]");
    expect((await toggle.count()) === 1, "[load chart] the proposal switch is there");
    const tg = await toggle.evaluate((b) => ({ pressed: b.getAttribute("aria-pressed"), text: b.textContent.trim(), label: b.getAttribute("aria-label") }));
    expect(!(tg.pressed !== null && /^Showing/.test(tg.text)), `[load chart] the switch is not a pressed-state whose words ALSO flip (${JSON.stringify(tg)})`);

    // The timeline says what the ghost bar draws.
    const spoken = await page.evaluate((ex) => {
      const st = globalThis.__sqStore.getState();
      st.select(ex, st.sheet.columns[0].id);
      return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res(document.querySelector('[data-surface="timeline"]')?.getAttribute("aria-label") ?? ""))));
    }, ids.excavate);
    expect(/levelling would/.test(spoken), `[Gantt] the timeline says what the levelling ghost bar shows (${spoken.slice(0, 160)})`);
    await shot("levelling-review");

    // Esc → focus back where the review was opened from.
    await review.locator("button").first().focus();
    await page.keyboard.press("Escape");
    await frames();
    expect((await review.count()) === 0, "[levelling] Esc closes the review");
    h = await here();
    expect(h.grid, `[levelling] Esc → focus back on the grid it was opened from (${h.tag} "${h.name}")`);

    // Level this person… by Enter; Esc back onto it.
    await page.locator("[data-load-level-person]").focus();
    await page.keyboard.press("Enter");
    await review.waitFor({ state: "visible", timeout: 5000 });
    await frames();
    expect(await page.evaluate(() => !!document.activeElement?.closest("[data-levelling-review]")), "[load chart] Level this person… by Enter: focus in the review");
    await page.keyboard.press("Escape");
    await frames();
    h = await here();
    expect(h.text === "Level this person…", `[load chart] Esc → back on Level this person… (${h.tag} "${h.name}")`);
    // Let any task move: a button that takes itself away.
    await page.evaluate(() => globalThis.__sqLevelling.getState().show({ rowIds: [globalThis.__sqStore.getState().sheet.rows[1].id] }));
    await review.waitFor({ state: "visible", timeout: 5000 });
    await frames();
    const anyMove = review.getByRole("button", { name: "Let any task move" });
    if (await anyMove.count()) {
      await anyMove.focus();
      await page.keyboard.press("Enter");
      await frames(6);
      await notBody("[levelling] Let any task move takes itself away");
    } else expect(false, "[levelling] Let any task move is offered for selected tasks");
    await page.keyboard.press("Escape");
    await frames();
    // The load chart's ✕.
    await page.locator('[data-resource-load] button[aria-label="Close the resource load chart"]').focus();
    await page.keyboard.press("Enter");
    await frames();
    expect((await page.locator("[data-resource-load]").count()) === 0, "[load chart] ✕ by Enter closes it");
    await notBody("[load chart] ✕ takes the pane away");
  }

  // ════ calendar ═══════════════════════════════════════════════════════════════════════════════
  let calIds = null;
  const calendarSetup = () =>
    page.evaluate(() => {
      const pool = globalThis.__sqResourcePool.getState();
      const mason = pool.add("person", "A. Mason");
      const chen = pool.add("person", "B. Chen");
      const st = globalThis.__sqStore.getState();
      const name = st.sheet.columns[0].id;
      const row = (n) => st.sheet.rows.find((r) => r.cells[name] === n);
      const blinding = row("Blinding");
      const rebar = row("Rebar and formwork");
      const excavate = row("Excavate");
      st.setResourcingEnabled(true);
      const a = (resourceId) => ({ id: `asg_${Math.random().toString(36).slice(2, 12)}`, resourceId, units: 100, unitKind: "percent", rateName: "standard", driving: true, from: null, to: null });
      globalThis.__sqStore.getState().assign(rebar.id, a(mason.id));
      globalThis.__sqStore.getState().assign(blinding.id, a(mason.id));
      globalThis.__sqStore.getState().assign(blinding.id, a(chen.id));
      const s1 = globalThis.__sqStore.getState();
      const leave = s1.derived.tasks.get(String(rebar.id)).startDay + 2;
      const leaveDate = new Date(leave * 86400000).toISOString().slice(0, 10);
      s1.setSheet({ ...s1.sheet, resourceCalendars: { [mason.id]: { baseCalendarId: null, exceptions: [{ date: leaveDate, working: false }] } } });
      const s2 = globalThis.__sqStore.getState();
      const status = s2.addColumn("Status", "dropdown");
      globalThis.__sqStore.getState().setColumnValues(status, ["Not started", "In progress", "Done"]);
      globalThis.__sqStore.getState().setCell(excavate.id, status, "In progress");
      globalThis.__sqStore.getState().setCell(blinding.id, status, "Not started");
      return { blinding: String(blinding.id), rebar: String(rebar.id), mason: mason.id };
    });

  if (run("calendar")) {
    await fresh();
    calIds = await calendarSetup();
    await toGrid("Rebar and formwork");
    await menuKeys("View", "Calendar");
    await page.locator('[data-surface="calendar"]').waitFor({ state: "visible", timeout: 5000 });
    await frames();
    // To the month holding Rebar — the page's own Next, by keys.
    for (let i = 0; i < 6 && !(await page.locator(`[data-cal-row="${calIds.rebar}"]`).count()); i++) {
      await page.getByRole("button", { name: "Next" }).first().focus();
      await page.keyboard.press("Enter");
      await frames();
    }
    const span = page.locator(`[data-cal-row="${calIds.rebar}"]`).first();
    expect((await span.count()) === 1, "[calendar] Rebar's span is on the page");
    // Tab onto it from the Agenda button (the header's last control), as a person would.
    await page.getByRole("button", { name: "Agenda" }).focus();
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      if (await page.evaluate((id) => document.activeElement?.getAttribute("data-cal-row") === id, calIds.rebar)) break;
    }
    let h = await here();
    expect(await page.evaluate((id) => document.activeElement?.getAttribute("data-cal-row") === id, calIds.rebar), `[calendar] Rebar's span is reached by Tab (${h.tag} "${h.name}")`);
    expect(h.ring, `[calendar] a focused span shows a ring (${h.tag})`);
    expect(/not worked on/.test(h.name), `[calendar] its name says its own day off, which the hatch shows (${h.name})`);
    const hint = await page.evaluate(() => {
      const a = document.activeElement;
      return (a?.getAttribute("aria-describedby") ?? "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
    });
    expect(/move the task a day/.test(hint), `[calendar] the span is described by its keys (${hint})`);
    const legendText = await page.locator("[data-calendar-status]").innerText().catch(() => "");
    expect(/own calendar/.test(legendText), `[calendar] the hatch has a legend in words (${legendText})`);
    await shot("calendar-focused-span");
    await scan("Calendar view", '[data-surface="calendar"]');

    const before = await page.evaluate((r) => globalThis.__sqStore.getState().derived.tasks.get(r).start, calIds.rebar);
    await markLive();
    await page.keyboard.press("Alt+Shift+ArrowRight");
    await frames(8);
    const after = await page.evaluate((r) => globalThis.__sqStore.getState().derived.tasks.get(r).start, calIds.rebar);
    expect(after !== before, `[calendar] Alt+Shift+→ moved it (${before} → ${after})`);
    h = await here();
    expect(await page.evaluate((id) => document.activeElement?.getAttribute("data-cal-row") === id, calIds.rebar), `[calendar] focus stays on the moved task (${h.tag} "${h.name}")`);
    const noticeText = await page.evaluate(() => globalThis.__sqNotice?.getState().notice?.text ?? "");
    expect(!!noticeText, `[calendar] the move is said in the notice (${noticeText})`);
    if (noticeText) await saidOnce("[calendar] Alt+Shift+→", new RegExp(noticeText.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    await page.keyboard.press("Alt+Shift+Equal");
    await frames(8);
    await notBody("[calendar] Alt+Shift+= lengthens it");
    await shot("calendar-after-keys");

    // The person filter by keys.
    const pick = page.getByRole("combobox", { name: "Show the tasks of" });
    expect((await pick.count()) === 1, "[calendar] the person filter is a named combobox");
    await pick.focus();
    await page.keyboard.press("Enter");
    await settle(page, 200);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await frames();
    const showing = await page.locator('[data-surface="calendar"]').innerText();
    expect(/Showing A\. Mason's tasks/.test(showing), `[calendar] the person filter by keys says whose (${showing.slice(0, 160)})`);
    h = await here();
    expect(h.key !== "body", `[calendar] after choosing a person, focus is on something (${h.tag} "${h.name}")`);
    await page.evaluate(() => globalThis.__sqCalendarView?.getState().setPerson(null));
  }

  // ════ board ══════════════════════════════════════════════════════════════════════════════════
  if (run("board")) {
    await fresh();
    calIds = await calendarSetup();
    await toGrid("Blinding");
    await menuKeys("View", "Board");
    await page.locator('[data-surface="board"]').waitFor({ state: "visible", timeout: 5000 });
    await frames();
    await menuKeys("View", "Board swimlanes by person");
    await frames();
    const card = page.locator(`[data-card$="|${calIds.blinding}"]`).first();
    expect((await card.count()) >= 1, "[board] Blinding's card is on the board");
    await card.focus();
    let h = await here();
    expect(h.ring, `[board] a focused card shows a ring (${h.tag} "${h.name}")`);
    const cardName = await card.evaluate((c) => ({
      label: c.getAttribute("aria-label") ?? c.textContent.replace(/\s+/g, " ").trim(),
      desc: (c.getAttribute("aria-describedby") ?? "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" "),
    }));
    expect(/also with/i.test(cardName.label), `[board] a shared card says who else is on it (${JSON.stringify(cardName)})`);
    expect(/, in Not started, A\. Mason/.test(cardName.label), `[board] a card's name says its lane and its person's swimlane (${JSON.stringify(cardName)})`);
    expect(/Alt|⌥|Option/.test(cardName.desc), `[board] a card is described by the keys that move it (${JSON.stringify(cardName)})`);
    await shot("board-focused-card");
    await scan("Board view", '[data-surface="board"]');
    const was = await card.getAttribute("data-card");
    await markLive();
    await page.keyboard.press("Alt+Shift+ArrowRight");
    await frames(8);
    h = await here();
    const nowLane = await page.evaluate(() => document.activeElement?.closest('[role="group"][aria-label]')?.getAttribute("aria-label") ?? null);
    expect(await page.evaluate((id) => (document.activeElement?.getAttribute("data-card") ?? "").endsWith(`|${id}`), calIds.blinding), `[board] focus follows the card to its new lane (${h.tag} "${h.name}", lane ${nowLane}, was ${was})`);
    const noticeText = await page.evaluate(() => globalThis.__sqNotice?.getState().notice?.text ?? "");
    expect(!!noticeText, `[board] the move is said (${noticeText})`);
    if (noticeText) await saidOnce("[board] Alt+Shift+→", new RegExp(noticeText.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    await shot("board-after-key");
  }

  // ════ offline ════════════════════════════════════════════════════════════════════════════════
  if (run("offline")) {
    await fresh();
    await page.evaluate(() => {
      const st = globalThis.__sqStore.getState();
      st.setSheet({ ...st.sheet, id: "sht_probe_a11y066" });
      for (const k of Object.keys(localStorage)) if (k.startsWith("amalgative-collab-outbox-")) localStorage.removeItem(k);
    });
    await page.evaluate(ROOM_JS);
    await page.evaluate(CONNECT_JS);
    await settle(page, 300);
    await markLive();
    const cells = await page.evaluate(() => {
      globalThis.__room.down = true;
      globalThis.__room.sockets.at(-1).onclose?.();
      const st = globalThis.__sqStore.getState();
      const name = st.sheet.columns[0].id;
      const r1 = st.sheet.rows[1].id;
      const r2 = st.sheet.rows[2].id;
      st.setCell(r1, name, "Excavate — offline");
      globalThis.__sqStore.getState().setCell(r2, name, "Blinding — offline");
      return { name, r1, r2 };
    });
    await settle(page, 300);
    await saidOnce("[offline] the status bar going offline", /Offline — 2 changes not yet sent/);
    const retry = page.locator("[data-sync-retry]");
    expect((await retry.count()) === 1, "[offline] Send now is offered");
    await scan("Status bar offline", "[data-sync-status]");
    // The room comes back: Kim changed the first cell meanwhile; the second is refused.
    await page.evaluate((c) => {
      const st = globalThis.__sqCollab.getState();
      const mine = st.outbox.find((e) => e.op.kind === "cell" && e.op.rowId === c.r1).op;
      globalThis.__room.replay = { kind: "cell", sheetId: mine.sheetId, rowId: c.r1, columnId: c.name, value: "Excavate (Kim)", ts: mine.ts, author: "kim@example.com#k" };
      globalThis.__room.refuseRow = c.r2;
      globalThis.__room.down = false;
    }, cells);
    await markLive();
    await retry.focus();
    await page.keyboard.press("Enter");
    await settle(page, 900);
    expect((await page.evaluate(() => globalThis.__sqCollab.getState().status)) === "live", "[offline] Send now by Enter: back online");
    await notBody("[offline] Send now goes once the changes are sent");
    await saidOnce("[offline] the refused-changes banner", /The server refused 1 of your changes/);
    await saidOnce("[offline] the Keep theirs / Keep mine notice", /while you were offline, and your change replaced it/);
    await shot("offline-banner");
    await scan("Refused changes and offline notice", "[data-refused-changes]");
    await scan("Offline overwrite notice", "[data-offline-overwrite]");
    // Show them, Copy — by keys.
    const banner = page.locator("[data-refused-changes]");
    await banner.getByRole("button", { name: "Show them" }).focus();
    await page.keyboard.press("Enter");
    await settle(page);
    let h = await here();
    expect(h.text === "Hide", `[offline] Show them by Enter: the list opens and focus stays on the button, now Hide (${h.text})`);
    await markLive();
    await banner.getByRole("button", { name: /^Copy all/ }).focus();
    await page.keyboard.press("Enter");
    await settle(page, 300);
    const copied = await spokenBy(/Copied|Could not copy/);
    expect(copied.length >= 1 && copied.every((r) => r.pre), `[offline] Copy all says what it did, in a live region (${JSON.stringify(copied)})`);
    // Keep theirs — takes its own line away.
    await page.locator("[data-offline-overwrite]").getByRole("button", { name: /^Keep theirs/ }).focus();
    await page.keyboard.press("Enter");
    await settle(page, 300);
    expect((await page.locator("[data-offline-overwrite]").count()) === 0, "[offline] Keep theirs by Enter clears the notice");
    await notBody("[offline] Keep theirs takes itself away");
    // Clear — takes the banner away.
    await banner.getByRole("button", { name: /^Clear/ }).focus();
    await page.keyboard.press("Enter");
    await settle(page, 300);
    expect((await page.locator("[data-refused-changes]").count()) === 0, "[offline] Clear by Enter clears the refusals");
    await notBody("[offline] Clear takes the banner away");
    // Tools ▸ Offline changes ▸ Changes not yet sent… by keys: a named report, its arrival said.
    await toGrid();
    await markLive();
    await menuKeys("Tools", "Offline changes", "Changes not yet sent…");
    await settle(page, 500);
    const report = await page.evaluate(() => {
      const r = document.querySelector("[data-action-result]");
      return r ? { role: r.getAttribute("role"), name: r.getAttribute("aria-label") } : null;
    });
    expect(report?.role === "region" && !!report?.name, `[Tools ▸ Offline changes ▸ Changes not yet sent…] by keys: a named report (${JSON.stringify(report)})`);
    if (report?.name) await saidOnce("[Tools ▸ Offline changes ▸ Changes not yet sent…] its arrival", new RegExp(`${report.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} — shown below`));
    await scan("Offline changes report", "[data-action-result]");
    await tidy(page);
    await page.evaluate(() => globalThis.__sqCollab.getState().disconnect());
  }

  // ════ share ══════════════════════════════════════════════════════════════════════════════════
  if (run("share")) {
    await page.waitForLoadState("domcontentloaded");
    await page.evaluate(() => {
      const k = "amalgative-settings";
      const cur = JSON.parse(localStorage.getItem(k) || "{}");
      localStorage.setItem(k, JSON.stringify({ ...cur, collab: { ...(cur.collab || {}), identity: "probe@example.com" } }));
    });
    await fresh(); // reloads, so the identity is read
    const scn = await page.evaluate(() => {
      const st0 = globalThis.__sqStore.getState();
      st0.setSheet({ ...st0.sheet, id: "sht_probe_a11y066s" });
      for (const k of Object.keys(localStorage)) if (k.startsWith("amalgative-collab-outbox-")) localStorage.removeItem(k);
      return globalThis.__sqStore.getState().forkScenario("Recovery", new Date().toISOString()).id;
    });
    await page.evaluate(ROOM_JS);
    await page.evaluate(CONNECT_JS);
    await settle(page, 300);
    await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="scenarios"]').click();
    await settle(page, 300);
    const shareBtn = page.locator(`[data-scenario-share="${scn}"]`);
    const nm = await shareBtn.evaluate((b) => ({ text: b.textContent.trim(), label: b.getAttribute("aria-label") ?? "" }));
    expect(nm.label.toLowerCase().includes(nm.text.toLowerCase()), `[share] the button's name includes its visible words (WCAG 2.5.3) (${JSON.stringify(nm)})`);
    await markLive();
    await shareBtn.focus();
    await page.keyboard.press("Enter");
    await settle(page, 700);
    const nm2 = await shareBtn.evaluate((b) => ({ text: b.textContent.trim(), label: b.getAttribute("aria-label") ?? "" }));
    expect(nm2.text === "Unshare" && nm2.label.toLowerCase().includes("unshare"), `[share] now Unshare, and its name includes "Unshare" (${JSON.stringify(nm2)})`);
    let h = await here();
    expect(h.name === nm2.label, `[share] focus stays on it (${h.tag} "${h.name}")`);
    await saidOnce("[share] Share by Enter", /shared with the room/i);

    // Kim shares hers.
    const kim = await page.evaluate(KIM_SHARES_JS, { ts: 50, id: "scn_kimsresequence0000000001", title: "Kim's resequence" });
    await settle(page, 400);
    expect((await page.locator(`[data-room-scenario="${kim}"]`).count()) === 1, "[share] Kim's is under Shared with the room");
    await scan("Scenarios panel with a room scenario", ".dv-content-container:has([data-room-scenarios])");
    // Compare lists the room scenario; its ghost bars on the Gantt are named by the timeline.
    await page.evaluate((id) => globalThis.__sqScenarioCompare.getState().show(["current", id]), kim);
    await settle(page, 500);
    expect(/Kim's resequence/.test(await page.locator("[data-scenario-compare]").innerText().catch(() => "")), "[share] Compare lists the room's scenario");
    await page.keyboard.press("Escape");
    await settle(page, 300);
    await page.evaluate((id) => globalThis.__sqStore.getState().setCompareScenario(id), kim);
    await frames();
    const tl = await page.evaluate(() => {
      const st = globalThis.__sqStore.getState();
      const name = st.sheet.columns[0].id;
      const strip = st.sheet.rows.find((r) => r.cells[name] === "Strip formwork");
      st.select(strip.id, name);
      return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res(document.querySelector('[data-surface="timeline"]')?.getAttribute("aria-label") ?? ""))));
    });
    expect(/Kim's resequence/.test(tl), `[Gantt] while a shared scenario's ghost bars are drawn, the timeline names it (${tl.slice(0, 200)})`);
    await page.evaluate(() => globalThis.__sqStore.getState().setCompareScenario(null));
    // Look at by Enter.
    await page.locator(`[data-scenario-view="${kim}"]`).focus();
    await page.keyboard.press("Enter");
    await settle(page, 600);
    h = await here();
    expect(await page.evaluate((id) => document.activeElement?.getAttribute("data-scenario-return") === id, kim), `[share] Look at by Enter → focus on Return to live (${h.tag} "${h.name}")`);
    const ro = page.locator("[data-scenario-read-only]");
    expect((await ro.count()) === 1, "[share] the read-only banner is up");
    await scan("Read-only banner", "[data-scenario-read-only]");
    // A refused edit is said.
    await markLive();
    await page.evaluate(() => {
      const s = globalThis.__sqStore.getState();
      s.setCell(s.sheet.rows[1].id, s.sheet.columns[0].id, "typed into Kim's");
    });
    await settle(page, 300);
    await saidOnce("[share] a refused edit while looking", /Kim's, shared with the room to look at/);
    // The scenario's conversation: open it by Enter, post by keys.
    await page.locator(`[data-room-scenario="${kim}"] button[aria-expanded]`).focus();
    await page.keyboard.press("Enter");
    await settle(page, 400);
    const convo = page.locator(`[data-scenario-conversation="${kim}"]`);
    expect((await convo.count()) === 1, "[share] its conversation opens by Enter");
    const box = convo.getByRole("textbox", { name: /Comment on scenario/ });
    await box.focus();
    await page.keyboard.type("Does this keep the pour?");
    await page.keyboard.press("Tab");
    h = await here();
    expect(h.text === "Post", `[share] Tab from the box reaches Post (${h.tag} "${h.name}")`);
    await page.keyboard.press("Enter");
    await settle(page, 400);
    expect(/keep the pour/.test(await convo.innerText()), "[share] Post by Enter posts it");
    h = await here();
    expect(h.key !== "body" && !!(await page.evaluate(() => document.activeElement?.closest("[data-scenario-conversation]"))), `[share] after Post (which then disables itself) focus stays in the conversation (${h.tag} "${h.name}")`);
    const reply = convo.getByRole("button", { name: /^Reply/ }).first();
    const replyName = await reply.evaluate((b) => b.getAttribute("aria-label") ?? b.textContent.trim());
    expect(/Reply to /.test(replyName), `[share] a Reply button says whose comment it answers (${replyName})`);
    await scan("Scenario conversation", `[data-scenario-conversation="${kim}"]`);
    await shot("share-looking");

    // Kim unshares while it is open and focus is on its banner: said ONCE, focus to the grid.
    await ro.getByRole("button", { name: "Return to the live schedule" }).focus();
    await markLive();
    await page.evaluate((id) =>
      globalThis.__room.sockets.at(-1).deliver({
        t: "sheetOp",
        ops: [{ kind: "scenario", sheetId: "sht_probe_a11y066s", scenarioId: id, part: 0, value: null, ts: 1100, author: "kim@example.com#k" }],
        from: "PEER",
        clock: 1100,
      }), kim);
    await settle(page, 500);
    h = await here();
    expect(h.grid, `[share] unshared while looking → focus on the grid (${h.tag} "${h.name}")`);
    await saidOnce("[share] Kim unshares the scenario being looked at", /unshared/);

    // A second one, not open: unshared from the panel → said once.
    const kim2 = await page.evaluate(KIM_SHARES_JS, { ts: 2000, id: "scn_kimssecondplan0000000001", title: "Kim's second plan" });
    await settle(page, 400);
    await markLive();
    await page.evaluate((id) =>
      globalThis.__room.sockets.at(-1).deliver({
        t: "sheetOp",
        ops: [{ kind: "scenario", sheetId: "sht_probe_a11y066s", scenarioId: id, part: 0, value: null, ts: 2100, author: "kim@example.com#k" }],
        from: "PEER",
        clock: 2100,
      }), kim2);
    await settle(page, 500);
    await saidOnce("[share] Kim unshares one not open", /unshared “Kim's second plan”/);

    // Schedule ▸ Scenarios ▸ Share a scenario with the room… by keys: somewhere to choose, focus kept.
    await toGrid();
    await menuKeys("Schedule", "Scenarios", "Share a scenario with the room…");
    await settle(page, 400);
    await notBody("[share] Schedule ▸ Scenarios ▸ Share a scenario with the room… by keys");
    // Unshare mine by Enter; Discard by Enter takes its row away.
    await shareBtn.focus();
    await page.keyboard.press("Enter");
    await settle(page, 500);
    await notBody("[share] Unshare by Enter");
    await page.getByRole("button", { name: "Discard scenario Recovery" }).focus();
    await page.keyboard.press("Enter");
    await settle(page, 300);
    await notBody("[share] Discard ✕ takes its row away");
    await page.evaluate(() => globalThis.__sqCollab.getState().disconnect());
  }

  // ════ saved views ════════════════════════════════════════════════════════════════════════════
  if (run("views")) {
    await fresh();
    await toGrid();
    // Board settings worth saving: people swimlanes.
    await page.evaluate(() => globalThis.__sqBoardView?.getState().setSwimlanesBy?.("@people"));
    await menuKeys("View", "Saved views…");
    await settle(page, 400);
    const field = 'input[placeholder="Name this view…"]';
    expect((await page.locator(field).count()) === 1, "[saved views] View ▸ Saved views… by keys opens the panel");
    // ⚠ App-wide, and left: a panel opened from the MENU leaves focus where it was (the grid). The
    // rail's icon then Tab is the keyboard's way in (spec §3.1) — walked here.
    let h = await here();
    console.log(`   [saved views] after the menu, focus is on ${h.tag} "${h.name}"`);
    await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="views"]').focus();
    for (let i = 0; i < 6 && !(await page.evaluate((f) => document.activeElement?.matches(f), field)); i++) await page.keyboard.press("Tab");
    h = await here();
    expect(await page.evaluate((f) => document.activeElement?.matches(f), field), `[saved views] the rail's icon, then Tab, reaches the name field (${h.tag} "${h.name}")`);
    expect(h.ring, "[saved views] the name field shows a ring");
    await page.keyboard.type("Swimlanes by person");
    await page.keyboard.press("Enter");
    await settle(page, 300);
    const saved = await page.evaluate(() => (globalThis.__sqStore.getState().sheet.views ?? []).map((v) => v.name));
    expect(saved.includes("Swimlanes by person"), `[saved views] Enter in the name field saves it (${JSON.stringify(saved)})`);
    await notBody("[saved views] after saving");
    await shot("saved-views");
    await scan("Saved views panel", `.dv-content-container:has(${field})`);
  }

  // ════ spot-checks ════════════════════════════════════════════════════════════════════════════
  if (run("spot")) {
    await fresh();
    await toGrid();
    await menuKeys("Help", "Keyboard shortcuts");
    await settle(page, 500);
    const sc = await page.evaluate(() => document.querySelector('[role="dialog"][aria-modal="true"]')?.innerText ?? document.body.innerText);
    for (const re of [/Move the card a lane (left|right)/, /Lengthen the task by a working day/, /week (earlier|later)/]) expect(re.test(sc), `[Help ▸ Keyboard shortcuts] lists ${re}`);
    await shot("shortcuts");
    await page.keyboard.press("Escape");
    await settle(page, 300);
    await toGrid();
    await page.keyboard.press("Control+Shift+P");
    await settle(page, 300);
    await page.keyboard.type("Level resources");
    await settle(page, 300);
    const found = await page.evaluate(() => document.querySelector('[role="dialog"][aria-modal="true"]')?.innerText ?? "");
    expect(/Level resources/.test(found), "[command palette] finds Level resources");
    await page.keyboard.press("Escape");
    await settle(page, 300);
    expect((await here()).grid, "[command palette] Esc → back on the grid");
    // Reduced motion — the global rule still holds.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const dur = await page.evaluate(() => {
      const el = document.createElement("span");
      el.className = "ui-toggle-track";
      document.body.appendChild(el);
      const d = getComputedStyle(el).transitionDuration;
      el.remove();
      return d;
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    expect(/^0s(, 0s)*$/.test(dur), `[reduced motion] transitions finish at once (${dur})`);
  }

  expect(noRing.length === 0, `every focused control shows a ring (${noRing.length} did not: ${noRing.slice(0, 8).join("; ")})`);
  expect(errors.length === 0, `no console errors (${errors.slice(0, 3).join(" | ")})`);
};
