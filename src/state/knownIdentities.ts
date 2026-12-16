/**
 * Who this room is known to hold — the list `mentionsIn` asks when a mention has a `#` in it.
 *
 * ⚠ **Every place a mention is read asks THIS**, so the grant written on the author's machine
 * (`commentsStore.add`) and the notification filed on the recipient's (`notificationsStore`) read
 * "@ann#site2" the same way whenever they can see the same people.
 *
 * What counts as known, all of it things this client already holds:
 * - **you** — `settings.collab.identity`. Without it, a colleague's "@ann#site2" would reach the
 *   `ann#site2` at this keyboard as a mention of "ann", and they would never be told.
 * - **§14's people** — every `user` principal a role, a dynamic view or a mention grant names, and
 *   whoever granted a mention.
 * - **the conversation** — authors, resolvers and reactors (`knownIdentities` in `model/comment`).
 *
 * ⚠⚠ **NOT the presence roster.** Presence carries a display NAME, never an identity (the wire's
 * `presence.name`), and a mention grant is resolved by identity — reading "@Ann#2" as a person
 * because somebody's display name is spelled that way would grant sight of the row to a name no
 * grant can match. Carrying identity in presence would be a wire change.
 */

import { formatMentionToken, knownIdentities, type Comment } from "../model/comment";
import { usePermissionsStore } from "./permissionsStore";
import { useSettingsStore } from "./settingsStore";

export function roomIdentities(comments: readonly Comment[]): Set<string> {
  const p = usePermissionsStore.getState();
  const people: string[] = [];
  for (const a of p.assignments) if (a.principal.kind === "user") people.push(a.principal.id);
  for (const v of p.dynamicViews) for (const pr of v.principals) if (pr.kind === "user") people.push(pr.id);
  for (const g of p.mentionGrants) {
    if (g.principal.kind === "user") people.push(g.principal.id);
    people.push(g.grantedBy);
  }
  return knownIdentities({ self: useSettingsStore.getState().settings.collab.identity, people, comments });
}

/**
 * Clean `@handle` / `@email@domain` tokens for quick-insert mention chips in comment composers.
 */
export function roomMentionTokens(comments: readonly Comment[], excludeActor: string | null, limit = 6): string[] {
  const out: string[] = [];
  for (const id of roomIdentities(comments)) {
    if (!id || id === excludeActor) continue;
    const token = formatMentionToken(id);
    if (token && !out.includes(token)) out.push(token);
    if (out.length >= limit) break;
  }
  return out;
}
