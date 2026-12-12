import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isTopModalNow } from "../common/modalFocus";
import { conductor } from "../conductor/actions";
import { keys } from "../keys";
import { useSheetStore } from "../store/sheetStore";
import {
  TOUR_STEPS,
  anchorSelector,
  bodyRuns,
  placeCallout,
  spotlightRect,
  tourKey,
  unionRect,
  type Rect,
  type TourAnchor,
  type TourEvent,
} from "./tour";

/**
 * The welcome tour's callout and spotlight. Every decision it acts on is `tour.ts`'s; this file
 * measures the DOM and draws.
 *
 * ⚠⚠ **A MODAL, AND IT SAYS SO**: `aria-modal="true"` is what the app's Esc ladder asks of the DOM
 * before closing a dock panel (`App.tsx`, rung 1), so Esc here skips the tour and closes nothing
 * behind it. Keys are taken in the CAPTURE phase on `window` — `UnsavedCloseDialog`'s hazard, where
 * a bubble-phase listener never heard a real Escape — and every key that is not the tour's is
 * stopped there too, so Delete or Ctrl+Z cannot edit a schedule hidden behind the dimming.
 *
 * ⚠ The positioned box is NOT zoomed and the content inside it is (`.uisel-scale`): a zoomed
 * `position: fixed` box has its own `left`/`top` rescaled, which is how a popup meant for x=900
 * landed at 1575 (`tokens.css`). The box is placed from the content's MEASURED size, so it follows
 * Settings ▸ Interface's scale without drifting.
 */

/** Visible on screen, not merely present — a hidden dock tab's element has a zero rect. */
function findAnchor(a: TourAnchor): Element | null {
  const sel = anchorSelector(a);
  for (const el of document.querySelectorAll(sel)) {
    if ("menu" in a && el.textContent?.trim() !== a.menu) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

function anchorRect(anchors: TourAnchor[], all: boolean): Rect | null {
  const found: Rect[] = [];
  for (const a of anchors) {
    const el = findAnchor(a);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    found.push({ left: r.left, top: r.top, width: r.width, height: r.height });
    if (!all) break;
  }
  return unionRect(found);
}

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);

/** Spotlight padding around the target, so its outline is not drawn over the target's own edge. */
const PAD = 4;

export function WelcomeTour({ index, onEvent }: { index: number; onEvent: (e: TourEvent) => void }) {
  const step = TOUR_STEPS[index];
  const documentOpen = useSheetStore((s) => s.documentOpen);
  const [rect, setRect] = useState<Rect | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const opening = useRef(false);
  // The registry's own answer to "does mod mean Cmd here", so the sentence matches every shortcut label.
  const mac = keys.platformInfo.mac;

  /**
   * ⚠ On the start screen there is nothing to point at for the steps about a schedule, so the
   * Worked example is opened — through `file.openDemo`, the start screen's own button, never a
   * second implementation of it. Once per tour, and only when a step actually needs it.
   */
  useEffect(() => {
    if (!step?.needsDocument || documentOpen || opening.current) return;
    opening.current = true;
    void conductor.dispatch("file.openDemo", {});
  }, [step, documentOpen]);

  /**
   * ⚠ Measured every frame while open rather than once: the dock mounts after the Worked example
   * opens, a panel can resize, the window can be dragged. State is only set when the rect moves.
   */
  useEffect(() => {
    if (!step) return;
    let frame = 0;
    let last: Rect | null = null;
    const tick = () => {
      const r = anchorRect(step.anchors, step.frameAll === true);
      if (!sameRect(r, last)) {
        last = r;
        setRect(r);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  // Place the callout from its measured size. Re-run when the target or the step changes.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !step) return;
    const place = () => {
      const size = el.getBoundingClientRect();
      const p = placeCallout(rect, { width: size.width, height: size.height }, { width: window.innerWidth, height: window.innerHeight }, step.side);
      setPos((old) => (old && old.left === p.left && old.top === p.top ? old : { left: p.left, top: p.top }));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [rect, step]);

  /**
   * Focus lands on Next — the button most people press — every time the step changes.
   * ⚠ Only once the callout is PLACED: until then it is `visibility: hidden`, and a hidden button
   * refuses focus without a word — the first step opened with focus left behind on the page.
   */
  const placed = pos !== null;
  useEffect(() => {
    if (placed) box.current?.querySelector<HTMLButtonElement>("[data-tour-next]")?.focus();
  }, [index, placed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ⚠ Only while the tour is the modal on top — `isTopModalNow`. This stops EVERY key, so under
      // a Help dialog opened from the macOS system bar it would leave that dialog deaf.
      if (!isTopModalNow(box.current)) return;
      const controls = [...(box.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [])];
      const focused = controls.indexOf(document.activeElement as HTMLElement);
      const k = tourKey(e.key, e.shiftKey, focused, controls.length);
      e.stopPropagation();
      if (k.kind === "swallow") return;
      e.preventDefault();
      if (k.kind === "focus") controls[k.index]?.focus();
      else onEvent(k.kind);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onEvent]);

  if (!step) return null;
  const last = index === TOUR_STEPS.length - 1;
  const spot = rect ? spotlightRect(rect, { width: window.innerWidth, height: window.innerHeight }, PAD) : null;
  const titleId = "welcome-tour-title";
  const bodyId = "welcome-tour-body";

  return (
    <div data-tour-overlay style={{ position: "fixed", inset: 0, zIndex: 150 }}>
      {spot ? (
        /* The cut-out: a transparent box over the target whose huge shadow dims everything else. */
        <div
          data-tour-spotlight
          style={{
            position: "fixed",
            left: spot.left,
            top: spot.top,
            width: spot.width,
            height: spot.height,
            boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.55)",
            // ⚠ Drawn INSIDE the frame: `spotlightRect` keeps the frame on screen, and an outline
            // drawn outside it would hang off the window edge beside the rail.
            outline: "2px solid var(--accent)",
            outlineOffset: -2,
            pointerEvents: "none",
          }}
        />
      ) : (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0, 0, 0, 0.55)" }} />
      )}
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        data-tour-callout
        data-tour-step={step.id}
        style={{
          position: "fixed",
          left: pos?.left ?? 0,
          top: pos?.top ?? 0,
          // ⚠ Hidden until placed: one frame at 0,0 is a callout flashing in the corner.
          visibility: pos ? "visible" : "hidden",
          maxWidth: "calc(100vw - 24px)",
          background: "var(--bg-panel)",
          color: "var(--text)",
          border: "1px solid var(--accent)",
          boxShadow: "0 12px 40px rgba(0, 0, 0, 0.5)",
        }}
      >
        {/* ⚠ The WIDTH is on the zoomed inner box, so the callout grows with the interface scale
            and the unzoomed outer box shrink-wraps it — a fixed width outside would clip it. */}
        <div className="uisel-scale" style={{ width: 340 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "12px 16px 0" }}>
            <strong id={titleId} style={{ flex: "1 1 auto", fontSize: 14 }}>
              {step.title}
            </strong>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
              {index + 1} of {TOUR_STEPS.length}
            </span>
          </div>
          <p id={bodyId} style={{ margin: 0, padding: "8px 16px 14px", lineHeight: 1.45 }}>
            {bodyRuns(step.body, mac).map((r, i) => (r.bold ? <strong key={i}>{r.text}</strong> : <span key={i}>{r.text}</span>))}
          </p>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 16px", borderTop: "1px solid var(--border)" }}>
            <button type="button" className="tool" data-tour-skip onClick={() => onEvent("skip")}>
              Skip tour
            </button>
            <span style={{ flex: "1 1 auto" }} />
            <button type="button" className="tool" data-tour-back disabled={index === 0} onClick={() => onEvent("back")}>
              Back
            </button>
            <button type="button" className="btn" data-tour-next onClick={() => onEvent("next")}>
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
