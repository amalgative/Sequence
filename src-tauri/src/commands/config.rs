use std::path::PathBuf;
use tauri::{AppHandle, Manager};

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
pub(super) fn safe_config_name(name: &str) -> Result<String, String> {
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

