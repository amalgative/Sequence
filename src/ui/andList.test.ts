/**
 * The list join in `SettingsPanel`'s "not a group yet" sentence.
 *
 * ⚠⚠ **THIS EXISTS BECAUSE DRIVING FOUND IT AND NOTHING ELSE COULD.** The
 * sentence joined its groups with `", "`, which reads acceptably at four —
 * *"Grid, Scheduling, Output, Advanced are not groups in Settings yet"* — and
 * became **"Output, Advanced are not groups"** the moment Grid and Scheduling
 * were BUILT and the list shrank to two.
 *
 * ⚠ A string a matcher cannot fault and a reader can. The panel already chose
 * between *"is not a group"* and *"are not groups"*, so the sentence was always
 * meant to read as prose; only the join was missing.
 *
 * ⚠⚠ **THE TWO-ITEM CASE IS THE WHOLE POINT.** One item and three items were
 * both already correct under a plain `join(", ")` — one because there is
 * nothing to join, three because "A, B and C" and "A, B, C" differ only in
 * polish. **Two is where a comma is simply wrong**, and two is what shipping a
 * feature produces as the list empties.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { andList } from "./SettingsPanel";

test("⚠ one item is itself, and nothing is empty", () => {
  assert.equal(andList(["Advanced"]), "Advanced");
  assert.equal(andList([]), "");
});

test("⛔⛔ TWO ITEMS TAKE `and`, NEVER A COMMA — the case that shipped wrong", () => {
  assert.equal(andList(["Output", "Advanced"]), "Output and Advanced");
});

test("⚠ three or more keep their commas and end with `and`", () => {
  assert.equal(andList(["Grid", "Output", "Advanced"]), "Grid, Output and Advanced");
  assert.equal(
    andList(["Grid", "Scheduling", "Output", "Advanced"]),
    "Grid, Scheduling, Output and Advanced",
  );
});

test("⚠⚠ the sentence it builds reads as English at the length the product is at NOW", () => {
  // ⚠ The live list: Output and Advanced are the two §18.2.1 groups still
  // unbuilt. If a third is ever built, this reads "Advanced is not a group"
  // through the panel's own singular branch — which is why that branch stays.
  const groups = ["Output", "Advanced"];
  const sentence = `${andList(groups)} ${groups.length === 1 ? "is not a group" : "are not groups"} in Settings yet.`;
  assert.equal(sentence, "Output and Advanced are not groups in Settings yet.");
});
