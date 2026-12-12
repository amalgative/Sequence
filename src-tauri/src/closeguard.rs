//! Whether the window may close right now — asked by Rust, answered from the frontend.
//!
//! # ⛔⛔ THE WINDOW COULD NOT BE CLOSED AT ALL IN `0.5.2 B`, ON EVERY PLATFORM
//!
//! The guard used to live entirely in the webview: `App.tsx` registered
//! `onCloseRequested` and returned to allow a close. `@tauri-apps/api` ends that
//! listener with
//!
//! ```text
//! await handler(evt);
//! if (!evt.isPreventDefault()) await this.destroy();
//! ```
//!
//! so returning does not allow the close, it routes into `destroy()` — which was
//! **not granted**. The call was denied, the rejection was swallowed inside Tauri's
//! own async listener, and the window silently stayed open. Both the clean close and
//! the unsaved path ended there.
//!
//! # ⚠⚠ WHY THE GUARD MOVED HERE RATHER THAN BEING PATCHED IN PLACE
//!
//! Fixing the JS handler works **on macOS** — measured on a Mac, 2026-09-15, the
//! clean close exits the process. It is **not known to work on Linux or Windows**:
//! Draft measured (Linux/WebKitGTK, dev and AppImage alike) that the JS callback
//! *attaches, reports success, and is never called* — an unconditional
//! `preventDefault()` inside it still let the window die, taking unsaved work with it.
//! Redline measured the opposite on its own platform and version.
//!
//! **A listener that attaches and never runs reads exactly like a working guard.**
//! `0.5.3 B` publishes Windows and Linux, which are precisely the two platforms where
//! the webview path is unproven, so the decision (owner, 2026-09-15) was to take the
//! portable shape: **Rust decides, because `on_window_event` is delivered by the
//! runtime and does not depend on the webview calling anything back.**
//!
//! # ⚠ The frontend owns the FACT, Rust owns the DECISION
//!
//! The webview is the only thing that knows whether the schedule has unsaved changes,
//! so it pushes that in through [`set_unsaved`] whenever it changes. Rust holds the
//! last value it was told and answers one question with it. ⚠ **Nothing here inspects
//! a document** — a second opinion about dirtiness is a second answer to it.
//!
//! ⚠ The default is `false`: a window that has never been told anything closes. The
//! alternative — refusing until told — makes a frontend that fails to start into an
//! application that cannot be quit.

use std::sync::atomic::{AtomicBool, Ordering};

static UNSAVED: AtomicBool = AtomicBool::new(false);

/// Record whether the open schedule has unsaved changes.
///
/// ⚠ Called on every transition of the frontend's `dirty` flag, not only at close
/// time: asking the webview *during* a close request would be a round trip inside an
/// event the runtime is waiting on, and on a webview that never answers it would hang
/// the close instead of preventing it.
#[tauri::command]
pub fn set_unsaved(unsaved: bool) {
    UNSAVED.store(unsaved, Ordering::SeqCst);
}

/// May the window close without asking anybody?
pub fn may_close_now() -> bool {
    !UNSAVED.load(Ordering::SeqCst)
}
