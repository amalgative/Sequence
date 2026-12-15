// ---------------------------------------------------------------------------
// Text encoding
// ---------------------------------------------------------------------------

/**
 * WinAnsi (CP1252) bytes for the characters this product actually emits which
 * are NOT at their Latin-1 code point. The 0x80–0x9F range is where CP1252 puts
 * its typographic set, and the plotter reaches for several of them: `fitText`
 * appends an ellipsis, and the title block joins with an en-dash.
 */
const WIN_ANSI: Record<string, number> = {
  "€": 0x80,
  "‚": 0x82,
  "ƒ": 0x83,
  "„": 0x84,
  "…": 0x85,
  "†": 0x86,
  "‡": 0x87,
  "ˆ": 0x88,
  "‰": 0x89,
  "Š": 0x8a,
  "‹": 0x8b,
  "Œ": 0x8c,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "˜": 0x98,
  "™": 0x99,
  "š": 0x9a,
  "›": 0x9b,
  "œ": 0x9c,
  "Ÿ": 0x9f,
};

/**
 * Characters with no WinAnsi byte but a near-identical one available.
 *
 * ⚠ Found by rendering a real PDF and looking at it: the Critical column emits
 * `●` (U+25CF), which has no WinAnsi byte, so every critical row printed a `?`
 * — a column of question marks down a contractual deliverable. WinAnsi's bullet
 * is visually the same mark, so substituting is faithful rather than lossy.
 *
 * Only characters the plotter actually emits belong here. A general
 * transliteration table would be a slow drift towards guessing.
 */
const SUBSTITUTE: Record<string, string> = {
  "●": "•",
  "◆": "•",
  "▪": "•",
  "→": "->",
  "≤": "<=",
  "≥": ">=",
};

/**
 * Glyphs drawn from **ZapfDingbats** rather than Helvetica, by its own built-in
 * encoding.
 *
 * ⚠⚠ `"✓"` used to live in `SUBSTITUTE` mapped to `"ü"`, commented "the closest
 * WinAnsi mark". It is not a mark at all: 0xFC is a check in ZapfDingbats and
 * u-with-diaeresis in Helvetica, which is the font the byte was being shown in.
 * `formatCell` renders a ticked `checkbox` cell as `✓`, so **every ticked row
 * printed `ü`** — a column of them down the grid strip, found by rasterising a
 * plot and looking at it rather than by reading the content stream.
 *
 * That is worse than the `?` this module argues for: a `?` is a bug report, and
 * `ü` looks like data nobody will question.
 *
 * ZapfDingbats is one of the standard 14, so this costs one font dictionary and
 * no embedding — the same bargain the oblique faces took.
 */
export const DINGBAT: Record<string, number> = {
  "✓": 0x33,
  "✔": 0x34,
};

/** A PDF literal string: WinAnsi bytes with `(`, `)` and `\` escaped. */
export function pdfString(text: string): string {
  let out = "";
  for (const ch of text) {
    // ⚠ Recurse only on an ACTUAL substitution. Testing `ch.length > 1` instead
    // looks equivalent and is not: iterating a string yields code points, so an
    // astral character like an emoji is a two-unit string and would recurse into
    // itself forever.
    const sub = SUBSTITUTE[ch];
    if (sub !== undefined) {
      out += pdfString(sub);
      continue;
    }
    const mapped = WIN_ANSI[ch];
    const code = mapped ?? ch.codePointAt(0) ?? 63;
    // Above 255 there is no WinAnsi byte. `?` is deliberate: a glyph that
    // silently disappears makes a plot look fine and read wrong.
    const byte = mapped !== undefined || code <= 255 ? code : 63;
    const c = String.fromCharCode(byte);
    if (c === "(" || c === ")" || c === "\\") out += "\\" + c;
    else out += c;
  }
  return out;
}

/** `(`, `)` and `\` escaped — the part of `pdfString` that is not encoding. */
export function escapeLiteral(bytes: string): string {
  let out = "";
  for (const c of bytes) out += c === "(" || c === ")" || c === "\\" ? "\\" + c : c;
  return out;
}

/**
 * A run of text is one font. Splitting on the dingbat set lets a single string
 * carry both — the checkbox column is a whole run on its own, but a bar label
 * someone typed a tick into is not.
 *
 * ⚠ Text with no dingbat in it comes back as ONE run, so the emitted content
 * stream is byte-for-byte what it was before this existed.
 */
export function textRuns(text: string): { text: string; dingbat: boolean; at: number }[] {
  const out: { text: string; dingbat: boolean; at: number }[] = [];
  let at = 0;
  for (const ch of text) {
    const dingbat = DINGBAT[ch] !== undefined;
    const last = out[out.length - 1];
    if (last && last.dingbat === dingbat) last.text += ch;
    else out.push({ text: ch, dingbat, at });
    // Advance in CHARACTERS: `estimateTextWidth` gives every glyph the same
    // width, so a run's offset is its character index. Measuring runs any other
    // way would disagree with the `fitText` that already trimmed this string.
    at += 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Numbers and colour
// ---------------------------------------------------------------------------

export function n(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
}

/** `#rrggbb` → PDF's 0–1 components. Unparseable colours fall back to black. */
export function rgb(color: string | undefined): [number, number, number] {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((color ?? "").trim());
  if (!m) return [0, 0, 0];
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
