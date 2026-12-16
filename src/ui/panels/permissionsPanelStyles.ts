import type React from "react";

export const row: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  padding: "6px 10px",
  fontSize: 12,
};

/**
 * A text input that obeys the theme.
 *
 * ⚠ **A bare `<input>` renders WHITE in dark mode**, with black text and the
 * platform's own grey border, because a browser's default control colours have
 * nothing to do with this app's tokens. Every field on this panel had that defect
 * — the ones added with §14.3's publishing and the five that predated it — while
 * the toolbar's own filter box has always been correct, because it inlines the
 * tokens by hand.
 *
 * ⚠ **One constant, applied at every field**, rather than the tokens copied into
 * each `style` prop: the copies are what let five fields sit wrong without anybody
 * noticing that the sixth was right. It lives here rather than in `common/`
 * because that directory is a FOUR-TREE fork (`../../../../SHARED_UI.md`) and a new shared
 * component there is a four-way change; this is one panel's bug.
 */
export const field: React.CSSProperties = {
  padding: "4px 7px",
  fontSize: 12,
  minWidth: 0,
  boxSizing: "border-box",
  backgroundColor: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
};

export const groupTitle: React.CSSProperties = {
  fontSize: 11,
  letterSpacing: 0.6,
  textTransform: "uppercase",
  color: "var(--text-dim)",
  padding: "14px 10px 4px",
};
