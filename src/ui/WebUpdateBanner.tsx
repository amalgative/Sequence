import { useEffect, useRef, useState } from "react";
import { hasTauri } from "../ipc/commands";
import { dismissWebUpdate, startWebUpdateWatch, UPDATE_NOTICE } from "../ipc/webUpdate";

/**
 * "A new version of Amalgative Sequence is available." — the web build's half of §5.
 *
 * ## ⛔⛔ THE PROBLEM, WHICH IS NOT A CACHING HEADER
 *
 * `deploy/web/htaccess` already sends `Cache-Control: no-cache` for index.html, so a NEW
 * navigation revalidates and picks up a deploy. **A tab that is already open does not
 * navigate.** It keeps running the JavaScript it loaded, for as long as it stays open — days,
 * across a laptop being shut and reopened, and a restored tab can come back from memory without
 * touching the network at all. Nothing ever told it a deploy had happened.
 *
 * The watch asks the server for index.html (never from cache) when the tab comes back into view
 * and every five minutes, reads which hashed entry script it names, and compares that with the one
 * this page is running. Different → this banner, until acted on or dismissed.
 *
 * ## ⚠⚠ IT NEVER RELOADS BY ITSELF
 *
 * A reload in the middle of an edit is a lost gesture, and `plan.md` treats silent loss as the
 * failure mode to design out. The person is the one who knows whether their schedule is saved —
 * and in a browser build an unsaved schedule lives in this tab and nowhere else, so an automatic
 * reload would be the single most destructive thing this file could do.
 *
 * ⚠ Both the Reload and the Dismiss are real buttons, not a timed toast. A notice that vanishes
 * on its own is one the person may never have seen, and this one has no second chance until the
 * next deploy.
 */
export function WebUpdateBanner() {
  const [showing, setShowing] = useState(false);
  /*
   * ⚠⚠ A REF, NOT THE STATE VARIABLE, and not a local in the effect either. The watch is started
   * ONCE and holds `showing()` for the life of the tab, so a value captured at mount goes stale
   * the first time it changes. The first attempt used a local `let` inside the effect, which got
   * the announce direction right and the DISMISS direction wrong: clearing the banner set the
   * state and left the local true, so `showing()` answered true for ever and the next deploy was
   * suppressed — a bug that only appears after two deploys and a dismissal, which is to say never
   * in testing and always in use.
   */
  const visible = useRef(false);

  useEffect(() => {
    /*
     * ⚠⚠ THE DESKTOP GUARD, and `running === null` is NOT a substitute for it. A Tauri build is a
     * BUILT page — its entry is `/assets/index-<hash>.js` exactly like the web build's — so the
     * watch would happily start, fetch `/` over the Tauri protocol, and reason about the bundled
     * page as though it were a deploy. The installed app has a real updater with signatures and
     * an install step; telling it to "reload" is both wrong and useless.
     */
    if (hasTauri()) return;
    const stop = startWebUpdateWatch(
      () => visible.current,
      () => {
        visible.current = true;
        setShowing(true);
      },
    );
    return () => {
      stop();
      visible.current = false;
    };
  }, []);

  if (!showing) return null;

  return (
    <div
      role="status"
      data-web-update
      style={{
        flex: "0 0 auto",
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "6px 10px",
        borderBottom: "1px solid var(--border)",
        borderLeft: "3px solid var(--accent)",
        background: "var(--bg-panel)",
        fontSize: 12,
      }}
    >
      <span style={{ color: "var(--text)" }}>{UPDATE_NOTICE}</span>
      <span style={{ flex: 1 }} />
      {/* ⚠ `btn` is Sequence's accent fill and `tool` recedes — the same relationship the update
          panel's footer depends on, and for the same reason: one of these discards the notice. */}
      <button className="btn" onClick={() => window.location.reload()}>
        Reload
      </button>
      <button
        className="tool"
        onClick={() => {
          /*
           * ⚠ TWO LEVELS, Redline's design, and the distinction is load-bearing. Dismissing means
           * "not this version" — it is remembered, and a later deploy is announced again. Merely
           * hiding the banner for other reasons leaves the version un-dismissed, so the next check
           * offers it again. Calling only `setShowing(false)` here would silently make every
           * dismissal temporary and re-announce the same version five minutes later.
           */
          dismissWebUpdate();
          visible.current = false;
          setShowing(false);
        }}
      >
        Dismiss
      </button>
    </div>
  );
}
