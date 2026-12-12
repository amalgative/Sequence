import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * ⚠⚠ **THE SAME RULE AT TWO DOORS, ONE OF THEM OPEN — this repo's signature
 * defect, caught one step EARLIER than usual.**
 *
 * It has bitten three times: `column.convertType` took the full `COLUMN_TYPES`
 * while `column.insert` took `CREATABLE_COLUMN_TYPES`, so a quantity column was
 * reachable by an agent and never by a person; `publish.mjs`'s guards exist in
 * one copy and not its siblings; and an import replaced the document through
 * `setSheet` while `open`, two doors away, carried a comment calling the same
 * hazard load-bearing.
 *
 * ⚠⚠ **EVERY ONE WAS FOUND ONLY AFTER IT SHIPPED**, because the doors AGREED
 * when they were written. **A duplicated list is not a bug until someone extends
 * one copy** — and then the new value is accepted by the model and refused by
 * every route that could set it, or vice versa, silently.
 *
 * This gate refuses the duplication itself: an inline `z.enum([...])` whose
 * values match an exported shared constant is a second door that can drift.
 * **Use the constant.** `z.enum(DIGEST_CADENCES)` is the fix and it cannot
 * disagree with itself.
 *
 * ⚠ **Comments are stripped FIRST.** Two guards in this repo have matched their
 * own explanatory comment, and the uncalled-export sweep that ran the day this
 * was written failed its control for exactly that reason — its only "callers"
 * were three comments discussing the function. **This file's own examples above
 * would trip it otherwise.**
 */

const HERE = dirname(fileURLToPath(import.meta.url));

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules") walk(p, out);
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

const files = walk(HERE);
const code = new Map(files.map((f) => [f, strip(readFileSync(f, "utf8"))]));
const values = (block: string) => [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);

/** Exported `as const` string lists — the shared vocabularies doors should reuse. */
function sharedLists(): Map<string, { values: string[]; file: string }> {
  const found = new Map<string, { values: string[]; file: string }>();
  for (const [f, src] of code) {
    for (const m of src.matchAll(/export const ([A-Z][A-Z0-9_]+)\s*(?::[^=]+)?=\s*\[([^\]]*)\]/g)) {
      const v = [...new Set(values(m[2]))].sort();
      if (v.length >= 2) found.set(m[1], { values: v, file: f });
    }
  }
  return found;
}

test("⚠⚠ no door spells out a list that a shared constant already defines", () => {
  const shared = sharedLists();

  // VACUITY CONTROL. With no constants found this compares nothing and passes.
  assert.ok(shared.size > 10, `found only ${shared.size} shared lists — this gate is not reading the tree`);

  const drifters: string[] = [];
  for (const [f, src] of code) {
    for (const m of src.matchAll(/z\.enum\(\[([^\]]*)\]/g)) {
      const v = [...new Set(values(m[1]))].sort();
      if (v.length < 2) continue;
      for (const [name, def] of shared) {
        if (def.values.length === v.length && def.values.every((x, i) => x === v[i])) {
          drifters.push(
            `${relative(HERE, f)} spells out the values of ${name} ` +
              `(${relative(HERE, def.file)}) — use \`z.enum(${name})\``,
          );
        }
      }
    }
  }

  assert.deepEqual(
    drifters,
    [],
    "A door spelling out a shared list is a copy that can drift from it. They agree TODAY — " +
      "that is what makes this cheap to fix and expensive to leave: the disagreement arrives " +
      "later, when somebody extends one copy, and nothing says so.\n  " +
      drifters.join("\n  "),
  );
});

/**
 * ⚠⚠ **THE SECOND HALF: A DOOR OFFERING *FEWER* VALUES THAN THE MODEL DEFINES.**
 * The test above catches a door that RETYPES a shared list. This one catches a
 * door that QUIETLY OMITS part of one — the shape that hid §13.5's filter
 * subscriptions, where `SubscriptionTargetSchema` carried four kinds and
 * `notifications.follow` offered three.
 *
 * ⚠⚠ **It looked alive from every angle a sweep uses**: the missing kind had
 * readers, so an unused-symbol pass saw nothing; its tests were green, so
 * coverage saw nothing; and the roadmap note for that feature was exhaustive
 * enough to declare two OTHER half-built clauses while never mentioning it.
 *
 * ## ⚠⚠ Why this one reads the RUNTIME values and the test above reads SOURCE
 *
 * **A set defined by a COMPUTATION has no literal to scrape.**
 * `CREATABLE_COLUMN_TYPES` is `COLUMN_TYPES.filter(…)`, so a source scanner
 * cannot see its values — and the first version of this sweep therefore failed to
 * recognise that `column.insert` uses it, and **reported a closed defect twice**
 * as though the door were losing twelve types. ⚠ Two other extraction faults in
 * the same run, both plausible-looking: it scraped every quoted string out of
 * LISTS OF OBJECTS (`PANELS`, `MENU_IDS`, `TIMESCALE_PAIRS`) and reported their
 * **labels and icons** as missing vocabulary. **Six of seven first-run findings
 * were extraction faults.**
 *
 * ⚠ **The known positive is the PREVIOUS COMMIT**, which is this repo's rule for
 * a sweep written after a fix: narrowing `notifications.follow` back to three
 * kinds makes this fail, and it was checked at every tightening step — including
 * the ones that reduced the finding count, which is exactly when a sweep
 * silently stops working.
 *
 * ⚠ **Blind spot, stated:** `main.tsx` cannot be imported here (it pulls in CSS),
 * so anything it alone defines is unseen. It defines no vocabulary today.
 * ⚠ `ui/`, `render/`, `common/` and `licensing/` are skipped deliberately —
 * they hold components, not vocabularies, and importing them needs a DOM.
 */
test("⚠⚠ no door offers FEWER values than the model set it mirrors", async () => {
  const { conductor } = await import("./conductor/actions");
  const SRC = HERE;

  const doors: { action: string; path: string; values: string[] }[] = [];
  const walkSchema = (node: unknown, path: string, action: string) => {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (Array.isArray(n.enum) && n.enum.every((v) => typeof v === "string")) {
      doors.push({ action, path, values: [...new Set(n.enum as string[])].sort() });
    }
    for (const [k, v] of Object.entries(n)) if (v && typeof v === "object") walkSchema(v, path ? `${path}.${k}` : k, action);
  };
  for (const a of conductor.manifest()) walkSchema(a.inputSchema, "", a.name);

  const modules = files.filter(
    (f) => !/[/\\](ui|render|common|licensing)[/\\]/.test(f) && !/main\.tsx$/.test(f),
  );
  const sets = new Map<string, { values: string[]; file: string }>();
  for (const f of modules) {
    let mod: Record<string, unknown>;
    try {
      mod = (await import(pathToFileURL(f).href)) as Record<string, unknown>;
    } catch {
      continue;
    }
    for (const [name, v] of Object.entries(mod)) {
      let lits: string[] | null = null;
      if (Array.isArray(v) && v.length >= 2 && v.every((x) => typeof x === "string")) lits = v as string[];
      else if (v && typeof v === "object") {
        const z = v as { options?: unknown[]; _def?: { values?: unknown[] } };
        if (Array.isArray(z.options)) {
          const l = z.options
            .map((o) => {
              const s = o as { shape?: { kind?: { value?: unknown } }; value?: unknown };
              return typeof s?.shape?.kind?.value === "string" ? s.shape.kind.value : typeof s?.value === "string" ? s.value : null;
            })
            .filter((x): x is string => typeof x === "string");
          if (l.length >= 2) lits = l;
        } else if (Array.isArray(z._def?.values)) {
          const l = z._def.values.filter((x): x is string => typeof x === "string");
          if (l.length >= 2) lits = l;
        }
      }
      if (lits) sets.set(name, { values: [...new Set(lits)].sort(), file: f });
    }
  }

  // VACUITY CONTROLS — either side reading empty makes every check below free.
  assert.ok(doors.length > 20, `read only ${doors.length} door enums from the manifest`);
  assert.ok(sets.size > 20, `read only ${sets.size} model sets at runtime`);

  const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  const findings: string[] = [];
  for (const d of doors) {
    if (d.values.length < 2) continue;
    // ⚠ A door matching SOME set exactly is using a deliberate narrower
    // vocabulary — `column.insert` takes CREATABLE_COLUMN_TYPES, a documented
    // subset of COLUMN_TYPES. Not a defect, and re-reporting it invents findings.
    if ([...sets.values()].some((x) => same(x.values, d.values))) continue;
    for (const [name, def] of sets) {
      if (def.values.length <= d.values.length) continue;
      if (d.values.some((v) => !def.values.includes(v))) continue; // strict SUBSET only
      findings.push(
        `${d.action} [${d.path}] offers ${d.values.length} of ${name}'s ${def.values.length} — ` +
          `missing: ${def.values.filter((v) => !d.values.includes(v)).join(", ")} ` +
          `(${relative(SRC, def.file)})`,
      );
    }
  }

  assert.deepEqual(
    findings,
    [],
    "A door offers fewer values than the model set it mirrors.\n" +
      "  That kind is storable, matchable and TESTABLE, and creatable by nothing — which is\n" +
      "  how §13.5's filter subscriptions sat unreachable while every layer beneath them worked.\n" +
      "  ⚠ If the omission is DELIBERATE, give the door its own exported constant and use it:\n" +
      "    a named narrower vocabulary is a decision, an inline short list is an accident.\n  " +
      findings.join("\n  "),
  );
});
