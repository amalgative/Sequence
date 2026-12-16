import { test } from "node:test";
import assert from "node:assert/strict";
import { contactBadgeColor, contactInitials } from "./contactBadge";

test("contactInitials extracts clean 1-2 character initials from single and multi-word names", () => {
  assert.equal(contactInitials("Alex Rivera"), "AR");
  assert.equal(contactInitials("sam"), "SA");
  assert.equal(contactInitials("lee.chen"), "LC");
  assert.equal(contactInitials("   "), "?");
});

test("contactBadgeColor is deterministic and returns palette hex colors", () => {
  const c1 = contactBadgeColor("Alex Rivera");
  const c2 = contactBadgeColor("Alex Rivera");
  assert.equal(c1, c2);
  assert.match(c1, /^#[0-9a-f]{6}$/i);
});
