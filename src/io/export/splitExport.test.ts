/**
 * §4.2's split task in the schedule EXPORTS — Schedule XML and XER (§17.3). Neither writes the
 * pause itself, so the export must not lie: the duration is the WORK, the start and finish are the
 * scheduled dates (which include the pause), and the fidelity report says the pause did not travel.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { scheduleSheet } from "../../engine/bridge";
import { ReportBuilder } from "../fidelity";
import { toScheduleXml } from "./scheduleXml";
import { toScheduleXer } from "./xer";

function sheetWith(splits: string): Sheet {
  const s = demoSheet() as Sheet;
  const name = s.columns[0].id;
  const col = findSystemColumn(s.columns, "splits")!.id;
  return { ...s, rows: s.rows.map((r) => (r.cells[name] === "Excavate" ? { ...r, cells: { ...r.cells, [col]: splits } } : r)) as Sheet["rows"] };
}
const exportBoth = (sheet: Sheet) => {
  const result = scheduleSheet(sheet)!;
  const sx = new ReportBuilder("Schedule XML", "export", "tasks");
  const xer = new ReportBuilder("XER", "export", "activities");
  const xml = toScheduleXml({ sheet, result, now: 0, report: sx });
  toScheduleXer({ sheet, result, now: 0, report: xer });
  const entry = (r: ReportBuilder) => r.build(sheet.rows.length).entries.find((e) => e.what === "split task");
  return { xml, sx: entry(sx), xer: entry(xer) };
};

test("a split task: Schedule XML writes the WORK as the duration and the scheduled dates — and both reports say the pause is not written", () => {
  const { xml, sx, xer } = exportBoth(sheetWith("2d after 2d"));
  const excavate = xml.slice(xml.indexOf("<Name>Excavate</Name>"), xml.indexOf("</Task>", xml.indexOf("<Name>Excavate</Name>")));
  assert.match(excavate, /<Duration>PT40H0M0S<\/Duration>/, "five days of work, not seven of span");
  assert.match(excavate, /<Start>2026-01-05T08:00:00<\/Start>/);
  assert.match(excavate, /<Finish>2026-01-13T17:00:00<\/Finish>/, "the finish as scheduled, pause included");
  for (const e of [sx, xer]) {
    assert.ok(e, "the report names the split task");
    assert.equal(e!.level, "approximated");
    assert.equal(e!.count, 1);
    assert.match(e!.detail!, /The pause itself is not written/);
    assert.ok(!/§|spec\.md|ROADMAP/.test(e!.detail!), "plain words, no internal reference");
  }
});

test("control: with no pause — or a pause that does nothing — neither report mentions a split", () => {
  assert.deepEqual([exportBoth(sheetWith("")).sx, exportBoth(sheetWith("")).xer], [undefined, undefined]);
  // A pause after the last day of work moves no date, so there is nothing for the export to lose.
  const idle = exportBoth(sheetWith("2d after 5d"));
  assert.deepEqual([idle.sx, idle.xer], [undefined, undefined]);
});
