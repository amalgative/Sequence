/**
 * Clipboard interchange — `spec.md` §3.2, ROADMAP 2.4.
 *
 * The desktop and online spreadsheets put **tab-separated text with RFC4180-style quoting** on the
 * clipboard: a field containing a tab, a newline or a quote is wrapped in double
 * quotes, and quotes inside it are doubled. A naive `split("\t")` therefore
 * silently shreds any multi-line task name — which is exactly the class of
 * quiet data loss §3.2 forbids.
 *
 * Copy out produces the same shape, so a round trip through a spreadsheet is lossless.
 */

export type Block = string[][];

export function parseTsv(text: string): Block {
  const rows: Block = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;

  // Strip a trailing newline so a normal copy does not yield a phantom last row.
  const src = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");

  while (i < src.length) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"' && field === "") {
      quoted = true;
      i++;
      continue;
    }
    if (c === "\t") {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
      continue;
    }
    field += c;
    i++;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

export function toTsv(block: Block): string {
  return block
    .map((row) =>
      row
        .map((cell) => {
          const needsQuotes = /[\t\n"]/.test(cell);
          return needsQuotes ? `"${cell.replace(/"/g, '""')}"` : cell;
        })
        .join("\t"),
    )
    .join("\n");
}

/**
 * Indentation carried as leading whitespace — §3.2's "detects indentation from
 * leading whitespace when the source is a spreadsheet". Two spaces or one tab per level;
 * whichever the block uses more of wins, because mixing them is common and
 * guessing wrong flattens someone's WBS.
 */
export function detectIndent(block: Block): number[] {
  const firstCol = block.map((r) => r[0] ?? "");
  const usesTabs = firstCol.some((s) => /^\t+/.test(s));
  return firstCol.map((s) => {
    if (usesTabs) return (/^\t+/.exec(s)?.[0].length ?? 0);
    const spaces = /^ +/.exec(s)?.[0].length ?? 0;
    return Math.floor(spaces / 2);
  });
}

export function stripIndent(cell: string): string {
  return cell.replace(/^[\t ]+/, "");
}
