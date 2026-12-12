/**
 * §7.1's resource pool, at workspace level.
 *
 * ⚠ **Workspace, not sheet** — §7.1 opens "A workspace-level pool" and §18.1's
 * scope table lists it beside billing and members. Same storage as
 * `ruleSetsStore` and `outputStore`: the config dir on desktop, localStorage in
 * the browser, via `configLoad` / `configSave`. It is **never** in the `.ammg`,
 * because §7.1 says resources "may be shared across projects in the workspace"
 * and a pool inside one programme's file is not shared with anything.
 *
 * ⚠ **Nothing here is shipped-seeded.** `ruleSetsStore` records the reasoning:
 * there is no such thing as a house crew we could ship, and an empty pool is the
 * correct initial state for a workspace that has authored none.
 *
 * ⚠⚠ **A resource is never hard-deleted out from under an assignment.** See
 * `remove` — this is the one operation here with a consequence in another file.
 */

import { create } from "zustand";
import { parseResources, ResourceSchema, type Resource, type ResourceKind } from "../model/resource";
import { newId } from "../model/ids";
import { configLoad, configSave } from "../ipc/commands";

/** The workspace-level blob name. Lowercase slug — the Rust side validates it. */
const CONFIG_NAME = "resource-pool";

/**
 * ⚠ Fire-and-forget, on `ruleSetsStore.persist`'s precedent: persisting is a
 * side effect of editing, not part of it, and a failed write must not roll back
 * what the person can already see.
 */
async function persist(pool: Resource[]): Promise<void> {
  try {
    await configSave(CONFIG_NAME, JSON.stringify(pool));
  } catch {
    // Nothing actionable — the pool is still live in this session.
  }
}

interface ResourcePoolState {
  pool: Resource[];
  /** Add a resource. Returns it, so a caller can select what it just made. */
  add: (kind: ResourceKind, name: string) => Resource;
  /**
   * Replace one resource wholesale.
   *
   * ⚠ Validated rather than trusted: the panel edits a draft object, and an
   * invalid one (a material that grew a capacity curve) must be refused here
   * rather than stored and rejected on next load. Returns whether it took.
   */
  update: (resource: Resource) => boolean;
  remove: (id: string) => void;
  /** Read the workspace blob. Called once at startup. */
  hydrate: () => Promise<void>;
}

export const useResourcePoolStore = create<ResourcePoolState>((set, get) => ({
  pool: [],

  hydrate: async () => {
    set({ pool: parseResources(await configLoad(CONFIG_NAME)) });
  },

  add: (kind, name) => {
    // ⚠ Built BEFORE `set`, never inside the updater — `ruleSetsStore.save`
    // records what minting an id inside a state updater cost last time.
    const created = ResourceSchema.parse({
      id: newId("resource"),
      kind,
      // An unnamed resource cannot be picked out of a list; the placeholder is
      // visible and editable rather than blank and mysterious.
      name: name.trim() || "Untitled resource",
    });
    set((s) => ({ pool: [...s.pool, created] }));
    void persist(get().pool);
    return created;
  },

  update: (resource) => {
    const parsed = ResourceSchema.safeParse(resource);
    if (!parsed.success) return false;
    set((s) => ({ pool: s.pool.map((r) => (r.id === parsed.data.id ? parsed.data : r)) }));
    void persist(get().pool);
    return true;
  },

  remove: (id) => {
    /**
     * ⚠⚠ **This can orphan assignments, and that is the designed behaviour.**
     * Assignments live on the SHEET (§7.3) and the pool lives in the workspace,
     * so this store cannot see them — and even if it could, the sheets that
     * reference a resource may not be open, or may belong to somebody else.
     *
     * `resolveResource` therefore returns `null` for an unknown id and callers
     * render "unknown resource" rather than dropping the assignment. Deleting
     * the resource must not delete the record that work was assigned to it: that
     * would rewrite history to say nobody was ever on the job.
     */
    set((s) => ({ pool: s.pool.filter((r) => r.id !== id) }));
    void persist(get().pool);
  },
}));

// Dev-only handle, matching the other stores.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqResourcePool?: unknown }).__sqResourcePool =
    useResourcePoolStore;
}
