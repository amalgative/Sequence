import type { SqlJsStatic } from "sql.js";

/**
 * sqlite in the browser — loaded on first use, once.
 *
 * ⚠ LAZY, because it is ~650 KB of WebAssembly that only a Save or an Open needs. A person reading
 * a schedule somebody shared never pays for it, and the desktop never loads it at all: its file
 * goes through Rust.
 * ⚠ The browser build of sql.js is chosen by its package `exports`, and it looks for its OWN wasm
 * (`sql-wasm-browser.wasm`) — importing the other one by URL loads a module compiled for a
 * different JavaScript glue, which fails at instantiation rather than at the import.
 */
let loading: Promise<SqlJsStatic> | null = null;

export function loadSqlite(): Promise<SqlJsStatic> {
  loading ??= (async () => {
    const [{ default: initSqlJs }, { default: wasmUrl }] = await Promise.all([
      import("sql.js"),
      import("sql.js/dist/sql-wasm-browser.wasm?url"),
    ]);
    return await initSqlJs({ locateFile: () => wasmUrl });
  })();
  // ⚠ A failed load (offline, blocked) must not be cached forever — the next Save tries again.
  loading.catch(() => (loading = null));
  return loading;
}
