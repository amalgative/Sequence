import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUILTIN_PROFILES, builtinProfileById, isBuiltinProfileId } from "./builtinProfiles";
import { PANELS, type PanelId } from "../panels/panels";
import { MENU_IDS } from "../model/menus";
import { DOCK_PANELS } from "../model/workspace";
import { resolveVisible } from "../model/workspace";

/**
 * §18.3's two shipped profiles. These tests pin the CONTRACT of the pair, not
 * their exact contents — the point is that the two are asymmetric, that every id
 * they name exists, and that neither can leave the shell in a state with no way
 * back out of it.
 */

const scheduling = builtinProfileById("builtin:scheduling")!;
const pm = builtinProfileById("builtin:pm")!;

test("all seven shipped profiles exist and are found by id", () => {
  assert.equal(BUILTIN_PROFILES.length, 7, "§18.3 ships the asymmetric pair plus 5 additional studio profiles");
  assert.ok(scheduling, "builtin:scheduling");
  assert.ok(pm, "builtin:pm");
  for (const id of ["builtin:design", "builtin:executive", "builtin:field", "builtin:flow", "builtin:full"]) {
    assert.ok(builtinProfileById(id), id);
  }
  assert.equal(builtinProfileById("builtin:nope"), undefined);
});

test("a built-in id is distinguishable from a user profile's UUID", () => {
  assert.ok(isBuiltinProfileId("builtin:pm"));
  assert.ok(!isBuiltinProfileId(crypto.randomUUID()));
});

/**
 * ⚠ The test that matters most: every id a profile hides must be a real one.
 *
 * A profile naming a panel that does not exist hides NOTHING and says so
 * nowhere — the layout looks applied and one panel the spec listed is quietly
 * still there. `unknownIds` exists to report exactly this for a profile arriving
 * from a file; a SHIPPED profile has no excuse for needing it.
 */
test("⚠ every panel and menu id the shipped profiles name really exists", () => {
  const panelIds = new Set(PANELS.map((p) => p.id));
  const menuIds = new Set(MENU_IDS.map((m) => m.id));
  for (const profile of BUILTIN_PROFILES) {
    for (const id of profile.workspace.rail.hidden) {
      assert.ok(panelIds.has(id as never), `${profile.id} hides unknown panel "${id}"`);
    }
    for (const id of profile.workspace.menus.hidden) {
      assert.ok(menuIds.has(id), `${profile.id} hides unknown menu "${id}"`);
    }
    for (const id of profile.workspace.dock.panels) {
      assert.ok(DOCK_PANELS.includes(id), `${profile.id} docks unknown panel "${id}"`);
    }
  }
});

/**
 * ⚠ **§18.3: "a profile chooses what leads, never whether the schedule exists".**
 *
 * Caught by opening the app, not by a test — the PM profile first shipped docking
 * `["board", "detail"]`, so a project manager launched into a board with the
 * programme nowhere on screen, and on a sheet with no groupable column that is an
 * empty panel. It also contradicted the profile's own visible-panel list, which
 * names Schedule. Nine tests were green over it, because every one of them
 * checked that the ids were VALID and none checked that the set was USABLE.
 */
test("⚠ every profile docks the schedule — a view may choose what leads, not what exists", () => {
  for (const profile of BUILTIN_PROFILES) {
    assert.ok(
      profile.workspace.dock.panels.includes("schedule"),
      `${profile.id} does not dock the schedule — the programme would be off screen`,
    );
  }
});

test("neither profile leaves the dock empty — a blank shell has no way back", () => {
  for (const profile of BUILTIN_PROFILES) {
    assert.ok(profile.workspace.dock.panels.length > 0, `${profile.id} docked nothing`);
    assert.ok(
      profile.workspace.dock.panels.includes(profile.workspace.dock.active as never),
      `${profile.id}'s active panel is not one of its docked panels`,
    );
  }
});

/**
 * ⚠ §18.3: the two are ASYMMETRIC — neither is a subset of the other. This is
 * the clause's whole claim, and the failure it guards against is a later session
 * "simplifying" the pair into a full view and a cut-down one.
 */
test("⚠ the two profiles are asymmetric — each hides something the other shows", () => {
  const sHidden = new Set(scheduling.workspace.rail.hidden);
  const pHidden = new Set(pm.workspace.rail.hidden);
  const onlyScheduling = [...sHidden].filter((id) => !pHidden.has(id));
  const onlyPm = [...pHidden].filter((id) => !sHidden.has(id));
  assert.ok(onlyScheduling.length > 0, "Scheduling hides nothing PM shows — it is a subset");
  assert.ok(onlyPm.length > 0, "PM hides nothing Scheduling shows — it is a subset");
});

test("Scheduling keeps the CPM machinery; PM keeps the records", () => {
  const visible = (p: typeof scheduling) => new Set(resolveVisible(PANELS, p.workspace.rail).map((x) => x.id));
  const s = visible(scheduling);
  const p = visible(pm);
  for (const id of ["quality", "baselines", "rules"] as PanelId[]) {
    assert.ok(s.has(id), `Scheduling lost ${id}`);
    assert.ok(!p.has(id), `PM should not carry ${id}`);
  }
  // ⚠ `notifications` is in this group, not the CPM one: §13.5's centre reports
  // comments and @mentions, so it belongs wherever the conversation does.
  for (const id of ["documents", "files", "comments", "notifications", "history"] as PanelId[]) {
    assert.ok(p.has(id), `PM lost ${id}`);
    assert.ok(!s.has(id), `Scheduling should not carry ${id}`);
  }
});

/**
 * ⚠ §18.3: "a hidden panel hides its menu too". PM hides the Conditional
 * formatting panel, so the Rules menu goes with it — a menu that authors an
 * object whose panel is absent is §18.2's wired-to-nothing switch from the other
 * end. This is the one cross-check between the two hidden lists.
 */
test("⚠ PM hides the Rules MENU as well as the rules panel", () => {
  assert.ok(pm.workspace.rail.hidden.includes("rules"));
  assert.ok(pm.workspace.menus.hidden.includes("rules"));
  assert.ok(pm.workspace.menus.hidden.includes("schedule"), "PM hides the Schedule menu");
  assert.deepEqual(scheduling.workspace.menus.hidden, [], "Scheduling hides no menus");
});

/**
 * ⚠ Resources is in NEITHER hidden list, and that is deliberate rather than an
 * omission: §7.6's levelling is a scheduling act and §7.5's capacity is a
 * management one. Pinned so nobody "tidies" it into one side.
 */
test("⚠ Resources stays visible in both — the spec says so explicitly", () => {
  for (const profile of BUILTIN_PROFILES) {
    assert.ok(!profile.workspace.rail.hidden.includes("resources"), `${profile.id} hid resources`);
  }
});

/** A built-in never force-opens a drawer, and never re-orders the shipped lists. */
test("neither profile opens a rail drawer or re-orders the shipped lists", () => {
  for (const profile of BUILTIN_PROFILES) {
    assert.equal(profile.workspace.rail.open, null, `${profile.id} force-opens a drawer`);
    assert.deepEqual(profile.workspace.rail.order, [], `${profile.id} re-orders the rail`);
    assert.deepEqual(profile.workspace.menus.order, [], `${profile.id} re-orders the menus`);
  }
});

/**
 * ⚠ The spec is the authority, so the test reads it.
 *
 * This is the guard the §23 mix-up earned: two sessions recorded that `spec.md`
 * said nothing about profiles because they searched for the wrong section
 * number. A test that asserts the clause is actually THERE fails loudly if
 * §18.3 is renumbered or removed, instead of the code drifting away from a
 * clause nobody can find.
 */
test("⚠ §18.3 exists and documents every shipped profile", () => {
  const spec = readFileSync(new URL("../../spec.md", import.meta.url), "utf8");
  assert.ok(spec.includes("## 18.3 Profiles"), "§18.3 is gone — the profile clause moved");
  const section = spec.slice(spec.indexOf("## 18.3 Profiles"), spec.indexOf("## 18.4"));
  assert.ok(section.includes("**Two are shipped**"), "§18.3 no longer documents the founding asymmetric pair");
  assert.ok(section.includes("asymmetric"), "§18.3 no longer says the two are asymmetric");
  for (const profile of BUILTIN_PROFILES) {
    assert.ok(section.includes(profile.name), `§18.3 does not mention "${profile.name}"`);
  }
});

test("⚠⚠ §18.3 is ENFORCED, not just hand-written into one profile", async () => {
  /**
   * "A hidden panel hides its menu too." The rule is general and its reason is
   * general — *"a menu that authors an object whose panel is absent is the
   * wired-to-nothing switch §18.2 warns about, arrived at from the other end"* —
   * but until 2026-08-22 it had exactly ONE consumer: the literal below, listing
   * `rules` in both of PM's hidden lists.
   *
   * ⚠⚠ **And the forbidden state was reachable in one click.** Hiding the
   * Conditional formatting panel from the RAIL left the Rules menu on the bar.
   * `resolveVisibleMenus` now derives it, so every route is covered: a built-in,
   * a user-saved profile, and an ad-hoc hide.
   */
  const { resolveVisibleMenus } = await import("../model/menus");
  const none = { hidden: [] as string[], order: [] as string[] };

  const before = resolveVisibleMenus(none, []).map((m) => m.id);
  assert.ok(before.includes("rules"), "the fixture starts with the Rules menu hidden — it proves nothing");

  const after = resolveVisibleMenus(none, ["rules"]).map((m) => m.id);
  assert.ok(
    !after.includes("rules"),
    "hiding the Conditional formatting PANEL left the Rules menu — §18.3's rule is unenforced again",
  );
  // ⚠ Only its own menu. A rule that dropped more would be worse than one that
  // dropped none, and this is the assertion that says which.
  assert.deepEqual(
    before.filter((id) => id !== "rules"),
    after,
    "hiding one panel changed the visibility of a menu it does not author",
  );
});

test("⚠⚠ `schedule` proves the pairing cannot be inferred from the id", async () => {
  /**
   * The Project management profile hides the `schedule` MENU while deliberately
   * DOCKING the `schedule` PANEL — the CPM menu is the scheduler's, which is a
   * different decision from a panel being absent. **Matching ids would have
   * yoked two settings that are independent on purpose**, and this is why
   * `authors` is declared rather than derived.
   */
  const { resolveVisibleMenus, MENU_IDS } = await import("../model/menus");
  const none = { hidden: [] as string[], order: [] as string[] };
  const ids = resolveVisibleMenus(none, ["schedule"]).map((m) => m.id);
  assert.ok(
    ids.includes("schedule"),
    "hiding the schedule PANEL hid the Schedule MENU — the pairing was inferred from the id",
  );
  // The other half: exactly one menu declares a pairing today, and saying so
  // here means a second one arrives with a test rather than silently.
  assert.deepEqual(
    MENU_IDS.filter((m) => m.authors).map((m) => `${m.id}→${m.authors}`),
    ["rules→rules"],
  );
});

test("⚠⚠ the two workspace actions ADVERTISE their vocabulary — the schema is a door too", async () => {
  /**
   * ⚠⚠ **Both took `z.string()` while their handlers accepted a CLOSED SET**, and
   * both printed that set in the refusal: `No such panel: X. Known: a, b, c`. The
   * vocabulary existed and reached the caller only after they had guessed wrong.
   * `column.convertType` had the identical shape and was fixed the same day.
   *
   * ⚠ Found by the two-door sweep — for a rule with two entry points, is there an
   * assertion naming BOTH? A schema and its handler are two doors, and every test
   * here checked the handler alone.
   *
   * ⚠ Asserted against `manifest()`, not the zod object: the manifest is what
   * crosses the MCP boundary, and reading the source enum would pass while
   * `zodToJsonSchema` dropped it.
   *
   * ⚠ Derived, never listed out — a hand-written expectation here would be a
   * third copy of the vocabulary and the thing this test exists to prevent.
   */
  const { conductor } = await import("../conductor/actions");
  const { PANELS } = await import("../panels/panels");
  const { MENU_IDS } = await import("../model/menus");

  const enumOf = (action: string, param: string) => {
    const tool = conductor.manifest().find((a) => a.name === action);
    assert.ok(tool, `${action} is not registered`);
    const schema = tool.inputSchema as { properties: Record<string, { enum?: string[] }> };
    return schema.properties[param]?.enum;
  };

  // ⚠ The instrument first — an undefined enum compared against a list would
  // simply fail, but an EMPTY source list would make both sides trivially equal.
  assert.ok(PANELS.length > 1 && MENU_IDS.length > 1, "the source lists are empty");

  assert.deepEqual(enumOf("workspace.railPanel", "panel"), PANELS.map((p) => p.id));
  assert.deepEqual(enumOf("workspace.menu", "menu"), MENU_IDS.map((m) => m.id));
});
