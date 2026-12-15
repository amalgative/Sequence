/**
 * Accept/reject diff for progress-derived SOV claims (§8.8 + Invariant 4).
 * Reuses `ProposalReview` rather than building a second proposal list.
 */

import { useState } from "react";
import { conductor } from "../../conductor/actions";
import { ProposalReview } from "./ProposalReview";
import {
  sovProgressAppliedNote,
  sovProgressItems,
  sovProgressSummary,
  type SovProgressProposalResult,
} from "./sovProgressProposalModel";

export function SovProgressProposal({
  value,
  onApplied,
}: {
  value: SovProgressProposalResult;
  onApplied?: () => void;
}) {
  const [applied, setApplied] = useState(value.applied === true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (value.blocked) {
    return (
      <Note>
        <strong style={{ color: "var(--danger)" }}>Cannot propose SOV claims from progress.</strong>
        <div style={{ marginTop: 4 }}>{value.blocked}</div>
      </Note>
    );
  }

  if (applied) {
    return <Note>{sovProgressAppliedNote(value)}</Note>;
  }

  const accept = async () => {
    setBusy(true);
    setError(null);
    const res = await conductor.dispatch(
      "sov.proposeFromProgress",
      { sheetId: value.sheetId, apply: true },
      { consent: "proposal" },
    );
    setBusy(false);
    if (res.ok) {
      setApplied(true);
      onApplied?.();
    } else {
      setError(res.error);
    }
  };

  return (
    <div style={{ padding: "6px 8px", fontSize: 11 }}>
      <ProposalReview
        items={sovProgressItems(value)}
        summary={sovProgressSummary(value)}
        emptyLabel="Every linked SOV line already matches schedule physical progress."
      />
      {value.changes.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <button
            type="button"
            onClick={() => void accept()}
            disabled={busy}
            style={{
              background: "var(--bg-app)",
              border: "1px solid var(--border)",
              borderRadius: 3,
              color: "var(--text)",
              font: "inherit",
              fontSize: 11,
              padding: "3px 8px",
              cursor: busy ? "default" : "pointer",
            }}
          >
            {busy ? "Applying…" : `Accept ${value.changes.length} proposed claim${value.changes.length === 1 ? "" : "s"}`}
          </button>
        </div>
      )}
      {error && (
        <div style={{ marginTop: 6, color: "var(--danger)", fontSize: 10, lineHeight: 1.45 }}>
          {error}
        </div>
      )}
      <div style={{ marginTop: 6, color: "var(--text-dim)", fontSize: 10, lineHeight: 1.45 }}>
        Derived from physical % complete on linked schedule rows or cost codes. Stored materials are never modified by progress proposals.
      </div>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "6px 8px", fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}
