/**
 * The fidelity report — `spec.md` §17.3.
 *
 * "Import and export both produce a fidelity report: what came across, what was
 * approximated, and what has no equivalent. It is shown before the import
 * commits and is saved with the sheet."
 *
 * ⚠⚠ **This lived at `io/import/fidelity.ts` until 2026-08-21 and served only
 * the importers, while its own header quoted the word "both".** The directory
 * was the tell. Found by sweeping spec clauses that name more than one surface
 * and counting the surfaces that actually consume them.
 *
 * This is not a log. It is the difference between a scheduler trusting an
 * imported programme and re-checking a thousand rows by hand — and it is the
 * only honest way to import a format richer than ours. An importer that silently
 * drops what it did not understand produces a programme that looks complete and
 * schedules differently from the file it came from.
 */

export type FidelityLevel = "carried" | "approximated" | "dropped" | "preserved";

export interface FidelityEntry {
  level: FidelityLevel;
  /** What the source called it. */
  what: string;
  /** How many of them. */
  count: number;
  /** Required for anything not `carried` — what happened and why. */
  detail?: string;
}

export interface FidelityReport {
  /**
   * ⚠ Which way the data moved. `summarize` needs it to say "from" or "to", and
   * a report that does not know its own direction reads as an import report
   * shown after an export — which is how somebody concludes their sheet was
   * overwritten.
   */
  direction: "import" | "export";
  /** The format at the other end — what it came FROM, or went TO. */
  source: string;
  rows: number;
  /**
   * What `rows` counts, plural. Defaults to "rows".
   *
   * ⚠⚠ **This module has already shipped one bug that was PURELY a unit word**:
   * "2 could not be read" beside "5 rows from CSV" sent a scheduler hunting for
   * two missing rows when every row had landed, and the fix was naming the unit.
   * The ICS export is the same trap from the other side — it writes 9 events out
   * of a 400-row programme, and "9 rows to iCalendar" describes neither number
   * anybody has.
   */
  unit?: string;
  entries: FidelityEntry[];
  /**
   * VALUES that could not be read, with the line each was on and a reason.
   *
   * ⚠⚠ **The row is still imported.** This said "rows that could not be read at
   * all", and no importer has ever used it that way: `csv.ts` records a cell
   * whose text would not coerce (`Duration: "soon" is not a duration`) and a
   * predecessor that names no row, and it adds the row either way; `scheduleXml.ts`
   * does not call `failed` at all. Nothing anywhere skips a row.
   *
   * ⚠ Driven 2026-08-13 with a five-row CSV carrying two bad cells: **all five
   * rows landed** and the summary read "5 rows from CSV · 2 dropped · 2 could
   * not be read" — which a scheduler reads as two MISSING ROWS, and sends them
   * hunting through the sheet for data that is all present. §17.3 exists so an
   * import can be trusted; a false report of data loss is the exact opposite of
   * that, and it is worse than saying nothing.
   *
   * Keeping the row and reporting the value is the RIGHT behaviour — losing a
   * whole row over one unparseable cell would be the real data loss. Only the
   * wording was wrong.
   */
  failures: { line: number; reason: string }[];
}

export class ReportBuilder {
  private readonly entries = new Map<string, FidelityEntry>();
  readonly failures: FidelityReport["failures"] = [];

  constructor(
    private readonly source: string,
    private readonly direction: "import" | "export" = "import",
    private readonly unit = "rows",
  ) {}

  private bump(level: FidelityLevel, what: string, detail?: string, by = 1): void {
    const key = `${level}:${what}`;
    const existing = this.entries.get(key);
    if (existing) existing.count += by;
    else this.entries.set(key, { level, what, count: by, detail });
  }

  /** Came across intact. */
  carried(what: string, by = 1): void {
    this.bump("carried", what, undefined, by);
  }

  /** Came across, but changed. `detail` must say how — that is the whole value. */
  approximated(what: string, detail: string, by = 1): void {
    this.bump("approximated", what, detail, by);
  }

  /** Has no equivalent and is gone. `detail` must say what was lost. */
  dropped(what: string, detail: string, by = 1): void {
    this.bump("dropped", what, detail, by);
  }

  /**
   * Kept verbatim rather than lost. Distinct from `carried`: we hold it, we do
   * not understand it.
   *
   * ⚠⚠ This said "kept verbatim in an OPAQUE COLUMN so a round trip does not
   * destroy it", and **there is no opaque column**: `grep -rn "opaque" src/`
   * finds only prose. §17.3's "fields with no Sequence equivalent are preserved
   * as opaque columns, hidden by default and written back on export" is
   * UNBUILT — and it needs the export half (§17.2's Schedule XML and XER) that does
   * not exist either, so it cannot be built alone.
   *
   * What the one caller actually does (`csv.ts`) is narrower and honest: a cell
   * whose text will not coerce to its column's type is stored as TEXT in that
   * same column instead of being discarded. Stated plainly because the old
   * wording described a feature a reader would reasonably believe existed.
   */
  preserved(what: string, detail: string, by = 1): void {
    this.bump("preserved", what, detail, by);
  }

  /** A VALUE that could not be read. The row is still imported — see `failures`. */
  failed(line: number, reason: string): void {
    this.failures.push({ line, reason });
  }

  build(rows: number): FidelityReport {
    // Worst news first — a reader scanning the top should see what they lost,
    // not a list of everything that went fine.
    const order: Record<FidelityLevel, number> = {
      dropped: 0,
      approximated: 1,
      preserved: 2,
      carried: 3,
    };
    return {
      direction: this.direction,
      source: this.source,
      rows,
      unit: this.unit,
      entries: [...this.entries.values()].sort(
        (a, b) => order[a.level] - order[b.level] || b.count - a.count,
      ),
      failures: this.failures,
    };
  }
}

/** One line for a status bar or a dialog header. */
export function summarize(report: FidelityReport): string {
  const n = (level: FidelityLevel) =>
    report.entries.filter((e) => e.level === level).reduce((s, e) => s + e.count, 0);
  // ⚠ "1 events to iCalendar" — found by DRIVING on 2026-08-21, and it reads as a
  // bug in the export rather than in a sentence. The `failures` line below has
  // handled value/values since the day this module shipped; the unit did not,
  // because it was a plural-only string until exports needed one.
  //
  // ⚠ A naive rule, and deliberately so: it serves "rows" and "events", the only
  // two units in the product. A unit with an irregular plural must not be passed
  // here — it would need a pair, and inventing that machinery for a word nobody
  // has is the kind of generality this codebase does without.
  const unit = report.unit ?? "rows";
  const bits = [
    `${report.rows} ${report.rows === 1 ? unit.replace(/s$/, "") : unit} ${
      report.direction === "export" ? "to" : "from"
    } ${report.source}`,
  ];
  if (n("approximated")) bits.push(`${n("approximated")} approximated`);
  if (n("dropped")) bits.push(`${n("dropped")} dropped`);
  if (n("preserved")) bits.push(`${n("preserved")} preserved as-is`);
  // ⚠ "values", and the word is load-bearing. Next to "5 rows from CSV", a bare
  // "2 could not be read" reads as two rows that did not make it — and every row
  // did. Naming the unit is the whole fix.
  if (report.failures.length) {
    const n = report.failures.length;
    bits.push(`${n} ${n === 1 ? "value" : "values"} could not be read (the rows were kept)`);
  }
  return bits.join(" · ");
}

/** True when the import lost or changed something the user should look at. */
export function needsAttention(report: FidelityReport): boolean {
  return (
    report.failures.length > 0 ||
    report.entries.some((e) => e.level === "dropped" || e.level === "approximated")
  );
}
