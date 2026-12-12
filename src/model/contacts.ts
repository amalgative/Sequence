/**
 * §2.1's CONTACT column — "One or many people. Resolves against workspace members
 * and external contacts."
 *
 * ⚠⚠ **A contact cell was a TEXT box until 2026-10-02**, so the Owner column —
 * which §7.7 makes the address of every alert, update request and approval — was
 * spelled however somebody spelled it that day. "S. Reid", "Sam Reid" and
 * "sam reid" are three owners to the alert that looks for one. The list below is
 * what the cell now OFFERS, so the spelling already in use is the easy one.
 *
 * ## Who is "known"
 *
 * The spec names two kinds of people, and this product holds three lists of them:
 *
 * - **Workspace members** — the people §14's permissions are granted to (a
 *   `user` principal), and you: the name you go by in a shared room.
 * - **External contacts** — §7.1's pool holds people "without those people
 *   holding accounts", so every PERSON in the resource pool is one.
 * - **The names already in this sheet's contact columns.** There is no address
 *   book anywhere else: a subcontractor's foreman typed into Owner last week is
 *   the only record that he exists, and offering him back is what stops the
 *   second spelling.
 *
 * ⚠ **A crew, a machine and a material are NOT contacts.** §7.1 types the pool,
 * and only a Person is somebody.
 *
 * ## ⚠⚠ Free entry stays — deliberately
 *
 * The list SUGGESTS and never refuses. "External contacts" are, by the spec's own
 * word, people with no account, and there is no directory of them to resolve
 * against except the one this file builds from what has been typed — so refusing
 * a name nobody has used yet would make the first mention of anyone impossible.
 * ⚠ `restrictToListValues` is therefore NOT applied to a contact column (the
 * header menu offers it on a dropdown only, as before): the "list" here is three
 * stores that change under the column, and a rule that refused a name one day
 * and accepted it the next — because somebody edited the resource pool — is a
 * rule nobody could predict.
 *
 * ## One or many
 *
 * Several people in one cell are separated by commas, which is how the cell has
 * always displayed an array. ⚠ **Except the OWNER**: §7.7 makes the owner ONE
 * contact ("a contact who is accountable"), and `ownerOf` reads the whole cell as
 * one name — so picking for an Owner REPLACES rather than adds.
 */

import type { Column } from "./column";
import type { Row } from "./row";

/** Where a known person came from — shown beside the name so a choice is informed. */
export type ContactSource = "you" | "member" | "resource" | "external" | "sheet";

export interface KnownContact {
  readonly name: string;
  readonly source: ContactSource;
}

/** The minimum of a resource this needs, so a test can build one by hand. */
export interface PoolPerson {
  readonly kind: string;
  readonly name: string;
  readonly external?: boolean;
}

export interface ContactSources {
  /** The name you go by — `collab.displayName`, else `collab.identity`. */
  readonly self?: string;
  /** §14's people: every `user` principal a role is granted to. */
  readonly members?: readonly string[];
  /** §7.1's pool. Only `person` resources are contacts. */
  readonly pool?: readonly PoolPerson[];
  /** This sheet, for the names already typed into its contact columns. */
  readonly columns?: readonly Pick<Column, "id" | "type" | "system">[];
  readonly rows?: readonly Pick<Row, "cells">[];
}

/**
 * Does this contact column hold MANY people? Every contact column but the Owner.
 */
export function holdsMany(column: Pick<Column, "type" | "system">): boolean {
  return column.type === "contact" && column.system !== "owner";
}

/** The people in one stored contact cell — split on commas, trimmed, blanks dropped. */
export function peopleIn(value: unknown): string[] {
  const parts = Array.isArray(value) ? value.map(String) : typeof value === "string" ? value.split(",") : [];
  return parts.map((p) => p.trim()).filter((p) => p !== "");
}

/**
 * Everybody the contact picker offers, alphabetically, each name once.
 *
 * ⚠ Deduplicated CASE-INSENSITIVELY, and the FIRST source wins — in the order
 * you, members, the pool, the sheet. That order is deliberate: the most
 * authoritative spelling is the one kept, so a member typed "sam reid" into a
 * cell once does not demote "Sam Reid" from the permissions list to a lower-case
 * variant.
 *
 * ⚠ Owner cells are read WHOLE (one person), others split on commas — the same
 * rule `holdsMany` gives the picker, or a name typed with a comma into an Owner
 * would come back as two people.
 */
export function knownContacts(src: ContactSources): KnownContact[] {
  const out: KnownContact[] = [];
  const seen = new Set<string>();
  const add = (raw: string, source: ContactSource) => {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (name === "" || seen.has(key)) return;
    seen.add(key);
    out.push({ name, source });
  };

  if (src.self) add(src.self, "you");
  for (const m of src.members ?? []) add(m, "member");
  for (const r of src.pool ?? []) {
    if (r.kind === "person") add(r.name, r.external ? "external" : "resource");
  }
  const contactColumns = (src.columns ?? []).filter((c) => c.type === "contact");
  for (const row of src.rows ?? []) {
    for (const c of contactColumns) {
      const v = row.cells[c.id];
      const names = holdsMany(c) ? peopleIn(v) : typeof v === "string" ? [v] : [];
      for (const n of names) add(n, "sheet");
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}
