/**
 * The settings surface's type scale — `spec.md` §18.2.
 *
 * ⚠⚠ **ONE COPY, because there were three and they agreed by luck.**
 * `SettingsPanel`, `ProfilesSettings` and `ShortcutsSettings` each declared
 * their own `label` at 12px and `hint` at 11px. Three private constants that
 * happen to match are not a scale; they are three chances to diverge, and
 * `ShortcutsSettings` had already gone to 10px in two places.
 *
 * ⚠⚠ **The flat scale was a SYMPTOM OF THE CONTAINER, which is why fixing it
 * had to wait.** Settings was a rail panel until 2026-08-30 — a two-level tree,
 * a search box, a group rail and a section strip inside a ~260px column, where
 * 48 of 54 text elements were 11px because nothing else fits. It is a modal now
 * (820px), so the sizes can say what each line is FOR:
 *
 *   `heading` 12px caps  — which section you are in
 *   `label`   13px       — the thing's name, matching the shell's own base
 *   `hint`    12px       — what it does
 *   `meta`    11px       — scope, provenance, and the controls that act on them
 *
 * ⚠ `meta` stays at 11px deliberately. A scale needs a bottom as much as a top,
 * and making every line bigger is the same mistake as making every line small.
 *
 * ✅ **Contrast was measured and is NOT a problem here** — worst pair 6.76:1,
 * nothing below AA. Do not "fix" it. A finding has to be priced before it is
 * believed, and this repo has already lost a ruling to skipping that step.
 *
 * ⛔ **`licensing/ui/LicensePanel` is NOT in this set and must not be added.**
 * General ▸ Licence renders it, it is VENDORED from `amalgative-support`, and
 * its header says so: fix it there and re-sync, or the next `sync.mjs --check`
 * goes red on our own edit. Its type is deliberately left alone.
 */

export const heading: React.CSSProperties = {
  fontSize: 12,
  color: "var(--text-dim)",
  textTransform: "uppercase",
  letterSpacing: 0.6,
};

export const label: React.CSSProperties = { fontSize: 13, color: "var(--text)" };

export const hint: React.CSSProperties = {
  fontSize: 12,
  color: "var(--text-dim)",
  lineHeight: 1.5,
};

export const meta: React.CSSProperties = {
  fontSize: 11,
  color: "var(--text-dim)",
  lineHeight: 1.45,
};

/** A small control sitting on a `meta` line — Reset, Apply, Set as standard. */
export const metaBtn: React.CSSProperties = { font: "inherit", fontSize: 11, cursor: "pointer" };
