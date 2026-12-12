import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * The Cost panel's "Add code" is greyed until there is a code to add.
 *
 * Found driving every panel before 0.6.4 (`tools/probes/sweep-panels.steps.mjs`, which clicks every
 * enabled button in every rail panel and flags one that moves nothing): with the code field empty,
 * "Add code" was enabled and pressing it did nothing — `add` returns early on a blank code, silently.
 * A component cannot be rendered under `node --test`, so this pins the button to the same condition
 * `add` refuses on.
 */
test("Add code is disabled exactly while the code is blank — the condition add() refuses on", () => {
  const src = readFileSync(new URL("./CostPanel.tsx", import.meta.url), "utf8");
  const guard = /const add = \(\) => \{\s*if \(!code\.trim\(\)\) return;/.test(src);
  assert.ok(guard, "add() no longer refuses a blank code — re-check what the button should do");
  const button = src.slice(src.lastIndexOf("<button", src.indexOf(">Add code</button>")), src.indexOf(">Add code</button>"));
  assert.match(button, /onClick=\{add\}/, "this is not the Add code button");
  assert.match(button, /disabled=\{!code\.trim\(\)\}/, "Add code is enabled with nothing to add, and pressing it does nothing");
});
