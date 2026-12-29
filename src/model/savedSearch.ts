/**
 * §19's search — the vocabulary of what it finds, and a SAVED search.
 *
 * ⛔ Owner's ruling, 2026-09-24: search covers the OPEN schedule — rows, comments, reports,
 * dashboards, packs, snapshots, views, conditional-formatting rules and settings — with type
 * facets, recent searches and saved ones. Attachment contents and other workspaces wait for the
 * server, and the search says so.
 *
 * ⚠ Saved searches live ON THE SHEET, like views and reports: a search worth naming is about
 * THIS programme ("everything on the east stair"), and it should travel with the file to whoever
 * opens it next. RECENT searches are the person's own and live with their settings instead —
 * `state/searchStore.ts` says why they are not a settings row.
 * ⚠ Schema 7 is unreleased, so the key joins it with a default rather than bumping (`io/amsq.ts`).
 */

import { z } from "zod";
import { idSchema } from "./ids";

/** What a search result can be — the facets, in the order the facet strip shows them. */
export const SEARCH_KINDS = ["row", "comment", "history", "report", "dashboard", "pack", "snapshot", "view", "rule", "map", "board", "document", "room", "setting"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/** What a person calls each facet. */
export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
  row: "Rows",
  comment: "Comments",
  history: "Activity history",
  report: "Reports",
  dashboard: "Dashboards",
  pack: "Report packs",
  snapshot: "Snapshots",
  view: "Views",
  rule: "Formatting rules",
  map: "Milestone maps",
  board: "Design Board",
  document: "Linked documents",
  room: "Workspace rooms",
  setting: "Settings",
};

/**
 * What search cannot reach yet, said where the results are rather than left for somebody to
 * discover by not finding a thing they know is there.
 */
export const SEARCH_NOT_YET = "Attachment contents and closed workspace files are not searched — run `List workspace rooms` under Permissions to index remote rooms.";

export const SavedSearchSchema = z
  .object({
    id: idSchema("savedSearch"),
    name: z.string().min(1),
    query: z.string(),
    /** The facets it was saved with. Empty means every kind. */
    kinds: z.array(z.enum(SEARCH_KINDS)).default([]),
  })
  .strict();
export type SavedSearch = z.infer<typeof SavedSearchSchema>;
