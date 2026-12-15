/**
 * An import's PEOPLE — `io/import/importedPeople.ts`, shared by the Schedule XML and XER importers:
 * an assignment's units, a day's hours from its windows, the "typical" day of a calendar, and
 * laying the people onto the sheet. Pinned by the 0.6.5 mutation sweep; each case on its boundary.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { importedAssignment, importedResource, typicalHours, windowHours, withPeople } from "./importedPeople";
import { createScheduleSheet } from "../../model/factory";
import type { WeekdayName } from "../../model/dates";

test("an assignment's units: 0% is 0, a nonsense figure is the full-time 100", () => {
  assert.equal(importedAssignment("res_a", 0).units, 0);
  assert.equal(importedAssignment("res_a", 50).units, 50);
  assert.equal(importedAssignment("res_a", Number.POSITIVE_INFINITY).units, 100);
  assert.equal(importedAssignment("res_a", Number.NaN).units, 100);
  assert.equal(importedAssignment("res_a", -5).units, 100);
});

test("a window that ends where it starts is a whole day, run through midnight", () => {
  assert.equal(windowHours([{ from: "08:00", to: "08:00" }]), 24);
  assert.equal(windowHours([{ from: "22:00", to: "06:00" }]), 8, "control: past midnight");
  assert.equal(windowHours([{ from: "08:00:00", to: "12:00:00" }, { from: "13:00", to: "17:00" }]), 8);
});

const week = (pairs: [WeekdayName, number][]) => new Map<WeekdayName, number>(pairs);

test("the typical day: the COMMONEST working day's hours — days off do not count, and a tie goes to the longer day", () => {
  assert.equal(typicalHours(week([["monday", 8], ["tuesday", 8], ["wednesday", 0], ["thursday", 0], ["friday", 0], ["saturday", 0], ["sunday", 0]])), 8, "two working days among five off");
  assert.equal(typicalHours(week([["monday", 8], ["tuesday", 8], ["wednesday", 6], ["thursday", 6]])), 8, "a tie, the longer day first");
  assert.equal(typicalHours(week([["monday", 6], ["tuesday", 6], ["wednesday", 8], ["thursday", 8]])), 8, "a tie, the longer day last");
  assert.equal(typicalHours(week([["monday", 8], ["tuesday", 8], ["wednesday", 8], ["thursday", 10]])), 8, "one long day does not beat three ordinary ones");
  assert.equal(typicalHours(week([["monday", 0]])), null, "no working day: no typical day");
});

test("people laid onto a sheet turn resourcing ON only when someone is assigned", () => {
  const sheet = { ...createScheduleSheet("P"), resourcingEnabled: false };
  const someone = importedResource("Alice", "person");
  const unassigned = withPeople(sheet, { resources: [someone], assignments: {}, resourceCalendars: {} });
  assert.equal(unassigned.resourcingEnabled, false);
  const assigned = withPeople(sheet, { resources: [someone], assignments: { row_x: [importedAssignment(someone.id, 100)] }, resourceCalendars: {} });
  assert.equal(assigned.resourcingEnabled, true);
});
