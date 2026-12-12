// Generic config + file commands. Forked from Draft's src-tauri/src/commands/mod.rs,
// keeping only the parts with no domain in them — the .amdr/sqlite half did not come.
//
// See plan.md A1: everything the two shells disagree about lives behind the platform
// adapter (src/platform), and these are its Tauri implementations.

use std::path::PathBuf;

// §12.7's typeface, read from the fonts the machine already has.
pub mod fonts;
// §19's automatic backups, in the app's data folder.
pub mod backups;

use rusqlite::{params, Connection};
use tauri::{AppHandle, Manager};

/// `.ammg` schema version understood by this build. Mirrors AMSQ_SCHEMA_VERSION
/// in `src/io/amsq.ts`; the two must move together.
///
/// 2 — rows carry `order_key`, the fractional sibling index of plan.md D14.
/// 3 — the sheet carries `roomId` (plan.md A16). ⚠ No Rust change: it is sheet
///     metadata, which travels verbatim in the `document` table — only a version
///     an older build can refuse.
/// 4 — §13.4's history, in `sheet_history`. APPEND-only (`INSERT OR IGNORE`).
/// 5 — §13.1's comments, in `sheet_comment`. ⚠ UPSERT (`INSERT OR REPLACE`), NOT
///     append-only, and the two must not be made to match: a history entry is an
///     immutable fact, a comment has edit / resolve / react / tombstone.
/// 6 — the sheet carries `cost` (§8.5's remembered EAC formula). ⚠ No Rust change
///     beyond this number: it is sheet metadata, which travels verbatim in the
///     `document` table — the schema-3 case, not the schema-4/5 one.
///
/// ⚠⚠ **"No Rust change" is exactly why this drifted, and the cost was the whole
/// point of the bump.** Schema 6 landed on 2026-08-13 touching six frontend files
/// and nothing here, so this constant sat at 5 while `AMSQ_SCHEMA_VERSION` said 6.
/// `amsq_write` REWRITES `schema_version` from this constant on every save, and
/// `amsq_read` hands that table's value back — so every desktop save stamped a
/// schema-6 programme as 5. `SheetSchema` and `CostSettingsSchema` are both
/// `.strict()`, so a build predating `cost` would then sail past the version gate
/// in `src/io/amsq.ts` and refuse the file with an unrecognised-key error instead
/// of "update Sequence" — which is the precise failure the bump existed to prevent.
/// A version whose only job is to be refusable is worthless when it understates
/// itself. `the_rust_and_typescript_schema_versions_agree` is the guard, and it
/// only guards when `cargo test` is actually run: a diff that touches no Rust is
/// exactly when it must be.
const AMSQ_SCHEMA: i64 = 8; // 8: 0.6.4's cost dashboard widgets (2026-10-02) — mirrors AMSQ_SCHEMA_VERSION

/// How many history entries a read hands back — the newest this many.
///
/// ⚠ Matches `HISTORY_LIMIT` in `src/state/historyStore.ts`. The two are checked
/// against each other by a test, because a Rust limit larger than the frontend's cap
/// would hand back entries the store immediately drops and count them as "loaded".
const HISTORY_READ_LIMIT: i64 = 5000;

/// Create the `.ammg` tables if absent.
///
/// Rust owns the SCHEMA but not the CELLS (plan.md A15): `row.cells` and
/// `column.data` are opaque JSON strings written by the frontend. `id`, `ord`,
/// `parent_id` and `order_key` are real columns so rows can be ordered and a subtree
/// queried without loading the sheet — but Rust never parses a cell, so adding a
/// column type is a frontend change with no matching Rust struct to keep in sync.
///
/// ⚠ `ord` and `order_key` are NOT the same thing and neither replaces the other.
/// `ord` is the row's position in the array the frontend sent, and it is what makes
/// a read give back the list that was written. `order_key` is the authored sibling
/// key of plan.md D14 — opaque here, and the only one of the two that means anything
/// after two people have edited the sheet apart. Rust reads neither: it stores the
/// key and hands it back.
fn ensure_amsq_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS document (
             key   TEXT PRIMARY KEY,
             value TEXT
         );
         CREATE TABLE IF NOT EXISTS sheet_column (
             id   TEXT PRIMARY KEY,
             ord  INTEGER NOT NULL,
             data TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS sheet_row (
             id        TEXT PRIMARY KEY,
             ord       INTEGER NOT NULL,
             parent_id TEXT,
             order_key TEXT,
             cells     TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS sheet_row_parent ON sheet_row(parent_id);
         /*
          * §13.4's history — plan.md D16's local half, schema 4.
          *
          * A real TABLE rather than a document key, for the reason rows are one: a
          * programme accumulates entries without bound, and a single JSON blob would
          * make every open pay for every edit ever made. `at` and `row_id` are real
          * columns so a per-row history, and a since-this-moment query, are queries
          * rather than a full scan. (No quotes or apostrophes in here: this comment
          * sits INSIDE a Rust string literal, and a double quote ends it.)
          *
          * WARNING: CREATE TABLE IF NOT EXISTS is the RIGHT tool here because this is
          * a new TABLE. It was the wrong one for `order_key`, a new COLUMN on a table
          * that already existed, where it silently does nothing and the ALTER below
          * is the migration. The distinction is the whole of D14's second defect.
          *
          * Rust never parses `entry` — A15. It stores the whole entry verbatim and
          * hands it back, so a field added to a HistoryEntry needs no Rust change.
          */
         CREATE TABLE IF NOT EXISTS sheet_history (
             id        TEXT PRIMARY KEY,
             at        INTEGER NOT NULL,
             row_id    TEXT NOT NULL,
             entry     TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS sheet_history_row ON sheet_history(row_id);
         CREATE INDEX IF NOT EXISTS sheet_history_at ON sheet_history(at);
         /*
          * §13.1's comments, schema 5.
          *
          * A real TABLE for the same reason history is one, and a NEW table, so
          * CREATE TABLE IF NOT EXISTS is once again the right tool. Read the warning
          * on sheet_history before reaching for this pattern on a new COLUMN: there
          * it does nothing at all and the ALTER is the migration.
          *
          * row_id is NULLABLE and that is load-bearing: section 13.1 has a
          * sheet-level conversation as well as per-row threads, and NULL is what a
          * sheet-level comment stores. A default of empty string would make the
          * sheet thread look like a thread on a row whose id is blank.
          *
          * Rust never parses `body` or any other field - A15. It stores the whole
          * comment verbatim and hands it back, so a field added to a Comment needs
          * no Rust change.
          */
         CREATE TABLE IF NOT EXISTS sheet_comment (
             id       TEXT PRIMARY KEY,
             at       INTEGER NOT NULL,
             row_id   TEXT,
             comment  TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS sheet_comment_row ON sheet_comment(row_id);",
    )
    .map_err(|e| e.to_string())?;

    // ⚠ A schema-1 file already HAS `sheet_row`, so `CREATE TABLE IF NOT EXISTS`
    // above skips it entirely and the new column never appears. Every existing
    // programme on disk is that case, so the ALTER is the migration — without it the
    // first save of an old file fails on a column that is not there.
    //
    // ⚠ `order_key` is left NULLABLE rather than defaulted, and that is what makes
    // the frontend's migration possible: a NULL comes back as an ABSENT field, which
    // is what `migrateRowOrder` in `src/io/amsq.ts` looks for. A default here would
    // hand every row of an old programme the same key and call it authored.
    let has_order_key = conn
        .prepare("SELECT 1 FROM pragma_table_info('sheet_row') WHERE name = 'order_key'")
        .and_then(|mut s| s.exists([]))
        .map_err(|e| e.to_string())?;
    if !has_order_key {
        conn.execute("ALTER TABLE sheet_row ADD COLUMN order_key TEXT", [])
            .map_err(|e| e.to_string())?;
    }

    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM schema_version", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if count == 0 {
        conn.execute("INSERT INTO schema_version (version) VALUES (?1)", params![AMSQ_SCHEMA])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Write a whole document. The frontend sends the doc JSON; this splits the rows
/// and columns into tables and stores the rest as document metadata.
#[tauri::command]
pub fn amsq_write(path: String, doc_json: String) -> Result<(), String> {
    let doc: serde_json::Value = serde_json::from_str(&doc_json).map_err(|e| e.to_string())?;
    let sheet = doc.get("sheet").ok_or("document has no sheet")?;

    let mut conn = Connection::open(&path).map_err(|e| e.to_string())?;
    ensure_amsq_schema(&conn)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute("DELETE FROM sheet_row", []).map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM sheet_column", []).map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM document", []).map_err(|e| e.to_string())?;

    // ⚠ The stored version is REWRITTEN on every save, not merely seeded when the
    // table is empty. `ensure_amsq_schema` only inserts into an empty table, so a
    // schema-1 file saved by this build kept saying 1 while its rows carried D14
    // keys — and an older build would then sail past the version gate in
    // `src/io/amsq.ts` and refuse the file with an unrecognised-key error instead of
    // "update Sequence". A file states the schema it was last written in.
    tx.execute("DELETE FROM schema_version", []).map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO schema_version (version) VALUES (?1)", params![AMSQ_SCHEMA])
        .map_err(|e| e.to_string())?;

    // Everything except rows and columns, kept verbatim so an unrecognised field
    // survives a round trip rather than being dropped on save.
    let mut meta = sheet.clone();
    if let Some(obj) = meta.as_object_mut() {
        obj.remove("rows");
        obj.remove("columns");
    }
    // ⚠ `document.schemaVersion` is WRITTEN HERE AND NEVER READ BACK — `amsq_read`
    // takes the `schema_version` TABLE. The two can disagree, and on 2026-08-13 they
    // did: the frontend sent 6, so this key held 6 while the table held a stale 5.
    // Left in place rather than removed, because the divergence is now the only
    // record inside an existing file of what its content really is — but nothing
    // should start trusting it without deciding which of the two is authoritative.
    // The table is, per the DELETE-and-restate above.
    for (key, value) in [
        ("schemaVersion", doc.get("schemaVersion").cloned().unwrap_or(serde_json::json!(AMSQ_SCHEMA))),
        ("writtenBy", doc.get("writtenBy").cloned().unwrap_or(serde_json::json!(""))),
        ("sheetMeta", meta),
    ] {
        tx.execute(
            "INSERT INTO document (key, value) VALUES (?1, ?2)",
            params![key, value.to_string()],
        )
        .map_err(|e| e.to_string())?;
    }

    if let Some(cols) = sheet.get("columns").and_then(|c| c.as_array()) {
        for (i, col) in cols.iter().enumerate() {
            let id = col.get("id").and_then(|v| v.as_str()).unwrap_or_default();
            tx.execute(
                "INSERT INTO sheet_column (id, ord, data) VALUES (?1, ?2, ?3)",
                params![id, i as i64, col.to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    if let Some(rows) = sheet.get("rows").and_then(|r| r.as_array()) {
        for (i, row) in rows.iter().enumerate() {
            let id = row.get("id").and_then(|v| v.as_str()).unwrap_or_default();
            let parent = row.get("parentId").and_then(|v| v.as_str());
            // Absent rather than defaulted: a row with no key writes NULL, and reads
            // back with no `order` field, which is exactly what the frontend's
            // migration is looking for.
            let order = row.get("order").and_then(|v| v.as_str());
            let cells = row.get("cells").cloned().unwrap_or(serde_json::json!({}));
            tx.execute(
                "INSERT INTO sheet_row (id, ord, parent_id, order_key, cells) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![id, i as i64, parent, order, cells.to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    /*
     * §13.4's history is APPENDED, never rewritten — and it is the one thing in this
     * function that survives the `DELETE`s above.
     *
     * ⚠ **A history entry is an immutable fact**, so `INSERT OR IGNORE` on its id
     * makes a save idempotent: sending the same entry twice is a no-op rather than a
     * duplicate or an error.
     *
     * ⚠⚠ **This is why it is not deleted first, and the reason is DATA LOSS.** The
     * frontend keeps a BOUNDED in-memory log, so rewriting the table from what it
     * holds would silently truncate a file that had accumulated more than the cap —
     * a save quietly destroying the older half of a programme's history, which is
     * the worst thing this feature could do and would look exactly like nothing
     * happening.
     */
    if let Some(entries) = doc.get("history").and_then(|h| h.as_array()) {
        for entry in entries {
            let id = entry.get("id").and_then(|v| v.as_str()).unwrap_or_default();
            if id.is_empty() {
                continue;
            }
            let at = entry.get("at").and_then(|v| v.as_i64()).unwrap_or(0);
            let row_id = entry.get("rowId").and_then(|v| v.as_str()).unwrap_or_default();
            tx.execute(
                "INSERT OR IGNORE INTO sheet_history (id, at, row_id, entry) VALUES (?1, ?2, ?3, ?4)",
                params![id, at, row_id, entry.to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    /*
     * §13.1's comments — schema 5.
     *
     * ⚠⚠ **INSERT OR REPLACE, where history uses INSERT OR IGNORE, and the two must
     * not be made to match.** A history entry is an immutable fact; a comment is
     * mutable by design — §13.1 gives it edit, resolve/unresolve, reactions and a
     * delete that tombstones. `INSERT OR IGNORE` here would make the FIRST version of
     * every comment permanent: an edit would appear to work for the rest of the
     * session and be gone on reopen, and a resolved thread would come back open.
     *
     * ⚠ **Not deleted first, for history's data-loss reason.** A reader narrowed by
     * §14.2 legitimately holds a subset of a programme's comments, and rewriting the
     * table from what one client holds would destroy the threads on rows it cannot
     * see. Upserting what it does hold leaves the rest alone.
     *
     * ⚠ **A tombstoned comment is written like any other.** It is a record that
     * something was said and removed, not an absence — dropping it here would let
     * somebody delete their own words out of an audit by saving the file.
     */
    if let Some(comments) = doc.get("comments").and_then(|c| c.as_array()) {
        for comment in comments {
            let id = comment.get("id").and_then(|v| v.as_str()).unwrap_or_default();
            if id.is_empty() {
                continue;
            }
            let at = comment.get("at").and_then(|v| v.as_i64()).unwrap_or(0);
            // ⚠ `as_str()` on a JSON null yields None, which binds as SQL NULL — which
            // is exactly what §13.1's sheet-level conversation needs to store.
            let row_id = comment.get("rowId").and_then(|v| v.as_str());
            tx.execute(
                "INSERT OR REPLACE INTO sheet_comment (id, at, row_id, comment) VALUES (?1, ?2, ?3, ?4)",
                params![id, at, row_id, comment.to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    tx.commit().map_err(|e| e.to_string())
}

/// Read a whole document back, rebuilt into the same JSON the frontend wrote.
#[tauri::command]
pub fn amsq_read(path: String) -> Result<Option<String>, String> {
    if !std::path::Path::new(&path).exists() {
        return Ok(None);
    }
    let conn = Connection::open(&path).map_err(|e| e.to_string())?;
    let version: i64 = conn
        .query_row("SELECT version FROM schema_version LIMIT 1", [], |r| r.get(0))
        .map_err(|_| "This file is not an Amalgative Sequence document.".to_string())?;

    let get = |key: &str| -> Option<serde_json::Value> {
        conn.query_row("SELECT value FROM document WHERE key = ?1", params![key], |r| {
            r.get::<_, String>(0)
        })
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
    };

    let mut sheet = get("sheetMeta").unwrap_or(serde_json::json!({}));
    let obj = sheet.as_object_mut().ok_or("corrupt sheet metadata")?;

    let mut cols = conn
        .prepare("SELECT data FROM sheet_column ORDER BY ord")
        .map_err(|e| e.to_string())?;
    let columns: Vec<serde_json::Value> = cols
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .filter_map(|s| s.ok())
        .filter_map(|s| serde_json::from_str(&s).ok())
        .collect();

    // ⚠ A schema-1 file has no `order_key` column at all, and reading is NOT the
    // place to add one: opening a programme someone sent you must not write to their
    // file. So the column is probed and substituted with NULL when absent, which
    // reaches the frontend as a row with no `order` — the migration's input.
    let has_order_key = conn
        .prepare("SELECT 1 FROM pragma_table_info('sheet_row') WHERE name = 'order_key'")
        .and_then(|mut s| s.exists([]))
        .map_err(|e| e.to_string())?;
    let row_sql = if has_order_key {
        "SELECT id, parent_id, order_key, cells FROM sheet_row ORDER BY ord"
    } else {
        "SELECT id, parent_id, NULL, cells FROM sheet_row ORDER BY ord"
    };

    let mut rws = conn.prepare(row_sql).map_err(|e| e.to_string())?;
    let rows: Vec<serde_json::Value> = rws
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .filter_map(|x| x.ok())
        .map(|(id, parent, order, cells)| {
            let mut row = serde_json::json!({
                "id": id,
                "parentId": parent,
                "cells": serde_json::from_str::<serde_json::Value>(&cells)
                    .unwrap_or(serde_json::json!({})),
            });
            // ⚠ Inserted only when there is one. A `"order": null` would fail the
            // frontend's schema, which wants a string, and it would also read as
            // "this row has a key and it is nothing" rather than "no key here".
            if let Some(order) = order {
                row["order"] = serde_json::json!(order);
            }
            row
        })
        .collect();

    obj.insert("columns".into(), serde_json::json!(columns));
    obj.insert("rows".into(), serde_json::json!(rows));

    /*
     * §13.4's history, newest first.
     *
     * ⚠ **The table is PROBED, not assumed**, for the same reason `order_key` is: a
     * schema-3 file does not have it, and opening a programme somebody sent you must
     * never write to their file. An absent table reads as an empty history, which is
     * the truthful answer — that file has none.
     *
     * ⚠ **Bounded, and the frontend is told the total** so it can say what it is not
     * showing. Handing back an unbounded log would make opening a long-lived
     * programme pay for every edit ever made, and silently showing the newest slice
     * without saying so is the failure §13.4 exists to prevent.
     */
    let has_history = conn
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sheet_history'")
        .and_then(|mut s| s.exists([]))
        .map_err(|e| e.to_string())?;
    let (history, history_total): (Vec<serde_json::Value>, i64) = if has_history {
        let total: i64 = conn
            .query_row("SELECT COUNT(*) FROM sheet_history", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        let mut st = conn
            .prepare("SELECT entry FROM sheet_history ORDER BY at DESC, id DESC LIMIT ?1")
            .map_err(|e| e.to_string())?;
        let entries: Vec<serde_json::Value> = st
            .query_map(params![HISTORY_READ_LIMIT], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .filter_map(|s| s.ok())
            .filter_map(|s| serde_json::from_str(&s).ok())
            .collect();
        (entries, total)
    } else {
        (Vec::new(), 0)
    };

    /*
     * §13.1's comments.
     *
     * ⚠ **Probed, not assumed** — a schema-4 file has no such table, and opening a
     * programme somebody sent you must never write to their file. Absent reads as no
     * comments, which is the truthful answer for that file.
     *
     * ⚠ **UNBOUNDED, where history is capped, and that is deliberate.** History grows
     * with every edit ever made; comments grow with what people actually chose to
     * say, which is orders of magnitude smaller. More to the point, a bounded read
     * would make the per-row badge LIE — `commentCount` would report the newest slice
     * rather than the thread, and a row whose only comment fell outside the window
     * would show no badge at all. A cap here would have to be surfaced (invariant 8),
     * and there is nothing yet worth surfacing it for.
     *
     * ⚠ Ordered oldest-first: a conversation reads downwards, and `threadRoots`
     * sorts anyway — this only makes the file's own order the sensible one.
     */
    let has_comments = conn
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sheet_comment'")
        .and_then(|mut s| s.exists([]))
        .map_err(|e| e.to_string())?;
    let comments: Vec<serde_json::Value> = if has_comments {
        let mut st = conn
            .prepare("SELECT comment FROM sheet_comment ORDER BY at ASC, id ASC")
            .map_err(|e| e.to_string())?;
        // ⚠ Bound to a local before the block ends: collecting straight into the
        // `if` expression drops the prepared statement while the iterator still
        // borrows it, which is a borrow-check error rather than a runtime surprise.
        let rows: Vec<serde_json::Value> = st
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .filter_map(|s| s.ok())
            .filter_map(|s| serde_json::from_str(&s).ok())
            .collect();
        rows
    } else {
        Vec::new()
    };

    Ok(Some(
        serde_json::json!({
            "schemaVersion": version,
            "writtenBy": get("writtenBy").unwrap_or(serde_json::json!("")),
            "sheet": sheet,
            "history": history,
            "historyTotal": history_total,
            "comments": comments,
        })
        .to_string(),
    ))
}


fn settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

/// Load the persisted settings template JSON, or None if it doesn't exist yet.
#[tauri::command]
pub fn settings_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = settings_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist the settings template JSON to the OS config dir.
#[tauri::command]
pub fn settings_save(app: AppHandle, json: String) -> Result<(), String> {
    let path = settings_file(&app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

fn secrets_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("secrets.json"))
}

/// Load locally-stored secrets (API keys). Kept out of the settings template.
#[tauri::command]
pub fn secrets_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = secrets_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist secrets locally (never included in exported templates).
#[tauri::command]
pub fn secrets_save(app: AppHandle, json: String) -> Result<(), String> {
    let path = secrets_file(&app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

fn profiles_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("profiles.json"))
}

/// Load saved workspace profiles (named settings snapshots), or None if unset.
#[tauri::command]
pub fn profiles_load(app: AppHandle) -> Result<Option<String>, String> {
    let path = profiles_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist workspace profiles to the OS config dir.
#[tauri::command]
pub fn profiles_save(app: AppHandle, json: String) -> Result<(), String> {
    let path = profiles_file(&app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

/// The filename for a named workspace-level config blob.
///
/// ⚠ **The name crosses the IPC boundary, so it is a path-traversal risk.**
/// `config_save("../../../.ssh/authorized_keys", ...)` would otherwise write
/// wherever it liked with the app's own permissions. Only a plain lowercase
/// slug is accepted — no separators, no dots, no traversal — and anything else
/// is refused by message rather than sanitised into something adjacent, because
/// silently writing to a DIFFERENT file than asked for is its own bug.
fn safe_config_name(name: &str) -> Result<String, String> {
    let ok = !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_');
    if ok {
        Ok(format!("{name}.json"))
    } else {
        Err(format!(
            "\"{name}\" is not a valid config name — use lowercase letters, digits, - and _ only."
        ))
    }
}

fn config_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(safe_config_name(name)?))
}

/// Load a named workspace-level config blob, or None if it has never been saved.
///
/// ⚠ Workspace level, NOT sheet level. `spec.md` §12.5 wants output templates
/// branded once and applied to every project, so they cannot live in the
/// `.ammg` (A15) — `state/outputStore.ts` records that reasoning. This is the
/// one mechanism for anything with that shape.
#[tauri::command]
pub fn config_load(app: AppHandle, name: String) -> Result<Option<String>, String> {
    let path = config_file(&app, &name)?;
    if !path.exists() {
        return Ok(None);
    }
    std::fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

/// Persist a named workspace-level config blob to the OS config dir.
#[tauri::command]
pub fn config_save(app: AppHandle, name: String, json: String) -> Result<(), String> {
    let path = config_file(&app, &name)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

/// Load the Open Recent list (recently-opened documents), or None if unset.
///
/// ⚠ Kept as a named command so the existing frontend caller is untouched, but
/// it now delegates: one implementation of "a named JSON blob in the config
/// dir", not two that drift.
#[tauri::command]
pub fn recent_load(app: AppHandle) -> Result<Option<String>, String> {
    config_load(app, "recent".to_string())
}

/// Persist the Open Recent list to the OS config dir.
#[tauri::command]
pub fn recent_save(app: AppHandle, json: String) -> Result<(), String> {
    config_save(app, "recent".to_string(), json)
}

/// Read a UTF-8 text file (used by settings import).
#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// Write a UTF-8 text file (used by settings export).
#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(&path, contents).map_err(|e| e.to_string())
}

/// Write raw bytes (base64-encoded) to a file (used by PDF save/export).
#[tauri::command]
pub fn write_file_bytes(path: String, base64_data: String) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data.as_bytes())
        .map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
//
// ⚠ These are the FIRST tests to run any of this. `cargo check` has passed since
// Phase 0 and the desktop shell had never been launched, so every line of the
// `.ammg` path was compiled and never executed. `amsq_write` and `amsq_read`
// take plain `String`s and touch no `AppHandle`, so the file format can be
// exercised for real without a window — which is the bulk of what "run the
// desktop shell" was standing in for.
// ── the in-app file chooser ──────────────────────────────────────────────────
//
// ⚠⚠ LIFTED WHOLE from Draft's `src-tauri/src/commands/mod.rs` on
// 2026-08-13, which is what its own header asked for: the chooser was made
// portable so "Editor and Sequence can take `ui/common/` and supply their own
// adapter". These nine are that adapter's Rust half.
//
// ⚠ **Why Sequence wants an in-app chooser at all**: the native GTK dialog is
// styled by the toolkit and not by us, so it can never look like the app, and
// on Linux the AppImage theme hook has already been caught handing it the wrong
// variant. ✅ Observed here on 2026-08-13 — driving Save on the desktop build
// opened a GTK chooser that shares none of Sequence's theme.
//
// ⚠ The per-command reasoning below is Draft's and is kept verbatim where it
// still holds: each comment records a decision that has a plausible opposite.

/// One row in the chooser's listing.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryDto {
    /// Absolute path.
    path: String,
    /// Leaf name, as shown.
    name: String,
    is_dir: bool,
    /// Bytes. Meaningless for a directory, and 0 there rather than absent so the
    /// frontend never has to branch on the shape.
    size: u64,
    /// Modified time, epoch milliseconds. 0 when the platform will not say.
    modified: i64,
    /// Hidden by convention — a leading dot. Reported rather than filtered, so
    /// "show hidden files" is the frontend's choice and not a second round trip.
    hidden: bool,
}

/// List a directory.
///
/// ⚠ **Unreadable ENTRIES are skipped, an unreadable DIRECTORY is an error.**
/// They are different things to a reader: one file they cannot see is not worth
/// a message, and a folder they cannot open is exactly what they need told. The
/// same rule `.ammg` loading follows for a damaged row versus a damaged file.
#[tauri::command]
pub fn list_dir(path: String) -> Result<Vec<DirEntryDto>, String> {
    let read = std::fs::read_dir(&path).map_err(|e| format!("{path}: {e}"))?;
    let mut out = Vec::new();
    for entry in read.flatten() {
        // `metadata` follows symlinks, which is what a person means by "is this
        // a folder" — a link to one behaves like one.
        let Ok(meta) = entry.metadata() else { continue };
        let name = entry.file_name().to_string_lossy().to_string();
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        out.push(DirEntryDto {
            hidden: name.starts_with('.'),
            path: entry.path().to_string_lossy().to_string(),
            name,
            is_dir: meta.is_dir(),
            size: if meta.is_dir() { 0 } else { meta.len() },
            modified,
        });
    }
    Ok(out)
}

/// The user's home folder, from the environment `var` reads.
///
/// ⚠⚠ **`HOME` is a POSIX convention, and on Windows it is normally ABSENT.** This read `HOME`
/// alone, so on Windows `user_places` returned NOTHING: an empty sidebar, and the chooser opened
/// at `/`. Windows names the profile folder `USERPROFILE`; it is asked FIRST there, and `HOME`
/// stays a fallback (Git Bash may set it). An EMPTY value is treated as unset.
/// Ported from Draft d19e25b0 (2026-10-06); takes the platform and the lookup as arguments so
/// the Windows order is testable from Linux.
fn home_from(windows: bool, var: impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
    let order: &[&str] = if windows { &["USERPROFILE", "HOME"] } else { &["HOME"] };
    order.iter().filter_map(|k| var(k)).find(|v| !v.is_empty()).map(PathBuf::from)
}

#[cfg(test)]
mod home_from_tests {
    use super::home_from;
    use std::path::PathBuf;

    fn env<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |k| pairs.iter().find(|(n, _)| *n == k).map(|(_, v)| v.to_string())
    }

    #[test]
    fn windows_finds_the_profile_without_home() {
        let got = home_from(true, env(&[("USERPROFILE", r"C:\Users\me")]));
        assert_eq!(got, Some(PathBuf::from(r"C:\Users\me")));
    }

    #[test]
    fn windows_prefers_the_profile_and_falls_back_to_home() {
        let both = [("USERPROFILE", r"C:\Users\me"), ("HOME", "/c/Users/me")];
        assert_eq!(home_from(true, env(&both)), Some(PathBuf::from(r"C:\Users\me")));
        assert_eq!(home_from(true, env(&[("HOME", r"D:\me")])), Some(PathBuf::from(r"D:\me")));
    }

    #[test]
    fn posix_reads_home_only() {
        assert_eq!(home_from(false, env(&[("HOME", "/home/me")])), Some(PathBuf::from("/home/me")));
        assert_eq!(home_from(false, env(&[("USERPROFILE", r"C:\Users\me")])), None);
    }

    #[test]
    fn an_empty_value_is_unset() {
        assert_eq!(home_from(true, env(&[("USERPROFILE", ""), ("HOME", r"D:\me")])), Some(PathBuf::from(r"D:\me")));
        assert_eq!(home_from(false, env(&[("HOME", "")])), None);
    }
}

/// The places a file chooser offers down its left-hand side.
///
/// ⚠ **Only the ones that EXIST are returned.** A sidebar offering "Videos" to
/// somebody who has no such folder is a dead link in the one surface whose whole
/// job is getting them somewhere.
#[tauri::command]
pub fn user_places() -> Vec<(String, String)> {
    let home = home_from(cfg!(windows), |k| std::env::var(k).ok());
    let Some(home) = home else { return Vec::new() };
    let mut out = vec![("Home".to_string(), home.to_string_lossy().to_string())];
    for name in ["Desktop", "Documents", "Downloads", "Pictures"] {
        let p = home.join(name);
        if p.is_dir() {
            out.push((name.to_string(), p.to_string_lossy().to_string()));
        }
    }
    out
}

/// Does this path already exist? Asked before a Save overwrites something.
#[tauri::command]
pub fn path_exists(path: String) -> bool {
    std::path::Path::new(&path).exists()
}

/// The parent of `path`, or `None` at the filesystem root.
#[tauri::command]
pub fn parent_dir(path: String) -> Option<String> {
    std::path::Path::new(&path)
        .parent()
        .map(|p| p.to_string_lossy().to_string())
}

/// Create a directory, for the chooser's New Folder.
///
/// ⚠ **`create_dir`, not `create_dir_all`.** The chooser only ever makes ONE
/// folder inside a directory the person is looking at; the recursive form would
/// silently succeed on a typed path with a typo in the middle and leave them a
/// tree they did not ask for.
#[tauri::command]
pub fn make_dir(path: String) -> Result<(), String> {
    std::fs::create_dir(&path).map_err(|e| format!("{path}: {e}"))
}

/// Is this an existing directory? Asked before a typed path is navigated to.
#[tauri::command]
pub fn is_dir(path: String) -> bool {
    std::path::Path::new(&path).is_dir()
}

/// Rename or move a path.
///
/// ⚠ **REFUSES to overwrite.** `fs::rename` replaces the destination silently on
/// Unix, so renaming `plan.ammg` onto an existing `site.ammg` would destroy a
/// programme with no message at all. The chooser has no business doing that
/// implicitly; overwriting is a decision made at a Save prompt, where the person
/// is asked.
#[tauri::command]
pub fn rename_path(from: String, to: String) -> Result<(), String> {
    if std::path::Path::new(&to).exists() {
        return Err(format!("{to} already exists"));
    }
    std::fs::rename(&from, &to).map_err(|e| format!("{from}: {e}"))
}

/// Move a path to the system TRASH.
///
/// ⚠⚠ **Recoverable, not a delete.** A mis-aimed click in a file chooser is
/// easy, and there is no undo out here. Trash changes the question: the person's
/// own file manager can put it back.
///
/// ⚠ **A FAILURE IS REPORTED, never quietly downgraded to a real delete.** The
/// trash can be unavailable — a different filesystem, a stripped container, no
/// `$HOME` — and "could not trash it, so I destroyed it instead" is the single
/// worst thing this command could do. The caller says so and the file stays.
#[tauri::command]
pub fn delete_path(path: String) -> Result<(), String> {
    // `symlink_metadata` first, so a broken link reports as itself rather than
    // as a missing target.
    std::fs::symlink_metadata(&path).map_err(|e| format!("{path}: {e}"))?;
    trash::delete(&path).map_err(|e| format!("{path}: {e}"))
}

/// Create an empty file.
///
/// ⚠ **Fails if it exists**, rather than truncating: `File::create` would empty
/// a programme that happened to share the name, which is the one outcome nobody
/// asking for "new file" wants.
#[tauri::command]
pub fn create_file(path: String) -> Result<(), String> {
    if std::path::Path::new(&path).exists() {
        return Err(format!("{path} already exists"));
    }
    std::fs::File::create(&path).map(|_| ()).map_err(|e| format!("{path}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let mut p = std::env::temp_dir();
        p.push(format!("amsq_test_{}_{}.ammg", name, std::process::id()));
        let _ = std::fs::remove_file(&p);
        p
    }

    /// A document shaped exactly like `serialize()` in `src/io/amsq.ts` writes.
    fn doc() -> String {
        serde_json::json!({
            "schemaVersion": 4,
            "writtenBy": "amalgative-sequence 0.1.0",
            "sheet": {
                "id": "sheet_1",
                "name": "Ground floor",
                "scheduleEnabled": true,
                "schedule": { "projectStart": "2026-01-05", "dataDate": "2026-01-12" },
                "baselines": [],
                "columns": [
                    { "id": "col_name", "name": "Task name", "type": "text" },
                    { "id": "col_dur", "name": "Duration", "type": "duration", "system": "duration" }
                ],
                "rows": [
                    { "id": "row_a", "parentId": null, "order": "n", "cells": { "col_name": "Substructure" } },
                    { "id": "row_b", "parentId": "row_a", "order": "n", "cells": { "col_name": "Excavate", "col_dur": "5d" } },
                    { "id": "row_c", "parentId": "row_a", "order": "t", "cells": { "col_name": "Blinding", "col_dur": "2d" } }
                ]
            }
        })
        .to_string()
    }

    fn read_back(path: &PathBuf) -> serde_json::Value {
        let json = amsq_read(path.to_string_lossy().into_owned())
            .expect("read failed")
            .expect("file should exist");
        serde_json::from_str(&json).expect("read produced invalid JSON")
    }

    #[test]
    fn round_trips_a_programme() {
        let path = tmp("round_trip");
        amsq_write(path.to_string_lossy().into_owned(), doc()).expect("write failed");
        assert!(path.exists(), "no file was created");

        let back = read_back(&path);
        // ⚠ `AMSQ_SCHEMA`, not a literal — and it was a literal `5` until schema 6,
        // which made this the SECOND place the number had to be edited by hand and
        // the one nothing pointed at. The sibling assertion in
        // `a_schema_1_file_reads_back_...` already carried the reasoning; it just
        // was not applied here. The claim is "a save restates the current version",
        // and a literal quietly turns it into "a save writes 5".
        assert_eq!(back["schemaVersion"], AMSQ_SCHEMA);
        assert_eq!(back["writtenBy"], "amalgative-sequence 0.1.0");

        let sheet = &back["sheet"];
        assert_eq!(sheet["name"], "Ground floor");
        assert_eq!(sheet["columns"].as_array().unwrap().len(), 2);
        assert_eq!(sheet["rows"].as_array().unwrap().len(), 3);

        // Rows come back in the order they were written — `ord`, not rowid.
        let rows = sheet["rows"].as_array().unwrap();
        assert_eq!(rows[0]["id"], "row_a");
        assert_eq!(rows[1]["id"], "row_b");
        assert_eq!(rows[2]["id"], "row_c");

        // Hierarchy survives, and a root row's parent is null rather than "".
        assert!(rows[0]["parentId"].is_null());
        assert_eq!(rows[1]["parentId"], "row_a");

        // Cells are opaque JSON to Rust (A15) and must come back as objects.
        assert_eq!(rows[1]["cells"]["col_dur"], "5d");
        assert_eq!(sheet["columns"][0]["name"], "Task name");

        // D14's sibling key survives, including the two rows that share one — a key
        // is opaque here, so Rust must not tidy, dedupe or renumber it.
        assert_eq!(rows[0]["order"], "n");
        assert_eq!(rows[1]["order"], "n");
        assert_eq!(rows[2]["order"], "t");
    }

    #[test]
    fn a_schema_1_file_reads_back_with_no_order_and_gains_the_column_on_save() {
        // ⚠ The migration path, from the side the frontend cannot see. Every .ammg
        // written before D14 is this file: `sheet_row` exists WITHOUT `order_key`, so
        // `CREATE TABLE IF NOT EXISTS` skips it and only the ALTER can add it.
        let path = tmp("schema1");
        let p = path.to_string_lossy().into_owned();
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_version (version INTEGER NOT NULL);
             INSERT INTO schema_version (version) VALUES (1);
             CREATE TABLE document (key TEXT PRIMARY KEY, value TEXT);
             CREATE TABLE sheet_column (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, data TEXT NOT NULL);
             CREATE TABLE sheet_row (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, parent_id TEXT, cells TEXT NOT NULL);
             INSERT INTO document (key, value) VALUES ('sheetMeta', '{\"id\":\"sheet_1\",\"name\":\"Old\"}');
             INSERT INTO document (key, value) VALUES ('writtenBy', '\"amalgative-manage 0.0.9\"');
             INSERT INTO sheet_row (id, ord, parent_id, cells) VALUES ('row_a', 0, NULL, '{}');
             INSERT INTO sheet_row (id, ord, parent_id, cells) VALUES ('row_b', 1, NULL, '{}');",
        )
        .unwrap();
        drop(conn);

        // Reading an old file must work, must NOT invent keys, and must leave the
        // file alone — the frontend owns the migration because only it can be
        // deterministic about it.
        let back = read_back(&path);
        assert_eq!(back["schemaVersion"], 1);
        let rows = back["sheet"]["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows[0].get("order").is_none(), "an order key was invented on read");
        assert_eq!(rows[0]["id"], "row_a", "the array order of a schema-1 file must survive");
        assert_eq!(rows[1]["id"], "row_b");

        let conn = Connection::open(&path).unwrap();
        let still_missing: bool = conn
            .prepare("SELECT 1 FROM pragma_table_info('sheet_row') WHERE name = 'order_key'")
            .and_then(|mut s| s.exists([]))
            .unwrap();
        assert!(!still_missing, "reading a file altered it");
        drop(conn);

        // Saving is what migrates it: the column appears, the keys land, and the
        // file stops claiming to be schema 1.
        amsq_write(p, doc()).unwrap();
        let back = read_back(&path);
        // ⚠ The CURRENT schema, not a fixed 3 — this assertion moves with
        // `AMSQ_SCHEMA` on purpose. The claim being tested is "a save restates the
        // version", and hard-coding the number turns that into "a save writes 3",
        // which stops being the same claim the next time it is bumped.
        assert_eq!(back["schemaVersion"], AMSQ_SCHEMA, "a saved file still claimed the old schema");
        assert_eq!(back["sheet"]["rows"][2]["order"], "t");
    }

    #[test]
    fn sheet_metadata_survives_verbatim() {
        // A15: Rust owns the schema, not the content. A field this build has
        // never heard of must come back untouched rather than be dropped on save.
        let path = tmp("meta");
        let mut d: serde_json::Value = serde_json::from_str(&doc()).unwrap();
        d["sheet"]["somethingFromANewerVersion"] = serde_json::json!({ "keep": [1, 2, 3] });
        amsq_write(path.to_string_lossy().into_owned(), d.to_string()).unwrap();

        let back = read_back(&path);
        assert_eq!(back["sheet"]["somethingFromANewerVersion"]["keep"][2], 3);
        assert_eq!(back["sheet"]["schedule"]["dataDate"], "2026-01-12");
        assert_eq!(back["sheet"]["scheduleEnabled"], true);
    }

    #[test]
    fn schema_6_s_eac_formula_survives_the_desktop_round_trip() {
        // §8.5's remembered EAC formula, schema 6. The TypeScript round trip was
        // proven both directions the day it landed; THIS path — the one a desktop
        // save actually takes — was proven in neither, because the commit touched
        // no Rust and so `cargo test` never ran.
        //
        // ⚠ The formula is sheet METADATA, so it rides in `sheetMeta` verbatim and
        // needs no Rust field. That is the reason it works and also the reason
        // nobody checked: "no Rust change needed" reads as "nothing to verify".
        // It is not — verbatim carriage is a property of `amsq_write`'s
        // rows-and-columns split, and a future change to what that strips out
        // would break this silently and pass every frontend test.
        //
        // ⚠ A NON-DEFAULT formula on purpose. `eacFormula` is
        // `z.enum(EAC_FORMULAS).default("cpi")`, so a dropped field reads back as
        // `cpi` through the frontend's parse — testing with `cpi` would pass just
        // as happily against a Rust half that discarded the whole `cost` object.
        //
        // ⚠ And a REAL member of `EAC_FORMULAS` — "cpi", "spiCpi",
        // "remainingAtBudget". Rust never parses the value (A15), so an invented
        // one passes here just as well, which is exactly why it has to be real:
        // this test is the readable record of what the desktop path carries, and a
        // value no frontend can emit would document a round trip nobody makes.
        let path = tmp("eac");
        let mut d: serde_json::Value = serde_json::from_str(&doc()).unwrap();
        d["schemaVersion"] = serde_json::json!(6);
        d["sheet"]["cost"] = serde_json::json!({ "eacFormula": "remainingAtBudget" });
        amsq_write(path.to_string_lossy().into_owned(), d.to_string()).unwrap();

        let back = read_back(&path);
        assert_eq!(
            back["sheet"]["cost"]["eacFormula"], "remainingAtBudget",
            "§8.5's EAC formula did not survive a desktop save"
        );

        // ⚠⚠ And the file must STATE schema 6, which is the half that was actually
        // broken. The value rode through untouched the whole time; the stamp did
        // not. A file whose content is 6 and whose version says 5 is opened by a
        // schema-5 build rather than refused, and dies on `.strict()` naming an
        // unrecognised `cost` key — the outcome the bump was made to replace with
        // "update Sequence".
        // ⚠ The CURRENT schema, not a literal 6: a file states the schema it was last written in,
        //   and 7 (§12.1's reports) would otherwise fail this for being newer, not older.
        assert_eq!(
            back["schemaVersion"], AMSQ_SCHEMA,
            "a schema-6 programme was stamped with an older version"
        );
    }

    #[test]
    fn saving_twice_replaces_rather_than_accumulates() {
        // The obvious way to lose a programme: INSERT without clearing, so every
        // save doubles the sheet and the second open shows each task twice.
        let path = tmp("resave");
        let p = path.to_string_lossy().into_owned();
        amsq_write(p.clone(), doc()).unwrap();
        amsq_write(p.clone(), doc()).unwrap();
        let back = read_back(&path);
        assert_eq!(back["sheet"]["rows"].as_array().unwrap().len(), 3, "rows accumulated across saves");
        assert_eq!(back["sheet"]["columns"].as_array().unwrap().len(), 2);

        // And a shrinking sheet really shrinks — deleted rows must not linger.
        let mut smaller: serde_json::Value = serde_json::from_str(&doc()).unwrap();
        smaller["sheet"]["rows"] = serde_json::json!([
            { "id": "row_a", "parentId": null, "cells": { "col_name": "Only one left" } }
        ]);
        amsq_write(p, smaller.to_string()).unwrap();
        let back = read_back(&path);
        assert_eq!(back["sheet"]["rows"].as_array().unwrap().len(), 1, "a deleted row survived the save");
    }

    #[test]
    fn cell_content_survives_quotes_newlines_and_unicode() {
        // Cells go through SQLite as JSON strings. Quoting bugs here corrupt a
        // programme silently, and task names really do contain all of these.
        let path = tmp("weird");
        let mut d: serde_json::Value = serde_json::from_str(&doc()).unwrap();
        let nasty = "M&E \"first fix\" — 50% ≤ 2m³\nline two\t<tab>\u{1F3D7}";
        d["sheet"]["rows"][1]["cells"]["col_name"] = serde_json::json!(nasty);
        d["sheet"]["name"] = serde_json::json!("O'Brien & Sons — Phase 1");
        amsq_write(path.to_string_lossy().into_owned(), d.to_string()).unwrap();

        let back = read_back(&path);
        assert_eq!(back["sheet"]["rows"][1]["cells"]["col_name"], nasty);
        assert_eq!(back["sheet"]["name"], "O'Brien & Sons — Phase 1");
    }

    #[test]
    fn a_missing_file_is_none_not_an_error() {
        // Opening a path that isn't there is an ordinary outcome (a stale recent
        // -files entry), not a failure the UI should show as a crash.
        let mut p = std::env::temp_dir();
        p.push("amsq_test_definitely_not_here.ammg");
        let _ = std::fs::remove_file(&p);
        assert_eq!(amsq_read(p.to_string_lossy().into_owned()), Ok(None));
    }

    #[test]
    fn a_file_that_is_not_a_programme_is_refused_by_message() {
        // Someone will open a .db, a .sqlite, or a renamed download.
        let mut p = std::env::temp_dir();
        p.push(format!("amsq_test_foreign_{}.ammg", std::process::id()));
        let _ = std::fs::remove_file(&p);
        let conn = Connection::open(&p).unwrap();
        conn.execute_batch("CREATE TABLE unrelated (x INTEGER);").unwrap();
        drop(conn);

        let err = amsq_read(p.to_string_lossy().into_owned()).unwrap_err();
        assert!(
            err.contains("not an Amalgative Sequence document"),
            "unhelpful message for a foreign file: {err}"
        );
    }

    #[test]
    fn a_document_without_a_sheet_is_refused_before_touching_the_file() {
        let path = tmp("no_sheet");
        let err = amsq_write(
            path.to_string_lossy().into_owned(),
            serde_json::json!({ "schemaVersion": 1 }).to_string(),
        )
        .unwrap_err();
        assert!(err.contains("no sheet"), "unexpected message: {err}");
    }

    fn history_entry(id: &str, at: i64, row: &str) -> serde_json::Value {
        serde_json::json!({ "id": id, "at": at, "author": "ann@x", "kind": "cell",
                            "rowId": row, "columnId": "col_name",
                            "before": "old", "after": "new" })
    }

    fn doc_with_history(entries: Vec<serde_json::Value>) -> String {
        let mut d: serde_json::Value = serde_json::from_str(&doc()).unwrap();
        d["history"] = serde_json::json!(entries);
        d.to_string()
    }

    fn comment(id: &str, at: i64, row: Option<&str>, body: &str) -> serde_json::Value {
        serde_json::json!({
            "id": id,
            "at": at,
            "rowId": row,
            "parentId": null,
            "author": "ann@x",
            "body": body,
            "reactions": {},
        })
    }

    fn doc_with_comments(comments: Vec<serde_json::Value>) -> String {
        let mut d: serde_json::Value = serde_json::from_str(&doc()).unwrap();
        d["comments"] = serde_json::json!(comments);
        d.to_string()
    }

    #[test]
    fn comments_round_trip_with_their_payload_untouched() {
        let path = tmp("comment_round_trip");
        amsq_write(
            path.to_string_lossy().into_owned(),
            doc_with_comments(vec![
                comment("c1", 100, Some("row_a"), "is this the right pour?"),
                comment("c2", 200, None, "sheet-level note"),
            ]),
        )
        .expect("write failed");

        let back = read_back(&path);
        let c = back["comments"].as_array().expect("no comments came back");
        assert_eq!(c.len(), 2);
        // Oldest first, and the opaque payload survives verbatim (A15).
        assert_eq!(c[0]["id"], "c1");
        assert_eq!(c[0]["body"], "is this the right pour?");
        assert_eq!(c[0]["author"], "ann@x");
    }

    #[test]
    fn a_sheet_level_comment_keeps_a_NULL_row_rather_than_an_empty_string() {
        // Section 13.1 has a sheet-level conversation as well as per-row threads.
        // An empty string would make it look like a thread on a row with a blank id.
        let path = tmp("comment_sheet_level");
        amsq_write(
            path.to_string_lossy().into_owned(),
            doc_with_comments(vec![comment("c1", 100, None, "about the whole programme")]),
        )
        .expect("write failed");

        let back = read_back(&path);
        assert!(back["comments"][0]["rowId"].is_null(), "the sheet thread gained a row id");
    }

    #[test]
    fn an_edited_comment_is_REPLACED_on_save_not_ignored() {
        // The rule that separates comments from history. History uses INSERT OR
        // IGNORE because an entry is an immutable fact; a comment is mutable, so
        // IGNORE here would make the first version of every comment permanent --
        // an edit would appear to work until the file was reopened.
        let path = tmp("comment_edit");
        amsq_write(
            path.to_string_lossy().into_owned(),
            doc_with_comments(vec![comment("c1", 100, Some("row_a"), "first wording")]),
        )
        .expect("write failed");

        // The control: it really did land the first time.
        assert_eq!(read_back(&path)["comments"][0]["body"], "first wording");

        amsq_write(
            path.to_string_lossy().into_owned(),
            doc_with_comments(vec![comment("c1", 100, Some("row_a"), "second wording")]),
        )
        .expect("second write failed");

        let back = read_back(&path);
        let c = back["comments"].as_array().unwrap();
        assert_eq!(c.len(), 1, "the edit created a duplicate instead of replacing");
        assert_eq!(c[0]["body"], "second wording", "the edit was ignored -- INSERT OR IGNORE?");
    }

    #[test]
    fn a_schema_4_file_GAINS_comments_on_the_next_save() {
        // A file written before schema 5 has no `sheet_comment` table at all. The
        // new TABLE is created by CREATE TABLE IF NOT EXISTS -- which is the right
        // tool here and was the wrong one for `order_key`, a new COLUMN.
        let path = tmp("comment_upgrade");
        amsq_write(path.to_string_lossy().into_owned(), doc()).expect("write failed");
        assert_eq!(read_back(&path)["comments"].as_array().unwrap().len(), 0);

        amsq_write(
            path.to_string_lossy().into_owned(),
            doc_with_comments(vec![comment("c1", 100, Some("row_a"), "later")]),
        )
        .expect("second write failed");

        let back = read_back(&path);
        // ⚠ `AMSQ_SCHEMA` — the claim is "a save restates the CURRENT version", and
        // a literal turns it into "a save writes 5", which stops being that claim
        // the next time it is bumped. See `a_schema_1_file_reads_back_...`.
        assert_eq!(back["schemaVersion"], AMSQ_SCHEMA);
        assert_eq!(back["comments"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn history_round_trips_newest_first() {
        let path = tmp("history_round_trip");
        amsq_write(
            path.to_string_lossy().into_owned(),
            doc_with_history(vec![history_entry("h1", 100, "row_a"), history_entry("h2", 200, "row_b")]),
        )
        .expect("write failed");

        let back = read_back(&path);
        let h = back["history"].as_array().expect("no history came back");
        assert_eq!(h.len(), 2);
        // Newest first, and the opaque payload survives untouched (A15).
        assert_eq!(h[0]["id"], "h2");
        assert_eq!(h[0]["before"], "old");
        assert_eq!(h[0]["author"], "ann@x");
        assert_eq!(back["historyTotal"], 2);
    }

    #[test]
    fn history_is_appended_and_never_rewritten() {
        // ⚠⚠ THE data-loss case. The frontend keeps a BOUNDED log, so a save that
        // rewrote this table from what it holds would silently destroy the older
        // half of a long-lived programme's history — and it would look exactly like
        // nothing happening.
        let path = tmp("history_append");
        let p = path.to_string_lossy().into_owned();
        amsq_write(p.clone(), doc_with_history(vec![history_entry("h1", 100, "row_a")])).unwrap();
        // A later save carrying only NEWER entries, as a capped log would.
        amsq_write(p.clone(), doc_with_history(vec![history_entry("h2", 200, "row_b")])).unwrap();

        let back = read_back(&path);
        assert_eq!(back["historyTotal"], 2, "an earlier entry was lost on the second save");
        let ids: Vec<&str> = back["history"].as_array().unwrap().iter().map(|e| e["id"].as_str().unwrap()).collect();
        assert!(ids.contains(&"h1") && ids.contains(&"h2"));
    }

    #[test]
    fn re_saving_the_same_entry_is_idempotent() {
        // A history entry is an immutable fact, so `INSERT OR IGNORE` on its id must
        // make a repeated save a no-op rather than a duplicate or an error.
        let path = tmp("history_idempotent");
        let p = path.to_string_lossy().into_owned();
        let same = doc_with_history(vec![history_entry("h1", 100, "row_a")]);
        amsq_write(p.clone(), same.clone()).unwrap();
        amsq_write(p.clone(), same).unwrap();
        assert_eq!(read_back(&path)["historyTotal"], 1);
    }

    #[test]
    fn a_schema_3_file_reads_as_having_no_history_and_is_not_written_to() {
        // ⚠ Opening a programme somebody sent you must never write to their file, so
        // the table is PROBED rather than created on read — the same rule
        // `order_key` follows. An absent table is an empty history, which is the
        // truthful answer for that file.
        let path = tmp("history_schema3");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_version (version INTEGER NOT NULL);
             INSERT INTO schema_version (version) VALUES (3);
             CREATE TABLE document (key TEXT PRIMARY KEY, value TEXT);
             INSERT INTO document (key, value) VALUES ('sheetMeta', '{}');
             CREATE TABLE sheet_column (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, data TEXT NOT NULL);
             CREATE TABLE sheet_row (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, parent_id TEXT, order_key TEXT, cells TEXT NOT NULL);",
        )
        .unwrap();
        drop(conn);

        let back = read_back(&path);
        assert_eq!(back["history"].as_array().unwrap().len(), 0);
        assert_eq!(back["historyTotal"], 0);

        // And the read did not create the table.
        let conn = Connection::open(&path).unwrap();
        let exists: bool = conn
            .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sheet_history'")
            .and_then(|mut s| s.exists([]))
            .unwrap();
        assert!(!exists, "reading somebody else's file created a table in it");
    }

    #[test]
    fn a_schema_3_file_GAINS_history_on_the_next_save() {
        // The counterpart: `CREATE TABLE IF NOT EXISTS` is the right migration for a
        // new TABLE, where it was the WRONG one for `order_key`, a new column.
        let path = tmp("history_upgrade");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_version (version INTEGER NOT NULL);
             INSERT INTO schema_version (version) VALUES (3);
             CREATE TABLE document (key TEXT PRIMARY KEY, value TEXT);
             CREATE TABLE sheet_column (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, data TEXT NOT NULL);
             CREATE TABLE sheet_row (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, parent_id TEXT, order_key TEXT, cells TEXT NOT NULL);",
        )
        .unwrap();
        drop(conn);

        amsq_write(
            path.to_string_lossy().into_owned(),
            doc_with_history(vec![history_entry("h1", 100, "row_a")]),
        )
        .expect("saving an older file failed");

        let back = read_back(&path);
        // ⚠ `AMSQ_SCHEMA`, not a literal — same reason as the sibling upgrade tests.
        assert_eq!(
            back["schemaVersion"], AMSQ_SCHEMA,
            "the file still claims its old schema"
        );
        assert_eq!(back["historyTotal"], 1);
    }

    #[test]
    fn the_history_read_limit_matches_the_frontend_cap() {
        // A Rust limit larger than the store's cap would hand back entries the
        // frontend drops on arrival and count them as loaded.
        let ts = std::fs::read_to_string("../src/state/historyStore.ts")
            .expect("cannot read src/state/historyStore.ts");
        let line = ts
            .lines()
            .find(|l| l.contains("HISTORY_LIMIT ="))
            .expect("HISTORY_LIMIT not found");
        let n: i64 = line
            .split('=')
            .nth(1)
            .and_then(|s| s.trim().trim_end_matches(';').parse().ok())
            .expect("could not parse HISTORY_LIMIT");
        assert_eq!(n, HISTORY_READ_LIMIT, "the Rust read limit and the store cap disagree");
    }

    #[test]
    fn the_rust_and_typescript_schema_versions_agree() {
        // AMSQ_SCHEMA here and AMSQ_SCHEMA_VERSION in src/io/amsq.ts must move
        // together — the comment says so, and nothing enforced it.
        let ts = std::fs::read_to_string("../src/io/amsq.ts").expect("cannot read src/io/amsq.ts");
        let line = ts
            .lines()
            .find(|l| l.contains("AMSQ_SCHEMA_VERSION ="))
            .expect("AMSQ_SCHEMA_VERSION not found in src/io/amsq.ts");
        let n: i64 = line
            .split('=')
            .nth(1)
            .and_then(|s| s.trim().trim_end_matches(';').parse().ok())
            .expect("could not parse AMSQ_SCHEMA_VERSION");
        assert_eq!(AMSQ_SCHEMA, n, "Rust and TypeScript .ammg schema versions have drifted");
    }

    /// ⚠ The config NAME crosses the IPC boundary, so it is attacker-shaped
    /// input in the same way a filename from a web form is. These are the cases
    /// that would write outside the app's own config directory.
    #[test]
    fn a_config_name_cannot_escape_the_config_directory() {
        for bad in [
            "../secrets",
            "../../.ssh/authorized_keys",
            "a/b",
            "a\\b",
            "..",
            ".",
            "with.dot",
            "Upper",
            "has space",
            "",
        ] {
            assert!(
                safe_config_name(bad).is_err(),
                "{bad:?} was accepted as a config name"
            );
        }
    }

    #[test]
    fn an_ordinary_config_name_is_accepted_and_gains_json() {
        // The control: the guard must not be so strict that nothing works.
        assert_eq!(safe_config_name("recent").unwrap(), "recent.json");
        assert_eq!(safe_config_name("output-templates").unwrap(), "output-templates.json");
        assert_eq!(safe_config_name("a_b2").unwrap(), "a_b2.json");
    }

    #[test]
    fn a_refused_name_says_so_rather_than_being_sanitised() {
        // Silently writing to a DIFFERENT file than the caller asked for is its
        // own bug — worse than an error, because nothing surfaces it.
        let err = safe_config_name("../evil").unwrap_err();
        assert!(err.contains("../evil"), "the message should name what was refused: {err}");
    }

    #[test]
    fn an_over_long_name_is_refused() {
        assert!(safe_config_name(&"a".repeat(65)).is_err());
        assert!(safe_config_name(&"a".repeat(64)).is_ok());
    }

    /// ⛔⛔ THE DESKTOP AND THE WEB WRITE THE SAME FILE — owner's ruling, 2026-09-23.
    ///
    /// `src/io/amsqSqlite.ts` is a port of `amsq_write` / `amsq_read` for the browser. This reads
    /// the file THE WEB wrote (`written-by-web.amsq`) and requires the same answer the TypeScript
    /// side requires of the file written HERE (`written-by-desktop.amsq`) — both must read back as
    /// `amsq-parity-read.json`. ⚠ It runs under `cargo test` only; `npm test` runs the other half.
    ///
    /// ▶ `AMSQ_REGENERATE_FIXTURE=1 cargo test amsq_parity_fixtures` rewrites the desktop fixture.
    #[test]
    fn amsq_parity_fixtures() {
        let dir = std::path::Path::new("../src/io/fixtures");
        let read_json = |p: &std::path::Path| -> serde_json::Value {
            serde_json::from_str(&std::fs::read_to_string(p).expect("fixture missing")).unwrap()
        };
        let expected = read_json(&dir.join("amsq-parity-read.json"));

        // The desktop writes the parity document…
        let ours = tmp("parity_desktop");
        let doc = std::fs::read_to_string(dir.join("amsq-parity-doc.json")).unwrap();
        amsq_write(ours.to_string_lossy().into(), doc).unwrap();
        let back: serde_json::Value =
            serde_json::from_str(&amsq_read(ours.to_string_lossy().into()).unwrap().unwrap()).unwrap();
        assert_eq!(back, expected, "the desktop does not read its own parity file as expected");
        if std::env::var("AMSQ_REGENERATE_FIXTURE").as_deref() == Ok("1") {
            std::fs::copy(&ours, dir.join("written-by-desktop.amsq")).unwrap();
        }

        // …and reads the one the WEB wrote, from a copy: opening a fixture must not change it.
        let theirs = tmp("parity_web");
        std::fs::copy(dir.join("written-by-web.amsq"), &theirs).unwrap();
        let web: serde_json::Value =
            serde_json::from_str(&amsq_read(theirs.to_string_lossy().into()).unwrap().unwrap()).unwrap();
        assert_eq!(web, expected, "the desktop reads the web's file differently");
    }
}
