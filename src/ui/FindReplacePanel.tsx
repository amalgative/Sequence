/**
 * Find and replace — Edit ▸ Find and replace…, `Ctrl+H` (`Cmd+Option+F` on a Mac, where `Cmd+H` hides
 * the app).
 *
 * ⚠ **Not modal, deliberately.** It floats over the corner of the grid with no backdrop, because the
 * point of stepping through matches is to SEE each one where it sits; a dimmed grid behind a modal is
 * the one thing a find dialog must not do. The grid stays live — a person can click a cell, scroll,
 * or edit, and the count follows.
 *
 * ⚠ **Every change goes through the conductor** — Find next is `search.jump`, Replace and Replace all
 * are `edit.replace`, opening is `edit.findReplace` — the doors an agent uses. The live count reads
 * the same plan `edit.replace` writes from (`conductor/findReplace.ts`), so the dialog cannot say "12
 * matches" while the replace finds 11.
 *
 * Keys, from the fields: Enter finds the next match (Shift+Enter the previous) · Enter in "Replace
 * with" replaces the current one · Esc closes.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { commandFor } from "../keys";
import { conductor } from "../conductor/actions";
import { planReplace, replaceableColumn, selectionBlock, visibleRowOrder, type ReplaceHit } from "../conductor/findReplace";
import { countSentence, replaceSentence } from "../model/findReplace";
import { cellKey, useFindReplaceStore, type FindScope } from "../state/findReplaceStore";
import { useSheetStore } from "../store/sheetStore";
import { useT } from "../i18n";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const label: React.CSSProperties = { fontSize: 11, color: "var(--text-dim)", flex: "0 0 92px" };
const field: React.CSSProperties = { flex: "1 1 auto", minWidth: 0 };
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "3px 0" };
const check: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, cursor: "pointer", whiteSpace: "nowrap" };

export function FindReplacePanel() {
  const { tr } = useT();
  const open = useFindReplaceStore((s) => s.open);
  const openCount = useFindReplaceStore((s) => s.openCount);
  const documentOpen = useSheetStore((s) => s.documentOpen);
  // ⚠ Subscribed so an edit, an undo, a filter or a sort made while the dialog is open re-counts.
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const view = useSheetStore((s) => s.view);

  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const [scope, setScope] = useState<FindScope>("all");
  const [chosen, setChosen] = useState<string[]>([]);
  /** The selection "Selection only" means — CAPTURED, because Find next moves the selection. */
  const [block, setBlock] = useState<{ rowIds: string[]; columnIds: string[] } | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [docked, setDocked] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  // The chord, through the conductor — the key and Edit ▸ Find and replace… are one path.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (commandFor(e, { app: true, editing: useSheetStore.getState().editing }) !== "edit.findReplace") return;
      // ⚠ Chromium opens its history page on Ctrl+H; the dialog is what was asked for.
      e.preventDefault();
      void conductor.dispatch("edit.findReplace", {});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const close = useCallback(() => useFindReplaceStore.getState().hide(), []);

  // Every open takes the prefill and the focus. ⚠ A layout effect, for `SearchPanel`'s reason: keys
  // typed in the frame after Ctrl+H must land in Find, not begin editing the selected cell.
  useLayoutEffect(() => {
    if (!open) {
      const back = returnFocus.current;
      returnFocus.current = null;
      if (back && back.isConnected) requestAnimationFrame(() => back.focus());
      return;
    }
    if (!returnFocus.current && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
      returnFocus.current = document.activeElement;
    }
    const p = useFindReplaceStore.getState().prefill;
    if (p.find !== undefined) setFind(p.find);
    if (p.replace !== undefined) setReplace(p.replace);
    if (p.matchCase !== undefined) setMatchCase(p.matchCase);
    if (p.wholeWord !== undefined) setWholeWord(p.wholeWord);
    if (p.regex !== undefined) setRegex(p.regex);
    if (p.scope !== undefined) {
      setScope(p.scope);
      if (p.scope === "selection") setBlock(selectionBlock());
    }
    setNote(null);
    findRef.current?.focus();
    requestAnimationFrame(() => findRef.current?.select());
  }, [open, openCount]);

  /** The columns "Chosen columns" offers — every one find and replace can write, shown ones first. */
  const offered = useMemo(
    () => sheet.columns.filter(replaceableColumn).sort((a, b) => Number(!!a.hidden) - Number(!!b.hidden)),
    [sheet.columns],
  );

  /** Where to look, as `edit.replace` takes it. One function for the count and for the write. */
  const where = useMemo((): { columnIds?: string[]; rowIds?: string[]; problem?: string } => {
    if (scope === "columns") return chosen.length ? { columnIds: chosen } : { problem: "Choose at least one column to look in." };
    if (scope === "selection") return block ? { columnIds: block.columnIds, rowIds: block.rowIds } : { problem: "Select some cells in the grid first." };
    return {};
  }, [scope, chosen, block]);

  const plan = useMemo(() => {
    if (!open || !documentOpen || find === "" || where.problem) return null;
    return planReplace({
      sheet,
      derived,
      spec: { find, matchCase, wholeWord, regex },
      replace,
      columnIds: where.columnIds,
      rowIds: where.rowIds,
      rowOrder: visibleRowOrder(),
    });
    // `view` re-orders the steps when the grid is sorted or filtered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, documentOpen, find, replace, matchCase, wholeWord, regex, where, sheet, derived, view]);

  const hits: ReplaceHit[] = useMemo(() => plan?.hits ?? [], [plan]);
  const keys = useMemo(() => hits.map((h) => cellKey(h.rowId, h.columnId)), [hits]);

  // The grid's tint follows the matches; closing the dialog clears it (`hide`).
  useEffect(() => {
    if (!open) return;
    useFindReplaceStore.getState().highlight(new Set(keys), current && keys.includes(current) ? current : null);
  }, [open, keys, current]);

  /** The match after (or before) the one last stepped to — or, the first time, after the selected cell. */
  const neighbour = useCallback(
    (by: 1 | -1, from: string | null = current): number => {
      if (keys.length === 0) return -1;
      const at = from ? keys.indexOf(from) : -1;
      if (at >= 0) return (at + by + keys.length) % keys.length;
      // Nothing stepped to yet: start from the selected cell, in the grid's own order.
      const { selection } = useSheetStore.getState();
      const rowRank = new Map(visibleRowOrder().map((id, i) => [id, i]));
      const colRank = new Map(sheet.columns.map((c, i) => [c.id as string, i]));
      const rank = (r: string, c: string) => (rowRank.get(r) ?? 1e9) * 10000 + (colRank.get(c) ?? 0);
      const here = selection.rowId && selection.columnId ? rank(selection.rowId, selection.columnId) : -1;
      if (by === 1) {
        const i = hits.findIndex((h) => rank(h.rowId, h.columnId) > here);
        return i >= 0 ? i : 0;
      }
      for (let i = hits.length - 1; i >= 0; i--) if (rank(hits[i].rowId, hits[i].columnId) < here) return i;
      return hits.length - 1;
    },
    [current, keys, hits, sheet.columns],
  );

  const goTo = useCallback(
    async (i: number) => {
      const h = hits[i];
      if (!h) return;
      const key = cellKey(h.rowId, h.columnId);
      setCurrent(key);
      const r = await conductor.dispatch("search.jump", { kind: "row", id: h.rowId, columnId: h.columnId });
      const res = (r.ok ? r.result : { error: r.error }) as { error?: string; hiddenByFilter?: boolean };
      const why =
        h.status === "locked"
          ? " This row is locked, so it will be skipped."
          : h.status === "refused"
            ? ` This one will not be replaced: ${h.reason}`
            : "";
      setNote(
        res.error ??
          `Match ${i + 1} of ${hits.length}.${res.hiddenByFilter ? " Its row is hidden by the filter or the search box." : ""}${why}`,
      );
      // ⚠ Selecting a cell focuses the grid; the person is still working in this dialog.
      requestAnimationFrame(() => findRef.current?.focus());
    },
    [hits],
  );

  const findNext = (by: 1 | -1 = 1) => {
    if (!plan || plan.error) return;
    if (hits.length === 0) return setNote(`Nothing matches “${find}”.`);
    void goTo(neighbour(by));
  };

  const params = () => ({
    find,
    replace,
    matchCase,
    wholeWord,
    regex,
    ...(where.columnIds ? { columns: where.columnIds } : {}),
    ...(where.rowIds ? { rowIds: where.rowIds } : {}),
  });

  /** Replace the match last stepped to, then step on. The first press, with none stepped to, finds one. */
  const replaceOne = async () => {
    if (!plan || plan.error || hits.length === 0) return findNext();
    const at = current ? keys.indexOf(current) : -1;
    if (at < 0) return findNext();
    const h = hits[at];
    const next = hits.length > 1 ? keys[(at + 1) % keys.length] : null;
    if (h.status !== "replace") {
      setNote(h.status === "locked" ? "That row is locked, so it was skipped." : h.status === "refused" ? `Not replaced: ${h.reason}` : "That cell already reads that way.");
    } else {
      const r = await conductor.dispatch("edit.replace", { ...params(), rowIds: [h.rowId], columns: [h.columnId] });
      const res = (r.ok ? r.result : { error: r.error }) as { error?: string; replaced?: number };
      if (res.error) return setNote(res.error);
      setNote(`Replaced ${plural(res.replaced ?? 0, "match", "matches")} in this cell. Undo puts it back.`);
    }
    // Step on from where the replaced cell WAS — it may no longer match at all.
    if (next) {
      setCurrent(next);
      const [rowId, columnId] = next.split("|");
      await conductor.dispatch("search.jump", { kind: "row", id: rowId, columnId });
      requestAnimationFrame(() => findRef.current?.focus());
    } else setCurrent(null);
  };

  const replaceAll = async () => {
    if (!plan || plan.error || plan.matches === 0) return;
    const r = await conductor.dispatch("edit.replace", params());
    const res = (r.ok ? r.result : { error: r.error }) as Record<string, unknown> & { error?: string };
    if (res.error) return setNote(res.error);
    setCurrent(null);
    const sentence = replaceSentence({
      matches: Number(res.matches ?? 0),
      replaced: Number(res.replaced ?? 0),
      replacedRows: Number(res.replacedRows ?? 0),
      lockedRows: Number(res.lockedRows ?? 0),
      refused: (res.refused as { column: string; count: number }[]) ?? [],
      formulas: Number(res.formulas ?? 0),
      unchanged: Number(res.unchanged ?? 0),
    });
    setNote(`${sentence}${Number(res.replaced ?? 0) > 0 ? " Undo puts every one back." : ""}`);
    findRef.current?.focus();
  };

  if (!open) return null;

  const status = !documentOpen
    ? "Open a schedule to search its cells."
    : where.problem
      ? where.problem
      : find === ""
        ? "Type something to find."
        : plan?.error
          ? plan.error
          : plan
            ? countSentence(plan)
            : "";
  const failing = !!plan?.error || !!where.problem;
  const canReplace = !!plan && !plan.error && plan.matches > 0;
  const activeIdx = current ? keys.indexOf(current) : -1;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={tr("Find and replace")}
      data-find-replace
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
      style={{
        position: "fixed",
        // Below the app toolbar and the timeline's own control row, so neither is covered.
        top: docked ? 78 : 112,
        ...(docked
          ? { left: "50%", transform: "translateX(-50%)", width: "min(760px, 94vw)" }
          : { right: 24, width: 460, maxWidth: "92vw" }),
        // Below the menu bar (50) and any modal (100): see `theme/popupStacking.test.ts`.
        zIndex: 30,
        background: "var(--bg-panel)",
        border: "1px solid var(--border)",
        boxShadow: "0 12px 40px rgba(0,0,0,0.5)",
        fontSize: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <strong style={{ flex: "1 1 auto" }}>{tr("Find and replace")}</strong>
        <span
          data-find-replace-counter
          style={{
            fontSize: 11,
            color: "var(--text-dim)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {hits.length > 0 ? `${activeIdx >= 0 ? activeIdx + 1 : 0} / ${hits.length}` : "0 / 0"}
        </span>
        <button
          type="button"
          className="tool"
          data-find-replace-dock
          aria-pressed={docked}
          onClick={() => setDocked((v) => !v)}
          title={tr("Switch between inline bar and floating card")}
        >
          {docked ? tr("Floating") : tr("Inline")}
        </button>
        <button type="button" className="tool" aria-label="Close Find and replace" onClick={close}>
          ✕
        </button>
      </div>

      <div style={{ padding: "8px 12px" }}>
        <label style={row}>
          <span style={label}>{tr("Find")}</span>
          <input
            ref={findRef}
            aria-label={tr("Find")}
            value={find}
            spellCheck={false}
            onChange={(e) => {
              setFind(e.target.value);
              setCurrent(null);
              setNote(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                findNext(e.shiftKey ? -1 : 1);
              }
            }}
            style={field}
          />
          <button
            type="button"
            className="tool"
            data-find-replace-prev
            aria-label={tr("Previous match")}
            disabled={!canReplace}
            onClick={() => findNext(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            className="tool"
            data-find-replace-next
            aria-label={tr("Next match")}
            disabled={!canReplace}
            onClick={() => findNext(1)}
          >
            ›
          </button>
        </label>
        <label style={row}>
          <span style={label}>{tr("Replace with")}</span>
          <input
            aria-label={tr("Replace with")}
            value={replace}
            spellCheck={false}
            onChange={(e) => {
              setReplace(e.target.value);
              setNote(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void replaceOne();
              }
            }}
            style={field}
          />
        </label>

        <div style={{ ...row, gap: 14, paddingLeft: 100 }}>
          <label style={check}>
            <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
            {tr("Match case")}
          </label>
          <label style={check}>
            <input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} />
            Whole word
          </label>
          <label style={check}>
            <input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} />
            Regular expression
          </label>
        </div>

        <div role="radiogroup" aria-label="Look in" style={{ ...row, alignItems: "flex-start" }}>
          <span style={{ ...label, paddingTop: 2 }}>Look in</span>
          <div style={{ display: "grid", gap: 3, flex: "1 1 auto" }}>
            {(
              [
                ["all", "All columns"],
                ["columns", "Chosen columns"],
                ["selection", "Selection only"],
              ] as const
            ).map(([value, text]) => (
              <label key={value} style={check}>
                <input
                  type="radio"
                  name="find-replace-scope"
                  checked={scope === value}
                  onChange={() => {
                    setScope(value);
                    setCurrent(null);
                    if (value === "selection") setBlock(selectionBlock());
                  }}
                />
                {text}
                {value === "selection" && scope === "selection" && block && (
                  <span style={{ color: "var(--text-dim)" }}>
                    — {plural(block.rowIds.length, "row")} × {plural(block.columnIds.length, "column")}{" "}
                    <button
                      type="button"
                      className="tool"
                      style={{ height: 20, padding: "0 6px", fontSize: 10 }}
                      onClick={(e) => {
                        e.preventDefault();
                        setBlock(selectionBlock());
                      }}
                    >
                      Use the current selection
                    </button>
                  </span>
                )}
              </label>
            ))}
            {scope === "columns" && (
              <div
                data-find-columns
                style={{ maxHeight: 132, overflow: "auto", border: "1px solid var(--border)", padding: "4px 6px", display: "grid", gap: 2 }}
              >
                {offered.map((c) => (
                  <label key={c.id} style={check}>
                    <input
                      type="checkbox"
                      checked={chosen.includes(c.id)}
                      onChange={(e) => {
                        setChosen((xs) => (e.target.checked ? [...xs, c.id] : xs.filter((x) => x !== c.id)));
                        setCurrent(null);
                      }}
                    />
                    {c.name}
                    {c.hidden && <span style={{ color: "var(--text-dim)" }}>(hidden)</span>}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        <div
          role="status"
          data-find-count
          style={{ marginTop: 6, fontSize: 12, color: failing ? "var(--danger)" : "var(--text)" }}
        >
          {status}
        </div>
        {note && (
          <div data-find-note style={{ marginTop: 4, fontSize: 11, color: "var(--text-dim)" }}>
            {note}
          </div>
        )}
        <div style={{ marginTop: 6, fontSize: 10, color: "var(--text-dim)" }}>
          Calculated columns (dates, floats, formulas) are not changed. Locked rows are skipped.
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <button type="button" className="tool" disabled={!canReplace} onClick={() => findNext(-1)}>
          Find previous
        </button>
        <button type="button" className="tool" disabled={!canReplace} onClick={() => findNext(1)}>
          {tr("Find next")}
        </button>
        <button type="button" className="tool" disabled={!canReplace} onClick={() => void replaceOne()}>
          {tr("Replace")}
        </button>
        <button type="button" className="btn" disabled={!canReplace} onClick={() => void replaceAll()}>
          {tr("Replace all")}
        </button>
      </div>
    </div>
  );
}
