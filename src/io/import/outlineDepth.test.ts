/**
 * §17.1's outline-level column — the 1-based number a scheduler exports, read
 * back as the 0-based depth this product stores.
 *
 * ⚠⚠ **THE MUTATION THAT PROMPTED THIS FILE IS AN EQUIVALENT ONE, AND THESE
 * TESTS DO NOT KILL IT — measured, not assumed.** A sweep flagged
 * `Number(value) - 1` → `- 0` as surviving, and it survives these too: **only
 * RELATIVE depth builds the parent chain.** A row's parent is the nearest
 * preceding row of smaller depth, so shifting every level by one leaves the
 * hierarchy identical, and `depthOf` reads the parent chain rather than the
 * imported number. **The `- 1` is a normalisation, not a decision.**
 *
 * ⚠ The tests stay because nothing exercised the outline column END TO END
 * before them — the mapping, the depth, the parent chain and the branches —
 * and a future change that made absolute depth matter would land here first.
 *
 * ⚠⚠ **THAT IS THE FAILURE MODE AN IMPORTER HAS THAT AN EXPORTER DOES NOT.**
 * Nothing fails, nothing is reported, and the file opens: the person sees a
 * structure and has no way to know it is not theirs. Schedule XML's
 * `OutlineLevel` is 1 at the top; this product's depth is 0. **A format that
 * counts from one, read by a product that counts from zero, is exactly where an
 * off-by-one lives and never announces itself.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { importDelimited } from "./csv";
import { childrenOf, depthOf } from "../../model/row";

/** ⚠ "Outline Level" is one of the headers `HEADERS` maps to `outline`. */
const FILE = [
  "Task Name,Outline Level,Duration",
  "Enabling works,1,10d",
  "Site clearance,2,4d",
  "Fell trees,3,2d",
  "Piling,1,8d",
].join("\n");

test("⛔⛔ OUTLINE LEVEL 1 IS THE TOP — depth 0, with no parent above it", () => {
  const { sheet } = importDelimited(FILE);
  const nameId = sheet.columns[0].id;
  const byName = (n: string) => sheet.rows.find((r) => String(r.cells[nameId]) === n)!;

  const top = byName("Enabling works");
  assert.ok(top, "the file did not import");
  assert.equal(top.parentId, null, "a level-1 row was given a parent — the whole outline is one level too deep");
  assert.equal(depthOf(sheet.rows, top.id), 0, "a level-1 row is not at depth 0");

  // ⚠ The second top-level row matters as much as the first: with everything
  // shifted one deeper, "Piling" would become a child of something.
  assert.equal(byName("Piling").parentId, null, "the second level-1 row was given a parent");
});

test("⛔⛔ AND THE NESTING BELOW IT IS THE FILE'S OWN", () => {
  const { sheet } = importDelimited(FILE);
  const nameId = sheet.columns[0].id;
  const byName = (n: string) => sheet.rows.find((r) => String(r.cells[nameId]) === n)!;

  assert.equal(depthOf(sheet.rows, byName("Site clearance").id), 1, "level 2 is not depth 1");
  assert.equal(depthOf(sheet.rows, byName("Fell trees").id), 2, "level 3 is not depth 2");
  assert.equal(byName("Site clearance").parentId, byName("Enabling works").id);
  assert.equal(byName("Fell trees").parentId, byName("Site clearance").id);
  // ⚠ And the branches stay separate — "Piling" is not swept under the first.
  assert.equal(childrenOf(sheet.rows, byName("Piling").id).length, 0);
});

/**
 * ⛔⛔ **THE PARENT CHAIN IS NOT THE ONLY CONSUMER OF `depth`, AND THAT IS WHAT
 * THIS ROW TURNS ON.** `depth = Math.max(0, Number(value) - 1)` → `- 0` shifts
 * every outline-derived depth by one. The chain survives it — `stack[d - 1]` is
 * purely RELATIVE and a uniform shift reparents nothing, which is exactly why
 * the identical mutation in `import/scheduleXml.ts` IS equivalent and is filed so.
 *
 * ▶▶ **`csv.ts` HAS ONE CONSUMER `scheduleXml.ts` DOES NOT:**
 * `if (depths.some((d) => d > 0)) rb.carried("hierarchy", …)`, which anchors on
 * ABSOLUTE depth. Under the mutant a FLAT file — every row at outline level 1 —
 * reports `hierarchy carried: 3` when the sheet has no hierarchy at all. The
 * fidelity report is what tells the user what survived the import, so a file
 * that claims to have carried a hierarchy it does not have is exactly the kind
 * of quiet wrongness the report exists to prevent.
 *
 * ⚠ Measured 2026-09-08: pristine emits `entries: [rows]`, the mutant emits
 * `entries: [hierarchy, rows]`. The row was filed `equivalent` on 2026-08-31
 * with a note recording only *"proven; argued in outlineDepth.test.ts"* — a
 * pointer and no argument — and this file did not in fact argue it.
 */
test("⚠⚠ a FLAT outline column carries no hierarchy — and the report must not claim one", () => {
  const flat = "Task name,Level\nAlpha,1\nBeta,1\nGamma,1\n";
  const { sheet, report } = importDelimited(flat);
  assert.deepEqual(
    sheet.rows.map((r) => r.parentId),
    [null, null, null],
    "the control — a flat outline column must produce no parents",
  );
  assert.equal(
    report.entries.some((e) => e.what === "hierarchy"),
    false,
    "a flat file reported that it carried a hierarchy",
  );
  // The control on the other side: a file that DOES nest must still say so, or
  // the assertion above would be satisfied by a report that never mentions it.
  const nested = "Task name,Level\nAlpha,1\nBeta,2\nGamma,3\n";
  const deep = importDelimited(nested);
  assert.equal(
    deep.report.entries.some((e) => e.what === "hierarchy"),
    true,
    "a genuinely nested file stopped reporting its hierarchy",
  );
});
