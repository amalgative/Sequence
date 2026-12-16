/**
 * What a cell's PICKER offers, and how the picker behaves — one answer for the
 * grid's cell editor, the report's in-place editor and `column.choices`.
 *
 * ⚠⚠ **Pure, and in `model/`, for this repo's standing reason**: there is no React
 * harness, so a decision left inside `Grid.tsx` is a decision no test reaches.
 * The component is the switch on these answers and nothing else — which is also
 * why the agent's `column.choices` and the person's picker cannot disagree about
 * what a column offers (invariant 9).
 *
 * ⚠ Four column types offer a list, and they differ in exactly two ways —
 * whether a value OFF the list is accepted (`free`), and whether a cell holds
 * several (`many`):
 *
 * | type                 | offers                                   | free | many |
 * |----------------------|------------------------------------------|------|------|
 * | `dropdown`           | `valuesFor` — authored, else system enum | unless `restrictToListValues` | no |
 * | `symbol`             | the column's icon set (`symbols.ts`)     | never | no |
 * | `contact`            | `knownContacts` (`contacts.ts`)          | always | all but Owner |
 * | `resourceAssignment` | the pool's names                         | never — `assignmentFromCellText` refuses | no |
 */

import type { Column } from "./column";
import { dropdownColorFor, isMultiSelectDropdown, valuesFor } from "./dropdownValues";
import { symbolSetOf } from "./symbols";
import { holdsMany, knownContacts, type ContactSource, type ContactSources, type PoolPerson } from "./contacts";
import { formatSheetPrefix } from "./predecessorCell";

export interface CellChoice {
  /** What is written to the cell. */
  readonly value: string;
  /** Optional colored pill fill color for dropdown choices. */
  readonly pillColor?: string;
  /** A symbol's mark, drawn before the value exactly as the grid draws the cell. */
  readonly glyph?: string;
  readonly color?: string;
  /** A short note after the value — where a contact came from. */
  readonly hint?: string;
  /** Optional expanded text matched during autocomplete filtering (falls back to `value`). */
  readonly searchText?: string;
}

export interface CellChoices {
  readonly choices: readonly CellChoice[];
  /** Whether a value that is not on the list is accepted. */
  readonly free: boolean;
  /** Whether the cell holds several values, comma-separated. */
  readonly many: boolean;
}

export interface ChoiceContext {
  /** For a contact column. */
  readonly contacts?: ContactSources;
  /** For the resource assignment column — §7.3's pool. */
  readonly pool?: readonly { readonly name: string }[];
  /** For a predecessors column — local rows and cross-sheet targets (`Sheetname:row`). */
  readonly predecessors?: readonly CellChoice[];
}

export interface PredecessorSheetSource {
  readonly id: string;
  readonly name: string;
  readonly columns: readonly Column[];
  readonly rows: readonly { readonly id: string; readonly cells: Record<string, unknown> }[];
}

const MAX_PREDECESSOR_CHOICES_PER_SHEET = 200;

/** Build local and cross-sheet predecessor choices (`Sheetname:row`) for autocomplete. */
export function predecessorChoices(
  sheets: readonly PredecessorSheetSource[],
  activeSheetId?: string,
  activeRowId?: string,
): CellChoice[] {
  const active = (activeSheetId ? sheets.find((s) => s.id === activeSheetId) : undefined) ?? sheets[0];
  if (!active) return [];
  const rowTitle = (sh: PredecessorSheetSource, row: PredecessorSheetSource["rows"][number]) => {
    const nameCol = sh.columns[0];
    const raw = nameCol ? row.cells[nameCol.id] : undefined;
    return typeof raw === "string" && raw.trim() ? raw.trim() : row.id;
  };
  const out: CellChoice[] = [];
  for (let i = 0; i < active.rows.length && out.length < MAX_PREDECESSOR_CHOICES_PER_SHEET; i++) {
    const r = active.rows[i]!;
    if (r.id === activeRowId) continue;
    const n = i + 1;
    const title = rowTitle(active, r);
    out.push({ value: String(n), hint: title, searchText: `${n} ${title}` });
  }
  for (const sh of sheets) {
    if (sh.id === active.id) continue;
    const prefix = formatSheetPrefix(sh.name);
    let added = 0;
    for (let i = 0; i < sh.rows.length && added < MAX_PREDECESSOR_CHOICES_PER_SHEET; i++) {
      const r = sh.rows[i]!;
      const n = i + 1;
      const value = `${prefix}:${n}`;
      const title = rowTitle(sh, r);
      out.push({ value, hint: title, searchText: `${sh.name}:${n} ${title}` });
      added++;
    }
  }
  return out;
}

/**
 * The context, from the raw stores — ONE construction for the grid, the report
 * and `column.choices`, so the person and the agent are offered the same people.
 *
 * ⚠ "You" is the name you go by in a shared room — `collab.displayName`, else
 * `collab.identity` — and a member is a `user` principal some role is granted to.
 * A GROUP principal is not a person and is not offered.
 */
export function choiceContext(src: {
  readonly pool: readonly PoolPerson[];
  readonly grants: readonly { readonly principal: { readonly kind: string; readonly id: string } }[];
  readonly collab: { readonly displayName: string; readonly identity: string };
  readonly columns: ContactSources["columns"];
  readonly rows: ContactSources["rows"];
  readonly sheets?: readonly PredecessorSheetSource[];
  readonly activeSheetId?: string;
  readonly activeRowId?: string;
}): ChoiceContext {
  return {
    pool: src.pool,
    contacts: {
      self: src.collab.displayName.trim() || src.collab.identity.trim(),
      members: src.grants.filter((g) => g.principal.kind === "user").map((g) => g.principal.id),
      pool: src.pool,
      columns: src.columns,
      rows: src.rows,
    },
    ...(src.sheets ? { predecessors: predecessorChoices(src.sheets, src.activeSheetId, src.activeRowId) } : {}),
  };
}

const SOURCE_HINT: Record<ContactSource, string> = {
  you: "you",
  member: "member",
  resource: "resource",
  external: "external",
  sheet: "on this sheet",
};

/**
 * What this column's picker offers, or `null` when the column has no picker.
 *
 * ⚠ A column with a picker and nothing to offer YET — a contact column on a new
 * sheet, a dropdown nobody has listed values for — returns an empty list rather
 * than `null`. "No picker" is a statement about the TYPE; "nothing yet" is a
 * statement about the data, and an agent asking `column.choices` deserves to be
 * told which it is.
 */
export function choicesFor(column: Column, ctx: ChoiceContext = {}): CellChoices | null {
  switch (column.type) {
    case "dropdown": {
      const values = valuesFor(column);
      return {
        choices: values.map((value) => {
          const pillColor = dropdownColorFor(column, value) ?? undefined;
          return pillColor ? { value, pillColor } : { value };
        }),
        // ⚠ The same condition `coerce` refuses on: the flag AND a list to refuse against.
        free: !(column.validation?.restrictToListValues && values.length > 0),
        many: isMultiSelectDropdown(column),
      };
    }
    case "symbol":
      return {
        choices: symbolSetOf(column).symbols.map((s) => ({ value: s.name, glyph: s.glyph, color: s.color })),
        free: false,
        many: false,
      };
    case "contact":
      return {
        choices: knownContacts(ctx.contacts ?? {}).map((c) => ({ value: c.name, hint: SOURCE_HINT[c.source] })),
        free: true,
        many: holdsMany(column),
      };
    case "resourceAssignment":
      return { choices: (ctx.pool ?? []).map((r) => ({ value: r.name })), free: false, many: false };
    case "predecessors":
      return { choices: ctx.predecessors ?? [], free: true, many: true };
    default:
      return null;
  }
}

/** The earlier people in a many-valued draft, and the one being typed now. */
function split(draft: string, many: boolean): { before: string[]; current: string } {
  if (!many) return { before: [], current: draft.trim() };
  const parts = draft.split(",");
  const current = (parts.pop() ?? "").trim();
  return { before: parts.map((p) => p.trim()).filter((p) => p !== ""), current };
}

/**
 * The choices to SHOW for what is in the editor.
 *
 * ⚠⚠ **Unfiltered while the draft is still what the editor opened with.** Opening
 * a cell that says "Green" and seeing a palette of one is a picker that cannot be
 * used to change anything without first deleting the text — so until somebody
 * types, every choice is offered and the current one is highlighted
 * (`openingHighlight`).
 *
 * ⚠ Once they type, a choice is kept if its value CONTAINS the text, any case —
 * "reid" finds "Sam Reid". In a many-valued cell only the text after the last
 * comma filters, and people already named earlier in the cell are not offered
 * again.
 */
export function visibleChoices(
  choices: readonly CellChoice[],
  draft: string,
  seed: string,
  many: boolean,
): CellChoice[] {
  const { before, current } = split(draft, many);
  const taken = new Set(before.map((b) => b.toLowerCase()));
  const open = choices.filter((c) => !taken.has(c.value.toLowerCase()));
  // ⚠ No separate case for an empty `current` — every value contains "", so the
  // filter below already keeps them all (a mutation sweep would call a second
  // test for it equivalent, and it would be right).
  if (draft === seed) return open;
  const q = current.toLowerCase();
  return open.filter((c) => (c.searchText ?? c.value).toLowerCase().includes(q));
}

/**
 * The draft with `value` chosen — replacing the whole cell, or, in a many-valued
 * cell, only the name being typed after the last comma.
 */
export function withChoice(draft: string, value: string, many: boolean): string {
  // Single-valued, `split` has nothing before the current name, so this is `value`.
  return [...split(draft, many).before, value].join(", ");
}

/**
 * Which choice is highlighted when the editor OPENS — the cell's current value,
 * so the palette shows where you are; `-1` when it holds nothing on the list.
 */
export function openingHighlight(shown: readonly CellChoice[], seed: string, many: boolean): number {
  // An empty seed matches nothing: no choice is ever blank.
  const current = split(seed, many).current.toLowerCase();
  return shown.findIndex((c) => c.value.toLowerCase() === current);
}

/**
 * Where the highlight sits for what is in the editor now — on opening, and after
 * every keystroke.
 *
 * ⚠⚠ **Only a CLOSED list highlights for you as you type.** On a symbol palette
 * (or a restricted dropdown, or the resource list) anything but a choice is
 * refused anyway, so the first match is the only useful answer to Enter. On a
 * contact column it would be a trap: typing a NEW person, "Sam", while "Samantha"
 * is known, would put Samantha in the cell. There the arrow keys choose, and
 * Enter keeps what was typed.
 */
export function highlightFor(
  shown: readonly CellChoice[],
  draft: string,
  seed: string,
  picker: Pick<CellChoices, "free" | "many">,
): number {
  if (draft === seed) return openingHighlight(shown, seed, picker.many);
  // ⚠ An EMPTIED editor highlights nothing even on a closed list — deleting the
  // text and pressing Enter is how a cell is cleared, and must not pick the first
  // symbol instead.
  if (picker.free || draft.trim() === "") return -1;
  return shown.length > 0 ? 0 : -1;
}

/**
 * A TYPED draft, with every name that matches a choice in all but case written
 * the way the choice spells it — "sam reid" becomes "Sam Reid".
 *
 * ⚠ For the lists that accept free values (a contact column, an unrestricted
 * dropdown). It is §2.1's "resolves against": a person who typed a known name
 * meant that person, and a second spelling is a second owner to every alert and
 * a second lane on the board. A name that matches nothing is kept as typed — that
 * is how somebody new first arrives. ⚠ A many-valued draft is rejoined with ", ",
 * the separator the cell displays with.
 */
export function resolveTyped(draft: string, choices: readonly CellChoice[], many: boolean): string {
  const known = new Map(choices.map((c) => [c.value.toLowerCase(), c.value]));
  const fix = (s: string) => known.get(s.trim().toLowerCase()) ?? s.trim();
  if (!many) return fix(draft);
  return draft
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .map(fix)
    .join(", ");
}

/**
 * The highlight after an arrow key. Wraps at both ends; from nothing, Down goes to
 * the first choice and Up to the last.
 */
export function stepHighlight(index: number, delta: 1 | -1, count: number): number {
  if (count <= 0) return -1;
  if (index < 0 || index >= count) return delta > 0 ? 0 : count - 1;
  return (index + delta + count) % count;
}
