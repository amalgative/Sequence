/**
 * §19's search box — `keymap.md`'s Global search, `Ctrl`/`Cmd` + `Shift` + `F`.
 *
 * It sits beside the command palette and works like it: type, arrow to a result, Enter. The
 * palette finds COMMANDS; this finds what is IN the schedule — rows as the grid shows them, comments,
 * reports, dashboards, packs, snapshots, views, formatting rules and settings.
 *
 * ⚠ Live results come straight from `conductor/search.ts`'s index (a read, per keystroke); what a
 * person commits to goes through the conductor — Enter is `search.jump`, "Save search" is
 * `search.save`, opening is `search.open` — the same doors an agent uses (invariant 9).
 *
 * Keys, all from the box: ↑ ↓ move · Enter goes to it · Tab / Shift+Tab change the type ·
 * Alt+S saves the search · Esc closes.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useModalFocus } from "../common/modalFocus";
import { commandFor } from "../keys";
import { conductor } from "../conductor/actions";
import { runSearch } from "../conductor/search";
import { useSearchStore } from "../state/searchStore";
import { useHistoryStore } from "../state/historyStore";
import { useSheetStore } from "../store/sheetStore";
import { SEARCH_KINDS, SEARCH_KIND_LABELS, SEARCH_NOT_YET, type SearchKind } from "../model/savedSearch";
import type { SearchHit } from "../engine/search";
import { useT } from "../i18n";

/** What the list shows with an empty box: the schedule's saved searches, then the person's recent ones. */
type Suggestion = { kind: "saved"; id: string; name: string; query: string; kinds: SearchKind[] } | { kind: "recent"; query: string; kinds: SearchKind[] };

/** Short badge per kind, so a column of results can be scanned by type. */
const BADGE: Record<SearchKind, string> = {
  row: "Row",
  comment: "Comment",
  history: "History",
  report: "Report",
  dashboard: "Dashboard",
  pack: "Pack",
  snapshot: "Snapshot",
  view: "View",
  rule: "Rule",
  map: "Map",
  board: "Design Board",
  document: "Document",
  room: "Room",
  setting: "Setting",
};

function Marked({ text, marks }: { text: string; marks: [number, number][] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  marks.forEach(([a, b], i) => {
    if (a < at) return; // overlapping terms: the first wins
    if (a > at) parts.push(text.slice(at, a));
    parts.push(
      <mark key={i} style={{ background: "var(--accent)", color: "var(--bg-app)", borderRadius: 2, padding: "0 1px" }}>
        {text.slice(a, b)}
      </mark>,
    );
    at = b;
  });
  parts.push(text.slice(at));
  return <>{parts}</>;
}

export function SearchPanel({ onResult }: { onResult?: (title: string, result: unknown, action: string) => void }) {
  const { tr } = useT();
  const open = useSearchStore((s) => s.open);
  const openCount = useSearchStore((s) => s.openCount);
  const recent = useSearchStore((s) => s.recent);
  const saved = useSheetStore((s) => s.sheet.savedSearches ?? []);
  const documentOpen = useSheetStore((s) => s.documentOpen);
  // ⚠ Subscribed so an edit made while the box is open re-runs the query against the new text.
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const historyEntries = useHistoryStore((s) => s.entries);

  const [query, setQuery] = useState("");
  /** One facet at a time on screen — `null` is every kind. `search.run` takes several. */
  const [facet, setFacet] = useState<SearchKind | null>(null);
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /**
   * Where focus was before the box opened. ⚠ Given back on close: without it focus fell to the page
   * body, and the grid's own keys — Ctrl+S among them — did nothing until somebody clicked a cell.
   * Found by driving. A jump that selects a row moves the grid's selection, which focuses its cell.
   */
  const returnFocus = useRef<HTMLElement | null>(null);

  // The chord, through the conductor — the key and Edit ▸ Search everything… are one path.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (commandFor(e, { app: true }) === "search.open") {
        e.preventDefault();
        if (useSearchStore.getState().open) useSearchStore.getState().hide();
        else void conductor.dispatch("search.open", {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Every open (the chord, the menu, a saved search, an agent) takes the store's query and facets.
  // ⚠ A LAYOUT effect, and the focus is not deferred a frame: opened from the grid, keys typed in
  //   that frame went to the GRID, which began editing the selected cell (found by driving).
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
    const s = useSearchStore.getState();
    setQuery(s.query);
    setFacet(s.kinds.length === 1 ? s.kinds[0] : null);
    setIndex(0);
    setNote(null);
    inputRef.current?.focus();
    // The selection waits for the query above to reach the input; the FOCUS may not wait.
    requestAnimationFrame(() => inputRef.current?.select());
  }, [open, openCount]);

  const result = useMemo(
    () => (open && query.trim() ? runSearch(query, facet ? [facet] : [], 200) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, query, facet, sheet, derived, historyEntries],
  );
  const suggestions: Suggestion[] = useMemo(
    () => [
      ...saved.map((x) => ({ kind: "saved" as const, id: x.id, name: x.name, query: x.query, kinds: x.kinds })),
      ...recent.map((r) => ({ kind: "recent" as const, query: r.query, kinds: r.kinds })),
    ],
    [saved, recent],
  );
  /** The facets worth offering: every kind with a match, plus the one chosen even if it has none. */
  const facets = useMemo(
    () => (result ? SEARCH_KINDS.filter((k) => result.facets[k] > 0 || k === facet) : []),
    [result, facet],
  );
  const count = result ? result.hits.length : suggestions.length;

  const close = useCallback(() => useSearchStore.getState().hide(), []);

  const jump = useCallback(
    async (h: SearchHit) => {
      useSearchStore.getState().remember(query, facet ? [facet] : [], Date.now());
      // ⚠ A row jump hands focus to the GRID, whose keys then act on the row just selected — arrow
      //   keys move from it, Ctrl+S saves. Anything else gets focus back where it was.
      if (h.kind === "row") returnFocus.current = document.querySelector<HTMLElement>(".grid-root") ?? returnFocus.current;
      close();
      const r = await conductor.dispatch("search.jump", { kind: h.kind, id: h.id, ...(h.columnId ? { columnId: h.columnId } : {}), ...(h.kind === "comment" || h.kind === "document" || h.kind === "history" ? { rowId: h.rowId ?? null } : {}), ...(h.sheetId ? { sheetId: h.sheetId } : {}) });
      onResult?.("Go to a search result", r.ok ? r.result : { error: r.error }, "search.jump");
    },
    [query, facet, close, onResult],
  );

  const runSuggestion = (s: Suggestion) => {
    setQuery(s.query);
    setFacet(s.kinds.length === 1 ? s.kinds[0] : null);
    setIndex(0);
  };

  const saveSearch = async () => {
    if (!query.trim()) return setNote("Type something to search for first.");
    const name = window.prompt("Save this search as:", query.trim());
    if (!name?.trim()) return;
    const r = await conductor.dispatch("search.save", { name: name.trim(), query: query.trim(), kinds: facet ? [facet] : [] });
    const res = (r.ok ? r.result : { error: r.error }) as { error?: string; name?: string };
    setNote(res.error ?? `Saved “${res.name}” with this schedule.`);
    inputRef.current?.focus();
  };

  /**
   * ⚠ Tab stays in the box — `modalFocus.ts`. Tab IN THE FIELD still cycles the facets while there
   * are results (the field's own handler); from the facet buttons and with no results it used to
   * walk out behind the backdrop. Focus in and back out stay this file's own (above).
   */
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open, noInitialFocus: true });

  const cycleFacet = (by: number) => {
    const order: (SearchKind | null)[] = [null, ...facets];
    const at = order.indexOf(facet);
    setFacet(order[(at + by + order.length) % order.length]);
    setIndex(0);
  };

  if (!open) return null;

  return (
    <div
      onMouseDown={close}
      style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.4)", display: "flex", justifyContent: "center", paddingTop: "10vh" }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search this schedule"
        data-search-box
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(760px, 92vw)",
          maxHeight: "76vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          boxShadow: "0 16px 48px rgba(0,0,0,0.5)",
          overflow: "hidden",
        }}
      >
        <input
          ref={inputRef}
          value={query}
          aria-label="Search this schedule"
          placeholder={documentOpen ? "Search this schedule — rows, dates, comments, reports, settings…" : "Search settings — open a schedule to search its contents"}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
            setNote(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(count - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            } else if (e.key === "Tab" && result) {
              e.preventDefault();
              cycleFacet(e.shiftKey ? -1 : 1);
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (result && result.hits[index]) void jump(result.hits[index]);
              else if (!result && suggestions[index]) runSuggestion(suggestions[index]);
            } else if (e.altKey && (e.key === "s" || e.key === "S" || e.code === "KeyS")) {
              e.preventDefault();
              void saveSearch();
            }
          }}
          style={{ padding: "11px 14px", fontSize: 14, background: "transparent", border: 0, borderBottom: "1px solid var(--border)", color: "var(--text)" }}
        />

        {result && (
          <>
            <div
              data-search-summary=""
              style={{
                padding: "4px 12px",
                fontSize: 11,
                color: "var(--text-dim)",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <span>
                {result.total} {result.total === 1 ? "result" : "results"} across {facets.length} {facets.length === 1 ? "category" : "categories"}
              </span>
              {result.more > 0 && <span>{result.hits.length} shown</span>}
            </div>
            <div role="tablist" aria-label="Kinds" style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: "6px 10px", borderBottom: "1px solid var(--border)" }}>
            {[null, ...facets].map((k) => {
              const n = k ? result.facets[k] : result.total;
              const on = k === facet;
              return (
                <button
                  key={k ?? "all"}
                  role="tab"
                  aria-selected={on}
                  data-facet={k ?? "all"}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setFacet(k);
                    setIndex(0);
                    inputRef.current?.focus();
                  }}
                  style={{
                    font: "inherit",
                    fontSize: 11,
                    padding: "2px 8px",
                    borderRadius: 10,
                    cursor: "pointer",
                    border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`,
                    background: on ? "var(--accent)" : "transparent",
                    color: on ? "var(--bg-app)" : "var(--text)",
                  }}
                >
                  {k ? SEARCH_KIND_LABELS[k] : "All"} {n}
                </button>
              );
            })}
          </div>
          </>
        )}

        <div style={{ overflow: "auto", flex: "1 1 auto" }}>
          {result && result.hits.length === 0 && (
            <div style={{ padding: 14, fontSize: 12, color: "var(--text-dim)" }}>
              {result.total > 0 && facet ? `Nothing in ${SEARCH_KIND_LABELS[facet].toLowerCase()} — ${result.total} elsewhere. Tab changes the type.` : `Nothing matches “${query.trim()}”.`}
            </div>
          )}
          {result?.hits.map((h, i) => (
            <div
              key={`${h.kind}:${h.id}`}
              data-search-hit={h.kind}
              onMouseEnter={() => setIndex(i)}
              onMouseDown={() => void jump(h)}
              style={{
                padding: "6px 14px",
                cursor: "pointer",
                background: i === index ? "var(--bg-elev)" : "transparent",
                borderLeft: `2px solid ${i === index ? "var(--accent)" : "transparent"}`,
              }}
            >
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 9, letterSpacing: 0.4, textTransform: "uppercase", color: "var(--text-dim)", minWidth: 62 }}>{BADGE[h.kind]}</span>
                <span style={{ fontSize: 13, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.title}</span>
                <span style={{ flex: 1 }} />
                <span style={{ fontSize: 10, color: "var(--text-dim)", whiteSpace: "nowrap" }}>{h.where}</span>
              </div>
              <div style={{ fontSize: 11, color: "var(--text-dim)", marginLeft: 70, marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {/* ⚠ No extra fade: `--text-dim` is already the faintest text that reads at 4.5:1, and 0.8 on top of it fell to 3.4:1 in the light theme (2026-10-06). */}
                <span>{h.field}: </span>
                <Marked text={h.snippet} marks={h.marks} />
              </div>
            </div>
          ))}
          {result && result.more > 0 && <div style={{ padding: "6px 14px", fontSize: 11, color: "var(--text-dim)" }}>…and {result.more} more. Add a word to narrow it.</div>}

          {!result && suggestions.length === 0 && (
            <div style={{ padding: 14, fontSize: 12, color: "var(--text-dim)" }}>Type to search. Saved searches and your recent ones appear here.</div>
          )}
          {!result &&
            suggestions.map((s, i) => (
              <div
                key={s.kind === "saved" ? s.id : `r${i}`}
                data-search-suggestion={s.kind}
                onMouseEnter={() => setIndex(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  runSuggestion(s);
                  inputRef.current?.focus();
                }}
                style={{ padding: "6px 14px", cursor: "pointer", display: "flex", gap: 8, alignItems: "baseline", background: i === index ? "var(--bg-elev)" : "transparent", borderLeft: `2px solid ${i === index ? "var(--accent)" : "transparent"}` }}
              >
                <span style={{ fontSize: 9, letterSpacing: 0.4, textTransform: "uppercase", color: "var(--text-dim)", minWidth: 62 }}>{s.kind === "saved" ? "Saved" : "Recent"}</span>
                <span style={{ fontSize: 13, color: "var(--text)" }}>{s.kind === "saved" ? s.name : s.query}</span>
                {s.kind === "saved" && <span style={{ fontSize: 11, color: "var(--text-dim)" }}>“{s.query}”</span>}
                {s.kinds.length > 0 && <span style={{ fontSize: 10, color: "var(--text-dim)" }}>in {s.kinds.map((k) => SEARCH_KIND_LABELS[k].toLowerCase()).join(", ")}</span>}
                <span style={{ flex: 1 }} />
                {s.kind === "saved" && (
                  <button
                    className="tool"
                    aria-label={`Delete the saved search ${s.name}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={async () => {
                      const r = await conductor.dispatch("search.deleteSaved", { id: s.id });
                      setNote(r.ok ? `Deleted “${s.name}”. Undo brings it back.` : r.error);
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
        </div>

        <div style={{ borderTop: "1px solid var(--border)", padding: "6px 12px", fontSize: 10, color: "var(--text-dim)", display: "grid", gap: 3 }}>
          {note && (
            <div role="status" style={{ color: "var(--text)", fontSize: 11 }}>
              {note}
            </div>
          )}
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span>↑ ↓ choose · Enter go · Tab type · Alt+S save · Esc close</span>
            <span style={{ flex: 1 }} />
            {!result && recent.length > 0 && (
              <button
                type="button"
                data-search-clear-recent=""
                className="tool"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void conductor.dispatch("search.clearRecent", {})}
              >
                Clear recent
              </button>
            )}
            <button className="tool" disabled={!query.trim()} onMouseDown={(e) => e.preventDefault()} onClick={() => void saveSearch()}>
              {tr("Save search")}…
            </button>
          </div>
          <div data-search-not-yet>{SEARCH_NOT_YET}</div>
        </div>
      </div>
    </div>
  );
}
