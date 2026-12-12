/**
 * §8.3's cost codes, at workspace level.
 *
 * ⚠ Workspace rather than project — §8.3 says so and §18.1's scope table agrees,
 * against §1.1's containment tree. `model/costCode.ts`'s header records the
 * contradiction and why this side won.
 *
 * Same storage as `resourcePoolStore` and `ruleSetsStore`: `configLoad` /
 * `configSave`, never the `.ammg`. A chart of accounts a firm sets once does not
 * belong inside one programme's file.
 *
 * ⚠ Nothing is shipped seeded. There is no chart of accounts we could guess at,
 * and a user who has authored none should see none rather than somebody else's.
 */

import { create } from "zustand";
import { CostCodeSchema, parseCostCodes, type CostCode } from "../model/costCode";
import { newId } from "../model/ids";
import { configLoad, configSave } from "../ipc/commands";

const CONFIG_NAME = "cost-codes";

/** ⚠ Fire-and-forget, on `ruleSetsStore.persist`'s precedent. */
async function persist(codes: CostCode[]): Promise<void> {
  try {
    await configSave(CONFIG_NAME, JSON.stringify(codes));
  } catch {
    // Nothing actionable — the codes are still live in this session.
  }
}

interface CostCodeState {
  codes: CostCode[];
  add: (code: string, name?: string, parentId?: string | null) => CostCode;
  update: (code: CostCode) => boolean;
  /**
   * ⚠⚠ Removing a code ORPHANS the allocations naming it, deliberately — and
   * `rollUpByCostCode` reports those under `unknownCode` rather than dropping
   * them. Cascading into every sheet is impossible from here (allocations live
   * on sheets, which may not be open, and may belong to someone else), and
   * silently deleting the coding would rewrite the record of how money was
   * classified.
   */
  remove: (id: string) => void;
  hydrate: () => Promise<void>;
}

export const useCostCodeStore = create<CostCodeState>((set, get) => ({
  codes: [],

  hydrate: async () => {
    set({ codes: parseCostCodes(await configLoad(CONFIG_NAME)) });
  },

  add: (code, name = "", parentId = null) => {
    // ⚠ Built before `set`, never inside the updater — `ruleSetsStore.save`
    // records what minting an id inside a state updater cost last time.
    const created = CostCodeSchema.parse({
      id: newId("costCode"),
      code: code.trim() || "NEW",
      name,
      parentId,
    });
    set((s) => ({ codes: [...s.codes, created] }));
    void persist(get().codes);
    return created;
  },

  update: (code) => {
    const parsed = CostCodeSchema.safeParse(code);
    if (!parsed.success) return false;
    // ⚠ A code may not be its own parent. A deeper cycle is still possible by
    // hand and `descendantsOf` is cycle-safe for that reason; this catches the
    // one a person actually makes by dragging a code onto itself.
    if (parsed.data.parentId === parsed.data.id) return false;
    set((s) => ({ codes: s.codes.map((c) => (c.id === parsed.data.id ? parsed.data : c)) }));
    void persist(get().codes);
    return true;
  },

  remove: (id) => {
    /**
     * ⚠ Children are RE-PARENTED to the removed code's parent, not deleted.
     * Deleting a branch of a chart of accounts because its heading went is the
     * kind of data loss nobody expects from removing one row.
     */
    set((s) => {
      const going = s.codes.find((c) => c.id === id);
      if (!going) return s;
      return {
        codes: s.codes
          .filter((c) => c.id !== id)
          .map((c) => (c.parentId === id ? { ...c, parentId: going.parentId } : c)),
      };
    });
    void persist(get().codes);
  },
}));

// Dev-only handle, matching the other stores.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqCostCodes?: unknown }).__sqCostCodes = useCostCodeStore;
}
