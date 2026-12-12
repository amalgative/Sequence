/**
 * §13.4's last clause — "**Sheet history** — structural changes: … permissions
 * changed."
 *
 * ⚠⚠ **This one genuinely needs its OWN hook, and that is the part of the earlier
 * claim that survived.** Columns, baselines and schedule settings live on the sheet,
 * so `startHistoryRecorder`'s subscription already sees them and only a second
 * differ was missing. Permissions do not: they live in `permissionsStore`, which the
 * sheet subscription never hears from. **A recorder watching the sheet cannot see a
 * grant being handed out, no matter how carefully it diffs.**
 *
 * ⚠ **This is the highest-consequence thing in the log and the least visible.**
 * Everything else records what somebody typed; this records who was let in. §14.1
 * requires an administrator to be able to audit a permission model, and "when did
 * this person get access, and who gave it to them" is the question an audit actually
 * asks — it is not answerable from a model that only shows its current state.
 *
 * ⚠ **LOCAL, like the structural entries beside it.** The permission model reaches
 * the server through §4a's admin API as a whole document, not as a stream of
 * changes, so the server sees the result and never the act. ⚠ And that is a limit
 * worth stating rather than papering over: **this log records what THIS client did,
 * so a change made from another admin's machine is not in it.** The authoritative
 * answer would have to come from the server recording its own writes, which §4a does
 * not do yet.
 *
 * ⚠ **Prose, for `historyExport`'s reason**: a typed before/after would mean a
 * second copy of the permission model inside the history, kept in step forever.
 */

import type { Assignment, DynamicView, Principal } from "./permissions";
import type { HistoryEntry, HistoryMeta } from "./history";

/** What the recorder compares. Structural, so a test needs no store. */
export interface PermissionsState {
  assignments: Assignment[];
  dynamicViews: DynamicView[];
}

const who = (p: Principal) => `${p.kind === "group" ? "Group " : ""}${p.id}`;

/** "the workspace" reads better than an empty scope id, and is what §14.1 means. */
const where = (a: Assignment) => (a.objectId ? `${a.scope} ${a.objectId}` : `every ${a.scope}`);

/** Who a view is shared with, or a phrase saying nobody — never an empty string. */
const shared = (v: DynamicView) =>
  v.principals.length === 0 ? "nobody" : v.principals.map(who).join(", ");

export function permissionEntries(
  prev: PermissionsState,
  next: PermissionsState,
  meta: HistoryMeta,
): HistoryEntry[] {
  const out: HistoryEntry[] = [];
  const say = (summary: string) =>
    out.push({ id: meta.nextId(), at: meta.at, author: meta.author, kind: "structure", summary });

  const beforeA = new Map(prev.assignments.map((a) => [a.id, a]));
  const afterA = new Map(next.assignments.map((a) => [a.id, a]));

  for (const [id, a] of afterA) {
    const old = beforeA.get(id);
    if (!old) {
      say(`${who(a.principal)} granted ${a.role} on ${where(a)}`);
      continue;
    }
    /**
     * ⚠ **A ROLE CHANGE is reported with both roles**, because "changed" alone is
     * useless to an audit: the question is always whether somebody was raised or
     * lowered, and by whom.
     */
    if (old.role !== a.role) say(`${who(a.principal)} changed from ${old.role} to ${a.role} on ${where(a)}`);
    if (old.scope !== a.scope || old.objectId !== a.objectId) {
      say(`${who(a.principal)}'s ${a.role} grant moved from ${where(old)} to ${where(a)}`);
    }
    // ⚠ Re-pointing a grant at a different PERSON is a grant to that person, and
    // must not read as an edit to the old one's access.
    if (old.principal.id !== a.principal.id || old.principal.kind !== a.principal.kind) {
      say(`A ${a.role} grant on ${where(a)} moved from ${who(old.principal)} to ${who(a.principal)}`);
    }
  }
  // ⚠ **Revocation is named as revocation.** It is the event an audit is most often
  // looking for, and "assignment removed" buries who lost what.
  for (const [id, a] of beforeA) {
    if (!afterA.has(id)) say(`${who(a.principal)}'s ${a.role} on ${where(a)} was revoked`);
  }

  const beforeV = new Map(prev.dynamicViews.map((v) => [v.id, v]));
  const afterV = new Map(next.dynamicViews.map((v) => [v.id, v]));

  for (const [id, v] of afterV) {
    const old = beforeV.get(id);
    if (!old) {
      say(`Dynamic view “${v.name}” created, shared with ${shared(v)}`);
      continue;
    }
    if (old.name !== v.name) say(`Dynamic view “${old.name}” renamed to “${v.name}”`);
    /**
     * ⚠ **A change to who it is shared with is reported as ACCESS**, not as an edit
     * to a view: §14.4 is explicit that sharing a view grants exactly the rows and
     * columns it exposes, so this is somebody gaining sight of a programme.
     */
    if (shared(old) !== shared(v)) say(`Dynamic view “${v.name}” now shared with ${shared(v)} (was ${shared(old)})`);
    // ⚠ Counts rather than ids: an auditor wants to know the EXPOSURE changed and by
    // how much, and a list of column ids means nothing to a person reading a log.
    if (old.columnIds.length !== v.columnIds.length) {
      say(`Dynamic view “${v.name}” now exposes ${v.columnIds.length} column(s), was ${old.columnIds.length}`);
    }
    if (old.editableColumnIds.length !== v.editableColumnIds.length) {
      say(`Dynamic view “${v.name}” now allows editing ${v.editableColumnIds.length} column(s), was ${old.editableColumnIds.length}`);
    }
    if (JSON.stringify(old.rows) !== JSON.stringify(v.rows)) {
      say(`Dynamic view “${v.name}”'s row filter changed`);
    }
  }
  for (const [id, v] of beforeV) {
    if (!afterV.has(id)) say(`Dynamic view “${v.name}” deleted — it was shared with ${shared(v)}`);
  }

  return out;
}
