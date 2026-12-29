// FORKED from Redline (src/ui/common/Select.tsx) on 2026-07-27.
// Sequence owns this copy and may diverge freely — that is the decision,
// not a lapse. The path is kept identical to the editor's so a shared
// package stays extractable if it is ever worth doing, which is a maybe,
// not a plan. Record divergence in ../../../SHARED_UI.md so the seam
// stays honest.

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Tooltip } from "./Tooltip";

export interface SelectOption<T extends string = string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  /** Optional non-interactive heading shown before the first consecutive option in this group. */
  group?: string;
}

interface SelectProps<T extends string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  id?: string;
  title?: string;
  ariaLabel?: string;
  /** Extra class(es) on the trigger button (for sizing per context). */
  className?: string;
  /** Optional inline style on the trigger button (for width/flex sizing). */
  style?: React.CSSProperties;
  /** Optional data-* attributes forwarded to the trigger button. */
  triggerProps?: Record<`data-${string}`, string | number | boolean | undefined>;
  /** Shown on the trigger when no option matches `value`. */
  placeholder?: string;
  /**
   * Command-menu mode: the trigger always shows this instead of the selected
   * option (e.g. a "Layout ▾" action menu that doesn't hold a value).
   */
  buttonLabel?: ReactNode;
  /** Hover/focus tooltip on the trigger (for icon-only triggers). */
  tooltip?: ReactNode;
  /** Force the tooltip's side (default "top"). */
  tooltipPlacement?: "top" | "bottom" | "left" | "right";
}

/** Plain text of an option label for type-ahead matching. */
function optionText(label: ReactNode): string {
  return typeof label === "string" ? label : "";
}

/**
 * A square, themeable dropdown that replaces the native <select> so the popup
 * matches the app's design across OSes. Accessible: combobox + listbox roles,
 * arrow/Home/End/Enter/Escape keys, type-ahead, and edge-aware up/down
 * placement. The popup is portaled to <body> so ancestor overflow never clips it.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  disabled,
  id,
  title,
  ariaLabel,
  className,
  style,
  triggerProps,
  placeholder = "Select…",
  buttonLabel,
  tooltip,
  tooltipPlacement = "top",
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const typeahead = useRef<{ buffer: string; at: number }>({ buffer: "", at: 0 });
  const listId = useId();

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const openMenu = () => {
    if (disabled) return;
    setHighlight(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    setPos(null);
    if (refocus) btnRef.current?.focus();
  };
  const choose = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    onChange(o.value);
    close();
  };

  // Place the popup against its button (edge-aware).
  const place = () => {
    const btn = btnRef.current;
    const pop = popRef.current;
    if (!btn || !pop) return;
    const r = btn.getBoundingClientRect();
    const ph = pop.offsetHeight;
    const below = window.innerHeight - r.bottom;
    const openUp = below < ph + 8 && r.top > below;
    setPos({
      left: Math.min(r.left, window.innerWidth - Math.max(r.width, 150) - 4),
      width: r.width,
      ...(openUp ? { bottom: window.innerHeight - r.top + 2 } : { top: r.bottom + 2 }),
    });
  };
  // Position the popup once it can be measured, before paint.
  useLayoutEffect(() => {
    if (!open) return;
    place();
  }, [open]);

  // Dismiss on outside pointer, scroll, or resize.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target;
      if (t instanceof Node && (btnRef.current?.contains(t) || popRef.current?.contains(t))) return;
      close(false);
    };
    // Scrolling WITHIN the (overflowing) list is reading it — never a dismissal.
    // ⚠⚠ SEQUENCE DIVERGENCE (2026-09-23): a page scroll MOVES the popup with its button
    // while the button is still on screen, and closes it only once the button has gone.
    // Closing on every scroll meant a select in a long rail panel, clicked while partly
    // off screen, opened and shut in the same instant — the click's own scroll-into-view
    // dismissed it (found driving the Dashboards editor). ⚠ The reasoning stays HERE, as
    // SHARED_UI.md asks; its index gains nothing but a line count. Redline has the same code.
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && popRef.current?.contains(e.target)) return;
      const r = btnRef.current?.getBoundingClientRect();
      if (r && r.bottom > 0 && r.top < window.innerHeight) place();
      else close(false);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  const step = (from: number, dir: 1 | -1): number => {
    const n = options.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + dir * k + n * k) % n;
      if (!options[i]?.disabled) return i;
    }
    return from;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setHighlight((h) => step(h, 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setHighlight((h) => step(h, -1));
        break;
      case "Home":
        e.preventDefault();
        setHighlight(step(-1, 1));
        break;
      case "End":
        e.preventDefault();
        setHighlight(step(0, -1));
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        choose(highlight);
        break;
      case "Escape":
        e.preventDefault();
        close();
        break;
      case "Tab":
        close(false);
        break;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
          const now = Date.now();
          const ta = typeahead.current;
          ta.buffer = now - ta.at > 700 ? e.key : ta.buffer + e.key;
          ta.at = now;
          const q = ta.buffer.toLowerCase();
          const idx = options.findIndex((o) => optionText(o.label).toLowerCase().startsWith(q));
          if (idx >= 0) setHighlight(idx);
        }
    }
  };

  const trigger = (
    <button
      ref={btnRef}
      id={id}
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-activedescendant={open ? `${listId}-${highlight}` : undefined}
      aria-label={ariaLabel}
      className={`uisel${className ? " " + className : ""}`}
      style={style}
      title={title}
      disabled={disabled}
      onClick={() => (open ? close() : openMenu())}
      onKeyDown={onKeyDown}
      {...triggerProps}
    >
      <span className="uisel-label">
        {buttonLabel ?? selected?.label ?? placeholder}
      </span>
      <span className="uisel-caret" aria-hidden="true">
        ▾
      </span>
    </button>
  );

  return (
    <>
      {tooltip ? (
        <Tooltip content={tooltip} placement={tooltipPlacement}>
          {trigger}
        </Tooltip>
      ) : (
        trigger
      )}

      {open &&
        createPortal(
          <div
            ref={popRef}
            id={listId}
            role="listbox"
            className="uisel-popup"
            style={{
              position: "fixed",
              left: pos?.left ?? -9999,
              top: pos?.top,
              bottom: pos?.bottom,
              minWidth: pos?.width,
              visibility: pos ? "visible" : "hidden",
            }}
          >
            {/*
              ⚠⚠ §18.2's `theme.scale`: THE POSITIONED BOX IS NEVER ZOOMED, its
              CONTENTS are. `zoom` scales an element's own lengths INCLUDING the
              inline `left`/`top` it was placed with — measured 2026-08-31 in
              WebKitGTK, a popup intended at `left: 900` rendered at 1575, 490px
              off a 1400px viewport. The box keeps its coordinates; this wrapper
              takes the zoom, and the box sizes itself to the scaled content.
              ⚠ `role="presentation"` so it is transparent to the accessibility
              tree — the options stay owned by the list, and `aria-controls` /
              `aria-activedescendant` address them by id regardless of nesting.
              ⚠ Safe for CSS too: nothing in `tokens.css` uses a child
              combinator on `.uisel-popup`, so the option rules still match.
            */}
            <div role="presentation" className="uisel-scale">
            {options.map((o, i) => {
              const showGroup = o.group && (i === 0 || options[i - 1]?.group !== o.group);
              return (
                <div key={o.value} role="presentation">
                  {showGroup && (
                    <div role="presentation" className="uisel-group">
                      {o.group}
                    </div>
                  )}
                  <div
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={o.value === value}
                    aria-disabled={o.disabled || undefined}
                    className={
                      "uisel-option" +
                      (i === highlight ? " highlight" : "") +
                      (o.value === value ? " selected" : "") +
                      (o.disabled ? " disabled" : "")
                    }
                    onMouseEnter={() => !o.disabled && setHighlight(i)}
                    onMouseDown={(e) => {
                      e.preventDefault(); // keep focus on the trigger
                      choose(i);
                    }}
                  >
                    {o.label}
                  </div>
                </div>
              );
            })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
