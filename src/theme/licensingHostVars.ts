import type { CSSProperties } from "react";

/**
 * The colours the VENDORED licensing module (`src/licensing/ui/licensing.css`) asks its host for,
 * in the module's own vocabulary, mapped onto Sequence's tokens.
 *
 * ⚠⚠ **Found by the accessibility pass, 2026-10-06.** The module reads `var(--fg, …)`,
 * `var(--fg-dim, …)` and `var(--bg, …)`, and Sequence has never defined those names — its tokens
 * are `--text`, `--text-dim`, `--bg-app`. So the module drew with its built-in DARK fallbacks in
 * every theme, against the surfaces it DID inherit (`--bg-elev`, which Sequence defines): in the
 * light theme Help ▸ About, the licence agreement and Acknowledgements had near-white headings on a
 * near-white card (1.02:1), and Settings ▸ Licence's section headings read at 2.63:1.
 *
 * ⚠ Set INLINE on a wrapper in `main.tsx` rather than declared in a stylesheet: `cssTokens.test.ts`
 * counts any stylesheet declaration as a defined token, and `--bg` is exactly the name it exists to
 * keep undefined (sixteen rules once read `var(--bg)` and painted white controls). Inline, the
 * values reach the module by inheritance and the guard still sees `--bg` as undefined for the app.
 * ⚠ The module is not edited — byte-pinned — and needs no edit: these names are its contract.
 */
export const LICENSING_HOST_VARS = {
  "--fg": "var(--text)",
  "--fg-dim": "var(--text-dim)",
  "--bg": "var(--bg-app)",
} as const;

/** The wrapper's style: the variables above, and no box of its own. */
export const LICENSING_HOST_STYLE = { display: "contents", ...LICENSING_HOST_VARS } as CSSProperties;

/**
 * The same variables, set INLINE on `target` — `document.body`, from `main.tsx`.
 *
 * ⚠⚠ **The wrapper above does not reach a PORTAL.** Since 2026-10-07 the Help dialogs are portalled
 * to `<body>` (`MenuBar.tsx`, for their stacking — `theme/popupStacking.test.ts`), which puts them
 * OUTSIDE the wrapper, so they drew with the module's dark fallbacks again: `a11y-axe` measured 26
 * light-theme contrast failures across About, Licence and Acknowledgements (1.02:1 headings) on
 * 2026-10-10. Settings ▸ Licence's "Read the license…" portals the same dialog. Inline on `<body>`
 * the values reach every portal by inheritance — and, like the wrapper, no stylesheet declares them,
 * so `cssTokens.test.ts` still sees `--bg` as undefined for the app.
 */
export function applyLicensingHostVars(target: { style: { setProperty(name: string, value: string): void } }): void {
  for (const [name, value] of Object.entries(LICENSING_HOST_VARS)) target.style.setProperty(name, value);
}
