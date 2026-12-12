/**
 * The `.xer` container — `%T` / `%F` / `%R` — and nothing above it.
 *
 * ## ⛔⛔ THIS FILE MAKES NO SCHEDULE CLAIMS, DELIBERATELY
 *
 * `reconciliation/xer-scoping.md` is explicit: *"Do not write the importer to
 * the spec in the meantime. A hardcoded 8 rescales the whole file invisibly, and
 * the tests would pass."* The blocker is **arithmetic**: XER stores durations and
 * lags in HOURS, hours-per-day lives inside a packed `clndr_data` blob, and
 * guessing 8 silently rescales every duration and every lag in the file while
 * producing a schedule that still looks valid.
 *
 * ▶ That blocker is entirely in the MAPPER. Which table a record belongs to and
 * which field a value sits under is format mechanics — no hours, no days, no
 * calendar — so it can be built, tested and trusted before any fixture exists.
 * **This is that half, and it stops there on purpose.**
 *
 * ## ⚠⚠ ROWS ARE KEYED BY FIELD NAME, NEVER BY POSITION
 *
 * §6 item 11 of the scoping note: *"which `%F` names the exporting version emits,
 * and in what order — this varies by scheduler version, so the mapper must key on NAME,
 * never on position."* A positional reader works perfectly against whichever file
 * it was written for and silently reads the wrong column from the next one.
 *
 * ## ⚠ A HAND-WRITTEN FIXTURE IS LEGITIMATE **HERE** AND NOWHERE ABOVE
 *
 * The note's rule — *"when the thing under test is a reader, the writer beside it
 * is the wrong fixture generator"* — is about SEMANTICS: what a duration means,
 * what a status code implies. Those must come from a real XER file. Whether `%F`
 * names the columns of the `%R` lines beneath it is the format's own definition,
 * and a hand-written sample tests it honestly.
 *
 * ## ⚠ ENCODING IS THE CALLER'S, AND IT IS NOT SETTLED
 *
 * This takes a STRING. Real XER exports are commonly **cp1252**, every other
 * importer here assumes UTF-8, and only a real file settles it (§6 item 9). A
 * caller that decodes as UTF-8 will mis-read any accented name; that is a
 * decision to make at the boundary, not a thing to guess in here.
 */

/** One table as the file gave it — field names, and rows keyed by those names. */
export interface XerTable {
  /** In file order, because that is what `%R` lines are positional against. */
  fields: string[];
  /** Each row keyed by field NAME. */
  rows: Record<string, string>[];
}

export interface XerDocument {
  tables: Record<string, XerTable>;
  /**
   * Everything the file did that this reader could not make sense of.
   *
   * ⚠⚠ **Collected, never thrown away.** Invariant 8: nothing vanishes silently.
   * A `%R` with the wrong number of values is the single most dangerous thing a
   * `.xer` can contain — the format has **no escape mechanism**, so a tab inside
   * a value shifts every later field on that row into the wrong column — and it
   * is invisible unless somebody counts.
   */
  problems: string[];
  /** ⚠ Whether the file ended with `%E`. A truncated download is a real input. */
  complete: boolean;
}

/**
 * Split an XER record into its parts.
 *
 * ⚠ TAB, and only tab. The format is tab-delimited with no quoting and no
 * escapes, so splitting on anything looser invents structure that is not there.
 *
 * ⚠⚠ **It does NOT strip `\r`, and that is a correction.** It did — and so did
 * the loop that calls it, on the same string. Two strips meant removing either
 * one changed nothing, so a mutation test could not tell them apart: an
 * equivalent mutant manufactured by redundancy rather than by the domain. ▶ The
 * strip lives once, at the point the line is read, where the blank-line check
 * needs it anyway.
 */
const parts = (line: string): string[] => line.split("\t");

/**
 * Read a `.xer` file into its tables.
 *
 * ⚠ Unknown record types are COUNTED, not dropped — a future scheduler version emitting
 * something new should show up as a question rather than as silence.
 */
export function parseXer(text: string): XerDocument {
  const tables: Record<string, XerTable> = {};
  const problems: string[] = [];
  let complete = false;

  /** The table `%F` and `%R` currently belong to. */
  let current: XerTable | null = null;
  let currentName = "";

  const lines = text.split("\n");
  for (const [i, raw] of lines.entries()) {
    const line = raw.replace(/\r$/, "");
    if (line === "") continue;
    const at = `line ${i + 1}`;

    const [kind, ...rest] = parts(line);
    switch (kind) {
      case "%T": {
        currentName = rest[0] ?? "";
        if (currentName === "") {
          problems.push(`${at}: a %T record names no table`);
          current = null;
          break;
        }
        /*
         * ⚠ A table appearing twice APPENDS rather than replacing. Nothing here
         * has seen an XER file split one table across two `%T` blocks, and
         * replacing would silently discard the first half if one ever does —
         * which is the failure that leaves a schedule short of activities with
         * no error anywhere.
         */
        current = tables[currentName] ?? (tables[currentName] = { fields: [], rows: [] });
        break;
      }
      case "%F": {
        if (!current) {
          problems.push(`${at}: %F before any %T — these field names belong to no table`);
          break;
        }
        if (current.fields.length > 0 && current.fields.join("\t") !== rest.join("\t")) {
          // ⚠ A second, DIFFERENT %F for a table already being read. The rows
          // after it are keyed differently from the rows before it, and nothing
          // downstream could tell. Reported rather than quietly re-keyed.
          problems.push(`${at}: ${currentName} declares its fields a second time, differently`);
        }
        current.fields = rest;
        break;
      }
      case "%R": {
        if (!current) {
          problems.push(`${at}: %R before any %T — this row belongs to no table`);
          break;
        }
        if (current.fields.length === 0) {
          problems.push(`${at}: ${currentName} has rows before any %F — nothing names these values`);
          break;
        }
        /*
         * ⛔⛔ THE COUNT IS THE ONLY DEFENCE THE FORMAT ALLOWS. There is no
         * quoting and no escape, so a tab inside a value shifts every later field
         * on the row into the wrong column — a task name becomes a duration and
         * the file still parses. ⚠ Reported AND kept: the row may still be the
         * one somebody needs, and dropping it would lose an activity silently.
         */
        if (rest.length !== current.fields.length) {
          problems.push(
            `${at}: ${currentName} row has ${rest.length} values for ${current.fields.length} fields` +
              " — a tab inside a value shifts every field after it",
          );
        }
        const row: Record<string, string> = {};
        current.fields.forEach((f, n) => {
          row[f] = rest[n] ?? "";
        });
        current.rows.push(row);
        break;
      }
      case "%E":
        complete = true;
        break;
      default:
        // ⚠ Named, with the line, so a new record type is a question rather than
        // a silence. The `ERMHDR` header line lands here too, which is correct:
        // it is not a table and this reader has no use for it.
        if (kind !== "ERMHDR") problems.push(`${at}: unknown record type ${JSON.stringify(kind)}`);
    }
  }

  if (!complete) {
    problems.push("the file has no %E record — it may be truncated");
  }
  return { tables, problems, complete };
}

/**
 * The rows of one table, or none.
 *
 * ⚠ An ABSENT table is not an error here. A `.xer` need not contain `TASKPRED`
 * (a programme with no logic) or `UDFVALUE`, and a reader that threw would
 * refuse files the XER scheduler considers perfectly ordinary. What is missing is the MAPPER's
 * question, not the container's.
 */
export function rowsOf(doc: XerDocument, table: string): Record<string, string>[] {
  return doc.tables[table]?.rows ?? [];
}
