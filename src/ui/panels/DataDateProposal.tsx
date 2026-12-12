/**
 * §4.7's data date — the accept/reject surface, and invariant 4's third consumer.
 *
 * > invariant 4: *"**Bulk date movement always proposes a diff.** Levelling,
 * > scenario merge and progress-from-actuals share one accept/reject mechanism."*
 *
 * ⚠⚠ **Until this existed the promise was broken on screen.** `askConsent` tells
 * the user, verbatim, that the move "will come back as a proposal to accept or
 * reject — nothing is applied until you accept"; the proposal came back as raw
 * JSON with no accept. `dataDateProposalModel.ts`'s header records what driving the
 * app found. This is the missing half, and it reuses `ProposalReview` rather
 * than growing a renderer — the whole reason that component was extracted.
 *
 * ⚠ **The accept does NOT ask for consent again.** `askConsent` already ran at
 * the menu, and its wording makes this click the acceptance it promised;
 * prompting a second time would make the person confirm the same decision twice
 * and teach them to dismiss the dialog. The dispatch still passes
 * `consent:"proposal"` — the guard requires it on the applying call too, and
 * §3.1's rule is that the CONSENT is present, not that a dialog was shown.
 *
 * ⚠ The apply control sits OUTSIDE `ProposalReview` rather than in its `action`
 * slot, because that component returns its empty state early and would drop the
 * button — and "no row moves" is exactly the case where accepting still does
 * something (see `dataDateCaveat`).
 */

import { useState } from "react";
import { conductor } from "../../conductor/actions";
import { ProposalReview } from "./ProposalReview";
import {
  dataDateAppliedNote,
  dataDateCaveat,
  dataDateItems,
  dataDateSummary,
  type DataDateResult,
} from "./dataDateProposalModel";

export function DataDateProposal({ value }: { value: DataDateResult }) {
  const [applied, setApplied] = useState(value.applied === true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (value.blocked) {
    // Invariant 8 — surfaced, not swallowed. A blocked proposal is not a diff,
    // and there is nothing to accept.
    return (
      <Note>
        <strong style={{ color: "var(--danger)" }}>Cannot propose a data date.</strong>
        <div style={{ marginTop: 4 }}>{value.blocked}</div>
      </Note>
    );
  }

  if (applied) {
    return <Note>{dataDateAppliedNote(value)}</Note>;
  }

  const accept = async () => {
    setBusy(true);
    setError(null);
    const res = await conductor.dispatch(
      "schedule.setDataDate",
      { date: value.change.dataDate, apply: true },
      { consent: "proposal" },
    );
    setBusy(false);
    if (res.ok) setApplied(true);
    else setError(res.error);
  };

  return (
    <div style={{ padding: "8px 10px", fontSize: 11 }}>
      <ProposalReview
        items={dataDateItems(value)}
        summary={dataDateSummary(value)}
        emptyLabel="No row moves — but the data date itself still changes."
      />

      <div style={{ marginTop: 8 }}>
        <button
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
          {busy ? "Setting…" : `Set the data date to ${value.change.dataDate}`}
        </button>
      </div>

      {error && (
        <div style={{ marginTop: 6, color: "var(--danger)", fontSize: 10, lineHeight: 1.5 }}>
          {error}
        </div>
      )}

      <div style={{ marginTop: 6, color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
        ⚠ {dataDateCaveat(value)}
      </div>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "8px 12px", fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}
