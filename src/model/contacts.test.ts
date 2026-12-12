/**
 * §2.1's contact column — "Resolves against workspace members and external
 * contacts" — and who the picker therefore knows.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { holdsMany, knownContacts, peopleIn } from "./contacts";
import type { Column } from "./column";

const owner = { id: "c-owner" as Column["id"], type: "contact" as const, system: "owner" as const };
const reviewers = { id: "c-rev" as Column["id"], type: "contact" as const, system: undefined };
const notes = { id: "c-notes" as Column["id"], type: "text" as const, system: undefined };

test("all three lists are offered — you, the members, the pool's people, the sheet's names", () => {
  const known = knownContacts({
    self: "Lee Park",
    members: ["ana@firm.example"],
    pool: [{ kind: "person", name: "Sam Reid" }],
    columns: [owner],
    rows: [{ cells: { "c-owner": "Dana Whitfield" } }],
  });
  assert.deepEqual(
    known.map((k) => [k.name, k.source]),
    [
      ["ana@firm.example", "member"],
      ["Dana Whitfield", "sheet"],
      ["Lee Park", "you"],
      ["Sam Reid", "resource"],
    ],
  );
});

test("⚠ only a PERSON in the pool is a contact — not a crew, a machine or a material", () => {
  const known = knownContacts({
    pool: [
      { kind: "person", name: "Sam Reid" },
      { kind: "crew", name: "Formwork gang" },
      { kind: "equipment", name: "Tower crane" },
      { kind: "material", name: "C40 concrete" },
    ],
  });
  assert.deepEqual(known.map((k) => k.name), ["Sam Reid"]);
});

test("§7.1's external person is offered, and SAYS it is external", () => {
  const known = knownContacts({ pool: [{ kind: "person", name: "Jo Foreman", external: true }] });
  assert.deepEqual(known, [{ name: "Jo Foreman", source: "external" }]);
});

test("⚠⚠ each person once, any case — and the FIRST source's spelling is kept", () => {
  const known = knownContacts({
    members: ["Sam Reid"],
    pool: [{ kind: "person", name: "SAM REID" }],
    columns: [owner],
    rows: [{ cells: { "c-owner": "sam reid" } }, { cells: { "c-owner": "  Sam Reid  " } }],
  });
  assert.deepEqual(known, [{ name: "Sam Reid", source: "member" }], "a lower source's spelling won, or a duplicate stayed");
});

test("⚠ the sheet's names come from EVERY contact column, and only contact columns", () => {
  const known = knownContacts({
    columns: [owner, reviewers, notes],
    rows: [{ cells: { "c-owner": "Dana", "c-rev": "Kit, Lou", "c-notes": "Not A Person" } }],
  });
  assert.deepEqual(known.map((k) => k.name), ["Dana", "Kit", "Lou"]);
});

test("⚠⚠ an OWNER cell is read WHOLE — one accountable person, even with a comma in it", () => {
  const known = knownContacts({ columns: [owner], rows: [{ cells: { "c-owner": "Reid, Sam" } }] });
  assert.deepEqual(known.map((k) => k.name), ["Reid, Sam"], "the owner was split into two people");
  assert.equal(holdsMany(owner), false);
  assert.equal(holdsMany(reviewers), true);
  assert.equal(holdsMany(notes), false, "a text column holds no people");
});

test("blank names and whitespace are no one", () => {
  const known = knownContacts({ self: "  ", members: ["", "   "], columns: [reviewers], rows: [{ cells: { "c-rev": " , ," } }] });
  assert.deepEqual(known, []);
});

test("sorted by name, ignoring case", () => {
  const known = knownContacts({ members: ["bea", "Al", "cy"] });
  assert.deepEqual(known.map((k) => k.name), ["Al", "bea", "cy"]);
});

test("peopleIn splits a stored cell — a string on commas, or an array", () => {
  assert.deepEqual(peopleIn("Kit,  Lou ,"), ["Kit", "Lou"]);
  assert.deepEqual(peopleIn(["Kit", " Lou "]), ["Kit", "Lou"]);
  assert.deepEqual(peopleIn(null), []);
  assert.deepEqual(peopleIn(3), []);
});
