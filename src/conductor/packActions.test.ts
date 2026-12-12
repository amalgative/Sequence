import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

/**
 * §12.10 — `pack.save` refuses a pack that names what the schedule does not have, AT SAVE, in
 * words: a pack found broken only when somebody presses Produce on the morning it is due is the
 * failure this check exists to move earlier.
 */

useSheetStore.getState().setSheet(demoSheet());

const save = async (parts: Record<string, unknown>[]) =>
  ((await conductor.dispatch("pack.save", { name: "Monthly", parts })) as { ok: boolean; result?: { saved?: string; error?: string } }).result ?? {};

test("⚠ a report or dashboard part with nothing chosen says so — not an id-shaped blank", async () => {
  const r = await save([{ kind: "report", reportId: "" }]);
  assert.match(r.error ?? "", /part 1 \(report\): choose which report it prints/);
  assert.doesNotMatch(r.error ?? "", /no report\s*[;.]/, "the empty id leaked into the sentence");
  const d = await save([{ kind: "narrative" }, { kind: "dashboard", dashboardId: "" }]);
  assert.match(d.error ?? "", /part 2 \(dashboard\): choose which dashboard it prints/);
});

test("a part naming a report that is not there is refused by name; a complete pack saves", async () => {
  const r = await save([{ kind: "report", reportId: "rpt_gone" }]);
  assert.match(r.error ?? "", /part 1 \(report\): no report rpt_gone/);
  // ⚠ The control: the refusals above are about the parts, not about saving at all.
  const ok = await save([{ kind: "narrative", text: "Progress was steady." }, { kind: "quality" }, { kind: "changes", appendix: true }]);
  assert.ok(ok.saved, `a valid pack was refused: ${ok.error}`);
  assert.equal(useSheetStore.getState().sheet.packs?.find((p) => p.id === ok.saved)?.parts.length, 3);
});
