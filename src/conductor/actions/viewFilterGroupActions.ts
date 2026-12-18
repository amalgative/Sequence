import { idleReason, NO_ARGS, register, store } from "./context";
import { z } from "zod";
import type { Column, ColumnId, RowId, Sheet } from "../../model";
import { CREATABLE_COLUMN_TYPES, type ColumnType, isGroupable } from "../../model/column";
import { canGroupBy, planCardMove } from "../../model/boardLanes";
import { PEOPLE_SWIMLANES, useBoardViewStore } from "../../state/boardViewStore";
import { usePresentationDeckStore } from "../../state/presentationDeckStore";
import { NOBODY_ASSIGNED, useCalendarViewStore } from "../../state/calendarViewStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useNoticeStore } from "../../state/noticeStore";
import { collapsedForLevel } from "../../model/row";
import { SYMBOL_SET_IDS } from "../../model/symbols";
import { resolveInsertAfter } from "../../model/columnPlacement";
import { previewConversion } from "../../model/convert";
import { computeAllColumnAutoFitWidths, computeColumnAutoFitWidth } from "../../model/columnAutoFit";
import { makeValueReader } from "../../model/formatting";
import { formatCell } from "../../model/coerce";
import { activeBaseline } from "../../model/baseline";
import { LINK_MODES, isFiltering } from "../../model/view";
import { drivenForward, drivingPathBack } from "../../engine/schedule/drivingPath";
import { criticalFilterMatch } from "../../engine/schedule/critical";
import type { BoardExportFilter } from "../../output/boardExport";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

register({
  name: "view.filter",
  title: "Filter rows…",
  summary: "Free-text filter across every column",
  description:
    "Free-text filter across every column. Matches keep their ancestors and descendants as greyed context, which are never counted.",
  kind: "mutate",
  params: z.object({ search: z.string() }),
  handler: ({ search }) => {
    store().setSearch(search);
    return { search };
  },
});

/**
 * §3.4's "show every row again" — `keymap.md`'s `Ctrl`/`Cmd`+`Shift`+`X`.
 *
 * ⚠⚠ **This was a PARTIAL VERB and shipped as one.** The handler was
 * `setSearch("")` and nothing else, while the title said "Clear filter" and the
 * description promised every row back. §3.4 specifies TWO things that hide a
 * row and says they compose — "a saved filter narrows the sheet, then search
 * narrows that" — so a sheet with a filter applied stayed filtered and the
 * action reported success.
 *
 * ⚠⚠ **Two doors, and they were exact MIRRORS.** `ViewsPanel.tsx`'s button
 * (aria-label "Clear the filter") calls `setFilter(undefined)` and leaves the
 * search; this cleared the search and left the filter. Neither cleared both, and
 * a person with both active had to find both controls — while the two controls
 * carried near-identical labels. Ruled 2026-08-22: this one clears everything
 * that hides a row.
 *
 * ⚠ The panel's button KEEPS its narrow behaviour, deliberately. Its label names
 * the filter specifically and it sits inside the filter editor beside the
 * conditions it removes; clearing a search box from in there would be a side
 * effect nobody asked for. **Different verbs, now with different names** — the
 * confusion was the labels, not the scopes.
 *
 * ⚠ `Toolbar.tsx` has held the correct definition of "is anything filtering"
 * all along (`search || filter.conditions.length`), which is the definition
 * used here.
 */
/**
 * `keymap.md`'s **Toggle filter** (`Ctrl`/`Cmd`+`Shift`+`L`) — §3.4's filter,
 * set aside and put back.
 *
 * ⚠⚠ **Distinct from `view.clearFilter`, and `keymap.md` is what settles it**:
 * the two chords sit on ADJACENT ROWS of the same table, one of them clears, so
 * this one cannot. The desktop spreadsheets' `Ctrl+Shift+L` means the same — turn filtering off
 * without losing the criteria. §3.4 names no toggle verb, so the neighbouring
 * row is the evidence rather than a preference of mine.
 *
 * ⚠ **A toggle needs a VERB, which is why the chord waited.** `Binding` carries
 * fixed arguments, so a chord can say "filter: X" but never "the other one" —
 * the alternation has to live in the action. That was `UNWIRED`'s reason and it
 * was true.
 *
 * ⚠ The SEARCH is untouched: it is visible in a box the person can empty
 * themselves, and blanking an input nobody asked to change is the side effect
 * `ViewsPanel`'s narrow Clear button also refuses.
 */
register({
  name: "view.toggleFilter",
  title: "Toggle filter",
  summary: "Set the saved filter aside without losing it, or put it back",
  description:
    "Set the saved filter aside without losing it, or put it back. \u26a0 Distinct from `view.clearFilter`, which discards BOTH the filter and the search: this one is reversible and touches neither the search nor the conditions. \u26a0 Reports `suspended`, `restored` or `nothing`, so a caller can tell an unfiltered sheet from a call that did not land.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const outcome = store().toggleFilter();
    return { outcome, filtering: isFiltering(store().view) };
  },
});

/**
 * §5.1's **on-demand baseline comparison** — "any other baseline can be compared
 * against on demand **without changing the primary**".
 *
 * ⚠⚠ **`Schedule ▸ Baselines ▸ Compare against…` OFFERED this and dispatched
 * `schedule.setPrimaryBaseline` instead**, found 2026-08-22 by the menu-label
 * sweep: a permanent change in answer to a request to look. This is the verb
 * that label was describing, and the menu now points at it.
 *
 * ⚠ **Scoped by §5.1's own sentence**: "variance columns and Gantt baseline bars
 * reference it". Earned value, the quality check and baseline alerts keep the
 * PRIMARY — they are statements about the contract, not about what you are
 * currently looking at.
 *
 * ⚠ Not undoable: it changes how the sheet is LOOKED at and touches no cell
 * (§3.4), so it does not belong on the same stack as a data edit.
 */
register({
  name: "view.compareBaseline",
  title: "Compare against a baseline",
  summary: "Read the variance columns and the baseline bars against another baseline, without changing the primary",
  description:
    "Read the variance columns and the Gantt's baseline bars against ANOTHER baseline, without changing the primary. \u26a0 The primary is the contractual baseline and is untouched; pass null to go back to it. \u26a0 A baseline named here that does not exist leaves the primary in place rather than blanking every variance column.",
  kind: "mutate",
  params: z.object({
    baseline: z.string().nullable().describe("A baseline id or name, or null to compare against the primary again."),
  }),
  handler: ({ baseline }) => {
    const s = store();
    if (baseline === null) {
      s.setCompareBaseline(null);
      return { comparing: null };
    }
    // ⚠ A sheet with none says so, rather than leaving the caller to wonder whether it misspelled one.
    const none = idleReason("view.compareBaseline", { baseline });
    if (none) return { error: `No baseline: ${baseline}. This sheet has none yet — ${none}` };
    const found =
      s.sheet.baselines.find((b) => b.id === baseline) ??
      s.sheet.baselines.find((b) => b.name === baseline);
    if (!found) return { error: `No baseline: ${baseline}` };
    s.setCompareBaseline(found.id);
    return { comparing: { id: found.id, name: found.name } };
  },
});

register({
  name: "view.clearFilter",
  title: "Clear all filters",
  summary: "Show every row again, clearing the search box, the saved filter's conditions and Show only critical",
  description:
    "Show every row again. Clears EVERY thing that hides a row: the free-text search, the saved filter's conditions and Show only critical. \u26a0 They are separate and they compose, so clearing one is not 'show every row again' — which is what this action promised while doing exactly that. ⚠ With nothing to clear it changes nothing and says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const idle = idleReason("view.clearFilter");
    const before = {
      search: store().view.search,
      conditions: store().view.filter?.conditions.length ?? 0,
      criticalOnly: store().view.criticalOnly,
    };
    store().setSearch("");
    store().setFilter(undefined);
    // ⚠ "Show only critical" is the third hider `isFiltering` counts, so "every row again" clears it too.
    store().setCriticalOnly(false);
    // ⚠ Reports what it cleared rather than null: an agent calling this on an
    // unfiltered sheet should be able to tell "nothing was hiding rows" from
    // "the call did nothing", and invariant 8 is to report rather than stay
    // silent. ⚠ `changed: false` + `note` is the shape every "nothing to clear"
    // answer takes, so a person reads the sentence the greyed menu item shows.
    return {
      clearedSearch: before.search.length > 0,
      clearedConditions: before.conditions,
      clearedCriticalOnly: before.criticalOnly,
      ...(idle ? { changed: false, note: idle } : {}),
    };
  },
});

register({
  name: "view.groupBy",
  title: "Group rows by…",
  summary: "Group rows by one or more columns, with a count and totals on each group header",
  description:
    "Group by a dropdown, contact, symbol or date column — or by several, nesting one level inside the next, outermost first — with a count and per-group aggregates on each group header. Grouping REPLACES the hierarchy in the display — rows flatten under their group — but moves nothing: clearing it restores the tree. Refuses a column type that cannot be grouped by.",
  kind: "mutate",
  /**
   * ⚠ A column NAME or id. Ids are opaque (invariant 7), so a menu prompt or an
   * agent asking for "Trade" is the realistic call; requiring `col_…` would make
   * this reachable only from a picker that already knows the id.
   */
  /**
   * ⚠ ONE parameter that takes one column or several, rather than a `column` and
   * a `columns` beside it. Two params meaning the same thing is two orders of
   * precedence to get wrong, and the caller that passes both would be answered
   * by whichever branch happened to be written first.
   */
  params: z.object({
    column: z
      .union([z.string(), z.array(z.string()).min(1)])
      .describe("A column name or id — or several, outermost first, to nest the grouping."),
  }),
  handler: ({ column: wanted }) => {
    const columns = store().sheet.columns;
    const asked = Array.isArray(wanted) ? wanted : [wanted];
    const resolved: Column[] = [];
    for (const one of asked) {
      const needle = one.trim().toLowerCase();
      const column =
        columns.find((c) => c.id === one) ??
        columns.find((c) => c.name.toLowerCase() === needle);
      if (!column) {
        return {
          error: `No column "${one}". Groupable columns: ${
            columns.filter(isGroupable).map((c) => c.name).join(", ") || "none on this sheet"
          }.`,
        };
      }
      // Reported, not silently ignored — an agent that groups by a text column
      // should be told why nothing happened rather than reading back an
      // ungrouped sheet and guessing.
      if (!isGroupable(column)) {
        return {
          error: `"${column.name}" is a ${column.type} column. Grouping is by dropdown, contact, symbol or date only.`,
        };
      }
      resolved.push(column);
    }
    /*
     * ⚠⚠ REFUSED whole rather than de-duplicated quietly. The store drops a
     * repeat because a view arriving from a file has to render as something, but
     * an agent that asked for "Trade then Trade" has made a mistake, and a
     * silently shorter answer than the one requested is how a caller learns the
     * wrong lesson about what it just did.
     */
    const dup = resolved.find((c, i) => resolved.findIndex((o) => o.id === c.id) !== i);
    if (dup) {
      return { error: `"${dup.name}" is named twice. Each level groups by a different column.` };
    }
    store().setGroupBy(resolved.map((c) => c.id));
    return {
      columnIds: resolved.map((c) => c.id),
      names: resolved.map((c) => c.name),
      // ⚠ Kept singular-shaped for the common case so a caller reading `name`
      // back from a one-level group still finds it.
      columnId: resolved[0].id,
      name: resolved[0].name,
    };
  },
});

register({
  name: "view.collapseToLevel",
  title: "Collapse to outline level",
  summary: "Collapse to an outline depth, so a long programme reads as its summary bars",
  description:
    "Show outline depths 0 \u2026 N\u22121 and collapse everything at or below N\u22121, so a 400-row programme reads as its summary bars. \u26a0 The SAME definition applies when plotting (`model/row.ts`), so the view and the page cannot disagree about what \"level 2\" means. \u26a0 Not undoable: it changes how the sheet is LOOKED at and touches no cell, so it does not belong on the same stack as a data edit. Pass level 0 or omit to expand everything. ⚠ A level that would fold or unfold nothing (already there, or no row nested that deep) says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: z.object({
    level: z.number().int().min(0).max(20).describe("Outline level. 1 is the top level alone; 0 expands everything."),
  }),
  handler: ({ level }) => {
    const s = store();
    const idle = idleReason("view.collapseToLevel", { level });
    // ⚠ Level 0 EXPANDS rather than collapsing to nothing — an explicit way back
    // out, since the menu's five items only ever go further in.
    const collapsed = level <= 0 ? new Set<string>() : collapsedForLevel(s.sheet.rows, level);
    s.setCollapsed(collapsed as never);
    return { level, collapsed: collapsed.size, rows: s.sheet.rows.length, ...(idle ? { changed: false, note: idle } : {}) };
  },
});

/**
 * §3.4's flatten toggle — "matches keep their ancestors and descendants as
 * greyed context, so context is never lost. **A toggle flattens instead.**"
 *
 * ⚠⚠ **It had no registered capability, which is the SORT defect one drawer
 * over.** `sortAction.test.ts` records that one in as many words: sorting worked
 * and the only way to do it was to click a grid header, so a person could and an
 * agent could not (invariant 9). Flatten was the same — `Toolbar.tsx`'s toggle
 * was the only writer, and an agent could reach the state only by APPLYING a
 * saved view somebody else had already flattened.
 *
 * ⚠ Found by the partial-verb pass, from the other end: `view.clearGroupBy`
 * promises to "restore the hierarchy in the display", which made flatten worth
 * checking. That turned out fine — see below — and this turned up instead.
 *
 * ⚠⚠ **Flatten only bites WHILE FILTERING** (`arrange.ts`: `if (filtering &&
 * opts.flatten)`), and the result says so. Without that an agent sets it on an
 * unfiltered sheet, sees the hierarchy unchanged, and reports the action broken.
 * That is also why `view.clearGroupBy` is NOT a partial verb: clearing the
 * grouping restores the tree whatever flatten says, because flatten is inert
 * unless a filter is narrowing the sheet.
 *
 * ⚠ View state, so not undoable — the rule every `view.*` action here follows.
 */
register({
  name: "view.flatten",
  title: "Flatten filtered rows",
  summary: "Show filter matches as a flat list instead of keeping their parents and children on screen as context",
  description:
    "Show filter matches as a flat list instead of keeping their ancestors and descendants on screen as greyed context. \u26a0\u26a0 This only has a VISIBLE effect while something is filtering: on an unfiltered sheet the setting is stored and the hierarchy is unchanged, which is why the result reports whether it is currently biting. \u26a0 Saved into a named view like the rest of the way you are looking at the sheet.",
  kind: "mutate",
  params: z.object({
    flatten: z.boolean().describe("true to flatten matches, false to keep greyed context rows"),
  }),
  handler: ({ flatten }) => {
    const s = store();
    s.setFlatten(flatten);
    const view = store().view;
    // ⚠ Invariant 8 — report rather than let it look like nothing happened.
    // ⚠ `isFiltering` is §3.4's rule, shared with the toolbar and the grid. This
    // line was a hand-written third copy when it was first added, an hour after
    // the same duplication caused `view.clearFilter` to ship a partial verb.
    const filtering = isFiltering(view);
    return { flatten: view.flatten, filtering, visibleEffect: filtering };
  },
});

register({
  name: "view.clearGroupBy",
  title: "Clear grouping",
  summary: "Restore the hierarchy on screen. No row is moved either way",
  description:
    "Restore the hierarchy in the display. No row is moved either way. ⚠ With nothing to clear it changes nothing and says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const idle = idleReason("view.clearGroupBy");
    store().setGroupBy([]);
    // ⚠ Nothing to clear is SAID, not returned as the same `null` a real clear returns.
    return idle ? { changed: false, note: idle } : null;
  },
});

/**
 * §2.2's column-type conversion — `Data ▸ Column type ▸ …`, seven items naming
 * `column.type.<t>`, none registered.
 *
 * ⚠⚠ **GUARDED, and it is the only one of the audit's gaps that needed to be.**
 * Sorting and constraints are reversible views of the same data; a conversion
 * DESTROYS cells — text → number turns "Phase 1" into nothing — and `plan.md`
 * invariant 4 is about exactly this. Called normally it applies nothing and
 * returns what would happen; `apply: true` accepts it. The shape is
 * `schedule.setDataDate`'s, deliberately: this repo already decided how a
 * destructive bulk operation should behave and a second answer would be a
 * second thing to learn.
 *
 * ⚠ **`needsConfirmation` maps onto the two-step flow rather than adding a
 * third.** §2.2 says "a conversion that would empty cells requires a second
 * confirmation", and `apply: true` IS that second confirmation — the preview is
 * the first. Inventing another gate would mean a rule the panel and the action
 * disagreed about.
 *
 * ⚠ Defaults to the SELECTED column so the menu needs no prompt, and takes a
 * name or id so an agent is not forced through a picker that already knows the
 * id (`view.sort`'s reason, invariant 7).
 *
 * ⚠ A SYSTEM column cannot be retyped while the schedule is on (§2.3) — the
 * store refuses silently, so this refuses loudly instead. A caller told nothing
 * would read back an unchanged column and guess.
 */
register({
  name: "column.insert",
  title: "Add a column",
  summary: "Add a column to this sheet",
  description:
    "Add a column to this sheet. ⚠⚠ Until 2026-08-20 NOTHING in this product added one: a sheet's shape was fixed when it was created unless you imported one, and `Insert ▸ Column…` was greyed for exactly that reason. Only AUTHORED types may be created — a derived type (`formula`, `createdAt`, the counts, the quantity) is owned by the engine or by Build, and `predecessors`, `resourceAssignment` and `linkToSheet` are system singletons or cross-sheet. ⚠ Placed with `after` or `before`; inserted inside the frozen block, the freeze grows by one so every column that was frozen stays frozen, and the result says so.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe("The column heading"),
    type: z.enum(CREATABLE_COLUMN_TYPES as unknown as [string, ...string[]]).default("text"),
    after: z
      .string()
      .optional()
      .describe("Column id to place it after (to its right). Omit both this and `before` to put it last"),
    before: z
      .string()
      .optional()
      .describe(
        "Column id to place it before (to its left). Refused for the first column, which holds each row's name",
      ),
    symbolSet: z
      .enum(SYMBOL_SET_IDS)
      .optional()
      .describe(
        "For a symbol column only: which icon set it draws — ryg (red, yellow, green), rygb (and blue), " +
          "stars, effort (bars), flags or priority (arrows). Omitted, the traffic light.",
      ),
    values: z
      .array(z.string())
      .optional()
      .describe("For a dropdown column only: initial list of choices in display order."),
    restrictToListValues: z
      .boolean()
      .optional()
      .describe("For a dropdown column only: reject cell values outside the dropdown list."),
    colors: z
      .record(z.string())
      .optional()
      .describe("For a dropdown column only: optional pill colour hex map keyed by option label."),
    multiSelect: z
      .boolean()
      .optional()
      .describe("For a dropdown column only: allow choosing multiple comma-separated values per cell."),
  }),
  handler: ({ name, type, after, before, symbolSet, values, restrictToListValues, colors, multiSelect }) => {
    // ⚠ Refused rather than ignored: a set named for a text column is a caller
    // who meant a different type, and quietly dropping it would hide that.
    if (symbolSet && type !== "symbol") {
      return { error: `A symbol set applies to a symbol column, and this one is "${type}".` };
    }
    if ((values !== undefined || restrictToListValues !== undefined || colors !== undefined || multiSelect !== undefined) && type !== "dropdown") {
      return { error: `Dropdown list options apply to a dropdown column, and this one is "${type}".` };
    }
    const s = store();
    // ⚠ One rule for where it lands — the header menu greys "Insert column left…" with the same sentence.
    const place = resolveInsertAfter(s.sheet.columns, { after, before });
    if ("error" in place) return { error: place.error };
    const frozenBefore = s.view.frozenColumnCount;
    const id = s.addColumn(name, type as ColumnType, place.after as ColumnId | null, {
      symbolSet,
      values,
      restrictToListValues,
      colors,
      multiSelect,
    });
    if (!id) return { error: `Refused: a column cannot be created as "${type}", or the name was blank.` };
    const sheet = store().sheet;
    const made = sheet.columns.find((c) => c.id === id);
    return {
      id,
      name,
      type,
      ...(type === "symbol" ? { symbolSet: made?.options.symbolSet } : {}),
      ...(type === "dropdown" && Array.isArray(made?.options.values) ? { values: made.options.values } : {}),
      ...(type === "dropdown" && made?.options.multiSelect === true ? { multiSelect: true } : {}),
      /** Invariant 8 — where it landed, because "added" does not say that. */
      index: sheet.columns.findIndex((c) => c.id === id),
      columns: sheet.columns.length,
      // Inserted inside the frozen block, the block grew to keep every frozen column frozen — said, not silent.
      ...(store().view.frozenColumnCount !== frozenBefore
        ? { frozenColumnCount: store().view.frozenColumnCount }
        : {}),
    };
  },
});

register({
  name: "column.convertType",
  title: "Change column type…",
  summary: "Change a column's type. It reports what the conversion would do before anything is written",
  description:
    "Convert a column to another type. ⚠ Called normally it applies NOTHING and returns what the conversion would do — how many cells convert cleanly, how many are stored differently from what was typed, and how many would be EMPTIED, with examples. Pass `apply: true` to accept that and carry it out. ⚠ Emptying is real data loss and is why this is a proposal: it requires a second confirmation, and accepting the preview is that confirmation.",
  kind: "mutate",
  guard: "proposal",
  params: z.object({
    to: z
      .enum(CREATABLE_COLUMN_TYPES as unknown as [string, ...string[]])
      .describe(
        "The type to convert to. Only types a person may AUTHOR — the conversion moves a " +
          "column between authored types and no further. A derived type (`formula`, `autoNumber`, " +
          "the counts, the `quantity`) is owned by the engine or by Build, and `predecessors`, " +
          "`resourceAssignment` and `linkToSheet` are system singletons or cross-sheet.",
      ),
    column: z.string().optional().describe("A column name or id. Defaults to the selected column"),
    apply: z
      .boolean()
      .optional()
      .describe("Accept the preview and convert. Omit to receive the preview only."),
  }),
  handler: ({ to, column: wanted, apply }) => {
    const s = store();
    const columns = s.sheet.columns;
    const needle = wanted?.trim().toLowerCase();
    const column = wanted
      ? (columns.find((c) => c.id === wanted) ?? columns.find((c) => c.name.toLowerCase() === needle))
      : columns.find((c) => c.id === s.selection.columnId);

    if (!column) {
      return {
        error: wanted
          ? `No column "${wanted}". This sheet has: ${columns.map((c) => c.name).join(", ")}.`
          : "Select a column first, or name one.",
      };
    }
    if (column.type === to) return { applied: false, unchanged: `${column.name} is already ${to}.` };
    /**
     * ⚠⚠ **The same refusal `column.insert` makes, and now at the same door.**
     * `insert` takes `z.enum(CREATABLE_COLUMN_TYPES)` and this took
     * `z.enum(COLUMN_TYPES)` — the full list — so a type nobody may CREATE could
     * still be arrived at by converting something else into it.
     *
     * ⚠ Found 2026-08-21 by asking whether a `quantity` column can exist in a
     * real sheet. It could, by this route, and the answer was a mess: the grid
     * reads a bound quantity out of `sheet.quantityBindings` and shows
     * `42.50 m3`, while `rowDetailFields` and the plot know nothing about
     * quantities, so the same cell exported and printed BLANK. A value on screen
     * and absent from the deliverable is the worst shape this product has.
     *
     * ⚠⚠ **The refusal was a HANDLER branch until 2026-08-23, while the SCHEMA
     * went on advertising all 22 types.** The behaviour was right and the
     * published surface was wrong: `manifest()` is what an agent reads to decide
     * what to ask for, so this action invited twelve requests it would refuse.
     * The check is the `to` enum above now — derived from the same
     * `CREATABLE_COLUMN_TYPES` the handler used, so the two doors still cannot
     * drift, and `dispatch` validates before any handler runs. The reason a type
     * is missing moved into `.describe()`, where it is read BEFORE the call
     * rather than returned after it.
     *
     * ⚠ No leftover guard here on purpose: re-checking `isCreatable` after zod
     * has already enforced it is a branch that cannot fire, and this codebase
     * treats one of those as worse than no guard at all.
     * ⚠⚠ **Deleting the branch makes the enum the ONLY thing holding the rule**,
     * so `convertTypeAction.test.ts` carries both halves: one asserts the
     * refusal arrives as `ok: false` from the SCHEMA, the other pins the
     * advertised enum against `column.insert`'s. Widening this enum fails both.
     *
     * ⚠ The MENU never offered these: it names seven authored types explicitly.
     * This was reachable by an agent and not by a person — invariant 9's
     * asymmetry running the wrong way, which this repo has fixed twice in the
     * other direction.
     */
    // ⚠ Loud. `convertColumnType` returns the sheet untouched for this case, so a
    // silent pass-through would report success and change nothing.
    if (column.system && s.sheet.scheduleEnabled) {
      return {
        error: `"${column.name}" is a system column and the schedule is on — its type stays fixed so the engine can read it.`,
      };
    }

    const preview = previewConversion(s.sheet.rows, column, { ...column, type: to });
    if (!apply) return { applied: false, column: column.name, from: column.type, to, ...preview };

    s.convertColumnType(column.id as never, to as never);
    return { applied: true, column: column.name, from: column.type, to, ...preview };
  },
});

register({
  name: "column.autoFit",
  title: "Auto-fit column widths",
  summary: "Size one column or every visible column to fit its header and cell text",
  description:
    "Measures the header title and formatted values across visible rows and resizes the specified column (or all visible columns when `all` is true or `columnId` is omitted) to fit cleanly.",
  kind: "mutate",
  params: z.object({
    columnId: z.string().optional(),
    all: z.boolean().optional(),
  }),
  handler: ({ columnId, all }) => {
    const s = store();
    const { sheet, derived } = s;
    const read = makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet));
    const readDisplay = (r: Sheet["rows"][number], c: Column) => formatCell(read(r.id, c.id) as never, c);

    if (all || !columnId) {
      const widths = computeAllColumnAutoFitWidths(sheet, readDisplay);
      const ids: string[] = [];
      for (const [id, w] of Object.entries(widths)) {
        s.setColumnWidth(id as ColumnId, w);
        ids.push(id);
      }
      return { resized: ids.length, columns: ids };
    }

    const idx = sheet.columns.findIndex((c) => c.id === columnId);
    if (idx < 0) return { error: `No column ${columnId} on this sheet.` };
    const col = sheet.columns[idx]!;
    const width = computeColumnAutoFitWidth(col, sheet.rows, readDisplay, { primary: idx === 0 });
    s.setColumnWidth(col.id, width);
    return { resized: 1, columns: [col.id], width };
  },
});

/**
 * §3.4's sort — the last of the menu audit's invariant 9 gaps.
 *
 * ⚠⚠ **Sorting worked and had no registered capability.** `Data ▸ Sort…` named
 * `data.sort`, which was never registered, and the only way to sort was to click
 * a grid header — so a person could and an agent could not. The Toolbar even
 * reports "sorted · the sheet's own order is unchanged" about a state nothing
 * outside the grid could produce.
 *
 * ⚠ **`toggleSort` is the header's verb and is the wrong shape here** — asc →
 * desc → off is right for a click and useless to a caller that knows which
 * direction it wants, so this goes through `setSort`. Cycling a toggle the right
 * number of times to land on "desc" is not a capability.
 *
 * ⚠ ONE column, matching what the grid can express (`view.sort` holds at most
 * one entry). A multi-column sort is a real §3.4 idea and the grid has no way to
 * author or show it — offering it here would put a state on screen that nothing
 * could explain or undo through the header.
 */
register({
  name: "view.sort",
  title: "Sort by…",
  summary: "Sort the view by one column. The sheet's own row order is never touched",
  description:
    "Sort the view by one column. ⚠ A VIEW property, not a reorder: the sheet's own row order is never touched, so clearing restores it exactly — which is the deliberate break from a spreadsheet that sorts your data in place. Captured by a saved view.",
  kind: "mutate",
  /** A column NAME or id, for `view.groupBy`'s reason — ids are opaque (invariant 7). */
  params: z.object({
    column: z.string(),
    dir: z.enum(["asc", "desc"]).optional().describe("Ascending by default"),
  }),
  handler: ({ column: wanted, dir }) => {
    const columns = store().sheet.columns;
    const needle = wanted.trim().toLowerCase();
    const column =
      columns.find((c) => c.id === wanted) ??
      columns.find((c) => c.name.toLowerCase() === needle);
    if (!column) {
      return { error: `No column "${wanted}". This sheet has: ${columns.map((c) => c.name).join(", ")}.` };
    }
    store().setSort([{ columnId: column.id as never, dir: dir ?? "asc" }]);
    return { column: column.name, dir: dir ?? "asc" };
  },
});

register({
  name: "view.clearSort",
  title: "Clear sort",
  summary: "Return to the sheet's own row order. Nothing moves — only the way it was displayed",
  description:
    "Return to the sheet's own row order. Nothing moves either way — the order was never changed, only the way it was displayed. ⚠ With nothing to clear it changes nothing and says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const idle = idleReason("view.clearSort");
    store().setSort([]);
    return idle ? { changed: false, note: idle } : null;
  },
});

register({
  name: "view.linkMode",
  title: "Relationship lines",
  summary: "How much of the logic the Gantt draws: every link, the critical path, or just the selected row's chain",
  description:
    "How much of the logic the Gantt draws: 'all', 'critical' for the critical path only, 'chain' for just the selected row's driving chain both ways, or 'none'. ⚠ On a large schedule 'all' is the unusable setting — there are more links than bars — and the chain mode is the one that makes a 4,000-row schedule legible.",
  kind: "mutate",
  params: z.object({ mode: z.enum(LINK_MODES) }),
  handler: ({ mode }) => {
    store().setLinkMode(mode);
    return { mode };
  },
});

// ---------------------------------------------------------------------------
// §4.3 / §6.2 — critical path tools (2026-10-03)
// ---------------------------------------------------------------------------

/**
 * The critical rows, named, for a result line. ⚠ The engine's own flag — the threshold is the
 * project's (§4.3) — and summaries left out for the reason `engine/schedule/critical.ts` gives.
 */
function criticalSummary() {
  const { sheet, derived } = store();
  const match = criticalFilterMatch(derived);
  const nameCol = sheet.columns[0]?.id;
  const rows = sheet.rows.filter((r) => match(r.id));
  return { count: rows.length, rows: rows.slice(0, 25).map((r) => String((nameCol && r.cells[nameCol]) ?? "")) };
}

/**
 * "Highlight critical path" — §6.2's critical styling turned into a lens: the Gantt draws the
 * critical bars and the critical DRIVING links at full strength and mutes everything else.
 *
 * ⚠ MUTES, never hides. Hiding is "Show only critical", a filter with a banner and a count;
 * this is a way of looking at the whole programme, so every bar keeps its place and its row.
 * ⚠ View state, captured by a saved view like the link mode; not undoable.
 */
register({
  name: "view.highlightCritical",
  title: "Highlight critical path",
  summary: "Draw the critical bars and links strongly on the Gantt and mute everything else — nothing is hidden",
  description:
    "Draw the critical path strongly on the Gantt — critical bars, and the driving links between critical rows — and mute every other bar and link. Nothing is hidden or moved; to hide the rest use 'Show only critical'. Pass on: true or false, or nothing to toggle. Saved with a named view.",
  kind: "mutate",
  params: z.object({ on: z.boolean().optional().describe("true to highlight, false to stop; omitted toggles") }),
  handler: ({ on }) => {
    const next = on ?? !store().view.highlightCritical;
    store().setHighlightCritical(next);
    return next ? { highlighting: true, critical: criticalSummary().count } : { highlighting: false };
  },
});

/**
 * "Show only critical" — a FILTER (§3.4) on the engine's critical flag (§4.3).
 *
 * ⚠⚠ A filter in every respect, through `isFiltering`: the toolbar counts "N of M rows", summaries
 * above a critical row come back greyed and uncounted, and **Clear all filters clears it** — a
 * fourth hider that Clear all filters left behind would be the partial verb that action's own
 * history records. ⚠ AND'd with the search and the conditions, as they are with each other.
 */
register({
  name: "view.criticalOnly",
  title: "Show only critical",
  summary: "Filter the grid and the Gantt down to the critical tasks, their summaries kept greyed for context",
  description:
    "Filter the grid and the Gantt down to the critical tasks — total float at or below the project's critical threshold. A summary is never a match itself; it stays on screen, greyed and uncounted, above the critical work inside it. Combines with the search and the filter conditions, and Clear all filters clears it. Pass on: true or false, or nothing to toggle. Saved with a named view.",
  kind: "mutate",
  params: z.object({ on: z.boolean().optional().describe("true to filter, false to show every row again; omitted toggles") }),
  handler: ({ on }) => {
    const next = on ?? !store().view.criticalOnly;
    store().setCriticalOnly(next);
    if (!next) return { criticalOnly: false };
    const { count, rows } = criticalSummary();
    // ⚠ Invariant 8 — an empty result is SAID, not left as a blank grid to be read as a fault.
    return count === 0
      ? { criticalOnly: true, matched: 0, note: "No task is critical — every one has float above the critical threshold." }
      : { criticalOnly: true, matched: count, rows };
  },
});

/**
 * "Trace drivers" / "Trace successors" — the selected row's driving chain drawn on the Gantt,
 * everything else muted.
 *
 * ⚠⚠ ONE reader with "Why is this date?": `drivingPathBack` / `drivenForward` read the same
 * per-row driving predecessor the panel names, so the trace and the panel cannot disagree about
 * what drives what. ⚠ A mode over the view, never saved; `Esc` with the schedule in front clears it.
 * ⚠ The same row and direction again TOGGLES it off — the toolbar button is a switch.
 */
register({
  name: "view.trace",
  title: "Trace drivers",
  summary: "Highlight what drives the selected task back to the start, or everything it drives — the rest muted",
  description:
    "Highlight a task's driving chain on the Gantt and mute everything else. direction 'drivers' follows what drives the task back to the start of its chain — the same driving predecessors 'Why is this date?' names; 'successors' follows everything the task drives, every branch; 'both' spotlights the full upstream + downstream driving chain; 'off' clears the trace. Acts on the selected row unless row is given. Asking again for the row and direction already traced clears it, and Esc clears it too. Not saved with a view.",
  kind: "mutate",
  params: z.object({
    direction: z.enum(["drivers", "successors", "both", "off"]).default("drivers"),
    row: z.string().optional().describe("A row id or name; defaults to the selected row"),
  }),
  handler: ({ direction, row }) => {
    const s = store();
    if (direction === "off") {
      const idle = idleReason("view.trace", { direction });
      s.setTrace(null);
      return idle ? { changed: false, note: idle } : { tracing: null };
    }
    const nameCol = s.sheet.columns[0]?.id;
    const needle = row?.trim().toLowerCase();
    const id = row
      ? (s.sheet.rows.find((r) => r.id === row) ?? s.sheet.rows.find((r) => String((nameCol && r.cells[nameCol]) ?? "").toLowerCase() === needle))?.id
      : s.selection.rowId;
    if (!id) return { error: row ? `No row "${row}".` : "Select a task first — the trace follows the selected row." };
    if (!s.derived?.tasks.has(id)) return { error: "That row has no computed dates, so it has no driving chain." };
    // The toggle: the same trace again is "stop tracing".
    if (s.view.trace?.rowId === id && s.view.trace.direction === direction) {
      s.setTrace(null);
      return { tracing: null };
    }
    s.setTrace({ rowId: id as RowId, direction });
    const label = (rid: string) => String((nameCol && s.sheet.rows.find((r) => r.id === rid)?.cells[nameCol]) ?? "");
    if (direction === "drivers") {
      const path = drivingPathBack(s.derived, id);
      return {
        tracing: "drivers",
        row: label(id),
        // Read as the chain reads: the start of it first, this task last.
        chain: path.map((h) => label(h.id)),
        ...(path.length === 1 ? { note: "Nothing drives this task — it starts as early as the project allows." } : {}),
      };
    }
    if (direction === "both") {
      const path = drivingPathBack(s.derived, id);
      const fwd = drivenForward(s.derived, id);
      return {
        tracing: "both",
        row: label(id),
        chain: path.map((h) => label(h.id)),
        drives: fwd.rows.slice(1).map(label),
        ...(path.length === 1 && fwd.rows.length === 1 ? { note: "Isolated task — nothing drives it and it drives nothing." } : {}),
      };
    }
    const fwd = drivenForward(s.derived, id);
    return {
      tracing: "successors",
      row: label(id),
      drives: fwd.rows.slice(1).map(label),
      ...(fwd.rows.length === 1 ? { note: "This task drives nothing — a slip here moves no other task." } : {}),
    };
  },
});

const columnByIdOrName = (sheet: Sheet, ref: string) => {
  const want = ref.trim().toLowerCase();
  return sheet.columns.find((c) => c.id === ref) ?? sheet.columns.find((c) => c.name.trim().toLowerCase() === want) ?? null;
};

const boardLaneColumn = (sheet: Sheet) => {
  const chosen = useBoardViewStore.getState().lanesBy;
  return sheet.columns.find((c) => c.id === chosen && canGroupBy(c)) ?? sheet.columns.find(canGroupBy) ?? null;
};

register({
  name: "board.setLanes",
  title: "Board lanes by…",
  summary: "Choose which column the board's lanes come from",
  description:
    "Make the board's lanes the values of `column` (its id or its name) — a dropdown, contact, symbol or checkbox column of your own. Columns the schedule owns (Constraint, Critical and the like) cannot be lanes: a drag between lanes writes the lane column, and a board drag must never change a date. Changes how the board looks, not the sheet, so it is not an undo step; a view saved from View ▸ Saved views… remembers it.",
  kind: "mutate",
  params: z.object({ column: z.string().min(1).describe("The column's id or name") }),
  handler: ({ column }) => {
    const sheet = store().sheet;
    const col = columnByIdOrName(sheet, column);
    if (!col) return { error: `No column called "${column}".` };
    if (!canGroupBy(col)) {
      const can = sheet.columns.filter(canGroupBy).map((c) => c.name);
      return { error: `${col.name} cannot be the board's lanes — a board groups by a dropdown, contact, symbol or checkbox column of your own.${can.length ? ` These can: ${can.join(", ")}.` : " This sheet has none."}` };
    }
    useBoardViewStore.getState().setLanesBy(col.id);
    return { lanes: col.name };
  },
});

register({
  name: "board.setSwimlanes",
  title: "Board swimlanes by…",
  summary: "Split the board into swimlanes by person, by another column, or not at all",
  description:
    "Give the board a second axis: `by` is \"people\" (one swimlane per person assigned to the tasks, plus \"Nobody assigned\"; a task with several people appears in each of their swimlanes and its card names the others), \"none\", or a column's id or name (a dropdown, contact, symbol or checkbox column other than the lanes). ⚠ Swimlanes by person are for reading: moving a card into another person's swimlane does NOT reassign it, because reassigning can move dates (a person's own calendar, a fixed-work task's length) and a board drag never changes a date. Changes how the board looks, not the sheet; a view saved from View ▸ Saved views… remembers it.",
  kind: "mutate",
  params: z.object({ by: z.string().min(1).describe('"people", "none", or a column id or name') }),
  handler: ({ by }) => {
    const sheet = store().sheet;
    const want = by.trim().toLowerCase();
    const set = useBoardViewStore.getState().setSwimlanesBy;
    if (want === "none" || want === "off") {
      set("");
      return { swimlanes: "none" };
    }
    if (want === "people" || want === "person" || want === "by person") {
      set(PEOPLE_SWIMLANES);
      return { swimlanes: "people" };
    }
    const col = columnByIdOrName(sheet, by);
    if (!col) return { error: `No column called "${by}". Say "people", "none", or a column's name.` };
    if (!canGroupBy(col)) return { error: `${col.name} cannot be swimlanes — use a dropdown, contact, symbol or checkbox column of your own, or "people".` };
    if (col.id === boardLaneColumn(sheet)?.id) return { error: `${col.name} is already the lanes — swimlanes need a different column.` };
    set(col.id);
    return { swimlanes: col.name };
  },
});

register({
  name: "board.moveCard",
  title: "Move a card to another lane…",
  summary: "Move the selected task's card one lane left or right on the board, or into a lane by name",
  description:
    "Move a task's card on the board — what dragging it between lanes does: write the board's lane column for that task, ONE cell, and never a date. `step` moves it that many lanes to the right (negative is left), in the order the board shows them; `lane` names the lane instead (its heading, or \"Uncategorized\" to clear the cell). `rowId` defaults to the selected row. Refused, with the reason, at the first or last lane, for a summary (not on the board), and for a locked row. One undo step, with a notice and Undo. The board's Alt+Shift+← / → run this.",
  kind: "mutate",
  params: z.object({
    step: z.number().int().optional().describe("Lanes to the right; negative is left"),
    lane: z.string().optional().describe("A lane's heading, instead of a step"),
    rowId: z.string().optional().describe("Defaults to the selected row"),
  }),
  handler: ({ step, lane, rowId }) => {
    const s = store();
    const col = boardLaneColumn(s.sheet);
    if (!col) return { error: "A board groups by a dropdown, contact, symbol or checkbox column, and this sheet has none." };
    const id = rowId ?? s.selection.rowId;
    if (!id) return { error: "Select a task first." };
    if ((step === undefined) === (lane === undefined)) return { error: "Give either a step or a lane." };
    const rows = s.sheet.rows.filter((r) => s.derived?.tasks.get(r.id)?.role !== "summary");
    const plan = planCardMove(col, rows, String(id), step !== undefined ? { step } : { lane: lane! });
    if ("error" in plan) return plan;
    const before = s.sheet;
    s.setCell(plan.rowId as RowId, plan.columnId as ColumnId, plan.value);
    if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to move it." };
    const name = String(store().sheet.rows.find((r) => r.id === plan.rowId)?.cells[store().sheet.columns[0]?.id ?? ""] ?? "") || "The task";
    const said = `${name}: moved to ${plan.to} (from ${plan.from}). Its dates did not change.`;
    useNoticeStore.getState().show(said, { undoAfter: store().sheet });
    return { moved: true, row: plan.rowId, lane: plan.to, from: plan.from, said };
  },
});

register({
  name: "calendar.showPerson",
  title: "Calendar: show one person's tasks…",
  summary: "Show only the tasks one person is on in the Calendar view, or everyone's again",
  description:
    "Filter the Calendar view by person: `person` is a person's name or resource id (only the tasks they are assigned to show), \"nobody\" (only tasks nobody is assigned to), or \"everyone\" to show every task again. The Calendar's header says whose tasks are showing. A way of looking, not an edit; a view saved from View ▸ Saved views… remembers it.",
  kind: "mutate",
  params: z.object({ person: z.string().min(1).describe('A name or resource id, "nobody", or "everyone"') }),
  handler: ({ person }) => {
    const want = person.trim().toLowerCase();
    const set = useCalendarViewStore.getState().setPerson;
    if (want === "everyone" || want === "all") {
      set(null);
      return { showing: "everyone" };
    }
    if (want === "nobody" || want === "nobody assigned" || want === "unassigned") {
      set(NOBODY_ASSIGNED);
      return { showing: "tasks nobody is assigned to" };
    }
    const pool = useResourcePoolStore.getState().pool;
    const assigned = new Set(Object.values(store().sheet.assignments).flat().map((a) => a.resourceId));
    const hit = pool.find((r) => r.id === person) ?? pool.find((r) => r.name.trim().toLowerCase() === want);
    const id = hit?.id ?? (assigned.has(person) ? person : null);
    if (!id) return { error: `Nobody called "${person}" is in the resource pool.` };
    if (!assigned.has(id)) return { error: `${hit?.name ?? person} is not assigned to any task in this schedule.` };
    set(id);
    return { showing: hit?.name ?? id };
  },
});

register({
  name: "board.setHideDates",
  title: "Toggle dates on Board view",
  summary: "Show or hide due dates, overdue/critical indicators, and date sorting on the Board view",
  description:
    "Turn non-date simple Kanban mode on or off for the Board view. Hides due dates, overdue/critical indicators, and date sort options without modifying schedule cells.",
  kind: "mutate",
  params: z.object({
    hideDates: z.boolean().describe("True to hide date badges and date fields on the Board"),
  }),
  handler: ({ hideDates }) => {
    useBoardViewStore.getState().setHideDates(hideDates);
    return { hideDates };
  },
});

const boardExportFilterParams = z.object({
  search: z.string().optional(),
  criticalOnly: z.boolean().optional(),
  overdueOnly: z.boolean().optional(),
  assignedOnly: z.boolean().optional(),
  tag: z.string().nullable().optional(),
  today: z.string().optional(),
});

function buildBoardExportContext(filter?: BoardExportFilter) {
  const s = store();
  const bv = useBoardViewStore.getState();
  const pool = useResourcePoolStore.getState().pool;
  const names = new Map(pool.map((r) => [String(r.id), r.name]));
  const laneCol = boardLaneColumn(s.sheet);
  const byPeople = bv.swimlanesBy === PEOPLE_SWIMLANES;
  return {
    sheet: s.sheet,
    derived: s.derived,
    groupByColumnId: laneCol?.id ?? null,
    swimlaneColumnId: byPeople ? null : bv.swimlanesBy || null,
    swimlaneByPeople: byPeople,
    resourceNameOf: (id: string) => names.get(id) ?? id,
    wipLimits: s.view.boardWipLimits[laneCol?.id ?? ""],
    hideDates: bv.hideDates,
    filter,
  };
}

register({
  name: "board.exportCsv",
  title: "Export board as CSV…",
  summary: "Export the Kanban board cards and lane WIP counts to CSV",
  description:
    "Formats Kanban board lanes, swimlanes, WIP counts, dates, owners, and flags as RFC-4180 CSV, honoring active board filters.",
  kind: "read",
  params: boardExportFilterParams,
  handler: async (params) => {
    const ctx = buildBoardExportContext(params);
    const { boardToCsv } = await import("../../output/boardExport");
    const out = boardToCsv(ctx);
    return { name: ctx.sheet.name, ...out };
  },
});

register({
  name: "view.presentDeck",
  title: "Present client deck…",
  summary: "Start or stop full-screen multi-view client presentation mode",
  description: "Steps smoothly across Design Board, Design Schedule, Kanban Board, Milestone Map, and Executive Dashboard without editing chrome.",
  kind: "read",
  params: z
    .object({
      on: z.boolean().optional(),
      startAt: z.number().int().min(0).max(4).optional(),
    })
    .optional(),
  handler: (params) => {
    const deck = usePresentationDeckStore.getState();
    const next = params?.on ?? !deck.active;
    if (next) deck.start(undefined, params?.startAt ?? 0);
    else deck.stop();
    return { presenting: next };
  },
});

register({
  name: "board.exportPdf",
  title: "Export board as PDF…",
  summary: "Print the Kanban board lanes and cards to a vector PDF",
  description:
    "Formats Kanban board lanes, swimlanes, WIP counts, dates, owners, and flags into a landscape vector PDF (base64-encoded).",
  kind: "read",
  params: boardExportFilterParams,
  handler: async (params) => {
    const ctx = buildBoardExportContext(params);
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { boardToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/boardExport"),
        import("../../output/pdf"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const out = boardToPdfPages(ctx, {
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const bytes = pagesToPdf(out.pages, { library: faceLibrary() });
    return {
      name: ctx.sheet.name,
      pageCount: out.pages.length,
      rowCount: out.rowCount,
      laneCount: out.laneCount,
      pdfBase64: toBase64(bytes),
    };
  },
});
