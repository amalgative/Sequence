use rusqlite::{params, Connection};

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
/// 9 — §4.11's hammock system column (`0.7.0`–`0.8.2`).
/// 10 — merges `resourceCalendars`, `recurrences`, `scenario.recurrences`, and saved-view
///      `board`/`calendar` settings onto shipped schema 9 sheet metadata (verbatim in `document`).
pub(super) const AMSQ_SCHEMA: i64 = 10; // mirrors AMSQ_SCHEMA_VERSION in src/io/amsq.ts

/// How many history entries a read hands back — the newest this many.
///
/// ⚠ Matches `HISTORY_LIMIT` in `src/state/historyStore.ts`. The two are checked
/// against each other by a test, because a Rust limit larger than the frontend's cap
/// would hand back entries the store immediately drops and count them as "loaded".
pub(super) const HISTORY_READ_LIMIT: i64 = 5000;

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
pub(super) fn ensure_amsq_schema(conn: &Connection) -> Result<(), String> {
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
    if let Some(sheets) = doc.get("sheets").and_then(|s| s.as_array()) {
        if sheets.len() > 1 {
            tx.execute(
                "INSERT INTO document (key, value) VALUES (?1, ?2)",
                params!["projectSheets", serde_json::Value::Array(sheets.clone()).to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    if let Some(ps) = doc.get("projectSettings").and_then(|p| p.as_object()) {
        if !ps.is_empty() {
            tx.execute(
                "INSERT INTO document (key, value) VALUES (?1, ?2)",
                params!["projectSettings", serde_json::Value::Object(ps.clone()).to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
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

    let mut out = serde_json::json!({
        "schemaVersion": version,
        "writtenBy": get("writtenBy").unwrap_or(serde_json::json!("")),
        "sheet": sheet,
        "history": history,
        "historyTotal": history_total,
        "comments": comments,
    });
    if let Some(out_obj) = out.as_object_mut() {
        if let Some(serde_json::Value::Array(sheets)) = get("projectSheets") {
            if sheets.len() > 1 {
                out_obj.insert("sheets".into(), serde_json::Value::Array(sheets));
            }
        }
        if let Some(serde_json::Value::Object(ps)) = get("projectSettings") {
            if !ps.is_empty() {
                out_obj.insert("projectSettings".into(), serde_json::Value::Object(ps));
            }
        }
    }

    Ok(Some(out.to_string()))
}

