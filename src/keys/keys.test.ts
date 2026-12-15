import { test } from "node:test";
import assert from "node:assert/strict";
import { chordFromEvent, formatChord, parseChord, type Platform } from "./chord";
import { clauseTerms, parseWhen, type WhenContext } from "./when";
import { KeyRegistry } from "./registry";
import { DEFAULT_BINDINGS, UNWIRED } from "./defaults";

const MAC: Platform = { mac: true };
const PC: Platform = { mac: false };

// ---------------------------------------------------------------------------
// Chords
// ---------------------------------------------------------------------------

test("the spellings keymap.md actually uses all parse", () => {
  assert.equal(parseChord("Ctrl/Cmd + Shift + ]"), "mod+shift+]");
  assert.equal(parseChord("Alt+Shift+→"), "alt+shift+right");
  assert.equal(parseChord("Cmd+K"), "mod+k");
  assert.equal(parseChord("F9"), "f9");
  assert.equal(parseChord("Esc"), "esc");
  assert.equal(parseChord("PgUp"), "pgup");
});

test("⚠ `Ctrl/Cmd` is one token, not a chord plus a key named cmd", () => {
  // Splitting on "/" first turns the most common spelling in the whole document
  // into `ctrl` + a key called `cmd`, and every file binding stops working.
  assert.equal(parseChord("Ctrl/Cmd+S"), "mod+s");
  assert.equal(parseChord("Cmd/Ctrl+S"), "mod+s");
});

test("modifier order is canonical, so the same chord written two ways is one binding", () => {
  assert.equal(parseChord("Shift+Mod+K"), parseChord("Mod+Shift+K"));
  assert.equal(parseChord("shift+alt+mod+p"), "mod+alt+shift+p");
});

test("a chord with no key is rejected rather than bound to nothing", () => {
  assert.equal(parseChord("Ctrl+Shift"), null);
  assert.equal(parseChord(""), null);
  assert.equal(parseChord("+"), null);
});

test("mod is Cmd on macOS and Ctrl everywhere else", () => {
  const cmdS = { key: "s", code: "KeyS", metaKey: true };
  assert.equal(chordFromEvent(cmdS, MAC), "mod+s");
  assert.equal(chordFromEvent(cmdS, PC), "s", "Cmd is not mod off macOS");

  const ctrlS = { key: "s", code: "KeyS", ctrlKey: true };
  assert.equal(chordFromEvent(ctrlS, PC), "mod+s");
  assert.equal(chordFromEvent(ctrlS, MAC), "ctrl+s", "Ctrl stays literal on macOS");
});

test("⚠ Shift does not change the key for digits and punctuation", () => {
  // keymap.md binds insert-row-above to Ctrl/Cmd+Shift+=. With Shift held a US
  // keyboard reports key "+", so matching on `key` makes that unpressable — and
  // the same for Cmd+Shift+[ which arrives as "{".
  assert.equal(
    chordFromEvent({ key: "+", code: "Equal", ctrlKey: true, shiftKey: true }, PC),
    "mod+shift+=",
  );
  assert.equal(
    chordFromEvent({ key: "{", code: "BracketLeft", metaKey: true, shiftKey: true }, MAC),
    "mod+shift+[",
  );
  assert.equal(
    chordFromEvent({ key: "!", code: "Digit1", metaKey: true, altKey: true }, MAC),
    "mod+alt+1",
  );
});

test("⚠ letters use the produced character, NOT the physical position", () => {
  // On AZERTY the key that sits where a US Z sits produces "w". Binding by
  // position would fire Mod+Z from the key labelled W, which is not what the
  // menu told the user to press.
  assert.equal(chordFromEvent({ key: "w", code: "KeyZ", metaKey: true }, MAC), "mod+w");
});

test("arrows and named keys normalise the same from a document and from an event", () => {
  assert.equal(chordFromEvent({ key: "ArrowUp", altKey: true, shiftKey: true }, PC), "alt+shift+up");
  assert.equal(parseChord("Alt+Shift+↑"), "alt+shift+up");
  assert.equal(chordFromEvent({ key: "Escape" }, PC), "esc");
  assert.equal(chordFromEvent({ key: " ", code: "Space" }, PC), "space");
});

test("⚠ a bare modifier press is not a chord", () => {
  // Holding Shift fires a keydown whose key IS "Shift". Returning "shift+shift"
  // would let an unguarded binding fire every time someone reaches for a capital.
  for (const key of ["Shift", "Control", "Alt", "Meta"]) {
    assert.equal(chordFromEvent({ key, shiftKey: true }, PC), null, `${key} produced a chord`);
  }
});

test("a chord is displayed the way each platform writes it", () => {
  assert.equal(formatChord("mod+shift+]", MAC), "⇧⌘]");
  assert.equal(formatChord("mod+shift+]", PC), "Ctrl+Shift+]");
  assert.equal(formatChord("alt+shift+up", MAC), "⌥⇧↑");
  assert.equal(formatChord("alt+shift+up", PC), "Alt+Shift+↑");
  assert.equal(formatChord("f9", PC), "F9");
});

// ---------------------------------------------------------------------------
// when clauses
// ---------------------------------------------------------------------------

test("when clauses cover the grammar the defaults actually use", () => {
  const run = (src: string, ctx: Record<string, boolean>) => parseWhen(src)!(ctx);
  assert.equal(run("grid", { grid: true }), true);
  assert.equal(run("!editing", { editing: true }), false);
  assert.equal(run("grid && !editing", { grid: true, editing: false }), true);
  assert.equal(run("grid && !editing", { grid: true, editing: true }), false);
  assert.equal(run("grid || gantt", { gantt: true }), true);
  assert.equal(run("(grid || gantt) && !editing", { gantt: true, editing: true }), false);
});

test("&& binds tighter than ||, as in every C-family language", () => {
  const f = parseWhen("a || b && c")!;
  assert.equal(f({ a: true }), true);
  assert.equal(f({ b: true, c: false }), false, "parsed as (a || b) && c");
  assert.equal(f({ b: true, c: true }), true);
});

test("⚠ an unknown context key is false, never an error", () => {
  // A user's file may name a context from a newer version. That binding must
  // simply not fire — throwing would take the entire keymap down with it.
  assert.equal(parseWhen("somethingFromTheFuture")!({}), false);
});

test("a malformed clause is rejected, not half-evaluated", () => {
  for (const bad of ["grid &&", "&& grid", "(grid", "grid)", "grid !! editing", ""]) {
    assert.equal(parseWhen(bad), null, `"${bad}" parsed`);
  }
});

test("clauseTerms counts the named contexts", () => {
  assert.equal(clauseTerms("grid && !editing"), 2);
  assert.equal(clauseTerms("grid"), 1);
});

// ---------------------------------------------------------------------------
// The cascade
// ---------------------------------------------------------------------------

function build(layers: { name: string; bindings: any[] }[], platform: Platform = PC) {
  return new KeyRegistry(layers, platform);
}

/**
 * ⚠⚠ **`keymap.md` §Reserved: `Ctrl`/`Cmd` + `W` / `Q` / `T` / `N` "belong to
 * the browser and are not captured… A web app that fights `Cmd+W` loses."**
 * `Mod+N` is the one of those four this product binds at all, and it binds it
 * on the DESKTOP surface only. The `when` clause is the whole feature — a
 * binding without it would capture Cmd+N in a browser tab and stop the person
 * opening a new one.
 *
 * ⚠ Guarded because the failure is invisible from inside the app: on desktop,
 * where it is developed, a missing `desktop` term behaves identically.
 */
test("⚠⚠ Mod+N is bound on the DESKTOP surface and NOT in a browser tab", () => {
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], PC);
  const ctx = (desktop: boolean) => ({ app: true, grid: true, editing: false, desktop });

  assert.equal(r.resolve("mod+n", ctx(true))?.command, "file.new");
  assert.equal(r.resolve("mod+n", ctx(false)), null, "Mod+N was captured on the web surface — the browser owns it");
  // ⚠ A context that never mentions the surface must not fire it either: an
  // absent term is not a true one, and a caller that forgets to pass `desktop`
  // should lose the binding rather than silently gain it everywhere.
  assert.equal(r.resolve("mod+n", { app: true, grid: true, editing: false }), null);
});

/**
 * `keymap.md`'s Ctrl/Cmd+Alt+M. ⚠ The chord resolves to `comment.compose`, a
 * UI-LOCAL command, and NOT to `comment.add` — that action needs a `body` a
 * keystroke cannot supply, so the chord opens the composer instead. The name is
 * pinned here because `menuActions.test.ts` proves a bound command dispatches
 * something by looking it up in `SHELL_CHORDS`, and a rename on one side of that
 * pair would leave the other silently unmatched.
 */
test("⚠ Mod+Alt+M opens the composer, and is not wired to comment.add", () => {
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], PC);
  const ctx = { app: true, grid: true, editing: false, desktop: true };
  assert.equal(r.resolve("mod+alt+m", ctx)?.command, "comment.compose");
  assert.equal(r.resolve("mod+alt+m", { ...ctx, editing: true }), null, "inside a cell editor Alt chords belong to the text field");
});

test("the user layer wins over the shipped defaults", () => {
  const r = build([
    { name: "default", bindings: [{ key: "Mod+D", command: "grid.fillDown" }] },
    { name: "user", bindings: [{ key: "Mod+D", command: "row.delete" }] },
  ]);
  assert.equal(r.resolve("mod+d", {})?.command, "row.delete");
  assert.equal(r.resolve("mod+d", {})?.source, "user");
});

test("within a layer, the later line wins — appending always does what you wrote", () => {
  const r = build([
    { name: "user", bindings: [{ key: "Mod+D", command: "a" }, { key: "Mod+D", command: "b" }] },
  ]);
  assert.equal(r.resolve("mod+d", {})?.command, "b");
});

test("a `-command` line unbinds a shipped default (the VS Code model)", () => {
  const r = build([
    { name: "default", bindings: [{ key: "Mod+D", command: "grid.fillDown" }] },
    { name: "user", bindings: [{ key: "Mod+D", command: "-grid.fillDown" }] },
  ]);
  assert.equal(r.resolve("mod+d", {}), null, "the default survived an unbind");
});

test("unbinding removes every entry for that command on that chord", () => {
  const r = build([
    {
      name: "default",
      bindings: [
        { key: "Mod+D", command: "x" },
        { key: "Mod+D", command: "x", when: "grid" },
      ],
    },
    { name: "user", bindings: [{ key: "Mod+D", command: "-x" }] },
  ]);
  assert.equal(r.resolve("mod+d", { grid: true }), null);
});

test("when narrows: the same chord serves two contexts", () => {
  const r = build([
    {
      name: "default",
      bindings: [
        { key: "Esc", command: "selection.clear", when: "grid && !editing" },
        { key: "Esc", command: "edit.cancel", when: "editing" },
      ],
    },
  ]);
  assert.equal(r.resolve("esc", { grid: true, editing: false })?.command, "selection.clear");
  assert.equal(r.resolve("esc", { editing: true })?.command, "edit.cancel");
  assert.equal(r.resolve("esc", {}), null, "neither context, so nothing fires");
});

test("⚠ a binding whose when clause is malformed is DROPPED, not made always-true", () => {
  // The dangerous default. `Delete` with an unreadable guard would clear cells
  // from inside the filter box.
  const r = build([
    { name: "user", bindings: [{ key: "Delete", command: "grid.clear", when: "grid &&" }] },
  ]);
  assert.equal(r.resolve("delete", { grid: true }), null);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0].reason, /when clause/);
});

test("an unparseable chord is reported rather than swallowed", () => {
  const r = build([{ name: "user", bindings: [{ key: "Ctrl+", command: "x" }] }]);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0].reason, /not a chord/);
});

test("⚠ a menu shows the PRIMARY chord, not whichever was declared last", () => {
  // Found on screen: the Edit menu read "Redo ⌘Y". keymap.md gives Redo as
  // Ctrl/Cmd+Shift+Z and calls Ctrl+Y "the Win/Linux alias", so a Mac menu
  // advertising ⌘Y is teaching the wrong key. Declaration order in a layer is
  // the author's priority and must decide the label.
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], MAC);
  assert.equal(formatChord(r.chordsFor("edit.redo")[0], MAC), "⇧⌘Z");
  // Indent's Alt alias is "an equal first-class binding" (keymap.md) but the
  // Cmd form is listed first, so that is the one the menu names.
  assert.equal(formatChord(r.chordsFor("row.indent")[0], MAC), "⌘]");
});

test("a user rebind wins the label, even though it is declared later", () => {
  // The other half of the rule: a LATER layer beats declaration order, so the
  // menu shows what the user chose rather than what we shipped.
  const r = new KeyRegistry(
    [
      { name: "default", bindings: [{ key: "Mod+Shift+Z", command: "edit.redo" }] },
      { name: "user", bindings: [{ key: "Mod+Y", command: "edit.redo" }] },
    ],
    MAC,
  );
  assert.equal(formatChord(r.chordsFor("edit.redo")[0], MAC), "⌘Y");
});

test("chordsFor drives menu labels from the same data that fires", () => {
  const r = build([
    {
      name: "default",
      bindings: [
        { key: "Mod+]", command: "row.indent" },
        { key: "Alt+Shift+→", command: "row.indent" },
      ],
    },
  ]);
  assert.deepEqual(r.chordsFor("row.indent").sort(), ["alt+shift+right", "mod+]"]);
});

// ---------------------------------------------------------------------------
// The shipped defaults
// ---------------------------------------------------------------------------

test("every shipped default parses, on both platforms", () => {
  for (const p of [MAC, PC]) {
    const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], p);
    assert.deepEqual(r.problems, [], `problems on ${p.mac ? "mac" : "pc"}`);
  }
});

/**
 * Chords that would fire two different commands in the same context.
 *
 * ⚠ Extracted so it can be tested against a fixture that DOES conflict. The
 * first version of this asserted straight over the shipped defaults, which
 * currently contain no duplicate chords at all — so it passed without ever
 * executing its own comparison, and would have kept passing if the check were
 * inverted. A green assertion over an empty set is not evidence.
 */
function ambiguous(r: KeyRegistry): string[] {
  const contexts: WhenContext[] = [
    { app: true },
    { app: true, grid: true },
    { app: true, grid: true, editing: true },
    { app: true, editing: true },
  ];
  const out: string[] = [];
  for (const { chord, bindings } of r.conflicts()) {
    for (const ctx of contexts) {
      const commands = new Set(bindings.filter((b) => b.test(ctx)).map((b) => b.command));
      if (commands.size > 1) out.push(`${chord}: ${[...commands].join(" and ")}`);
    }
  }
  return out;
}

test("the ambiguity check actually detects an ambiguity", () => {
  // Two live bindings on one chord is fine in general — Esc means three things
  // by design. Two that can BOTH pass in the SAME context means one can never
  // fire, and which one depends on file order.
  const bad = new KeyRegistry(
    [
      {
        name: "t",
        bindings: [
          { key: "Mod+D", command: "a", when: "grid" },
          { key: "Mod+D", command: "b", when: "app" },
        ],
      },
    ],
    PC,
  );
  assert.ok(ambiguous(bad).length > 0, "the detector missed an obvious clash");

  const fine = new KeyRegistry(
    [
      {
        name: "t",
        bindings: [
          { key: "Esc", command: "edit.cancel", when: "editing" },
          { key: "Esc", command: "selection.clear", when: "grid && !editing" },
        ],
      },
    ],
    PC,
  );
  assert.deepEqual(ambiguous(fine), [], "context-separated bindings flagged as a clash");
});

test("no two shipped defaults share a chord AND a context", () => {
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], PC);
  assert.deepEqual(ambiguous(r), []);
});

test("⚠ nothing shipped is bound to a bare printable key", () => {
  // keymap.md's central rule: "a bare printable keystroke starts editing the
  // selected cell and becomes its first character… This is not negotiable."
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], PC);
  for (const b of r.all()) {
    const parts = b.chord.split("+");
    const bare = parts.length === 1;
    const printable = parts[parts.length - 1].length === 1;
    assert.ok(!(bare && printable), `${b.chord} would swallow a character into the cell`);
  }
});

test("the unwired list stays honest — nothing appears in both", () => {
  const bound = new Set(DEFAULT_BINDINGS.map((b) => parseChord(b.key)));
  for (const u of UNWIRED) {
    assert.ok(
      !bound.has(parseChord(u.key)),
      `${u.key} is listed as unwired and is also bound`,
    );
  }
});

test("⚠ Find in sheet points to Search everything, now that it is bound — not to the filter box as the only search", () => {
  const search = DEFAULT_BINDINGS.find((b) => b.command === "search.open");
  assert.ok(search, "control: Search everything is bound");
  const find = UNWIRED.find((u) => u.key === "Mod+F");
  assert.ok(find, "Find in sheet is no longer listed as unwired — delete this test with it");
  assert.ok(find.why.includes(search.title!), `“${find.why}” does not point to ${search.title}`);
  for (const u of UNWIRED) assert.doesNotMatch(`${u.why} ${u.note ?? ""}`, /only (way to )?search/i, `${u.key} still says there is only one way to search`);
});

test("every unwired entry is a real chord and says why", () => {
  for (const u of UNWIRED) {
    assert.ok(parseChord(u.key), `${u.key} is not a chord`);
    assert.ok(u.why.length > 0, `${u.key} has no reason`);
  }
});

/**
 * ⚠ **`productCopy.test.ts` is the BACKSTOP.** It walks every user-facing string
 * in the settings model, `UNWIRED` included, and treats a field as product copy
 * unless it is explicitly exempt — so a NEW field here is checked by default.
 * This one stays for the sentence shape it asserts on top of that.
 */
test("⛔ an unwired entry's NAME and REASON carry no engineering notation", () => {
  // ⛔ **`ShortcutsSettings` renders `title` and `why` verbatim** under
  // "Specified, not wired", so a `§` here is a spec clause shown to somebody who
  // has never read the spec and a backtick renders as a literal backtick
  // character. Both shipped: six reasons carried clause references, two carried
  // backticks, and five titles ended in a bracketed spec number.
  //
  // ⚠ Found by DRIVING Settings, not by reading this file — the strings look
  // like source here and like product copy on screen. Same defect and same fix
  // as `PLANNED_SECTIONS.waitingOn`; `note` is the unguarded escape hatch.
  const banned: [RegExp, string][] = [
    [/§/, "a spec clause reference"],
    [/`/, "a backticked identifier"],
    [/[⚠⛔]/, "a warning glyph"],
  ];
  for (const u of UNWIRED) {
    for (const [re, what] of banned) {
      assert.equal(re.test(u.title), false, `${u.key} — title is shown to users and contains ${what}: ${u.title}`);
      assert.equal(re.test(u.why), false, `${u.key} — why is shown to users and contains ${what}: ${u.why}`);
    }
    // A sentence, not a fragment. "not built" was eight of these and reads as a
    // commit message; "Not built yet." reads as an answer.
    assert.match(u.why, /^[A-Z]/, `${u.key} — why must read as a sentence: ${u.why}`);
    assert.match(u.why, /[.!?]$/, `${u.key} — why must read as a sentence: ${u.why}`);
    assert.ok(u.why.length <= 200, `${u.key} — why is ${u.why.length} chars; move the detail to \`note\``);
  }
  // ⚠ And the detail survived the rewrite rather than being binned with the
  // notation — the risk in rewriting 22 rows for customers.
  assert.ok(UNWIRED.filter((u) => u.note).length >= 10, "the engineering notes did not survive the split");
});

// ---------------------------------------------------------------------------
// Binding arguments — the capability three chords were blocked on
// ---------------------------------------------------------------------------

test("⚠⚠ a resolved binding carries its ARGUMENTS, not just its command name", () => {
  // The whole capability. Until this existed a chord could only dispatch an
  // action's defaults, which is why `UNWIRED` recorded three separate reasons
  // for one missing field — `Mod+Shift+=`, `Mod+R` and `Mod+Alt+1`.
  const r = build([
    {
      name: "default",
      bindings: [
        { key: "Mod+Enter", command: "row.insert" },
        { key: "Mod+Shift+=", command: "row.insert", args: { position: "above" } },
      ],
    },
  ]);
  const below = r.resolve("mod+enter", {});
  const above = r.resolve("mod+shift+=", {});
  assert.equal(below?.command, "row.insert");
  assert.equal(above?.command, "row.insert");
  // ⚠ Both halves asserted. `args` present on one is only meaningful if its
  // ABSENCE on the other is what tells a handler to use its default — a test
  // that checked only the argued binding would pass on a registry that stamped
  // every binding with the same args.
  assert.deepEqual(above?.args, { position: "above" });
  assert.equal(below?.args, undefined);
});

test("⚠⚠ a menu label matches on the ARGUMENTS too, or one command's nine chords all read the first", () => {
  /**
   * The failure this prevents is the menu LYING, which `MenuBar.tsx` says in as
   * many words is the thing it will not do. `view.collapseToLevel` is ONE action
   * at nine levels; matching by name alone puts `Ctrl+Alt+1` beside *Level 5*.
   */
  const r = build([
    {
      name: "default",
      bindings: [1, 2, 3].map((level) => ({
        key: `Mod+Alt+${level}`,
        command: "view.collapseToLevel",
        args: { level },
      })),
    },
  ]);
  assert.deepEqual(r.chordsFor("view.collapseToLevel", { level: 2 }), ["mod+alt+2"]);
  assert.deepEqual(r.chordsFor("view.collapseToLevel", { level: 3 }), ["mod+alt+3"]);
  // ⚠ A level nothing is bound to answers NOTHING rather than the nearest chord.
  // The menu's *Expand all* dispatches level 0 and must stay unlabelled.
  assert.deepEqual(r.chordsFor("view.collapseToLevel", { level: 0 }), []);
});

test("⚠⚠ asking with NO arguments must not answer an argued binding", () => {
  /**
   * The direction that is easy to get backwards, and it is the dangerous one:
   * *Insert ▸ Row* passes no params and inserts BELOW. If a bare request matched
   * `Mod+Shift+=` the menu would teach a chord that does something else.
   */
  const r = build([
    {
      name: "default",
      bindings: [
        { key: "Mod+Enter", command: "row.insert" },
        { key: "Mod+Shift+=", command: "row.insert", args: { position: "above" } },
      ],
    },
  ]);
  assert.deepEqual(r.chordsFor("row.insert"), ["mod+enter"]);
  // And the argued request prefers the argued binding, though the plain one
  // still matches — it is the general case, and specificity is what ranks them.
  assert.equal(r.chordsFor("row.insert", { position: "above" })[0], "mod+shift+=");
});

test("⚠ extra keys in the request are ignored — a menu item passes ids no chord ever will", () => {
  // The row context menu dispatches `row.insert` with `afterRowId` AND
  // `position`. Requiring equality both ways would match nothing at all.
  const r = build([
    { name: "default", bindings: [{ key: "Mod+Shift+=", command: "row.insert", args: { position: "above" } }] },
  ]);
  assert.deepEqual(r.chordsFor("row.insert", { afterRowId: "r7", position: "above" }), ["mod+shift+="]);
  // A DIFFERING value is still a mismatch — that is what makes it a match at all.
  assert.deepEqual(r.chordsFor("row.insert", { afterRowId: "r7", position: "below" }), []);
});

test("⚠ a user rebind still wins the label over a more specific shipped binding", () => {
  // Specificity ranks below the layer, deliberately: a person who rebound the
  // chord must be shown what they chose, not what shipped.
  const r = build([
    { name: "default", bindings: [{ key: "Mod+Alt+2", command: "view.collapseToLevel", args: { level: 2 } }] },
    { name: "user", bindings: [{ key: "Mod+Alt+K", command: "view.collapseToLevel", args: { level: 2 } }] },
  ]);
  assert.equal(r.chordsFor("view.collapseToLevel", { level: 2 })[0], "mod+alt+k");
});

test("⚠⚠ keymap.md's Collapse to level is NINE chords, and each resolves to its own level", () => {
  /**
   * `keymap.md` line 148 writes `Ctrl`/`Cmd`+`Alt`+`1`…`9`. `UNWIRED` carried
   * only `Mod+Alt+1`, as shorthand for the family, and the menu offers five — so
   * a session pricing this from either of those would have shipped the wrong
   * number of keys. The SPEC is the keymap.
   */
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], PC);
  for (let level = 1; level <= 9; level++) {
    const b = r.resolve(`mod+alt+${level}`, { app: true, grid: true, editing: false });
    assert.equal(b?.command, "view.collapseToLevel", `Mod+Alt+${level} is not bound`);
    assert.deepEqual(b?.args, { level }, `Mod+Alt+${level} carries the wrong level`);
  }
});

test("⚠ Mod+Shift+= reaches the grid as insert-ABOVE, which is the only thing that distinguishes it from Mod+Enter", () => {
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], PC);
  const ctx = { app: true, grid: true, editing: false };
  assert.deepEqual(r.resolve("mod+shift+=", ctx)?.args, { position: "above" });
  assert.equal(r.resolve("mod+enter", ctx)?.args, undefined);
});

test("⚠⚠ Mod+1 and Mod+2 are the SAME command at two ratios, which needs arguments", () => {
  /**
   * `UNWIRED` said "views are dock panels, not a switchable mode". Grid and
   * Gantt are the same pane at `view.splitRatio` 1 and 0, and the View menu has
   * switched between them all along — the fourth reason in that list found to be
   * wrong about the codebase rather than merely stale.
   *
   * ⚠ Without `args` BOTH chords would dispatch `view.splitRatio` with no ratio,
   * which the action documents as "restore the default" — two keys doing one
   * neither-end thing, silently.
   */
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], PC);
  const ctx = { app: true, grid: true, editing: false };
  assert.equal(r.resolve("mod+1", ctx)?.command, "view.splitRatio");
  assert.equal(r.resolve("mod+2", ctx)?.command, "view.splitRatio");
  assert.deepEqual(r.resolve("mod+1", ctx)?.args, { ratio: 1 });
  assert.deepEqual(r.resolve("mod+2", ctx)?.args, { ratio: 0 });
  // Board and Calendar carry no arguments — their actions take none.
  assert.equal(r.resolve("mod+3", ctx)?.command, "view.board");
  assert.equal(r.resolve("mod+4", ctx)?.command, "view.calendar");
});

test("⚠⚠ the view chords do NOT fire while a cell is being edited", () => {
  /**
   * The `!editing` half, and it was INERT at the shell until 2026-08-22: an
   * unknown context key reads as false, so `app && !editing` evaluated to true
   * whenever the listener omitted the flag — and `App.tsx` omitted it. The
   * clause was correct and unreachable, which the house rules call worse than no
   * guard.
   *
   * ⚠ Both directions. Asserting only the editing case passes on a chord that
   * never fires at all.
   */
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], PC);
  for (const chord of ["mod+1", "mod+2", "mod+3", "mod+4"]) {
    assert.ok(r.resolve(chord, { app: true, grid: true, editing: false }), `${chord} does not fire at all`);
    assert.equal(
      r.resolve(chord, { app: true, grid: true, editing: true }),
      null,
      `${chord} fired from inside a cell editor`,
    );
  }
});

// ---------------------------------------------------------------------------
// The THIRD register — chords the registry deliberately does not hold
// ---------------------------------------------------------------------------

test("⚠⚠ every HANDLED_ELSEWHERE entry names a location that REALLY handles that key", async () => {
  /**
   * ⚠⚠ **This is why `where` names a MECHANISM rather than giving a reason.**
   * `UNWIRED`'s prose `why` fields went false four times in a day and no test
   * could tell, because a claim about the codebase in prose is not checkable.
   * A location IS checkable: grep it for the key it claims to handle.
   *
   * ⚠ Matched on the `case` label or an `e.key ===` comparison, not on the word
   * appearing anywhere — `Grid.tsx` mentions "Enter" in prose several times, and
   * a test that accepts a comment as a handler passes on a deleted feature.
   */
  const { readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const src = join(dirname(fileURLToPath(import.meta.url)), "..");
  const { HANDLED_ELSEWHERE } = await import("./defaults");

  // What a DOM KeyboardEvent reports for each written key — the switch matches
  // on `e.key`, so this is the name that must appear, not `keymap.md`'s glyph.
  const eventName: Record<string, string> = {
    "↑": "ArrowUp", "↓": "ArrowDown", "←": "ArrowLeft", "→": "ArrowRight",
    Esc: "Escape", PgUp: "PageUp", PgDn: "PageDown", Space: " ",
  };

  const files = new Map<string, string>();
  for (const entry of HANDLED_ELSEWHERE) {
    const file = entry.where.split(" ")[0];
    if (!files.has(file)) {
      const found = ["render/grid", "ui", "render"].map((d) => join(src, d, file)).find((p) => {
        try { readFileSync(p, "utf8"); return true; } catch { return false; }
      });
      assert.ok(found, `${entry.key} names ${file}, which is not a file`);
      files.set(file, readFileSync(found, "utf8"));
    }
    const bare = entry.key.replace(/^(Mod|Shift|Alt|Ctrl)\+/, "");
    const key = eventName[bare] ?? bare;
    const text = files.get(file)!;
    /**
     * ⚠ A third accepted mechanism, added 2026-08-27: a comparison against the
     * CANONICAL CHORD, as `chord === "mod+="`. `ScheduleView.tsx` resolves the
     * keystroke with `chordFromEvent` and compares the result, which handles the
     * platform `mod` correctly — rewriting it as `e.key === "="` plus hand-rolled
     * modifier tests would be worse code written to satisfy a test.
     *
     * ⚠⚠ **This is NOT a loosening.** The rule was never "e.key specifically" —
     * it is "name a mechanism a grep can confirm, and never accept the word
     * appearing in prose". A quoted canonical chord is exactly as specific as a
     * quoted key: it cannot match a comment, and it names the chord it claims.
     */
    const chord = parseChord(entry.key);
    const escaped = (chord ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.ok(
      new RegExp(`case "${key}"|e\\.key === "${key}"|=== "${escaped}"`).test(text),
      `${entry.key} claims ${entry.where} handles it, and nothing there matches "${key}" or the chord "${chord}"`,
    );
  }
});

test("⚠⚠ the three registers do not OVERLAP — a chord is bound, unwired, or elsewhere", async () => {
  /**
   * The register only helps a coverage check if a chord lands in exactly one.
   * ⚠ `Enter` in `HANDLED_ELSEWHERE` and `Mod+Enter` in the bindings are
   * DIFFERENT chords and must not read as a clash — which is why this compares
   * canonical forms rather than written keys.
   */
  const { HANDLED_ELSEWHERE, UNWIRED, DEFAULT_BINDINGS } = await import("./defaults");
  const canon = (k: string) => parseChord(k);
  const bound = new Set(DEFAULT_BINDINGS.map((b) => canon(b.key)));
  const unwired = new Set(UNWIRED.map((u) => canon(u.key)));

  for (const e of HANDLED_ELSEWHERE) {
    const c = canon(e.key);
    assert.ok(c, `${e.key} is not a chord`);
    assert.ok(!bound.has(c), `${e.key} is BOUND and also listed as handled elsewhere`);
    assert.ok(!unwired.has(c), `${e.key} is UNWIRED and also listed as handled elsewhere`);
    assert.ok(e.where.length > 0, `${e.key} says nothing about where it is handled`);
  }
  // ⚠ And the pair the older guard already covers, restated over canonical
  // forms: nothing is both bound and unwired.
  for (const u of UNWIRED) assert.ok(!bound.has(canon(u.key)), `${u.key} is bound and unwired`);
});

/**
 * ⚠⚠ **WHO READS THE REGISTRY — A LIST, BECAUSE THE COUNT ALREADY ROTTED.**
 *
 * `index.ts` said *"Three consumers exist today: the grid, the command palette
 * and the app shell"*. The 2026-08-27 exclusivity sweep found EIGHT files
 * importing `keys/`, and the three it named were all still among them — nothing
 * had been removed, the count had simply stopped counting. **That is why a stale
 * count reads as true: every word checks out except the first.**
 *
 * ⚠ Split by what they actually DO, because "consumer" was the ambiguous half.
 * Five RESOLVE a keystroke; three read the registry to display or manage it, and
 * would not notice if chord matching changed at all.
 *
 * ⚠ Adding a consumer is fine and expected — this fails so that the PROSE gets
 * updated with it, which is the thing that did not happen last time.
 */
test("⚠⚠ every file that reads the key registry is listed — a count in prose rots", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join, dirname, relative } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const src = join(dirname(fileURLToPath(import.meta.url)), "..");

  /** Resolve a keystroke against the registry. */
  const RESOLVERS = [
    "render/grid/Grid.tsx",
    "render/ScheduleView.tsx",
    "ui/App.tsx",
    "ui/CommandPalette.tsx",
    // The menu bar asks whether `F10` / `Alt`+letter is BOUND before taking it — a person's binding wins.
    "ui/MenuBar.tsx",
    // §19's search box resolves its own chord, as the palette beside it does.
    "ui/SearchPanel.tsx",
    // Find and replace resolves its own chord (Ctrl+H, or Cmd+Option+F on a Mac), as the search box does.
    "ui/FindReplacePanel.tsx",
    "ui/ShortcutsSettings.tsx",
    // The chords that act on the selected rows — Link, Unlink, Duplicate — for `App.tsx`'s listener.
    "ui/selectionChords.ts",
    // Undo and Redo from any surface but the grid's own, for `App.tsx`'s listener.
    "ui/undoChords.ts",
    // The Calendar's and the Board's drags by keyboard (0.6.6), resolved with their own surface's context.
    "render/calendar/calendarKeys.ts",
  ];
  /** Read it to label, format or manage — never to match a keystroke. */
  const READERS = [
    "conductor/actions/appFileActions.ts",
    "conductor/actions/tailActions.ts",
    "state/keybindingsEdit.ts",
    "state/keybindingsStore.ts",
    "ui/AppToolbar.tsx",
    "ui/MenuItem.tsx",
    "ui/ShortcutsTable.tsx",
    "ui/WelcomeTour.tsx",
    // Name their own keys on screen — the Board's hint line and the Calendar's spans (0.6.6).
    "render/board/BoardView.tsx",
    "render/calendar/CalendarView.tsx",
  ];

  const found: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        // ⚠ `keys/` itself is not a consumer of itself, and the two vendored
        // trees are not ours to list — see `plan.md` on why they are untouchable.
        if (e.name === "keys" || e.name === "common" || e.name === "licensing") continue;
        walk(p);
        continue;
      }
      if (!/\.tsx?$/.test(e.name) || /\.test\.tsx?$/.test(e.name)) continue;
      if (!statSync(p).isFile()) continue;
      const text = readFileSync(p, "utf8");
      if (/from\s+"(\.\.\/)+keys(\/[a-z]+)?"/.test(text)) found.push(relative(src, p).replace(/\\/g, "/"));
    }
  };
  walk(src);

  assert.deepEqual(
    found.sort(),
    [...RESOLVERS, ...READERS].sort(),
    "the set of files reading `keys/` changed — update BOTH this list and the prose in `keys/index.ts`, which is what went stale last time",
  );
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY-TWO — `keys/` and `common/promptParam.ts`, 2026-09-03.
//
// ⚠⚠ 97 mutants, 4 survivors — 4%, the best rate in this record. The three
// killable ones are below; the fourth is written up as equivalent in `when.ts`.
// ---------------------------------------------------------------------------

test("⛔⛔ `conflicts()` reports chords carrying MORE THAN ONE binding, not every bound chord", () => {
  // ⚠⚠ `list.length > 1`. Weakened to `>= 1`, EVERY bound chord is reported as a
  // conflict — a settings screen listing the whole keymap as shadowed.
  // ⚠ The existing use could not see it: `ambiguous()` takes `conflicts()` and
  // filters again to chords resolving to two different COMMANDS in one context,
  // so a report containing every chord still narrows to the same empty set. The
  // guard has to be asserted on `conflicts()` itself.
  const single = new KeyRegistry(
    [{ name: "t", bindings: [
      { key: "F7", command: "a.one", when: "app" },
      { key: "F8", command: "a.two", when: "app" },
    ] }],
    PC,
  );
  assert.deepEqual(single.conflicts(), [], "distinct chords with one binding each were reported as conflicts");

  // ⚠ The control: two bindings on ONE chord really is reported, so the
  // assertion above is a threshold rather than "conflicts() never reports".
  const shared = new KeyRegistry(
    [{ name: "t", bindings: [
      { key: "F7", command: "a.one", when: "app" },
      { key: "F7", command: "a.two", when: "grid" },
    ] }],
    PC,
  );
  const reported = shared.conflicts();
  assert.equal(reported.length, 1, "a chord with two bindings was not reported");
  assert.equal(reported[0].chord, "f7");
  assert.equal(reported[0].bindings.length, 2);
});

test("⛔⛔ a stray trailing separator is TOLERATED, not fatal", () => {
  // `.filter((p) => p.length > 0)` drops the empty pieces a doubled or trailing
  // `+` leaves behind. Weakened to `>= 0` they survive, the empty string becomes
  // the key, and the chord parses as `null` — so a line a person plainly meant
  // is reported as malformed instead of bound.
  // ⚠ This matters because `keybindings.json` is HAND-EDITED: the docstring's
  // own reason for returning null is "a malformed line in a user's
  // keybindings.json gets reported rather than silently binding nothing".
  assert.equal(parseChord("n+"), "n", "a trailing + made an otherwise clear chord unparseable");
  assert.equal(parseChord("mod+ +n"), "mod+n", "a doubled separator with spaces was not tolerated");

  // ⚠ The control: a chord with NO key at all is still null, so the filter has
  // not simply been removed.
  assert.equal(parseChord("+"), null, "a chord with no key parsed as something");
  assert.equal(parseChord("mod+"), null, "a modifier with no key parsed as something");
});

test("⛔⛔ a multi-character key is Title Cased for display, not SHOUTED", () => {
  // `key.length === 1 ? key.toUpperCase() : titleCase(key)`. Inverted, a
  // single-character key is unaffected (both paths uppercase it) and every
  // MULTI-character key outside `DISPLAY_KEYS` is shouted: `Ctrl+PLUS`.
  // ⚠⚠ Nothing in the SHIPPED keymap can see this — every multi-character key it
  // binds is in `DISPLAY_KEYS`, and `F2`/`F9` title-case and upper-case alike.
  // It is reachable because `keybindings.json` is user-editable and
  // `normalizeKey` passes any unrecognised name through lowercased.
  assert.equal(formatChord("mod+plus", PC), "Ctrl+Plus", "a user-defined key name was shouted");
  assert.equal(formatChord("mod+comma", PC), "Ctrl+Comma", "a user-defined key name was shouted");

  // ⚠ The two controls that make the assertion mean something: a single letter
  // is upper-cased, and a name in DISPLAY_KEYS uses its own spelling.
  assert.equal(formatChord("mod+n", PC), "Ctrl+N", "a single-character key is not upper-cased");
  assert.equal(formatChord("mod+enter", PC), "Ctrl+Enter", "a DISPLAY_KEYS name lost its own spelling");
});
