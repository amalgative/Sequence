/**
 * Turning what a person typed into a prompt box into the value an action's
 * schema actually wants.
 *
 * ⚠⚠ **One coercion, two callers, because there were two and only one of them
 * coerced.** `CommandPalette` read the action's JSON Schema and did
 * `type === "number" ? Number(answer) : answer`; `MenuBar` passed the raw string
 * straight through. Every prompt in the menu bar happened to feed a
 * `z.string()` param — a search term, a column name, a date, a baseline name —
 * so nothing showed until §4.3's critical threshold became the first NUMERIC
 * one, and the item opened its prompt, took an answer and dispatched a string
 * to `z.number()`. Found by driving the real menu on 2026-08-20.
 *
 * ⚠ This repo has already written down where this class of bug lives: *"a
 * product that names the same family of capability two ways"*. Two surfaces
 * gathering the same parameters are the same family, so they get one function
 * rather than two agreeing implementations.
 */

/**
 * The slice of an action's JSON Schema that matters for gathering a value.
 *
 * ⚠ `type` may be an ARRAY. A `z.string().nullable()` param serialises as
 * `{"type": ["string", "null"]}`, and code that assumes a bare string reads
 * that as the literal type `"string,null"` — which is how the guard below first
 * reported a working parameter as ungatherable.
 */
export interface SchemaShape {
  properties?: Record<
    string,
    { type?: string | string[]; description?: string; default?: unknown }
  >;
  required?: string[];
}

/** Every type a parameter accepts, as a set, whichever form the schema used. */
export function typesOf(
  schema: SchemaShape | undefined,
  key: string,
): string[] {
  const t = schema?.properties?.[key]?.type;
  return t === undefined ? [] : Array.isArray(t) ? t : [t];
}

/**
 * The value for `key`, coerced to what the schema says that parameter is.
 *
 * ⚠⚠ **`NaN` is returned rather than refused, deliberately.** It is what
 * `Number("twelve")` gives, and every numeric param in this product is
 * `z.number()`, which REJECTS `NaN` — so a typo arrives as a dispatch error
 * naming the parameter, which is the message a person can act on. Substituting
 * a 0 here would dispatch a valid-looking call that quietly did the wrong thing,
 * and a threshold of 0 is a perfectly plausible answer that nobody asked for.
 *
 * ⚠ An unknown or absent type is passed through as the STRING. That is the old
 * behaviour, it is right for every `z.string()` param, and guessing at a type
 * the schema did not state is how a coercion starts corrupting values it was
 * never meant to touch.
 */
export function coerceParam(schema: SchemaShape | undefined, key: string, raw: string): unknown {
  const types = typesOf(schema, key);
  /**
   * ⚠⚠ **An empty answer to a NULLABLE parameter means null, not `""`.**
   * `Schedule ▸ Baselines ▸ Compare against…` offers "blank to clear", and
   * `schedule.setPrimaryBaseline` clears on `null` — blank was arriving as the
   * empty string, which the action looked up as a baseline NAME and refused
   * with `No baseline: `. A prompt that states an option and cannot deliver it
   * is worse than one that never offered it.
   *
   * ⚠ Only when the schema says `null` is allowed. For every other parameter an
   * empty string is a legitimate answer — an empty search term clears a filter —
   * and turning it into null would break those.
   */
  if (raw === "" && types.includes("null")) return null;
  if (types.includes("number") || types.includes("integer")) return Number(raw);
  if (types.includes("boolean")) {
    // ⚠ Only the words a person would actually type for "yes". Anything else is
    // false rather than truthy — `Boolean("false")` is `true`, which is the
    // trap this branch exists to avoid.
    return /^(true|yes|y|1|on)$/i.test(raw.trim());
  }
  return raw;
}

/**
 * Whether a prompt box can honestly gather this parameter at all.
 *
 * ⚠ Shared with the guard in the test beside this file, so "what the menu may
 * prompt for" is decided once. An array or an object is not something a single
 * text box can collect, and pretending otherwise dispatches a half-formed call.
 */
export function isGatherable(schema: SchemaShape | undefined, key: string): boolean {
  const types = typesOf(schema, key).filter((t) => t !== "null");
  return types.length === 0 || types.every((t) => ["string", "number", "integer", "boolean"].includes(t));
}
