/**
 * The user's own key bindings — `keymap.md` open item 1, `plan.md` D4's other half.
 *
 * D4 was resolved on 2026-07-28 ("built here, in `src/keys/`") and left one thing
 * outstanding: the registry takes layers and nothing ever handed it a second one.
 * `keys/index.ts` said so in as many words — "the user layer is not loaded yet …
 * reading it needs the desktop surface's fs and a decision about where it lives on
 * the web".
 *
 * ⚠⚠ **That blocker had already dissolved.** `configLoad` / `configSave` are
 * exactly the decision it was waiting for — the config dir on desktop,
 * localStorage in the browser — and `outputStore`, `ruleSetsStore` and
 * `permissionsStore` have all been using them. The note outlived the thing it was
 * blocked on, which is the failure this repo keeps finding in its own gap lists.
 *
 * ## ⚠ What this deliberately does NOT do
 *
 * **It does not validate a binding itself.** `KeyRegistry.applyLayer` already
 * parses the chord and the `when` clause and pushes a `BindingProblem` for
 * anything it cannot read — reporting rather than dropping (invariant 8), and
 * SKIPPING a binding whose guard is unreadable rather than defaulting it to
 * always-true, because `Delete` with a broken clause would clear cells from inside
 * the filter box. Re-checking here would be a second opinion that eventually
 * disagrees with the one that actually fires.
 *
 * ⚠ **Applied ONCE, at startup.** The registry appends, so applying the same layer
 * twice would stack two copies of every binding — harmless for resolution, since
 * the winner is the same, and a slow leak in `problems` and in the shortcut list.
 *
 * ⚠⚠ **And REPLACED, live, on every save since 2026-09-23** (ROADMAP 2.9) —
 * `KeyRegistry.replaceLayer` rebuilds the registry's contents in place, so a rebind
 * works on the next keystroke and the menu and toolbar read the new chord on their
 * next render. This file said a rebind "takes effect on RESTART" because the
 * registry could not retract a layer; the singleton was never the obstacle.
 */

import { create } from "zustand";
import { z } from "zod";
import { keys } from "../keys";
import type { Binding } from "../keys";
import { configLoad, configSave } from "../ipc/commands";

/** ⚠ Lowercase slug — the Rust side validates it. Named for the file `keymap.md` specifies. */
const CONFIG_NAME = "keybindings";

/**
 * ⚠ Mirrors `Binding` rather than importing a schema, because `Binding` is a
 * plain interface in `keys/registry.ts` and that module must not depend on zod —
 * it is the input layer and is loaded before anything else.
 */
export const UserBindingSchema = z
  .object({
    key: z.string().min(1),
    /** A conductor action, a UI command, or `-command` to unbind a default. */
    command: z.string().min(1),
    when: z.string().optional(),
    title: z.string().optional(),
    /**
     * ⚠ **Here because the schema is `.strict()`.** Without this line a user
     * writing `args` loses the WHOLE binding — one bad entry costs that entry —
     * so the capability would exist for the shipped layer and not for the user
     * layer, which is the asymmetry `keymap.md`'s cascade exists to prevent.
     *
     * ⚠ Scalars only, matching `BindingArgs`. See `keys/registry.ts` for why a
     * chord names a variant of a command rather than composing a payload.
     */
    args: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
    /**
     * The SHIPPED chord this line stands in for — written by the rebinding screen
     * so "reset this one" can find the pair it wrote (`keys/rebind.ts`). The
     * registry ignores it; a hand-written line without it is simply "your own".
     */
    replaces: z.string().optional(),
  })
  .strict();

export const UserBindingsSchema = z.array(UserBindingSchema);
export type UserBinding = z.infer<typeof UserBindingSchema>;

/**
 * Parse a stored `keybindings.json`.
 *
 * ⚠ **One bad ENTRY costs that entry, never the file** — `outputStore`'s rule for
 * a malformed template. A binding written by a later build must not cost somebody
 * every shortcut they have set. ⚠ A file that is not an array at all yields
 * nothing rather than throwing: the app must start.
 */
export function parseUserBindings(raw: string | null): UserBinding[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const out: UserBinding[] = [];
  for (const entry of value) {
    const parsed = UserBindingSchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

interface KeybindingsState {
  bindings: UserBinding[];
  /** True once the layer has been handed to the registry — see the header. */
  applied: boolean;
  /**
   * Read storage and push the layer onto the registry. Safe to call twice.
   *
   * ⚠ `read` is injected for tests, on `historyStore`'s precedent — **there is no
   * storage in Node**, so without it `configLoad` always throws, `bindings` is
   * always empty and `applyLayer` is never reached. A concurrency test written
   * against the default reader passes whatever the implementation does, which is
   * worse than no test: it looks like coverage.
   */
  hydrate: (read?: () => Promise<string | null>) => Promise<void>;
  /**
   * Replace the whole user layer, apply it NOW, and persist it.
   *
   * ⚠⚠ **This said "Takes effect on RESTART, and says so"** — the registry could
   * only append, and rebuilding the singleton would strand every consumer's
   * reference. `KeyRegistry.replaceLayer` rebuilds the contents in place instead,
   * so neither half of that reason holds any more (ROADMAP 2.9, 2026-09-23).
   *
   * ⚠ The registry is updated BEFORE the store, so a component that re-renders on
   * `bindings` reads the registry already holding them — the other order paints
   * one frame of the old chord beside the new list.
   */
  setBindings: (bindings: UserBinding[]) => Promise<void>;
  /** Back to the shipped set. Persists an empty layer rather than deleting the blob. */
  reset: () => Promise<void>;
}

export const useKeybindingsStore = create<KeybindingsState>((set, get) => ({
  bindings: [],
  applied: false,

  hydrate: async (read = () => configLoad(CONFIG_NAME)) => {
    // ⚠⚠ **Claimed SYNCHRONOUSLY, before the first `await`.** The guard used to
    // be a plain `if (get().applied) return` with the flag set after the read,
    // which is check-then-act across a suspension point: two concurrent calls
    // both passed it and the layer was applied TWICE.
    //
    // ⚠ That is not hypothetical — React's StrictMode runs effects twice in
    // development, so it happened on every launch, and the Shortcuts panel
    // listed every user binding two times. Found by DRIVING; the unit tests call
    // `hydrate` once and could not see it.
    //
    // ⚠ The flag is set even if the read below fails. A retry could not help —
    // the failure mode is missing storage, not a transient — and re-entering
    // would risk the double-apply this exists to prevent.
    if (get().applied) return;
    set({ applied: true });
    let bindings: UserBinding[] = [];
    try {
      bindings = parseUserBindings(await read());
    } catch {
      // No storage (a test, or a browser with it disabled). The shipped layer is
      // still live, so the app has every default binding — which is why this
      // cannot be allowed to fail startup.
    }
    set({ bindings });
    if (bindings.length > 0) keys.applyLayer({ name: "user", bindings: bindings as Binding[] });
  },

  setBindings: async (bindings) => {
    keys.replaceLayer({ name: "user", bindings: bindings as Binding[] });
    set({ bindings });
    try {
      await configSave(CONFIG_NAME, JSON.stringify(bindings, null, 2));
    } catch {
      // Fire-and-forget, per `outputStore.persist`: a failed write must not roll
      // back what the person can already see.
    }
  },

  reset: async () => {
    await get().setBindings([]);
  },
}));

// Dev-only handle, matching the other stores.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqKeys?: unknown }).__sqKeys = useKeybindingsStore;
}
