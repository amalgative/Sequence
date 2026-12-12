/**
 * §5.3's alerts reaching §13.5's centre, against the REAL stores.
 *
 * The pure rules are covered by `model/alert.test.ts`. This file covers the two
 * things only a recorder can get wrong: filing everything at once on the first
 * evaluation, and re-filing a condition that has not changed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../store/sheetStore";
import { useNotificationsStore, startAlertRecorder } from "./notificationsStore";
import { useSettingsStore } from "./settingsStore";
import { appendRow, demoSheet } from "../model/factory";
import { evaluateAlerts } from "../model/alert";

const AT = 1_800_000_000_000;

/**
 * ⚠⚠ **The demo sheet has `dataDate: null`, and that made the first version of
 * this file VACUOUS.** With no data date the recorder returns `[]` before it
 * evaluates anything, so every test passed whatever the code did — including a
 * mutation that removed the seeding these tests exist to prove. Found by
 * mutating; the fixture sets a data date so alerts genuinely fire.
 */
function withDataDate() {
  const sheet = demoSheet();
  /**
   * ⚠⚠ **A row that genuinely TRANSITIONS when the data date moves on.** Moving the data date
   * shifts every unstarted auto row by the same amount, so the worked example on its own fires
   * nothing new — and until 2026-10-03 these tests only passed because of an ENGINE BUG: Cure
   * (7ed) ended on a Sunday, Strip started a day late, and Excavate…Cure read a phantom day of
   * float at 2026-01-20, so moving the date "made them critical". With that fixed
   * (`engine/schedule/nonWorkingFinish.test.ts`) the whole programme is critical at both dates
   * and nothing transitions. A MANUAL row keeps its own dates (§4.6), so a data date past its
   * finish makes it OVERDUE — a real alert, firing as a real transition.
   */
  const col = (system: string) => sheet.columns.find((c) => c.system === system)!.id;
  const survey = appendRow(sheet.rows, {
    [sheet.columns[0].id]: "Site survey",
    [col("duration")]: "2d",
    [col("scheduling")]: "manual",
    [col("start")]: "2026-01-22",
    [col("finish")]: "2026-01-23",
  });
  return { ...sheet, rows: [...sheet.rows, survey], schedule: { ...sheet.schedule, dataDate: "2026-01-20" } };
}

/**
 * ⚠⚠ **`demoSheet()` mints NEW row ids on every call**, so two calls are not the
 * same programme — every alert on the second looks new. The fixture is built ONCE
 * per test and re-set as a shallow copy, which is a different object with the
 * same rows: exactly what a recalculation looks like.
 */
let current = withDataDate();

function fresh() {
  current = withDataDate();
  useSheetStore.getState().setSheet(current);
  useNotificationsStore.getState().clear();
  useSettingsStore.getState().update((s) => ({
    ...s,
    collab: { ...s.collab, identity: "ann" },
    notifications: { ...s.notifications, digest: "immediate", quietHours: false, hourlyCap: 200 },
  }));
  return () => useNotificationsStore.getState().notifications;
}

test("⚠⚠ the FIRST evaluation files nothing — opening a late programme is not news", () => {
  // Everything currently true would fire at once, which is the flood in its
  // purest form. The baseline is seeded silently.
  const notifications = fresh();
  const st = useSheetStore.getState();
  // ⚠ The control: there ARE alerts to suppress. Without this the test passes on
  // an empty programme and proves nothing — which is exactly what it did before.
  const live = evaluateAlerts({ result: st.derived!, dataDate: "2026-01-20" });
  assert.ok(live.length > 0, "fixture produces no alerts, so this test cannot fail");

  const stop = startAlertRecorder(useSheetStore, { now: () => AT });
  try {
    assert.deepEqual(notifications(), [], "the first evaluation filed the whole programme");
  } finally {
    stop();
  }
});

test("⚠⚠ a recalculation that changes nothing files nothing", () => {
  // ⚠ The test that actually pins the seeding. A NEW sheet object with identical
  // content forces a real re-evaluation, so `firedSince` is compared against a
  // seeded baseline rather than an empty one. Unseeded, this files the entire
  // programme — mutation-tested.
  const notifications = fresh();
  const stop = startAlertRecorder(useSheetStore, { now: () => AT });
  try {
    useSheetStore.getState().setSheet({ ...current });
    assert.deepEqual(
      notifications(),
      [],
      "an unchanged programme alerted — the first evaluation was not seeded",
    );
  } finally {
    stop();
  }
});

test("stopping the recorder stops the alerts", () => {
  const notifications = fresh();
  const stop = startAlertRecorder(useSheetStore, { now: () => AT });
  stop();
  useSheetStore.getState().setSheet({ ...current });
  assert.deepEqual(notifications(), []);
});

test("with nobody identified nothing is filed, however much fires", () => {
  fresh();
  useSettingsStore.getState().update((s) => ({ ...s, collab: { ...s.collab, identity: "" } }));
  const filed = useNotificationsStore
    .getState()
    .recordAlerts([{ rule: "overdue", rowId: "r", owner: null, cause: "x is late" }], AT);
  assert.deepEqual(filed, []);
});

test("an alert notification has NO actor — nobody caused a recalculation", () => {
  fresh();
  const filed = useNotificationsStore
    .getState()
    .recordAlerts([{ rule: "overdue", rowId: "r", owner: null, cause: "Excavate is 3 days past its finish" }], AT);
  assert.equal(filed.length, 1);
  assert.equal(filed[0].kind, "alert");
  assert.equal(filed[0].actor, "", "attributing it to a person is the misattribution §13.4 refuses");
  assert.match(filed[0].cause, /past its finish/);
});

test("two rules on ONE row stay distinct in the centre", () => {
  const notifications = fresh();
  useNotificationsStore.getState().recordAlerts(
    [
      { rule: "overdue", rowId: "r", owner: null, cause: "late" },
      { rule: "floatBelow", rowId: "r", owner: null, cause: "no float" },
    ],
    AT,
  );
  assert.equal(notifications().length, 2);
});

test("alerts still obey the per-hour cap — they are volume like anything else", () => {
  const notifications = fresh();
  useSettingsStore.getState().update((s) => ({
    ...s,
    notifications: { ...s.notifications, hourlyCap: 1 },
  }));
  useNotificationsStore.getState().recordAlerts(
    [
      { rule: "overdue", rowId: "a", owner: null, cause: "late a" },
      { rule: "overdue", rowId: "b", owner: null, cause: "late b" },
      { rule: "overdue", rowId: "c", owner: null, cause: "late c" },
    ],
    AT,
  );
  assert.equal(notifications().length, 3, "all recorded — the cap defers, it does not drop");
  assert.equal(notifications().filter((n) => n.heldFor === "cap").length, 2);
});

// ── §7.7's owner: who the alert reaches ──────────────────────────────────────

test("⚠⚠ an owned row notifies the OWNER as well as the PM", () => {
  // §5.3 says "notify the owner and the PM". Before §7.7 there was no owner to
  // address, so every alert went to whoever was at the keyboard — a row Bob owns
  // produced a notification addressed to Ann and Bob heard nothing.
  const notifications = fresh(); // identity is "ann"
  useNotificationsStore
    .getState()
    .recordAlerts([{ rule: "overdue", rowId: "r", owner: "bob", cause: "Excavate is late" }], AT);

  const recipients = notifications().map((n) => n.recipient).sort();
  assert.deepEqual(recipients, ["ann", "bob"]);
});

test("⚠ a row you own yourself notifies you ONCE", () => {
  // Owner and PM are the same person on a solo programme, and filing twice would
  // double every alert in the one case that is most common.
  const notifications = fresh();
  useNotificationsStore
    .getState()
    .recordAlerts([{ rule: "overdue", rowId: "r", owner: "ann", cause: "late" }], AT);
  assert.deepEqual(notifications().map((n) => n.recipient), ["ann"]);
});

test("an UNOWNED row behaves exactly as it did before §7.7", () => {
  const notifications = fresh();
  useNotificationsStore
    .getState()
    .recordAlerts([{ rule: "overdue", rowId: "r", owner: null, cause: "late" }], AT);
  assert.deepEqual(notifications().map((n) => n.recipient), ["ann"]);
});

test("⚠ the per-hour cap is counted PER RECIPIENT, not per alert", () => {
  // Bob's first alert must not be held because Ann has already had her hour's
  // worth. `holdReasonFor` filters `delivered` by recipient; this pins that the
  // owner fan-out did not quietly turn one person's flood into everyone's.
  const notifications = fresh();
  useSettingsStore.getState().update((s) => ({
    ...s,
    notifications: { ...s.notifications, hourlyCap: 1 },
  }));
  useNotificationsStore.getState().recordAlerts(
    [
      { rule: "overdue", rowId: "a", owner: "bob", cause: "late a" },
      { rule: "overdue", rowId: "b", owner: "bob", cause: "late b" },
    ],
    AT,
  );
  const bob = notifications().filter((n) => n.recipient === "bob");
  assert.equal(bob.length, 2);
  assert.equal(bob.filter((n) => n.heldFor === null).length, 1, "bob's cap is his own");
  assert.equal(bob.filter((n) => n.heldFor === "cap").length, 1);
});

test("⚠⚠ the recorder READS the sheet's Owner column — end to end", () => {
  // The wiring test. Everything above drives `recordAlerts` directly, so all of
  // it would still pass with `ownerOf` never supplied to `evaluateAlerts` —
  // exactly the declared-but-never-wired shape this codebase keeps finding. This
  // fails if `ownerReaderFor` is dropped from `startAlertRecorder`.
  const notifications = fresh();
  const owner = current.columns.find((c) => c.system === "owner");
  assert.ok(owner, "the fixture sheet has no Owner column, so this cannot fail");

  const stop = startAlertRecorder(useSheetStore, { now: () => AT });
  try {
    // Give every row an owner and push a genuinely later data date, so rules fire
    // as transitions against the seeded baseline rather than all at once.
    useSheetStore.getState().setSheet({
      ...current,
      rows: current.rows.map((r) => ({ ...r, cells: { ...r.cells, [owner.id]: "bob" } })),
      schedule: { ...current.schedule, dataDate: "2026-03-01" },
    });
    const filed = notifications();
    assert.ok(filed.length > 0, "no alerts fired, so this test cannot fail");
    assert.ok(
      filed.some((n) => n.recipient === "bob"),
      `no alert reached the owner — recipients were ${[...new Set(filed.map((n) => n.recipient))].join(", ")}`,
    );
  } finally {
    stop();
  }
});

/* --- sweep fourteen's four in the recorder --------------------------------- */

test("⛔⛔ an alert NAMES the row, and the fallback only fires on an empty name", () => {
  /**
   * ⚠⚠ **THE DEFECT THIS FILE'S OWN DOCBLOCK SAYS ALREADY SHIPPED ONCE.**
   * `nameOf` ends `value === null || value === undefined || value === "" ? id :
   * String(value)`. Mutated to `!==` throughout, the condition is **always
   * true** — no single value is not-null AND not-undefined AND not-"" is false —
   * so **every alert names the row id again**: *"row_5045801a90a5425e943866 is
   * 11 days past its finish"*, which §5.3 counts as broken. It was found by
   * driving last time and by mutation this time; nothing asserted it.
   *
   * ⚠ The sibling mutant is `find(r => String(r.id) === id)` inverted, which
   * names a DIFFERENT row — an alert about the wrong task, which reads as
   * perfectly ordinary.
   */
  const notifications = fresh();
  const stop = startAlertRecorder(useSheetStore, { now: () => AT });
  try {
    // Move the data date forward so something genuinely fires.
    const s = useSheetStore.getState().sheet;
    useSheetStore.getState().setSheet({ ...s, schedule: { ...s.schedule, dataDate: "2026-02-20" } });
    const filed = notifications();
    assert.ok(filed.length > 0, "nothing fired, so this test proves nothing");

    const names = useSheetStore.getState().sheet.rows
      .map((r) => String(r.cells[useSheetStore.getState().sheet.columns[0].id] ?? ""))
      .filter((n) => n !== "");
    assert.ok(names.length > 0, "the fixture has no named rows");

    /**
     * ⚠⚠ **THE `cause` ONLY, AND THE FIRST DRAFT OF THIS ASSERTION WAS WRONG.**
     * It matched `row_[0-9a-f]{8}` over the whole serialised notification and
     * failed against CORRECT code, because a notification legitimately carries a
     * `rowId` FIELD — that is the row's identity, and it is not the sentence a
     * person reads. **The defect is an id appearing in the PROSE**, so the prose
     * is what the assertion may look at.
     */
    /**
     * ⚠⚠ **EACH ALERT NAMES ITS OWN ROW, AND THE FIRST DRAFT ONLY CHECKED THAT
     * SOME NAME APPEARED.** `find(r => String(r.id) === id)` inverted returns
     * the FIRST row that is not the target — so every alert carries a real,
     * plausible name belonging to a different task. **A test asking "is there a
     * name here" passes; one asking "is it THIS row's name" does not.**
     */
    const nameOfRow = (rowId: string) => {
      const sheet = useSheetStore.getState().sheet;
      const row = sheet.rows.find((r) => String(r.id) === rowId);
      return String(row?.cells[sheet.columns[0].id] ?? "");
    };
    for (const n of filed) {
      const expected = nameOfRow(String(n.rowId));
      assert.ok(expected !== "", `the fixture's row ${String(n.rowId)} has no name`);
      assert.ok(
        (n.cause ?? "").includes(expected),
        `an alert about ${expected} named a different row: ${n.cause}`,
      );
    }
    const prose = filed.map((n) => n.cause ?? "").join(" ");
    assert.ok(
      !/row_[0-9a-f]{8}/.test(prose),
      `an alert named a row by its ID rather than its name: ${prose.slice(0, 200)}`,
    );
  } finally {
    stop();
  }
});

test("⛔⛔ the recorder wakes when EITHER the sheet or the derived result changes", () => {
  /**
   * ⚠⚠ `state.derived === prev.derived && state.sheet === prev.sheet` mutated to
   * `||` returns early whenever EITHER is unchanged — and a recalculation
   * changes `derived` while `sheet` is the same object, which is **the ordinary
   * case**. Alerts would simply stop. Same shape as `historyStore`'s permissions
   * recorder, two modules away, and both survived.
   */
  const notifications = fresh();
  const stop = startAlertRecorder(useSheetStore, { now: () => AT });
  try {
    const s = useSheetStore.getState().sheet;
    useSheetStore.getState().setSheet({ ...s, schedule: { ...s.schedule, dataDate: "2026-03-20" } });
    assert.ok(notifications().length > 0, "a recalculation filed nothing — the recorder never woke");
  } finally {
    stop();
  }
});

test("⛔⛔ a RECALCULATION wakes it — `derived` moves while `sheet` does not", () => {
  /**
   * ⚠⚠ **THE CASE THE `||` MUTANT NEEDS, AND THE TEST ABOVE DOES NOT PROVIDE.**
   * `setSheet` replaces the sheet AND its derived result, so both identities
   * change and `===||===` is false either way — the guard does not fire under
   * either reading. **What separates them is exactly ONE of the two moving**,
   * which is what `recalculate()` does: same sheet object, new schedule result.
   * Under `||` the recorder returns early and alerts stop arriving after every
   * recalculation, which is most of them.
   *
   * ⚠ Three cases, and only one distinguishes each reading — the same lesson the
   * permissions recorder in `historyStore.test.ts` produced twenty minutes
   * earlier, two modules away, for the identical line shape.
   */
  const notifications = fresh();
  // Land a data date that makes something fire when the schedule is recomputed.
  const s = useSheetStore.getState().sheet;
  useSheetStore.getState().setSheet({ ...s, schedule: { ...s.schedule, dataDate: "2026-01-20" } });

  /**
   * ⚠ §4.3's MANUAL mode is what produces the one-sided change: an edit moves the
   * sheet and deliberately leaves the dates alone, and `recalculate()` then moves
   * the derived result while the sheet object stays exactly as it was.
   */
  const sheetBefore = useSheetStore.getState().sheet;
  useSheetStore.getState().setSheet({
    ...sheetBefore,
    schedule: { ...sheetBefore.schedule, autoCalculate: false, dataDate: "2026-03-20" },
  });

  const stop = startAlertRecorder(useSheetStore, { now: () => AT });
  try {
    const pinnedSheet = useSheetStore.getState().sheet;
    const derivedBefore = useSheetStore.getState().derived;
    useSheetStore.getState().recalculate();
    assert.equal(useSheetStore.getState().sheet, pinnedSheet, "the sheet moved — this is not the one-sided case");
    assert.notEqual(useSheetStore.getState().derived, derivedBefore, "nothing recomputed, so this proves nothing");
    assert.ok(notifications().length > 0, "the recorder never woke on a recalculation");
  } finally {
    stop();
  }
});

test("⚠ a change that fires NOTHING records nothing, not an empty batch", () => {
  // `if (fired.length > 0)` → `>= 0` calls `recordAlerts([])` on every store
  // notification. Nothing visible changes, which is why it survived; what it
  // costs is a write and a persist on every selection move.
  const notifications = fresh();
  const before = notifications().length;
  const stop = startAlertRecorder(useSheetStore, { now: () => AT });
  try {
    useSheetStore.getState().setSheet({ ...current });
    assert.equal(notifications().length, before, "an unchanged programme filed something");
  } finally {
    stop();
  }
});
