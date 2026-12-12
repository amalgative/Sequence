/**
 * How large an export actually is, in the unit the panel claims to be using.
 *
 * ⚠⚠ **`"…".length` IS NOT A BYTE COUNT AND THE LABEL BESIDE IT SAYS "bytes".**
 * A JavaScript string is measured in UTF-16 code units, so every character
 * outside ASCII is undercounted — one byte reported for the two or three the
 * file will carry. Found by DRIVING the desktop build on 2026-08-31: the
 * Schedule XML panel offered *"4,181 bytes"* and the file the chooser then wrote
 * was **4,185**. The difference was exactly the two em-dashes in the demo
 * schedule's name, at two extra bytes each.
 *
 * ⚠ **The default document reproduces it**, which is what makes it worth a
 * module rather than an inline fix: `demoSheet()` is named *"Ground floor —
 * worked example"*, so the very first export anybody performs shows a number
 * that disagrees with the file they receive. Any accented task name, `£`, `€` or
 * a pasted non-breaking space does the same.
 *
 * ⚠⚠ **NO ROUND TRIP CAN SEE THIS.** The count is never written, never re-read
 * and never compared against anything — it is display-only, so export/import
 * fidelity tests pass in both states. Only reading the artefact beside the
 * screen catches it, and that is why the check lives here as a pure function
 * with its own test rather than inside a React component nothing renders in a
 * test.
 *
 * ⚠ Binary artefacts were always right — a workbook arrives base64 and is
 * measured after decoding. The defect is confined to the TEXT branch, so this
 * keeps both and makes the asymmetry explicit instead of incidental.
 */

/**
 * The two shapes an export payload arrives in.
 *
 * ⚠ Structural rather than an import of `Saveable`, which lives in `ui/App.tsx`
 * beside React. Naming the two fields is the whole contract, and depending on a
 * component module would drag the UI into a test that wants none of it.
 */
export interface ArtifactPayload {
  /** Text formats — CSV, ICS, Schedule XML. */
  text?: string;
  /** Binary formats — a workbook is bytes, and JSON is not. */
  base64?: string;
}

/**
 * How many bytes this payload becomes on disk.
 *
 * ⚠ `atob(b64).length` is deliberately the same arithmetic the writer's own
 * `fromBase64` produces — it builds a `Uint8Array` of exactly that length — so
 * the binary branch is unchanged in value as well as in intent.
 *
 * ⚠⚠ **`TextEncoder` is what the file system will see.** The save path hands
 * the string to the platform, which encodes UTF-8; measuring the same way is
 * the only thing that makes the label true.
 */
export function artifactByteLength(value: ArtifactPayload): number {
  if (value.base64 !== undefined) return atob(value.base64).length;
  return new TextEncoder().encode(value.text ?? "").length;
}
