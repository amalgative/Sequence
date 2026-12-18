# §4.11 Hammock rows — a scope, not a build

Written 2026-09-04 while the `src/output/` sweep held the tree. **Read-only
research; nothing here has been implemented.**

## What the spec actually demands

§4.11 is unusually firm — six requirements, and each one closes off an
implementation that would otherwise look reasonable:

| # | Requirement | What it rules out |
|---|---|---|
| 1 | Two endpoints named **explicitly**, each a row AND an end of it | Deriving from the subtree. §4.11 says outright "this is not containment" |
| 2 | **Driven, never driving** — no logic may make it a predecessor | Letting it into the CPM graph at all |
| 3 | Duration **read-only and calendar-aware** — working time, own calendar | Storing a wall-clock gap |
| 4 | Cost and resources behave **as on any other row** | Treating it as a display-only annotation |
| 5 | Endpoint deleted → reports **broken**, KEEPS its last span | A purely derived value |
| 6 | Engine must **reject a cycle** rather than pick an order | Silent tie-breaking |

## The precedent that decides the architecture

`schedule.ts:340` keeps **summaries out of the passes entirely**, and drops links
that point at them with a warning — with a note explaining why scheduling them
and overwriting afterwards was wrong: *"while it is in the graph its own typed
duration and its own logic act on real tasks."*

▶▶ **A hammock is the same shape.** Requirement 2 is requirement 1 of that note
restated. So: exclude hammocks from the graph, compute their span after the
passes from their endpoints' results, and warn on any link that names one.

⚠ Endpoints may be summaries, which are also excluded from the passes but DO get
derived dates. So the span must be read from `result.tasks`, never from the
pass's working set.

## Where the declaration lives

⛔ **Not `row.cells`** — A5 reserves cells for authored values, and a fill or a
paste could overwrite a structural field.

▶▶ **On the SHEET, keyed by row id**, which is what `assignments`,
`quantityBindings`, `barOverrides` and `costAllocations` all already do, for the
reason `model/assignment.ts` records: the Rust writer splits `Row` into real
sqlite columns and anything that is not one of those travels as sheet metadata.

    hammocks: Record<RowId, {
      start:  { rowId: RowId; end: "start" | "finish" };
      finish: { rowId: RowId; end: "start" | "finish" };
      lastSpan?: { start: DateStr; finish: DateStr };   // requirement 5
    }>

## The three things that will bite

**1. §1.3 says row role is EMERGENT; §4.11 requires it DECLARED.**
Summary, Milestone and Task are all inferred — from children, from a zero
duration, from neither. A hammock cannot be: you have to name its endpoints. It
is the first declared role in the product, and §1.3's sentence "no summary-task
type to create" will read as contradicted unless the distinction is written down.
**A spec amendment, or at least a note, is part of this work.**

**2. DCMA check 1 will fail every programme that uses one.**
`quality.ts:105`'s `eligible()` excludes summaries and complete rows. A hammock is
a leaf with no predecessors and no successors, so check 1 — "Logic (open ends)" —
counts it **twice**, once at each end. A programme with four hammocks gains eight
phantom defects. `eligible()` must exclude hammocks too, and that is a one-line
change with a test that would otherwise never be written.

**3. Requirement 5 makes a derived value outlive its inputs.**
"Reports itself as broken and keeps its last span" means the span is PERSISTED,
not merely computed — otherwise deleting an endpoint silently removes a cost from
the programme, which is the outcome the clause exists to prevent. That is the
same shape as §16.2's `accepted` versus `incoming` quantity: a stored last-known
value plus a flag saying it is stale. **Reuse that pattern rather than inventing
one.**

## What it touches

| layer | work |
|---|---|
| `model/` | the `hammocks` map, its schema, a `HammockSpec` type, serialisation |
| `engine/schedule/schedule.ts` | exclude from graph; compute spans after the passes; warn on links naming one |
| `engine/schedule/quality.ts` | `eligible()` must exclude hammocks — else check 1 double-counts |
| `engine/bridge.ts` | carry the map into `ScheduleInput` |
| `model/derived.ts` | the duration cell renders read-only from the span |
| `render/grid` + `render/gantt` | draw it, and draw BROKEN distinctly |
| a door | how a person names two endpoints — see the open question |
| `conductor/actions.ts` | at least `row.setHammock` / `row.clearHammock`, or invariant 9 is violated |

## Open questions — these need answers before a line is written

1. **What is the door?** §4.11 does not say. A new column type? A panel section?
   A dialog from the row context menu? Whatever it is, invariant 9 means it
   cannot be click-only, so a conductor action is required regardless.
2. **May a hammock's endpoint be another hammock?** §4.11 does not forbid it.
   Allowing it needs an ordering pass among hammocks and a cycle check of its
   own; forbidding it is one guard and one sentence. **Forbidding is cheaper and
   is probably right**, but it is a product call.
3. **Does a broken hammock still cost money?** Requirement 5 keeps the span
   precisely so the cost does not vanish — which implies yes. Worth stating
   explicitly, because the alternative reading is defensible and silently
   different.

## Staging — if it goes ahead

Each stage is independently shippable and independently verifiable:

1. **Model + schema + serialisation.** No behaviour. Round-trip tests.
2. **Engine: exclusion, span computation, warnings, cycle rejection.** Pure,
   fully testable, and where the real risk is.
3. **`eligible()` fix** so quality stops double-counting. One line, one test.
4. **Read-only display** — duration cell and Gantt bar, including BROKEN.
5. **The door** — conductor actions first, then the surface, once question 1 has
   an answer.

⚠ **Stage 2 is the one worth the care.** Everything else is plumbing with
precedent; the engine change touches the pass that every date in the product
comes out of.
