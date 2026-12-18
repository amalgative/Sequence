import { formatMentionToken } from "./comment";

export interface MentionQueryRange {
  start: number;
  end: number;
  query: string;
}

/**
 * Find an active `@query` immediately preceding `caret` where `@` is at index 0
 * or preceded by whitespace and no whitespace separates `@` from `caret`.
 */
export function activeMentionQuery(text: string, caret: number): MentionQueryRange | null {
  const safeCaret = Math.max(0, Math.min(caret, text.length));
  let tokenStart = safeCaret;
  while (tokenStart > 0 && !/\s/.test(text[tokenStart - 1]!)) {
    tokenStart--;
  }
  if (text[tokenStart] !== "@") return null;
  const query = text.slice(tokenStart + 1, safeCaret);
  return { start: tokenStart, end: safeCaret, query };
}

/**
 * Deduplicate, normalize via `formatMentionToken`, and rank mention candidates
 * by prefix match then substring match against `query`.
 */
export function filterMentionCandidates(
  candidates: readonly string[],
  query: string,
  limit = 8,
): string[] {
  const q = query.trim().replace(/^@+/, "").toLowerCase();
  const seen = new Set<string>();
  const prefix: string[] = [];
  const contains: string[] = [];

  for (const raw of candidates) {
    const token = formatMentionToken(raw);
    if (!token) continue;
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const handle = key.slice(1);
    if (!q || handle.startsWith(q)) {
      prefix.push(token);
    } else if (handle.includes(q)) {
      contains.push(token);
    }
  }

  return [...prefix, ...contains].slice(0, Math.max(0, limit));
}

/**
 * Replace an active `@query` slice in `text` with a formatted `@mention ` token
 * and return the updated string and next caret index.
 */
export function applyMentionSuggestion(
  text: string,
  range: { start: number; end: number },
  token: string,
): { text: string; caret: number } {
  const formatted = formatMentionToken(token);
  if (!formatted) return { text, caret: range.end };
  const head = text.slice(0, range.start);
  const tail = text.slice(range.end);
  const needsSpace = tail.length === 0 || !/^\s/.test(tail);
  const insertion = needsSpace ? `${formatted} ` : formatted;
  return {
    text: `${head}${insertion}${tail}`,
    caret: head.length + insertion.length,
  };
}

/**
 * Extract unique formatted `@mention` tokens from `contact` columns or
 * owner/assignee columns in a sheet, excluding `excludeActor` case-insensitively.
 */
export function collectSheetContactTokens(
  sheet: {
    columns: readonly { id: string; type: string; name: string }[];
    rows: readonly { cells: Record<string, unknown> }[];
  },
  excludeActor?: string | null,
  limit = 20,
): string[] {
  const excludeKey = excludeActor ? formatMentionToken(excludeActor).toLowerCase() : "";
  const contactColumns = sheet.columns.filter(
    (c) => c.type === "contact" || /\b(owner|assignee)\b/i.test(c.name),
  );
  const out: string[] = [];
  const seen = new Set<string>();

  for (const row of sheet.rows) {
    for (const col of contactColumns) {
      const val = row.cells[col.id];
      if (typeof val !== "string" || !val.trim()) continue;
      for (const rawPart of val.split(/[,;]+/)) {
        const bracketEmail = /<([^<>@\s]+@[^<>@\s]+)>/.exec(rawPart);
        const token = formatMentionToken(bracketEmail ? bracketEmail[1]! : rawPart);
        if (!token) continue;
        const key = token.toLowerCase();
        if (excludeKey && key === excludeKey) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(token);
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}
