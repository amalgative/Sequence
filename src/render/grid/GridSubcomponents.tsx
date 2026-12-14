import { Tooltip } from "../../common/Tooltip";
import { useSheetStore } from "../../store/sheetStore";

/**
 * The report strip — §3.2's "312 cells pasted, 4 could not be read as dates",
 * with a jump to the first problem. Nothing about a paste is silent: the counts,
 * the coercions that changed something, and the failures all surface here.
 */
export function PasteReportStrip({
  error,
  onDismissError,
}: {
  error: string | null;
  onDismissError: () => void;
}) {
  const report = useSheetStore((s) => s.lastPaste);
  const clear = useSheetStore((s) => s.clearPasteReport);
  const select = useSheetStore((s) => s.select);
  if (!error && !report) return null;

  const bad = report?.failures.length ?? 0;
  const notes = report?.notes.length ?? 0;
  const danger = Boolean(error) || bad > 0;

  return (
    <div
      style={{
        flex: "0 0 auto",
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "4px 10px",
        fontSize: 11,
        background: danger ? "color-mix(in srgb, var(--danger) 16%, var(--bg-panel))" : "var(--bg-elev)",
        borderBottom: "1px solid var(--border)",
        color: "var(--text)",
      }}
    >
      {error ? (
        <span>⚠ {error}</span>
      ) : (
        report && (
          <>
            <span>
              {report.cellsPasted} cell{report.cellsPasted === 1 ? "" : "s"} pasted
              {report.rowsAdded > 0 ? `, ${report.rowsAdded} row(s) added` : ""}
              {bad > 0 ? `, ${bad} could not be read` : ""}
              {notes > 0 ? `, ${notes} interpreted` : ""}
              {report.columnsOverflowed > 0
                ? `, ${report.columnsOverflowed} column(s) past the last column were not pasted`
                : ""}
            </span>
            {bad > 0 && (
              <Tooltip content={report.failures[0].reason} placement="bottom">
              <button
                onClick={() => {
                  const f = report.failures[0];
                  select(f.rowId, f.columnId);
                }}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: 3,
                  color: "var(--text)",
                  cursor: "pointer",
                  font: "inherit",
                  padding: "1px 6px",
                }}
              >
                Jump to first problem
              </button>
              </Tooltip>
            )}
          </>
        )
      )}
      <span style={{ flex: 1 }} />
      <button
        onClick={() => (error ? onDismissError() : clear())}
        style={{
          background: "transparent",
          border: 0,
          color: "var(--text-dim)",
          cursor: "pointer",
          font: "inherit",
        }}
      >
        ✕
      </button>
    </div>
  );
}
