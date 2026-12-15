import { useState, type ReactNode } from "react";
import type { FidelityReport } from "../io/fidelity";
import { hasTauri } from "../ipc/commands";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { artifactByteLength } from "./artifactBytes";
import { isImportResult, type ImportResultValue } from "./importResult";
import { ConvertTypeProposal } from "./panels/ConvertTypeProposal";
import { isConversionProposal } from "./panels/convertTypeProposalModel";
import { DataDateProposal } from "./panels/DataDateProposal";
import { isDateProposal } from "./panels/dataDateProposalModel";
import { SovProgressProposal } from "./panels/SovProgressProposal";
import { isSovProgressProposal } from "./panels/sovProgressProposalModel";
import { describe, type FileToSave } from "./resultSentence";

/**
 * Where a dispatched action's RESULT goes.
 *
 * A menu that runs `schedule.checkQuality` and shows nothing is a menu that
 * appears broken. Read actions return data, so something has to display it —
 * and until §12's report surfaces exist, honest JSON beats a silent no-op.
 */
/**
 * A result that IS a file — §12.11's CSV and ICS exports.
 *
 * ⚠⚠ **The action returns text and does NOT write the file**, deliberately:
 * `file.exportCsv` is dispatchable by an agent, and an action that opens a file
 * chooser cannot be. So the saving lives here, on the surface where a person is.
 *
 * ⚠ Without this the menu item would dispatch, a wall of CSV would appear in
 * this panel, and nothing would be written — which is how `output.exportPdf`
 * still behaves from the menu today (it renders base64). A menu item ending in
 * "…" promises a chooser.
 */
export type Saveable = {
  filename: string;
  mime: string;
  artifact: "csv" | "ics" | "xlsx" | "schedulexml" | "xer" | "pdf" | "pptx" | "svg" | "png" | "json" | "zip" | "amsq" | "amtask";
  /** Text formats. ⚠ Exactly one of `text` and `base64` is ever present. */
  text?: string;
  /** Binary formats — a workbook is bytes, and JSON is not. */
  base64?: string;
  /**
   * §17.3's fidelity report — "what came across, what was approximated, and what
   * has no equivalent".
   *
   * ⚠⚠ **Optional on the TYPE and required in practice**, because an export
   * action that stops attaching one would otherwise fail nowhere: this panel is
   * the only place a PERSON sees it. The action tests in
   * `conductor/exportFidelity.test.ts` are what actually hold the three
   * exporters to it.
   */
  summary?: string;
  fidelity?: FidelityReport;
};

function isSaveable(v: unknown): v is Saveable {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.filename === "string" &&
    typeof r.mime === "string" &&
    (typeof r.text === "string" || typeof r.base64 === "string") &&
    (r.artifact === "csv" || r.artifact === "ics" || r.artifact === "xlsx" || r.artifact === "schedulexml" || r.artifact === "xer")
  );
}

/** base64 → bytes, so a workbook is written as the bytes it is. */
function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * §17.3's report, as a person reads it — shared by EXPORT and IMPORT.
 *
 * ⛔⛔ **EXTRACTED 2026-09-23, BECAUSE ONLY EXPORTS HAD IT.** This JSX lived inside
 * `SaveableResult`, so a report reached a person only when the result was a
 * FILE. All four importers — CSV, Schedule XML, spreadsheet and XER — return
 * `{ summary, report }`, matched none of `ActionResult`'s renderers, and fell
 * through to a raw `JSON.stringify` dump. §17.3 says "Import AND export both
 * produce a fidelity report"; both produced one, and only one was ever shown.
 *
 * ⚠ The 2026-09-17 handoff recorded the XER import's report as rendering —
 * *"91 rows from [vendor] XER · 1 approximated · 81 dropped"*. That line is the
 * `summary` FIELD, the first string inside the JSON. Quoting it made a dump read
 * like a report.
 *
 * ⚠ Moved verbatim, so an export renders exactly as before: `carried` entries are
 * not listed, because a list of everything that went fine is what trains people
 * to stop reading it.
 */
function FidelityEntries({ summary, report }: { summary?: string; report: FidelityReport }) {
  return (
    <div style={{ marginTop: 8, fontSize: 11 }}>
      <div style={{ color: "var(--text-dim)" }}>{summary}</div>
      {report.entries
        .filter((e) => e.level !== "carried")
        .map((e) => (
          <div key={`${e.level}:${e.what}`} style={{ marginTop: 4, lineHeight: 1.45 }}>
            <span style={{ color: e.level === "dropped" ? "var(--danger)" : "var(--warning, #f5b301)" }}>
              {e.level === "dropped" ? "✕" : "≈"}
            </span>{" "}
            <span style={{ color: "var(--text)" }}>
              {e.what}
              {e.count > 1 ? ` (${e.count})` : ""}
            </span>
            <div style={{ color: "var(--text-dim)", paddingLeft: 14 }}>{e.detail}</div>
          </div>
        ))}
    </div>
  );
}

/** How many unreadable values to list before summarising the rest. */
const FAILURES_SHOWN = 12;

/**
 * What an import brought across — the same report an export shows, plus the two
 * things only an import has.
 *
 * ⚠ **VALUES that could not be read** (`report.failures`). The row is still
 * imported — `fidelity.ts` records that choice and why — so each line says WHICH
 * value, on which line, and why, rather than implying a missing row. That wording
 * has shipped wrong once already: "2 could not be read" beside "5 rows" sent a
 * scheduler hunting for two rows that had all landed.
 *
 * ⚠⚠ **A CLEAN IMPORT SAYS SO.** When nothing is listed and nothing failed, an
 * empty box under a summary reads as a report that failed to load. So it states the
 * positive claim instead of drawing nothing.
 */
function ImportResult({ value }: { value: ImportResultValue }) {
  const { report } = value;
  const shown = report.failures.slice(0, FAILURES_SHOWN);
  /*
   * ⚠⚠ "Clean" is judged by WHAT IS ON SCREEN, not by `needsAttention`, and not
   * only because `ui` may not import `io`'s values (plan.md §5 — the first version
   * did, and `architecture.test.ts` refused it). `needsAttention` counts a
   * `preserved` entry as clean, but `FidelityEntries` LISTS it — so that condition
   * could print "everything came across" directly under a line saying otherwise.
   * The sentence is true exactly when nothing above it is.
   */
  const nothingListed = report.entries.every((e) => e.level === "carried") && report.failures.length === 0;
  return (
    <div style={{ padding: "8px 10px", fontSize: 12 }}>
      <FidelityEntries summary={value.summary} report={report} />
      {nothingListed && (
        <div style={{ marginTop: 6, fontSize: 11, color: "var(--text-dim)" }}>
          Everything in the file came across.
        </div>
      )}
      {shown.length > 0 && (
        <div style={{ marginTop: 6, fontSize: 11 }}>
          {/* ⚠ No heading: the summary line directly above already says how many
              values could not be read AND that the rows were kept. A first version
              repeated both in a second sentence — found by looking at it, not by a test. */}
          {shown.map((f, i) => (
            <div key={`${f.line}:${i}`} style={{ color: "var(--text-dim)", paddingLeft: 14, marginTop: 2 }}>
              line {f.line}: {f.reason}
            </div>
          ))}
          {report.failures.length > shown.length && (
            <div style={{ color: "var(--text-dim)", paddingLeft: 14, marginTop: 2 }}>
              …and {report.failures.length - shown.length} more
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SaveableResult({ value }: { value: Saveable }) {
  const [note, setNote] = useState<string | null>(null);
  const save = async () => {
    let written: string | null;
    try {
      written = await saveArtifact({
        defaultName: value.filename,
        data: value.base64 !== undefined ? fromBase64(value.base64) : (value.text ?? ""),
        mime: value.mime,
        format: ARTIFACT_FORMATS[value.artifact],
        title: "Export",
      });
    } catch (e) {
      return setNote(`Could not write the file: ${e instanceof Error ? e.message : String(e)}`);
    }
    // ⚠ Cancelling is not exporting, and must not report success.
    // ⚠ On the web the file is a DOWNLOAD — `saveArtifact` returns its name, not a path it wrote
    //   (WEB_PARITY.md #10) — so the note says where it actually went.
    setNote(written ? (hasTauri() ? `Written to ${written}` : `Downloaded ${written}.`) : "Export cancelled.");
  };
  // ⚠⚠ **Measured in BYTES, not string length** — see `ui/artifactBytes.ts`.
  // `(text).length` counts UTF-16 code units, so an em-dash in the schedule's
  // name made this read 4,181 beside a file of 4,185.
  const size = artifactByteLength(value);
  return (
    <div style={{ padding: "8px 10px", fontSize: 12 }}>
      <button onClick={save} style={{ font: "inherit", padding: "4px 10px", cursor: "pointer" }}>
        Save {value.filename}…
      </button>
      <span style={{ marginLeft: 10, color: "var(--text-dim)" }}>
        {size.toLocaleString()} bytes
      </span>
      {note && <div style={{ marginTop: 6, color: "var(--text-dim)" }}>{note}</div>}
      {/**
        * §17.3 — "Import and export both produce a fidelity report: what came
        * across, what was approximated, and what has no equivalent."
        *
        * ⚠⚠ **Export produced none until 2026-08-21.** The report module was
        * built, correct, and wired only to the two importers, so a scheduler
        * sending a workbook to a client was never told that it carries no
        * formulas — or, worse, that an .ics file will never update itself.
        *
        * ⚠ ABOVE the preview and below the Save button, deliberately. What was
        * lost is the thing to read before deciding to send the file, and putting
        * it under 2,000 characters of CSV is the same as not showing it.
        *
        * ⚠ `carried` entries are NOT listed. A reader scanning this needs what
        * changed; a list of everything that went fine is what trains people to
        * stop reading it — the same judgement the gutter comment badge makes by
        * not drawing a zero.
        */}
      {value.fidelity && <FidelityEntries summary={value.summary} report={value.fidelity} />}
      {/* ⚠ No preview for a binary artifact: a <pre> of workbook bytes is
          noise, and worse, it looks like corruption. */}
      {/* ⚠ Only formats a PERSON reads as text. An SVG's text is markup and the
          schedule-status file's is JSON — previewing either puts back exactly the raw
          dump `resultSentence.ts` exists to remove. */}
      {value.text !== undefined && value.artifact !== "svg" && value.artifact !== "json" && (
        <pre tabIndex={0} role="region" aria-label={`Preview of ${value.filename}`} style={{ marginTop: 8, maxHeight: 160, overflow: "auto", fontSize: 11 }}>
          {value.text.slice(0, 2000)}
          {value.text.length > 2000 ? "\n…" : ""}
        </pre>
      )}
    </div>
  );
}

/** A finished action, as the sentence `resultSentence.ts` wrote for it. */
function DescribedMessage({ text, lines, error }: { text: string; lines?: string[]; error?: boolean }) {
  return (
    <div style={{ padding: "8px 10px", fontSize: 12, color: error ? "var(--danger)" : "var(--text)" }}>
      {error && <span aria-hidden>⚠ </span>}
      {text}
      {lines && lines.length > 0 && (
        <div style={{ marginTop: 6, fontSize: 11, color: "var(--text-dim)", whiteSpace: "pre-wrap" }}>
          {lines.join("\n")}
        </div>
      )}
    </div>
  );
}

/** A file `resultSentence.ts` found in a result, in the shape the Save renderer takes. */
function toSaveable(f: FileToSave): Saveable {
  return { filename: f.filename, mime: f.mime, artifact: f.artifact, text: f.text, base64: f.base64 };
}

export function ActionResult({
  title,
  value,
  action,
  onClose,
  renderShortcuts,
}: {
  title: string;
  value: unknown;
  action: string;
  onClose: () => void;
  renderShortcuts?: (value: unknown) => ReactNode | null;
}) {
  const described = describe(action, value);
  const shortcutsNode = renderShortcuts?.(value) ?? null;
  return (
    <div
      role="region"
      aria-label={title}
      data-action-result
      style={{
        flex: "0 0 auto",
        maxHeight: "34%",
        overflow: "auto",
        borderTop: "1px solid var(--border)",
        background: "var(--bg-panel)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "5px 10px",
          borderBottom: "1px solid var(--border)",
          fontSize: 11,
          color: "var(--text-dim)",
        }}
      >
        <strong style={{ color: "var(--text)" }}>{title}</strong>
        <span style={{ flex: 1 }} />
        <button
          onClick={onClose}
          aria-label={`Close ${title}`}
          title="Close"
          style={{ background: "transparent", border: 0, color: "var(--text-dim)", cursor: "pointer", font: "inherit" }}
        >
          ✕
        </button>
      </div>
      {/* ⚠ §4.7 before the generic JSON. `schedule.setDataDate` is guarded and
          returns a diff that MUST be acceptable — the consent copy promises it
          — so it gets invariant 4's renderer rather than a <pre>. */}
      {/* §12.11's exports are FILES, so they get a Save rather than a <pre>. */}
      {isSaveable(value) ? (
        <SaveableResult value={value} />
      ) : isDateProposal(value) ? (
        <DataDateProposal value={value} />
      ) : isSovProgressProposal(value) ? (
        <SovProgressProposal value={value} />
      ) : /* ⚠ §2.2's conversion, for the same reason as the data date one
             above: `column.convertType` is guarded and its consent copy
             promises an acceptable proposal, so it gets a renderer with an
             accept rather than a <pre>. */
        isConversionProposal(value) ? (
        <ConvertTypeProposal value={value} />
      ) : shortcutsNode !== null ? (
        shortcutsNode
      ) : /* ⚠ All four importers return `{ summary, report }` and this is the only
             place a person sees it — before 2026-09-23 it fell to the <pre>. */
        isImportResult(value) ? (
        <ImportResult value={value} />
      ) : described?.kind === "message" ? (
        <DescribedMessage text={described.text} lines={described.lines} />
      ) : described?.kind === "error" ? (
        <DescribedMessage text={described.text} error />
      ) : described?.kind === "files" ? (
        <div>
          {described.note && <DescribedMessage text={described.note} />}
          {described.files.map((f) => (
            <SaveableResult key={f.filename} value={toSaveable(f)} />
          ))}
        </div>
      ) : (
        <pre
          style={{
            margin: 0,
            padding: "8px 10px",
            fontSize: 11,
            lineHeight: 1.5,
            color: "var(--text)",
            whiteSpace: "pre-wrap",
          }}
        >
          {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  );
}

/**
 * Whether two action results say the same thing.
 *
 * Structural rather than referential: a handler that rebuilds its return value
 * every call — which is all of them — would never compare equal by identity,
 * and the toggle above would never fire.
 */
export function sameResult(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    // A cyclic or unserialisable result is not a reference document; treat it as
    // changed so it is shown rather than silently swallowed.
    return false;
  }
}
