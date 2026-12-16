import { useLayoutEffect, useRef, useState } from "react";
import { shortcutLabel } from "../keys";
import { hoverItem, leaveItem, type MenuNav } from "./menuNav";
import { itemLive, toNavItem, type Item } from "./menuTreeFilter";
import { conductor } from "../conductor/actions";
import { Tooltip } from "../common/Tooltip";
import { computeSubmenuStyle, readChromeZoom, type SubmenuStyleResult } from "./menuPosition";

/**
 * One row of an open menu (or submenu).
 *
 * A submenu opens on hover (or `→`/`Enter` from the keyboard) and stays anchored to its parent row.
 * A parent whose children are ALL unbuilt is itself disabled — otherwise "Export ▸" invites a
 * click that opens a list of nine greyed entries, which is a worse answer than
 * greying the parent and letting the hover text say why.
 *
 * ⚠ Whether this row is active and whether its submenu is open are READ from the bar's `nav`, not
 * kept here: the keyboard has to be able to open the same submenu the pointer does.
 */
export function MenuItem({
  item,
  title,
  path,
  nav,
  setNav,
  run,
  enabled,
  why,
}: {
  item: Item;
  title: number;
  /** Row indices from the dropdown down to this row. */
  path: number[];
  nav: MenuNav;
  setNav: (update: (n: MenuNav) => MenuNav) => void;
  run: (item: Item) => void | Promise<void>;
  enabled: (item: Item) => boolean;
  /** Why a registered item would change nothing right now — its hover text while it is greyed. */
  why: (item: Item) => string | null;
}) {
  if (item.action === null && !item.items) {
    return <div role="separator" style={{ height: 1, background: "var(--border)", margin: "4px 0" }} />;
  }

  const depth = path.length - 1;
  const index = path[depth];
  const hasChildren = Boolean(item.items?.length);
  const live = itemLive(item, enabled);
  // ⚠ Ancestors need no check: this row is only rendered while every level above it is open.
  const active = nav.path[depth] === index;
  const openSub = hasChildren && live && active && nav.path.length > depth + 1;
  const wrapRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const [subStyle, setSubStyle] = useState<SubmenuStyleResult | null>(null);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const sub = subRef.current;
    if (!openSub || !wrap || !sub) {
      setSubStyle(null);
      return;
    }
    const update = () => {
      const wRect = wrap.getBoundingClientRect();
      const sRect = sub.getBoundingClientRect();
      const width = sRect.width || sub.offsetWidth || 210;
      const height = Math.max(sub.scrollHeight, sRect.height);
      setSubStyle(
        computeSubmenuStyle({
          anchorRect: wRect,
          menuSize: { width, height },
          viewport: { width: window.innerWidth, height: window.innerHeight },
          zoom: readChromeZoom(),
        }),
      );
    };
    update();
    const parentMenu = wrap.closest('[role="menu"]');
    window.addEventListener("resize", update);
    parentMenu?.addEventListener("scroll", update, { passive: true });
    return () => {
      window.removeEventListener("resize", update);
      parentMenu?.removeEventListener("scroll", update);
    };
  }, [openSub]);

  // ⚠ The REASON first: a greyed Clear sort that hovers "Return to the sheet's own row order"
  // describes what it would do, not why it will not.
  const description =
    (!live && !hasChildren ? why(item) : null) ??
    item.tooltip ??
    (item.action && conductor.has(item.action)
      ? // ⚠ `summary` — a tooltip is read by a person. `description` is the
        // agent's text and carries the notation this repo spent two days
        // removing from surfaces people look at.
        conductor.list().find((a) => a.name === item.action)?.summary
      : hasChildren
        ? live
          ? undefined
          : "Nothing in here is built yet"
        : "Not built yet");

  const row = (
    <div
      ref={wrapRef}
      role="none"
      style={{ position: "relative" }}
      onMouseEnter={() => setNav((n) => hoverItem(n, depth, index, toNavItem(item, enabled)))}
      onMouseLeave={() => setNav((n) => leaveItem(n, depth, index))}
    >
      <button
        role="menuitem"
        // ⚠ Never in the tab order: the bar is ONE tab stop, and the arrows move within it.
        tabIndex={-1}
        data-menu-item={`${title}:${path.join(".")}`}
        aria-haspopup={hasChildren ? "menu" : undefined}
        aria-expanded={hasChildren ? openSub : undefined}
        // See ActivityBar: `disabled` would suppress the hover that explains WHY
        // it is disabled, which is the one thing a greyed item needs to say.
        aria-disabled={!live}
        onClick={() => live && !hasChildren && void run(item)}
        style={{
          display: "flex",
          width: "100%",
          alignItems: "center",
          gap: 16,
          background: active && live ? "var(--bg-elev)" : "transparent",
          border: 0,
          color: live ? "var(--text)" : "var(--text-dim)",
          cursor: live ? "pointer" : "default",
          font: "inherit",
          fontSize: 12,
          opacity: live ? 1 : 0.45,
          padding: "4px 12px",
          textAlign: "left",
        }}
      >
        <span style={{ flex: 1 }}>{item.label ?? item.action}</span>
        {/*
          ⚠ **The registry decides, and silence is the honest fallback.**
          `item.shortcut` is a hand-written string from `keymap.md`; several of
          them named keys nothing was listening for (⌘1 for Grid, ⌘H for find),
          so the menu was teaching people chords that do nothing. Showing the
          registry's answer means a rebind moves the label too, and showing
          NOTHING when there is no binding means the menu never lies. The
          specified-but-unwired ones are not lost — Help → Keyboard shortcuts
          lists them with the reason, from `defaults.ts` UNWIRED.
        */}
        {/*
          ⚠ `item.params` is passed, not just the action name. *Collapse to
          level* is ONE action at five levels and `keymap.md` binds nine of them;
          asking by name alone would print `Ctrl+Alt+1` beside every one of them
          and beside *Expand all*. It also keeps *Insert ▸ Row* on `Ctrl+Enter`
          rather than picking up `Ctrl+Shift+=`, which inserts above.
        */}
        {item.action && shortcutLabel(item.action, item.params) && (
          <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
            {shortcutLabel(item.action, item.params)}
          </span>
        )}
        {hasChildren && <span style={{ color: "var(--text-dim)", fontSize: 10 }}>▸</span>}
      </button>
      {openSub && (
        <div
          ref={subRef}
          role="menu"
          aria-label={item.label ?? item.action ?? undefined}
          className="menu-submenu"
          style={{
            position: subStyle?.position ?? "fixed",
            top: subStyle?.top ?? -9999,
            left: subStyle?.left ?? -9999,
            maxHeight: subStyle?.maxHeight,
            zIndex: 60,
            minWidth: 210,
            padding: "4px 0",
            background: "var(--bg-panel)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
            visibility: subStyle ? "visible" : "hidden",
          }}
        >
          {item.items!.map((child, i) => (
            <MenuItem key={i} item={child} title={title} path={[...path, i]} nav={nav} setNav={setNav} run={run} enabled={enabled} why={why} />
          ))}
        </div>
      )}
    </div>
  );

  // An action's own description is the tooltip — so what a menu item does is
  // documented in exactly one place (the registry), and a disabled item explains
  // itself rather than just looking broken.
  return description ? (
    <Tooltip content={description} placement="right" delay={450}>
      {row}
    </Tooltip>
  ) : (
    row
  );
}

/**
 * A file picker that resolves to text, or to base64 for a binary format, or to
 * null if cancelled.
 *
 * ⚠ `binary` exists because `File.text()` decodes UTF-8 and a `.xlsx` is a ZIP.
 * See the `file` descriptor above.
 */
export function readFile(accept: string, binary = false): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (!binary) return resolve(await file.text());
      const bytes = new Uint8Array(await file.arrayBuffer());
      // ⚠ Chunked: `String.fromCharCode(...bytes)` on a multi-megabyte workbook
      // overflows the argument limit and throws, which would read as a corrupt
      // file rather than as our own bug.
      let s = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      resolve(btoa(s));
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}
