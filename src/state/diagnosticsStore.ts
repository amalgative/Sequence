/**
 * Verbose diagnostics ring buffer (`spec.md` §18.2.1, Advanced ▸ Developer).
 *
 * Gated strictly by `settings.developer.verboseLogging` so nothing is recorded or
 * printed unless explicitly opted in. Kept in memory (capped at 200 entries) so
 * debug logs never bloat saved files or persistent config.
 */

import { useSettingsStore } from "./settingsStore";

export interface DiagnosticEntry {
  at: string;
  kind: "action" | "schedule";
  name: string;
  durationMs: number;
  ok: boolean;
  detail?: string;
}

const MAX_DIAGNOSTICS = 200;
const entries: DiagnosticEntry[] = [];

/** Record an event when `developer.verboseLogging` is enabled. */
export function recordDiagnostic(entry: Omit<DiagnosticEntry, "at">): void {
  if (!useSettingsStore.getState().settings.developer.verboseLogging) return;
  entries.push({ at: new Date().toISOString(), ...entry });
  if (entries.length > MAX_DIAGNOSTICS) {
    entries.splice(0, entries.length - MAX_DIAGNOSTICS);
  }
  console.debug(
    `[Sequence:${entry.kind}]`,
    entry.name,
    `${entry.durationMs}ms`,
    entry.ok ? "ok" : entry.detail ?? "error",
  );
}

/** Return a snapshot of recorded diagnostic entries, oldest to newest. */
export function getDiagnostics(): DiagnosticEntry[] {
  return [...entries];
}

/** Clear recorded diagnostics and return how many entries were dropped. */
export function clearDiagnostics(): number {
  const count = entries.length;
  entries.length = 0;
  return count;
}
