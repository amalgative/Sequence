/**
 * A comment's author and a mention grant's grantor are IDENTITIES — shown whole (0.6.6).
 *
 * `personOfRoomAuthor` (once `displayAuthor`) drops an `identity#session` author's session. A comment's
 * `author` (and its `resolvedBy`) and a grant's `grantedBy` carry no session: they are the identity as
 * set. Put through that cut an identity that holds a `#` ("ann#site2") came out as somebody else ("ann") — in
 * the Detail panel's comments, though the Comments panel showed the same comment whole, and in the
 * Permissions panel's mention grants, the list that exists to audit who widened access.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RowActivity, RowComments } from "./RowDetailPanel";
import { PermissionsPanel } from "./PermissionsPanel";
import { HistoryPanel } from "./HistoryPanel";
import { authorsIn } from "./activityLog";
import { useHistoryStore } from "../../state/historyStore";
import { useSheetStore } from "../../store/sheetStore";
import { useCommentsStore } from "../../state/commentsStore";
import { usePermissionsStore } from "../../state/permissionsStore";
import { CommentSchema } from "../../model/comment";
import { demoSheet } from "../../model/factory";
import { newId, type RowId } from "../../model/ids";

/**
 * Render with the stores as they ARE. ⚠ A static render reads a store's INITIAL state (zustand's
 * server snapshot), so the current state is laid over it for the render and taken back after —
 * `calendarShading.test.ts`'s way.
 */
function render(component: () => unknown): string {
  const stores = [useSheetStore, useCommentsStore, usePermissionsStore] as unknown as { getState: () => object; getInitialState: () => object }[];
  const saved = stores.map((s) => ({ ...s.getInitialState() }));
  stores.forEach((s) => Object.assign(s.getInitialState(), s.getState()));
  try {
    return renderToStaticMarkup(createElement(component as () => null));
  } finally {
    stores.forEach((s, i) => {
      const init = s.getInitialState() as Record<string, unknown>;
      for (const k of Object.keys(init)) delete init[k];
      Object.assign(init, saved[i]);
    });
  }
}

/** Text as a reader sees it — React splits adjacent expressions with `<!-- -->` in static markup. */
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("the Detail panel shows a comment's author and its resolver whole, `#` and all", () => {
  useSheetStore.getState().setSheet(demoSheet());
  const rowId = useSheetStore.getState().sheet.rows[1]!.id as RowId;
  useSheetStore.getState().select(rowId, null);
  useCommentsStore.getState().load([
    CommentSchema.parse({ id: newId("comment"), rowId: String(rowId), author: "ann#site2", at: 1_760_000_000_000, body: "Pour moved", resolvedAt: 1_760_000_100_000, resolvedBy: "bob#yard#3" }),
  ]);
  try {
    const shown = text(render(RowComments));
    assert.match(shown, /Pour moved/, "the control: the comment is on screen");
    assert.match(shown, /ann#site2 ·/, `the author was cut: ${shown}`);
    assert.match(shown, /resolved by bob#yard#3/, `the resolver was cut: ${shown}`);
  } finally {
    useCommentsStore.getState().load([]);
  }
});

test("⚠⚠ the History panel names this machine's ann#site2 whole — in the line and in the person picker", () => {
  // The local log stores the identity as set; cutting it at its `#` showed "ann", somebody else (0.6.6).
  useSheetStore.getState().setSheet(demoSheet());
  const rowId = String(useSheetStore.getState().sheet.rows[1]!.id);
  const saved = useHistoryStore.getState().entries;
  useHistoryStore.setState({
    entries: [{ id: "h_site2", at: Date.now(), author: "ann#site2", kind: "row", rowId }],
    remote: null,
  });
  const init = useHistoryStore.getInitialState() as unknown as Record<string, unknown>;
  const before = { ...init };
  Object.assign(init, useHistoryStore.getState());
  try {
    const html = render(HistoryPanel);
    const shown = text(html);
    assert.match(shown, /Added row 2/, `the control: the entry is on screen: ${shown}`);
    assert.match(shown, /· ann#site2 /, `the entry's author was cut: ${shown}`);
    assert.match(html, /aria-label="Filter by person"/, "the person picker rendered");
    const pickerPeople = authorsIn(useHistoryStore.getState().entries);
    assert.deepEqual(pickerPeople, ["ann#site2"], "the picker cut or altered the person");
    assert.ok(!pickerPeople.includes("ann"), "the picker offered somebody else");
  } finally {
    for (const k of Object.keys(init)) delete init[k];
    Object.assign(init, before);
    useHistoryStore.setState({ entries: saved });
  }
});

test("⚠ the Detail panel's Activity names this machine's ann#site2 whole", () => {
  useSheetStore.getState().setSheet(demoSheet());
  const rowId = useSheetStore.getState().sheet.rows[1]!.id as RowId;
  useSheetStore.getState().select(rowId, null);
  const saved = useHistoryStore.getState().entries;
  useHistoryStore.setState({ entries: [{ id: "h_act", at: 1_760_000_000_000, author: "ann#site2", kind: "row", rowId: String(rowId) }], remote: null });
  const init = useHistoryStore.getInitialState() as unknown as Record<string, unknown>;
  const before = { ...init };
  Object.assign(init, useHistoryStore.getState());
  try {
    const shown = text(render(RowActivity));
    assert.match(shown, /Row created/, `the control: the entry is on screen: ${shown}`);
    assert.match(shown, /· ann#site2 \(as declared\)/, `the author was cut: ${shown}`);
  } finally {
    for (const k of Object.keys(init)) delete init[k];
    Object.assign(init, before);
    useHistoryStore.setState({ entries: saved });
  }
});

test("the Permissions panel names a mention grant's grantor whole", () => {
  useSheetStore.getState().setSheet(demoSheet());
  const sheet = useSheetStore.getState().sheet;
  const rowId = String(sheet.rows[1]!.id);
  const g = usePermissionsStore.getState().addMentionGrant({
    principal: { kind: "user", id: "kim@example.test" },
    sheetId: String(sheet.id),
    rowId,
    grantedBy: "ann#site2",
    at: 1_760_000_000_000,
    commentId: newId("comment"),
  });
  try {
    const shown = text(render(PermissionsPanel));
    assert.match(shown, /kim@example\.test can see Row 2/, "the control: the grant is listed");
    assert.match(shown, /granted by ann#site2 on/, `the grantor was cut: ${shown.slice(shown.indexOf("granted by"), shown.indexOf("granted by") + 60)}`);
  } finally {
    usePermissionsStore.getState().removeMentionGrant(g.id);
  }
});
