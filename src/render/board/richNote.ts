/**
 * Lightweight pure parser for rich markdown-style notes on Design Board cards.
 */

export type RichNoteSpan =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "bold"; readonly text: string }
  | { readonly kind: "code"; readonly text: string };

export type RichNoteBlock =
  | { readonly kind: "heading"; readonly lineIndex: number; readonly spans: readonly RichNoteSpan[] }
  | { readonly kind: "checklist"; readonly lineIndex: number; readonly checked: boolean; readonly spans: readonly RichNoteSpan[] }
  | { readonly kind: "bullet"; readonly lineIndex: number; readonly spans: readonly RichNoteSpan[] }
  | { readonly kind: "paragraph"; readonly lineIndex: number; readonly spans: readonly RichNoteSpan[] };

function parseSpans(input: string): RichNoteSpan[] {
  const spans: RichNoteSpan[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(input)) !== null) {
    if (match.index > last) {
      spans.push({ kind: "text", text: input.slice(last, match.index) });
    }
    const token = match[0]!;
    if (token.startsWith("**") && token.endsWith("**")) {
      spans.push({ kind: "bold", text: token.slice(2, -2) });
    } else if (token.startsWith("`") && token.endsWith("`")) {
      spans.push({ kind: "code", text: token.slice(1, -1) });
    }
    last = match.index + token.length;
  }
  if (last < input.length) {
    spans.push({ kind: "text", text: input.slice(last) });
  }
  return spans;
}

export function looksLikeRichNote(text: string): boolean {
  return /(^|\n)\s*(#{1,3}\s+|[-*]\s+\[[ xX]\]\s+|[-*]\s+)|\*\*[^*]+\*\*|`[^`]+`/.test(text);
}

export function parseRichNoteBlocks(text: string): RichNoteBlock[] {
  const lines = text.split(/\r?\n/);
  const blocks: RichNoteBlock[] = [];
  lines.forEach((raw, lineIndex) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const hMatch = /^#{1,3}\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      blocks.push({ kind: "heading", lineIndex, spans: parseSpans(hMatch[1]!) });
      return;
    }
    const cMatch = /^[-*]\s+\[([ xX])\]\s+(.+)$/.exec(trimmed);
    if (cMatch) {
      blocks.push({
        kind: "checklist",
        lineIndex,
        checked: cMatch[1]!.toLowerCase() === "x",
        spans: parseSpans(cMatch[2]!),
      });
      return;
    }
    const bMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (bMatch) {
      blocks.push({ kind: "bullet", lineIndex, spans: parseSpans(bMatch[1]!) });
      return;
    }
    blocks.push({ kind: "paragraph", lineIndex, spans: parseSpans(trimmed) });
  });
  return blocks;
}

export function toggleRichNoteChecklistLine(text: string, lineIndex: number): string {
  const lines = text.split(/\r?\n/);
  const line = lines[lineIndex];
  if (line === undefined) return text;
  if (/^(\s*[-*]\s+)\[ \](.*)$/.test(line)) {
    lines[lineIndex] = line.replace(/^(\s*[-*]\s+)\[ \](.*)$/, "$1[x]$2");
  } else if (/^(\s*[-*]\s+)\[[xX]\](.*)$/.test(line)) {
    lines[lineIndex] = line.replace(/^(\s*[-*]\s+)\[[xX]\](.*)$/, "$1[ ]$2");
  }
  return lines.join("\n");
}
