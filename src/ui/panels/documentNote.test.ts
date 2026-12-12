/**
 * The look-ahead panel's export message belongs to the schedule it was written about (decided
 * 2026-10-03: replacing the schedule must clear it). The panel keeps the store's `documentEpoch`
 * beside the message; these pin the rule and the store's half of it together.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { noteFor } from "./documentNote";
import { useSheetStore } from "../../store/sheetStore";
import { createScheduleSheet, demoSheet } from "../../model/factory";

test("a message is shown while its schedule is open, and not after it is replaced", () => {
  const note = { text: "Written to /tmp/look-ahead.pdf", epoch: 3 };
  assert.equal(noteFor(note, 3), "Written to /tmp/look-ahead.pdf", "control: the message shows for its own schedule");
  assert.equal(noteFor(note, 4), null, "the old schedule's export message survived the replacement");
  assert.equal(noteFor(null, 3), null);
});

test("every replacement moves documentEpoch; an edit does not", () => {
  const s = () => useSheetStore.getState();
  s().setSheet(demoSheet());
  const a = s().documentEpoch;
  // An edit — the same schedule, committed whole — is not a replacement.
  s().setSheet({ ...s().sheet, name: "Renamed" });
  assert.equal(s().documentEpoch, a, "an edit cleared the panel's message");
  s().newSheet();
  const b = s().documentEpoch;
  assert.ok(b > a, "File ▸ New did not move the epoch");
  s().replaceSheet(createScheduleSheet("Imported"));
  assert.ok(s().documentEpoch > b, "an import did not move the epoch");
});
