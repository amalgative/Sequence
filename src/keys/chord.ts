/**
 * Chords — the physical half of `keymap.md`, ROADMAP 2.9, `plan.md` D4.
 *
 * `keymap.md` open item 1: "Bindings must be data, not code… Until it exists
 * this file is a specification and nothing more." This module is the first half
 * of making it true: turning a written chord like `Ctrl/Cmd + Shift + ]` and a
 * live `KeyboardEvent` into the *same* canonical string, so a binding table can
 * be data that a lookup matches rather than an `if` chain someone has to keep
 * in step with a document.
 *
 * Pure — no DOM beyond the shape of the event object, so the whole matching
 * layer is testable without a browser.
 *
 * ## The canonical form
 *
 * `mod+shift+bracketright`, lower case, modifiers in a fixed order, one `+`
 * between parts. Fixed order is what makes `Shift+Mod+K` and `Mod+Shift+K` the
 * same binding rather than two entries that shadow each other depending on how
 * the author happened to type them.
 *
 * ⚠ **`mod` is a real token, not a synonym for ctrl.** `keymap.md` writes every
 * file and edit chord as `Ctrl`/`Cmd`, meaning Cmd on macOS and Ctrl elsewhere.
 * Resolving that at *match* time rather than at authoring time means one shipped
 * table serves both platforms, and a user's `keybindings.json` written on a Mac
 * still means the right thing on Linux. `ctrl` remains available as a literal
 * for the rare binding that means Ctrl on macOS too.
 */

/** Whether `mod` means Cmd. Passed in rather than read, so tests can be honest. */
export interface Platform {
  mac: boolean;
}

export function detectPlatform(): Platform {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  // `navigator.platform` is deprecated but is the one thing still present and
  // accurate in every webview this ships in, including Tauri's.
  const s = `${nav?.platform ?? ""} ${nav?.userAgent ?? ""}`;
  return { mac: /Mac|iPhone|iPad/.test(s) };
}

/** Modifier order is fixed. See the note above — this is why chords compare. */
const MODIFIER_ORDER = ["mod", "ctrl", "alt", "shift"] as const;

/**
 * Written names for keys that are not a single character.
 *
 * Both directions of aliasing live here: what `keymap.md` writes (`↑`, `PgUp`,
 * `Esc`) and what a `KeyboardEvent` reports (`ArrowUp`, `PageUp`, `Escape`).
 */
const KEY_ALIASES: Record<string, string> = {
  // Arrows — the document writes glyphs, the event writes words.
  "↑": "up",
  "↓": "down",
  "←": "left",
  "→": "right",
  arrowup: "up",
  arrowdown: "down",
  arrowleft: "left",
  arrowright: "right",
  // Named keys.
  escape: "esc",
  " ": "space",
  spacebar: "space",
  pageup: "pgup",
  pagedown: "pgdn",
  del: "delete",
  return: "enter",
  // Punctuation, written as the character and reported by `code` as a word.
  bracketleft: "[",
  bracketright: "]",
  equal: "=",
  minus: "-",
  comma: ",",
  period: ".",
  slash: "/",
  semicolon: ";",
  quote: "'",
  backquote: "`",
  backslash: "\\",
};

/**
 * `code` values whose *physical* key we want regardless of Shift.
 *
 * ⚠ **This is the subtle one.** `keymap.md` binds insert-row-above to
 * `Ctrl/Cmd+Shift+=`, and with Shift held a US keyboard reports `e.key === "+"`,
 * not `"="`. Matching on `e.key` would make that binding unpressable, and the
 * same goes for `Cmd+Shift+[` (reported as `{`). For digits and punctuation the
 * physical key is what the binding names, so `e.code` wins.
 *
 * ⚠ **Letters deliberately do NOT use `code`.** `e.code` for a letter is a US
 * physical position (`KeyZ`), so on AZERTY or Dvorak `Mod+Z` would fire from
 * whichever key sits where a US `Z` is — not the key labelled Z that the user
 * read in the menu. For letters the produced character is the honest answer.
 */
function physicalKey(code: string): string | null {
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return code.slice(6);
  const named = KEY_ALIASES[code.toLowerCase()];
  return named ?? null;
}

/**
 * The letter under an Option-modified key on macOS, when the event reports the CHARACTER Option made.
 *
 * ⚠ On a Mac, Option types a different character — Option+F is "ƒ", Option+M is "µ" — and the
 * browser reports that in `e.key` even with Cmd held. So `Cmd+Option+F` (Find and replace on a Mac)
 * would arrive as `mod+alt+ƒ` and match nothing. Only then is the physical key read: a plain letter
 * in `e.key` is still the honest answer, for the layout reason `physicalKey` gives.
 */
function optionLetter(e: ChordEvent, platform: Platform): string | null {
  if (!platform.mac || !e.altKey || !e.code || !/^Key[A-Z]$/.test(e.code)) return null;
  return /^[a-z]$/i.test(e.key) ? null : e.code.slice(3).toLowerCase();
}

/** One key name, normalised. Accepts what a document writes or an event reports. */
export function normalizeKey(key: string): string {
  const lower = key.toLowerCase();
  return KEY_ALIASES[lower] ?? KEY_ALIASES[key] ?? lower;
}

/**
 * Parse a written chord into canonical form.
 *
 * Accepts the spellings `keymap.md` uses — `Ctrl/Cmd + Shift + ]`, `Alt+Shift+→`,
 * `Cmd+K` — and returns `mod+shift+]`, `alt+shift+right`, `mod+k`.
 *
 * Returns `null` for a chord with no key, which is how a malformed line in a
 * user's `keybindings.json` gets reported rather than silently binding nothing.
 */
export function parseChord(written: string): string | null {
  const parts = written
    // `Ctrl/Cmd` is one token meaning `mod`. Splitting on `/` first would turn
    // it into a chord named "ctrl" plus a key named "cmd".
    .replace(/ctrl\s*\/\s*cmd|cmd\s*\/\s*ctrl/gi, "mod")
    .split("+")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) return null;

  const mods = new Set<string>();
  let key: string | null = null;
  for (const raw of parts) {
    const p = raw.toLowerCase();
    if (p === "mod" || p === "cmd" || p === "meta" || p === "command") {
      mods.add("mod");
    } else if (p === "ctrl" || p === "control") {
      mods.add("ctrl");
    } else if (p === "alt" || p === "option" || p === "opt") {
      mods.add("alt");
    } else if (p === "shift") {
      mods.add("shift");
    } else {
      // Last non-modifier wins, so a typo like `Ctrl+K+L` resolves rather than
      // half-binding. Two keys in one chord is not a thing this supports.
      key = normalizeKey(raw);
    }
  }
  if (!key) return null;
  return [...MODIFIER_ORDER.filter((m) => mods.has(m)), key].join("+");
}

/** The event shape this needs — a subset, so tests need no DOM. */
export interface ChordEvent {
  key: string;
  code?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

/**
 * The canonical chord a keystroke produces.
 *
 * ⚠ **A bare modifier is not a chord.** Holding Shift fires a keydown whose key
 * IS "Shift"; returning `shift+shift` for it would let a `when`-less binding
 * fire on every modifier press.
 */
export function chordFromEvent(e: ChordEvent, platform: Platform): string | null {
  const raw = e.key;
  if (raw === "Shift" || raw === "Control" || raw === "Alt" || raw === "Meta") return null;

  const key = (e.code && physicalKey(e.code)) || optionLetter(e, platform) || normalizeKey(raw);

  const mods = new Set<string>();
  // On macOS `mod` is Cmd and a literal `ctrl` binding still means Ctrl; off
  // macOS Ctrl serves both, so a Ctrl press satisfies `mod` and `ctrl` alike.
  // Reporting both would make `ctrl+k` and `mod+k` collide on Linux, so `mod`
  // is the one emitted and a literal-ctrl binding is resolved by the registry.
  if (platform.mac ? e.metaKey : e.ctrlKey) mods.add("mod");
  if (platform.mac && e.ctrlKey) mods.add("ctrl");
  if (e.altKey) mods.add("alt");
  if (e.shiftKey) mods.add("shift");

  return [...MODIFIER_ORDER.filter((m) => mods.has(m)), key].join("+");
}

/**
 * How a chord should be shown to a person — `⌘⇧]` on macOS, `Ctrl+Shift+]`
 * elsewhere. The menu bar and any shortcut list read from the same registry the
 * matcher does, so what is printed cannot drift from what fires.
 */
export function formatChord(chord: string, platform: Platform): string {
  const parts = chord.split("+");
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  const label = DISPLAY_KEYS[key] ?? (key.length === 1 ? key.toUpperCase() : titleCase(key));

  if (platform.mac) {
    // macOS convention: symbols, no separators, in Apple's own fixed order —
    // which is not the same order as the canonical chord.
    return (
      (mods.has("ctrl") ? "⌃" : "") +
      (mods.has("alt") ? "⌥" : "") +
      (mods.has("shift") ? "⇧" : "") +
      (mods.has("mod") ? "⌘" : "") +
      label
    );
  }
  const out: string[] = [];
  if (mods.has("mod") || mods.has("ctrl")) out.push("Ctrl");
  if (mods.has("alt")) out.push("Alt");
  if (mods.has("shift")) out.push("Shift");
  out.push(label);
  return out.join("+");
}

const DISPLAY_KEYS: Record<string, string> = {
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  esc: "Esc",
  enter: "Enter",
  space: "Space",
  tab: "Tab",
  delete: "Delete",
  backspace: "Backspace",
  pgup: "PgUp",
  pgdn: "PgDn",
  home: "Home",
  end: "End",
};

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
