import { test } from "node:test";
import assert from "node:assert/strict";
import { coerceParam, isGatherable, typesOf, type SchemaShape } from "./promptParam";
import { conductor } from "../conductor/actions";
import { MENUS } from "../ui/MenuBar";

const schema: SchemaShape = {
  properties: {
    days: { type: "number" },
    count: { type: "integer" },
    name: { type: "string" },
    apply: { type: "boolean" },
    untyped: {},
  },
};

test("a numeric param becomes a NUMBER, which is the whole defect", () => {
  // `z.number()` refuses "12", so the menu item opened its prompt, took an
  // answer and dispatched a call the action rejected.
  assert.strictEqual(coerceParam(schema, "days", "12"), 12);
  assert.strictEqual(coerceParam(schema, "count", "3"), 3);
});

test("⚠ negative and decimal answers survive", () => {
  // §4.3's threshold is explicitly allowed to be negative.
  assert.strictEqual(coerceParam(schema, "days", "-5"), -5);
  assert.strictEqual(coerceParam(schema, "days", "2.5"), 2.5);
});

test("⚠⚠ a typo becomes NaN and is NOT substituted with a plausible number", () => {
  // Every numeric param here is `z.number()`, which rejects NaN — so a typo
  // arrives as a dispatch error naming the parameter. Substituting 0 would
  // dispatch a valid-looking call that quietly did something nobody asked for,
  // and 0 is a perfectly plausible threshold.
  assert.ok(Number.isNaN(coerceParam(schema, "days", "twelve") as number));
});

test("⚠ a string param is untouched, and so is one the schema does not type", () => {
  // Guessing at a type the schema did not state is how a coercion starts
  // corrupting values it was never meant to touch.
  assert.strictEqual(coerceParam(schema, "name", "12"), "12");
  assert.strictEqual(coerceParam(schema, "untyped", "12"), "12");
  assert.strictEqual(coerceParam(undefined, "days", "12"), "12");
});

test('⚠ "false" is FALSE — `Boolean("false")` is true, which is the trap', () => {
  assert.strictEqual(coerceParam(schema, "apply", "false"), false);
  assert.strictEqual(coerceParam(schema, "apply", "no"), false);
  assert.strictEqual(coerceParam(schema, "apply", "yes"), true);
  assert.strictEqual(coerceParam(schema, "apply", "true"), true);
});

test("⚠⚠ EVERY menu prompt gathers a type its action actually accepts", () => {
  // The general guard, and the reason this file exists rather than a one-line
  // fix. The menu bar's prompts fed `z.string()` params by coincidence for
  // months; the first numeric one was broken on arrival and nothing failed.
  // This walks every prompt item in the real menu against the real schemas, so
  // the NEXT one cannot arrive broken quietly.
  type Item = { action?: string | null; prompt?: { param: string }; items?: Item[] };
  const walk = (items: Item[]): Item[] =>
    items.flatMap((i) => [i, ...(i.items ? walk(i.items) : [])]);
  const manifest = conductor.manifest();
  const prompts = walk(MENUS as unknown as Item[]).filter((i) => i.prompt && i.action);
  assert.ok(prompts.length >= 8, `only ${prompts.length} prompt items found — the reader is broken`);

  const broken: string[] = [];
  for (const item of prompts) {
    const tool = manifest.find((t) => t.name === item.action);
    if (!tool) continue; // greyed/unregistered — `menuActions.test.ts` owns those
    const s = tool.inputSchema as SchemaShape;
    // ⚠ `isGatherable`, not a hand-rolled check: this first read the `type`
    // field as a bare string and reported `schedule.setPrimaryBaseline` broken
    // because `z.string().nullable()` serialises as `["string","null"]`. The
    // guard was wrong, not the parameter — suspect the instrument first.
    if (!isGatherable(s, item.prompt!.param)) {
      broken.push(`${item.action}.${item.prompt!.param} is ${typesOf(s, item.prompt!.param).join("|")}`);
    }
    if (s.properties && !(item.prompt!.param in s.properties)) {
      broken.push(`${item.action} prompts for "${item.prompt!.param}", which its schema does not have`);
    }
  }
  assert.deepEqual(broken, [], `menu prompts that cannot dispatch:\n  ${broken.join("\n  ")}`);
});

test("⚠⚠ blank means NULL on a nullable param — the 'blank to clear' the menu offers", () => {
  // `Schedule ▸ Baselines ▸ Compare against…` says "blank to clear" and
  // `schedule.setPrimaryBaseline` clears on null. Blank was arriving as "",
  // which the action looked up as a baseline NAME and refused with
  // `No baseline: `. A prompt that states an option it cannot deliver is worse
  // than one that never offered it.
  const nullable: SchemaShape = { properties: { baseline: { type: ["string", "null"] } } };
  assert.strictEqual(coerceParam(nullable, "baseline", ""), null);
  assert.strictEqual(coerceParam(nullable, "baseline", "Contract"), "Contract");
});

test("⚠ blank stays an empty STRING when the param is not nullable", () => {
  // An empty search term legitimately clears a filter. Turning every blank into
  // null would break those, which is why the rule is keyed on the schema.
  assert.strictEqual(coerceParam(schema, "name", ""), "");
});

test("⚠ a nullable param is still gatherable — null is not a reason to refuse", () => {
  const nullable: SchemaShape = { properties: { baseline: { type: ["string", "null"] } } };
  assert.equal(isGatherable(nullable, "baseline"), true);
  assert.equal(isGatherable({ properties: { rows: { type: "array" } } }, "rows"), false);
  assert.deepEqual(typesOf(nullable, "baseline"), ["string", "null"]);
});
