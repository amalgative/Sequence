/**
 * A chord that works only with the timeline focused is labelled so — `shortcutLabel`'s " (Gantt)".
 *
 * ⚠ Found 2026-10-03: *Schedule ▸ Move a day later* printed `Alt+Shift+→`, which in the grid is
 * Indent. Each claim sits beside a control that must NOT carry the note, so a note added to every
 * label, or to none, fails here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatChord, detectPlatform } from "./chord";
import { KeyRegistry } from "./registry";
import { shortcutLabel, timelineOnly, TIMELINE_NOTE } from "./index";

const fmt = (k: string) => formatChord(k, detectPlatform());

test("the nudge's label says it is the Gantt's; Indent on the same chord, and Save, say nothing more", () => {
  assert.equal(shortcutLabel("row.nudge", { days: 1 }), fmt("alt+shift+right") + TIMELINE_NOTE);
  assert.equal(shortcutLabel("row.nudge", { days: -1 }), fmt("alt+shift+left") + TIMELINE_NOTE);
  assert.equal(TIMELINE_NOTE, " (Gantt)");
  // Controls: the grid's binding of the SAME chord, and an app-wide one.
  assert.ok(shortcutLabel("row.indent")?.length, "control: Indent is bound");
  assert.ok(!shortcutLabel("row.indent")!.includes(TIMELINE_NOTE));
  assert.equal(shortcutLabel("file.save"), fmt("mod+s"));
});

test("timelineOnly reads the binding's own when — timeline-only yes; grid, app-wide, both-surfaces and neither no", () => {
  const r = new KeyRegistry(
    [
      {
        name: "t",
        bindings: [
          { key: "F2", command: "a", when: "timeline && !editing" },
          { key: "F3", command: "b", when: "grid && !editing" },
          { key: "F4", command: "c", when: "app" },
          { key: "F6", command: "d", when: "timeline || grid" },
          // Fires on NEITHER surface outside a cell editor — absent from the grid is not "the Gantt's".
          { key: "F7", command: "e", when: "editing" },
        ],
      },
    ],
    { mac: false },
  );
  const by = (c: string) => r.all().find((b) => b.command === c)!;
  assert.equal(timelineOnly(by("a")), true);
  assert.equal(timelineOnly(by("b")), false);
  assert.equal(timelineOnly(by("c")), false);
  assert.equal(timelineOnly(by("d")), false);
  assert.equal(timelineOnly(by("e")), false);
});
