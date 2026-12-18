import { EMPTY_QUICK_FILTER, isQuickFilterActive, type QuickFilterState } from "../model/quickFilter";
import { useT } from "../i18n";

export function QuickFilterBar({
  value,
  onChange,
  matched,
  total,
}: {
  value: QuickFilterState;
  onChange: (next: QuickFilterState) => void;
  matched: number;
  total: number;
}) {
  const { tr } = useT();
  const active = isQuickFilterActive(value);

  const chipBtn = (
    key:
      | "criticalOnly"
      | "milestonesOnly"
      | "incompleteOnly"
      | "overdueOnly"
      | "slippedOnly"
      | "dueIn7DaysOnly"
      | "thisWeekOnly"
      | "inProgressOnly"
      | "unassignedOnly"
      | "boardLinkedOnly"
      | "approvedOnly"
      | "reviseOnly"
      | "submittalsOnly",
    label: string,
  ) => {
    const on = value[key];
    return (
      <button
        type="button"
        aria-pressed={on}
        data-quick-chip={key}
        onClick={() => onChange({ ...value, [key]: !on })}
        style={{
          padding: "2px 8px",
          fontSize: 11,
          borderRadius: 10,
          border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`,
          background: on ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg-app)",
          color: on ? "var(--accent)" : "var(--text)",
          fontWeight: on ? 600 : 400,
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <div
      data-quick-filter-bar
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 8,
        padding: "4px 8px",
        borderBottom: "1px solid var(--border)",
        background: "var(--bg-panel)",
        fontSize: 11,
      }}
    >
      <input
        type="text"
        aria-label="Quick filter rows"
        placeholder="Quick filter…"
        value={value.text}
        onChange={(e) => onChange({ ...value, text: e.target.value })}
        style={{
          width: 170,
          padding: "2px 7px",
          fontSize: 11,
          background: "var(--bg-app)",
          border: "1px solid var(--border)",
          borderRadius: 3,
          color: "var(--text)",
          fontFamily: "inherit",
        }}
      />
      {chipBtn("criticalOnly", "Critical")}
      {chipBtn("milestonesOnly", "Milestones")}
      {chipBtn("inProgressOnly", "In progress")}
      {chipBtn("incompleteOnly", "Incomplete")}
      {chipBtn("overdueOnly", "Overdue")}
      {chipBtn("slippedOnly", "Slipped")}
      {chipBtn("unassignedOnly", "Unassigned")}
      {chipBtn("dueIn7DaysOnly", "Due in 7d")}
      {chipBtn("thisWeekOnly", "This week")}
      {chipBtn("boardLinkedOnly", tr("Board-linked"))}
      {chipBtn("approvedOnly", tr("Approved"))}
      {chipBtn("reviseOnly", tr("Revise"))}
      {chipBtn("submittalsOnly", tr("Submittals"))}
      <span style={{ color: "var(--text-dim)", fontSize: 11 }} data-quick-filter-count>
        Showing {matched} of {total} rows
      </span>
      {active && (
        <button
          type="button"
          onClick={() => onChange(EMPTY_QUICK_FILTER)}
          style={{
            background: "transparent",
            border: "1px solid var(--border)",
            borderRadius: 3,
            color: "var(--text-dim)",
            cursor: "pointer",
            fontSize: 11,
            padding: "1px 7px",
            fontFamily: "inherit",
          }}
        >
          Clear
        </button>
      )}
    </div>
  );
}
