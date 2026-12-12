#!/usr/bin/env node
/**
 * THE CONTROL FOR `mutation-sweep.mjs`'s SITE IDENTITY — `sitesOf`, `pickSite`
 * and `mergeResolved`.
 *
 * ⚠⚠ **A record row is about a SITE, not about a text.** The generator emits one
 * mutant per occurrence, so a line the file holds four times produces FOUR rows —
 * and here those four are four different actions, four different fixtures, four
 * different tests. Anything that keys a row on its text alone merges them into
 * one and keeps whichever happened to be last.
 *
 * ⛔⛔ **This is not hypothetical. It happened to this record, and `--verify` did
 * it.** The merge at the end of the pass was keyed `rel|from|to`, so the four rows
 * for `sheet.rows.find((x) => x.id === rowId)` — `permission.list` :3818,
 * `permission.listViews` :3948, `permission.updateView` :4029 and
 * `permission.shareView` :4817 — were all written back carrying **:4817**.
 *
 * ▶▶ **THE PASS ITSELF WAS SOUND; THE WRITE-BACK IS WHAT LOST THEM.** Each row
 * still held its own line when it was run, so all four sites really were
 * re-tested on 2026-09-03. The damage is LATENT and bites on the NEXT pass: with
 * every row now reading :4817, the nearest-wins tie-break sends all four there,
 * that one site is re-tested four times, and the other three are never touched
 * again. ⚠⚠ **A verify that has quietly narrowed to a quarter of its sites prints
 * exactly what a clean one prints.** That is this repository's oldest lesson —
 * *a filter that refuses everything looks exactly like a clean tree* — wearing a
 * different costume.
 *
 * ▶▶ **SO THIS CONTROL IS DIFFERENTIAL.** It keeps the OLD text-only merge as a
 * named reference and asserts, in the same run:
 *   - a KNOWN POSITIVE that the old key MUST fail and the shipped one MUST pass —
 *     three rows for three distinct copies of one line keep three distinct sites;
 *   - a KNOWN NEGATIVE that BOTH must pass — ordinary unique-line rows, and rows
 *     the pass never resolved, come back untouched.
 *
 * ⚠⚠ **The negative is the half that matters.** A "fix" that stamped every row
 * with a distinct site would sail through the positive and be worse than the
 * defect. And a control that only ever demonstrates a failure cannot tell a
 * repaired instrument from a broken one.
 *
 * ⚠ Costs nothing — it runs no trials and touches no file. `--verify` costs one
 * runner pass per row, which is why nothing outside it ever exercised the merge,
 * which is why this was invisible for as long as it was.
 *
 * Usage:  node tools/merge-key-control.mjs
 * Exit:   0 both directions proven | 1 site identity is not trustworthy
 */
import { sitesOf, pickSite, mergeResolved, restampChanged } from "./mutation-sweep.mjs";

/**
 * The merge exactly as it stood before 2026-09-03 — keyed on `rel|from|to`.
 *
 * ⚠ Kept verbatim rather than described. A reference implementation nobody runs
 * is a comment, and this one has to actually FAIL the positive case for the
 * positive case to mean anything.
 */
function mergeResolvedOLD(rows, merged) {
  const byKey = new Map(merged.map((r) => [`${r.rel}|${r.from}|${r.to}`, r]));
  return rows.map((r) => {
    const found = byKey.get(`${r.rel}|${r.from}|${r.to}`);
    if (!found) return r;
    const { why, of: _of, ...rest } = found;
    return { ...r, ...rest, status: rest.status ?? r.status, line: rest.line ?? r.line, ...(why ? { why } : {}) };
  });
}

let failures = 0;
const check = (ok, what, detail = "") => {
  console.log(`  ${ok ? "✅" : "⛔"} ${what}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
};

/* ── the fixture ────────────────────────────────────────────────────────────
 * ⚠ A duplicated line at THREE sites and a unique line at one, so the positive
 * and the negative can be read off the same file. The blank and comment lines
 * are load-bearing: `sitesOf` filters through `isCode`, and a control whose
 * fixture cannot exercise that filter would not notice it being removed.
 */
const FILE = [
  "const a = 1;",                       // 1
  "  const r = rows.find(x => x.id === id);", // 2   ← site 0
  "",                                   // 3
  "// const r = rows.find(x => x.id === id);", // 4  ⛔ a COMMENT, must not count
  "  const r = rows.find(x => x.id === id);", // 5   ← site 1
  "const unique = a > 2;",              // 6
  "  const r = rows.find(x => x.id === id);", // 7   ← site 2
];
const DUP = "const r = rows.find(x => x.id === id);";
const UNIQUE = "const unique = a > 2;";

console.log("\n── sitesOf ─────────────────────────────────────────────────────");
const sites = sitesOf(FILE, DUP);
check(sites.length === 3, "finds every copy of a duplicated line", `sites=[${sites.map((i) => i + 1)}]`);
check(!sites.includes(3), "⛔ KNOWN NEGATIVE: the commented-out copy is NOT a site", "isCode still filters");
check(sitesOf(FILE, UNIQUE).length === 1, "a unique line has exactly one site");
check(sitesOf(FILE, "no such line").length === 0, "a line that is gone has none");

console.log("\n── pickSite ────────────────────────────────────────────────────");
for (const occ of [0, 1, 2]) {
  const got = pickSite(sites, { from: DUP, line: 999, occ });
  check(got.index === sites[occ] && got.by === "occ",
    `occ=${occ} wins over a rotted line number`, `→ :${got.index + 1}`);
}
const legacy = pickSite(sites, { from: DUP, line: 5 });
check(legacy.index === 4 && legacy.by === "nearest",
  "a legacy row with no occ falls back to nearest", `→ :${legacy.index + 1}`);
const rotted = pickSite(sitesOf(FILE, UNIQUE), { from: UNIQUE, line: 4242 });
check(rotted.index === 5 && rotted.by === "only",
  "⛔ KNOWN NEGATIVE: a single-site row still resolves when its line has rotted", `→ :${rotted.index + 1}`);
const outOfRange = pickSite(sites, { from: DUP, line: 7, occ: 9 });
check(outOfRange.by === "nearest",
  "an occ the file can no longer honour falls back rather than throwing");

/* ── the merge ──────────────────────────────────────────────────────────────
 * Three rows, one per site, exactly as `verify()` would hand them over: each
 * carrying `of` (the identity of the record row it came from) and the `occ` and
 * `line` that `pickSite` resolved.
 */
const record = sites.map((i, occ) => ({ rel: "f.ts", from: DUP, to: "MUT", line: i + 1, occ, status: "open" }));
const resolved = record.map((r) => ({ ...r, of: r, status: "closed" }));

console.log("\n── mergeResolved ───────────────────────────────────────────────");
console.log("  KNOWN POSITIVE — three rows for three copies of one line:");
for (const [label, merge] of [["the OLD text-only key", mergeResolvedOLD], ["the SHIPPED merge", mergeResolved]]) {
  const out = merge(record, resolved);
  const lines = out.map((r) => r.line);
  const distinct = new Set(lines).size === 3;
  const mustPass = merge === mergeResolved;
  check(distinct === mustPass,
    `${label} ${mustPass ? "KEEPS" : "MUST COLLAPSE"} the three sites`,
    `lines=[${lines}]${distinct ? "" : " ⛔ collapsed"}`);
  if (mustPass) {
    check(out.every((r, n) => r.occ === n), "and each row keeps its own occ", `occ=[${out.map((r) => r.occ)}]`);
    check(out.every((r) => r.of === undefined), "and `of` never reaches the record");
    check(out.every((r) => r.status === "closed"), "and the fresh status is applied");
  }
}

console.log("\n  KNOWN NEGATIVE — rows that must come back untouched:");
const notes = [
  { rel: "f.ts", from: UNIQUE, to: "MUT", line: 6, occ: 0, status: "equivalent", note: "an argument nobody can re-derive" },
  { rel: "g.ts", from: "gone", to: "MUT", line: 1, status: "open", note: "never resolved this pass" },
];
const untouched = mergeResolved(notes, []);
check(untouched[0].note === notes[0].note && untouched[1].note === notes[1].note,
  "a row the pass did not resolve keeps its note");
check(untouched[0].status === "equivalent" && untouched[1].status === "open",
  "and keeps its status — the merge invents nothing");
check(untouched[0].line === 6 && untouched[1].line === 1, "and keeps its line");

const one = [{ rel: "f.ts", from: UNIQUE, to: "MUT", line: 6, occ: 0, status: "open", note: "keep me" }];
const oneOut = mergeResolved(one, [{ ...one[0], of: one[0], status: "closed" }]);
check(oneOut[0].status === "closed" && oneOut[0].note === "keep me" && oneOut[0].line === 6,
  "an ordinary single-site row is updated in place, note intact");

/* ── the RESTAMP ────────────────────────────────────────────────────────────
 *
 * ⛔⛔ **The 2026-09-04 pass reclassified two rows and left both describing
 * themselves wrongly** — one `closed` under a note reading "REFUSED — NOT a
 * survivor", one `closed` with no note at all. **A row that explains the
 * opposite of its own status reads as settled**, which is worse than one that
 * explains nothing.
 *
 * ▶▶ Differential, like the merge above. `restampNONE` is the behaviour as it
 * stood before the fix — carry the row through untouched — and the KNOWN
 * POSITIVE must FAIL under it. ⚠⚠ **The negatives are the half that matters:** a
 * "fix" that banner-stamped every row would sail through the positive and would
 * destroy the record's arguments wholesale.
 */
const restampNONE = (_before, after) => after;

console.log("\n── restampChanged ──────────────────────────────────────────────");
const B = [
  { rel: "f.ts", line: 1, status: "refused", note: "⛔ REFUSED by `tsc` — NOT a survivor." },
  { rel: "f.ts", line: 2, status: "closed", note: "CLOSED by x.test.ts. Control proven." },
  { rel: "f.ts", line: 3, status: "refused" },
  { rel: "f.ts", line: 4, status: "equivalent", note: "cannot change what the code writes" },
];
const A = [
  { ...B[0], status: "closed" },   // changed, HAS a stale note
  { ...B[1] },                     // unchanged, must be untouched
  { ...B[2], status: "closed" },   // changed, has NO note
  { ...B[3] },                     // unchanged equivalent, argument must survive
];
const OUT = restampChanged(B, A, "2026-09-04");
const NONE = restampNONE(B, A);

// KNOWN POSITIVE — the old behaviour must fail this and the shipped one must pass.
check(!/RECLASSIFIED/.test(NONE[0].note ?? ""),
  "⛔ the OLD behaviour MUST leave the stale note unmarked", "that is the defect");
check(/^⚠⚠ RECLASSIFIED `refused` → `closed`/.test(OUT[0].note ?? ""),
  "the shipped restamp marks a status that moved, BANNER FIRST");
check((OUT[0].note ?? "").includes(B[0].note),
  "and the superseded argument SURVIVES below it — never deleted");
check((OUT[0].note ?? "").indexOf("RECLASSIFIED") < (OUT[0].note ?? "").indexOf("REFUSED by"),
  "and the banner precedes it — appending would leave the falsehood first");

// A changed row that had NO note must not claim there is something below it.
check(/RECLASSIFIED `refused` → `closed`/.test(OUT[2].note ?? ""),
  "a changed row with no note still gets a banner");
check(!(OUT[2].note ?? "").includes("EVERYTHING BELOW"),
  "⛔ KNOWN NEGATIVE: and it does NOT claim an argument it never had",
  "the row is marked as still needing one");

// KNOWN NEGATIVES — unchanged rows must come back byte-identical.
check(OUT[1].note === B[1].note && OUT[1].status === "closed",
  "⛔ KNOWN NEGATIVE: an UNCHANGED row keeps its note exactly");
check(OUT[3].note === B[3].note,
  "⛔ KNOWN NEGATIVE: and an equivalence argument is never banner-stamped");
check(!OUT.some((r, i) => r.status !== A[i].status),
  "⛔ KNOWN NEGATIVE: it rewrites no STATUS — only the prose beside one");

console.log(
  failures === 0
    ? "\n✅ site identity holds — the positive fails under the old key and passes under the shipped one, and the negatives are untouched\n"
    : `\n⛔ ${failures} FAILED — site identity is not trustworthy; do not run --verify --stamp\n`,
);
process.exit(failures === 0 ? 0 : 1);
