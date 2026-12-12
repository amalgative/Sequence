/**
 * Show hidden columns… — the column header menu's way back for a hidden column.
 *
 * ⚠ Two groups, yours first. A scheduled sheet ships with a couple of dozen hidden
 * schedule fields (the constraint block, the actuals, the variances, the floats…),
 * and one flat list would bury the column somebody hid five minutes ago among them.
 * ⚠ One click per column, and the dialog STAYS open: showing three columns is three
 * clicks, not three trips through the menu. Each is its own `view.columnVisible`, so
 * each is one undo step.
 * ⚠ Each row says where the column will reappear ("after Duration"), because a
 * hidden column comes back where it was, and that is not always where you expect.
 */

import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../../conductor/actions";
import { Dialog } from "../../common/Dialog";
import { hiddenColumnGroups, type HiddenColumn } from "../../model/columnPlacement";

export function HiddenColumnsDialog({ onClose }: { onClose: () => void }) {
  const columns = useSheetStore((s) => s.sheet.columns);
  const { yours, schedule } = hiddenColumnGroups(columns);
  const show = (id: string) => void conductor.dispatch("view.columnVisible", { column: id, visible: true });

  const group = (title: string, list: HiddenColumn[]) =>
    list.length === 0 ? null : (
      <section aria-label={title} style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 10, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase", margin: "4px 0" }}>
          {title} · {list.length}
        </div>
        {list.map((c) => (
          <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "2px 0", fontSize: 11 }}>
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {c.name}
              <span style={{ color: "var(--text-dim)" }}>{c.after ? ` — after ${c.after}` : " — at the start"}</span>
            </span>
            <button className="tool" aria-label={`Show ${c.name}`} onClick={() => show(c.id)}>
              Show
            </button>
          </div>
        ))}
      </section>
    );

  return (
    <Dialog title="Hidden columns" onConfirm={onClose} onCancel={onClose} confirmLabel="Done">
      <div style={{ maxHeight: 360, overflowY: "auto", minWidth: 320 }}>
        {yours.length + schedule.length === 0 && (
          <p style={{ fontSize: 11, color: "var(--text-dim)" }}>Every column on this sheet is showing.</p>
        )}
        {group("Your columns", yours)}
        {group("Schedule fields", schedule)}
      </div>
    </Dialog>
  );
}
