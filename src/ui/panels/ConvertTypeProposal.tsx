/**
 * §2.2's column-type conversion — the accept/reject surface.
 *
 * ⚠⚠ **Written in the same commit as the action, because of what happened when
 * `schedule.setDataDate` was not.** That action shipped guarded with nothing to
 * render its proposal, so consent was asked, the diff came back as raw JSON and
 * there was no way to accept it — `dataDateProposalModel.ts` records that the product
 * "could not set its own data date" as a result. **A guard without a renderer
 * turns a working capability into a preview of one.**
 *
 * ⚠ **The accept does NOT ask for consent again**, on `DataDateProposal`'s
 * reasoning: `askConsent` already ran at the menu and its wording makes this
 * click the acceptance it promised. The dispatch still passes
 * `consent: "proposal"` — the guard requires it on the applying call too, and
 * §3.1's rule is that the consent is PRESENT, not that a dialog was shown.
 *
 * ⚠ The button sits outside `ProposalReview` for its stated reason — that
 * component returns its empty state early and would drop the button. Here the
 * empty case is a conversion with no interesting samples, which is precisely the
 * safe one somebody would want to accept.
 */

import { useState } from "react";
import { conductor } from "../../conductor/actions";
import { ProposalReview } from "./ProposalReview";
import {
  conversionAppliedNote,
  conversionCaveat,
  conversionItems,
  conversionSummary,
  type ConvertTypeResult,
} from "./convertTypeProposalModel";

export function ConvertTypeProposal({ value }: { value: ConvertTypeResult }) {
  const [applied, setApplied] = useState(value.applied === true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (applied) return <Note>{conversionAppliedNote(value)}</Note>;

  const accept = async () => {
    setBusy(true);
    setError(null);
    const res = await conductor.dispatch(
      "column.convertType",
      { column: value.column, to: value.to, apply: true },
      { consent: "proposal" },
    );
    setBusy(false);
    if (res.ok) setApplied(true);
    else setError(res.error);
  };

  return (
    <div style={{ padding: "8px 10px", fontSize: 11 }}>
      <ProposalReview
        items={conversionItems(value)}
        summary={conversionSummary(value)}
        emptyLabel="Every value converts cleanly — nothing to show and nothing to lose."
      />

      <div style={{ marginTop: 8 }}>
        <button
          onClick={() => void accept()}
          disabled={busy}
          style={{
            background: "var(--bg-app)",
            border: "1px solid var(--border)",
            borderRadius: 3,
            // ⚠ The destructive case reads as destructive. Everywhere else in
            // this app `--danger` means "this is the line that matters", and a
            // conversion that clears cells is exactly that.
            color: value.emptied > 0 ? "var(--danger)" : "var(--text)",
            font: "inherit",
            fontSize: 11,
            padding: "3px 8px",
            cursor: busy ? "default" : "pointer",
          }}
        >
          {busy
            ? "Converting…"
            : value.emptied > 0
              ? `Convert to ${value.to} and clear ${value.emptied} cell${value.emptied === 1 ? "" : "s"}`
              : `Convert to ${value.to}`}
        </button>
      </div>

      {error && (
        <div style={{ marginTop: 6, color: "var(--danger)", fontSize: 10, lineHeight: 1.5 }}>
          {error}
        </div>
      )}

      <div style={{ marginTop: 6, color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
        ⚠ {conversionCaveat(value)}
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
