#!/usr/bin/env node
/**
 * The PUBLIC SURFACE census — what a user or an AGENT can reach.
 *
 * ⚠⚠ **"Breaking change" is meaningless for this app until you say breaking
 * WHAT.** It is not TypeScript exports — nobody imports these. It is the
 * conductor's action names, the panels, the settings paths and the wire version:
 * the things a saved workspace, a keybinding and an agent's instructions depend
 * on.
 *
 * ⚠ Actions especially. `plan.md` invariant 9 makes every capability nameable by
 * an agent, which means an action name is an API in a way a menu label is not —
 * renaming one silently breaks anything driving Sequence.
 *
 * `tools/release.mjs` diffs this against `surface.json` and REFUSES a patch
 * release that changes it.
 *
 * ⚠⚠ **`--check` EXISTS BECAUSE THE CENSUS SILENTLY DRIFTED FOR A DAY.** Three
 * export actions were registered on 2026-08-19 and `surface.json` was not
 * regenerated; `npm test`, `npm run build` and `npm run audit` all passed
 * against a stale census, because none of them ran this. The only thing that
 * would have noticed was `npm run release`, which fails at RELEASE time and
 * blames the release rather than the change that caused it.
 *
 * ⚠ That is precisely the asymmetry `version-sync.mjs` does not have: it carries
 * a `--check` and is the FIRST step of `npm test`, so its files cannot drift. A
 * recorded state with no routine check is a recorded state that is wrong, and
 * the only question is for how long.
 *
 * Usage:  npm run surface           (writes surface.json)
 *         npm run surface -- --check  (exit 1 if the census has drifted)
 * Exit:   0 in sync (or written) | 1 drifted (--check)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import "../src/conductor/actions.ts";
import { conductor } from "../src/conductor/conductor.ts";
import { PANELS } from "../src/panels/panels.ts";
import { SETTINGS_TREE } from "../src/model/settingsTree.ts";
import { WIRE_SCHEMA_VERSION } from "../src/model/wire.ts";

const sorted = (xs) => [...new Set(xs)].sort();

const settingPaths = SETTINGS_TREE.flatMap((g) =>
  g.sections.flatMap((s) => (s.settings ?? []).map((x) => x.path ?? `${g.id}.${s.id}`)),
);

const census =
  JSON.stringify(
    {
      // ⚠ Aliases too: an old name kept working is still surface, and leaving it out would read
      // as the very removal the alias exists to avoid (`conductor.alias`).
      actions: sorted([...conductor.list().map((a) => a.name), ...conductor.aliases().map((a) => a.name)]),
      // Only what SHIPS: a planned panel is not surface until it is visible.
      panels: sorted(PANELS.filter((p) => p.stage === "shipped").map((p) => p.id)),
      settings: sorted(settingPaths),
      formats: { wire: WIRE_SCHEMA_VERSION },
    },
    null,
    2,
  ) + "\n";

const OUT = "surface.json";

if (process.argv.includes("--check")) {
  const before = existsSync(OUT) ? readFileSync(OUT, "utf8") : null;
  if (before === census) {
    console.log(`surface: in sync - ${JSON.parse(census).actions.length} actions`);
    process.exit(0);
  }
  /**
   * ⚠ The DIFF is printed, not just the fact of one. "surface.json is stale" is
   * a message that gets fixed by running the writer without anybody reading what
   * changed — and what changed is the whole point, because an action rename is a
   * break for anything driving Sequence (invariant 9) while an addition is not.
   */
  const names = (t) => {
    const j = t ? JSON.parse(t) : { actions: [], panels: [], settings: [] };
    return new Set([
      ...j.actions.map((x) => `action ${x}`),
      ...j.panels.map((x) => `panel ${x}`),
      ...j.settings.map((x) => `setting ${x}`),
    ]);
  };
  const was = names(before);
  const now = names(census);
  console.error("\nsurface: DRIFTED from the recorded census\n");
  for (const x of [...now].filter((x) => !was.has(x)).sort()) console.error(`  + ${x}`);
  for (const x of [...was].filter((x) => !now.has(x)).sort()) console.error(`  - ${x}`);
  const wire = before && JSON.parse(before).formats?.wire;
  const nowWire = JSON.parse(census).formats?.wire;
  if (before && wire !== nowWire) console.error(`  ~ wire schema ${wire} -> ${nowWire}`);
  console.error("\nRun: npm run surface\n");
  process.exit(1);
}

writeFileSync(OUT, census);
console.log(`surface: wrote ${OUT} - ${JSON.parse(census).actions.length} actions`);
