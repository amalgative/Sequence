//! Desktop deep-link and pairing URI capture from launch arguments (Server v0.2.13+).
//!
//! Zero extra Cargo dependencies: inspects `std::env::args()` once at startup for
//! sanctioned `amalgative://` or `amalgative-sequence://` URIs and exposes them
//! via the one-shot `take_launch_deep_link` Tauri command.

use std::sync::{Mutex, OnceLock};

const ALLOWED_PREFIXES: [&str; 2] = ["amalgative://", "amalgative-sequence://"];

static PENDING_LAUNCH_URI: OnceLock<Mutex<Option<String>>> = OnceLock::new();

/// Extract the first sanctioned `amalgative://` or `amalgative-sequence://` URI
/// from CLI arguments (skipping `argv[0]`). Rejects any argument containing
/// ASCII control characters.
pub fn extract_deep_link_from_args<I, S>(args: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    for raw in args.into_iter().skip(1) {
        let trimmed = raw.as_ref().trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.chars().any(|c| c.is_control()) {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        if ALLOWED_PREFIXES.iter().any(|p| lower.starts_with(p)) {
            return Some(trimmed.to_string());
        }
    }
    None
}

/// Capture and return the launch deep-link URI at most once.
#[tauri::command]
pub fn take_launch_deep_link() -> Option<String> {
    let slot = PENDING_LAUNCH_URI.get_or_init(|| {
        let found = extract_deep_link_from_args(std::env::args());
        Mutex::new(found)
    });
    slot.lock().ok().and_then(|mut g| g.take())
}

#[cfg(test)]
mod tests {
    use super::extract_deep_link_from_args;

    #[test]
    fn extracts_pairing_and_deep_link_uris() {
        assert_eq!(
            extract_deep_link_from_args(["seq", "amalgative://connect?url=https%3A%2F%2Fcloud.example.com"]),
            Some("amalgative://connect?url=https%3A%2F%2Fcloud.example.com".to_string())
        );
        assert_eq!(
            extract_deep_link_from_args(["seq", "amalgative://open?kind=sequence_room&id=canal"]),
            Some("amalgative://open?kind=sequence_room&id=canal".to_string())
        );
        assert_eq!(
            extract_deep_link_from_args(["seq", "amalgative-sequence://open?kind=sequence_room&id=r1"]),
            Some("amalgative-sequence://open?kind=sequence_room&id=r1".to_string())
        );
        assert_eq!(
            extract_deep_link_from_args(["seq", "amalgative-sequence://auth#token=ams_abc"]),
            Some("amalgative-sequence://auth#token=ams_abc".to_string())
        );
    }

    #[test]
    fn ignores_argv0_regular_paths_and_control_chars() {
        assert_eq!(extract_deep_link_from_args(["amalgative://open?kind=sequence_room&id=ignored"]), None);
        assert_eq!(extract_deep_link_from_args(["seq", "/tmp/project.amsq"]), None);
        assert_eq!(extract_deep_link_from_args(["seq", "javascript:alert(1)"]), None);
        assert_eq!(extract_deep_link_from_args(["seq", "amalgative://open?id=bad\nline"]), None);
        assert_eq!(extract_deep_link_from_args(["seq", "  amalgative://open?kind=sequence_room&id=ok\0"]), None);
        assert_eq!(
            extract_deep_link_from_args(["seq", "/tmp/a.amsq", "amalgative-sequence://open?kind=sequence_room&id=ok"]),
            Some("amalgative-sequence://open?kind=sequence_room&id=ok".to_string())
        );
    }
}
