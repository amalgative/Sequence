/**
 * The React half of `../specRef` — see that file for why this is gated at all,
 * and why the predicate lives at the top level rather than here.
 */

import { specRef } from "../specRef";

export { showSpecRefs, specRef } from "../specRef";

/**
 * A clause reference in JSX. `<SpecRef>§4.9</SpecRef>` renders ` (§4.9)`, or
 * nothing; `style="dot"` gives the ` · §4.9` suffix the section titles use.
 *
 * ⚠ Dimmed, because it is an aside in a heading rather than part of the name.
 * Where the reference sits mid-sentence, call `specRef()` directly instead —
 * a `<span>` inside a paragraph would break the text flow for no gain.
 */
export function SpecRef({
  children,
  style = "paren",
}: {
  children: string;
  style?: "paren" | "dot";
}) {
  const text = specRef(children, style);
  return text ? <span style={{ opacity: 0.6 }}>{text}</span> : null;
}
