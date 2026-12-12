/**
 * Named rule sets, at workspace level — `spec.md` §3.8 and §18.4.
 *
 * ⚠ **Workspace, not sheet.** The sheet's `formatRules` live in the `.ammg` and
 * travel with the file (§3.8: "it belongs to the sheet and travels with it —
 * send someone the programme and they see the same amber rows you do"). A
 * *named standard* is the other object: §18.4 lists it beside column sets, rate
 * tables and named calendars as workspace-level and reusable. Same storage as
 * `outputStore` — the config dir on desktop, localStorage in the browser, via
 * `configLoad` / `configSave`.
 *
 * ⚠ **Nothing here is shipped-seeded.** Templates merge a shipped set back in on
 * load; standards do not, because there is no such thing as a house style we
 * could ship. An empty list is the correct initial state, and a user who has
 * saved none should see none rather than three they did not write.
 */

import { create } from "zustand";
import { createRuleSet, parseRuleSets, type RuleSet } from "../model/ruleSet";
import type { FormatRule } from "../model/formatting";
import { configLoad, configSave } from "../ipc/commands";

/** The workspace-level blob name. Lowercase slug — the Rust side validates it. */
const CONFIG_NAME = "rule-sets";

/**
 * ⚠ Fire-and-forget, and deliberately not awaited by the setters — the same
 * reasoning `outputStore.persist` records. Persisting is a side effect of
 * editing, not part of it, and a failed write must not roll back what the user
 * can already see.
 */
async function persist(sets: RuleSet[]): Promise<void> {
  try {
    await configSave(CONFIG_NAME, JSON.stringify(sets));
  } catch {
    // Nothing actionable: the sets are still live in this session, and throwing
    // from a background save surfaces as an unhandled rejection rather than as
    // anything a person could act on.
  }
}

interface RuleSetsState {
  sets: RuleSet[];
  /** Save a sheet's current rules as a named standard. Returns the new set. */
  save: (name: string, rules: FormatRule[]) => RuleSet;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  /** Read the workspace blob. Called once at startup. */
  hydrate: () => Promise<void>;
}

export const useRuleSetsStore = create<RuleSetsState>((set, get) => ({
  sets: [],

  hydrate: async () => {
    set({ sets: parseRuleSets(await configLoad(CONFIG_NAME)) });
  },

  save: (name, rules) => {
    // ⚠ Built BEFORE `set`, not inside its updater. `createRuleSet` clones and
    // mints an id; a state updater must stay pure, and the React-side version of
    // this exact habit produced a render-phase warning on every rail click.
    const created = createRuleSet(name, rules);
    set((s) => ({ sets: [...s.sets, created] }));
    void persist(get().sets);
    return created;
  },

  rename: (id, name) => {
    set((s) => ({
      // An empty rename keeps the old name rather than blanking it — the same
      // rule `profilesStore.rename` uses, and for the same reason: a nameless
      // standard cannot be picked out of a list.
      sets: s.sets.map((r) => (r.id === id ? { ...r, name: name.trim() || r.name } : r)),
    }));
    void persist(get().sets);
  },

  remove: (id) => {
    set((s) => ({ sets: s.sets.filter((r) => r.id !== id) }));
    void persist(get().sets);
  },
}));
