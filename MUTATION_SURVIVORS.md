# ▶ Mutation survivors — the located, unclaimed work

⚠⚠ **A SURVIVING MUTANT IS A CHANGE TO THE PRODUCT THE ENTIRE SUITE DOES NOT
NOTICE.** One operator, one line, `npm test` green. That is all a survivor
claims, and it is a fact rather than a lead.

⛔⛔ **THIS IS NOT A DEFECT LIST, AND NOTHING HERE MAY BE "FIXED".** A survivor is
a fact that still needs **classifying**, and the two honest outcomes are:

1. write a test that kills it **AND PROVE THE CONTROL FAILS** — that is, break
   the code the new test protects and watch the new test go red; or
2. write down **why it cannot be killed**, in the test file, so nobody spends a
   session rediscovering it.

⚠ **Thirty have gone the second way and are recorded as `equivalent`** — the
count moves, so **read it out of the JSON header rather than out of this
sentence**, which said twenty-five until 2026-09-01 —
each with its argument written in the test file beside the code. **Do not retry
them** — and note the record distinguishes *equivalent* (cannot change what the
code writes) from **UNREACHABLE** (would compute differently, on an input that
cannot arrive). The second kind is defensive code that should STAY.

⚠⚠ **EVERY ROW CARRIES `occ` — WHICH COPY OF THE LINE IT IS ABOUT — AND A ROW IS
ABOUT A SITE, NOT A TEXT.** The generator emits one mutant per occurrence, so a
line the file holds four times produces FOUR rows, and here those four were four
different actions needing four different fixtures.
⛔⛔ **`--verify`'s write-back used to key rows on `rel|from|to` and merged them
into one**, stamping all four with a single line number and overwriting one row's
`note` with another's. Fixed 2026-09-03; the record repaired from
`git show 8537c8c:MUTATION_SURVIVORS.json`. **Run `node tools/merge-key-control.mjs`
before any `--verify --stamp`.**
⚠ `occ` is an ORDINAL, not a line number — it survives the file moving, which is
the property the *"match by text, never by number"* rule exists to protect.

---

## ✅✅ THE FOURTH FULL `--verify`, 2026-09-04 — all 623 rows, and TWO improvements

**Read the counts from the JSON header.** At this pass's close: **1 open · 50
equivalent · 11 unmounted · 1 unreachable · 496 closed · 15 gone · 49 refused —
623 rows**, `verified` **2026-09-04**, which is now EARNED: every row was re-run,
the closed ones included, so a kill that regressed would have shown. ~2 hours.

**Exactly two rows changed status, both `refused` → `closed`, both improvements.
Zero regressions, zero dead `equivalent`s, zero rows newly gone, and — for the
first pass in three — zero flaky re-runs.**
⚠⚠ **Measured by diffing every row against a snapshot taken before the pass**, not
read off the summary line: `--verify` prints "STILL OPEN" for any surviving
non-equivalent row, so **a regressed kill and an ordinary survival print the same
word.** The 15 `GONE` lines were likewise checked and were the same 15 already
recorded gone, 15 for 15.

### ⛔⛔ ONE OF THE TWO LOOKED EXACTLY LIKE THE PIN TRAP, AND HAD TO BE CHASED

`common/fileDialogAccept.ts:202` sits in a file `chooserDrift.test.ts`
BYTE-COMPARES against Redline's copy, and **Redline is a sibling checkout here** —
so the runner kills any mutation to it whatever, and `closed` could have meant
nothing about behaviour at all. ▶▶ **The control was run against that module's OWN
test file, with the pin nowhere near it, and went red.** The real story is
mundane: sweep twenty-four recorded it `refused` while running with the pin
EXCLUDED, and **the same commit then added the tests that kill it.**
⚠⚠ **`--verify` cannot pass `EXCLUDE`, so it and a sweep will always disagree
about the three pinned `fileDialog*` files.** Read any status change in them
against a control on the module's own tests before believing it.

### ⛔⛔ AND THE PASS LEFT BOTH ROWS DESCRIBING THEMSELVES WRONGLY

- `fileDialogAccept.ts:202` came out `closed` **under a note reading "⛔ REFUSED by
  `tsc` — NOT a survivor"**;
- `store/sheetStore.ts:1444` came out `closed` with **no note at all** — the
  reclassification stripped `refusedBy` and wrote nothing in its place.

**A row that explains the opposite of its own status is worse than an unclassified
one, because it reads as settled.** ✅ Both rewritten by hand, each stating how it
got there. ⚠ The tool was deliberately NOT changed mid-arc — altering the
write-back changes how the next pass behaves. ▶▶ **Fix `--verify`'s note handling
before running another pass:** a status transition should invalidate or annotate
the prose beside it.

## ▶▶ SWEEP TWENTY-FIVE — `src/store/`, 2026-09-04. **85 of 272, and the store was never swept**

**Read the counts from the JSON header, not from here.** At this sweep's close it
read **1 open · 50 equivalent · 11 unmounted · 1 unreachable · 494 closed · 15 gone
· 51 refused — 623 rows**, and the header's sum was checked against the row count.
⚠ The `verified` stamp still reads **2026-09-03** and that is deliberate: it names
the last full `--verify` over every row, and this sweep re-ran none of the other
527. **All 96 new rows were proved individually** — every `closed` one had its
recorded mutant re-applied by line-and-`occ` and the named test watched failing,
and every `equivalent` one carries its argument in the test file.

`src/store/` had **no record rows and no sweep in the log**. `pin-probe` cleared
both files, and the two tests that read `sheetStore.ts` as TEXT were read as well
— `collabStore.test.ts` (does it import from `sync/`) and `quantityBinding.test.ts`
(who writes `accepted:`) — and neither is a pin: both match on patterns no sweep
operator can create or destroy. **85 survivors of 272 — 31%**, plus 11 refused by
the `tsc` gate.

### ⛔⛔ THE SHAPE OF THIS FILE'S GAPS: A LIST OF ONE, AND A BOUNDARY STEPPED OVER

**Three separate delete-filters were inverted and nothing went red** —
`deleteRule`, `deleteView`, `deleteBaseline`. Inverted, each keeps ONLY the thing
you deleted and drops every other. ⚠⚠ **On a list of ONE that is the same empty
list the correct reading produces**, and every existing fixture held exactly one
rule, one view, one baseline. The same fault hid `duplicateRule`'s and
`duplicateView`'s `find`, `mergeScenario`'s `find`, and the primary-baseline
pointer beside `deleteBaseline`.

**And `canUndo`, `canRedo` and `hasChildren` all end in `.length > 0`, and all
three survived.** As `>= 0` each returns `true` for ever: Undo and Redo enabled on
a sheet nobody has touched, and — worst — **§1.3 makes row role EMERGENT from
`hasChildren`, so every row becomes a summary.** ▶▶ **A boundary at zero is only
tested by a fixture that IS zero**, and the assertion that matters is the FALSE
one. Every existing caller asked about a row that has children.

### ⛔⛔ SIX STORE ACTIONS HAD NO TEST OF ANY KIND

`setBarOverride`, `convertColumnType`, `mergeScenario`, `updateAssignment`,
`setAssignmentRange` and `unbindQuantity` — every one reachable from a conductor
action. ⚠ `updateAssignment` looks covered to a grep because
`state/permissionsStore.ts` has an unrelated method of the same name. **That is
sweep twenty-four's `activateAction` again: a whole export behind a suite that
looks busy.**

⛔ `convertColumnType` is the one to remember. Inverting
`columns.map((c) => c.id === columnId ? to : c)` replaces **every other column**
with a clone of the converted one, id included — and **a test asserting only that
the named column was retyped PASSES**, because the mutant leaves that column
present as somebody else's copy. The assertions have to be on the whole list.

### ⚠⚠ A CONJUNCTION OVER N IDENTITIES NEEDS A FIXTURE PER TERM — AND THE COVERED TERM IS THE WARNING

`updateAssignment`'s no-op guard compares four fields. Invert one and every patch
that changes some OTHER field reads the same, because an earlier term already
short-circuits it false; it diverges only for a patch changing **that term and
nothing else**, where the mutant declares the edit a no-op and drops it silently.
⚠ The `units` term was already covered because it dies to ANY changing patch.
**The covered term is what tells you the fixture is too coarse, not that the guard
is safe.** `setAssignmentRange` is the same shape with all FOUR operators on ONE
line alive at once.

### ⚠⚠ TWO CONTROLS CAME BACK GREEN AND BOTH WERE THE TEST'S FAULT

⛔ **`copyBlock`'s column lookup.** The first draft asserted the copied text of a
text cell and a duration cell — and the cell is read by ID, only the *rendering*
column is looked up, so the wrong column produced the same string. `editText`
branches on column type for exactly two types, **`percent` and `checkbox`**, so
only those values can tell the right column from the wrong one. A percent is
stored as a fraction and copied as a whole number: `0.25` goes out as `25`, and
rendered by any other column as `0.25` — a silent hundredfold error.
▶▶ **Only re-applying the mutant said so.**

⛔ **The paste fixtures used TAB indentation, and `parseTsv` runs before
`detectIndent`.** A tab is a FIELD SEPARATOR to it, so `"Phase\n\tChild"` parses as
`[["Phase"], ["", "Child"]]` — an empty name and "Child" pasted into the SECOND
column, where it fails to coerce. `detectIndent`'s `usesTabs` branch is reachable
only from a QUOTED leading tab. ⚠⚠ **`sheetStore.test.ts`'s own paste-hierarchy
fixture is tab-indented and asserts only `rowsAdded > 0`** — it has been pasting
into the wrong column unnoticed.

### ⛔⛔ "UNREACHABLE" WAS NEARLY WRONG A FIFTH TIME — AND PROBING SAVED IT

`outdent`'s `i < 0` guard versus `i <= 0` differs only at index 0, and the easy
argument is *"a parent always precedes its child, so `rows[0]` is top-level and
the next line returns anyway."* **It is false.** `applyRemoteRow` places a row by
its KEY, not by where it arrived — that is the whole point of it — so a
colleague's child op delivered before the parent op lands a row whose `parentId`
names a row this client does not have, and on an empty sheet that row is index 0.
**A probe put one there and `outdent` repaired it.** Under the mutant the repair
is refused and the orphan stays pointing at nothing, invisible in the grid because
`arrange` walks from the roots.
⚠ Its near-twin in `indent` one method away — `i <= 0` → `i < 0` — really IS
equivalent, by an exhaustive three-case argument. **The two look identical and are
not.**

### ✅ THE SIX `equivalent` ROWS, AND WHY EACH IS PROVED RATHER THAN ASSUMED

| row | the proof |
|---|---|
| `indent`'s `i <= 0` → `i < 0` | exhaustive: at `i === 0` the fall-through's loop initialiser is `-1`, so `newParent` stays undefined and the next line is the same `return sheet` |
| `moveRow`'s two `direction < 0` → `<= 0` | the parameter is typed `-1 \| 1` and all FOUR call sites pass a literal; `0` is the only separating value and no caller can produce it |
| `moveRowTo`'s `&&` → `\|\|` | the two operands are the SAME PROPOSITION — `childrenOf` is `filter(r => r.parentId === parentId)`, so `here >= 0` ⟺ `row.parentId === parentId`. `a && a` and `a \|\| a` are the same test |
| `pasteAt`'s `depth >= 0` | at `depth === 0` the true branch reads `stack[-1]`, which is `undefined`, and `?? null` yields exactly what the false branch returns |
| `pasteAt`'s key-minting ternary | ⚠⚠ **NOT equivalent by inspection — measured.** It really does mint different key strings. But they are declared PROVISIONAL by the code and `reconcileOrders` runs unconditionally before the state is set. Measured both ways on four fixtures, one whose existing keys sort ABOVE anything the mutant can mint: identical rows, order, parenting and key-ORDER every time. A test pinning the strings would pin the key minter |

### ⛔ THE ONE ROW THAT IS NOT A TEST — AND IT IS THE DOM DECISION AGAIN

`openFile`'s `!opened.json && opened.path` → `||` is **wrong and reachable in the
product**: `platform/file.ts`'s web branch returns `json: true` together with
`path: file.name`, so under `||` a recent-files entry is stored pointing at a bare
filename that cannot be reopened — exactly what the guard's comment says it
prevents. ▶▶ Reaching it needs a DOM, because `files.open()` builds an
`<input type="file">`. **Filed `unmounted`, and it is the same one decision the
ten React rows wait on, arrived at from a different direction.** ⚠ `sheetStore.ts`
already records the class at `openRecent`: *"a unit test cannot reach it without
mocking `files.openPath`. Written down rather than assumed."*

### ▶▶ WHAT THE TESTS PIN THAT IS ARGUABLY WRONG

`indent` refuses a TOP-LEVEL row whose predecessor is deeper — `S` cannot be
indented under `P` in `P / Q / R / S`, even though `P` is its immediately preceding
sibling — because `row.parentId` is `null` and `ancestorsOf` never yields a row
with a null id, so the backward scan breaks at the first nested row.
⚠ The limitation is **already recorded** in `sheetStore.test.ts`'s own comment
(*"pre-existing behaviour, not D14's — noted rather than worked around"*). What was
missing is an ASSERTION: the mutant CHANGES the limitation and nothing went red.
▶▶ **Whether it should stand is a product decision. It is pinned so that changing
it is deliberate — see `store/rowMoveEdges.test.ts`.**

## ▶▶ SWEEP FIFTEEN — `sync/`, 2026-09-02. Read this before quoting a number

**Superseded — see sweep seventeen above. At sweep sixteen's close this read:**
**3 open · 37 equivalent · 11 unmounted · 233 closed · 6 gone · 290 rows.**
⚠ **The `verified` stamp still reads 2026-09-01 and that is deliberate** — it names
the last full `--verify` run over every row, and sweep fifteen did not re-run the
other 281. The nine new rows were each proved individually: every `closed` one has
its recorded mutant re-applied and the new test watched failing, and every
`equivalent` one has its argument and an exhaustive control in the test file.

### ⛔⛔ SWEEP FIFTEEN'S REAL FINDING IS A FILE THE INSTRUMENT CANNOT SEE

`sync/` returned **9 survivors of 56 — 16%**, the best rate in this record, and the
directory is genuinely well tested. **But `protocol.ts` generated ZERO mutants**, and
the per-file coverage line does not list it at all — it simply is not there. The
sweep's operators are comparisons, arithmetic and `&&`, and 231 lines of Zod
declarations contain **none of them**. `permissionsApi.ts` (97 lines) and
`commentBridge.ts` (78) are in the same position; both have real test files, and
`protocol.ts` had none.

⛔⛔ **AND THE GENERATOR WAS UNDERCOUNTING — 27 OF THESE 290 ROWS ARE COMPOUND.**
`String.replace` was called with a `/g` regex, which replaces EVERY occurrence on
the line, so a line carrying an operator twice produced ONE mutant with BOTH
changed. ✅ Fixed 2026-09-02 to mutate one occurrence at a time. **`sync/` goes
from 56 generated to 77 — which is exactly what the queue had estimated and this
session first wrote down as wrong.**
### ✅✅ THE SECOND FULL `--verify`, 2026-09-03 — NO KILL REGRESSED

**47 open · 43 equivalent · 10 unmounted · 1 unreachable · 363 closed · 16 gone ·
37 refused · 517 rows**, `verified` **2026-09-03** and EARNED: every row was
re-run, the 357 closed ones included, which is the only way a regressed kill
surfaces. **None had** — and none of the 43 equivalents was killed either.

⚠ The record had grown **354 → 517 rows** since the previous full pass, so 163
rows had never been through one, and roughly twenty test files had landed in
between. That is precisely the condition under which a kill regresses unnoticed.

#### ▶ SEVEN ROWS MOVED, AND EVERY MOVE IS AN IMPROVEMENT

**Six `refused` → `closed`**, five of them in `render/grid/group.ts` (the `asCell`
type guard and §4.8's start/finish ladder) and one in `keys/defaults.ts` (a `when`
clause). ▶▶ **These were previously caught ONLY by a gate — `tsc` or
`command-register --check` — and are now caught by a behavioural test.**
`refused → closed` is the stronger classification, and it is what sweep twenty-one
and twenty-two's tests bought beyond their own targets.
⚠ One `refused` → `gone`: `ui/uiScale.ts:107`'s line no longer exists.

#### ⚠ 26 AMBIGUOUS-LINE WARNINGS, ALL RESOLVED CORRECTLY — INCLUDING THE HARD ONE

`conductor/actions.ts:2289`'s text has **three** identical sites (2289 / 2572 /
3169) carrying **two** recorded rows — one `closed`, one `open`. The pass took
`:2289` for the `:2289` row and `:3169` for the `:3169` row. **Had it taken
`:2289` twice it would have re-verified a closed row as though it were the open
one**, either hiding a regression or inventing one. That was the single real risk
in this pass and it resolved right.

✅ **8 line numbers refreshed, all in `output/plot.ts`** — the paginator fix added
four lines above them, and every shift is exactly four. A rotted number correctly
re-anchored is what `--verify` is for.

⚠⚠ **MY OWN TRACKER FLAGGED ONE WARNING AS SUSPECT AND WAS WRONG.** It reads the
record to find rival rows — but `--verify` REWRITES the record, so after the pass
it was comparing a match against the post-refresh numbers, which is circular. **An
instrument that reads state the thing it is checking has just rewritten is
measuring itself.** Read the pre-pass record from git instead.

### ▶▶ SWEEP TWENTY-THREE — `actions.ts` SLICES 3 AND 4, 2026-09-03

**73 open · 43 equivalent · 10 unmounted · 1 unreachable · 331 closed · 15 gone ·
44 refused · 517 rows.** Suite **3218 / 0 / 0**, unchanged — this sweep measured.

`SLICE 3/4 — mutants 120..179` and `SLICE 4/4 — mutants 180..239`, meeting exactly
where slices 1 and 2 stopped. **`conductor/actions.ts` is now fully measured, and
so is every other file this instrument can see.**

#### ✅ THE HEAD IS CLOSED — 26 of the 73, in four actions

**47 open · 43 equivalent · 10 unmounted · 1 unreachable · 357 closed · 15 gone ·
44 refused · 517 rows.** Suite **3218 → 3237**. All 26 controls proven red.

The 73 group by owning action into a steep head and a long tail — **four actions
carry 26, nine carry 43, and the remaining 24 carry one or two each.** The head
was taken first because it is four test files for a third of the block; the tail
costs a fixture per row.

- **`schedule.setCalendar` (8)** — §4.1's one-fact-one-answer rule. With shifts
  present the working day's length is DERIVED, so a stored `hoursPerDay`
  disagreeing is the pair this codebase has been bitten by twice. Eight mutants
  across four lines — the guard, the comparison, and BOTH conditional spreads.
  ⚠ **A guard over two identities needs a fixture per combination**: shifts alone,
  hours alone, both agreeing, both disagreeing. Any one alone leaves at least
  three of the eight untouched.
- **`history.export` (8)** — every survivor here produces a file that LOOKS right.
  The source guard needs three fixtures, because live-with-a-room,
  live-without-one and not-live are three different states — and under `||` the
  export does not merely mislabel itself, it dereferences a null room.
  `Math.max(fileTotal, entries.length)` weakened to `min` reports a display window
  as the whole record. And the row-number and column-name lookups point an
  auditor at whatever sits there now.
- **`view.barLabel` (5)** — and its copy of the id-or-name idiom is **the fourth
  in this file**, the case that proves a text-keyed record cannot tell the sites
  apart: the identical mutant is `closed` at `:2289` and was live here.
- **`column.setHeaderStyle` (5)** — ⚠⚠ **its existence check is invisible on every
  column that EXISTS.** The result of `columns.find((c) => c.id === id)` is never
  used again — the write and the read-back both go through `id` — so an inverted
  find returns a neighbour, the guard passes, and the action behaves normally.
  It shows only on an id that does NOT exist, where the guard is the whole point.
  **A guard whose result is discarded can only be tested on the input it exists to
  reject.**

#### ▶ WHAT IS LEFT: 47 rows, 29 actions, and the density has gone

`view.addPeriodBand` 4, `keys.bind` 4, then `output.exportSvg`, `schedule.rowDetail`
and `schedule.exportStatus` at 3 each — **17 rows in five actions**. After that,
24 actions carrying one or two rows apiece. ⚠ **The middle is still worth taking
in one block; the tail is a fixture per row and should be priced as such.**

#### ⛔⛔ THE FILE'S SECOND HALF IS MARKEDLY LESS COVERED THAN ITS FIRST

| slice | mutants | survivors | rate |
|---|---|---|---|
| 1/4 | 1..59 | 33 of 62 | 53% |
| 2/4 | 60..119 | 31 of 60 | 52% |
| **3/4** | **120..179** | **37 of 60** | **62%** |
| **4/4** | **180..239** | **36 of 60** | **60%** |

⚠⚠ **Do not read the two halves as one rate.** The first half sat at ~52% across
two independent slices; the second sits at ~61% across two more. **73 survivors of
120**, spread evenly from line 3079 to 5965 rather than clustered — this is not a
pocket of weak testing but a whole half of the file.

#### ✅ NO KILL REGRESSED — and the check that says so nearly got it wrong

Every survivor was compared against the existing record. **One matched a `closed`
row by TEXT** — `columns.find((c) => c.name.toLowerCase() === needle)` — which
would have been a kill regressing. **It is not.** The fresh survivor is at
**:3169** and the closed row is at **:2289**: the column id-or-name idiom has
**FOUR sites** in this file, and a text key collapses four distinct mutants into
one.

⛔⛔ **THE FIRST VERSION OF THE MERGE SILENTLY DROPPED THAT SURVIVOR** as a
duplicate. ▶▶ **A survivor key must include the SITE, not just the text** —
`rel + line + to`, not `rel + from + to`. Line numbers rot, but they are accurate
*within* a run against the current tree, which is exactly the window a merge
operates in. ⚠ This is the fourth time in two days that a duplicated idiom in this
file has defeated an instrument keyed on text alone.

### ▶▶ SWEEP TWENTY-TWO — `keys/` AND `common/promptParam.ts`, 2026-09-03

**0 open · 43 equivalent · 10 unmounted · 1 unreachable · 331 closed · 15 gone ·
44 refused · 444 rows.** Suite **3215 → 3218**.

**97 mutants, 66 killed, 27 refused by an `npm test` gate, 4 survivors — 4%, the
best rate in this record by a wide margin.** All four classified: 3 killed, 1
proved equivalent, all four controls as classified.

#### ⛔⛔ THE GATE FILTER TURNED 32% INTO 4%, AND THAT IS THE MEASUREMENT

**26 of `defaults.ts`'s 32 mutants are refused by `command-register --check`.**
The keymap's content **IS** the generated register: change a chord or a command
name and `COMMAND_REGISTER.html` changes, and that gate byte-compares it inside
`npm test`. One more was refused by `tsc`.

▶▶ **Without the survivor gate filter added on 2026-09-02, this sweep would have
reported 31 survivors — 32% — and 27 of them would have been chased for nothing.**
That is the clearest measurement yet of what that filter is worth, and it arrived
on a directory the filter had never seen.
⚠ **A declarative table guarded by an ARTEFACT CHECK is correctly guarded.** Do
not write behavioural tests for `defaults.ts`; the mutants describe changes the
suite already catches.

#### ▶ THE THREE KILLS, AND WHY TWO OF THEM WERE INVISIBLE

- **`registry.ts` — `conflicts()` reported every bound chord as a conflict.** The
  existing caller could not see it: `ambiguous()` takes `conflicts()` and filters
  again to chords resolving to two different COMMANDS in one context, so a report
  containing *every* chord still narrows to the same empty set. ▶▶ **A guard has
  to be asserted where it is MADE, not where its output happens to be filtered
  again.**
- **`chord.ts` — a stray trailing `+` became a parse failure.** `keybindings.json`
  is hand-edited, and the function's own docstring says `null` exists so a
  malformed line is *reported*; the mutant turns tolerable input into that report.
- **`chord.ts` — every multi-character key outside `DISPLAY_KEYS` was SHOUTED**
  (`Ctrl+PLUS`). ⚠⚠ **Nothing in the shipped keymap can see this**: every
  multi-character key it binds is in `DISPLAY_KEYS`, and `F2`/`F9` title-case and
  upper-case alike. It is reachable only because `keybindings.json` is
  user-editable and `normalizeKey` passes an unrecognised name through lowercased.

#### ✅ THE EQUIVALENT

`when.ts`'s tokeniser bound: at `j === src.length` the scan reads `undefined`,
runs the body once more, and `slice(i, length + 1)` is the same string as
`slice(i, length)`. Verified across 17 expressions × 7 contexts through
`parseWhen` and `clauseTerms` — identical. ⛔ Keep the bound.

⚠ **`keys/index.ts` generated ZERO mutants** — a re-export barrel, joining
`sync/protocol.ts` and the others this instrument structurally cannot see.

### ▶▶ SWEEP TWENTY-ONE — `render/` AT ITS FULL 218, 2026-09-03

**0 open · 42 equivalent · 10 unmounted · 1 unreachable · 328 closed · 15 gone ·
18 refused · 414 rows.** Suite **3187 → 3215**. All 35 classified: **28 killed,
7 proved equivalent, and all 35 controls behaving as classified** — the kills red,
the equivalents asserted to stay GREEN.

#### ⛔⛔ TWO OF MY OWN TESTS PASSED WITHOUT DISCRIMINATING, AND THE HARNESS SAID SO

`grid/group.ts`'s date summary carries a min/max ternary and a blank-date filter.
My first tests for both **passed and proved nothing**:
- asserting `start < finish` holds even when min and max are **SWAPPED**, because
  a group's latest start still precedes its earliest finish;
- the blank-date filter cannot be seen unless the blank sits in a group that has
  **other dates** — mine put it in a group with none.

▶▶ **The fixture was rebuilt so each guard CAN fail** — two real dates in one
group, a blank beside two real dates in another — and the assertions now name the
**values** rather than their ordering. ⚠ This is the same shape as `groupKeysFor`
in sweep twenty, one file over: **a passing assertion about the right property is
not coverage of it**, and only re-applying the mutant tells you which you have.

#### ⚠ AND `hitTest.ts` GAVE UP SEVEN MORE AFTER THREE WERE CLOSED HOURS EARLIER

Sweep twenty closed three boundaries in `zoneAt`; the full re-derivation found
seven more in the same function — the bar's top and bottom pixel rows, the end
pixel that decides RESIZE versus CREATE-A-DEPENDENCY, the finish grip's inner
edge, a bar exactly three grips wide, the progress handle's grab radius, and
zoomOut's clamp. **Sweeping a file you have just tested finds the gaps your own
tests left.**

#### ▶ THE SEVEN EQUIVALENTS, EACH WITH ITS REASON

Two guarded against zero before the ternary is reached (and **duplicated**, short
form and long, both guarding); one guaranteed by a `1 | -1` type; one reading one
past an array, where `undefined` never equals a group key; two on a filter that
cannot remove anything, because `at(day)` creates the entry and the same
expression pushes into it; and one early return that is an **optimisation** —
`headerBandHeight(0, …)` returns `HEADER_HEIGHT` anyway, verified over 90 unangled
column shapes. ⛔ **None is dead code and every note says why it must stay.**

**218 mutants, 168 killed, 11 refused by an `npm test` gate, 39 survivors — 18%.**
⛔⛔ **SWEEP TWENTY'S 31% WAS A STRIDE SAMPLE OF 45 AND WAS NOT REPRESENTATIVE.**
`CAP` defaults to 45 and I did not set it; the sample over-reported the rate by
more than half again. **Quote 18%.** ⚠ A strided sample is not a random one — it
takes every *n*th mutant in file order, so it over-weights whatever happens to sit
at that stride.

✅✅ **NONE OF SWEEP TWENTY'S TWELVE KILLS REAPPEARED**, so those tests hold under
a full re-derivation of the directory. **The only two recurrences are the pair
proved EQUIVALENT — which survive by definition, and whose reappearance is the
evidence that the equivalence classification was right rather than a mistake.**

⚠ 8 more rows were refused by a gate, taking the refused total to 18. The filter
keeps earning its place on directories it has never seen.

▶ **The 35 open cluster where the code is densest**: `hitTest.ts` 7,
`timescale.ts` 7, `calendar/layout.ts` 6, `grid/group.ts` 5, then singles across
`board/`, `barLabels`, `selectionSpeech`, `viewport`, `navigate`, `layout` and
`rowModel`. ⚠ Four of those files were classified only hours earlier — **sweeping
a file you have just tested finds the gaps your own tests left**, which is this
repository's oldest recorded lesson about this instrument and still true.

### ▶▶ SWEEP TWENTY — `render/`, A DIRECTORY THE RECORD HAD NEVER SEEN

**0 open · 35 equivalent · 10 unmounted · 1 unreachable · 300 closed · 15 gone ·
10 refused · 371 rows.** Suite **3168 → 3187**; `build` and `audit` exit 0.

⛔⛔ **THE ORIENTATION SAID `render/` WAS UNMEASURABLE, AND THAT IS TRUE OF SIX
FILES OUT OF TWENTY-THREE.** Only its `.tsx` are blocked by the React-mounting
decision. **The 17 `.ts` modules are ordinary testable code, 16 of them already
carrying test files** — and not one had ever been mutation-swept.

⚠⚠ **I SAMPLED IT BY FORGETTING `CAP`.** The default is 45 and I did not set it,
so the run took a stride sample: **14 survivors of 45, with 173 mutants UNRUN.**
31% is the rate for what was sampled, not for `render/`. The queue command sets
`CAP=200` for exactly this reason. **Slices covering the other 173 are still to
run.** ⚠ 3 more were refused by `tsc` — the gate filter working on a directory it
had never seen.

▶▶ **12 KILLED, 2 PROVED EQUIVALENT, ALL 14 CONTROLS BEHAVING AS CLASSIFIED** —
the kills red, and the two equivalents asserted to stay GREEN, which is the only
way an equivalence claim is worth anything.

#### ⛔ WHAT 16 EXISTING TEST FILES WERE NOT LOOKING AT

- **`viewport.ts` — the today line's date had NO test.** `getMonth() + 1` could be
  `+ 2` and nothing noticed, so §4.3's today line could sit **a month away from
  today on every Gantt in the product**. ⚠ The new expectation is derived
  INDEPENDENTLY via `toLocaleDateString("en-CA")`; recomputing `getMonth() + 1`
  would restate the code and pass under the mutant.
- **`navigate.ts` — `max` is INCLUSIVE**, so weakening `<=` makes **the last row
  of every sheet unreachable by keyboard**. Every existing test navigated within
  the sheet or checked it does not wrap; **none landed ON `max`.**
- **`hitTest.ts` — every test picked a point comfortably INSIDE a zone.** That is
  the right way to say what a zone IS and says nothing about where it ENDS, so
  both ends survived. These decide whether a drag resizes a bar or creates a
  dependency, one pixel apart.
- **`board/layout.ts` — every test let `rowIds` default to the whole sheet**, so
  the branch resolving a NAMED SUBSET was never executed. Inverted, the board
  shows the right shape, the right count and the **wrong task**.

#### ⛔⛔ AND ONE WAS A FIXTURE FAULT IN A TEST THAT ASSERTS THE RIGHT THING

`group.ts`'s `groupKeysFor` builds its keys twice — from the column's DECLARED
options, then by walking the rows for anything undeclared. Inverting the tally
empties the first pass, and **the second silently rebuilds the same list in ROW
order**. The existing test asserts `["Groundworks", "Concrete", UNGROUPED]` and
**cannot fail**, because the shared fixture's rows happen to appear in declared
order. ▶▶ **Reverse the rows and the two readings separate immediately** — and
declared order IS the feature: §3.4's dropdown groups read in workflow order, not
in whatever order somebody typed the rows.
⚠ **That is the third time today that "the fixture agrees under both readings"
was the real gap**, after the shadow-count fixture and the three unreachable
notes. **A passing assertion about the right property is not coverage of it.**

#### ✅ THE TWO EQUIVALENTS, BOTH PROVED TWICE

- `hitTest.ts`'s `px > right + EDGE`: differs from `>=` only at
  `px === right + EDGE`, and EDGE is 5 while LINK_HANDLE is 9 — so that point
  always falls inside the link handle and returns on the line above. Case
  analysis over three intervals, plus 4,907 positions across seven bar widths:
  **zero differences.** ⛔ Not dead code — it is what makes a point LEFT of the
  bar a miss, and it becomes reachable the moment LINK_HANDLE drops below EDGE.
- `calendar/layout.ts`'s `weekStart <= to`: `gridRange` always returns
  `to - from ≡ 6 (mod 7)` while `weekStart - from ≡ 0 (mod 7)`, and six is not
  congruent to zero mod seven. **8,179 week starts across 800 anchors and all
  three modes: zero occurrences.** ⛔ Do not tighten it.

### ⛔⛔ A REAL DEFECT CAME OUT OF A SURVIVOR, AND IT WAS NOT THE SURVIVOR

Probing `plot.ts:1264`'s boundary — an ordinary open row — turned up something
the sweep was not looking for: **§12's paginator and its renderer disagreed about
how tall the body is, and rows fell down the gap.**

`layoutPages` packed rows into `contentHeight - headerHeightPx`. `plotPage`
clipped them at `contentHeight - header - legend - footer`. So the paginator
assigned each page **more rows than the renderer would draw**; the renderer
rightly refused to draw into the legend band — it positions the legend at
`bodyY + bodyH` exactly — and because the next band began after them, **those rows
appeared on NO PAGE AT ALL.**

⚠⚠ **`footerHeight` is derived from the footnote type size and is never zero**, so
this reached every template long enough to paginate. Measured on a4 landscape:

| rows | pages | rows on no page |
|---|---|---|
| 32 | 1 | 0 |
| 33 | 1 | **1** |
| 35 | 1 | **3** |
| 37 | **3** | **3** |
| 42 | 3 | **3** |

⛔ Not an edge case: 37 rows across three pages still lost three. No gap, no
error, nothing on the page to say so — **exactly what `layout.ts`'s own `rowBands`
docblock already calls out as breaking invariant 8**, in a function that had the
principle written above it and the bug inside it.

✅ **Fixed**: `legendHeightPx` and `footerHeightPx` are now REQUIRED on
`LayoutInput` and subtracted from the body. Required, not optional, because a
caller forgetting one is precisely how it arrived. Four functional lines; the
suite moved 3167 → 3168 and **no existing golden-output test changed**, which is
itself evidence that nothing was relying on the old packing.
✅ Guarded by `output/plotBodyBoundary.test.ts`, which sweeps row counts either
side of a page boundary — the loss was invisible at 32 rows and three deep at 35,
so a single count is as likely to sit in the gap as in the defect. Both controls
proven red: reverting the subtraction, and the original `>` → `>=` clip.

▶▶ **THE TRANSFERABLE PART: the survivor was a signpost, not the destination.**
Chasing one open row into its geometry found a live defect two layers away that
no mutant described. ⚠ The mutation record measures whether the SUITE notices a
change; it cannot tell you the code was wrong before anybody changed it.

### ✅✅ ZERO OPEN — AND READ THE NEXT PARAGRAPH BEFORE QUOTING THAT

**0 open · 33 equivalent · 10 unmounted · 1 unreachable · 288 closed · 15 gone ·
7 refused · 354 rows.** Suite **3123 → 3167**; `build` and `audit` exit 0.
Every row this record holds is now classified, with every kill's control proven.

⛔⛔ **"ZERO OPEN" MEANS THE RECORD IS CLASSIFIED, NOT THAT THE CODE IS TESTED.**
It counts mutants that have been GENERATED AND RUN. `conductor/actions.ts` slices
3 and 4 — **mutants 120..239, half the file** — have never been run, and whole
directories have never been swept at all. ⚠ At the observed 52% the next slice
alone should return ~30 survivors. **A future session that reads this number as
"the tree is done" will be wrong by more than the number itself.**

#### ⛔⛔ THREE ROWS SAID THEY WERE UNREACHABLE AND ALL THREE WERE WRONG

Each had a written note explaining why no test could reach it. **Every one named
the wrong obstacle**, and in each case the real one was smaller.

- **`plot.ts:1264`** — *"needs rowHeightPx to divide bodyHeight exactly, and
  neither is settable from a template"*. Neither is settable DIRECTLY, but
  `page.margin`, `page.dpi` and `type.cell` move the body height and the row pitch
  **independently**: a sweep of 324 configurations found **five** that land the
  division exactly. The defect is a row that silently does not print — 383 ops
  become 377, and the grid line under the missing row is still drawn.
- **`outputStore.ts:246`** — *"not reachable without a spy on `configSave`… an
  injection point this store does not have"*. `configSave` needs no spy: with no
  Tauri it writes to `localStorage`. The real obstacle was that **Node has no
  `localStorage`**, so the write threw and the `catch` swallowed it. Supplying the
  environment it already targets was enough.
- **`profilesStore.ts:118`** — *"only reachable with the dock bridge running"*.
  **The opposite is true**: headless, `captureDock()` returns null, so the argument
  is not bypassed — it is the ONLY thing consulted. ▶▶ What actually hid the mutant
  was **the fixture**: two profiles saved without arranging their docks both carry
  the shipped default, so looking up the right profile and the wrong one return
  DIFFERENT objects with IDENTICAL docks. Give them different docks and the
  readings come apart at once.

▶▶ **THE PATTERN: "UNREACHABLE" WAS THREE TIMES A STATEMENT ABOUT THE FIXTURE,
DRESSED AS ONE ABOUT THE CODE.** This repository's own rule — *suspect the
fixture* — applies to the notes explaining why something cannot be tested, not
just to tests that pass too easily. ⚠ A written argument for unreachability is
still a claim, and it should be re-derived rather than inherited.

#### ⚠ ONE ROW IS GENUINELY UNREACHABLE, AND IT HAS ITS OWN STATUS NOW

`actions.ts`'s `HOT_REEXECUTION` guard is `unreachable`, a new status. Under every
instrument here both readings are false — `import.meta.hot` is undefined outside
Vite, and the line runs before any registration. ⛔ But it is NOT `equivalent`: in
the dev server the mutant makes `window.location.reload()` fire on every first
load, an infinite reload loop. **The operator is load-bearing and must not be
"simplified".** ⚠ It is also not `unmounted` — that status names ONE open decision
about mounting React and all its rows are `ui/*.tsx`; folding a non-React row in
would quietly falsify that count.
▶▶ **A route in exists and was NOT taken:** extracting the predicate to a pure
exported function would make it directly testable without changing behaviour.
That is a product-code change to a guard whose documented failure mode is silent
— *"the landed fix looks inert"* — so it is left as a decision rather than made in
passing.

#### ▶ AND ONE OBSERVATION THAT IS NOT A SURVIVOR — WORTH A LOOK

Probing the `plot.ts` boundary showed that with the template default
`fitToPages: 1`, adding one or two rows beyond a full page produces **ONE page with
those rows on NO page at all**. That may be intended compression or it may be rows
silently lost from a printout. **Nothing asserts either way**, and
`plotBodyBoundary.test.ts` deliberately does not freeze an answer nobody has
given. ⚠ Recorded here rather than chased.

### ▶▶ SWEEP NINETEEN — THE FIRST FULL `--verify` SINCE 2026-09-01, AND SLICE 2 CLASSIFIED

**8 open · 33 equivalent · 10 unmounted · 281 closed · 15 gone · 7 refused ·
354 rows.** Suite **3123 → 3154**; `build` and `audit` exit 0.
✅ **`verified` NOW READS 2026-09-02 AND IS EARNED**: every row in the record was
re-run, closed rows included, so a kill that REGRESSED would have shown.
**None did — zero equivalents were killed.**

**Open fell 39 → 8.** ✅✅ **Slice 2 is 31 of 31 CLOSED**, every control proven red.
Slice 1 keeps its 5; 3 rows elsewhere are untouched.

#### ⛔⛔ A SEVENTH FALSE-POSITIVE ROW, AND A NEW `refused` STATUS TO HOLD THEM

The full pass refused **7 rows across four directories** — `engine/formula`,
`engine/schedule`, `io/export`, `io/import`, `ui/` — **every one of them by
`tsc -p tsconfig.test.json`.** They were admitted by the older re-check that ran
`tsc -p tsconfig.json`, a different project. **The wrong-tsconfig bug was not one
row in `actions.ts`; it leaked across the whole record.**

⛔⛔ **AND FIVE OF THE SEVEN WERE `equivalent` ROWS CARRYING WRITTEN ARGUMENTS**,
one of them 883 characters of reasoning. The first version of the fix **DELETED
THEM** — which is the failure this tool's own `note`-carrying block already
records making once: *"the status is the cheap half. Anyone can re-derive `open`
by running the mutant again; nobody can re-derive why a mutant cannot be killed."*
✅ **So `refused` is now a status, not a deletion.** The row keeps its note, gains
the gate that refuses it, and gains a line saying any argument above it was
written about a mutant that cannot reach the product — history, not a live
classification. By this file's own rule that a closed row is kept so the next
sweep does not re-derive it, a refused row is what stops the next session
spending an afternoon classifying a mutant `npm test` already refuses.

⚠ **2 rows moved `closed` → `gone`** (`notificationsStore.ts`), and **28 line
numbers were refreshed** across six files — `actions.ts` 8, `permissionsStore.ts`
6, `notificationsStore.ts` 5, `collabStore.ts` 4, `recentFilesStore.ts` 4.
⚠ **7 rows hit "identical lines" warnings**, where the tool matched the nearest of
several textually identical lines. That is the duplicated-idiom problem again, and
it is a standing hazard in `--verify`, not a defect in these rows.

#### ▶▶ THE DUPLICATED IDIOM IS THE FINDING OF THIS WHOLE SWEEP, FOUR TIMES OVER

The control harness refuses an anchor that is not unique, and that refusal — not
anybody reading the file — found every one of these:

| idiom | sites | how many were covered |
|---|---|---|
| `...(f === undefined ? {} : { f })` | 2 (`resource.assign`, `resource.update`) | one |
| `find(x => x.id === ref) ?? find(x => x.name === ref)` | **6** (rules, rule sets, columns ×4) | some halves |
| `durationChanged: before === after ? null : …` | 2 (`assign`, `unassign`) | **only assign** |
| the `deleted:` tombstone flag | 2 (thread root, reply) | neither |

⚠⚠ **`durationChanged` is the one to remember: the sweep recorded `:1981`, the
`unassign` copy — and the test written for it asserted on `assign`.** The anchor
guard caught that the two were different lines; nothing else would have. A test
aimed at the wrong copy of a duplicated idiom **passes, proves nothing, and reads
as coverage.**

#### ▶ THE THREE SHAPES SLICE 2 TURNED OUT TO BE

1. **A twin with one half covered** — every table row above.
2. **A guard over N identities** — `view.timescale`'s `upper`/`lower`, six
   mutants. `{}` cannot see a term inverted inside the `&&`; `{upper, lower}`
   cannot see one inverted inside the `||`. **One fixture per term.**
3. **A boundary nothing lands on** — two of them, each with exactly ONE
   distinguishing input. `TIER_UNITS.indexOf(upper) <= indexOf(lower)`: `month/day`
   passes under both operators and `day/month` fails under both, so **only an
   EQUAL pair separates `<=` from `<`** — and weakened, `day / day` becomes a legal
   timescale. `level <= 0`: the param is `min(0)`, so it differs at **level 0 and
   nowhere else** — measured, 0 rows collapsed as written and 8 with `<`, turning
   §6.8's documented escape hatch into a command that collapses the whole sheet.
   ⚠ **The menu's five items cannot express level 0**, so nothing else in the
   product reaches that line.

⚠ **A lookup twin is NOT symmetric**, which decides what has to be dispatched:
looking up BY ID short-circuits on the first `find` and **can never reach the name
lookup**, so it can never see that half inverted. Only a lookup BY NAME exercises
both.

#### ✅✅ AND THE LAST 7 ARE NOW CLOSED — SLICE 2 IS 31 OF 31

`:2643`, `:2645` (`nameOf`) and `:2969`×3, `:2974`, `:2979` (`rules.applySet`)
were **§3.8 shadow reporting** — "which property is dead, and which rule won it",
the answer to *"why is this row amber"*. **The whole feature was unmeasured.**
One fixture in `conductor/rulesShadowReporting.test.ts` killed all seven, controls
proven.

⛔⛔ **THE COUNT ALONE WOULD NOT HAVE DONE IT, AND THAT IS THE TRANSFERABLE
PART.** `fullyShadowed` filters on `props > 0 && shadowedCount === props`.
Inverting the second half counts the rules that are **NOT** shadowed — and on the
obvious fixture, one shadowed rule and one unshadowed one, **both readings return
1.** The guard would have passed while measuring the exact opposite of what it
claims. ▶▶ **So the fixture carries TWO shadowed, one unshadowed, and one that
paints NOTHING**, which makes the four readings **2, 1, 4 and 3** — all distinct.
⚠ The rule painting nothing is what the `props > 0` term exists for: weaken it to
`>= 0`, or change the `&&` to `||`, and **a rule painting nothing counts as fully
shadowed**, so a standard reports itself dead on arrival because one of its rules
was empty.

⚠⚠ **Both `nameOf` mutants produce a PLAUSIBLE SENTENCE THAT IS WRONG** — one
reports every winner as *"nothing — its columns are not on this sheet"*, the other
names **a different rule**. §3.8 exists so "why is this row amber" has an answer
that names a rule; an answer naming the wrong rule is worse than no answer.
⚠ And `fullyShadowed.length > 0 ? note : undefined` weakened to `>= 0` makes the
note ALWAYS fire, so a standard that applied perfectly announces *"0 of 1 arrived
with every property already set…"*. **§3.8 surfaces the shortfall precisely so
that silence means there was none.**

### ▶▶ SWEEP EIGHTEEN — `actions.ts` SLICE 2/4 RUN, SLICE 1 CLASSIFIED, 2026-09-02

**39 open · 38 equivalent · 11 unmounted · 252 closed · 14 gone · 354 rows.**
Suite **3095 → 3123**; `build` and `audit` exit 0; `register` unchanged at 196
actions / 47 chords.
⛔⛔ **THE `verified` STAMP STAYS AT 2026-09-01, AND THIS SECTION FIRST GOT THAT
WRONG.** The field names **when every mutant was last RUN** — the date of the last
full `--verify` — and sweep eighteen ran two slices and a targeted re-measure of
25 rows, not the record. `--recount` deliberately leaves the stamp alone for the
same reason. **Moving it forward on partial work is the tally-beside-a-list
failure wearing a date**, which is exactly what the stamp exists to prevent.

**Slice 1's 25 open rows are now 19 closed · 1 equivalent · 5 open.** Slice 2/4
ran and returned **31 survivors of 60 — 52%**, which is slice 1's 53% again.

⛔⛔ **THE PARTITION ARITHMETIC IN THE QUEUE WAS STALE, AND THE TOOL SAID SO.**
Three documents said `actions.ts` was **249 mutants** partitioned `1..62 / 63..124
/ 125..186 / 187..249`. The tool's own banner reads **`SLICE 2/4 — mutants 60..119
of 239`**. The file has changed since slice 1 ran — the row-label consolidation
took lines out of it — so **the mutant count is not a constant and a recorded
partition boundary is as perishable as a line number.** Read the bounds the tool
prints; never carry them forward in prose. **Slices 3 and 4 (mutants 120..239) are
still UNRUN.**

⚠ **60 ran, 32 survived the suite, 31 were reported.** The difference is the
tool's own `tsc` re-check discarding one type-non-preserving mutant, working
exactly as its header describes. Neither number is wrong; they measure different
things, and quoting "32" as the survivor count would be.

#### ⛔⛔ THE SWEEP HAD A THIRD FALSE-POSITIVE CLASS, AND IT IS NOW CLOSED

`conductor/actions.ts:2730` was reported as a survivor and **was not one**. The
mutated line is inside a **`description:` string** — `Total Float < 5d` became
`<= 5d`. It compiles, the bare runner is green, and **`npm test` is RED**:
descriptions render into `COMMAND_REGISTER.html`, which
`command-register.mjs --check` **byte-compares** inside `npm test`.

⚠⚠ **The sweep runs the test runner alone — the four `--check` gates and `tsc` do
not run per mutant** (its own line 98 says so, and paying for them per mutant is
the difference between a sweep you run and one you do not). It re-checked each
*survivor* through `tsc`, which is why the class survived: **the re-check named a
fixed thing while `npm test` grew gates that read the mutated lines.** That is the
same way the class escaped the previous two times, when it was called *"type
declarations"* and then *"tsc"*.

✅ **Fixed: the per-survivor re-check now runs EVERY gate `npm test` puts in front
of the runner, PARSED OUT OF `package.json`** rather than hardcoded — so a fifth
gate is picked up without anyone remembering the file exists.
✅ **The corrected re-run of slice 2 caught TWO**: `:2730` by
`command-register --check`, and `:2641` (`id === OVERRIDE`) by
`tsc -p tsconfig.test.json`. ⚠ The old re-check ran `tsc -p tsconfig.json`, while
`npm test` runs `tsconfig.test.json` — **the tool's own docblock had said
`tsconfig.test.json` all along.** Reading the script means the two can no longer
drift apart.
⛔ `:2730` is **deleted from the record, not marked closed.** It was never a
survivor; a row that `npm test` already refuses is not a gap in the fixtures, and
carrying it as `closed` would credit a test that does not exist.

#### ⛔⛔ AND THE FIX WAS WRONG FOR AN HOUR, IN THE WORST POSSIBLE DIRECTION

The first version ran the parsed gates from a bare shell. **`npm` puts
`node_modules/.bin` on `PATH` before running a script**, so
`tsc -p tsconfig.test.json` resolves there and **nowhere else** — from a bare
shell it is `command not found`, which exits non-zero, **which reads as every
survivor refused.**
⚠⚠ **A filter that refuses everything reports zero survivors and looks exactly
like a clean tree.** It was caught by the **KNOWN NEGATIVE** — a real survivor
asserted to get *through* the filter — and by nothing else. The known positive
passed happily throughout.
▶▶ **A filter is only trustworthy when something is asserted to get THROUGH it.**
✅ Both directions are now a committed tool: `tools/gate-filter-control.mjs`,
which **refuses to report if either of its anchors is missing** rather than
skipping it.

#### ⚠ ONE MUTANT CHANGED SIDES BETWEEN TWO RUNS OF THE SAME SLICE

`:2969`'s `length > 0` → `>= 0` was **killed** in the first run and **survived**
the corrected one. Nothing between them touched `actions.ts` or any rule code —
**only test FILES were added.** So its kill in the first run was **incidental to
leftover global-store state from another file, not to any assertion.** It is
recorded as open with that note. ⚠ **An incidental kill is not a kill**, and the
only reason this one is visible is that the same slice was run twice.

#### ⛔⛔ EVERY RECORDED LINE NUMBER FOR THIS FILE HAD ROTTED — ALL 18 OF THEM

The control harness for this session matched mutants **by line number** on its
first run and reported **18 of 18 as "LINE TEXT MISMATCH"**. Not one was right.
The guard that compares the line's TEXT before mutating is the only reason that
was a clean refusal rather than eighteen mutations applied to eighteen wrong
lines with a confident report written from the results.
▶▶ **This is the fourth instrument in three sessions caught by its own control
and none by review.** Match by text. Assert the anchor is UNIQUE before using it.

#### ▶▶ THE FOUR CLUSTERS, AND THE SHAPE EACH ONE TURNED OUT TO BE

1. **Row-anchor exclusivity** (`row.move`) — **a twin with one half covered.**
   The STORE's `moveRowTo` has had ordering-shaped tests since §3.3 and every one
   calls it with a `RowMoveTarget` *already built*. Nothing exercised the ACTION
   that builds that target from three optional params, so the whole translation
   layer was unmeasured. Both handler mutants collapse the ternary to
   `{ endOf: null }` — **the row silently lands at the end of the sheet.**
   ⚠ The refine is a guard over THREE identities, so it now has a fixture PER
   TERM, plus the refusal half (zero, two and three anchors).
2. **Off-by-one row numbers** — `demoSheet()`, because off-by-one is invisible on
   a one-row sheet and invisible in the NAME when names repeat. `schedule.explain`'s
   label is asserted as a **whole string**: its number and its name come from the
   same index, and one mutant moves each.
3. **Five optional-field spreads** — **the twin with one half covered, five times
   over, and the sixth is why it was invisible.** `...(f === undefined ? {} : { f })`
   inverted SWAPS the cases: naming the field omits it, omitting it spreads
   `undefined` which the schema then fills with the default. **So it is visible
   only on a call that NAMES the field with a value the schema would never
   supply.** The old tests passed `units: 50` — killing that one spread — and
   otherwise named NO field, exercising only the `{}` side where mutant and
   original agree.
   ⛔ **The idiom is DUPLICATED**: `resource.update` builds a patch the same way.
   The control harness found that by refusing an ambiguous anchor (`2× in file`),
   not by anyone reading the file. Those four are killed by its existing
   "at least one field" refusal — inverting a spread puts `undefined` keys into
   the patch, so `Object.keys(patch).length` stops being 0.
4. **`windowFrom && windowTo` → `||`, twice** — **a boundary the tests approached
   from both ends and never landed on.** With both dates given the operators
   agree; with neither, they agree. **Only a HALF-GIVEN window distinguishes
   them**, and under `||` the window becomes `{ from, to: undefined }` — where
   `date <= undefined` is `false` and `toDayIndex(undefined)` is `NaN`, so EVERY
   row falls outside a window the caller never asked for, and the action reports
   a level programme or no movement. Wrong in the quiet direction.
   ⚠ Each test carries a **known positive AND a known negative**: a fully-given
   window is asserted to restrict, because "half a window behaves like no window"
   is also true of an action that ignores the window entirely.

✅ **`schedule.windows`' two baseline lookups fell out of cluster 4 for free.**
Inverting either makes BOTH sides resolve to the same baseline, at which point
§5.6 reports itself blocked and moves nothing — so the cluster-4 fixture already
killed them. A direction test was added anyway, because "before/after is the
CALLER's ordering, never inferred from `takenAt`" is a real §5.6 rule with a
silent failure mode.

#### ▶ THE 5 STILL OPEN IN `actions.ts` SLICE 1, AND WHAT EACH NEEDS

- `:153` `Boolean(import.meta.hot) && conductor.has("app.info")` → `||`. **Needs
  HMR re-execution to observe** — under the test runner `import.meta.hot` is
  undefined and both sides are `false`. Closer to the `unmounted` rows than to a
  missing test; **classify it, do not chase it.**
- `:1286`, `:1287` — `date === "" ? null : date` → `!==`, twice. **Setting a
  deadline would clear it and clearing would set `""`.** A real flip; needs a
  test on the deadline action. **The likeliest next kill.**
- `:1400` — `role !== "summary"` → `===`. Needs a fixture with BOTH summary and
  non-summary rows; on a fixture of one kind it is invisible.
- `:1443` — `p.problem !== null` → `=== null`. Same shape.

✅ **`:817` is now `equivalent`, proved empirically rather than argued.** The loop
fills `new Uint8Array(binary.length)`, so `i <= binary.length` runs one extra
iteration writing `NaN` to index `binary.length`. **A canonical out-of-range index
write on a typed array is silently discarded** — no own property, no extension, no
throw. Measured: contents byte-identical, `length` identical,
`hasOwnProperty(String(len))` false, `bytes[len]` reads back `undefined`.
⛔ It is equivalent **only because the array is allocated at exactly
`binary.length`**; the same loop over an independently-sized array would overrun.

### ▶ SWEEP SEVENTEEN — `conductor/`, 2026-09-02 — PARTIAL, AND SAYING SO

**28 open · 37 equivalent · 11 unmounted · 233 closed · 14 gone · 323 rows.**
Of the 28 open, **25 are `conductor/actions.ts` slice 1** and unclassified.

⚠⚠ **`actions.ts` IS ONLY A QUARTER MEASURED.** 249 mutants; slice 1/4 (1–62) ran
and returned **33 of 62 — 53%**, the second-worst rate here. **Mutants 63–249 are
UNRUN**, and the 25 open rows describe a QUARTER of one file rather than the file.
⛔ **Do not read the open count as "what is left in `conductor/`."**

⛔⛔ **SUPERSEDED IN TWO PLACES BY SWEEP EIGHTEEN, ABOVE.** The **249** and the
partition `1..62 / 63..124 / …` are both wrong now — the tool reports **239** and
`SLICE 2/4 = 60..119`, because the file shrank when the row-label rule was
consolidated out of it. And the 25 open rows are now **19 closed · 1 equivalent ·
5 open**. ⚠ The paragraph is kept because it is a dated record; **do not quote its
figures.**

✅ `conductor.ts` + `mcpBridge.ts` (18 mutants) are fully swept and closed — 4
survivors, all of them gaps in tests written the same morning.

⚠ **8 rows went `gone` rather than closed**: the two `actions.ts` copies of the
row-label rule were consolidated into `model/rowLabel.ts`, so those lines no
longer exist. **The rows are kept — a deleted row is a mutant the next sweep
re-derives from scratch.**

### ✅ SWEEP SIXTEEN — `sync/` RE-RUN UNDER THE FIXED GENERATOR, 2026-09-02

All 21 previously-unreachable positions are now measured. **Exactly one hid a real
gap**, and it was in a test written the same morning.

| file | mutants | result |
|---|---|---|
| `presence.ts` | 18 | 0 survivors |
| `serverAdmin.ts` | 6 | 0 survivors |
| `diff.ts` | 12 | 0 survivors |
| `client.ts` | 16 | **1 real gap, closed**; `:231` a tsc false positive |
| transport, bridge, lww, publish, commentClient | 25 | mutant sets provably UNCHANGED — their counts were identical before and after the fix, so no line in them carries a repeated operator and sweep fifteen's results stand |

⛔⛔ **THE ONE GAP IS THE LESSON.** `client.ts:318` matches a conflict on
`sheet && row && column`. The compound mutant flipped both `&&` at once and died
against a fixture whose two conflicts differ in BOTH row and column — so the line
read as covered. Split, the second position survived: *(sheet AND row) OR column*
never reaches its trailing clause for that fixture. ✅ Closed with two conflicts
sharing a COLUMN, dismissing the SECOND.
▶▶ **A conjunction over N identities needs a fixture per TERM — one that matches
that term and misses the others.** ⚠ Its twin at `:254` had all five of its
mutants killed, so the two halves of one duplicated expression came out
differently: **a twin is not covered just because its sibling is.**

⚠⚠ **READ A COMPOUND ROW WITH CARE.** A compound **survivor** is sound: a larger
change went unnoticed, which is the same fact only stronger. A compound **kill is
weaker evidence than a single-operator kill** — the test may have caught one of
the two changed positions and left the other unguarded. ⛔ **21 positions in
`sync/` have still never been run**, so the 16% below is over what the buggy
generator produced, not over the directory.

⚠⚠ **THE TRANSFERABLE RULE: THE SWEEP MEASURES BRANCHING CODE. A FILE WITH NO
BRANCHES COMES BACK "SWEPT" HAVING NEVER BEEN MEASURED.** This is the third member
of the family, after `ui/`'s unloaded modules (a mutant never parsed) and `state/`'s
ratio (test code that exists and asserts nothing). ⚠ **A rate is per-MUTANT, so a
file contributing no mutants cannot move it and cannot lower it either** — 16% is
the rate over the code the instrument can reach, and says nothing about the rest.
✅ Verified with a control rather than assumed: an independent operator count reads
`transport.ts` as 14, exactly matching the sweep's own "14 of 14", and `protocol.ts`
as 0. ✅ `src/sync/protocol.test.ts` now covers the declarative contract — the
`.default()`s, the passthroughs, and the union against `transport.handle()`'s switch.

⛔⛔ **AND THE TWO CONSTANTS THAT GATE EVERY CONNECTION WERE ASSERTED ONLY AGAINST
THEMSELVES.** `transport.test.ts` reads `assert.equal(hello.protocol,
PROTOCOL_VERSION)` — the constant compared with itself, routed through the transport.
It proves the transport FORWARDS the value and says nothing about the value. Both are
hand-mirrored from the servers repo, and `protocol.ts`'s header documents the trap in
bold: the server compares `HANDSHAKE_SCHEMA_VERSION` against the EDITOR's markup
schema, so bumping that major **locks every Sequence client out of every server**,
having changed nothing Sequence uses. ✅ `protocol.drift.test.ts` now reads both from
the sibling checkout. **Neither had ever been compared with anything.**

### ⛔⛔ AND THE SIBLING LOOKUP COULD NOT REACH THAT REPO UNDER ITS OWN NAME

Measured through `siblingPath`, with `amalgative_build` as the positive control:

    MISSING  amalgative_servers/…        <- the GitHub name, oshata/amalgative_servers
    MISSING  amalgative_editor_servers/… <- the name every docblock in this repo uses
    FOUND    amalgative_server/…         <- ~/Dev/Amalgative Server, SINGULAR

`normalise()` folds case, spaces and dashes; it cannot fold *server* into *servers*,
which is a different word rather than a different spelling. **A gate written against
the GitHub name would have skipped silently on the machine this product is built on
— and a skipping drift test is GREEN**, the one failure `siblingRepo.ts`'s own header
exists to prevent. The new gate tries all three names and its skip message says which
it looked for. ⚠ Check the suite's `# skipped` count, not just its pass count.

---

## The 2026-09-01 (third session) measurement, kept for its own figures

**3 open · 34 equivalent · 11 unmounted · 227 closed · 6 gone · 281 rows.**
Suite **3012 / 0 / 0**, `npm test` exit 0 read with `&&`.
✅ **All 211 previously recorded were re-run against the tree — the closed rows
too, so a kill that REGRESSED would show, and none did.** Sweeps thirteen and
fourteen added the other 70.
⚠ **Run `--recount` after editing a status by hand**, and quote the header rather
than this sentence — see the arithmetic note below for why that instruction now
exists.

⛔⛔ **`gone` IS A NEW STATUS AND FIVE ROWS HAVE IT.** A row is `gone` when the
LINE it describes no longer exists, so its old verdict is neither confirmed nor
refuted. **All five are lines this session rewrote** — the two exporters' private
copies of the 0–1 → 0–100 percent conversion, and XER's `status_code` and
`remain_drtn_hr_cnt` moving off the headline percentage onto % Complete
(Duration). Each carries the reason in its `note`. **The rows are KEPT: a deleted
row is a mutant the next sweep re-derives from scratch.**

⛔⛔ **AND THE RECORD'S OWN HEADER DISAGREED WITH ITS OWN ROWS BY FIVE.** Before
this session `verify` built the header from its working arrays and the rows from
a separate merge, and a row whose line had vanished kept its old `closed` status
while being left OUT of the header's arithmetic: the summary read **175 closed
over a file holding 180**, and `2 + 29 + 175` came to 206 against 211 rows.
**A tally beside a list, in the file that IS the list, inside the instrument this
repository built to stop exactly that** — the fifth time this shape has been
caught here. ✅ Fixed: the header is now COUNTED FROM THE ROWS, `writeRecord`
throws if the two disagree, and `--recount` recomputes the header without
re-running anything. ⚠ **It was found by adding up the numbers in the header the
tool had just written**, which is the cheapest check in this file and had never
been done.

▶▶ **THE ENGINE, THE DATA LAYER AND `ui/`'s REACT-FREE HALF ARE SWEPT.** Sweep
twelve's 18 are closed — 17 killed, 1 proved equivalent. Sweep thirteen took
`ui/`. Never swept at all: `state/`, `conductor/`, `sync/`, and the rest of
`model/`.

## ▶▶ SWEEP THIRTEEN — `ui/`, split before it ran, because the split is the finding

⚠⚠ **`ui/` IS 17,911 LINES AND ONLY 1,670 OF THEM CAN BE MEASURED BY THIS
INSTRUMENT.** The split was made BEFORE the sweep, by counting: 16 files are
React-free, 38 are components, and **35 of those 38 are imported by no test at
all** — so a mutant in them is never even parsed. ⛔ **That is not "untested
logic", it is an unloaded module, and the two deserve different words.** Running
one sweep across the whole directory would have produced a single high number
that hid both.

**React-free: 12 survivors of 109 — 11%.** Every file ran `N of N`; nothing
truncated.
**React control: 11 survivors of 12 — 92%.** Twelve mutants, deliberately small,
because the count had already answered the question and what was left was to
prove the count.

⚠⚠ **AND THE CONTROL SHARPENED THE FACT IT WAS MEANT TO CONFIRM.** The single
kill was `SettingsPanel.tsx:139` — inside `andList`, a **React-free export living
in a `.tsx` file**, which `andList.test.ts` genuinely unit-tests. **So the
predictor is not "is the file React"; it is whether that SYMBOL is reachable from
a test.** `MenuBar.tsx` is "imported by a test" too and both its mutants
survived, because its tests read it as TEXT.

⛔ The eleven are recorded `unmounted`, a status this record did not have.
**They are not `equivalent`** — they change behaviour freely — **and they are not
`open`**, because they are ONE decision (whether this suite mounts React at all)
wearing the costume of 1,065.

### ⛔⛔ THE TWO THAT MATTER: §3.1's CONSENT PROMPT HAD NO TEST

`ui/consent.ts` is 43 lines, React-free, imported by three surfaces, and **no
test file imported it**. Both its mutants survived:

- **`guard === "none"` → `!== "none"`** makes `askConsent` return `undefined`
  for every GUARDED action — and `undefined` means *"nothing to ask, dispatch
  as-is"*. **A guarded action dispatches with no prompt and no consent.** §3.1
  deleted, silently, `npm test` green.
- **`guard === "confirm"` → `!== "confirm"`** swaps the two prompt texts, so
  somebody approving *"sends something outside this project"* is instead shown
  *"nothing is applied until you accept"*. **Consent obtained for a materially
  different act** — and the module's own docblock already records this class,
  from the day the prompt said *"moves many dates"* for an action that moves
  none.

⚠ It was predicted before the sweep ran, by counting imports rather than by
mutating: **a module nothing tests, on the path between a person and an
irreversible action.**

### ⚠⚠ FOUR TWINS, ONE COVERED AND ONE NOT — the shape of the whole day

Every remaining survivor is the same shape, and it is the shape sweep twelve
found too:

| covered | not covered, until now |
|---|---|
| `regions.ts:121` — zero the LEGEND's height alone and its handle goes | `:105` — no test ever zeroed the TITLE BLOCK's height alone; the one that looks like it turns both toggles off AND zeroes both heights, so `&&` and `\|\|` agree |
| `conversionCaveat` — *"the caveat names the number that will be cleared"* | `conversionAppliedNote` — the note a person reads AFTERWARDS, identical pluralisation, no test |
| `inRange`'s FROM bound | `inRange`'s TO bound — the fixture asserts `23:59:59.000` against a bound of `23:59:59.999`, **999 milliseconds short**, and its own docblock calls it *"the off-by-one that matters most here"* |
| `parseSubRange` refusing a backwards range | a SINGLE-DAY sub-range, which `to <= from` would refuse |

⚠⚠ **A test that stops either side of a threshold measures the middle of the
range, not the rule.** `pdf.ts` deciding bold at `>= 600` in two places is the
same failure; so is `coerce.test.ts` asserting 0 and 5 against `min: 1` and never
1. **When a rule appears twice, assert it twice.**

## ▶▶ SWEEP FOURTEEN — `state/`, 46 of 119, and the RATIO PREDICTED THE OPPOSITE

⛔⛔ **`state/` HAS THE HIGHEST TEST-TO-SOURCE RATIO OF ANY UNSWEPT DIRECTORY —
0.93 — AND RETURNED 39%, the second-worst rate in this record.** ⚠⚠ **A stated
prediction was refuted**: I expected the survivors to concentrate in the three
modules no test imports (12 operators between them). **37 of the 46 are in
modules a test DOES import.** A ratio measures how much test code exists, never
what it asserts.

▶▶ **ONE SENTENCE COVERS ABOUT HALF OF THEM.** These stores' tests cover the PURE
parsing helpers and the interesting event paths, and almost never that a CRUD
writer touched the row it was given: `update` mutated to patch every OTHER row,
`remove` to delete everything EXCEPT its target, `find` to return the wrong one —
all invisible. `outputStore.test.ts` tests `parseTemplates` and `mergeShipped`
and never `duplicate`, `update` or `remove`; `permissionsStore` and
`costCodeStore` had no test file at all.

⛔⛔ **THE FOUR THAT DESTROY OR MISDIRECT USER STATE:**
- `recentFilesStore.record` — `filter(r => r.path !== path)` inverted **collapses
  the recent-files list to one entry on every open**, permanently.
- `workspaceStore.setRailPanelHidden` — inverted, **un-hiding one rail panel
  restores every other hidden one**. ⚠ This is the action cited the same day in
  `interface-layout-panel-visibility` as the reason §18.2.1's *"which panels
  exist"* should not get a second door. **The one door had no test.**
- `permissionsStore.addMentionGrant` — `&&` → `||` matches on ANY of person, row
  or sheet, so **mentioning somebody on a second row hands back the grant for the
  first** and they never see the row they were mentioned on.
- `historyStore`'s permissions recorder and `notificationsStore`'s alert recorder
  share a line shape — `a === prevA && b === prevB` — and **both survived**.
  Under `||` each returns early whenever EITHER side is unchanged, which is the
  ordinary case: §13.4's permission history and §5.3's alerts both simply stop.

⚠⚠ **THREE CASES, AND ONLY ONE SEPARATES EACH READING.** For those recorder
lines, *one changed* separates the `||` mutant and *both changed* separates the
`!==` one — the first draft of each test had one of the three and killed neither.
**A guard over two identities needs three fixtures.**

⚠ **`collabStore.onHistory` and `chooserPrefsStore.hydrate` were guards over data
that crossed a boundary**, each carrying a comment saying so, each written inline
where nothing could reach it. Extracted and tested — the same move
`recentFilesStore` needed the same day. **A validator nothing exercises is a
comment, not a check.**

⛔ **Three remain `equivalent` with proofs and two `open` with reasons.**
`outputStore`'s `persistDefault` needs a spy on `configSave`; `profilesStore`'s
`workspaceSnapshot` baseline is only reachable with the dock bridge running.
**Both have their in-memory half covered**, and what is missing in each is an
injection point neither store has — inventing one to suit a test is a change to
the product's shape.

⚠ **The `tsc` gate added in sweep thirteen caught SIX more here**, so it was not
a one-off.

---

⛔⛔ **AND THE SAME OPERATOR IS EQUIVALENT IN ONE MODULE AND A REAL DEFECT IN
ANOTHER.** `to < from` → `to <= from` survives in both `panels/activityLog.ts`
and `panels/subRange.ts`. In the first it is **equivalent**: `from` is a midnight
and `to` is `midnight + DAY_MS - 1`, so equality is unreachable. In the second it
is **real**: those are bare ISO strings, and `to === from` is an ordinary
single-day sub-range that the mutant refuses. **Read the values, never the
shape.**
⚠⚠ **RATES HAVE NOW RUN 9% TO 55%. A MUTATION RATE MEASURES THE TARGET'S
FIXTURES, NOT THE TREE** — the 9% file already tested its boundaries by name and
carried its own controls, and the 55% file had four DCMA points with no
by-ref assertion anywhere. **Do not predict a yield from another file's.**
⚠ Five `equivalent` rows carry no `note` in the JSON (`scheduleXml.ts:76` and four in
`xer.ts`); their arguments are in `xer.test.ts` and the record does not point at
them. **A known gap, not a regression.**

⚠⚠ **SWEEPS EIGHT AND NINE ADDED 41 AND THE RECORD IS AGAIN AT ONE OPEN.**
`engine/schedule/quality.ts` and `engine/levelling.ts` — named by the queue as
never mutated — gave **33 survivors of 60, 55%**, against 44 / 43 / 40 / 51 / 33
/ 40 for the sweeps before them. **That is the worst rate in this record**, and
the file it is worst in is the one whose output a client reads.

⛔⛔ **AND THE INSTRUMENT WAS SILENTLY TRUNCATING.** `CAP` computed
`step = Math.floor(total / CAP)`, which is **1** whenever the pool is smaller
than twice the cap — so `filter((_, i) => i % 1 === 0)` was the IDENTITY and
`slice(0, CAP)` returned a **PREFIX**. Sweeping two files at `CAP=60` ran all 51
of the first and **9 of the second's 26**, and printed only *"generated 77
mutants, running 60"*. ✅ Fixed to sample proportionally across files and evenly
within each, **and to print what it did not run**. ⛔ It was not academic: the
seventeen skipped mutants held **eight** further facts, every one of them past
the ninth. **A sweep that silently skips two thirds of a file you named on the
command line is invariant 8's silent truncation, inside the instrument built to
find it.**

✅✅ **RE-VERIFIED END TO END EARLIER THE SAME DAY — every one of the 111 mutants
the record held AT THAT POINT re-run against the tree, not a tally carried
forward.** ⚠ **The counts in that sentence are the pre-sweep-8 ones and are kept
as the record of that run**: it agreed with the hand-maintained figures
**exactly** — 1 open, 24 equivalent, 86 closed, nothing unlocatable, and **no
equivalence regressed**. The live totals are the 152 above. ⚠ It also relocated three rows —
`scheduleXml.ts` 375 → 387 and 400 → 412, shifted by the docblock the custom-column
fix added — which is the content-based locator doing the job line numbers cannot.

⛔⛔ **AND THAT RUN FOUND A BUG IN THE TOOL ITSELF: `--verify`'s WRITE-BACK WAS
STRIPPING EVERY `note`.** It rebuilt each row field by field and never copied it,
so a pass that confirmed all 111 statuses **silently deleted the argument behind
each of them** — twenty-four equivalence proofs and every "left open because" —
from the one file that exists to hold them. ✅ Fixed to spread the row and
override, and the record restored from `HEAD`.
⚠⚠ **The status is the cheap half.** Anyone can re-derive `open` by running the
mutant again; **nobody can re-derive why a mutant cannot be killed** without
doing the reasoning from scratch. **Rebuilding a record field by field loses
whatever the author forgot to list** — which is this session's own lesson,
arriving one last time in the instrument written to enforce it.

✅✅ **EVERY ONE OF THE 111 IS CLASSIFIED. 86 killed with every control proven to
fail, 24 shown un-killable, ONE still open** — and that one's reason has been
re-tested rather than merely recorded.

⚠⚠ **`plot.ts:861` WAS CLOSED BY BUILDING THE FIXTURE PROPERLY RATHER THAN
FORCING ONE — and it had been left open on a judgement that was wrong.** The
reason written down said a kill meant pinning the multiset of x positions of
vertical lines, brittle enough to be worse than no test. **It did not.** Both
reference points are MEASURED from the plot: `timelineX` from a period band
placed on the first visible day, whose rect starts exactly at the timeline
origin, and the period lines identify themselves by the `opacity: 0.7` the code
gives them and nothing else does.
⛔ The branch is worth understanding: a coarse period clipped off the left of a
tile must not draw its boundary line, because that line would land on the
timeline's own border. Inverted, the mutant draws exactly that one and skips
every OTHER clipped cell — **so the COUNT is unchanged and only the positions
move. A count assertion cannot see it**, which is why the first attempt looked
like it needed pixels.
⚠ **The lesson is about the written reason, not the line. A survivor left open
with an argument is only as good as the argument — re-read them; they are claims
like any other.**

✅✅ **`engine/calendar/calendar.ts` AND `engine/schedule/schedule.ts` ARE AT 0
OPEN** — with both io sweeps and six of nine in `plot.ts`. ⚠ **Seven of the ten
engine survivors turned out to be equivalent or unreachable**, the highest
proportion of any file swept, which is what a heavily-tested engine looks like
from this instrument.

✅✅ **BOTH IO SWEEPS ARE FULLY CLASSIFIED — 0 OPEN.** The interchange exporters
(18) and the importers (26) are carried all the way down: 33 killed, 11 proven
equivalent. **Everything still open is in `output/` and `engine/`.**

⚠⚠ **A SEVENTH SWEEP TOOK THE IMPORTERS: 26 SURVIVORS OF 60 — 43%**, and on this
side of the boundary that reads worse than the same number on export.
`outlineDepth.test.ts` had already written down why: *"Nothing fails, nothing is
reported, and the file opens: the person sees a structure and has no way to know
it is not theirs."* **An export defect produces a file somebody else's tool
rejects. An import defect silently rewrites the user's own programme.**

✅✅ **THE INTERCHANGE SWEEP IS FULLY CLASSIFIED — 0 OPEN of its 18.** Thirteen
killed, five proven equivalent by control. It is the first sweep in this record
carried all the way to nothing outstanding, and the point of saying so is that a
survivor list is only worth keeping if rows can leave it.

⚠⚠ **A FIFTH SWEEP ON 2026-09-01 ADDED 18, AND IT IS THE WORST RATE THIS TREE
HAS PRODUCED: 18 SURVIVORS OF 41.** The interchange EXPORTERS —
`io/export/scheduleXml.ts` and `io/export/xer.ts`, 827 lines — **had never been
mutated**; sweep 2 covered `csv`/`xlsx`/`ics` and stopped. ⛔ **XER is the newest
shipped feature and nothing it writes has been opened in the XER scheduler.**

⚠⚠ **THE CAUSE IS STRUCTURAL AND `xer.test.ts` ALREADY NAMED IT: THERE IS NO
ROUND TRIP, BECAUSE THERE IS NO XER IMPORTER.** Every other interchange format
here is tested by writing it and reading it back. For XER every assertion is one
somebody thought to write — so a field nobody thought of is a field nothing
checks, and the survival rate is what that costs: **44%, against 40% / 51% / 33% /
40% for the four sweeps that had a round trip or an engine behind them.**

⚠ The first pass of the day read **41 open / 30 closed** against a 2755-test
suite. The three that moved are `pdf.ts:103`, `:661` and `:1004`, killed the same
day and written up below — **and re-running the whole record proved they were the
ONLY three that moved**, so the four new tests killed nothing incidentally and
nothing previously closed regressed. That is the point of re-running the closed
rows, and it is the first time this list has been able to say it.

```bash
node tools/mutation-sweep.mjs --verify MUTATION_SURVIVORS.json --stamp <YYYY-MM-DD>
```

⚠⚠ **THE COUNT THAT STOOD IN THREE DOCUMENTS WAS 29, AND IT WAS NEVER
MEASURED.** `NEXT_SESSION_PROMPT.md`, `HANDOFF.md` PART EIGHTEEN and PART
NINETEEN all said *29 located, unclaimed*. Re-running every recorded mutant
against the tree said **41**. The 29 was arrived at by subtracting the day's
kills from the day's survivors — **a tally beside a list**, which is the failure
this repository has now recorded in four separate places and had not yet caught
in this one.

⚠⚠ **AND 30 OF THE 71 WERE ALREADY DEAD.** They were killed by tests written for
their NEIGHBOURS — the minute-axis fixtures took eleven of `schedule.ts`'s
seventeen, the fidelity-report and currency work took seven of `xlsx.ts`'s ten,
and the three earned-value guards went with them. **Nobody knew**, because a
test written to kill one mutant is never re-run against the others.

⛔ **So re-verify before you start, and never trust a count in prose — including
this one.** The 41 above was true on 2026-09-01 and is the first figure here
that was measured rather than derived.

### ⚠ Six were nearly retired by a locator that was too clever

The first verification located each mutant by the **text** of its line rather
than its number — correct, because line numbers rot. Six came back *"no longer
present"*, which would have quietly closed them. **They were duplicated lines**:
the same expression appears twice in the file, and content alone cannot say
which was meant. The locator now uses the recorded number **only to break that
tie**.

⛔⛔ **`pdf.ts` DECIDES BOLD AT `>= 600` IN TWO PLACES** — `:338` on the
standard-14 path and `:661` in `faceKeyOf` on the embedded-face path. **A test
that kills one reads exactly like a test that killed both.** That is what the
duplicate-line case is for, and it was found by the locator complaining rather
than by anybody reading the file.

⚠ The first draft of the kill tested the standard-14 path only and passed. Its
control settled it: mutating `:661` leaves that test GREEN and only the
embedded-face test red, and mutating `:338` leaves the embedded-face test green.
**Two paths, not one line seen twice.** `:338` was never in the recorded 71 — the
sweep samples evenly across a file and had not reached it — so it is a survivor
that was closed without ever having been listed.

---

## ▶▶ THE METHOD, which has now worked eleven times

⚠⚠ **MUTATION HAS NO FALSE-POSITIVE CLASS, which is why it is worth the
wall-clock.** A survivor is a demonstrable gap or an equivalent mutant; it is
never a lead to chase. That is the opposite of the dangling-path sweep this
repository records as **90% false**, and the difference is worth naming: one
instrument produces claims, the other produces facts that still need sorting.

```bash
node tools/mutation-sweep.mjs src/engine/cost.ts src/engine/earnedValue.ts
CAP=60 node tools/mutation-sweep.mjs src/output/pdf.ts
```

⚠⚠ **NEVER RUN THE SUITE WHILE A SWEEP IS LIVE.** The tree is not yours during
it: a mutant is on disk, and `npm test` reads as RED for reasons that are
entirely the sweep's. A session measured exactly that and called it a broken
tree. ⚠ Read source through `git show HEAD:<path>` while one is running — the
working tree is lying to you at that moment.

⚠ The sweep restores every file in a `finally`, so an interrupt leaves the tree
clean — but **`git status` after any run that was killed**, because a SIGKILL
has no `finally`.

⚠ It runs the **test runner** alone, not `npm test`: the four `--check` gates and
`tsc` in front of it do not read the lines being mutated, and paying for them 178
times is the difference between a sweep you run and one you do not. ⛔ The
consequence is that a mutant which would fail `tsc` reads as a SURVIVOR — every
operator is type-preserving so that it cannot happen, and a new one must be too.

---

## ▶▶ WHAT COST TIME, AND WILL AGAIN

⚠⚠ **THE FIXTURE IS THE GAP, NOT THE ASSERTION.** Five times in one day. Every
fixture in this tree gives a row **at most one predecessor**, so every site
combining two bounds was free to be wrong. `demoSheet()` **hides 22 columns**, so
`hidden > 0` and `hidden >= 0` both fire. A currency-only sheet cannot tell *"all
numerics are money"* from *"the money column is money"*. **Suspect the fixture.**

⚠⚠ **A TEST THAT PASSES IN BOTH STATES IS NOT A TEST.** Five were written in one
day and **every one was caught by its own control, never by review.** Proving the
control fails is not a formality; it is the only part of the method that checks
the tester.

⚠⚠ **A CAST IS A CLAIM RATHER THAN A CHECK.** `as DrawOp` hid a fixture writing
`kind: "polyline"` where the union discriminates on `op`.

⚠ **`tsx` DOES NOT TYPECHECK.** A wrong argument type in a test RUNS. Only
`tsc -p tsconfig.test.json`, inside `npm test`, catches it.

---

## ▶▶ WHAT IS STILL OPEN — COUNT IT FROM THE JSON, NEVER FROM A HEADING

⛔ **This heading said "THE 1 STILL OPEN" for long enough to be wrong by 38.** The
number moves every sweep, and a count welded into a heading is a claim nobody
re-reads. The JSON header is counted from the rows; **read it there.**

⚠ Line numbers are a **hint for the reader**; `--verify` locates by the text of
the line and refreshes them. ⛔ **And on 2026-09-02 all 18 recorded line numbers
for `conductor/actions.ts` had rotted at once** — see sweep eighteen. Read the
machine-readable list in `MUTATION_SURVIVORS.json`, which carries the closed rows as well — a closed row is
**kept, never deleted**, because it is the only thing stopping a future sweep
re-deriving a mutant somebody already killed, and the only thing that would show
a kill regressing.

### ✅ CLOSED 2026-09-01 — the PDF trio, and a fourth nobody had listed

All four controls were proven to fail; the tests are at the foot of
`src/output/pdf.test.ts`. Suite **2755 → 2760**.

- **`pdf.ts:1004`** ran **one past the end of an embedded font**, appending a NUL
  byte past its last table. ⚠⚠ **Every existing check on that stream measured it
  AGAINST ITSELF** — `/Length` and `/Length1` are both computed from the string
  that grew, and one byte more is still far smaller than the whole font, so both
  the length test and the subset test went on agreeing. The only reference that
  can see it is the subsetter's own output.
- **`pdf.ts:661` and `:338`** made weight **exactly 600** not bold. `plot.ts:1149`
  writes `weight: i === 0 ? 600 : 400` for the top timescale tier — **the date
  band across the top of every plotted page** — while `pdf.ts` decides bold at
  `>= 600`, and nothing made the two numbers agree. ⚠ Every fixture that had ever
  asked for heavy text asked for **700**, which is bold under both readings: a
  threshold tested only from far away is a threshold not tested.
- **`pdf.ts:103`** rendered **≥ as >**. ⚠ Not cosmetic:
  `engine/schedule/quality.ts` states its acceptance thresholds as `"≥ 90%"` and
  `"≥ 0.95"`, and `> 90%` is a **different criterion** with nothing on the page to
  say so. It survived because the substitution test asserts `≤` and never its
  twin — **a pair tested on one side is a pair not tested.**

### ✅ CLOSED 2026-09-01 — three in XER, where a user of the XER scheduler would have seen them

All three controls proven to fail; the tests are at the foot of
`src/io/export/xer.test.ts`.

- **`xer.ts:269`** made **exactly 100% complete** export as `TK_Active` —
  finished work handed over as in progress, into a format whose own docblock
  says *"the XER scheduler refuses a file whose progress and status disagree"*. ⚠⚠ **The only
  status assertion in the file matched `/^TK_(NotStart|Active|Complete)$/` — the
  SHAPE and never the value** — and `demoSheet()` has no row at exactly 100
  without an actual finish. A row WITH an actual finish is Complete under both
  readings, so the percent has to be the only thing saying so. **The same
  exactly-at-the-boundary miss as `pdf.ts:661`, in another costume.**
- **`xer.ts:272`** emptied `remain_drtn_hr_cnt` on **every activity**, while the
  identical shape one line above — the TARGET duration — was killed by *"DURATIONS
  ARE HOURS, NOT DAYS"*. ⚠ **One of a pair tested is a pair not tested**, the
  third time that sentence was earned in one day.
- **`xer.ts:400`** left the project header with **no start date at all**: on the
  first activity `min` is null, the mutated guard is false, and `t.start < null`
  is false too, so `min` is never assigned. Nothing read that field.

⚠⚠ **AND MY OWN FIXTURE FAILED FOR A REASON THAT HAD NOTHING TO DO WITH XER.**
It wrote the percent as the string `"1"`; `percentToEngine` returns `undefined`
for anything that is not a finite number, so the value never reached the engine
and the row exported 0. **The test failed loudly rather than passing vacuously
only because it asserts the fixture's own precondition** — `phys_complete_pct`
is `100` — before asserting the thing under test.

### ⚠ FOUR PROVEN EQUIVALENT, argued in `xer.test.ts` rather than retried

`xer.ts:382` (the `parentWbs` existence check, whose two readings agree in every
case — **and which proves `row` is a DEAD VARIABLE**), `:386` (the loop starts at
the row itself, whose depth is equal and so fails `< myDepth`), `:400`'s `<=`
(reassigning `min` to a value equal to itself), and `:137` (WBS ids are opaque
handles referenced only through `wbsOf`). ✅ **Each was PROVEN by control** — the
mutant applied, the suite still green — not argued from reading.

⚠ `equivalent` is now a status the record and `--verify` both carry, so these are
not re-listed as open every run. ⛔ **An equivalent that DIES is shouted about**
rather than quietly reclassified: it means the argument was wrong or the code
moved under it.

### ✅ CLOSED 2026-09-01 — the rest of the interchange exporters, and a defect the TEST found

Ten more killed, every control proven to fail. **Suite 2763 → 2772.**

⛔⛔ **`xer.ts:269` HAD A SECOND BOUNDARY AND THE FIRST KILL DID NOT COVER IT.**
The same line reads `pct >= 100 … : pct > 0 …`; mutating the second to `pct >= 0`
makes it **always true**, so **every activity that is not complete exports as
`TK_Active`** — a programme where nothing has started arrives showing everything
in progress. ⚠⚠ **One line, two comparisons, two fixtures needed**, and the
status assertion that stood there matched the shape of all three codes and the
value of none.
⚠ **`demoSheet()` cannot test it and my first draft used it**: all seven of its
activities sit at 0%, so *"an unstarted row is NotStart"* and *"every row is
NotStart"* are the same sentence. **A fixture with one value on a three-valued
axis is not a fixture.** The test now builds 0% / 50% / 100% and asserts all
three.

⛔⛔ **AND WRITING A TEST FOUND A DEFECT THE MUTATION DID NOT.**
`createScheduleSheet`'s first column — **"Task name" — carries no `system`
marker**, so `scheduleXml.ts:375`'s `!c.system` was true of it and **every export
reported one more dropped custom column than it dropped**, blaming a column
written as `<Name>` on every task. ⚠ It surfaced because the new test expected 0
and measured 1. ✅ Fixed by excluding the name column. **A report that overstates
a loss spends the only instrument the user has for judging what a file cost
them** — which is the whole argument `io/fidelity.ts` exists on.

The other eight, each with the reason it had been invisible:
- **`scheduleXml.ts:165`** — task `UID`/`ID` numbering shifted off 1. ⚠⚠ Survives the
  round trip because our importer resolves `PredecessorUID` through whatever the
  file says, so a wholly shifted sequence is self-consistent — **but `<ID>` is
  the row number a desktop scheduler SHOWS, and UID 0 is the project summary.**
- **`scheduleXml.ts:207`** — every `OutlineLevel` one deeper, no row at level 1.
  ⚠⚠ **This is the CSV outline-depth argument coming out the other way.** That
  one is equivalent because only RELATIVE depth builds the parent chain, and our
  importer works that way too. **The schedulers that read the file do not —
  `OutlineLevel` is absolute.** The reader is the difference, and **a round trip can only ever test
  the reader we wrote.**
- **`scheduleXml.ts:283`** and **`xer.ts:255`** — an authored percent dropped. Every
  test exported a SCHEDULED sheet, where the engine's value wins and the authored
  branch is never entered.
- **`scheduleXml.ts:293`** — the `<Manual>` flag inverted onto every automatic row.
  ⚠ Nothing had ever set the scheduling column, so `undefined === "manual"` and
  `undefined !== "manual"` produced the same file.
- **`scheduleXml.ts:375`** twice, and **`:400`** — fidelity-report counts. ⚠ The
  discriminating fixtures are the ones nobody builds: a custom column that is NOT
  Notes, and **a row whose assignment list is present and EMPTY** — which is
  exactly what removing a row's last assignment leaves behind.
- **`scheduleXml.ts:76`** — the non-finite duration guard, reachable only by calling
  the exported function directly. ⚠ **A defensive guard no test can reach is a
  guard nobody knows is broken.** Its `>= 0` twin is equivalent and recorded.

### ✅ CLOSED 2026-09-01 — the importers' silent corruptions

**Suite 2772 → 2775.** Three killed, four proven equivalent by control.

- **`xlsx.ts:168`** inverted **every boolean cell in the workbook** — every
  ticked box arriving unticked and every unticked one ticked, with nothing
  failing and nothing reported. ⚠⚠ **The fixture is the gap:** the `SHEET`
  fixture carries shared strings, an inline string, a formula and outline levels,
  and **not one `t="b"` cell**, so that branch had never executed in any test.
  ⚠ The new test asserts BOTH values, because a mutant that inverts them passes
  any test that only looks at one.
- **`csv.ts:290` and `scheduleXml.ts:216`** are **the same line in two importers** —
  `stack.length = Math.min(stack.length, d)` → `Math.max`, so the parent stack
  never truncates on a dedent. ⚠⚠ **It shows only on a depth JUMP after a
  dedent**, and no fixture had one: with contiguous depths a dedent to `d` can
  only be followed by `d + 1`, whose parent is assigned on the next line either
  way. The discriminating file goes 1, 2, 3, back to 2, then skips to 4 — and an
  outline column is authored by a person in a spreadsheet, so **a skipped level
  is not a contrived input, it is a typo.** Under the mutant that row is parented
  to a node from a branch it never entered.
  ⚠ **A fixture gap in one importer is a fixture gap in both** when the two carry
  identical code, which these do, line for line.

### ⚠ FOUR MORE PROVEN EQUIVALENT — including the one that reads worst

⛔⛔ **`xlsx.ts:177` LOOKS LIKE A SILENT COLUMN SHIFT AND CANNOT GO WRONG.**
`while (cells.length < at) cells.push("")` → `<=` pads one extra — and the pad
lands at index `at`, which the very next statement overwrites with
`cells[at] = text`. Both readings end with the same length and the same values.
**I called it catastrophic on reading it and it is inert**, which is the whole
reason a survivor is classified by control rather than fixed on sight.

⚠ Also `csv.ts:291` and `scheduleXml.ts:217` — `d > 0 ? (stack[d - 1] ?? null) : null`
→ `d >= 0`, where `stack[-1]` is `undefined` and `?? null` yields the same
`null`; **a clarification, not a decision** — and `scheduleXml.ts:208`'s level
normalisation, which is `outlineDepth.test.ts`'s argument arriving in the other
importer.

⛔⛔ **AND `scheduleXml.ts:208` IS THE PAIR THAT MAKES THE POINT.** The IMPORT-side
`- 1` → `- 0` is equivalent, because only relative depth builds the parent chain.
The EXPORT-side `+ 1` → `+ 2` at `export/scheduleXml.ts:207` is a **defect**, because
`OutlineLevel` is absolute in the format and 1 is top. **One operator, one
concept, opposite verdicts on the two sides of the boundary** — and a round trip
sees neither, because it can only ever test the reader we wrote.

### ✅ CLOSED 2026-09-01 — the rest of the importers, and four tests that did not do their job

**Suite 2775 → 2785.** Seventeen more killed, one recorded as unreachable.

⛔⛔ **FOUR OF MY OWN TESTS SURVIVED THEIR CONTROLS AND HAD TO BE REWRITTEN.**
Three simply did not reach the mutant — the fixture had no skipped column, no
mapped constraint without a date, no outline column beside an indented name.
**The fourth was worse: `if (lead) … else assert.ok(true)` asserts nothing in
either branch.** It is the fifth test in this record that passed in both states,
and like all five it was caught by its own control and never by review.

The seventeen, grouped by what each would have cost:

- **Data the user would never see corrected.** `csv.ts:58` makes any column
  containing the word "Yes" a checkbox, so every other value in it stops being
  representable; `csv.ts:69`'s three thresholds (`>= 4`, and two `<=`) decide
  what a dropdown is, and **every existing fixture sat comfortably inside all
  three**; `csv.ts:200` lets leading whitespace in a name override an explicit
  outline column — **the accidental statement beating the deliberate one.**
- **Absent written as present.** `scheduleXml.ts:177`, `:178`, `:193` and `:184` all
  read `if (value && sysId(...))`, and **`sysId(...)` is always truthy** — so
  `||` writes the absent value into the cell anyway. ⚠ A sheet where every row
  carries `0%` and a manual task carries an empty start. **A blank cell and a
  cell containing blank are different things** to the grid, the engine and the
  next export.
- **The report lying in both directions.** `scheduleXml.ts:195` twice — one form
  reports the DEFAULT constraint as lost while silently losing the real ones, the
  other reports a dropped constraint on **every task that has none**. ⚠⚠ Both
  directions need their own row: **a report that cries wolf and a report that
  stays silent are the same defect from opposite ends**, and one fixture can only
  ever be on one side. Also `scheduleXml.ts:240`, counting every zero-lag link as a
  lead into a figure whose own detail says *"DCMA check 2 counts these"*.
- **Read by a person, touching no data.** `csv.ts:151` numbers a headerless
  file's columns from 2, and `csv.ts:167` tells the user *"column 2"* was dropped
  when it was column 1 — **sending them to the wrong place in their own file.**
- **The branch nothing had ever taken.** `xlsx.ts:97` and `:110` are both in
  `firstSheetPart`'s fallbacks. Every fixture is `workbookLike()`, which has a
  workbook, its rels, and a sheet at the conventional `sheet1.xml`, so the
  function returns from the first block and **both fallbacks are dead in every
  existing test.** The module's own docblock says that name *"is a convention,
  not a rule"*; nothing tested the case it was written for. Under `:110`'s mutant
  the fallback returns the first entry ending `.xml` — `xl/workbook.xml` — and the
  importer reads the workbook as a sheet.

### ⚠ UNREACHABLE IS NOT EQUIVALENT, and `csv.ts:314` is the difference

`if (predId && pending.length)` → `||` would write under an `undefined` key —
except it cannot happen: `predecessors` is a system column `createScheduleSheet`
always makes, and `importGrid` builds its own sheet rather than taking a
caller's. ⛔ **That is a guard against a state this function cannot be in, not a
mutant that changes nothing** — and it would become live the moment the function
accepted a sheet. Recorded as `equivalent` with the reason, because the record
has one axis and the distinction belongs in the note.

### ✅ CLOSED 2026-09-01 — six of `plot.ts`'s nine, where a defect is a wrong PICTURE

**Suite 2785 → 2791.** `plot.ts` is where a schedule becomes geometry, so a
survivor here is a wrong picture rather than a wrong number.

- **`:2049`** clamped **every** progress-line point to the last day of the chart,
  so the line runs straight down the right-hand edge whatever the programme is
  doing. ⚠ The comment beside it explains the clamp as a decision — a point off
  the tile still belongs to the line — and **only one end of it was reachable in
  any fixture.**
- **`:1149`** unbolds the top timescale tier and bolds the finer ones, inverting
  the hierarchy the timescale exists to show. ⚠⚠ **This is the plotter half of
  `pdf.ts:661`**: that one made 600 stop counting as bold, this one stops 600
  being written. **Two files, one number, and until today neither end was
  pinned.**
- **`:1718`** swaps the bar shapes — square bars round off and rounded ones come
  out square. ⚠ Nothing had ever plotted with `shape: "rounded"`, so the
  conditional had only ever been evaluated on its false branch.
- **`:801`** drops any period band ending exactly where the chart starts.
  ⚠ `scale.from` was **measured** (2026-01-05, by probing which band draws), not
  assumed.
- **`:1982`** emits a zero-width rectangle when a curtain reaches the right edge
  — nothing in some backends, a hairline in others, which is the "one display
  list, two pictures" split `output/` exists to prevent.
- **`:281`** rejects a date form that fits the column EXACTLY, falling back to a
  shorter one or to the ISO string the function was written to remove.

⛔⛔ **AND ONE MORE OF MY TESTS NEVER REACHED THE CODE.** The first curtain test
plotted with `showToday` and asserted no zero-width rect anywhere — which passed,
because `curtain` was never set and `curtainOps` never ran. **A test that asserts
something true of a page not containing the feature is not a test of the
feature.** Its control said so.

### ⛔ THREE `plot.ts` SURVIVORS LEFT OPEN, WITH THE REASON WRITTEN DOWN

None is equivalent — each changes the page — but each needs a fixture the op list
cannot reach cheaply, and **a brittle assertion on pixel positions would be worse
than none**. `:861` is observable (the original draws a line at the February
boundary and none at the left edge; the mutant does the opposite) but saying so
means pinning the multiset of x positions; the honest fixture is at `scale.ts`'s
tier level. `:948`'s `xOfDay` is read only by `output/annotation.ts`, whose test
supplies its own stub, **so the line has no caller in any test**. `:1264` needs a
page whose rows divide into `bodyH` exactly, and `layoutPages` chooses both.
⚠ Argued in full at the foot of `plot.test.ts`. **A survivor left open with its
reason written down is a different object from one nobody looked at.**

### ✅ CLOSED 2026-09-01 — three in the engine, where a wrong minute moves every date

**Suite 2791 → 2793.**

⛔⛔ **THE CALENDAR'S FIRST DAY WAS NOT A DAY, AT BOTH ENDS.** `calendar.ts:316`
makes `locate` skip `this.from`, so a moment that is already working gets snapped
FORWARD to the next day; `:400` makes the backward scan never examine it, so
`snapBackwardInstant` **throws** instead of finding the working minute sitting
there. ⚠⚠ **No fixture had ever asked about `this.from` itself** — every test in
that file works in March, comfortably inside a window opening on 2026-01-01, so
both ends of the range were free to move by one.
⚠ My first draft used `DEFAULT_CALENDAR`, which **has no shifts and refuses every
question about minutes by design**, so it failed with that refusal rather than
with the thing under test.

⚠ **`schedule.ts:688`** flags a manual row whose date agrees with its logic
perfectly. §4.6's contract is that a manual row is *"never silently accepted and
never silently corrected"* — **a warning raised against a row that is right is a
third failure, not a safe default**, because a user warned about correct rows
stops reading warnings. ⚠ The existing test puts the manual start twelve days
before the logic, comfortably on one side of the comparison.

### ⚠ SEVEN ENGINE SURVIVORS ARE EQUIVALENT OR UNREACHABLE, and the labels differ

**Equivalent** — the mutant computes the same answer: `calendar.ts:350` (the
equality case would mean `absolute` sits on a window start of an in-range working
day, which is what `locate` already returns for), `:373` (the guard above bounds
the answer below `length - 1`), `:405` (only the comparison uses it, and the
differing input is a working minute `locate` returns first); `schedule.ts:623`
(assigning an equal value), `:900` (a `childrenOf` entry keyed outside `work` is
never read), `:944` (**`rollup` returns early on empty `kids`** — without that
early return the mutant would divide by a zero weight and yield `NaN`, which is
why the guard reads as load-bearing).

⛔⛔ **AND `schedule.ts:204` IS UNREACHABLE RATHER THAN EQUIVALENT.** At `n === 0`
the two branches snap **opposite ways** on a non-working day — forward to Monday,
backward to Friday — **which is exactly the defect this record closed at
`calendar.ts:247`**. But `n === 0` arrives only through
`axis.shift(cal, p.es, 0)` and `(cal, p.ef, 0)` for a zero-lag SS or FF link, and
those are points the engine has already snapped. **The difference needs a
non-working `at`, and no caller has one** — it would start mattering the moment
`shift` took a date a user typed.

### ✅ CLOSED 2026-09-01 — the last sweep of the list

**Suite 2793 → 2799.** Eight more killed, five more shown un-killable.

- **`draw.ts:477` and `:489`** cull an op sitting exactly ON the clip edge — a
  polyline whose lowest point is on the top edge, text on the right or bottom.
  ⚠⚠ **On a paginated plot that is every bar at every tile seam**, and
  `clipOpsToRect` fails silently by construction: nothing reports a culled op and
  the page still opens.
- **`scale.ts:179`** makes a year tier cell **730 days**, so one cell covers two
  years of chart and every boundary after it is wrong; **`:220`** swaps `FY 2027`
  for `FY27`. ⚠ **Nothing had ever built a scale with a `year` or `fiscalYear`
  tier** — the fixtures are days, weeks and months, which is what a construction
  programme uses. **A tier nobody plots is a tier nobody tests.**
- **`xlsx.ts:276`**, twice: the workbook's `<dimension>` claims a row and a
  column that were never written. ⚠ **Nothing had ever read `<dimension>`** — it
  is what a reader uses to size the sheet before parsing a cell.
- **`lookahead.ts:171`** drops every task finishing on the day the window opens.
  ⚠⚠ **That is the worst day to drop**: a look-ahead is read to decide what
  happens next, and work finishing on day one is what a site meeting is about.
- **`plot.ts:948`** leaves the chart's first day with no x, so anything anchored
  there silently does not draw. ✅ Reachable after all through a template
  annotation with a date anchor — **the line had had no caller in any test.**

### ⛔⛔ TWO ARE UNREACHABLE, AND ONE OF THOSE IS DEAD CODE

**`cost.ts:143`'s `??` fallback can never be invoked**: line 165 reads
`readers.workingDaysBetween ? workingDaysBetween(…) : …`, so the wrapper runs
only when a reader exists — in which case it *is* the reader.
⚠⚠ **And its `to - from + 1` is exactly the defect the docblock above records
driving having found** — *"costed over EIGHT days instead of its six — a 33%
overcharge on any task spanning a weekend"*. The fix moved the count onto
`nonWorkingDaysInSpan` and **left the old arithmetic behind as an unreachable
default.** ⛔ Recorded rather than deleted: removing it is a source change to a
costing path, not a classification.

⚠ Also unreachable: **`pdf.ts:536`** (`shName` is assigned only when
`op.gradient` is truthy, so `||` reduces to `op.gradient`) and **`ics.ts:167`**
(the engine emits `startAt` and `finishAt` together or not at all).

⚠ And equivalent, proven by control: **`draw.ts:403`** (`fitText` ends
`lo === 0 ? "" : …`, so at exactly the ellipsis width both readings return `""`)
and **`template.ts:716`** (at exactly `MONO_MIN_SEPARATION` the block recomputes
the two lumas to where they already were).

⛔⛔ **AND THE FIXTURE THAT FOUND `draw.ts:403` HAD ITS OWN ARGUMENTS THE WRONG
WAY ROUND.** `fitText(text, size, maxWidth)` puts SIZE before WIDTH; the draft
measured a 5.4pt font in a 10px column. **It failed loudly only because the
expected value was pinned to a MEASURED width rather than a round number** —
which is the cheapest defence available against a fixture that tests nothing.

- **`scale.ts:179`** never checks the length of a year.
- **`pdf.ts:536`** turns `op.gradient && shName` into `||`, on the shading path.
- **`calendar.ts`** holds five, and everything in this product stands on the
  calendar.
- **`draw.ts:489`** and **`:477`** are the op-culling bounds — an op dropped here
  is simply absent from the page, which is the failure mode a green suite is
  worst at seeing.

### ✅ CLOSED 2026-09-01 — the EIGHTH sweep: the DCMA checks, 33 of 33

⚠⚠ **`quality.ts` IS WHERE THE THRESHOLDS A PERSON ACTS ON ARE DECIDED**, and
four of its fourteen DCMA points — **3 (Lags), 4 (Relationship types), 6 (High
float) and 8 (High duration)** — were **never asserted by ref anywhere in
`quality.test.ts`**. That is a structural finding, not a mutation one: it is
visible by grepping the test file. The survivors clustered there rather than
scattering, which is what a coverage hole looks like through this instrument.

⛔⛔ **CHECK 4 HAD NO EFFECTIVE COVERAGE AT ALL — ALL SIX OF ITS LINES SURVIVED.**
One fixture is the whole cause: `healthy()` is all-FS, so `fsPct` was **100** in
every fixture that had links at all, and **100 satisfies both readings of every
comparison in the check** — `>= 90` and `> 90`, `links.length === 0` and
`!== 0`, and a rows list filtering `!== "FS"` or `=== "FS"` is empty either way
when everything is FS. ⚠ **A check tested only from far above its threshold is a
check not tested** — `pdf.ts:661`'s lesson arriving in the module that DEFINES
the thresholds rather than the one that renders them.

⛔ **THREE PUBLISHED `≥` CRITERIA HAD NEVER BEEN MEASURED AT THE THRESHOLD** —
check 4's `≥ 90%`, BEI's `≥ 0.95` and CPLI's `≥ 0.95`. Each is one operator from
being a different criterion with nothing on the page to say so. ⚠⚠ **This is the
same substitution `pdf.ts:103` made when RENDERING `≥` as `>`** — found on the
same day, one layer out. There it changed what a reader saw; here it changes who
passes.

⛔ **`within` IS THE SHARED TOLERANCE GATE FOR EIGHT CHECKS** — 1, 3, 5, 6, 8,
10, M1 and M3 — and every fixture in the file had at most **three** eligible
rows, so `pct` could only ever be 0, 0.33, 0.5 or 1. **Nothing could sit ON 5%,
which is the only place `<=` and `<` disagree.** THE FIXTURE WAS THE GAP.

⚠ **CPLI's only test asserted `typeof c.value === "number"`**, so every
arithmetic mutant in the index survived — the float it reads, the span it divides
by and the threshold it is judged against. **A test that asserts a TYPE is a test
that the code RAN.**

⚠ **DCMA 12 is the one check that is an EXPERIMENT, and both its choices were
untested**: the existing fixture is a three-row chain in which every row is
critical, so *"bump the critical row"* and *"bump all the others"* move the
finish alike, and *"the first critical incomplete row"* and *"the first row"* are
the same row. Killed with a ONE-ROW programme and with a COMPLETE row placed
first.

⚠ **BEI's completion test survived because the only fixture had ONE complete row
of TWO** — and one of two is one of two whichever half you count.

### ⛔⛔ AND WRITING ONE OF THOSE KILLS FOUND A CRASH THE MUTATION DID NOT

⛔⛔ **A 350-WORKING-DAY ROW WITH AN SS SUCCESSOR CRASHED `schedule()` OUTRIGHT** —
`RangeError: … runs past calendar "cal_default"'s window`, on a plain call with
no quality check involved. **349d was fine and 350d threw.** Sixteen months is an
ordinary long-lead item; one SS link beside it was enough.

⚠⚠ **`windowFor` sized the compiled calendar from the FORWARD span alone.** The
backward pass can slide a predecessor's late start out to its SS successor's and
then add the predecessor's WHOLE duration on top, so the window needs the span
**plus the longest single duration**. ✅ Fixed, with the boundary and an FS/FF
control pinned in `schedule.test.ts`.

⚠ **FS and FF at the same duration were always fine, which is why nothing caught
it**: every long-duration fixture in the suite is a CHAIN, so the one link type
that can do this had never been put beside a long row. **THE FIXTURE WAS THE
GAP — in the engine core this time.**

⚠⚠ **Its own docblock already said so**: *"A `RangeError` out of
`WorkingCalendar` means this estimate was wrong, which is a bug here and not in
the caller's data."* It was right, and had been for four months. **A comment can
name its own defect and still not be a test.**

⛔⛔ **AND IT WAS A CLASS, NOT A BUG.** Hunting the shape rather than stopping at
the instance found two more escapes from the same estimate: **the actuals were
the only caller-supplied dates missing from the list the window is sized from**
(425 days back threw, 424 was fine, **and the pad IS 424** — while the same date
as a `constraintDate` always worked, so the difference was the FIELD), and **the
`1.6` scale hard-coded a five-day week and said so** (a one-day week threw at
**108d**).

⛔⛔ **A GENERATOR THEN MEASURED IT: 205 WINDOW FAILURES IN 400 RANDOM PROGRAMMES
— 51% — against the pre-fix engine, ZERO after, identical seed.** Three distinct
shapes, one of which (*"ran before the start"*) nobody found by reading. ✅ Kept
as a property test in `schedule.test.ts`. ⚠⚠ **The negative only means anything
because the control produced 205 positives** — the rule this record states in
four places, applied to its own newest instrument.

### ✅ CLOSED 2026-09-01 — the NINTH sweep: `levelling.ts` in full, 7 of 8

⚠⚠ **This sweep exists only because the cap defect was found.** All 26 mutants,
8 survivors — **every one of them past the ninth**, which is exactly where the
prefix sampler stopped.

⛔ **The date window is INCLUSIVE at both ends and BOTH boundary mutants
survived**, because the existing window test puts the window in **2030**, four
years from the clash: it proves only that a distant window excludes everything
and **cannot see either edge**. Killed with a ONE-DAY window on the conflict day,
so the same date is both `from` and `to`.

⛔⛔ **WHERE A ROW LANDS AND WHAT DELAY IT REPORTS ARE THE SAME EXPRESSION IN TWO
PLACES** — `runEnd + 1` — so a fixture pinning one reads exactly like a fixture
pinning both. **`pdf.ts:338`/`:661` again, in another file.**
⚠⚠ **And neither could be SEEN with the existing fixture at all**:
`clashingSheet()` is two FIVE-day rows, a five-day conflict run ends on a
**Friday**, and *"the day after"* and *"two days after"* are Saturday and Sunday
— **both snapping forward to the same Monday**. A three-day fixture ends the run
on a Wednesday and the two readings become Thursday and Friday.

⚠ **A move that EXACTLY consumes a row's float was judged to exceed it**, so the
DEFAULT *"level within float only"* refused the one move it exists to make and
would report a free-to-level programme as unlevellable.

### ⚠ ONE UNREACHABLE, AND IT SHOULD STAY

**`levelling.ts:291` — `if (delayDays <= 0) break;` → `< 0`.** **UNREACHABLE
rather than equivalent.** The readings part only at `delayDays === 0`, which
cannot arrive: `delayDays` is `runEnd + 1 - task.startDay`; `runEnd` is seeded
from `conflict.date` and only ever moves FORWARD; and `rowId` comes from
`conflict.rowIds`, which `dailyLoad` fills with the rows actually ALLOCATED that
day — so the row spans `conflict.date` and `conflict.date >= task.startDay`.
Hence `delayDays >= 1` on every pass.

⛔ **The guard should STAY.** It would start mattering the moment a conflict
could be raised for a day a row does not occupy, which a resource calendar or a
part-day allocation would introduce. Argument at the foot of `levelling.test.ts`.

### ✅ THE TENTH SWEEP — 3 OF 33, THE LOWEST RATE HERE, AND THAT IS THE POINT

`engine/allocation.ts` and `engine/triangle.ts`, both in full (12 of 12 and 21 of
21 — the tool's new per-file line, which is why that is checkable at all).
**9% survival against `quality.ts`'s 55%.**

⚠⚠ **THAT COMPARISON WAS THE REASON FOR PICKING THESE FILES, AND IT ANSWERED:
the 55% was a property of `quality.ts`'s FIXTURES, not of the instrument.** Both
files here already test their boundaries by name and carry their own controls —
*"one row at 100% is NOT over-allocated — the control"*, *"adding people NEVER
turns a task into a milestone"*. **A mutation rate is a measurement of a test
suite, not of a codebase.**

⛔ **All three survivors were the same shape: a `<= 0` guard that still holds at
exactly ZERO.**

- **`allocation.ts:96`** — `hoursPerDay: 0` **is a valid capacity step**
  (`CapacityStepSchema` types it `z.number().nonnegative()`), and the relaxed
  guard computes `(units / 0) * 100` = **Infinity**. ⚠⚠ **The conversion does not
  FAIL, so `indeterminate` stays false** — `overAllocations` keeps the day and
  **levelling acts on it**. Real dates moved by a division by zero, which is the
  exact failure that module's header exists to prevent, reached by a route it did
  not consider: **zero is a STATED number, not an invented one.** ⚠ Every
  existing indeterminate test uses a resource stating NO hours, which takes the
  `hours === null` branch and never reaches the comparison.
- **`triangle.ts:242`** — `if (unitsAfter <= 0) return null;` **appears twice and
  only the Fixed Work copy was tested.** The other writes
  `workDays(durationDays, 0)` = **0**, so unassigning the last resource from a
  Fixed Duration row **wipes the recorded work** while the duration correctly
  stays put. **ONE OF A PAIR TESTED IS A PAIR NOT TESTED — the fourth time in
  this record.**
- **`triangle.ts:265`** — `storedWork > 0` vs `>= 0` part **only** at zero on a
  **ONE-DAY** row, because `stillDescribes` reduces to `1 === durationDays`.
  There the mutant both refuses to lengthen the row and reports its work as 0.

### ✅✅ THE ELEVENTH SWEEP FINISHES THE ENGINE — 38 of 88, and the whole comparison layer

`engine/formula/parse.ts` and `evaluate.ts`, both in full. **43% survival, second
only to `quality.ts`.** ▶▶ **NO ENGINE FILE HAS NEVER BEEN MUTATED ANY MORE.**

⛔⛔ **EVERY COMPARISON OPERATOR IN THE LANGUAGE SURVIVED** — `=`, `<>`, `<`,
`>`, `<=`, `>=` — including **the `case "<=":` LABEL** rewritten to `case "<":`.
`<` and `<=` agree everywhere except on EQUAL operands and no fixture had any, so
**`a <= b` never appeared in a test at any layer**: not in `applyBinary`, not in
the parser's comparison list, not in the tokenizer's `OPS` array, where
shortening `"<="` made it lex as `<` then `=`.

⚠ Fourteen tests covered **646 lines**, and they are FEATURE-shaped rather than
BOUNDARY-shaped: one carried the whole precedence chain in two expressions.

⛔ Inverting the boolean literal **flips `true` and `false` in every formula in
the sheet**. `MIN` and `MAX` were interchangeable. `nums()` filtering blanks with
`||` instead of `&&` turns every empty cell into a **0**, so the minimum of a cost
column with one blank reads as free.

⚠⚠ **COUNTIF SURVIVED MY OWN FIRST KILL.** Phase A's children cost 1000 and 250,
so one matches and one does not — **counting the WRONG half gives the same
answer**. Phase B has a single child, the only shape that can tell them apart.
**THE FIXTURE WAS THE GAP**, in the test I had just written to close a gap.

⚠ Three parser mutants lived because **`assert.throws(fn, FormulaError)` passes
for ANY `FormulaError`**. They change WHICH error a user reads, so the kill is
asserting the MESSAGE.

⚠ And a correction to my own assumption, worth keeping: **`="5" + 1` is the
string `"51"`, not 6.** This language CONCATENATES on strings, so the route into
`num()` is a function — which is also where a real sheet meets a text-typed
number.

### ⛔⛔ THE INSTRUMENT DENIED HAVING A FALSE-POSITIVE CLASS, AND HAS ONE

`tools/mutation-sweep.mjs` said *"MUTATION HAS NO FALSE-POSITIVE CLASS"* and
*"every operator is type-preserving so that it cannot happen"*. **True inside an
EXPRESSION, false inside a `type` declaration.** Mutating
`type BinaryOp = … | "<=" | ">=";` changes only a TYPE, and the bare runner the
sweep uses cannot see it.

✅ **Measured, not argued**: with that mutation the runner exits **0 with 14
passing**, while `tsc -p tsconfig.test.json` — which `npm test` runs and the
sweep does not — exits **2** with `TS2678`. **`npm test` catches it; the sweep
cannot.** Type declarations are now skipped by brace depth and the claim is
corrected. ⚠ Surgical: `parse.ts` generates **46** mutants rather than 48, and
`quality.ts` (51), `levelling.ts` (26), `allocation.ts` (12), `triangle.ts` (21),
`evaluate.ts` (40) and `plot.ts` (149) are all unchanged.

⚠ **Second instrument defect this session**, after the cap that took a prefix.

### ▶▶ THE ONE STILL OPEN

**`src/output/plot.ts:1264`**

| was | becomes |
|---|---|
| `if (y + rowH > bodyY + bodyH) return;` | `if (y + rowH >= bodyY + bodyH) return;` |

> ⚠ still open, re-tested 2026-09-01 and the reason HELD — needs rowHeightPx to divide bodyHeight exactly, and neither is settable from a template (bodyHeight is contentHeight minus headerHeightPx, both derived from page millimetres through a dpi conversion; sweeping row heights left bodyH at 1431px). The route in is layoutPages, which is exported and takes rowHeightPx/rowCount/headerHeightPx directly

---

## Cleanup pass — `dashboardPage.ts:286` (`occ=1`)

- **Closed `src/output/dashboardPage.ts:286` (`occ=1`):** `if (y + 12 > b.y + b.h) break;` → `>=` in `printOff`.
- **Fixture:** `printOff renders a wrapped line landing at exact bottom edge (y + 12 === b.y + b.h) and clips beyond it` in `src/output/dashboardPage.test.ts` (`h: 12` fits 1 line, `h: 11` clips, `h: 26` fits 2, `h: 25` clips 2nd).
- **Red-control proof:** mutating `>` → `>=` fails `node --import tsx --test src/output/dashboardPage.test.ts`; reverted passes `12 / 12`.
- **Ledger counts (`MUTATION_SURVIVORS.json`):** `open: 39 → 38`, `closed: 1596 → 1597`. Remaining open rows in `tools/` CLI scripts, `zip.ts` (4 GiB guard), `png.ts` (standing decision), `siblingRepo.ts` (outside symlink), and out-of-scope `plot.ts` are untouched.
