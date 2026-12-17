use std::path::PathBuf;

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

/// Read a local file up to 10 MiB as base64 (used by File Explorer panel drag/attach).
#[tauri::command]
pub fn read_file_bytes(path: String) -> Result<String, String> {
    use base64::Engine;
    const MAX_READ_BYTES: u64 = 10 * 1024 * 1024;
    let meta = std::fs::metadata(&path).map_err(|e| format!("{path}: {e}"))?;
    if !meta.is_file() {
        return Err(format!("{path}: not a file"));
    }
    if meta.len() > MAX_READ_BYTES {
        return Err(format!("{path}: file exceeds 10 MB attachment limit"));
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("{path}: {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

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
