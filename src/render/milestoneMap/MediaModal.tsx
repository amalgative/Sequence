import { useEffect, useRef } from "react";
import { isTopModalNow, useModalFocus } from "../../common/modalFocus";
import { useSheetStore } from "../../store/sheetStore";
import { useMilestoneMapViewStore } from "../../state/milestoneMapViewStore";
import { conductor } from "../../conductor/actions";
import { rowLabel } from "../../model/rowLabel";
import { mapDate } from "../../output/milestoneMap";
import { mediaSizeText } from "../../model/milestoneMap";

/**
 * §6.6 — "Rendered as a thumbnail; expands to a readable modal on click."
 *
 * ⚠ One modal for every surface that shows media — the Milestone Map and the Gantt both open it
 * through `useMilestoneMapViewStore.openMedia`, so a picture reads the same wherever it was clicked.
 * It shows the FULL stored copy (the thumbnail is what the page draws), the row it is anchored to
 * and that row's date AS IT IS NOW — the anchor is the row, so the date beside the picture moves
 * when the schedule does.
 *
 * ⚠ `aria-modal`, so `App`'s Escape ladder defers to it (rung 1) and Escape closes this, not a panel.
 */
export function MediaModal() {
  const mediaId = useMilestoneMapViewStore((s) => s.mediaId);
  const close = useMilestoneMapViewStore((s) => s.closeMedia);
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const closeRef = useRef<HTMLButtonElement>(null);
  const item = (sheet.media ?? []).find((m) => m.id === mediaId) ?? null;

  useEffect(() => {
    if (!mediaId) return;
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // ⚠ Only while it is the modal on top — `isTopModalNow`; else the key is left for the one that is.
      if (e.key === "Escape" && isTopModalNow(dialogRef.current)) {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (before && document.contains(before)) before.focus();
    };
  }, [mediaId, close]);

  // ⚠ Kept in by Tab — the Gantt and grid behind are live (`modalFocus.ts`).
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open: !!mediaId, initial: closeRef });

  if (!mediaId) return null;
  const task = item ? derived?.tasks.get(item.rowId) : undefined;
  const row = item ? rowLabel(sheet.rows, sheet.columns, item.rowId) : "";
  const when = task ? (task.start === task.finish || task.role === "milestone" ? mapDate(task.start) : `${mapDate(task.start)} – ${mapDate(task.finish)}`) : "not on the schedule";

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={item ? `Picture: ${item.name || row}` : "Picture"} data-media-modal className="modal-backdrop" onClick={close}>
      <div className="modal" style={{ maxWidth: "min(92vw, 1400px)", maxHeight: "92vh", display: "flex", flexDirection: "column" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head" style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
          <strong>{item ? item.name || "Picture" : "Picture"}</strong>
          {item && (
            <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
              on {row} · {when}
            </span>
          )}
        </div>
        <div className="modal-body" style={{ overflow: "auto", flex: 1, display: "flex", justifyContent: "center" }}>
          {item ? (
            <img src={item.src} alt={item.caption || item.name || row} style={{ maxWidth: "100%", maxHeight: "72vh", objectFit: "contain", background: "#fff" }} />
          ) : (
            <p>That picture is no longer on this schedule.</p>
          )}
        </div>
        {item && (
          <div style={{ padding: "4px 14px", fontSize: 11, color: "var(--text-dim)" }}>
            {item.caption && <div>{item.caption}</div>}
            {item.width} × {item.height} px · {mediaSizeText(item.bytes)} in the file
            {item.original?.type === "application/pdf"
              ? ` · page ${item.original.page ?? 1} of a ${mediaSizeText(item.original.bytes)} PDF (the PDF itself is not kept)`
              : item.original && (item.original.width !== item.width || item.original.bytes !== item.bytes)
                ? ` · reduced from ${item.original.width} × ${item.original.height} px, ${mediaSizeText(item.original.bytes)}`
                : ""}
          </div>
        )}
        <div className="modal-foot">
          {item && (
            <button
              className="btn"
              title="Remove it from the row, the map, the Gantt and the file. Undo brings it back."
              onClick={async () => {
                await conductor.dispatch("media.remove", { mediaId: item.id });
                close();
              }}
            >
              Remove picture
            </button>
          )}
          <button ref={closeRef} className="tool" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
