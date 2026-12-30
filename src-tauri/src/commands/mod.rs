// Generic config + file commands. Forked from Draft's src-tauri/src/commands/mod.rs,
// keeping only the parts with no domain in them — the .amdr/sqlite half did not come.
//
// See plan.md A1: everything the two shells disagree about lives behind the platform
// adapter (src/platform), and these are its Tauri implementations.

// §12.7's typeface, read from the fonts the machine already has.
pub mod fonts;
// §19's automatic backups, in the app's data folder.
pub mod backups;

pub mod amsq;
pub mod config;
pub mod deep_link;
pub mod fs;
pub mod lan_discovery;

pub use amsq::*;
pub use config::*;
pub use deep_link::*;
pub use fs::*;

static NEXT_WINDOW_SEQ: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(1);

#[tauri::command]
pub fn open_new_window(app: tauri::AppHandle) -> Result<String, String> {
    let seq = NEXT_WINDOW_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let label = format!("sequence-win-{}", seq);
    tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App("index.html".into()))
        .title("Amalgative Sequence")
        .inner_size(1280.0, 800.0)
        .min_inner_size(800.0, 600.0)
        .build()
        .map_err(|e| format!("Failed to open new window: {}", e))?;
    Ok(label)
}

/// Promote Flatpak installs (`/app/...` or `FLATPAK_ID` set) from `"dev"` to `"package"`
/// without modifying the vendored `updater.rs`.
pub(crate) fn normalize_install_source(base: String, flatpak_id_set: bool, exe: Option<&str>) -> String {
    if base == "dev" && (flatpak_id_set || exe.is_some_and(|p| p.starts_with("/app/"))) {
        return "package".to_string();
    }
    base
}

#[tauri::command]
pub fn sequence_install_source() -> String {
    let exe = std::env::current_exe()
        .ok()
        .map(|p| p.to_string_lossy().into_owned());
    normalize_install_source(
        crate::updater::install_source(),
        std::env::var_os("FLATPAK_ID").is_some(),
        exe.as_deref(),
    )
}

#[cfg(test)]
mod install_source_flatpak_tests {
    use super::normalize_install_source;

    #[test]
    fn flatpak_env_or_app_prefix_reports_package_install() {
        assert_eq!(
            normalize_install_source(
                "dev".to_string(),
                true,
                Some("/app/opt/amalgative-sequence/usr/bin/amalgative-sequence"),
            ),
            "package"
        );
        assert_eq!(
            normalize_install_source(
                "dev".to_string(),
                false,
                Some("/app/opt/amalgative-sequence/usr/bin/amalgative-sequence"),
            ),
            "package"
        );
        assert_eq!(
            normalize_install_source("dev".to_string(), true, None),
            "package"
        );
    }

    #[test]
    fn non_flatpak_sources_pass_through_unchanged() {
        assert_eq!(
            normalize_install_source(
                "dev".to_string(),
                false,
                Some("/home/user/target/debug/amalgative-sequence"),
            ),
            "dev"
        );
        assert_eq!(
            normalize_install_source(
                "appimage".to_string(),
                true,
                Some("/tmp/.mount_seq/usr/bin/amalgative-sequence"),
            ),
            "appimage"
        );
        assert_eq!(
            normalize_install_source(
                "package".to_string(),
                false,
                Some("/usr/bin/amalgative-sequence"),
            ),
            "package"
        );
    }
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
#[cfg(test)]
#[allow(non_snake_case)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use std::path::PathBuf;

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

    #[test]
    fn a_saved_view_s_board_and_calendar_settings_survive_the_desktop_round_trip() {
        // Schema 10's saved-view `board` and `calendar` settings: written and kept verbatim inside
        // `sheetMeta` (`src/model/view.ts`), so a desktop save must preserve them cleanly.
        let path = tmp("view_settings");
        let mut d: serde_json::Value = serde_json::from_str(&doc()).unwrap();
        d["schemaVersion"] = serde_json::json!(AMSQ_SCHEMA);
        let board = serde_json::json!({ "lanes": "col_status", "swimlanes": { "by": "people" } });
        let calendar = serde_json::json!({ "person": { "show": "person", "resourceId": "res_alice" } });
        d["sheet"]["views"] = serde_json::json!([{
            "id": "viw_1", "name": "Site board", "type": "board", "sheetId": "sheet_1",
            "board": board, "calendar": calendar
        }]);
        amsq_write(path.to_string_lossy().into_owned(), d.to_string()).unwrap();

        let back = read_back(&path);
        assert_eq!(back["sheet"]["views"][0]["board"], board, "a view's board settings did not survive a desktop save");
        assert_eq!(back["sheet"]["views"][0]["calendar"], calendar, "a view's calendar person did not survive a desktop save");
    }

    #[test]
    fn multi_sheet_and_project_settings_round_trip() {
        let p = tmp("multi_sheet_proj");
        let doc = serde_json::json!({
            "schemaVersion": 9,
            "writtenAt": "2026-12-01T00:00:00Z",
            "writtenBy": "Tester",
            "sheet": {
                "id": "s1",
                "name": "Phase 1",
                "columns": [{ "id": "c1", "name": "Task", "type": "text" }],
                "rows": [{ "id": "r1", "order": 1, "indent": 0, "cells": { "c1": "Kickoff" } }]
            },
            "sheets": [
                {
                    "id": "s1",
                    "name": "Phase 1",
                    "columns": [{ "id": "c1", "name": "Task", "type": "text" }],
                    "rows": [{ "id": "r1", "order": 1, "indent": 0, "cells": { "c1": "Kickoff" } }]
                },
                {
                    "id": "s2",
                    "name": "Phase 2",
                    "columns": [{ "id": "c1", "name": "Task", "type": "text" }],
                    "rows": [{ "id": "r2", "order": 1, "indent": 0, "cells": { "c1": "Handover" } }]
                }
            ],
            "projectSettings": {
                "quality.highDays": {
                    "value": 18,
                    "by": "Planner",
                    "at": "2026-12-01T00:00:00Z",
                    "policy": false
                }
            },
            "history": [],
            "comments": []
        });
        amsq_write(p.to_string_lossy().into(), doc.to_string()).unwrap();
        let back: serde_json::Value =
            serde_json::from_str(&amsq_read(p.to_string_lossy().into()).unwrap().unwrap()).unwrap();
        let sheets = back.get("sheets").and_then(|v| v.as_array()).expect("sheets array missing");
        assert_eq!(sheets.len(), 2);
        assert_eq!(sheets[1]["name"], "Phase 2");
        assert_eq!(back["projectSettings"]["quality.highDays"]["value"], 18);
    }
}

