/**
 * The large programme with 0.6.6's features on it — the input the 0.6.6 performance pass measured.
 *
 * `schedule065` (the large programme + resource calendars + recurring series + scenarios) plus:
 *   - **many people** — `people` named crew members beside the six trades, each on a share of the
 *     leaves as a second assignment, so the Board has a swimlane per person and levelling has
 *     conflicts all through the programme;
 *   - **comments** — on live rows and on the shared scenario's tasks (`scenario:<id>:<rowId>`), so the
 *     grid's comment counts have a real store to count;
 *   - **a colleague's shared scenario** — the second scenario cut into the parts it travels as
 *     (`encodeSharedScenario`), ready to be fed to a bridge part by part.
 *   - **a Stage dropdown** on the leaves — the Board's lanes.
 *
 * ⚠ Deterministic like its base: ids are counters and nothing reads the clock.
 */

import { schedule065, type Schedule065 } from "./schedule065";
import { encodeSharedScenario, scenarioThreadId, type SharedScenarioHeader, type SharedScenarioPart } from "../../src/model/scenarioShare";
import type { Comment } from "../../src/model/comment";
import type { Resource } from "../../src/model/resource";
import type { Assignment } from "../../src/model/assignment";
import type { Column, Sheet } from "../../src/model";

export interface Schedule066 extends Schedule065 {
  /** The extra people, by id. */
  peopleIds: string[];
  comments: Comment[];
  /** The second scenario as a colleague shared it — the header and its row parts. */
  shared: { scenarioId: string; header: SharedScenarioHeader; parts: SharedScenarioPart[] };
}

export function schedule066(opts: { rows: number; people?: number; comments?: number }): Schedule066 {
  const base = schedule065({ rows: opts.rows });
  let sheet: Sheet = base.sheet;

  // ── people ───────────────────────────────────────────────────────────────────────────────────
  const peopleCount = opts.people ?? 40;
  const template = base.pool[0]!;
  const people: Resource[] = Array.from({ length: peopleCount }, (_, i) => ({
    ...template,
    id: `res_q${String(i + 1).padStart(4, "0")}`,
    kind: "person",
    name: `Person ${String(i + 1).padStart(2, "0")}`,
    rates: [{ name: "standard", amount: 300 + (i % 7) * 25, unit: "day", effectiveFrom: null }],
  }) as unknown as Resource);
  const assignments: Sheet["assignments"] = { ...sheet.assignments };
  let a = 0;
  base.leafIds.forEach((id, i) => {
    if (i % 5 !== 2) return;
    const person = people[(i * 7) % people.length]!;
    assignments[id] = [
      ...(assignments[id] ?? []),
      { id: `asg_q${String(++a).padStart(6, "0")}`, resourceId: person.id, units: 100, unitKind: "percent", rateName: "standard", driving: false, from: null, to: null } as unknown as Assignment,
    ];
  });
  sheet = { ...sheet, assignments };
  const pool = [...base.pool, ...people];

  // ── a Stage dropdown — the Board's lanes ─────────────────────────────────────────────────────
  const STAGES = ["Not started", "Ready", "In progress", "Blocked", "Done"];
  const stage = { ...sheet.columns[0]!, id: "col_q0001" as Column["id"], name: "Stage", type: "dropdown", width: 110, options: { values: STAGES } } as Column;
  const leaf = new Set(base.leafIds);
  sheet = {
    ...sheet,
    columns: [...sheet.columns, stage],
    rows: sheet.rows.map((r, i) => (leaf.has(r.id) && i % 9 !== 0 ? { ...r, cells: { ...r.cells, [stage.id]: STAGES[i % STAGES.length]! } } : r)),
  };

  // ── comments ─────────────────────────────────────────────────────────────────────────────────
  // The colleague's scenario travels under an id of its own: one the file also holds is the "two copies"
  // case, a different feature (`sameIdSharedByColleague`).
  const ROOM_ID = "scn_q0001";
  const total = opts.comments ?? 3000;
  const comments: Comment[] = Array.from({ length: total }, (_, i) => {
    const row = base.leafIds[(i * 13) % base.leafIds.length]!;
    // A third on the shared scenario's tasks, the rest on live rows.
    const rowId = i % 3 === 0 ? scenarioThreadId(ROOM_ID, row) : row;
    return {
      id: `cmt_q${String(i + 1).padStart(6, "0")}`,
      rowId,
      parentId: null,
      author: i % 2 ? "sam@example.com" : "kim@example.com",
      at: 1_780_000_000_000 + i * 60_000,
      body: `Comment ${i + 1}`,
      editedAt: null,
      resolvedAt: null,
      resolvedBy: null,
      deletedAt: i % 17 === 0 ? 1_780_000_000_000 + i * 60_000 + 1 : null,
      reactions: {},
    } as Comment;
  });

  // ── a colleague's shared scenario ──────────────────────────────────────────────────────────────
  const theirs = sheet.scenarios[1]!;
  const encoded = encodeSharedScenario(theirs, { sharedBy: "kim@example.com", sharedByName: "Kim", sharedAt: 1_780_000_000_000 });
  if (!encoded.ok) throw new Error(encoded.reason);

  return {
    ...base,
    sheet,
    pool,
    peopleIds: people.map((p) => p.id),
    comments,
    shared: { scenarioId: ROOM_ID, header: encoded.header, parts: encoded.parts },
  };
}
