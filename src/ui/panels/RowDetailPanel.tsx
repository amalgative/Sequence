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

import { COMMENT_INPUT_LABEL } from "../composerFocus";
import { sheetBackedReader } from "../../model/sheetBacked";
import { AssignmentSchema, assignmentFromCellText } from "../../model/assignment";
import { newId } from "../../model/ids";
import type { Sheet } from "../../model/sheet";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../../conductor/actions";
import { findSystemColumn } from "../../model/column";
import { encodeLink, formatSheetPrefix, parsePredecessorCell, readLinks } from "../../model/predecessorCell";
import { describeSplit, readSplits } from "../../model/splitCell";
import { readHammock, type HammockEnd } from "../../model/hammockCell";
import { useNoticeStore } from "../../state/noticeStore";
import { DETAIL_SECTIONS, rowDetailFields } from "../../model/rowDetail";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { costOfFor } from "../../engine/cost";
import {
  EAC_FORMULA_LABELS,
  EAC_FORMULA_NAMES,
  earnedValueFor,
} from "../../engine/earnedValue";
import { EAC_FORMULAS } from "../../model/costSettings";
import { Select } from "../../common/Select";
import { useHistoryStore } from "../../state/historyStore";
import { useCommentsStore } from "../../state/commentsStore";
import { useSettingsStore } from "../../state/settingsStore";
import { canDelete, repliesTo, threadRoots, type Comment } from "../../model/comment";
import { useCollabStore } from "../../state/collabStore";
import { authorIsProven, displayAuthor, entriesForRow, newestFirst } from "../../model/history";
import { makeValueReader, rowProvenance, OVERRIDE } from "../../model/formatting";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { SpecRef, specRef } from "../specRef";
import { affirming } from "../buttonWeight";

const label: React.CSSProperties = {
  width: 150,
  flex: "0 0 auto",
  color: "var(--text-dim)",
};

const sectionTitle: React.CSSProperties = {
  fontSize: 11,
  letterSpacing: 0.6,
  textTransform: "uppercase",
  color: "var(--text-dim)",
  margin: "18px 0 6px",
};

export function RowDetailFields() {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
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
                {s.rows.map((r, i) => (
                  <option key={r.id} value={`${prefix}:${i + 1}`}>
                    {`${prefix}:${i + 1} — ${typeof r.cells[s.columns[0]?.id ?? ""] === "string" ? String(r.cells[s.columns[0]?.id ?? ""]).trim() || r.id : r.id}`}
                  </option>
                ))}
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
/**
 * §13.4's activity log for the selected row — `plan.md` D16's local half.
 *
 * ⚠⚠ **It says where the log BEGINS, every time.** A history that quietly begins at
 * an arbitrary moment is the exact failure §13.4 exists to prevent: somebody reads
 * "no changes" and concludes nothing happened, when the truthful answer is that
 * nothing happened *within what is loaded*. The log is persisted at `.ammg` schema
 * 4, so it survives closing the app — but a file can hold more entries than it hands
 * back, and this says so.
 *
 * ⚠ **An author is never presented as proven** (`authorIsProven`). `null` renders
 * as "on this machine" rather than as a person, and a declared name is marked as
 * declared — on self-hosted `hello.identity` is whatever a client says it is, and a
 * claim shown as an audited fact invites being relied on in a dispute.
 *
 * ⚠ **A colleague's edits are NOT here yet**, and it says so, because a reader who
 * assumes otherwise would take a partial log for a complete one. The shared record
 * is the server's half of D16.
 */
export function RowActivity() {
  const selection = useSheetStore((s) => s.selection);
  const sheet = useSheetStore((s) => s.sheet);
  const entries = useHistoryStore((s) => s.entries);
  const dropped = useHistoryStore((s) => s.dropped);
  const startedAt = useHistoryStore((s) => s.startedAt);
  const fileTotal = useHistoryStore((s) => s.fileTotal);
  const remote = useHistoryStore((s) => s.remote);
  const connected = useCollabStore((s) => s.status === "live");
  const requestHistory = useCollabStore((s) => s.requestHistory);

  /**
   * ⚠ **Ask the room whenever this panel is looking at a row while connected.**
   * A history request is cheap, is a request rather than a subscription, and the
   * alternative — asking once on connect — shows a record that silently ages while
   * somebody watches it.
   */
  useEffect(() => {
    if (connected) requestHistory();
  }, [connected, selection.rowId, requestHistory]);

  /**
   * ⚠⚠ **The ROOM's record wins while connected — A16, applied to history.** It is
   * everyone's edits, attributed, and it is what D16 makes authoritative. The local
   * log is what happened on this machine, which is strictly less.
   *
   * ⚠ **They are never MERGED.** The same edit exists in both with unrelated ids —
   * one minted locally, one derived by the server from `(author, ts, entity)` — so
   * a merge would be a fuzzy match on row, column and approximate time. A history
   * that guesses which two records are the same edit is worse than one that says
   * plainly which record it is showing.
   */
  const showingRoom = connected && remote !== null;
  const source = showingRoom ? remote!.entries : entries;
  const [restoreNote, setRestoreNote] = useState<string | null>(null);

  const exportRow = async () => {
    const r = (await conductor.dispatch("history.export", { rowId: selection.rowId })) as {
      result?: { csv?: string; error?: string; source?: string };
    };
    if (r.result?.error || !r.result?.csv) return setRestoreNote(r.result?.error ?? "Nothing to export.");
    // ⚠ A file rather than a clipboard copy: an audit export is a FILE somebody
    // keeps, and the provenance header is only useful if it travels with it.
    // ⚠⚠ It was written the browser way — blob URL, detached `<a download>` —
    // which produces NO file inside the desktop webview, and then reported
    // "Exported the … record" anyway. Same defect as `HistoryPanel`'s, same fix.
    let written: string | null;
    try {
      written = await saveArtifact({
        defaultName: `activity-${selection.rowId}.csv`,
        data: r.result.csv,
        mime: "text/csv;charset=utf-8",
        format: ARTIFACT_FORMATS.csv,
        title: "Export this row's activity",
      });
    } catch (e) {
      return setRestoreNote(
        `Could not write the file: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    if (!written) return setRestoreNote("Export cancelled.");
    setRestoreNote(`Exported the ${r.result.source} record.`);
  };

  const restoreTo = async (at: number) => {
    const r = (await conductor.dispatch("history.restoreRow", { rowId: selection.rowId, at })) as {
      result?: { error?: string; restored?: boolean; note?: string };
    };
    // ⚠ The action's own wording, verbatim. It explains WHY a restore was refused,
    // and rewording it here would be a second place to keep the reasons in step.
    setRestoreNote(r.result?.error ?? r.result?.note ?? null);
  };
  if (!selection.rowId) return null;

  const mine = newestFirst(entriesForRow(source, selection.rowId));
  const columnName = (id?: string) => sheet.columns.find((c) => c.id === id)?.name ?? id ?? "";
  const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

  return (
    <>
      <DetailSectionTitle>Activity log<SpecRef style="dot">§13.4</SpecRef></DetailSectionTitle>
      <div style={{ padding: "0 10px 8px", fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
        {/* ⚠ Stated before the list, not after it: the caveat has to reach somebody
            who reads one line and stops. */}
        {showingRoom ? (
          <>
            {/* ⚠ Says WHOSE record this is. The room's is everyone's edits and is
                what D16 makes authoritative; conflating the two sources in one
                sentence is how somebody concludes a colleague made no changes. */}
            From the <strong>room</strong> — everyone&rsquo;s changes, as the server
            recorded them.
            {remote!.total > remote!.entries.length
              ? ` ⚠ Showing the newest ${remote!.entries.length} of ${remote!.total} you can see.`
              : ""}
          </>
        ) : (
          <>
            Changes made <strong>on this machine</strong>
            {startedAt ? `, from ${new Date(startedAt).toLocaleString()}` : ""}. A
            colleague&rsquo;s edits are not here. Saved with the schedule.
            {fileTotal > entries.length
              ? ` ⚠ Showing the newest ${entries.length} of ${fileTotal} in the file.`
              : ""}
            {dropped > 0 ? ` ⚠ ${dropped} older entr${dropped === 1 ? "y" : "ies"} dropped.` : ""}
          </>
        )}
      </div>
      {mine.length === 0 && (
        <div style={{ padding: "0 10px 10px", fontSize: 12, color: "var(--text-dim)" }}>
          No changes to this row yet.
        </div>
      )}
      {mine.map((e) => (
        <div key={e.id} style={{ padding: "3px 10px", fontSize: 12, lineHeight: 1.5 }}>
          <span style={{ color: "var(--text-dim)" }}>{new Date(e.at).toLocaleTimeString()} · </span>
          {e.kind === "row" && <span>Row created</span>}
          {e.kind === "rowDelete" && <span>Row deleted</span>}
          {e.kind === "cell" && (
            <span>
              <strong>{columnName(e.columnId)}</strong>{" "}
              <span style={{ color: "var(--text-dim)" }}>{show(e.before)}</span> →{" "}
              <span>{show(e.after)}</span>
            </span>
          )}{" "}
          <span style={{ color: "var(--text-dim)" }}>
            {/* ⚠ `authorIsProven` is asked rather than assumed — it returns false
                everywhere today, and the wording has to be honest about that. */}
            {e.author === null
              ? "· on this machine"
              : `· ${displayAuthor(e.author)}${authorIsProven(e) ? "" : " (as declared)"}`}
          </span>{" "}
          {/*
            §13.4's "any row is restorable to a prior state", reachable by a person
            and not only by an agent (invariant 9 works both ways — the action came
            first, this is its button).

            ⚠ **It restores to BEFORE this change**, which is what the label says.
            ⚠ **It can refuse**, and the refusal is shown verbatim: the log is
            bounded, and a restore to a moment it cannot reach would write a state
            that was never real into the programme.
          */}
          {e.kind === "cell" && !showingRoom && (
            <button
              type="button"
              onClick={() => void restoreTo(e.at)}
              style={{ fontSize: 11, padding: "0 6px" }}
              title="Put this row back as it stood before this change"
            >
              Restore to before
            </button>
          )}
        </div>
      ))}
      {mine.length > 0 && (
        <div style={{ padding: "6px 10px" }}>
          {/*
            §13.4's "filterable and exportable, which is what an audit or a claim
            actually needs" — scoped to this row, which is the question somebody is
            usually arguing about.

            ⚠ The action produces the CSV; this only saves it. The provenance
            header, the injection guard and the "who is a claim" warning all live in
            `model/historyExport.ts`, so an agent exporting through the registry
            gets exactly the same file.
          */}
          <button type="button" onClick={() => void exportRow()} style={{ fontSize: 11 }}>
            Export this row&rsquo;s history…
          </button>
        </div>
      )}
      {restoreNote && (
        <div style={{ padding: "4px 10px", fontSize: 11, color: "var(--danger, #d24b4b)" }}>{restoreNote}</div>
      )}
    </>
  );
}

/**
 * §13.1's comment thread for the selected row.
 *
 * ⚠ **Own-only edit and delete are asked of the MODEL** (`canEdit` / `canDelete`),
 * not decided here — the store asks the same question, so a surface and an agent
 * cannot disagree about whose words these are.
 *
 * ⚠ **A deleted comment still renders**, as "(deleted)". §13.1 tombstones rather
 * than removes, so hiding it would make the thread read as though the exchange never
 * happened — and the reply beneath it would appear to answer nothing.
 *
 * ⚠ **The caveat has now been rewritten TWICE by the change that falsified it, and
 * that is the rule rather than the exception.** It said "not saved yet" until the
 * `.ammg` carried comments at schema 5; it said "saved but not shared" until 4.4 put
 * them on the wire. A stale warning is worse than none — it tells people to distrust
 * something that works, and it trains them to ignore the next warning that is true.
 *
 * ⚠⚠ **Both of the caveats written here on 2026-07-31 are now GONE, and one of them
 * outlived its truth by several hours.** It said a joiner is not sent the backlog and
 * that a server restart loses the thread. The restart half stopped being true the
 * moment Server `66ed691` merged — and nothing here changed,
 * because the person who fixed it was looking at the other repo. **A caveat about
 * another repo goes stale when that repo is fixed, and nothing will remind you.** The
 * joiner half went with `@e7db62e`.
 *
 * ⚠ **What replaced them is a caveat this file was ALREADY required to carry and did
 * not**: `model/comment.ts` says an author is "a DECLARED name, worth what
 * `hello.identity` is worth… and the surface must say so". §13.4's activity log says
 * it; this panel never did. A name that looks audited and is not is the more
 * dangerous of the two omissions, because it invites being relied on.
 *
 * ⚠ Still absent and deliberately unmentioned here: §13.2's attachments (blocked on
 * `DocStore`, A8/D13) and §13.5's notifications. They are stubbed elsewhere in this
 * panel rather than named in a caption about comments.
 */
export function RowComments() {
  const selection = useSheetStore((s) => s.selection);
  // ⚠ For §13.1's mention grant, which `commentsStore` no longer reaches for
  // itself — see `commentsStore.add`. Subscribing to the ID alone, not the
  // sheet, so an ordinary edit does not re-render this panel.
  const sheetId = useSheetStore((s) => String(s.sheet.id));
  const comments = useCommentsStore((s) => s.comments);
  const store = useCommentsStore();
  const identity = useSettingsStore((s) => s.settings.collab.identity);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);

  if (!selection.rowId) return null;
  const rowId = String(selection.rowId);
  // ⚠ `null` is the honest actor for somebody with no identity set — the same
  // "(unidentified, on this machine)" the history uses. Acting as an empty string
  // would make every anonymous person the same author and able to edit each other.
  const actor = identity || null;
  const roots = threadRoots(comments, rowId);

  const post = () => {
    if (!draft.trim() || !actor) return;
    store.add({
      rowId,
      // ⚠ Passed rather than reached for — see `commentsStore.add`. This panel
      // already holds the sheet, so it costs nothing here.
      sheetId,
      parentId: replyTo,
      author: actor,
      body: draft.trim(),
      at: Date.now(),
    });
    setDraft("");
    setReplyTo(null);
  };

  const line = (c: Comment, depth: number) => (
    <div key={c.id} style={{ padding: "3px 10px", paddingLeft: 10 + depth * 16, fontSize: 12, lineHeight: 1.5 }}>
      <span style={{ color: "var(--text-dim)" }}>
        {displayAuthor(c.author)} · {new Date(c.at).toLocaleTimeString()}
        {c.editedAt ? " · edited" : ""}
        {c.resolvedAt ? ` · resolved by ${displayAuthor(c.resolvedBy)}` : ""}
      </span>
      <div style={{ color: c.deletedAt ? "var(--text-dim)" : "var(--text)", fontStyle: c.deletedAt ? "italic" : "normal" }}>
        {c.deletedAt ? "(deleted)" : c.body}
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 2, flexWrap: "wrap" }}>
        {Object.entries(c.reactions).map(([emoji, who]) => (
          <button key={emoji} type="button" style={{ fontSize: 11, padding: "0 5px" }}
            onClick={() => actor && store.react(c.id, actor, emoji)} title={who.join(", ")}>
            {emoji} {who.length}
          </button>
        ))}
        {!c.deletedAt && actor && (
          <>
            <button type="button" style={{ fontSize: 11, padding: "0 5px" }} onClick={() => store.react(c.id, actor, "👍")}>👍</button>
            <button type="button" style={{ fontSize: 11, padding: "0 5px" }} onClick={() => setReplyTo(c.id)}>Reply</button>
            {depth === 0 && (
              <button type="button" style={{ fontSize: 11, padding: "0 5px" }}
                onClick={() => store.resolve(c.id, actor, !c.resolvedAt, Date.now())}>
                {c.resolvedAt ? "Unresolve" : "Resolve"}
              </button>
            )}
            {/* ⚠ Offered only where the MODEL allows it, so the button and the rule
                cannot disagree. */}
            {canDelete(c, actor) && (
              <button type="button" style={{ fontSize: 11, padding: "0 5px" }}
                onClick={() => store.remove(c.id, actor, Date.now())}>Delete</button>
            )}
          </>
        )}
      </div>
      {/* ⚠ Replies to a RESOLVED root are still shown — §13.1 says resolved threads
          are "collapsed but retained", and a collapse that hid the exchange would
          lose the answer along with the question. */}
      {repliesTo(comments, c.id).map((r) => line(r, depth + 1))}
    </div>
  );

  return (
    <>
      <DetailSectionTitle>Comments<SpecRef style="dot">§13.1</SpecRef></DetailSectionTitle>
      <div style={{ padding: "0 10px 6px", fontSize: 11, color: "var(--text-dim)" }}>
        Saved with the schedule and shared with the whole room, including people who
        join later. ⚠ Names are <strong>as declared</strong>, not verified.
        {!actor && " Set an identity in Settings ▸ Collaboration to post."}
      </div>
      {roots.length === 0 && (
        <div style={{ padding: "0 10px 8px", fontSize: 12, color: "var(--text-dim)" }}>No comments on this row.</div>
      )}
      {roots.map((c) => line(c, 0))}
      {actor && (
        <div style={{ display: "flex", gap: 6, padding: "6px 10px" }}>
          <input
            aria-label={COMMENT_INPUT_LABEL}
            value={draft}
            placeholder={replyTo ? "Reply…" : "Comment, @mention somebody…"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && post()}
            // ⚠ No inline theming needed: `tokens.css`'s base rule for native
            // controls covers a bare input, which is exactly why that rule was
            // added as a class fix rather than a per-panel constant.
            style={{ flex: 1, minWidth: 0 }}
          />
          {/*
            ⚠ Both of these were BARE buttons, so `tokens.css`'s base rule for
            native controls drew them identically — Post and the Cancel that
            discards what was typed, the same neutral box. The base rule is
            right for Cancel and is the neutral weight; Post is the affirming
            action and now says so. Geometry is still the base rule's.
          */}
          <button type="button" style={affirming} onClick={post}>
            {replyTo ? "Reply" : "Post"}
          </button>
          {replyTo && <button type="button" onClick={() => setReplyTo(null)}>Cancel</button>}
        </div>
      )}
    </>
  );
}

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
 * How a format property is named to a person — §3.8's "which properties it
 * sets", in the words that are on the controls rather than the schema's keys.
 *
 * ⚠ Duplicated from `RulesPanel`, deliberately and for now. Moving it to
 * `model/` would be the fourth time a constant has had to go down a layer in
 * this product, and that is the right end state — but the two lists are read in
 * different sentences ("row colour" beside a swatch here, "row colour" as a
 * struck-through chip there) and one of them will want to diverge before they
 * want to merge. Merge them the moment a THIRD reader appears.
 */
const PROPERTY_LABELS: Record<string, string> = {
  background: "Row colour",
  textColor: "Text colour",
  bold: "Bold",
  italic: "Italic",
  barFill: "Bar fill",
  barStroke: "Bar stroke",
  barStrokeWidth: "Stroke width",
  barDash: "Dashed",
  barHeight: "Bar height",
  barOpacity: "Bar opacity",
  barLabel: "Bar label",
  barShape: "Bar shape",
  barMilestoneShape: "Bar ends",
};

/** A colour value gets a swatch; everything else says what it is. */
function describeValue(value: unknown): { text: string; swatch?: string } {
  if (typeof value === "string" && /^#[0-9a-f]{3,8}$/i.test(value)) return { text: value, swatch: value };
  if (typeof value === "boolean") return { text: value ? "yes" : "no" };
  if (Array.isArray(value)) return { text: value.join(", ") };
  if (value && typeof value === "object") {
    // §12.7's gradient / hatch / pattern fills are objects; name the kind rather
    // than printing JSON at someone.
    const kind = (value as { kind?: string }).kind;
    return { text: kind ?? "custom", swatch: (value as { from?: string; color?: string }).from ?? (value as { color?: string }).color };
  }
  return { text: String(value) };
}

/**
 * §3.8's per-row answer — "why is this row amber".
 *
 * "**Which rule won**, per property, for any row — the same question §4.9
 * answers for dates. 'Why is this row amber' must have an answer that names a
 * rule."
 *
 * ⚠ Sits beside §4.9's section rather than in the Rules panel, because it is a
 * question about a ROW. The Rules panel answers the other direction — "what of
 * this rule never lands" — and the two are genuinely different questions that
 * the spec asks in the same sentence.
 *
 * ⚠ The explanation is computed in `model/formatting.ts`, never here, on §4.9's
 * precedent (invariant 3): an explanation assembled by a panel is one the other
 * renderer, the export and every agent surface cannot ask for.
 */
export function RowFormatProvenance() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const activeViewId = useSheetStore((s) => s.view.activeViewId);
  if (!selection.rowId) return null;

  const primaryBaseline = activeBaseline(sheet);
  const read = makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline);
  const entries = rowProvenance(
    sheet.formatRules,
    selection.rowId,
    read,
    sheet.columns.map((c) => c.id),
    sheet.barOverrides[selection.rowId],
    activeViewId,
  );

  const ruleName = (id: string) =>
    sheet.formatRules.find((r) => r.id === id)?.name || "an unnamed rule";
  const columnName = (id: string) => sheet.columns.find((c) => c.id === id)?.name ?? id;
  const allColumns = sheet.columns.length;

  return (
    <div>
      <div style={sectionTitle}>Why does this row look like this?<SpecRef style="dot">§3.8</SpecRef></div>
      {entries.length === 0 ? (
        // ⚠ Said, not omitted. A missing section reads as a panel that failed to
        // load; "no rule formats this row" is a real and useful answer, and it is
        // the answer for most rows on most sheets.
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
          No formatting rule matches this row — it draws with the sheet defaults.
        </div>
      ) : (
        entries.map((e) => {
          const v = describeValue(e.value);
          return (
            <div
              key={`${e.property}-${e.source}-${e.columns?.join() ?? "row"}`}
              style={{ display: "flex", gap: 10, padding: "3px 0", fontSize: 12 }}
            >
              <div style={label}>
                {PROPERTY_LABELS[e.property] ?? e.property}
                {/* Only worth saying when the answer does NOT cover the whole
                    row — otherwise every line carries a redundant clause. */}
                {e.columns && e.columns.length < allColumns && (
                  <span style={{ opacity: 0.7 }}>
                    {` · ${e.columns.length === 1 ? columnName(e.columns[0]) : `${e.columns.length} columns`}`}
                  </span>
                )}
              </div>
              <div style={{ color: "var(--text)", display: "flex", alignItems: "center", gap: 6 }}>
                {v.swatch && (
                  <span
                    aria-hidden="true"
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 2,
                      background: v.swatch,
                      border: "1px solid var(--border)",
                      flex: "0 0 auto",
                    }}
                  />
                )}
                <span>{v.text}</span>
                <span style={{ color: "var(--text-dim)" }}>
                  {e.source === OVERRIDE
                    ? `— hand-painted on this bar${specRef("§6.2")}`
                    : `— ${ruleName(e.source)}`}
                </span>
              </div>
            </div>
          );
        })
      )}
    </div>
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
 * §8.5's earned value for the selected row.
 *
 * ⚠⚠ **The EAC line always carries its formula's name.** §8.5: "An unlabelled
 * EAC is a number three people will compute three ways" — and on one worked row
 * the three formulas sit £855 apart, so this is a correctness requirement rather
 * than a presentational nicety.
 *
 * ⚠ Every metric that could not be computed shows why, from `missing`. Eleven
 * numbers over four optional inputs gives a great many ways to render a plausible
 * zero, and a blank EV panel that does not say "no data date" reads as a broken
 * feature.
 */
export function RowEarnedValue() {
  const sheet = useSheetStore((s) => s.sheet);
  const selection = useSheetStore((s) => s.selection);
  /**
   * ⚠⚠ **On the SHEET — the owner answered this on 2026-08-13.**
   *
   * This was `useState` deliberately while the question was open, because
   * adding a field to make a control persist would have answered it by
   * accident. It is answered now: the formula is a forecasting ASSUMPTION about
   * the programme, so it travels with the file and every reader of that file
   * sees the same EAC. `model/costSettings.ts` carries the full reasoning, and
   * §6.2's `pxPerDay` is still parked for exactly the reason this one no longer
   * is — nobody has decided it.
   *
   * ⚠ The control is unchanged. What moved is what REMEMBERS the choice.
   */
  const formula = sheet.cost.eacFormula;
  const setFormula = useSheetStore((s) => s.setEacFormula);
  if (!selection.rowId) return null;

  const ev = earnedValueFor(sheet, String(selection.rowId), formula);
  const money = (v: number | null) =>
    v === null ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: 0 });
  // ⚠ Two decimals on the indices: 0.98 and 1.02 are different answers and a
  // rounded "1" hides both.
  const index = (v: number | null) => (v === null ? "—" : v.toFixed(2));

  // `value` is a node, not a string, so §8.5's picker sits on the same grid as
  // the figures it governs rather than in a block of its own above them.
  const Row = ({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) => (
    <div style={{ display: "flex", gap: 8, padding: "2px 0", fontSize: 12 }}>
      <div style={{ width: 130, flex: "0 0 auto", color: "var(--text-dim)" }}>{label}</div>
      <div style={{ color: "var(--text)" }}>
        {value}
        {hint && <span style={{ color: "var(--text-dim)", fontSize: 10 }}> · {hint}</span>}
      </div>
    </div>
  );

  return (
    <>
      <DetailSectionTitle>Earned value<SpecRef style="dot">§8.5</SpecRef></DetailSectionTitle>
      <div style={{ padding: "0 10px 8px" }}>
        <Row label="Budget (BAC)" value={money(ev.bac)} />
        <Row label="Planned (PV)" value={money(ev.pv)} />
        <Row label="Earned (EV)" value={money(ev.ev)} />
        <Row label="Actual (AC)" value={money(ev.ac)} />
        <Row label="Cost var. (CV)" value={money(ev.cv)} hint="negative is over" />
        <Row label="Sched. var. (SV)" value={money(ev.sv)} hint="negative is behind" />
        <Row label="CPI" value={index(ev.cpi)} />
        <Row label="SPI" value={index(ev.spi)} />
        {/*
          ⚠ The picker sits directly ABOVE the figure, not beside it: EAC, ETC
          and VAC all move together when it changes (`etc = eac − ac`,
          `vac = bac − eac`), so it governs the three rows that follow rather
          than the one it touches.
        */}
        <Row
          label="EAC formula"
          value={
            <Select
              value={formula}
              options={EAC_FORMULAS.map((f) => ({ value: f, label: EAC_FORMULA_NAMES[f] }))}
              onChange={setFormula}
              ariaLabel="EAC formula"
            />
          }
        />
        {/* ⚠⚠ The formula, on the same line as the number it produced. */}
        <Row label="Forecast (EAC)" value={money(ev.eac)} hint={EAC_FORMULA_LABELS[ev.formula]} />
        <Row label="To complete (ETC)" value={money(ev.etc)} />
        <Row label="Var. at compl. (VAC)" value={money(ev.vac)} />
        <Row label="TCPI" value={index(ev.tcpi)} />

        {ev.missing.length > 0 && (
          <div style={{ marginTop: 6, fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
            {ev.missing.map((m) => (
              <div key={m}>⚠ {m}</div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/** True for §7.3's Resources column — the one field §3.7's read-only rule exempts. */
function isAssignmentColumn(sheet: Sheet, columnId: string): boolean {
  return sheet.columns.some((c) => String(c.id) === columnId && c.type === "resourceAssignment");
}

/**
 * §7.3's add-a-resource control, in the detail panel.
 *
 * ⚠ The SAME decision the grid cell uses — `assignmentFromCellText` in
 * `model/assignment.ts`. Two surfaces, one rule: a name that is refused in the
 * grid must be refused here with the same words, or §7.3's three surfaces become
 * three behaviours.
 *
 * ⚠ Add-only, like the grid cell and the Gantt drop. Units, rates, sub-ranges
 * and removal live in the Resources panel, which has a real control for each.
 */
function AssignFromPanel({ rowId }: { rowId: string }) {
  const sheet = useSheetStore((s) => s.sheet);
  const assign = useSheetStore((s) => s.assign);
  const pool = useResourcePoolStore((s) => s.pool);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const commit = () => {
    const outcome = assignmentFromCellText(draft, {
      resourcingEnabled: sheet.resourcingEnabled,
      pool,
    });
    if (outcome.kind === "error") return setError(outcome.message);
    setError(null);
    if (outcome.kind === "assign") {
      assign(rowId as never, AssignmentSchema.parse({ id: newId("assignment"), resourceId: outcome.resourceId }));
      setDraft("");
    }
  };

  return (
    <div style={{ flex: "0 0 auto" }}>
      <input
        list="rdp-pool"
        value={draft}
        placeholder="add…"
        aria-label="Assign a resource to this row"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        onBlur={() => draft.trim() && commit()}
        style={{ width: 120, font: "inherit", fontSize: 11 }}
      />
      <datalist id="rdp-pool">
        {pool.map((r) => (
          <option key={r.id} value={r.name} />
        ))}
      </datalist>
      {/* ⚠ Refused OUT LOUD, in the panel, rather than dropped: §7.2's toggle
          ships off and §7.1's pool ships empty, so both refusals are the normal
          first encounter rather than an edge case. */}
      {error && <div style={{ color: "var(--danger)", fontSize: 10, maxWidth: 220 }}>{error}</div>}
    </div>
  );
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
