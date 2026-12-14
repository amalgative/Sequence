import { describeWhen } from "../keys/when";

export interface ShortcutsValue {
  bound: { chord: string; title: string; when: string }[];
  unwired: { chord: string; title: string; why: string }[];
}

/**
 * ⚠ The ONE action result that gets a view instead of the JSON dump.
 *
 * Every other action returns something an agent reads and a person glances at;
 * this one is a reference a person actually reads, and a keyboard reference
 * rendered as JSON is a reference nobody uses. The action still returns
 * structured data — the agent-facing contract is unchanged (A13) — this is only
 * how it is drawn.
 */
export function isShortcuts(v: unknown): v is ShortcutsValue {
  return (
    typeof v === "object" && v !== null && Array.isArray((v as ShortcutsValue).bound) &&
    Array.isArray((v as ShortcutsValue).unwired)
  );
}

export function ShortcutsTable({ value }: { value: ShortcutsValue }) {
  const cell: React.CSSProperties = { padding: "2px 10px", verticalAlign: "top" };
  const chord: React.CSSProperties = {
    ...cell,
    fontFamily: "ui-monospace, monospace",
    whiteSpace: "nowrap",
    color: "var(--text)",
  };
  return (
    <div style={{ padding: "6px 0", fontSize: 12 }}>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <tbody>
          {value.bound.map((b, i) => (
            <tr key={`b${i}`}>
              <td style={chord}>{b.chord}</td>
              <td style={cell}>{b.title}</td>
              {/* ⚠ In words — the clause ("app && !editing") is for keybindings files and agents. */}
              <td style={{ ...cell, color: "var(--text-dim)" }}>{describeWhen(b.when)}</td>
            </tr>
          ))}
          {value.unwired.length > 0 && (
            <tr>
              <td colSpan={3} style={{ ...cell, color: "var(--text-dim)", paddingTop: 10 }}>
                Planned and not wired yet — shown so a
                missing key is a known gap rather than a mystery:
              </td>
            </tr>
          )}
          {value.unwired.map((u, i) => (
            <tr key={`u${i}`} style={{ opacity: 0.55 }}>
              <td style={chord}>{u.chord}</td>
              <td style={cell}>{u.title}</td>
              <td style={{ ...cell, color: "var(--text-dim)" }}>{u.why}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
