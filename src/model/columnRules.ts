/**
 * §2.2's column validation, as an AUTHORING surface — `spec.md` §2.2.
 *
 * *"Validation may be set per column: required, unique, range, regex, or
 * 'restrict to list values'."*
 *
 * ⚠⚠ **Three of those six could not be authored by clicking anything.** `min`,
 * `max` and `pattern` need a typed value, a `ContextMenu` takes none, and this
 * product had no dialog primitive — so they were reachable through
 * `column.setValidation` and nowhere else, which is to say by an agent and not
 * by the person whose column it is. `coerce.ts` has enforced all six since
 * 2026-08-14.
 *
 * ⚠ **Pure, and separate from the dialog that renders it, for this repo's usual
 * reason** — `fileDialogModel.ts` beside `FileChooser.tsx`, `convertTypeProposalModel.ts`
 * beside `ConvertTypeProposal.tsx`. There is no React test harness here, so
 * logic left inside a component is logic no test can reach.
 *
 * ⚠ **And it is `model/`, not `ui/`, because the ACTION uses it too.** A rule
 * refused in the dialog and accepted from `column.setValidation` would be a
 * limit on the person and not on the data. Both call `checkColumnRules`.
 */

import type { ColumnValidation } from "./column";

export interface AecValidationPreset {
  readonly id: string;
  readonly label: string;
  readonly patch: Partial<ColumnRulesForm>;
}

/** Ready-made AEC data validation rules for BIM & 5D estimating columns. */
export const AEC_VALIDATION_PRESETS: readonly AecValidationPreset[] = [
  { id: "none", label: "— Choose AEC preset —", patch: {} },
  {
    id: "nonNegativeQty",
    label: "Non-negative quantity (>= 0)",
    patch: { min: "0", max: "", pattern: "" },
  },
  {
    id: "percent0to100",
    label: "Percentage (0 to 100)",
    patch: { min: "0", max: "100", pattern: "" },
  },
  {
    id: "fireRating",
    label: "Fire rating (20M / 45M / 60M / 90M / 1HR–4HR)",
    patch: {
      min: "",
      max: "",
      pattern: "^(0|20|30|45|60|90|120|180|240)\\s*(M|MIN)?$|^[1-4](\\.5)?\\s*H(R|OUR)?$",
    },
  },
  {
    id: "csiCode",
    label: "CSI MasterFormat code (XX XX XX)",
    patch: { min: "", max: "", pattern: "^\\d{2}\\s?\\d{2}\\s?\\d{2}(\\.\\d{2})?$" },
  },
  {
    id: "uniformat",
    label: "UNIFORMAT II assembly code",
    patch: { min: "", max: "", pattern: "^[A-G]\\d{2}(\\d{2})?$" },
  },
  {
    id: "finishTag",
    label: "Finish / hardware tag (e.g. PT-1, ACT-2, HW-04)",
    patch: { min: "", max: "", pattern: "^[A-Z]{2,5}-\\d{1,3}[A-Z]?$" },
  },
];

/**
 * The dialog's fields, as strings — which is what an `<input>` holds.
 *
 * ⚠ Strings and not `number | undefined`, deliberately. "Empty" and "zero" are
 * different intentions and a number field cannot hold both: a `min` of 0 is a
 * real rule (nothing negative) and an empty box means "no minimum". Parsing at
 * the edge keeps that distinction instead of losing it on the way in.
 */
export interface ColumnRulesForm {
  required: boolean;
  unique: boolean;
  restrictToListValues: boolean;
  min: string;
  max: string;
  pattern: string;
  /**
   * §2.1's list of values, as the author typed it — one per line.
   *
   * ⚠⚠ **Raw text, parsed at the edge like `min`/`max`/`pattern`.** The same
   * reasoning: the dialog must be able to hold a half-typed list without the
   * model deciding what it means yet.
   *
   * ⚠ Lives on the RULES form although it is stored in `options`, not
   * `validation`, because this is where the author is when they tick "restrict
   * to list values" — and that flag spent its whole life next to a list nobody
   * could write.
   */
  values: string;
}

/** One per line, trimmed, blanks dropped. The inverse of `valuesText`. */
export function parseValues(raw: string): string[] {
  return raw.split("\n").map((v) => v.trim()).filter((v) => v !== "");
}

/** The stored list as editable text. */
export function valuesText(values: unknown): string {
  return Array.isArray(values) ? values.map(String).join("\n") : "";
}

/** What the dialog opens with: the column's current rules, as editable text. */
export function formFromValidation(
  v: ColumnValidation | undefined,
  values?: unknown,
): ColumnRulesForm {
  return {
    values: valuesText(values),
    required: v?.required ?? false,
    unique: v?.unique ?? false,
    restrictToListValues: v?.restrictToListValues ?? false,
    // ⚠ `?? ""`, never `|| ""` — a `min` of 0 is a rule somebody set and `||`
    // would render it as an empty box, so opening the dialog and pressing OK
    // would silently delete it.
    min: v?.min === undefined ? "" : String(v.min),
    max: v?.max === undefined ? "" : String(v.max),
    pattern: v?.pattern ?? "",
  };
}

/**
 * Everything wrong with a set of rules, said in the words the author needs.
 *
 * ⚠⚠ **`min > max` is refused, and the ACTION did not refuse it.** A column with
 * a minimum above its maximum rejects every value that will ever be typed into
 * it, and `validate()` gives no reason beyond "out of range" — the author sees a
 * column that will not accept anything and no hint as to why. When the dangerous
 * failure is silence, make noise.
 *
 * ⚠ A broken regex is refused here as well as in the action. `validate()`
 * catches a bad pattern at CHECKING time and returns null — right there, because
 * it is a config bug and not the typist's problem — which at AUTHORING time
 * would mean storing a rule that is never once enforced.
 */
export function checkColumnRules(v: ColumnValidation): string | null {
  if (typeof v.pattern === "string" && v.pattern !== "") {
    try {
      new RegExp(v.pattern);
    } catch {
      return `Not a valid regular expression: ${v.pattern}`;
    }
  }
  if (typeof v.min === "number" && typeof v.max === "number" && v.min > v.max) {
    return `A minimum of ${v.min} is above the maximum of ${v.max}, so the column would reject every value.`;
  }
  return null;
}

/**
 * The form as parameters for `column.setValidation` — or the reason it is not.
 *
 * ⚠⚠ **A blank box becomes `null`, not `undefined`.** The action MERGES onto
 * what is there, so `undefined` means "leave this rule alone" — which is right
 * for an agent changing one rule and wrong for a dialog, where the boxes show
 * everything and clearing one is how you remove it. Without a null there is no
 * way to drop a single rule at all: `clear: true` drops all six.
 */
export function rulesParams(
  form: ColumnRulesForm,
): { ok: true; params: Record<string, unknown> } | { ok: false; error: string } {
  const num = (raw: string, label: string): number | null | { error: string } => {
    const t = raw.trim();
    if (t === "") return null;
    const n = Number(t);
    // ⚠ `Number("")` is 0 and `Number(" ")` is 0, which is why the blank is
    // taken first. NaN and Infinity are both refused: an infinite bound is a
    // rule that says nothing and a NaN one rejects everything.
    if (!Number.isFinite(n)) return { error: `${label} must be a number — "${raw}" is not.` };
    return n;
  };

  const min = num(form.min, "Minimum");
  if (min !== null && typeof min === "object") return { ok: false, error: min.error };
  const max = num(form.max, "Maximum");
  if (max !== null && typeof max === "object") return { ok: false, error: max.error };

  const pattern = form.pattern.trim() === "" ? null : form.pattern;

  const problem = checkColumnRules({
    ...(min !== null ? { min } : {}),
    ...(max !== null ? { max } : {}),
    ...(pattern !== null ? { pattern } : {}),
  });
  if (problem) return { ok: false, error: problem };

  return {
    ok: true,
    params: {
      required: form.required,
      unique: form.unique,
      restrictToListValues: form.restrictToListValues,
      min,
      max,
      pattern,
    },
  };
}
