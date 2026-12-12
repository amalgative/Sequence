/**
 * `windowFrom && windowTo` — THE SAME TWO-SIDED RULE IN TWO ACTIONS.
 *
 * ⚠⚠ **`schedule.level` and `schedule.windows` each build a date window from two
 * INDEPENDENTLY OPTIONAL params, and both wrote the rule out by hand.** The sweep
 * of `conductor/actions.ts` left the same mutation alive in both — `&&` → `||` —
 * which is a twin, and neither half was covered.
 *
 * ⚠⚠ **A HALF-GIVEN WINDOW IS THE ONLY INPUT THAT CAN SEE IT.** With both dates
 * given the two operators agree; with neither given they agree. Give exactly one
 * and `&&` says "no window, use the whole programme" while `||` builds
 * `{ from, to: undefined }` — and `undefined` poisons every comparison it reaches:
 * `date <= undefined` and `toDayIndex(undefined)` are false and `NaN`, so EVERY
 * row falls outside a window the caller never asked for. The action reports a
 * level programme, or nothing moved, and is wrong in the quiet direction.
 * ⚠ This is the shape this repository keeps paying for: a boundary the tests
 * approach from both ends and never land on.
 *
 * ⚠⚠ **Each test carries a KNOWN POSITIVE AND A KNOWN NEGATIVE**, because
 * "a half window behaves like no window" is also true of an action that ignores
 * the window entirely. So a real, fully-given window is asserted to CHANGE the
 * answer in the same test.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { createScheduleSheet, appendRow, demoSheet } from "../model/factory";
import { ResourceSchema } from "../model/resource";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  return r.result as T;
};

/** §7.6's consent — `schedule.level` is a guarded action and refuses without it. */
const CONSENT = { consent: "proposal" } as const;

// ---------------------------------------------------------------------------
// `schedule.level` — the levelling window.
// ---------------------------------------------------------------------------

/** Two independent five-day rows, both fully assigned to one person. */
function clashing() {
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;

  const rows: ReturnType<typeof appendRow>[] = [];
  const a = appendRow(rows, { [nameCol]: "Pour slab", [durCol]: "5d" });
  rows.push(a);
  const b = appendRow(rows, { [nameCol]: "Strip formwork", [durCol]: "5d" });
  rows.push(b);

  const mason = ResourceSchema.parse({ id: newId("resource"), kind: "person", name: "A. Mason" });
  const assign = () => AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id });

  useResourcePoolStore.setState({ pool: [mason] });
  useSheetStore.getState().setSheet({
    ...base,
    rows,
    resourcingEnabled: true,
    assignments: { [String(a.id)]: [assign()], [String(b.id)]: [assign()] },
  });
  return { a: String(a.id), b: String(b.id) };
}

const level = async (extra: Record<string, unknown>) =>
  ok<{ moves: { rowId: string }[] }>(
    await conductor.dispatch("schedule.level", { withinFloatOnly: false, ...extra }, CONSENT),
  );

test("⚠ the fixture over-allocates and levelling proposes a move — the known positive", async () => {
  clashing();
  const p = await level({});
  assert.equal(p.moves.length, 1, "no move proposed, so every window assertion below would be vacuous");
});

test("⚠⚠ a window given on ONE side only is NO window — the whole programme still levels", async () => {
  clashing();
  const whole = await level({});
  const halfFrom = await level({ windowFrom: "2026-01-01" });
  const halfTo = await level({ windowTo: "2099-12-31" });

  assert.equal(
    halfFrom.moves.length,
    whole.moves.length,
    "`windowFrom` alone built a window and levelled nothing",
  );
  assert.equal(
    halfTo.moves.length,
    whole.moves.length,
    "`windowTo` alone built a window and levelled nothing",
  );
});

test("⚠ and a window given on BOTH sides really does restrict — the known negative", async () => {
  // ⚠⚠ Without this, an action that dropped the window on the floor would pass the
  // test above perfectly. The window has to be shown WORKING for "half of one is
  // none of one" to mean anything.
  clashing();
  const whole = await level({});
  const elsewhere = await level({ windowFrom: "2000-01-01", windowTo: "2000-01-31" });

  assert.ok(whole.moves.length > 0);
  assert.equal(elsewhere.moves.length, 0, "a window nowhere near the programme still levelled it");
});

// ---------------------------------------------------------------------------
// `schedule.windows` — the same rule, the other action.
// ---------------------------------------------------------------------------

/** Two baselines of `demoSheet()` with a row stretched between them, so rows moved. */
async function twoBaselines() {
  useSheetStore.getState().setSheet(demoSheet());
  const s = useSheetStore.getState().sheet;
  const durCol = s.columns.find((c) => c.system === "duration")!.id;

  const a = ok<{ id: string }>(
    await conductor.dispatch("schedule.takeBaseline", { name: "Rev A", takenAt: "2026-03-01T09:00:00.000Z" }),
  );
  // Stretch an early row so everything downstream of it slips.
  useSheetStore.getState().setCell(s.rows[2].id as never, durCol as never, "25d" as never);
  const b = ok<{ id: string }>(
    await conductor.dispatch("schedule.takeBaseline", { name: "Rev B", takenAt: "2026-04-01T09:00:00.000Z" }),
  );
  return { before: a.id, after: b.id };
}

type Analysis = { moved: unknown[]; outsideWindow: number; window: { from: string; to: string } | null };

test("⚠ the two baselines really differ — the known positive", async () => {
  const { before, after } = await twoBaselines();
  const r = ok<Analysis>(await conductor.dispatch("schedule.windows", { before, after }));
  assert.ok(r.moved.length > 0, "nothing moved between the baselines, so the window cannot be observed");
  assert.equal(r.window, null, "no window was asked for and one was reported");
});

test("⚠⚠ a window given on ONE side only is NO window — every row is still compared", async () => {
  const { before, after } = await twoBaselines();
  const whole = ok<Analysis>(await conductor.dispatch("schedule.windows", { before, after }));

  for (const half of [{ windowFrom: "2026-01-01" }, { windowTo: "2099-12-31" }]) {
    const r = ok<Analysis>(await conductor.dispatch("schedule.windows", { before, after, ...half }));
    assert.equal(r.window, null, `${JSON.stringify(half)} alone was reported as a window`);
    assert.equal(
      r.moved.length,
      whole.moved.length,
      `${JSON.stringify(half)} alone dropped rows out of the comparison`,
    );
    assert.equal(r.outsideWindow, 0, `${JSON.stringify(half)} alone pushed rows outside a window nobody asked for`);
  }
});

test("⚠ and a window given on BOTH sides really does restrict — the known negative", async () => {
  const { before, after } = await twoBaselines();
  const r = ok<Analysis>(
    await conductor.dispatch("schedule.windows", { before, after, windowFrom: "2000-01-01", windowTo: "2000-01-31" }),
  );
  assert.deepEqual(r.window, { from: "2000-01-01", to: "2000-01-31" });
  assert.equal(r.moved.length, 0, "a window nowhere near the programme still reported movement");
  assert.ok(r.outsideWindow > 0, "the rows it excluded were not counted as outside");
});

test("⚠⚠ `before` and `after` are the CALLER's ordering, and each resolves to its OWN baseline", async () => {
  // §5.6: direction is the caller's, never inferred from `takenAt`. Two lookups
  // sit behind that — `find(b => b.id === before)` and `find(x => x.id === after)`
  // — and inverting either one makes BOTH sides resolve to the same baseline, at
  // which point the analysis reports itself blocked and moves nothing.
  //
  // ⚠ So this asserts the SIGN, which is the thing a caller reads. Rev B stretched
  // a row, so against Rev A the programme slipped LATER; asked the other way round
  // the identical rows must come back negative.
  const { before, after } = await twoBaselines();

  type Moved = { moved: { finishDeltaDays: number }[]; summary: { worstSlipDays: number }; blocked?: string };
  const forward = ok<Moved>(await conductor.dispatch("schedule.windows", { before, after }));
  const reverse = ok<Moved>(await conductor.dispatch("schedule.windows", { before: after, after: before }));

  assert.equal(forward.blocked, undefined, "the two sides resolved to the same baseline");
  assert.equal(reverse.blocked, undefined, "the two sides resolved to the same baseline");
  assert.ok(forward.moved.length > 0 && reverse.moved.length > 0);

  assert.ok(
    forward.moved.every((m) => m.finishDeltaDays > 0),
    "Rev A → Rev B stretched a row, so every movement should be a slip",
  );
  assert.ok(
    reverse.moved.every((m) => m.finishDeltaDays < 0),
    "asked the other way round, the same movements should come back negative",
  );
});
