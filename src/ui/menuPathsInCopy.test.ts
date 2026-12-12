import { test } from "node:test";
import assert from "node:assert/strict";
import { describe } from "./resultSentence";
import { MENUS, type Item } from "./MenuBar";

/**
 * ⛔ A result sentence that sends a person to a menu sends them to the item that DOES the thing.
 *
 * Found driving the app before 0.6.4 (`tools/probes/sweep-menus.steps.mjs`): Schedule ▸ Calculate ▸
 * Manually answered "Automatic calculation is off — use Schedule ▸ Calculate when you want dates
 * updated." Schedule ▸ Calculate is the SUBMENU that holds Automatically / Manually — the very item just
 * clicked. Nothing in it updates a date; the item that does is Schedule ▸ Recalculate (F9).
 *
 * The path is read out of the sentence by walking the menu tree label by label, longest match first,
 * so the assertion is about what a person following the words would reach — not about a substring.
 */

/** The deepest menu node the words after "<Menu> ▸ " lead to, or null when the first step leads nowhere. */
function follow(text: string): Item | null {
  for (const menu of MENUS) {
    const at = text.indexOf(`${menu.label} ▸ `);
    if (at < 0) continue;
    let rest = text.slice(at + menu.label.length + 3);
    let items = menu.items;
    let reached: Item | null = null;
    for (;;) {
      const next = items
        .filter((i) => i.label && rest.startsWith(i.label))
        .sort((a, b) => b.label!.length - a.label!.length)[0];
      if (!next) break;
      reached = next;
      rest = rest.slice(next.label!.length);
      if (!rest.startsWith(" ▸ ") || !next.items) break;
      rest = rest.slice(3);
      items = next.items;
    }
    return reached;
  }
  return null;
}

/**
 * Every menu path the UI sets in bold — `<strong>Tools ▸ …</strong>` — is the full label of an item that
 * exists. The Notifications panel told people to use "Tools ▸ Connect"; the item is "Connect to the
 * room", and a person scanning the Tools menu for "Connect" reads the first word of a different label.
 * (Found by the same sweep.) Bold is where a path is exact by construction — the closing tag ends it —
 * so this is the place a scan can hold copy to the menu without guessing where a sentence stops.
 */
test("every bolded menu path in the UI is the exact label of an item that exists", async () => {
  const { readFileSync, readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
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
  const titles = MENUS.map((m) => m.label).join("|");
  const re = new RegExp(`<strong>((?:${titles}) ▸ [^<]+)</strong>`, "g");
  const found: string[] = [];
  const wrong: string[] = [];
  for (const f of files) {
    for (const m of readFileSync(f, "utf8").matchAll(re)) {
      found.push(m[1]);
      const parts = m[1].split(" ▸ ");
      let items: Item[] = MENUS.find((x) => x.label === parts[0])!.items;
      let hit: Item | undefined;
      for (const part of parts.slice(1)) {
        hit = items.find((i) => i.label === part);
        if (!hit) break;
        items = hit.items ?? [];
      }
      if (!hit) wrong.push(`${f.slice(root.length)}: "${m[1]}"`);
    }
  }
  assert.ok(found.length > 0, "the scan found no bolded menu path at all — it is not reading the files it should");
  assert.deepEqual(wrong, [], `bolded menu paths that name no item:\n  ${wrong.join("\n  ")}`);
});

test("⛔ turning automatic calculation off names the item that recalculates — not the submenu just used", () => {
  const said = describe("schedule.setAutoCalculate", { autoCalculate: false });
  assert.ok(said && "text" in said, "a sentence is shown");
  const item = follow(said.text);
  assert.ok(item, `the sentence names a menu path a person can follow: ${JSON.stringify(said.text)}`);
  assert.equal(item.items, undefined, `it names a SUBMENU ("${item.label}"), which does nothing when followed`);
  assert.equal(item.action, "schedule.recalculate", `it leads to ${item.action}, not to the item that updates the dates`);
});
