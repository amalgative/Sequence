import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import type { PdfjsLike } from "./pdfPages";

/**
 * ⚠⚠ **THE ONE MODULE THAT MAY IMPORT `pdfjs-dist`, AND IT MUST ONLY EVER BE IMPORTED DYNAMICALLY**
 * — `await import("../io/pdfjsLoader")`. Vite gives a dynamically imported module its own chunk; a
 * single static import anywhere folds pdf.js back into the main bundle with no error and no test
 * failure. `pdfjsLoader.test.ts` fails if anything imports it statically. (Draft's rule and
 * measurement: pdf.js main +10% gzip, the worker +37.8% — on every launch, for everyone.)
 *
 * ⚠ The WORKER is loaded by URL (`?url`), the way Vite emits it as its own asset, and pdf.js spawns
 * it from that URL. Tauri's CSP is `null` (`src-tauri/tauri.conf.json`), so a same-origin worker is
 * allowed on the desktop; the web build serves it from the same origin too.
 *
 * ⚠ The LEGACY build, as in Draft: it runs outside a browser as well, which is what lets the tests
 * drive `pdfPages.ts` with the same pdf.js the app ships.
 */
export async function loadPdfjs(): Promise<PdfjsLike> {
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs as unknown as PdfjsLike;
}
