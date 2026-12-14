/**
 * Board view — `spec.md` §6.3, ROADMAP 3.6.
 *
 * Kanban over any dropdown, contact, symbol or checkbox column.
 *
 * ⚠ **A drop writes ONE cell: the grouping column's value. It never touches a
 * date.** §6.3 states that rule outright, and says why: drag-to-reschedule is a
 * plausible-sounding feature that would let anyone move a critical path from a
 * phone. `onDrop` below calls `setCell` exactly once, on `board.groupBy.id`.
 * There is a test in `layout.test.ts` that re-runs the engine after a simulated
 * drop and asserts not one date moved — if this file ever gains a second write,
 * that test is what should stop it.
 */

import { useMemo, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { buildBoard, canGroupBy, valueForLane, UNCATEGORIZED } from "./layout";
import { Select } from "../../common/Select";
import { specRef } from "../../specRef";

export function BoardView() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const select = useSheetStore((s) => s.select);
  const setCell = useSheetStore((s) => s.setCell);
  const boardWipLimits = useSheetStore((s) => s.view.boardWipLimits);
  const setBoardWipLimit = useSheetStore((s) => s.setBoardWipLimit);

  const groupable = sheet.columns.filter(canGroupBy);
  const [groupById, setGroupById] = useState<string>(() => groupable[0]?.id ?? "");
  const [swimlaneId, setSwimlaneId] = useState<string>("");
  const [dragging, setDragging] = useState<string | null>(null);
  const [editingWipLane, setEditingWipLane] = useState<string | null>(null);
  const [wipDraft, setWipDraft] = useState<string>("");

  const board = useMemo(() => {
    if (!groupById) return null;
    // Summaries are rolled-up spans, not work anyone moves between lanes.
    const rowIds = sheet.rows
      .map((r) => r.id)
      .filter((id) => !derived || derived.tasks.get(id)?.role !== "summary");
    return buildBoard({
      sheet,
      groupByColumnId: groupById,
      swimlaneColumnId: swimlaneId || null,
      // The first non-grouping column that is not the name — a sensible default
      // field set until §6.3's configurable one has a UI.
      fieldColumnIds: sheet.columns
        .filter((c) => c.id !== groupById && c.id !== sheet.columns[0]?.id && !c.hidden)
        .slice(0, 2)
        .map((c) => c.id),
      rowIds,
      wipLimits: boardWipLimits[groupById],
    });
  }, [sheet, derived, groupById, swimlaneId, boardWipLimits]);

  if (groupable.length === 0) {
    return (
      <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
        A board groups by a dropdown, contact, symbol or checkbox column{specRef("§6.3")},
        and this sheet has none. Add one and the board will have lanes.
      </div>
    );
  }
  if (!board) return null;

  const drop = (laneKey: string) => {
    if (!dragging) return;
    // ⚠ ONE cell. See the file header. ⚠ The COLUMN goes with the lane key:
    // the key is a lane identity, and only the column says what value it means
    // — on a checkbox that is `true`/`false`, not the text on the heading.
    setCell(dragging as never, board.groupBy.id as never, valueForLane(laneKey, board.groupBy));
    setDragging(null);
  };

  const commitWipLimit = (laneKey: string) => {
    const trimmed = wipDraft.trim();
    if (trimmed === "") {
      setBoardWipLimit(board.groupBy.id, laneKey, null);
    } else {
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isFinite(parsed)) {
        setBoardWipLimit(board.groupBy.id, laneKey, parsed > 0 ? parsed : null);
      }
    }
    setEditingWipLane(null);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "6px 10px",
          borderBottom: "1px solid var(--border)",
          flex: "0 0 auto",
          fontSize: 11,
          color: "var(--text-dim)",
        }}
      >
        <span>Lanes</span>
        <Select
          ariaLabel="Group by"
          value={groupById}
          onChange={setGroupById}
          options={groupable.map((c) => ({ value: c.id, label: c.name }))}
        />
        <span>Swimlanes</span>
        <Select
          ariaLabel="Swimlane column"
          value={swimlaneId}
          onChange={setSwimlaneId}
          options={[
            { value: "", label: "— none —" },
            ...groupable.filter((c) => c.id !== groupById).map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
        <span style={{ flex: 1 }} />
        <span>Dragging a card changes its {board.groupBy.name.toLowerCase()} — never its dates.</span>
      </div>

      <div style={{ flex: "1 1 auto", minHeight: 0, overflow: "auto", padding: 10 }}>
        {board.swimlanes.map((swim) => (
          <div key={swim.key || "all"} style={{ marginBottom: swim.label ? 16 : 0 }}>
            {swim.label && (
              <div
                style={{
                  fontSize: 12,
                  color: "var(--text)",
                  margin: "0 0 6px",
                  paddingBottom: 3,
                  borderBottom: "1px solid var(--border)",
                }}
              >
                {swim.label}
              </div>
            )}
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              {swim.lanes.map((lane) => (
                <div
                  key={lane.key}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => drop(lane.key)}
                  style={{
                    flex: "1 1 0",
                    minWidth: 150,
                    background: "var(--bg-panel)",
                    border: lane.wipExceeded ? "1px solid var(--warn, #d97706)" : "1px solid var(--border)",
                    borderRadius: 5,
                    padding: 7,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 11,
                      color: lane.key === UNCATEGORIZED ? "var(--text-dim)" : "var(--text)",
                      marginBottom: 6,
                    }}
                  >
                    <span>{lane.label}</span>
                    {editingWipLane === lane.key ? (
                      <input
                        type="number"
                        min={0}
                        aria-label={`WIP limit for ${lane.label}`}
                        autoFocus
                        value={wipDraft}
                        placeholder="max"
                        onChange={(e) => setWipDraft(e.target.value)}
                        onBlur={() => commitWipLimit(lane.key)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitWipLimit(lane.key);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setEditingWipLane(null);
                          }
                        }}
                        style={{
                          width: 48,
                          fontSize: 10,
                          padding: "1px 4px",
                          background: "var(--bg-app)",
                          color: "var(--text)",
                          border: "1px solid var(--border)",
                          borderRadius: 3,
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        title={
                          lane.wipExceeded
                            ? `WIP limit exceeded (${lane.cards.length} of ${lane.wipLimit}) — click to change`
                            : lane.wipLimit !== null
                              ? `WIP limit ${lane.wipLimit} — click to change`
                              : "Click to set soft WIP limit"
                        }
                        aria-label={`Set WIP limit for ${lane.label}`}
                        onClick={() => {
                          setWipDraft(lane.wipLimit !== null ? String(lane.wipLimit) : "");
                          setEditingWipLane(lane.key);
                        }}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          background: "transparent",
                          border: "none",
                          padding: 0,
                          fontSize: 11,
                          fontVariantNumeric: "tabular-nums",
                          cursor: "pointer",
                          color: lane.wipExceeded ? "var(--warn, #d97706)" : "var(--text-dim)",
                          fontWeight: lane.wipExceeded ? 600 : 400,
                        }}
                      >
                        {lane.wipExceeded && (
                          <span aria-label="WIP limit exceeded" style={{ fontSize: 10 }}>
                            WIP
                          </span>
                        )}
                        <span>{lane.wipLimit !== null ? `${lane.cards.length}/${lane.wipLimit}` : lane.cards.length}</span>
                      </button>
                    )}
                  </div>

                  {lane.cards.map((card) => (
                    <div
                      key={card.rowId}
                      draggable
                      onDragStart={() => setDragging(card.rowId)}
                      onDragEnd={() => setDragging(null)}
                      onClick={() => select(card.rowId as never, selection.columnId)}
                      style={{
                        background: "var(--bg-app)",
                        border:
                          card.rowId === selection.rowId
                            ? "1px solid var(--text)"
                            : "1px solid var(--border)",
                        borderRadius: 4,
                        padding: "5px 7px",
                        marginBottom: 5,
                        cursor: "grab",
                        opacity: dragging === card.rowId ? 0.5 : 1,
                      }}
                    >
                      <div style={{ fontSize: 12, color: "var(--text)" }}>{card.title}</div>
                      {card.fields.map((f) => (
                        <div key={f.label} style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
                          {f.label}: {f.value}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
