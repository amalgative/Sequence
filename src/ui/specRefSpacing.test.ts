import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * ⛔ A section reference at the END of a JSX line eats the space before the next line's first word.
 *
 * Found driving the Scenarios panel before 0.6.4 (`tools/probes/sweep-fixes.steps.mjs`): its note read
 * "Sharing and commenting on oneneeds comments pointed at a scenario". The source is
 *
 *     Sharing and commenting on one{specRef("§4.10")}
 *     needs comments pointed at a scenario…
 *
 * and JSX drops a line break that sits next to an expression — the text after it starts at "needs" with
 * no space. In a dev build `specRef` printed " (§4.10)" and the run-together read "one (§4.10)needs";
 * since section numbers became dev-only, every other build prints NOTHING there, and the two words
 * collide. The Views panel had the same shape: "a dropdown, contact, symbol or datecolumn".
 *
 * ▶ The rule: a `{specRef(…)}` or `</SpecRef>` may END a line only if the next line does not carry on
 * the sentence. Put the reference at the START of the next line instead (" (§x) needs…" / " needs…").
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const files: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f.endsWith(".tsx")) files.push(p);
  }
};
walk(root);

test("⛔ no section reference ends a JSX line that the next line's words continue", () => {
  const bad: string[] = [];
  for (const f of files) {
    const lines = readFileSync(f, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (!/(\{specRef\([^)]*\)\}|<\/SpecRef>)\s*$/.test(line)) return;
      const next = lines[i + 1] ?? "";
      // The sentence carries on when the next line opens with a word, not with markup or a closing bracket.
      if (/^\s*[\p{L}\p{N}(“"'—–-]/u.test(next)) bad.push(`${f.slice(root.length)}:${i + 1}  …${line.trim().slice(-50)} ⏎ ${next.trim().slice(0, 40)}…`);
    });
  }
  assert.ok(files.length > 50, "the scan is not reading the UI files");
  assert.deepEqual(bad, [], `a reference at line end runs two words together outside a dev build:\n  ${bad.join("\n  ")}`);
});
