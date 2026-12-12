import type { FidelityReport } from "../io/fidelity";

/**
 * What every importer returns, and the only test `ActionResult` needs to route it.
 *
 * ⚠ Pure and in its own module rather than inside `App.tsx`: a component module
 * that also exports helpers trips Vite's fast refresh, and nothing in this suite
 * mounts a component, so a predicate living there could only be tested by driving.
 *
 * ⚠⚠ `direction === "import"` is the load-bearing term. An EXPORT carries a report
 * too — under `fidelity`, beside a file — and already has its own renderer with a
 * Save button. Matching one here would show an export's losses with no way to save
 * the file they describe.
 */
export type ImportResultValue = { summary: string; report: FidelityReport };

export function isImportResult(v: unknown): v is ImportResultValue {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  const rep = r.report as Record<string, unknown> | undefined;
  return (
    typeof r.summary === "string" &&
    typeof rep === "object" &&
    rep !== null &&
    rep.direction === "import" &&
    Array.isArray(rep.entries) &&
    Array.isArray(rep.failures)
  );
}
