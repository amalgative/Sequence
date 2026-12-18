/**
 * The activity bar — a vertical rail of panel launchers.
 *
 * Sequence's own, not the editor's. The forked one drove `ShellContext`,
 * `settings.layout.activityPanels` and a `bus` event, none of which exist here
 * — ⚠ and `ShellContext.tsx` and `ipc/bus.ts` were themselves deleted 2026-08-12,
 * having sat unimported since the fork,
 * and its list named Redaction, Stamp Collection and Takeoff Hanger. Same
 * *pattern* — a rail, one icon per panel, disabled stubs for what is not built
 * — different content, which is A14 working as intended.
 *
 * `PANELS` is the single source of truth, shared with `View ▸ Panels` in the
 * menu, so the rail and the menu can never disagree about what exists.
 *
 * ⚠ Since 2026-10-03 (by ruling): icons from `ui/railIcons.tsx`, all one size;
 * panels grouped by workflow with a thin line between groups; Backups and Settings
 * pinned at the bottom below a flexible space. The ordering rules are in
 * `model/railOrder.ts`, where they are tested.
 */

import { Fragment, useEffect, useRef, useState } from "react";
import { Tooltip } from "../../common/Tooltip";
import { useRovingTabIndex } from "../../common/rovingFocus";
import { ContextMenu } from "../../common/ContextMenu";
import { isPanelEnabled } from "../../panels/panels";
import { PANELS, VISIBLE_PANELS, type PanelDef, type PanelId } from "../../panels/panels";
import { useWorkspaceStore } from "../../state/workspaceStore";
import { useUiDockStore } from "../../state/uiDockStore";
import { useNotificationsStore } from "../../state/notificationsStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useStudioModeStore } from "../../state/studioModeStore";
import { unreadCount } from "../../model/notification";
import { dragReorder, fullOrder, insertionIndex, railAreas, railSeparators } from "../../model/railOrder";
import { RailIcon } from "../railIcons";
import { conductor } from "../../conductor/actions";
import { showSpecRefs } from "../../specRef";
import { UI_SCALE_CLASS } from "../uiScale";
import { useT } from "../../i18n";

export function ActivityBar({
  active,
  onSelect,
}: {
  active: PanelId | null;
  onSelect: (id: PanelId) => void;
}) {
  /**
   * D11 — a workspace profile decides which panels this rail carries and in what
   * order. `railAreas` resolves through `resolveVisible`, the same resolver the
   * menu bar uses, so the rail and `View ▸ Panels` cannot answer differently about
   * what exists.
   *
   * ⚠ Two AREAS (2026-10-03): the workflow panels at the top, then a flexible
   * space, then Backups and Settings pinned at the bottom — whatever order an older
   * build stored (`model/railOrder.ts`, rule 4).
   *
   * ⚠ Hiding is recorded as HIDDEN, so a panel added in a later release appears
   * for everyone rather than being silently missing from every saved profile.
   * That is `reconcileSystemColumns`'s rule for §2.3's columns, applied here.
   */
  const rail = useWorkspaceStore((s) => s.workspace.rail);
  const detailOpen = useUiDockStore((s) => s.detailOpen);
  const notifications = useNotificationsStore((s) => s.notifications);
  const identity = useSettingsStore((s) => s.settings.collab.identity);
  const unreadNotifications = unreadCount(notifications, identity || "");
  const compactToolbar = useStudioModeStore((s) => s.compactToolbar);
  const [expandedAll, setExpandedAll] = useState(false);
  const { tr } = useT();
  const { top, bottom } = railAreas(VISIBLE_PANELS, rail);
  const studioCurated = compactToolbar && !expandedAll;
  const visibleTop = studioCurated
    ? top.filter((p) => ["schedule", "views", "files", "rules", "dashboards", "comments"].includes(p.id) || active === p.id)
    : top;
  const visibleBottom = studioCurated ? bottom.filter((p) => p.id === "settings") : bottom;
  /** Thin lines between neighbouring icons of different groups — over the CURRENT order. */
  const separated = new Set(railSeparators(visibleTop));

  /**
   * ROADMAP 3.5.4 — drag an icon to reorder the rail.
   *
   * ⚠ POINTER events, not HTML5 drag-and-drop: the Tauri window's own file-drop
   * handling intercepts native drags on some platforms, and a reorder that works in
   * the browser and not in the app is the worst kind. A press becomes a drag only
   * after it moves 5px, so a click is still a click.
   * ⚠ The drop DISPATCHES `rail.reorder` — the action an agent calls, with the
   * arithmetic in `model/railOrder.ts` — so a drag and an agent land a panel in the
   * same place, and the workspace (and so a profile) records it.
   * ⚠ A drag stays inside its own AREA: the drop is measured against the icons of the
   * area it started in, so a workflow panel cannot be dropped among the pinned pair
   * and Settings cannot be dragged to the top. The pinned pair can swap places.
   */
  const [drag, setDrag] = useState<{ id: PanelId; startY: number; active: boolean; index: number; lineY: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const icons = useRef(new Map<string, HTMLButtonElement>());
  const column = useRef<HTMLDivElement>(null);
  /**
   * ⚠ ONE Tab stop for the rail, ↑ ↓ between its icons (`rovingFocus.ts`, 2026-10-06). Every icon
   * was its own stop, so Tab from the icon that had just opened a panel went to the NEXT ICON —
   * the panel was twenty presses away.
   */
  const railRef = useRef<HTMLDivElement>(null);
  const onRailKey = useRovingTabIndex(railRef, "vertical", "button[data-panel]");
  /** A drag ends in a `click` on the icon it started from; that click must not open the panel. */
  const swallowClick = useRef(false);
  const dragRef = useRef(drag);
  dragRef.current = drag;

  useEffect(() => {
    if (!drag) return;
    const area = (bottom.some((p) => p.id === drag.id) ? bottom : top).map((p) => p.id);
    const measure = (y: number) => {
      const rects = area.map((id) => icons.current.get(id)?.getBoundingClientRect()).filter((r): r is DOMRect => !!r);
      const index = insertionIndex(rects.map((r) => (r.top + r.bottom) / 2), y);
      const top = column.current?.getBoundingClientRect().top ?? 0;
      const edge = index < rects.length ? rects[index].top - 1 : (rects[rects.length - 1]?.bottom ?? top) + 1;
      return { index, lineY: edge - top };
    };
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.active && Math.abs(e.clientY - d.startY) < 5) return;
      setDrag({ ...d, active: true, ...measure(e.clientY) });
    };
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      if (!d?.active) return;
      swallowClick.current = true;
      const order = dragReorder(fullOrder(PANELS, rail), area, d.id, d.index);
      void conductor.dispatch("rail.reorder", { order });
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key, true);
    };
    // ⚠ Keyed on the drag STARTING, not on every move — `dragRef` carries the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.id, rail, top.length, bottom.length]);

  const hiddenSet = new Set(rail.hidden);
  const icon = (p: PanelDef) => {
    const on = p.id === "detail" ? detailOpen : active === p.id;
    return (
      // An icon-only rail is unreadable without labels, and native `title`
      // is unreliable in the Tauri webview — which is why the family has
      // this component. The label carries the spec section too, so a
      // disabled icon still tells you where the feature is described.
      //
      // ⚠⚠ **This is where the 2026-08-30 sweep STARTED, and it is the one
      // instance a grep for `§` could not see** — the reference arrives as
      // `p.spec`, a variable. It is also the site whose comment proves the
      // convention was deliberate rather than accreted, which is why the
      // sweep gated the references instead of deleting them.
      <Tooltip
        key={p.id}
        placement="right"
        content={
          <span>
            {tr(p.label)}
            {showSpecRefs() && <span style={{ opacity: 0.6 }}> · {p.spec}</span>}
            {!isPanelEnabled(p) && <span style={{ opacity: 0.6 }}> · not built yet</span>}
          </span>
        }
      >
      <button
        // NOT `disabled`. A disabled button fires no mouse events, so its
        // tooltip never opens — and these are precisely the buttons that need
        // explaining, because the label is a lone icon and the answer is
        // "not built yet". `aria-disabled` keeps assistive tech informed
        // while leaving hover alive.
        aria-disabled={!isPanelEnabled(p)}
        ref={(el) => {
          if (el) icons.current.set(p.id, el);
          else icons.current.delete(p.id);
        }}
        data-panel={p.id}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          // ⚠⚠ Cleared on every PRESS, not only by the click it was set for: a drag
          // released over a DIFFERENT icon fires no click on the one it started
          // from, so the flag survived and ate the next real click — found by driving.
          swallowClick.current = false;
          setDrag({ id: p.id, startY: e.clientY, active: false, index: 0, lineY: 0 });
        }}
        onClick={() => {
          if (swallowClick.current) {
            swallowClick.current = false;
            return;
          }
          if (isPanelEnabled(p)) onSelect(p.id);
        }}
        aria-label={tr(p.label)}
        aria-pressed={on}
        style={{
          position: "relative",
          width: 30,
          height: 30,
          display: "grid",
          placeItems: "center",
          background: on ? "var(--bg-elev)" : "transparent",
          border: 0,
          borderRadius: 4,
          // An accent edge on the active panel, so the current one is
          // readable at a glance rather than by comparing background shades.
          boxShadow: on ? "inset 2px 0 0 var(--accent)" : undefined,
          color: on ? "var(--text)" : "var(--text-dim)",
          opacity: drag?.active && drag.id === p.id ? 0.4 : isPanelEnabled(p) ? 1 : 0.35,
          cursor: drag?.active ? "grabbing" : isPanelEnabled(p) ? "pointer" : "default",
          touchAction: "none",
          padding: 0,
        }}
      >
        {/* ⚠ One SVG box for every panel, so none can render bigger than another. */}
        <RailIcon id={p.id} />
        {p.id === "notifications" && unreadNotifications > 0 && (
          <span
            data-testid="rail-notifications-badge"
            style={{
              position: "absolute",
              top: 2,
              right: 2,
              minWidth: 13,
              height: 13,
              padding: "0 3px",
              borderRadius: 999,
              background: "var(--accent)",
              color: "var(--accent-fg)",
              fontSize: 9,
              fontWeight: 700,
              lineHeight: "13px",
              textAlign: "center",
              pointerEvents: "none",
            }}
          >
            {unreadNotifications > 99 ? "99+" : unreadNotifications}
          </span>
        )}
      </button>
      </Tooltip>
    );
  };

  return (
    /*
     * ⚠⚠ §18.2's `theme.scale`: the WIDTH scales in CSS and only the CONTENTS
     * zoom. `zoom` on this element is what shipped first and it was wrong —
     * driven at 1.75, the rail rendered 70px wide but the flex row had sized
     * the dock against the unzoomed 40, pushing 30px of the SCHEDULE off the
     * right of the viewport. `zoom` does not feed back into how a flex
     * container sizes an item's siblings, so the dimension the layout depends
     * on has to be a real length.
     */
    <div
      role="toolbar"
      aria-label="Panels"
      aria-orientation="vertical"
      ref={railRef}
      onKeyDown={onRailKey}
      /*
        ROADMAP 3.5.4 — right-click anywhere on the rail to show or hide panels. On the
        RAIL, not on an icon, so it still opens when a profile has hidden every icon.
      */
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{
        width: "calc(40px * var(--chrome-zoom, 1))",
        flex: "0 0 auto",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        background: "var(--bg-panel)",
        borderRight: "1px solid var(--border)",
      }}
    >
      <div
        ref={column}
        className={UI_SCALE_CLASS}
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 2,
          padding: "6px 0",
          width: "100%",
          height: "100%",
          boxSizing: "border-box",
          position: "relative",
        }}
      >
      {/* Where the dragged icon will land. Absolutely placed, so drawing it moves nothing. */}
      {drag?.active && (
        <div
          aria-hidden
          data-rail-drop={drag.index}
          style={{ position: "absolute", left: 5, right: 5, top: drag.lineY - 1, height: 2, background: "var(--accent)", borderRadius: 1, pointerEvents: "none" }}
        />
      )}
      {visibleTop.length > 0 && (
        <div
          data-rail-area="top"
          className="activity-rail-scroll"
          /*
            ⚠ Grows to fill the rail, which is the flexible space above the pinned pair,
            and scrolls (with no scrollbar to eat the rail's width) when a short window
            cannot fit every icon — rather than pushing Settings off the bottom.
          */
          style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, width: "100%", flex: "1 1 auto", minHeight: 0, overflowY: "auto", scrollbarWidth: "none" }}
        >
          {visibleTop.map((p) => (
            <Fragment key={p.id}>
              {separated.has(p.id) && (
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  data-rail-separator={p.group}
                  style={{ flex: "0 0 auto", width: 20, height: 1, margin: "3px 0", background: "var(--border)" }}
                />
              )}
              {icon(p)}
            </Fragment>
          ))}
          {compactToolbar && (
            <Tooltip placement="right" content={expandedAll ? tr("Fewer panels") : tr("More panels")}>
              <button
                type="button"
                data-rail-studio-more
                aria-expanded={expandedAll}
                aria-label={expandedAll ? tr("Fewer panels") : tr("More panels")}
                onClick={() => setExpandedAll((v) => !v)}
                style={{
                  width: 30,
                  height: 24,
                  marginTop: 4,
                  display: "grid",
                  placeItems: "center",
                  background: expandedAll ? "var(--bg-elev)" : "transparent",
                  border: 0,
                  borderRadius: 4,
                  color: "var(--text-dim)",
                  fontSize: 12,
                  lineHeight: 1,
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                {expandedAll ? "−" : "···"}
              </button>
            </Tooltip>
          )}
        </div>
      )}
      {visibleBottom.length > 0 && (
        <div
          data-rail-area="bottom"
          style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, width: "100%", flex: "0 0 auto", marginTop: "auto", paddingTop: 6 }}
        >
          {visibleBottom.map(icon)}
        </div>
      )}
      </div>
      {/*
        ROADMAP 3.5.4 — show or hide each panel, and put the rail back. Every item
        dispatches `rail.show` / `rail.hide` / `rail.reset`, so the menu is the action.
        ⚠ Lists every panel this build shows, hidden or not — a menu of only the
        visible ones could never bring a hidden one back.
      */}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            ...VISIBLE_PANELS.map((p) => ({
              label: (
                <span data-rail-toggle={p.id} style={{ display: "flex", gap: 8 }}>
                  <span style={{ width: 12, display: "inline-block" }}>{hiddenSet.has(p.id) ? "" : "✓"}</span>
                  {tr(p.label)}
                </span>
              ),
              onClick: () => void conductor.dispatch(hiddenSet.has(p.id) ? "rail.show" : "rail.hide", { panel: p.id }),
            })),
            { label: "Reset the rail", separatorBefore: true, onClick: () => void conductor.dispatch("rail.reset", {}) },
          ]}
        />
      )}
    </div>
  );
}
