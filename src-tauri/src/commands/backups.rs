// §19's automatic backups — whole `.amsq` files in the app's DATA folder.
//
// ⛔ Owner's ruling, 2026-09-24: a backup is taken on every save, kept per schedule, and pruned to
// the last 5 plus 7 daily and 4 weekly. The frontend DECIDES which to keep
// (`src/engine/backupRetention.ts`, pure, tested with fixed clocks); these commands only take,
// list, read and delete, so the retention rule has one home.
//
// Layout: `<app data>/backups/<schedule id>/<backup id>.amsq`. The schedule id is the sheet's own
// id, which is written inside the file — so a renamed or moved file keeps its backups. The backup
// id is a UTC timestamp the frontend mints (`backupIdFor`), which sorts as text.
//
// ⚠⚠ BOTH NAMES CROSS THE IPC BOUNDARY AND BECOME PATH SEGMENTS, so both are refused unless they
// are plain `[A-Za-z0-9_-]` — `safe_config_name`'s rule and its reason: `backup_take("../..", …)`
// would otherwise write wherever it liked. Refused, never sanitised: filing under a DIFFERENT name
// than asked would split one schedule's backups in two without a word.
//
// ⚠ A backup is a WHOLE FILE — `VACUUM INTO` from the file just saved, so it carries the history
// and comments the app no longer holds, and then (for "Back up now" on a document with unsaved
// changes) `amsq_write` of what is on screen over that copy. It opens in any build that reads the
// schema. It is left in rollback-journal mode, not WAL, so it is one self-contained file.

use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OpenFlags};
use tauri::{AppHandle, Manager};

/// One backup, as the restore list shows it.
#[derive(serde::Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    /// The schedule it belongs to — the sheet id.
    pub key: String,
    /// Its own id, which is its UTC timestamp.
    pub id: String,
    /// Where it is, so the list can say and a restore can read it with `amsq_read`.
    pub path: String,
    /// Bytes on disk.
    pub size: u64,
    /// How many rows the schedule had. `None` when the file could not be read — reported, not hidden.
    pub rows: Option<i64>,
    /// The schedule's name as it was then.
    pub name: Option<String>,
}

/// A name that is safe to use as ONE path segment, or the reason it is not.
fn safe_segment(what: &str, name: &str) -> Result<String, String> {
    let ok = !name.is_empty()
        && name.len() <= 64
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        Ok(name.to_string())
    } else {
        Err(format!("\"{name}\" is not a valid backup {what} — letters, digits, - and _ only."))
    }
}

fn backups_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("backups"))
}

/// Read what the list shows from one file. A file that will not open still lists, with no rows.
fn entry_of(key: &str, path: &Path) -> BackupEntry {
    let id = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let (rows, name) = match Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY) {
        Ok(conn) => {
            let rows = conn.query_row("SELECT COUNT(*) FROM sheet_row", [], |r| r.get::<_, i64>(0)).ok();
            let name = conn
                .query_row("SELECT value FROM document WHERE key = 'sheetMeta'", [], |r| r.get::<_, String>(0))
                .ok()
                .and_then(|v| serde_json::from_str::<serde_json::Value>(&v).ok())
                .and_then(|v| v.get("name").and_then(|n| n.as_str()).map(str::to_string));
            (rows, name)
        }
        Err(_) => (None, None),
    };
    BackupEntry { key: key.to_string(), id, path: path.to_string_lossy().into_owned(), size, rows, name }
}

/// Take one backup into `root/<key>/<id>.amsq`. The testable half of `backup_take`.
fn take_into(root: &Path, key: &str, id: &str, source: Option<&str>, doc_json: Option<&str>) -> Result<BackupEntry, String> {
    let key = safe_segment("schedule id", key)?;
    let id = safe_segment("id", id)?;
    let dir = root.join(&key);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dest = dir.join(format!("{id}.amsq"));
    if dest.exists() {
        // ⚠ Refused rather than overwritten: a backup is never silently replaced by another.
        return Err(format!("A backup called {id} already exists."));
    }
    // ⚠ Built beside the destination under another name and renamed into place, so a crash half
    //   way leaves no half-written file in the list.
    let part = dir.join(format!("{id}.part"));
    let _ = std::fs::remove_file(&part);
    let part_str = part.to_string_lossy().into_owned();

    let built = (|| -> Result<(), String> {
        let mut wrote = false;
        if let Some(src) = source.filter(|s| Path::new(s).exists()) {
            let conn = Connection::open_with_flags(src, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
            conn.execute("VACUUM INTO ?1", params![part_str]).map_err(|e| e.to_string())?;
            wrote = true;
        }
        if let Some(json) = doc_json {
            // Over the copy when there is one: rows replaced, history appended, comments upserted —
            // exactly what a save would have done to the file.
            super::amsq_write(part_str.clone(), json.to_string())?;
            wrote = true;
        }
        if !wrote {
            return Err("There is nothing to back up: the schedule has no file yet and nothing was sent.".into());
        }
        // One self-contained file: out of WAL, so no `-wal` or `-shm` ever travels beside it.
        let conn = Connection::open(&part).map_err(|e| e.to_string())?;
        conn.query_row("PRAGMA journal_mode = DELETE", [], |_| Ok(())).map_err(|e| e.to_string())?;
        Ok(())
    })();
    if let Err(e) = built {
        let _ = std::fs::remove_file(&part);
        return Err(e);
    }
    std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    Ok(entry_of(&key, &dest))
}

/// Every backup of one schedule, or of every schedule when `key` is `None`. Unsorted — the frontend
/// orders by the instant in the id.
fn list_in(root: &Path, key: Option<&str>) -> Result<Vec<BackupEntry>, String> {
    let keys: Vec<String> = match key {
        Some(k) => vec![safe_segment("schedule id", k)?],
        None => match std::fs::read_dir(root) {
            Ok(rd) => rd
                .filter_map(|e| e.ok())
                .filter(|e| e.path().is_dir())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|k| safe_segment("schedule id", k).is_ok())
                .collect(),
            Err(_) => vec![], // no backups folder yet is an empty list, not an error
        },
    };
    let mut out = Vec::new();
    for k in keys {
        let Ok(rd) = std::fs::read_dir(root.join(&k)) else { continue };
        for e in rd.filter_map(|e| e.ok()) {
            let p = e.path();
            if p.extension().and_then(|x| x.to_str()) == Some("amsq") {
                out.push(entry_of(&k, &p));
            }
        }
    }
    Ok(out)
}

fn backup_path(root: &Path, key: &str, id: &str) -> Result<PathBuf, String> {
    Ok(root.join(safe_segment("schedule id", key)?).join(format!("{}.amsq", safe_segment("id", id)?)))
}

fn delete_in(root: &Path, key: &str, id: &str) -> Result<(), String> {
    let p = backup_path(root, key, id)?;
    for extra in ["-wal", "-shm", "-journal"] {
        let _ = std::fs::remove_file(PathBuf::from(format!("{}{extra}", p.to_string_lossy())));
    }
    match std::fs::remove_file(&p) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()), // already gone is the goal
        Err(e) => Err(e.to_string()),
    }
}

/// Take a backup. `source` is the file just saved (copied whole); `doc_json` is written over the
/// copy when the document on screen has changes the file does not.
#[tauri::command]
pub fn backup_take(app: AppHandle, key: String, id: String, source: Option<String>, doc_json: Option<String>) -> Result<BackupEntry, String> {
    take_into(&backups_root(&app)?, &key, &id, source.as_deref(), doc_json.as_deref())
}

#[tauri::command]
pub fn backup_list(app: AppHandle, key: Option<String>) -> Result<Vec<BackupEntry>, String> {
    list_in(&backups_root(&app)?, key.as_deref())
}

#[tauri::command]
pub fn backup_delete(app: AppHandle, key: String, id: String) -> Result<(), String> {
    delete_in(&backups_root(&app)?, &key, &id)
}

/// A backup's bytes, base64 — for "Back up now", which hands the person a copy to keep.
#[tauri::command]
pub fn backup_bytes(app: AppHandle, key: String, id: String) -> Result<String, String> {
    use base64::Engine;
    let bytes = std::fs::read(backup_path(&backups_root(&app)?, &key, &id)?).map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn root(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("amsq_backups_{}_{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        p
    }

    fn doc(rows: usize, name: &str) -> String {
        let rows: Vec<serde_json::Value> = (0..rows)
            .map(|i| serde_json::json!({ "id": format!("row_{i}"), "parentId": null, "order": format!("n{i}"), "cells": { "col_name": format!("Task {i}") } }))
            .collect();
        serde_json::json!({
            "schemaVersion": super::super::AMSQ_SCHEMA,
            "writtenBy": "test",
            "sheet": { "id": "sht_abc", "name": name, "columns": [{ "id": "col_name", "name": "Task name", "type": "text" }], "rows": rows },
            "history": [{ "id": "hist_1", "at": 1, "rowId": "row_0", "kind": "edit" }],
            "comments": []
        })
        .to_string()
    }

    #[test]
    fn a_backup_copies_the_saved_file_whole_and_lists_its_rows_and_name() {
        let r = root("copy");
        std::fs::create_dir_all(&r).unwrap();
        let saved = r.join("saved.amsq");
        super::super::amsq_write(saved.to_string_lossy().into_owned(), doc(3, "Ground floor")).unwrap();

        let e = take_into(&r.join("backups"), "sht_abc", "20260924T100000000Z", Some(&saved.to_string_lossy()), None).unwrap();
        assert_eq!(e.rows, Some(3));
        assert_eq!(e.name.as_deref(), Some("Ground floor"));
        assert!(e.size > 0);
        // ⚠ It opens as a document in its own right — the whole point of a whole-file backup.
        let json = super::super::amsq_read(e.path.clone()).unwrap().expect("the backup reads");
        let v: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(v["sheet"]["rows"].as_array().unwrap().len(), 3);
        assert_eq!(v["history"].as_array().unwrap().len(), 1, "the file's history travels with the backup");
        // ⚠ Out of WAL: nothing travels beside it.
        assert!(!PathBuf::from(format!("{}-wal", e.path)).exists());
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn unsaved_changes_are_written_over_the_copy() {
        let r = root("over");
        std::fs::create_dir_all(&r).unwrap();
        let saved = r.join("saved.amsq");
        super::super::amsq_write(saved.to_string_lossy().into_owned(), doc(2, "Before")).unwrap();
        let e = take_into(&r.join("b"), "sht_abc", "20260924T100000000Z", Some(&saved.to_string_lossy()), Some(&doc(5, "After"))).unwrap();
        assert_eq!(e.rows, Some(5));
        assert_eq!(e.name.as_deref(), Some("After"));
        // And the saved file itself is untouched.
        let saved_back: serde_json::Value = serde_json::from_str(&super::super::amsq_read(saved.to_string_lossy().into_owned()).unwrap().unwrap()).unwrap();
        assert_eq!(saved_back["sheet"]["rows"].as_array().unwrap().len(), 2);
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn a_never_saved_document_backs_up_from_what_was_sent() {
        let r = root("unsaved");
        let e = take_into(&r, "sht_abc", "20260924T100000000Z", None, Some(&doc(4, "New"))).unwrap();
        assert_eq!(e.rows, Some(4));
        assert!(take_into(&r, "sht_abc", "20260924T100000001Z", None, None).is_err(), "nothing to back up is refused, not an empty file");
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn a_name_that_could_escape_the_folder_is_refused() {
        let r = root("escape");
        for bad in ["..", "../x", "a/b", "a\\b", "", "sht abc"] {
            assert!(take_into(&r, bad, "20260924T100000000Z", None, Some(&doc(1, "x"))).is_err(), "key {bad:?} was accepted");
            assert!(take_into(&r, "sht_abc", bad, None, Some(&doc(1, "x"))).is_err(), "id {bad:?} was accepted");
        }
        assert!(delete_in(&r, "..", "x").is_err());
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn an_existing_backup_is_never_overwritten() {
        let r = root("twice");
        take_into(&r, "sht_abc", "20260924T100000000Z", None, Some(&doc(1, "x"))).unwrap();
        assert!(take_into(&r, "sht_abc", "20260924T100000000Z", None, Some(&doc(2, "y"))).is_err());
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn the_list_is_per_schedule_or_everything_and_delete_removes_one() {
        let r = root("list");
        take_into(&r, "sht_a", "20260924T100000000Z", None, Some(&doc(1, "A"))).unwrap();
        take_into(&r, "sht_a", "20260924T110000000Z", None, Some(&doc(2, "A"))).unwrap();
        take_into(&r, "sht_b", "20260924T120000000Z", None, Some(&doc(3, "B"))).unwrap();
        assert_eq!(list_in(&r, Some("sht_a")).unwrap().len(), 2);
        assert_eq!(list_in(&r, None).unwrap().len(), 3);
        assert!(list_in(&root("none"), None).unwrap().is_empty(), "no folder yet is an empty list");

        delete_in(&r, "sht_a", "20260924T100000000Z").unwrap();
        let left = list_in(&r, Some("sht_a")).unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].id, "20260924T110000000Z");
        delete_in(&r, "sht_a", "20260924T100000000Z").expect("deleting what is already gone is fine");
        let _ = std::fs::remove_dir_all(&r);
    }
}
