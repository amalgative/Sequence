//! The macOS system menu bar, rendered from the tree the frontend already draws.
//!
//! # ⛔⛔ THIS MODULE DECLARES NO MENUS
//!
//! Every label, every item and every structural decision arrives in [`set_app_menu`]'s argument.
//! Nothing here names a command, and nothing here decides what is visible — `visibleMenuTree()` in
//! `ui/MenuBar.tsx` did that, once, for both renderers. **A second declaration is the two-copies
//! defect this family keeps paying for**: Redline's `toolList.ts` advertised a Stamp shortcut its
//! keymap never bound, because the two lists were written twice and drifted apart.
//!
//! So the system bar hides exactly what the in-window bar hides — a workspace profile's hidden
//! menus, `spec.md` §18.3's *"a hidden panel hides its menu too"*, unbuilt items on a release
//! channel — because all of that happened before this module saw the tree.
//!
//! # ⚠ THE ACTION NEVER LEAVES THE FRONTEND
//!
//! A chosen item emits its ID back to the webview and nothing else. Dispatch belongs to the
//! conductor, which is where every other surface dispatches; a menu invoking actions from Rust
//! would be a second door into the registry with its own idea of what is permitted.
//!
//! # ⚠⚠ COMPILED EVERYWHERE, CALLED ONLY ON macOS
//!
//! `generate_handler!` does not accept `#[cfg]` on its entries, so gating the MODULE is a build
//! error on the other platforms rather than a smaller binary. The gate is at the CALL SITE, in
//! `ui/nativeMenu.ts`. Windows and Linux keep the in-window bar, which is their convention.

use serde::Deserialize;
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager};

// ⚠ Concrete `AppHandle` (the default `Wry` runtime), not a generic `R: Runtime`. The menu builders
// want `M: Manager<R>`, which a bare `R` cannot satisfy, and this application has exactly one
// runtime — a generic signature here buys nothing and costs a bound nobody can discharge.

/// One row, as the frontend serialised it. ⚠ Ids are POSITIONAL (`m0.i3.i1`) and opaque here.
#[derive(Debug, Deserialize)]
pub struct NativeItem {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub items: Option<Vec<NativeItem>>,
    pub enabled: bool,
}

/// Build one submenu's contents into `b`.
///
/// ⚠ An empty label is a SEPARATOR — `MENUS` uses `{action: null, label: undefined}` for one, and
/// the frontend serialises that as an empty string rather than inventing a kind. Dropping them
/// instead would silently restructure the menu.
fn fill<'a>(
    app: &'a AppHandle,
    b: SubmenuBuilder<'a, tauri::Wry, AppHandle>,
    items: &[NativeItem],
) -> Result<tauri::menu::Submenu<tauri::Wry>, tauri::Error> {
    let mut b = b;
    for it in items {
        if it.label.is_empty() && it.items.is_none() {
            b = b.separator();
            continue;
        }
        match &it.items {
            Some(children) => {
                let sub = SubmenuBuilder::new(app, &it.label);
                b = b.item(&fill(app, sub, children)?);
            }
            None => {
                let mi = MenuItemBuilder::with_id(it.id.clone(), &it.label)
                    .enabled(it.enabled)
                    .build(app)?;
                b = b.item(&mi);
            }
        }
    }
    b.build()
}

/// Replace the application menu with `menus`.
///
/// ⚠ Called on every change of the tree, not once: a workspace profile can hide a menu and the
/// recent-files list changes as files are opened. A bar built once would be right until the first
/// time anybody did anything.
#[tauri::command]
pub fn set_app_menu(app: AppHandle, menus: Vec<NativeItem>) -> Result<(), String> {
    let mut bar = MenuBuilder::new(&app);
    for m in &menus {
        let sub = SubmenuBuilder::new(&app, &m.label);
        let built = fill(&app, sub, m.items.as_deref().unwrap_or(&[])).map_err(|e| e.to_string())?;
        bar = bar.item(&built);
    }
    let menu = bar.build().map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}

/// Wire the echo. ⚠ The payload is the ID and nothing else — see the module note.
pub fn on_menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    let _ = app.emit("native-menu", event.id().0.clone());
}
