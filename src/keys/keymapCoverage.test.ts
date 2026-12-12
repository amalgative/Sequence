import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { parseChord } from "./chord";
import { DEFAULT_BINDINGS, UNWIRED, HANDLED_ELSEWHERE } from "./defaults";

/**
 * The `keymap.md` coverage parse — deferred seven times, and the reason it was
 * deferred had EXPIRED.
 *
 * ⚠⚠ **`menuActions.test.ts` recorded the blocker as "it needs a THIRD register
 * — handled outside the registry, on purpose — and that register is the actual
 * work."** `HANDLED_ELSEWHERE` was built on 2026-08-22. The deferral went on
 * quoting its own stated reason afterwards. **A deferral's stated reason can
 * expire without the deferral noticing** — re-read the reason before paying the
 * price again.
 *
 * ## What is in scope, and why the other six tables are not
 *
 * `keymap.md` has 17 tables in FIVE shapes, not the three the deferral
 * remembered:
 *
 *   Modifier | Purpose             7 rows  philosophy, no chords
 *   Action | Chord | Phase        83 rows  <- THE SPECIFICATION, and all this reads
 *   Gesture | Action | Phase      27 rows  mouse; a gesture is not a chord
 *   Chord | Meaning               10 rows  "these mean the same in Editor, Draft
 *                                          and Sequence" — a CROSS-REFERENCE to
 *                                          chords the tables above already bind
 *   Chord | Here | Elsewhere | Why 5 rows  divergences FROM the suite, likewise
 *                                          commentary, and it lists `Alt` and
 *                                          `bare letters`, which are not chords
 *
 * ⚠ Reading all five would demand a binding for `Wheel`, `bare letters` and
 * `Alt`, and would double-count every suite-consistent chord. **The denominator
 * is 83 rows, not the "166" a line count gives** — 132 data rows plus 17 headers
 * plus 17 separators is where 166 came from, and none of those three numbers is
 * the number of specified chords, which is 112.
 *
 * ## The grammar, enumerated from the document rather than guessed
 *
 *   `Ctrl`/`Cmd`        ONE token meaning `mod` — never an alternation
 *   ` / `               alternation, and the leading modifier DISTRIBUTES:
 *                         `Mod + Home / End`  -> Mod+Home, Mod+End
 *                         `Mod + Z / Shift+Z` -> Mod+Z, Mod+Shift+Z
 *                         `Tab / Shift+Tab`   -> Tab, Shift+Tab (nothing to add)
 *   `arrow` as a WORD   four keys
 *   a run of arrows     four keys, space-separated inside one span
 *   `1`...`9`           a range, nine keys
 *   ` · alias X`        a second spelling of the same binding
 *   `, or X`            a list — ⚠ and `,` is ALSO a key (Settings is `Mod+,`),
 *                       which ate that chord until the splitter learned the
 *                       difference. **The same character doing two jobs.**
 *
 * ## The arrow rule, which is a RULING and not an implementation detail
 *
 * `HANDLED_ELSEWHERE` holds four bare arrows and deliberately not the twelve
 * modified ones: they reach the same four `case "Arrow…"` labels in `Grid.tsx`,
 * so twelve rows differing by one glyph would check nothing extra. This parse
 * therefore counts a modified arrow as covered by its bare arrow.
 * ⚠⚠ **That is exactly the collapse that once hid a real defect** —
 * `Ctrl`/`Cmd`+arrow silently ignored the modifier and moved one cell, which is
 * worse than a dead key. The modifier being READ is proved somewhere else, by
 * `render/grid/navigate.test.ts`. **This rule is only safe while that test
 * exists.** If it goes, enumerate the twelve.
 */

const HERE = fileURLToPath(new URL(".", import.meta.url));
const KEYMAP = join(HERE, "..", "..", "keymap.md");

const ARROWS = ["↑", "↓", "←", "→"];
/** Rows whose "chord" is not a chord. A list, so a NEW one fails rather than vanishing. */
const NOT_A_CHORD = /^(menu|any printable key|bare letters|Wheel|double-click|MMB drag)$/i;

interface SpecRow {
  line: number;
  action: string;
  raw: string;
  phase: string;
}

function specRows(): SpecRow[] {
  const lines = readFileSync(KEYMAP, "utf8").split("\n");
  const rows: SpecRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\|[ :\-]+\|[ :\-|]*$/.test(lines[i])) continue;
    const cols = lines[i - 1].split("|").slice(1, -1).map((c) => c.trim());
    if (cols.join("|") !== "Action|Chord|Phase") continue;
    for (let j = i + 1; j < lines.length && lines[j].startsWith("|"); j++) {
      const c = lines[j].split("|").slice(1, -1).map((x) => x.trim());
      rows.push({ line: j + 1, action: c[0], raw: c[1], phase: c[2] });
    }
  }
  return rows;
}

const COMMA_KEY = " __COMMA__ ";

/** One cell to every chord it specifies, plus the things in it that are not chords. */
export function expandCell(raw: string): { chords: string[]; notChords: string[] } {
  const s = raw
    .replace(/\*\*.*$/, "") // "… **see collision below**"
    .replace(/…\s*$/, "")
    .replace(/\((?:when|not)[^)]*\)/gi, "") // "(when not editing)"
    // ⚠ Protect the comma KEY before the splitter reads commas as separators.
    .replace(/`,`/g, COMMA_KEY)
    .replace(/`/g, "")
    .trim();

  const chords: string[] = [];
  const notChords: string[] = [];
  const pieces = s
    .split(/\s*·\s*|\s*,\s*(?:or\s+)?/)
    .map((p) => p.split(COMMA_KEY.trim()).join(",").trim())
    .filter(Boolean);

  for (let piece of pieces) {
    piece = piece.replace(/^alias\s+/i, "");
    if (NOT_A_CHORD.test(piece) || /\bdrag\b/i.test(piece)) {
      notChords.push(piece);
      continue;
    }

    // Before any `/` can be read as alternation.
    piece = piece.replace(/Ctrl\s*\/\s*Cmd|Cmd\s*\/\s*Ctrl/gi, "Mod");

    if (/^[↑↓←→](\s+[↑↓←→])+$/.test(piece)) {
      chords.push(...ARROWS);
      continue;
    }

    const range = piece.match(/^(.*?)(\d)\s*…\s*(\d)$/);
    if (range) {
      for (let d = Number(range[2]); d <= Number(range[3]); d++) chords.push(range[1] + d);
      continue;
    }

    const alts = piece.split(/\s+\/\s+/).map((p) => p.trim());
    const cut = alts[0].lastIndexOf("+");
    const prefix = cut < 0 ? "" : alts[0].slice(0, cut + 1);
    for (const [i, a] of alts.entries()) {
      const full = i === 0 ? a : prefix + a;
      if (/\barrow\b/i.test(full)) {
        for (const arw of ARROWS) chords.push(full.replace(/\barrow\b/i, arw));
        continue;
      }
      chords.push(full);
    }
  }
  return { chords, notChords };
}

const canon = (k: string) => parseChord(k);
const registered = new Set(
  [
    ...DEFAULT_BINDINGS.map((b) => b.key),
    ...UNWIRED.map((u) => u.key),
    ...HANDLED_ELSEWHERE.map((h) => h.key),
  ]
    .map(canon)
    .filter((k): k is string => !!k),
);

/** The arrow rule above: a modified arrow is covered by its bare arrow. */
function isCovered(chord: string): boolean {
  if (registered.has(chord)) return true;
  const bare = chord.split("+").pop()!;
  return ["up", "down", "left", "right"].includes(bare) && registered.has(bare);
}

/**
 * ⚠⚠ **Specified by `keymap.md`, in NO register, and therefore doing nothing
 * when pressed.** Pinned so the set cannot grow silently — and cannot shrink
 * silently either, because closing one means deleting its line here. That is
 * the only thing that keeps this list honest. ⚠ It is a LIST, never a count: a
 * count rots the moment the list changes.
 *
 * ⚠ Two of these HAVE something to dispatch to and are a pending RULING rather
 * than a missing feature. `defaults.ts`'s own rule is "Phase 1–2 **and** has
 * something to dispatch to", which both meet:
 *
 *   mod+alt+m  Add a comment on the row  -> `comment.add` exists
 *   mod+n      New sheet                 -> `file.new` exists, but §Reserved says
 *                                           the web surface must not capture
 *                                           Mod+N — that is a `when`, not a no
 *
 * The other eleven have no action at all behind them, so they belong in
 * `UNWIRED` with a reason once someone writes one.
 */
const KNOWN_GAPS = [
  // ⚠⚠ **TEN OF THE ELEVEN WERE RULED ON 2026-08-27 AND MOVED TO `UNWIRED`,**
  // each with a reason. A gap pinned with no reason cannot be told from an
  // oversight, and this list existed only to stop the set changing silently —
  // it was never meant to be where they LIVED.
  //
  // ⚠ What is left is the one entry that is genuinely not a gap at all:
  "ctrl+y", // Redo (Win/Linux alias). ⚠⚠ A DIVERGENCE, NOT A GAP, and now written
  //   down as one — `keymap.md`'s "Known divergences" table records it, which is
  //   the table that already existed for exactly this. keymap.md line 133 spells
  //   a LITERAL `Ctrl` where every neighbouring row spells `Ctrl`/`Cmd`; the
  //   registry binds `mod+y`, which is Cmd+Y on macOS where that is not the
  //   alias. The FUNCTION is bound and reachable — only the platform spelling
  //   differs — so it stays here rather than in `UNWIRED`, which means
  //   "specified and not dispatchable". Redo IS dispatchable.
];

/**
 * One chord, more than one action. Four are MODE-dependent and the registry
 * already records each as a single combined entry — "Move or commit right",
 * "Commit / begin editing", "Cancel the edit, then collapse the selection".
 *
 * ⚠⚠ `mod+-` is NOT one of those: *Delete row(s)* on the grid (line 141) and
 * *Timescale zoom out* on the timeline (line 212). Two surfaces, not two modes.
 *
 * ✅ **RULED, WRITTEN DOWN, AND THEN BUILT — 2026-08-27.** `keymap.md` carries the
 * collision beside the `Cmd+[` one it already recorded, and both halves now work:
 * the Gantt gained a `tabIndex`, `shellContext()` stopped hardcoding
 * `grid: true`, and `grid` became `!timeline`. Over the grid the chord deletes
 * rows; over the timeline it zooms out. ⚠ The registers still cannot EXPRESS
 * that — `mod+-` is in `DEFAULT_BINDINGS` only, because they must not overlap —
 * so this note and `keymap.md` are where the second meaning lives.
 *
 * ⚠⚠ **`isCovered` BELOW IS SURFACE-BLIND, AND THAT IS WHY THIS ROW LOOKED
 * FINE.** It asks whether a chord is bound ANYWHERE, so the grid's `row.delete`
 * silently satisfied the timeline's zoom-out — while `mod+=`, having no binding
 * at all, was honestly reported as a gap. **Half a pair visible, and the half
 * that was hidden was the one with a real defect behind it.**
 *
 * ⚠ Measured before being acted on, with a vacuity control that this very row is
 * detected: chords satisfied by a `DEFAULT_BINDINGS` entry whose `when` names a
 * surface the row does not belong to number **exactly one** — this one. So the
 * answer is this note, not a surface-aware register. **A blind spot with a
 * measured size is a decision; one with an assumed size is a rewrite.**
 *
 * ⚠⚠ **THE SCOPE OF THAT MEASUREMENT WAS NARROWER THAN IT FIRST READ, and this
 * sentence has been corrected.** It said "across all 83 specification rows",
 * which invites the reading "one row is affected". What was measured is chords
 * bound in `DEFAULT_BINDINGS`; `HANDLED_ELSEWHERE` chords were never in the
 * sample. **`Esc` is one of those** — `keymap.md` line 55 spells a THREE-rung
 * ladder (cancel the edit, close the panel, clear the selection) and this
 * register's own title claims TWO. The middle rung is real for the modal panels,
 * which each handle `Escape`, and absent for the DOCK panels, which handle none —
 * and nothing here can tell those apart, because a register holds chords and the
 * distinction is a surface. ⚠ Whether line 321's "panel" means the modals or the
 * dock is **not stated anywhere**, so this is recorded as an ambiguity rather
 * than filed as a defect. Found 2026-08-27 chasing an unrelated exclusivity claim
 * in `ui/App.tsx`.
 */
/**
 * ⚠⚠ **`up` AND `down` JOINED THIS LIST ON 2026-08-27, AND THEY ARE THE SAME
 * CLASS AS `mod+-` — SURFACE-dependent, not MODE-dependent.** *Grid navigation*
 * and *Timeline navigation* both specify them, and they mean the same thing on
 * both: move the row selection. `Grid.tsx` answers when the grid holds focus,
 * `ScheduleView.tsx` when the timeline does.
 *
 * ⚠ That they AGREE is why this needed no ruling — unlike `mod+-`, where the two
 * surfaces wanted different actions. Open item 5 had already settled it:
 * *"arrows always move the grid selection behind the view."*
 */
/**
 * ⚠ `alt+shift+left` / `alt+shift+right` JOINED ON 2026-10-03 — the `mod+-` class again: Outdent /
 * Indent's alias on the grid, *move the selected bar a day* on the timeline. `Alt`+`←`/`→` was asked
 * for and is doubled already; `Alt`+`Shift` is "move the thing" on both surfaces (the row in the
 * outline, the bar in time). `keymap.md` §Timeline navigation carries the ruling.
 */
const KNOWN_DUPLICATES = ["tab", "shift+tab", "esc", "enter", "mod+-", "up", "down", "alt+left", "alt+right", "home", "end", "alt+shift+left", "alt+shift+right"];

/**
 * ⚠⚠ **`alt+left` / `alt+right` JOINED ON 2026-08-27 AND ARE THE `mod+-` CLASS,
 * NOT THE `up`/`down` ONE** — the two surfaces want DIFFERENT actions, so this
 * one needed a ruling and the modifier table had already given it. §Modifier
 * philosophy assigns `Alt` to *"hierarchy AND timeline navigation"*: on the grid
 * that is *collapse / expand the row*, on the timeline it is *pan*. The surface
 * picks the half.
 *
 * ⚠ Every other arrow chord is taken on the grid — `mod`+arrow is jump-to-edge,
 * `alt+shift`+arrow is indent/outdent and move-row — so ANY timeline arrow
 * binding is necessarily a second meaning. There was no uncollided option to
 * prefer.
 *
 * ⚠⚠ **`home` / `end` JOINED ON 2026-08-28, and they are a THIRD class again:
 * the two surfaces do different KINDS of thing with them.** On the grid they move
 * the CELL CURSOR — first/last cell of a row. On the timeline they move the
 * VIEWPORT — the programme's start to the left edge, its finish to the right —
 * and leave the selection untouched.
 *
 * ⚠ That asymmetry is the ruling, not an accident of implementation. The
 * alternative reading, *first/last ROW*, would have made them the `up`/`down`
 * class: the same kind of action on both surfaces, needing no ruling. It was
 * rejected because a reader surveying how far a programme runs should not lose
 * the row they were on, and because `Home`/`End` mean *the ends of this thing* on
 * every horizontally scrolling surface. **`keymap.md` §Timeline navigation
 * carries the reasoning; this list only records that somebody looked.**
 *
 * ⚠ `mod+home` / `mod+end` stay the grid's *top/bottom of sheet* and are NOT
 * doubled — one unruled pair at a time.
 */

test("⚠ the parse is actually reading the specification tables", () => {
  const rows = specRows();
  // VACUITY CONTROL. Every assertion below passes for free over an empty parse.
  assert.equal(
    rows.length,
    90,
    // ⚠ 88 → 90 on 2026-10-07: Clipboard and fill's *Copy formatting* (`Mod+Alt+C`) and *Paste
    // formatting onto the selected rows* (`Mod+Alt+V`) — the format painter's two chords.
    // ⚠ 83 → 84 → 85 on 2026-08-27, both rows in Timeline navigation: *Move the
    // selection up / down* (open item 4's answer, open item 5's principle) and
    // *Pan the timeline left / right*, which closed a MEASURED gap — a
    // keyboard-only user could not pan at all.
    // ⚠ 85 → 86 on 2026-08-28: *Scroll to the programme's start / finish*,
    // `Home`/`End`, which had been deliberately unruled on this surface. ⚠⚠ This
    // gate CAUGHT that row rather than being told about it — the count and the
    // duplicate set both went red on the same commit, which is what a pin is for.
    // ⚠ 86 → 87 the same day: *Describe the selection*, `Alt`+`Shift`+`D`, which
    // CLOSES open item 4. It is not a duplicate — the chord is free on every
    // surface — so only this count moved, which is the other half of the pin
    // doing its job.
    // ⚠ 87 → 88 on 2026-10-03: *Move the selected bar a day earlier / later*,
    // `Alt`+`Shift`+`←`/`→`, which IS a duplicate (Outdent/Indent's alias on the
    // grid) — both pins moved together.
    // Re-read the document rather than re-pinning this number.
    "the Action|Chord|Phase tables no longer hold 88 rows — re-read the document rather than re-pinning the number",
  );
  const chords = rows.flatMap((r) => expandCell(r.raw).chords);
  assert.ok(chords.length > 100, `only ${chords.length} chords expanded — the grammar stopped expanding something`);
  assert.ok(registered.size > 60, `only ${registered.size} chords across three registers — a register stopped loading`);
});

test("⚠⚠ every chord spelling in keymap.md parses", () => {
  const bad: string[] = [];
  for (const r of specRows())
    for (const c of expandCell(r.raw).chords) if (!canon(c)) bad.push(`line ${r.line}: "${c}" (from "${r.raw}")`);
  assert.deepEqual(bad, [], `keymap.md uses a spelling the parser cannot read:\n  ${bad.join("\n  ")}`);
});

test("⚠⚠ every chord keymap.md specifies is BOUND, UNWIRED, HANDLED_ELSEWHERE — or a known gap", () => {
  const gaps: string[] = [];
  for (const r of specRows())
    for (const c of expandCell(r.raw).chords) {
      const k = canon(c);
      if (k && !isCovered(k) && !KNOWN_GAPS.includes(k)) gaps.push(`${k}  (line ${r.line}, ${r.action})`);
    }
  assert.deepEqual(gaps, [], `specified by keymap.md and in NO register:\n  ${gaps.join("\n  ")}`);
});

test("⚠⚠ a gap that has been CLOSED must leave KNOWN_GAPS — the ratchet", () => {
  const stale = KNOWN_GAPS.filter((k) => isCovered(k));
  assert.deepEqual(stale, [], `these are covered now and must be deleted from KNOWN_GAPS: ${stale.join(", ")}`);
});

test("⚠ one chord for two actions is exactly the set that has been looked at", () => {
  const uses = new Map<string, Set<string>>();
  for (const r of specRows())
    for (const c of expandCell(r.raw).chords) {
      const k = canon(c);
      if (!k) continue;
      if (!uses.has(k)) uses.set(k, new Set());
      uses.get(k)!.add(r.action);
    }
  const dups = [...uses]
    .filter(([, a]) => a.size > 1)
    .map(([k]) => k)
    .sort();
  assert.deepEqual(dups, [...KNOWN_DUPLICATES].sort(), "the set of double-specified chords changed");
});

test("⚠ the rows that are not chords at all are exactly the ones named here", () => {
  const found = new Set<string>();
  for (const r of specRows()) for (const n of expandCell(r.raw).notChords) found.add(n);
  assert.deepEqual([...found].sort(), ["Space + drag", "any printable key", "double-click", "menu"].sort());
});
