import type { Database, SqlJsStatic } from "sql.js";
import { AMSQ_SCHEMA_VERSION } from "./amsq";

/**
 * The `.amsq` sqlite container, read and written IN THE BROWSER — a port of `amsq_write` and
 * `amsq_read` in `src-tauri/src/commands/mod.rs`.
 *
 * ⛔⛔ **Owner's ruling, 2026-09-23** (`WEB_PARITY.md` question 1, option B): the web learns the
 * desktop's file rather than the desktop learning the web's. Until this, the web wrote a JSON
 * container, the two could not exchange a schedule in either direction, and a web save
 * permanently dropped history beyond the 5000 entries a read hands back.
 *
 * ⚠⚠ **THE RUST IS THE REFERENCE, AND THIS MUST READ AND WRITE WHAT IT DOES — NOT SOMETHING
 * EQUIVALENT.** Same tables, same columns, same JSON-in-TEXT encoding, same append-only history
 * and upserted comments. Two fixtures hold the pair together: one written by Rust and read here
 * (`amsqSqlite.test.ts`), one written here and read by Rust (`cargo test`). A change to either
 * side that the other has not learned fails one of them.
 *
 * ⚠ `sql.js` is passed IN rather than imported: this layer may not load a wasm file, and a test
 * in Node loads it from `node_modules` while the browser fetches it from the bundle.
 */

/** How many history entries a read hands back. ⚠ Matches Rust's `HISTORY_READ_LIMIT`. */
export const HISTORY_READ_LIMIT = 5000;

/**
 * The tables, as Rust's `ensure_amsq_schema` creates them.
 * ⚠ Without Rust's `PRAGMA journal_mode = WAL`: an in-memory database has no journal to choose,
 * and the desktop sets WAL again on its next write.
 */
const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS document (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS sheet_column (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sheet_row (
    id TEXT PRIMARY KEY, ord INTEGER NOT NULL, parent_id TEXT, order_key TEXT, cells TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sheet_row_parent ON sheet_row(parent_id);
  CREATE TABLE IF NOT EXISTS sheet_history (id TEXT PRIMARY KEY, at INTEGER NOT NULL, row_id TEXT NOT NULL, entry TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS sheet_history_row ON sheet_history(row_id);
  CREATE INDEX IF NOT EXISTS sheet_history_at ON sheet_history(at);
  CREATE TABLE IF NOT EXISTS sheet_comment (id TEXT PRIMARY KEY, at INTEGER NOT NULL, row_id TEXT, comment TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS sheet_comment_row ON sheet_comment(row_id);
`;

const SQLITE_MAGIC = "SQLite format 3\0";

/** Does this look like a sqlite file? Decided by its header, as the web's open has always done. */
export function isSqlite(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  for (let i = 0; i < 16; i++) if (bytes[i] !== SQLITE_MAGIC.charCodeAt(i)) return false;
  return true;
}

/**
 * Open a file's bytes, on a copy — sql.js takes ownership of what it is given.
 *
 * ⚠ A desktop file is in WAL mode (Rust sets it on every write). That was expected to need its
 * header patched before an in-memory open, and MEASURED NOT TO: with the patch removed the
 * desktop-written fixture, whose header says WAL, still reads. `amsqSqlite.test.ts` asserts the
 * fixture IS WAL, so that stays proven rather than assumed.
 */
function openBytes(SQL: SqlJsStatic, bytes: Uint8Array): Database {
  return new SQL.Database(new Uint8Array(bytes));
}

function one<T>(db: Database, sql: string, params: (string | number | null)[] = []): T | undefined {
  const st = db.prepare(sql);
  try {
    st.bind(params);
    return st.step() ? (st.get()[0] as T) : undefined;
  } finally {
    st.free();
  }
}

function all(db: Database, sql: string, params: (string | number | null)[] = []): unknown[][] {
  const st = db.prepare(sql);
  const out: unknown[][] = [];
  try {
    st.bind(params);
    while (st.step()) out.push(st.get());
  } finally {
    st.free();
  }
  return out;
}

const hasTable = (db: Database, name: string) =>
  one(db, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [name]) !== undefined;
const hasOrderKey = (db: Database) =>
  one(db, "SELECT 1 FROM pragma_table_info('sheet_row') WHERE name = 'order_key'") !== undefined;

/** Rust's `ensure_amsq_schema`, including the `order_key` migration for a schema-1 file. */
function ensureSchema(db: Database): void {
  db.exec(SCHEMA_SQL);
  if (!hasOrderKey(db)) db.run("ALTER TABLE sheet_row ADD COLUMN order_key TEXT");
  if ((one<number>(db, "SELECT COUNT(*) FROM schema_version") ?? 0) === 0) {
    db.run("INSERT INTO schema_version (version) VALUES (?)", [AMSQ_SCHEMA_VERSION]);
  }
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
/** serde_json's `as_i64`: an integer, or nothing. */
const int = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) ? v : 0);

/**
 * Write a whole document — Rust's `amsq_write`.
 *
 * ⚠⚠ **`base` is the file being saved OVER, and passing it is not optional in spirit.** History is
 * APPENDED and comments UPSERTED, never rewritten, because the app holds a bounded slice of each —
 * so the older history and the comments a narrowed reader cannot see live only in the file. Saving
 * with no base writes a new file holding what the app holds, which is right for a first save and
 * data loss for any other. The desktop gets this for free by writing into the file on disk.
 */
export function writeAmsqSqlite(SQL: SqlJsStatic, docJson: string, base?: Uint8Array | null): Uint8Array {
  const doc = JSON.parse(docJson) as Record<string, unknown>;
  const sheet = doc.sheet as Record<string, unknown> | undefined;
  if (!sheet || typeof sheet !== "object") throw new Error("document has no sheet");

  const db = base ? openBytes(SQL, base) : new SQL.Database();
  try {
    ensureSchema(db);
    db.run("BEGIN");
    db.run("DELETE FROM sheet_row");
    db.run("DELETE FROM sheet_column");
    db.run("DELETE FROM document");
    // ⚠ Restated on every save — a file states the schema it was last written in (Rust's note).
    db.run("DELETE FROM schema_version");
    db.run("INSERT INTO schema_version (version) VALUES (?)", [AMSQ_SCHEMA_VERSION]);

    const { rows, columns, ...meta } = sheet;
    const put = (key: string, value: unknown) =>
      db.run("INSERT INTO document (key, value) VALUES (?, ?)", [key, JSON.stringify(value)]);
    put("schemaVersion", doc.schemaVersion ?? AMSQ_SCHEMA_VERSION);
    put("writtenBy", doc.writtenBy ?? "");
    put("sheetMeta", meta);
    if (Array.isArray(doc.sheets) && doc.sheets.length > 1) {
      put("projectSheets", doc.sheets);
    }
    if (doc.projectSettings && typeof doc.projectSettings === "object" && Object.keys(doc.projectSettings).length > 0) {
      put("projectSettings", doc.projectSettings);
    }

    if (Array.isArray(columns)) {
      columns.forEach((col, i) => {
        db.run("INSERT INTO sheet_column (id, ord, data) VALUES (?, ?, ?)", [
          str((col as Record<string, unknown>)?.id) ?? "",
          i,
          JSON.stringify(col),
        ]);
      });
    }
    if (Array.isArray(rows)) {
      rows.forEach((row, i) => {
        const r = row as Record<string, unknown>;
        db.run("INSERT INTO sheet_row (id, ord, parent_id, order_key, cells) VALUES (?, ?, ?, ?, ?)", [
          str(r.id) ?? "",
          i,
          str(r.parentId),
          // ⚠ Absent, never defaulted — a NULL reads back as no `order`, the migration's input.
          str(r.order),
          // ⚠ Rust's `get("cells").unwrap_or({})`: only an ABSENT field defaults; a `null` is kept.
          JSON.stringify(r.cells === undefined ? {} : r.cells),
        ]);
      });
    }
    if (Array.isArray(doc.history)) {
      for (const e of doc.history as Record<string, unknown>[]) {
        const id = str(e?.id);
        if (!id) continue;
        // ⚠ INSERT OR IGNORE: an entry is an immutable fact, and a save must never truncate.
        db.run("INSERT OR IGNORE INTO sheet_history (id, at, row_id, entry) VALUES (?, ?, ?, ?)", [
          id,
          int(e.at),
          str(e.rowId) ?? "",
          JSON.stringify(e),
        ]);
      }
    }
    if (Array.isArray(doc.comments)) {
      for (const c of doc.comments as Record<string, unknown>[]) {
        const id = str(c?.id);
        if (!id) continue;
        // ⚠ INSERT OR REPLACE: a comment is edited, resolved and tombstoned. NULL row = sheet thread.
        db.run("INSERT OR REPLACE INTO sheet_comment (id, at, row_id, comment) VALUES (?, ?, ?, ?)", [
          id,
          int(c.at),
          str(c.rowId),
          JSON.stringify(c),
        ]);
      }
    }
    db.run("COMMIT");
    return db.export();
  } finally {
    db.close();
  }
}

const parse = (s: unknown): unknown => {
  if (typeof s !== "string") return undefined;
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};

/** Read a whole document back into the JSON the app wrote — Rust's `amsq_read`. */
export function readAmsqSqlite(SQL: SqlJsStatic, bytes: Uint8Array): string {
  let db: Database;
  try {
    db = openBytes(SQL, bytes);
  } catch {
    throw new Error("This file is not an Amalgative Sequence document.");
  }
  try {
    let version: number | undefined;
    try {
      version = one<number>(db, "SELECT version FROM schema_version LIMIT 1");
    } catch {
      version = undefined;
    }
    if (version === undefined) throw new Error("This file is not an Amalgative Sequence document.");

    const get = (key: string) => parse(one<string>(db, "SELECT value FROM document WHERE key = ?", [key]));
    const meta = get("sheetMeta");
    if (meta !== undefined && (typeof meta !== "object" || meta === null || Array.isArray(meta))) {
      throw new Error("corrupt sheet metadata");
    }
    const sheet: Record<string, unknown> = { ...((meta as Record<string, unknown>) ?? {}) };

    sheet.columns = all(db, "SELECT data FROM sheet_column ORDER BY ord")
      .map(([d]) => parse(d))
      .filter((c) => c !== undefined);
    // ⚠ Probed, never added: opening somebody's file must not write to it.
    const rowSql = hasOrderKey(db)
      ? "SELECT id, parent_id, order_key, cells FROM sheet_row ORDER BY ord"
      : "SELECT id, parent_id, NULL, cells FROM sheet_row ORDER BY ord";
    sheet.rows = all(db, rowSql).map(([id, parent, order, cells]) => {
      const parsed = parse(cells);
      // ⚠ `undefined` (unparseable) → `{}`, as Rust's `unwrap_or`; a stored JSON `null` stays null.
      const row: Record<string, unknown> = { id, parentId: parent ?? null, cells: parsed === undefined ? {} : parsed };
      if (typeof order === "string") row.order = order;
      return row;
    });

    let history: unknown[] = [];
    let historyTotal = 0;
    if (hasTable(db, "sheet_history")) {
      historyTotal = one<number>(db, "SELECT COUNT(*) FROM sheet_history") ?? 0;
      history = all(db, "SELECT entry FROM sheet_history ORDER BY at DESC, id DESC LIMIT ?", [HISTORY_READ_LIMIT])
        .map(([e]) => parse(e))
        .filter((e) => e !== undefined);
    }
    const comments = hasTable(db, "sheet_comment")
      ? all(db, "SELECT comment FROM sheet_comment ORDER BY at ASC, id ASC")
          .map(([c]) => parse(c))
          .filter((c) => c !== undefined)
      : [];

    const projectSheets = get("projectSheets");
    const projectSettings = get("projectSettings");

    return JSON.stringify({
      schemaVersion: version,
      writtenBy: ((w) => (w === undefined ? "" : w))(get("writtenBy")),
      sheet,
      history,
      historyTotal,
      comments,
      ...(Array.isArray(projectSheets) && projectSheets.length > 1 ? { sheets: projectSheets } : {}),
      ...(projectSettings && typeof projectSettings === "object" && !Array.isArray(projectSettings)
        ? { projectSettings }
        : {}),
    });
  } finally {
    db.close();
  }
}
