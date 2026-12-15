/**
 * Per-row detail — `spec.md` §3.7.
 *
 * "Any row opens into a detail panel showing every column (including hidden
 * ones, marked), the comment thread, attachments, the activity log, linked
 * records, and — on scheduled sheets — the Why is this date? panel (§4.9)."
 *
 * ⚠ **§4.9's panel is a SECTION here, not a sibling.** The clause says the
 * detail panel *contains* it, and this used to be the whole of the dock's
 * "Detail" tab — so the tab kept its id and its keybinding, and gained the rest
 * of the clause around it. Anything that opened Detail still lands on the same
 * answer, one scroll further down.
 *
 * ⚠ **Read-only, deliberately.** §3.7 says "showing"; the grid is the editing
 * surface. Editing here would mean inventing an input for hidden and derived
 * columns, and a derived one cannot be written at all (invariant 2). The value
 * this panel adds today is that it is the ONLY place a hidden column can be
 * read — the constraint block, §4.7's progress columns and §5.2's variances all
 * ship hidden.
 *
 * ⚠ §8.5's EAC picker is not an exception to that. It writes nothing to the
 * sheet — it chooses which forecast this panel COMPUTES from data it is already
 * showing. The rule the paragraph above states is about editing row data, and a
 * read-only panel is still allowed to ask its own question.
 */

import { activeBaseline } from "../../model/baseline";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { PICTURE_ACCEPT, usePictureChooser } from "../../render/milestoneMap/usePictureChooser";
import { mediaSizeText } from "../../model/milestoneMap";
import { attachToRow, removeFromRow, rowPictures, type PictureNote, type RowPicture } from "./rowPictures";

import { sheetBackedReader } from "../../model/sheetBacked";
import type { Sheet } from "../../model/sheet";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../../conductor/actions";
import { findSystemColumn } from "../../model/column";
import { encodeLink, formatSheetPrefix, parsePredecessorCell, readLinks } from "../../model/predecessorCell";
import { describeSplit, readSplits } from "../../model/splitCell";
import { readHammock, type HammockEnd } from "../../model/hammockCell";
import { useNoticeStore } from "../../state/noticeStore";
import { DETAIL_SECTIONS, rowDetailFields } from "../../model/rowDetail";
import { makeFormulaCellReader } from "../../engine/formula/evaluate";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useSettingsStore } from "../../state/settingsStore";
import { costOfFor } from "../../engine/cost";
import { SpecRef, specRef } from "../specRef";

import { label, sectionTitle } from "./rowDetailStyles";
import { AssignFromPanel, isAssignmentColumn, RowFormatProvenance, RowEarnedValue } from "./RowAnalysisSections";
import { RowActivity, RowComments } from "./RowCollabSections";
export { RowActivity, RowComments, RowFormatProvenance, RowEarnedValue };

export function RowDetailFields() {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const formulas = useSheetStore((s) => s.formulas);
  const displayFormat = useSettingsStore((s) => s.settings.grid);
  const selection = useSheetStore((s) => s.selection);
  const row = selection.rowId ? sheet.rows.find((r) => r.id === selection.rowId) : undefined;
  if (!row) return null;

  const primaryBaseline = activeBaseline(sheet);
  const pool = useResourcePoolStore.getState().pool;
  const fields = rowDetailFields(
    sheet.columns,
    row,
    derived?.tasks.get(row.id),
    primaryBaseline,
    // §8.2, through the shared reader — see `costOfFor`.
    costOfFor(sheet, derived, pool)(row.id),
    // §1.4's row numbers, so a predecessor reads as "2" and not as a stored id.
    sheet.rows.map((r) => String(r.id)),
    /**
     * §16.2's quantities and §7.3's assignments — `plan.md` D21.
     *
     * ⚠⚠ **This argument was MISSED when the reader landed**, so the panel kept
     * showing both columns blank while the CSV, the XLSX and the plot had been
     * fixed. The tests passed because they call `rowDetailFields` DIRECTLY and
     * pass the reader themselves — the function was right and its one real
     * caller was not. Exactly the gap `conductor/exportFidelity.test.ts` was
     * written about, repeated within the hour.
     */
    sheetBackedReader(sheet, pool),
    sheets.filter((s) => s.id !== sheet.id).map((s) => ({ id: s.id, name: s.name, rowIds: s.rows.map((r) => r.id) })),
    makeFormulaCellReader(formulas, displayFormat),
  );
  const rowNumber = sheet.rows.findIndex((r) => r.id === row.id) + 1;
  const hiddenCount = fields.filter((f) => f.hidden).length;

  return (
    <div>
      <div style={{ fontSize: 14, color: "var(--text)" }}>
        {`Row ${rowNumber} — ${fields[0]?.text || "(unnamed)"}`}
      </div>
      <div style={sectionTitle}>
        Fields
        {/* Invariant 8's habit, applied to a panel: say what is being shown that
            the grid is not, rather than leaving the reader to notice. */}
        {hiddenCount > 0 && (
          <span style={{ textTransform: "none", letterSpacing: 0, opacity: 0.8 }}>
            {` · ${hiddenCount} hidden ${hiddenCount === 1 ? "column" : "columns"} shown here`}
          </span>
        )}
      </div>
      {fields.map((f) => (
        <div key={f.columnId} style={{ display: "flex", gap: 10, padding: "3px 0", fontSize: 12 }}>
          <div style={label}>
            {f.name}
            {/* §3.7 — "including hidden ones, MARKED". The mark is the clause. */}
            {f.hidden && (
              <span title={`Hidden in the grid — the row detail shows it here${specRef("§3.7")}`} style={{ opacity: 0.7 }}>
                {" ·"} hidden
              </span>
            )}
          </div>
          <div
            style={{
              color: f.empty ? "var(--text-dim)" : "var(--text)",
              // Derived columns are italic wherever they appear, as in the grid.
              fontStyle: f.derived ? "italic" : "normal",
            }}
            title={f.derived ? "Computed by the engine — never stored" : undefined}
          >
            {/* An em dash rather than an empty div: a blank row of nothing reads
                as a rendering fault, and "no value" is a real answer. */}
            {f.empty ? "—" : f.text}
          </div>
          {/**
            * §7.3's THIRD assignment surface — "assignment via the grid cell,
            * the detail panel, or drag from a resource list onto Gantt bars".
            *
            * ⚠⚠ **A NAMED EXCEPTION to §3.7, ruled on 2026-08-21**, not a
            * loosening. §3.7 says the panel is "showing" and this file has been
            * read-only on that basis; §7.3 lists the panel as an assignment
            * surface. Two sections disagreed and the code followed §3.7, leaving
            * §7.3 a third short.
            *
            * ⚠ The read-only rule has a SECOND justification that does not reach
            * this case: `actions.ts` gives it as "a derived column cannot be
            * written back at all (invariant 2)". An assignment is AUTHORED and
            * lives on the sheet, so invariant 2 is simply not about it — which is
            * what makes this an exception with a reason rather than a carve-out.
            *
            * ⚠ ONE field. Every other field in this panel stays read-only, and
            * the grid remains the editing surface for everything §3.7 governs.
            */}
          {isAssignmentColumn(sheet, f.columnId) && <AssignFromPanel rowId={String(row.id)} />}
          {sheet.columns.find((c) => c.id === f.columnId)?.type === "predecessors" && (
            <AddPredecessorFromPanel rowId={String(row.id)} columnId={f.columnId} />
          )}
        </div>
      ))}
      {/* §6.6 — here, directly under the fields, so it is on BOTH of App's detail branches
          (scheduled and not) without either having to remember it. */}
      <RowPictures rowId={String(row.id)} />
    </div>
  );
}

function AddPredecessorFromPanel({ rowId, columnId }: { rowId: string; columnId: string }) {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const setCell = useSheetStore((s) => s.setCell);
  const [chosen, setChosen] = useState("");

  const row = sheet.rows.find((r) => String(r.id) === rowId);
  if (!row) return null;
  const rowIds = sheet.rows.map((r) => String(r.id));
  const otherSheets = sheets
    .filter((s) => s.id !== sheet.id)
    .map((s) => ({ id: s.id, name: s.name, rowIds: s.rows.map((r) => String(r.id)) }));

  const rowTitle = (sh: Sheet, r: Sheet["rows"][number], idx: number) => {
    const col = sh.columns[0];
    const v = col ? r.cells[col.id] : undefined;
    return typeof v === "string" && v.trim() ? `${idx + 1} — ${v.trim()}` : `${idx + 1}`;
  };

  const add = () => {
    if (!chosen) return;
    const parsed = parsePredecessorCell(chosen, rowIds, rowId, otherSheets, sheet.name);
    if (parsed.links.length === 0) return;
    const current = Array.isArray(row.cells[columnId]) ? (row.cells[columnId] as string[]).map(String) : [];
    const existing = new Set(readLinks(current).map(encodeLink));
    const additions = parsed.links.map(encodeLink).filter((encoded) => !existing.has(encoded));
    if (additions.length > 0) {
      setCell(row.id, columnId as never, [...current, ...additions]);
    }
    setChosen("");
  };

  return (
    <div style={{ display: "flex", gap: 4, alignItems: "center", marginLeft: 6 }}>
      <select
        aria-label="Add predecessor"
        value={chosen}
        onChange={(e) => setChosen(e.target.value)}
        style={{
          fontSize: 11,
          padding: "2px 4px",
          background: "var(--bg-app)",
          color: "var(--text)",
          border: "1px solid var(--border)",
          borderRadius: 3,
          maxWidth: 150,
        }}
      >
        <option value="">+ Link…</option>
        <optgroup label="This sheet">
          {sheet.rows.map((r, i) =>
            String(r.id) === rowId ? null : (
              <option key={r.id} value={String(i + 1)}>
                {rowTitle(sheet, r, i)}
              </option>
            ),
          )}
        </optgroup>
        {sheets
          .filter((s) => s.id !== sheet.id)
          .map((s) => {
            const prefix = formatSheetPrefix(s.name);
            return (
              <optgroup key={s.id} label={s.name}>
                {s.rows.map((r, i) => {
                  const raw = s.columns[0] ? r.cells[s.columns[0].id] : undefined;
                  const title = typeof raw === "string" ? raw.trim() : "";
                  return (
                    <option key={r.id} value={`${prefix}:${i + 1}`}>
                      {title ? `${prefix}:${i + 1} — ${title}` : `${prefix}:${i + 1}`}
                    </option>
                  );
                })}
              </optgroup>
            );
          })}
      </select>
      <button type="button" className="tool" disabled={!chosen} onClick={add} style={{ fontSize: 11, padding: "2px 6px" }}>
        Add
      </button>
    </div>
  );
}

/**
 * §6.6's pictures on the selected row: each one (click to see it full size, or remove it), and
 * *Attach picture…* — a picture file, or a page of a PDF through the same page picker the map uses.
 *
 * ⚠⚠ **A second NAMED EXCEPTION to this panel being read-only**, beside §7.3's assignment above, and
 * for the same kind of reason: a picture is AUTHORED and lives on the sheet, not in a cell, so
 * invariant 2 is not about it. It is here because §6.6 attaches a picture to a ROW, and the only way
 * in used to be a Milestone Map marker — which an ordinary task never has. `rowPictures.ts` carries
 * the finding. Everything goes through `media.list`, `media.attach` and `media.remove`.
 */
export function RowPictures({ rowId }: { rowId: string }) {
  // ⚠ The sheet's media is the trigger, not the source: the list itself comes from `media.list`.
  const media = useSheetStore((s) => s.sheet.media);
  const [list, setList] = useState<RowPicture[]>([]);
  const [note, setNote] = useState<PictureNote | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const chooser = usePictureChooser((text, error) => setNote({ text, error }));

  useEffect(() => {
    let live = true;
    void rowPictures(rowId).then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [rowId, media]);
  // A note is about the row it was said on.
  useEffect(() => setNote(null), [rowId]);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const pic = await chooser.choose(file);
    if (!pic) return;
    setNote({ text: `Attaching ${pic.name}…` });
    setNote(await attachToRow(rowId, pic));
  };
  // ⚠ Only what is still on the sheet: between a removal and `media.list`'s answer the list is one
  //   render stale, and drawing the removed picture there rendered an <img src=""> (found by driving).
  const onSheet = new Map((media ?? []).map((m) => [m.id as string, m.thumb || m.src]));
  const shown = list.filter((p) => onSheet.has(p.id));

  return (
    <div data-row-pictures>
      <div style={sectionTitle}>
        Pictures
        <SpecRef style="dot">§6.6</SpecRef>
      </div>
      {shown.length === 0 && (
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
          None on this row. A picture shows beside the row's bar on the Gantt, and beside its marker on the Milestone Map.
        </div>
      )}
      {shown.map((p) => (
        <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 0", fontSize: 12 }}>
          <button
            type="button"
            className="tool"
            title="See it full size"
            aria-label={`See ${p.name || "the picture"} full size`}
            onClick={() => void conductor.dispatch("media.open", { mediaId: p.id })}
            style={{ padding: 0, lineHeight: 0 }}
          >
            <img src={onSheet.get(p.id)} alt="" style={{ height: 32, maxWidth: 56, objectFit: "contain", background: "#fff" }} />
          </button>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name || "Picture"}</span>
          <span style={{ color: "var(--text-dim)" }}>
            {p.width} × {p.height} · {mediaSizeText(p.bytes)}
          </span>
          <button
            type="button"
            className="tool"
            title="Remove it from the row, the map, the Gantt and the file. Undo brings it back."
            onClick={async () => setNote(await removeFromRow(p.id))}
          >
            Remove
          </button>
        </div>
      ))}
      <div style={{ marginTop: 6 }}>
        <button type="button" className="tool" onClick={() => fileRef.current?.click()}>
          Attach picture…
        </button>
        <input ref={fileRef} type="file" accept={PICTURE_ACCEPT} hidden aria-label="Choose a picture to attach to this row" onChange={(e) => void onFile(e)} />
      </div>
      {note && (
        <div role="status" style={{ fontSize: 12, marginTop: 4, color: note.error ? "var(--danger, #c0392b)" : "var(--text-dim)" }}>
          {note.text}
        </div>
      )}
      {chooser.dialog}
    </div>
  );
}

/**
 * The four parts of §3.7 that cannot be built yet, each naming what blocks it.
 *
 * ⚠ Shown rather than omitted — `model/rowDetail.ts` carries the reasoning, and
 * it is the rail's rule too: a spec promise you can see on screen is much harder
 * to quietly drop than one buried in a document.
 */
export function RowDetailStubs() {
  return (
    <>
      {DETAIL_SECTIONS.filter((s) => !s.built).map((s) => (
        <div key={s.id}>
          {/*
            ⚠⚠ Gated here rather than in `model/rowDetail.ts`, and that split is
            deliberate: `model` imports NOTHING, so it cannot ask which channel
            this is — and it should not. The DATA records which clause describes
            a section; the RENDERER decides who is shown it, exactly as
            `PANELS.spec` and `ActivityBar` divide the same job.
          */}
          <div style={sectionTitle}>
            {s.label}
            <SpecRef style="dot">{s.spec}</SpecRef>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{`Not built — ${s.blockedBy}.`}</div>
        </div>
      ))}
    </>
  );
}

/**
 * A section heading, as a COMPONENT rather than the style object it used to be.
 *
 * ⚠ Exporting a plain constant from a module that also exports components
 * breaks React Fast Refresh — Vite reported "Could not Fast Refresh
 * ('detailSectionTitle' export is incompatible)" and fell back to a FULL PAGE
 * RELOAD on every edit to this file. That is not a cosmetic annoyance: a reload
 * throws away the store, so live checks on anything held in memory silently
 * started from scratch mid-verification.
 */
export function DetailSectionTitle({ children }: { children: React.ReactNode }) {
  return <div style={sectionTitle}>{children}</div>;
}

/**
 * §4.2's split task in the row's details — every pause the task carries, each with its length to
 * change (− / +) and *Remove* (decided 2026-10-07: Task details shows the splits and lets you edit or
 * remove them).
 *
 * ⚠ A THIRD named exception to this panel being read-only, beside the assignment and the pictures,
 * for their reason: a pause is AUTHORED (the Splits cell), so invariant 2 is not about it. Every
 * button dispatches `row.setSplit` / `row.unsplit` — the bar's menu and an agent use the same two —
 * and the outcome is said in the transient notice with Undo, as the bar menu's verbs are.
 * ⚠ Only on a task: a summary and a milestone have no work to pause and the section is left out.
 */
export function RowSplits() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const rowId = selection.rowId ? String(selection.rowId) : null;
  const task = rowId ? derived?.tasks.get(rowId) : undefined;
  const col = findSystemColumn(sheet.columns, "splits");
  const row = rowId ? sheet.rows.find((r) => r.id === rowId) : undefined;
  if (!rowId || !task || !col || !row || task.role !== "task") return null;
  const read = readSplits(row.cells[col.id]);
  const durCol = findSystemColumn(sheet.columns, "duration");
  const elapsed = /ed$/i.test(String((durCol ? row.cells[durCol.id] : "") ?? "").trim());
  const run = async (action: string, params: Record<string, unknown>) => {
    const before = useSheetStore.getState().sheet;
    const r = await conductor.dispatch(action, { row: rowId, ...params });
    const res = (r.ok ? r.result : null) as { error?: string; said?: string } | null;
    const after = useSheetStore.getState().sheet;
    const text = !r.ok ? r.error : (res?.error ?? res?.said ?? "");
    if (text) useNoticeStore.getState().show(text, { tone: !r.ok || res?.error ? "refusal" : "info", undoAfter: after !== before ? after : null });
  };
  // Where each pause ends on the calendar, read off the engine's own pieces.
  const resumes = new Map((task.segments ?? []).filter((s) => s.splitIndex !== undefined).map((s) => [s.splitIndex!, s.start]));
  return (
    <>
      <DetailSectionTitle>Pauses</DetailSectionTitle>
      <div style={{ padding: "0 10px 8px", fontSize: 12 }}>
        {"error" in read ? (
          <div style={{ color: "var(--danger)" }}>{`The Splits cell could not be read: ${read.error}.`}</div>
        ) : read.splits.length === 0 ? (
          <div style={{ color: "var(--text-dim)" }}>
            No pauses — the work runs straight through. Right-click the bar and choose Split task here to add one.
          </div>
        ) : (
          read.splits.map((sp, i) => (
            <div key={`${sp.after}-${i}`} data-row-split={i} style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 0" }}>
              <div style={{ flex: "1 1 auto", color: "var(--text)" }}>
                {describeSplit(sp, elapsed).replace(/^a/, "A")}
                <span style={{ color: "var(--text-dim)" }}>
                  {resumes.has(i) ? ` · resumes ${resumes.get(i)}` : " · not in the work still to do"}
                </span>
              </div>
              <button
                type="button"
                className="tool"
                aria-label={`Shorten pause ${i + 1}`}
                disabled={sp.days <= 1}
                title={sp.days <= 1 ? "A pause is at least one day — remove it to close it." : undefined}
                onClick={() => void run("row.setSplit", { index: i, days: sp.days - 1 })}
              >
                −
              </button>
              <button type="button" className="tool" aria-label={`Lengthen pause ${i + 1}`} onClick={() => void run("row.setSplit", { index: i, days: sp.days + 1 })}>
                +
              </button>
              <button type="button" className="tool" aria-label={`Remove pause ${i + 1}`} onClick={() => void run("row.unsplit", { index: i })}>
                Remove
              </button>
            </div>
          ))
        )}
      </div>
    </>
  );
}

/**
 * §4.11's hammock / level-of-effort endpoint editor in Row detail.
 *
 * Hidden on summary rows (§1.3: dates derive from children). Dispatches `row.setHammock` and
 * `row.clearHammock` with transient notices and single-step Undo.
 */
export function RowHammock() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const rowId = selection.rowId ? String(selection.rowId) : null;
  const task = rowId ? derived?.tasks.get(rowId) : undefined;
  const col = findSystemColumn(sheet.columns, "hammock");
  const row = rowId ? sheet.rows.find((r) => String(r.id) === rowId) : undefined;
  const candidates = sheet.rows.filter((r) => String(r.id) !== rowId);
  const nameColId = sheet.columns[0]?.id;

  const read = col && row ? readHammock(row.cells[col.id]) : { hammock: null };
  const active = "error" in read ? null : read.hammock;

  const [startRow, setStartRow] = useState<string>(active?.start.rowId ?? String(candidates[0]?.id ?? ""));
  const [startEnd, setStartEnd] = useState<HammockEnd>(active?.start.end ?? "start");
  const [finishRow, setFinishRow] = useState<string>(
    active?.finish.rowId ?? String(candidates[Math.max(0, candidates.length - 1)]?.id ?? ""),
  );
  const [finishEnd, setFinishEnd] = useState<HammockEnd>(active?.finish.end ?? "finish");

  useEffect(() => {
    const firstId = String(candidates[0]?.id ?? "");
    const lastId = String(candidates[Math.max(0, candidates.length - 1)]?.id ?? "");
    setStartRow(active?.start.rowId ?? firstId);
    setStartEnd(active?.start.end ?? "start");
    setFinishRow(active?.finish.rowId ?? lastId);
    setFinishEnd(active?.finish.end ?? "finish");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowId, row && col ? row.cells[col.id] : undefined]);

  if (!rowId || !col || !row || !sheet.scheduleEnabled || task?.role === "summary") return null;

  const rowLabel = (r: (typeof sheet.rows)[number], idx: number) => {
    const text = nameColId ? String(r.cells[nameColId] ?? "").trim() : "";
    return `${idx + 1}. ${text || "(unnamed)"}`;
  };

  const run = async (action: string, params: Record<string, unknown>) => {
    const before = useSheetStore.getState().sheet;
    const r = await conductor.dispatch(action, { row: rowId, ...params });
    const res = (r.ok ? r.result : null) as { error?: string; said?: string } | null;
    const after = useSheetStore.getState().sheet;
    const text = !r.ok ? r.error : (res?.error ?? res?.said ?? "");
    if (text) {
      useNoticeStore
        .getState()
        .show(text, { tone: !r.ok || res?.error ? "refusal" : "info", undoAfter: after !== before ? after : null });
    }
  };

  return (
    <>
      <DetailSectionTitle>
        Hammock span
        <SpecRef style="dot">§4.11</SpecRef>
      </DetailSectionTitle>
      <div style={{ padding: "0 10px 8px", fontSize: 12, display: "flex", flexDirection: "column", gap: 6 }}>
        {"error" in read && (
          <div style={{ color: "var(--danger)" }}>{`The Hammock cell could not be read: ${read.error}.`}</div>
        )}
        {task?.explanation.hammock?.broken && (
          <div style={{ color: "var(--danger)" }}>
            Broken hammock — one or more endpoint rows were deleted. Update the endpoints or convert back to a task.
          </div>
        )}
        <div style={{ color: "var(--text-dim)" }}>
          {active
            ? "Span derives from its start and finish endpoints on this row's calendar (read-only duration)."
            : "Bind this row's start and finish to two other rows so its span stretches automatically."}
        </div>
        {candidates.length === 0 ? (
          <div style={{ color: "var(--text-dim)" }}>Add at least two other rows to anchor a hammock.</div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ width: 46, color: "var(--text-dim)" }}>Start</span>
              <select
                aria-label="Hammock start row"
                value={startRow}
                onChange={(e) => setStartRow(e.target.value)}
                style={{ flex: "1 1 auto", minWidth: 0, font: "inherit", fontSize: 11 }}
              >
                {candidates.map((r) => {
                  const idx = sheet.rows.indexOf(r);
                  return (
                    <option key={String(r.id)} value={String(r.id)}>
                      {rowLabel(r, idx)}
                    </option>
                  );
                })}
              </select>
              <select
                aria-label="Hammock start end"
                value={startEnd}
                onChange={(e) => setStartEnd(e.target.value as HammockEnd)}
                style={{ font: "inherit", fontSize: 11 }}
              >
                <option value="start">Start</option>
                <option value="finish">Finish</option>
              </select>
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ width: 46, color: "var(--text-dim)" }}>Finish</span>
              <select
                aria-label="Hammock finish row"
                value={finishRow}
                onChange={(e) => setFinishRow(e.target.value)}
                style={{ flex: "1 1 auto", minWidth: 0, font: "inherit", fontSize: 11 }}
              >
                {candidates.map((r) => {
                  const idx = sheet.rows.indexOf(r);
                  return (
                    <option key={String(r.id)} value={String(r.id)}>
                      {rowLabel(r, idx)}
                    </option>
                  );
                })}
              </select>
              <select
                aria-label="Hammock finish end"
                value={finishEnd}
                onChange={(e) => setFinishEnd(e.target.value as HammockEnd)}
                style={{ font: "inherit", fontSize: 11 }}
              >
                <option value="start">Start</option>
                <option value="finish">Finish</option>
              </select>
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
              <button
                type="button"
                className="tool"
                onClick={() => void run("row.setHammock", { startRow, startEnd, finishRow, finishEnd })}
              >
                {active ? "Update endpoints" : "Set hammock"}
              </button>
              {active && (
                <button type="button" className="tool" onClick={() => void run("row.clearHammock", {})}>
                  Convert back to task
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
