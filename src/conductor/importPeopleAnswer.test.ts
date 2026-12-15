/**
 * What an import's answer says about the file's PEOPLE — `peopleNote` in `conductor/actions.ts`,
 * shared by the Schedule XML and XER importers. Pinned by the 0.6.5 mutation sweep: a file with
 * nobody in it says nothing about people; a file with someone says who joined the pool.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useResourcePoolStore } from "../state/resourcePoolStore";

const XER_TASK = [
  "ERMHDR\t19.12",
  "%T\tPROJECT",
  "%F\tproj_id\tproj_short_name",
  "%R\t1\tP",
  "%T\tTASK",
  "%F\ttask_id\tproj_id\ttask_code\ttask_name\ttarget_drtn_hr_cnt",
  "%R\t10\t1\tA100\tDig\t40",
];
const XER_PERSON = [
  "%T\tRSRC",
  "%F\trsrc_id\trsrc_name\trsrc_short_name\trsrc_type",
  "%R\t5\tA. Mason\tAM\tRT_Labor",
  "%T\tTASKRSRC",
  "%F\ttaskrsrc_id\ttask_id\tproj_id\trsrc_id\ttarget_qty",
  "%R\t7\t10\t1\t5\t40",
];
const xer = (...lines: string[][]) => btoa([...lines.flat(), "%E"].join("\r\n"));

test("an import with NOBODY in the file says nothing about people; one with someone says who joined the pool", async () => {
  useResourcePoolStore.setState({ pool: [] });
  const none = await conductor.dispatch("file.importXer", { base64: xer(XER_TASK) });
  assert.equal(none.ok, true);
  assert.equal("people" in (none.result as object), false);
  const one = await conductor.dispatch("file.importXer", { base64: xer(XER_TASK, XER_PERSON) });
  assert.equal(one.ok, true);
  const people = (one.result as { people?: { addedToPool: number; matchedInPool: number } }).people;
  assert.equal(people?.addedToPool, 1);
  assert.equal(people?.matchedInPool, 0);
});
