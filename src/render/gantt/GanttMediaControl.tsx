import { useRef } from "react";
import { Select } from "../../common/Select";
import { Tooltip } from "../../common/Tooltip";
import { conductor } from "../../conductor/actions";
import { useNoticeStore } from "../../state/noticeStore";
import { useGanttMediaStore, type GanttMediaScale } from "../../state/ganttMediaStore";
import { useSheetStore } from "../../store/sheetStore";
import { PICTURE_ACCEPT, usePictureChooser } from "../milestoneMap/usePictureChooser";

const btn: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 11,
  padding: "2px 8px",
};

/**
 * Toolbar controls for row-anchored images on the Gantt (§6.6):
 * toggle thumbnail visibility, pick thumbnail scale, or attach an image to the selected row.
 */
export function GanttMediaControl() {
  const showMedia = useGanttMediaStore((s) => s.showMedia);
  const mediaScale = useGanttMediaStore((s) => s.mediaScale);
  const setShowMedia = useGanttMediaStore((s) => s.setShowMedia);
  const setMediaScale = useGanttMediaStore((s) => s.setMediaScale);
  const mediaCount = useSheetStore((s) => s.sheet.media?.length ?? 0);
  const inputRef = useRef<HTMLInputElement>(null);

  const chooser = usePictureChooser((msg, error) =>
    useNoticeStore.getState().show(msg, error ? { tone: "refusal", undoAfter: null } : {}),
  );

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <Tooltip content="Show or hide row-anchored images on the Gantt">
        <button
          type="button"
          className="tool"
          data-gantt-images-toggle
          aria-pressed={showMedia}
          onClick={() => setShowMedia(!showMedia)}
          style={{
            ...btn,
            borderColor: showMedia && mediaCount > 0 ? "var(--accent)" : "var(--border)",
            color: showMedia && mediaCount > 0 ? "var(--accent)" : "var(--text)",
            opacity: showMedia ? 1 : 0.65,
          }}
        >
          Images{mediaCount > 0 ? ` (${mediaCount})` : ""}
        </button>
      </Tooltip>
      {showMedia && mediaCount > 0 && (
        <Select
          ariaLabel="Gantt image size"
          value={mediaScale}
          onChange={(v) => setMediaScale(v as GanttMediaScale)}
          options={[
            { value: "sm", label: "Img: S" },
            { value: "md", label: "Img: M" },
            { value: "lg", label: "Img: L" },
          ]}
        />
      )}
      <Tooltip content="Attach a picture or PDF page to the selected Gantt bar">
        <button
          type="button"
          className="tool"
          data-gantt-attach-image
          onClick={() => inputRef.current?.click()}
          style={btn}
        >
          + Image…
        </button>
      </Tooltip>
      <input
        ref={inputRef}
        type="file"
        accept={PICTURE_ACCEPT}
        hidden
        aria-label="Choose an image to attach to selected row"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          void chooser.choose(f).then(async (pic) => {
            if (!pic) return;
            const rowId = useSheetStore.getState().selection.rowId;
            if (!rowId) {
              useNoticeStore.getState().show("Select a row first to attach an image.", { tone: "refusal", undoAfter: null });
              return;
            }
            const r = await conductor.dispatch("media.attach", {
              rowId: String(rowId),
              src: pic.src,
              name: pic.name,
              ...(pic.page ? { page: pic.page } : {}),
            });
            const res = (r.ok ? r.result : { error: r.error }) as { error?: string; note?: string };
            if (res.error) useNoticeStore.getState().show(res.error, { tone: "refusal", undoAfter: null });
            else {
              setShowMedia(true);
              useNoticeStore.getState().show(res.note ?? `Attached “${pic.name}”.`);
            }
          });
        }}
      />
      {chooser.dialog}
    </span>
  );
}
