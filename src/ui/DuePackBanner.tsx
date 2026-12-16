import { useMemo, useState } from "react";
import { conductor } from "../conductor/actions";
import { dueScheduledPacks } from "../engine/packSchedule";
import { openPanel } from "../model/viewSurfaces";
import { useNoticeStore } from "../state/noticeStore";
import { useTodayIso } from "../state/useTodayIso";
import { useSheetStore } from "../store/sheetStore";

/**
 * Prompts when one or more scheduled report packs on the active schedule are due,
 * letting the scheduler produce them in one click or open the Report packs drawer.
 */
export function DuePackBanner() {
  const sheet = useSheetStore((s) => s.sheet);
  const todayIso = useTodayIso();
  const [dismissedSig, setDismissedSig] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const due = useMemo(() => {
    void todayIso;
    return dueScheduledPacks(sheet.packs ?? [], new Date().toISOString());
  }, [sheet.packs, todayIso]);

  const sig = due.map((p) => `${p.id}:${p.schedule?.nextDueAt ?? ""}`).join("|");
  if (due.length === 0 || dismissedSig === sig) return null;

  const names =
    due.length === 1
      ? `“${due[0]!.name}” is due for scheduled delivery`
      : `${due.length} report packs are due for scheduled delivery (${due.slice(0, 2).map((p) => p.name).join(", ")}${due.length > 2 ? "…" : ""})`;

  const runDueNow = async () => {
    setBusy(true);
    const r = await conductor.dispatch("pack.runDue", {});
    setBusy(false);
    const res = (r.ok ? r.result : { error: r.error }) as { count?: number; error?: string };
    if (res.error) {
      useNoticeStore.getState().show(res.error, { tone: "refusal", undoAfter: null });
    } else {
      useNoticeStore.getState().show(`Produced ${res.count ?? 0} due scheduled report pack${res.count === 1 ? "" : "s"}.`);
    }
  };

  return (
    <div
      role="status"
      data-due-pack-banner="true"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "5px 12px",
        background: "var(--bg-panel)",
        borderBottom: "1px solid var(--border)",
        borderLeft: "3px solid var(--accent)",
        fontSize: 11,
        color: "var(--text)",
      }}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {names}.
      </span>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flex: "0 0 auto" }}>
        <button className="btn" disabled={busy} onClick={() => void runDueNow()} style={{ padding: "2px 9px", fontSize: 11 }}>
          {busy ? "Running…" : "Run all due"}
        </button>
        <button className="tool" onClick={() => openPanel("packs")} style={{ padding: "2px 8px", fontSize: 11 }}>
          Open packs
        </button>
        <button
          type="button"
          className="tool"
          aria-label="Dismiss due report pack notice"
          onClick={() => setDismissedSig(sig)}
          style={{ padding: "2px 6px", fontSize: 11 }}
        >
          ✕
        </button>
      </span>
    </div>
  );
}
