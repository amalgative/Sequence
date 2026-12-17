/**
 * The app toolbar — ROADMAP 3.5.3. A row of everyday verbs under the menu bar.
 *
 * **Like `MenuBar.tsx`, this file contains no behaviour.** Every button names a
 * registered conductor action (`toolbarItems.ts`) and clicking it dispatches that
 * name through the same consent step and the same result surface the menu uses.
 * So a button cannot do anything the palette, a chord or an agent cannot also do
 * (invariant 9), and it greys by the menu's own rule (`actionAvailability.ts`).
 *
 * ⚠ **The chord in each tooltip is READ from the registry at render**, and this
 * component subscribes to the user's key bindings, so a rebind moves the tooltip
 * the moment it is saved — the same promise `MenuBar.tsx` makes about its labels.
 *
 * ⚠ **Shown or hidden by the workspace** (`workspace.toolbar.hidden`), so a
 * profile captures it beside the rail and the menus; View ▸ Toolbar and
 * `toolbar.toggle` flip it.
 *
 * ⚠ **Height in CSS, contents zoomed** — `StatusBar.tsx`'s pattern and for its
 * reason: `zoom` on a flex item does not feed back into how the column sizes it.
 */

import { useEffect, useRef, useState } from "react";
import { conductor } from "../conductor/actions";
import { formatChord, keys, parseChord, shortcutLabel } from "../keys";
import { Tooltip } from "../common/Tooltip";
import { useRovingTabIndex } from "../common/rovingFocus";
import { ContextMenu } from "../common/ContextMenu";
import { useSheetStore } from "../store/sheetStore";
import { useWorkspaceStore } from "../state/workspaceStore";
import { useKeybindingsStore } from "../state/keybindingsStore";
import { isDesktopSurface } from "../state/surface";
import { askConsent } from "./consent";
import { actionAvailable, greyedWhy } from "./actionAvailability";
import { useAvailability } from "./useAvailability";
import { ActionIcon } from "./icons";
import { UI_SCALE_CLASS, UI_SCALE_VAR } from "./uiScale";
import { focusWorthRemembering, giveFocusBack } from "./focusReturn";
import { TOOLBAR_GROUPS, TOOLBAR_METRICS, fitToolbar, type ToolbarItem } from "./toolbarItems";
import { MENU_SURFACE } from "./MenuBar";
import { useColumnDialogStore } from "../state/columnDialogStore";
import { useFormatPainterStore } from "../state/formatPainterStore";
import { useUiDockStore } from "../state/uiDockStore";
import { useT } from "../i18n";

/**
 * The chord a tooltip names for an item, or null.
 *
 * ⚠ The registry first — that is what a rebind changes. A timeline chord only
 * when the registry has none, and said as "in the timeline" because that is the
 * only place it fires; `Mod+T` not at all on the web, where §Reserved gives it
 * to the browser.
 */
export function toolbarChord(item: ToolbarItem, desktop: boolean): string | null {
  const bound = shortcutLabel(item.action, item.params);
  if (bound) return bound;
  if (!item.timelineChord || (item.desktopOnly && !desktop)) return null;
  const chord = parseChord(item.timelineChord);
  return chord ? `${formatChord(chord, keys.platformInfo)} in the timeline` : null;
}

export function AppToolbar({ onResult }: { onResult?: (title: string, result: unknown, action: string) => void }) {
  const hidden = useWorkspaceStore((s) => s.workspace.toolbar.hidden);
  // What the menu greys by — the SAME hook, so Undo greys the moment the stack empties, Today the
  // moment the timeline stops reaching today, and each says why exactly as the menu row does.
  const availability = useAvailability();
  // The switches' state (`ToolbarItem.pressed`) — each field on its own, so a scroll or a zoom
  // does not re-render the row.
  const highlightCritical = useSheetStore((s) => s.view.highlightCritical);
  const criticalOnly = useSheetStore((s) => s.view.criticalOnly);
  const trace = useSheetStore((s) => s.view.trace);
  const copyingFormat = useFormatPainterStore((s) => s.held !== null);
  const detailOpen = useUiDockStore((s) => s.detailOpen);
  // ⚠ Subscribed for the RE-RENDER only: a rebind replaces the registry's user layer
  // and this is what makes the tooltips read it again.
  useKeybindingsStore((s) => s.bindings);
  const { tr } = useT();

  const outer = useRef<HTMLDivElement>(null);
  /**
   * ⚠ ONE Tab stop for the whole bar, ← → between its buttons (`rovingFocus.ts`, 2026-10-06). Every
   * button was its own stop, so the menu bar was twenty-odd Tabs from the grid.
   */
  const bar = useRef<HTMLDivElement>(null);
  const onBarKey = useRovingTabIndex(bar, "horizontal");
  const [width, setWidth] = useState(Number.POSITIVE_INFINITY);
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);

  /**
   * ⚠⚠ Focus goes BACK after a click — `focusReturn.ts` carries the finding (Space pressed the
   * button again). `returnTo` is what had focus when the pointer first came down on the toolbar;
   * the More menu is portalled outside it, so choosing from that menu keeps what was remembered.
   * ⚠ A button pressed from the KEYBOARD keeps focus: someone who tabbed to the toolbar is working
   * in it, and Space repeating is what a toolbar does for them.
   */
  const returnTo = useRef<HTMLElement | null>(null);
  const chrome = (el: Element) => !!outer.current?.contains(el) || !!el.closest(".context-menu");
  const giveBack = () => giveFocusBack(returnTo.current, chrome);
  // Hidden while it held focus (the palette, a profile): focus falls to <body>, so send it back.
  const wasHidden = useRef(hidden);
  useEffect(() => {
    if (hidden && !wasHidden.current && document.activeElement === document.body) giveFocusBack(returnTo.current, () => false);
    wasHidden.current = hidden;
  }, [hidden]);

  /**
   * The row's width in UNSCALED px — the unit `TOOLBAR_METRICS` is in. The outer
   * element is sized in real px and the contents are zoomed by `--chrome-zoom`, so
   * the room the buttons have is the outer width divided by that zoom.
   */
  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const measure = () => {
      const zoom = parseFloat(getComputedStyle(el).getPropertyValue(UI_SCALE_VAR)) || 1;
      setWidth(el.clientWidth / zoom);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hidden]);

  if (hidden) return null;

  const desktop = isDesktopSurface();
  /** Why this button is greyed, or null — the menu's own sentence (`greyedWhy`), never a second copy. */
  const why = (item: ToolbarItem) => greyedWhy(item.action, item.params, availability);
  const available = (item: ToolbarItem) =>
    actionAvailable(item.action, (a) => conductor.has(a), availability.state) && why(item) === null;

  const run = async (item: ToolbarItem, byPointer: boolean, clicks = 1) => {
    // ⚠ Given back on EVERY way out, a refusal and a declined consent included.
    const done = () => byPointer && giveBack();
    if (!available(item)) return done();
    // §3.1 — the same consent step the menu bar asks; a button is a person too.
    const guard = conductor.list().find((a) => a.name === item.action)?.guard ?? "none";
    const consent = askConsent(guard, item.label);
    if (consent === null) return done();
    /**
     * ⚠ An action whose arguments one click cannot supply opens the surface that gathers them —
     * the MENU's own table (`MENU_SURFACE`), so the toolbar and Insert ▸ Column… cannot disagree.
     * `column.insert` needs a heading and a type; dispatching `{}` would show a validation dump.
     */
    const surface = MENU_SURFACE[item.action];
    if (surface && "panel" in surface) {
      const opened = await conductor.dispatch(`panel.${surface.panel}`, {});
      onResult?.(item.label, opened.ok ? opened.result : { error: opened.error }, `panel.${surface.panel}`);
      return done();
    }
    if (surface?.dialog === "column") {
      useColumnDialogStore.getState().open({ at: "selected" });
      return done();
    }
    // A double-click's second click dispatches the item's double-click form, if it has one.
    const params = clicks === 2 && item.doubleClickParams ? item.doubleClickParams : (item.params ?? {});
    const result = await conductor.dispatch(item.action, params, consent ? { consent } : undefined);
    onResult?.(item.label, result.ok ? result.result : { error: result.error }, item.action);
    done();
  };

  const { visible, overflow } = fitToolbar(TOOLBAR_GROUPS, width);

  const button = (item: ToolbarItem, key: string) => {
    const label = tr(item.label);
    const live = available(item);
    const reason = live ? null : why(item);
    const chord = toolbarChord(item, desktop);
    // A switch shows which way it is; a verb has no `pressed` and no aria-pressed at all.
    const pressed = item.pressed ? item.pressed({ highlightCritical, criticalOnly, trace, copyingFormat, detailOpen }) : undefined;
    return (
      <Tooltip
        key={key}
        placement="bottom"
        content={
          <span>
            {label}
            {chord && <span style={{ opacity: 0.65 }}> · {chord}</span>}
            {!conductor.has(item.action) && <span style={{ opacity: 0.65 }}> · not built yet</span>}
            {/* ⚠ The REASON a greyed button gives — the same sentence the menu row hovers. */}
            {reason && <span data-greyed-why style={{ display: "block", opacity: 0.8, marginTop: 2, whiteSpace: "normal" }}>{reason}</span>}
          </span>
        }
      >
        <button
          // ⚠ `aria-disabled`, not `disabled` — a disabled button fires no mouse
          // events, so the tooltip explaining it would never open (ActivityBar's note).
          aria-disabled={!live}
          aria-label={label}
          aria-pressed={pressed}
          data-action={item.action}
          // `detail` is 0 for a click made with Enter or Space — see `returnTo`.
          onClick={(e) => void run(item, e.detail > 0, e.detail)}
          style={{
            ...btn,
            opacity: live ? 1 : 0.35,
            cursor: live ? "pointer" : "default",
            ...(pressed ? { background: "var(--bg-elev)", boxShadow: "inset 0 0 0 1px var(--border)", color: "var(--accent)" } : {}),
          }}
        >
          <ActionIcon id={item.icon} />
        </button>
      </Tooltip>
    );
  };

  return (
    <div
      ref={outer}
      style={{
        height: "calc(30px * var(--chrome-zoom, 1))",
        flex: "0 0 auto",
        background: "var(--bg-panel)",
        borderBottom: "1px solid var(--border)",
        overflow: "hidden",
      }}
    >
      <div
        role="toolbar"
        aria-label={tr("Toolbar")}
        ref={bar}
        onKeyDown={onBarKey}
        onPointerDownCapture={() => (returnTo.current = focusWorthRemembering(chrome))}
        className={UI_SCALE_CLASS}
        style={{
          display: "flex",
          alignItems: "center",
          height: "100%",
          padding: `0 ${TOOLBAR_METRICS.padding / 2}px`,
          boxSizing: "border-box",
          gap: TOOLBAR_METRICS.gap,
        }}
      >
        {visible.map((g, gi) => (
          <span key={g.id} data-group={g.id} style={{ display: "contents" }}>
            {gi > 0 && <span aria-hidden style={sep} />}
            {g.items.map((item, i) => button(item, `${g.id}:${i}`))}
          </span>
        ))}
        {overflow.length > 0 && (
          <>
            <span aria-hidden style={sep} />
            <Tooltip placement="bottom" content={`${overflow.length} more`}>
              <button
                aria-label="More tools"
                aria-haspopup="menu"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMore(more ? null : { x: r.left, y: r.bottom + 2 });
                }}
                style={btn}
              >
                <ActionIcon id="more" />
              </button>
            </Tooltip>
          </>
        )}
      </div>
      {/*
        ⚠ The overflow is the shared `ContextMenu` — it already portals, flips at the
        window edge, closes on Escape and click-away, and sits at a z-index
        `popupStacking.test.ts` has ordered. A dropdown of this file's own would be a
        new layer nobody had ordered against the tooltip.
      */}
      {more && (
        <ContextMenu
          x={more.x}
          y={more.y}
          onClose={() => {
            setMore(null);
            // Chosen from or dismissed, the menu is gone and so is the reason to be on "More tools".
            giveBack();
          }}
          items={overflow.map((item) => {
            const chord = toolbarChord(item, desktop);
            return {
              label: (
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <ActionIcon id={item.icon} />
                  <span style={{ flex: 1 }}>
                    {tr(item.label)}
                    {/* A switch in the overflow says it is on — there is no pressed button to see. */}
                    {item.pressed?.({ highlightCritical, criticalOnly, trace, copyingFormat, detailOpen }) && <span style={{ color: "var(--text-dim)" }}> · on</span>}
                  </span>
                  {chord && <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{chord}</span>}
                </span>
              ),
              disabled: !available(item),
              // A greyed overflow row says why on hover, as its button would.
              title: available(item) ? undefined : (why(item) ?? undefined),
              onClick: () => void run(item, true),
            };
          })}
        />
      )}
    </div>
  );
}

const btn: React.CSSProperties = {
  width: TOOLBAR_METRICS.button,
  height: TOOLBAR_METRICS.button,
  flex: "0 0 auto",
  display: "grid",
  placeItems: "center",
  padding: 0,
  background: "transparent",
  border: 0,
  borderRadius: 4,
  color: "var(--text)",
};

/** A group divider — `TOOLBAR_METRICS.separator` wide, margins included. */
const sep: React.CSSProperties = {
  width: 1,
  height: 16,
  margin: `0 ${(TOOLBAR_METRICS.separator - 1) / 2 - TOOLBAR_METRICS.gap}px`,
  background: "var(--border)",
  flex: "0 0 auto",
};
