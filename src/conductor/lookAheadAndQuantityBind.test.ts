/**
 * §5.5's `schedule.lookAhead` and §16's `quantity.bind` — the last two testable
 * rows of `conductor/actions.ts`'s tail. Both resolve an id to an object, and
 * both are wrong in the quiet direction.
 *
 * ⛔⛔ **`lookAhead`'s ROW IS THE ONE THAT TURNS AN ID INTO A NAME**, in the field
 * §5.5 exists for — *"the sentence a foreman needs: what this is holding up"*:
 *
 * ```ts
 * blocking: r.blocking.map((id) => la.rows.find((x) => x.rowId === id)?.name ?? id),
 * ```
 *
 * ▶▶ **Inverted, every id resolves to the first row that is NOT it**, so the whole
 * answer collapses onto one name — every task in the look-ahead reports that it is
 * holding up the same job. **Nothing errors, no id leaks through, and the `?? id`
 * fallback never fires**, because the wrong row is still a row. A foreman reads a
 * complete, plausible, uniformly wrong answer.
 *
 * ⚠ The demo sheet is a five-task chain — Excavate → Blinding → Rebar and
 * formwork → Pour slab → Cure — which makes the assertion exact rather than
 * statistical: **each row's `blocking` is the NEXT row's name**, so the test walks
 * the chain instead of counting. ⚠ It also asserts more than one DISTINCT name
 * appears, which is the property the collapse destroys and the one a single-link
 * fixture could not show.
 *
 * ⚠⚠ **`quantity.bind`'s row picks WHICH quantity a cell gets**, out of the links
 * a Build document carries:
 *
 * ```ts
 * const link = outcome.links.find((l) => l.id === linkId);
 * ```
 *
 * ▶▶ **Inverted, the row is bound to a DIFFERENT quantity** — a different value,
 * unit and basis — and the action answers as though it did what was asked. ⚠ The
 * document therefore carries TWO links with different values AND different units:
 * with one link the inverted `find` returns `undefined`, the guard beside it
 * throws, and the mutant reads as a refusal rather than as the wrong quantity
 * reaching the schedule.
 *
 * ⚠ This handler THROWS rather than returning `{ error }`, so its refusals arrive
 * as a failed dispatch. Asserted as such, because that difference is itself part
 * of the contract a caller sees.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { createColumn, demoSheet } from "../model/factory";

type LookAhead = { groups: { group: string; rows: { name: string; blocking: string[] }[] }[] };
type Bound = { rowId: string; linkId: string; value: number; unit: string; basis: string };

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const failure = (r: { ok: boolean; error?: unknown }) => String(r.ok === false ? r.error : "");

const reset = () => useSheetStore.getState().setSheet(demoSheet());

// ── schedule.lookAhead — id → name, in the field §5.5 exists for ────────────

test("⚠ the fixture is a CHAIN — each task blocks the next, with distinct names", async () => {
  reset();
  const la = ok<LookAhead>(await conductor.dispatch("schedule.lookAhead", {}));
  const rows = la.groups.flatMap((g) => g.rows);
  assert.ok(rows.length >= 3, "the chain needs enough links for a collapse to be visible");
  const names = rows.map((r) => r.name);
  assert.equal(new Set(names).size, names.length, "duplicate task names would hide a wrong resolution");
});

test("⚠⚠ each task reports the NEXT task as what it is holding up", async () => {
  reset();
  const rows = ok<LookAhead>(await conductor.dispatch("schedule.lookAhead", {})).groups.flatMap((g) => g.rows);
  let checked = 0;
  for (let i = 0; i < rows.length - 1; i++) {
    if (rows[i].blocking.length === 0) continue;
    assert.deepEqual(
      rows[i].blocking,
      [rows[i + 1].name],
      `"${rows[i].name}" reports the wrong successor — the id resolved to another row`,
    );
    checked++;
  }
  assert.ok(checked >= 2, "the chain produced too few blocking links to prove anything");
});

test("⚠⚠ and more than ONE distinct name appears — the collapse's signature", async () => {
  reset();
  const rows = ok<LookAhead>(await conductor.dispatch("schedule.lookAhead", {})).groups.flatMap((g) => g.rows);
  const blocked = new Set(rows.flatMap((r) => r.blocking));
  assert.ok(
    blocked.size > 1,
    `every task reports holding up the same job (${[...blocked].join(", ")}) — the resolver is inverted`,
  );
});

test("⚠ no task reports that it is holding ITSELF up", async () => {
  reset();
  const rows = ok<LookAhead>(await conductor.dispatch("schedule.lookAhead", {})).groups.flatMap((g) => g.rows);
  for (const r of rows) assert.equal(r.blocking.includes(r.name), false, `"${r.name}" blocks itself`);
});

// ── quantity.bind — which quantity a cell gets ─────────────────────────────

const LINK_A = {
  id: "bld-1",
  name: "Blockwork, ground floor",
  measure: "volume" as const,
  value: 12.5,
  unit: "m³",
  basisText: "centre line, gross",
  elementCount: 3,
  phase: "Substructure",
};
/** ⚠ A DIFFERENT value AND a different unit — either alone would be a weaker signal. */
const LINK_B = { ...LINK_A, id: "bld-2", name: "Screed, ground floor", value: 99.25, unit: "m²" };

const DOC = JSON.stringify({
  schemaVersion: 1,
  project: { name: "Riverside House", number: "2401" },
  links: [LINK_A, LINK_B],
});

/** A sheet with a quantity column, and the ids to bind into it. */
function boundSheet() {
  reset();
  const col = createColumn("Quantity", "quantity");
  useSheetStore.getState().setSheet({
    ...useSheetStore.getState().sheet,
    columns: [...useSheetStore.getState().sheet.columns, col],
  });
  const st = useSheetStore.getState();
  return { rowId: String(st.sheet.rows[0].id), columnId: String(col.id) };
}

test("⚠ the fixture's document carries TWO links, differing in value AND unit", () => {
  const parsed = JSON.parse(DOC) as { links: { id: string; value: number; unit: string }[] };
  assert.equal(parsed.links.length, 2, "one link cannot show a bind landing on the wrong quantity");
  assert.notEqual(parsed.links[0].value, parsed.links[1].value);
  assert.notEqual(parsed.links[0].unit, parsed.links[1].unit);
});

test("⚠⚠ binding a link id binds THAT quantity — value, unit and basis", async () => {
  const { rowId, columnId } = boundSheet();
  const r = ok<Bound>(await conductor.dispatch("quantity.bind", { rowId, columnId, linkId: "bld-2", text: DOC }));
  assert.equal(r.linkId, "bld-2");
  assert.equal(r.value, LINK_B.value, "a different link's VALUE reached the cell");
  assert.equal(r.unit, LINK_B.unit, "a different link's UNIT reached the cell");
  assert.notEqual(r.value, LINK_A.value, "it fell through to the first link in the document");
});

test("⚠ and the other link is symmetric — neither is right by position", async () => {
  const { rowId, columnId } = boundSheet();
  const r = ok<Bound>(await conductor.dispatch("quantity.bind", { rowId, columnId, linkId: "bld-1", text: DOC }));
  assert.equal(r.value, LINK_A.value);
  assert.equal(r.unit, LINK_A.unit);
});

test("⛔ KNOWN NEGATIVE: a link id the document does not carry is refused, and lists what it has", async () => {
  const { rowId, columnId } = boundSheet();
  const r = await conductor.dispatch("quantity.bind", { rowId, columnId, linkId: "bld-nope", text: DOC });
  assert.equal(r.ok, false, "a link the document does not carry was bound anyway");
  assert.match(failure(r), /no link "bld-nope"/, "the refusal must name the link that was asked for");
  assert.match(failure(r), /bld-1, bld-2/, "and it must list what the document does carry");
});
