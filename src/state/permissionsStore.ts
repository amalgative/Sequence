import { create } from "zustand";
import { z } from "zod";
import { configLoad, configSave } from "../ipc/commands";
import {
  AssignmentSchema,
  DynamicViewSchema,
  MentionGrantSchema,
  type Assignment,
  type DynamicView,
  type MentionGrant,
  type Role,
  type Scope,
} from "../model/permissions";
import { newId } from "../model/ids";

/**
 * Authored permission rules — `spec.md` §14, `plan.md` D12.
 *
 * ⚠ **These are rules the SERVER will enforce. Nothing here enforces anything.**
 * Invariant 6 puts permission evaluation server-side, per reader, per row, per
 * column, and there is no server until Phase 4. This store is an authoring
 * surface, exactly as D12 describes it, and the panel says so on screen rather
 * than leaving an author to assume otherwise.
 *
 * ⚠ **Workspace level, not the `.ammg`.** A role assignment is not a property of
 * one programme — §14.1 scopes them at workspace, project, sheet, report,
 * dashboard and view — so they persist beside the output templates (config dir
 * on desktop, localStorage on the web) rather than inside a file that gets sent
 * to a client. Shipping a subcontractor a programme with its own permission list
 * embedded would be an odd thing to do.
 */

/**
 * ⚠⚠ **This said `"permissions.json"`, and §14 NEVER PERSISTED ON THE DESKTOP.**
 *
 * The Rust side appends the extension itself — `safe_config_name` returns
 * `format!("{name}.json")` — and refuses anything containing a dot, "because
 * silently writing to a DIFFERENT file than asked for is its own bug". So every
 * `config_load` and `config_save` for permissions was rejected with *"is not a
 * valid config name"*, and the assignments, dynamic views and §13.1 mention
 * grants were gone on the next launch.
 *
 * ⚠ It failed as an UNHANDLED REJECTION with nothing on screen, and every other
 * store had it right — `resource-pool`, `rule-sets`, `keybindings`,
 * `output-templates`, `cost-codes`, `file-chooser`. This was the only one.
 *
 * ⚠ **Structurally invisible to the suite**, which has no storage and no
 * webview: it was found by instrumenting the running app while chasing a
 * different defect. `configName.test.ts` now checks every store's name against
 * the Rust rule.
 */
const CONFIG_NAME = "permissions";

/**
 * ⚠ The web build DID work, under `localStorage["amalgative-permissions.json"]`,
 * so renaming orphans anything a browser already holds. Read the old key once
 * and write it back under the new name.
 *
 * ⚠ Desktop has nothing to migrate — nothing was ever written there — and this
 * whole function can be deleted once no browser is carrying the old key.
 */
const LEGACY_WEB_KEY = "amalgative-permissions.json";

function legacyWebBlob(): string | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage.getItem(LEGACY_WEB_KEY);
}

const FileSchema = z
  .object({
    assignments: z.array(AssignmentSchema).default([]),
    dynamicViews: z.array(DynamicViewSchema).default([]),
    /** ⚠ Defaulted, so a file written before D17 loads with none rather than failing. */
    mentionGrants: z.array(MentionGrantSchema).default([]),
  })
  .strict();

interface PermissionsState {
  assignments: Assignment[];
  dynamicViews: DynamicView[];
  /**
   * §13.1's mention grants — `plan.md` D17.
   *
   * ⚠ **Beside the assignments, not inside them**: §14.1's scopes have no row
   * level, so these are their own object resolved into `Grant.rows` server-side.
   */
  mentionGrants: MentionGrant[];
  addAssignment: (a: Omit<Assignment, "id">) => Assignment;
  updateAssignment: (id: string, patch: Partial<Omit<Assignment, "id">>) => void;
  removeAssignment: (id: string) => void;
  addDynamicView: (name: string) => DynamicView;
  updateDynamicView: (id: string, patch: Partial<Omit<DynamicView, "id">>) => void;
  removeDynamicView: (id: string) => void;
  addMentionGrant: (g: Omit<MentionGrant, "id">) => MentionGrant;
  /** ⚠ Revoking a grant NEVER touches the comment that caused it (§13.1). */
  removeMentionGrant: (id: string) => void;
  /**
   * ⚠⚠ **THE READERS ARE INJECTABLE, and they were not until 2026-09-01.**
   * `keybindingsStore.hydrate` and `settingsStore.hydrate` both take theirs for
   * the reason this one now does: **a test has no config directory**, so without
   * it neither branch of the migration below could be reached and two mutants
   * survived sweep fourteen. The defaults are production's.
   */
  hydrate: (
    read?: () => Promise<string | null>,
    readLegacy?: () => string | null,
  ) => Promise<void>;
}

/**
 * ⚠ Fire-and-forget, like the output templates: persisting is a side effect of
 * editing, not part of it, and a failed background write must not roll back
 * what is already on screen.
 */
/**
 * Whether an assignment is worth writing — and the ONE place that decides.
 *
 * ⚠⚠ **Two rules, because the schema alone is not enough.** `AssignmentSchema`
 * requires a principal of at least one character, so it rejects `""` and
 * ACCEPTS `" "` — and a role granted to a single space would reload as real.
 *
 * ⚠ **Exported so `PermissionsPanel` shows its notice on exactly this
 * condition.** Written first as a `safeParse` in the store and a `.trim()` in
 * the panel, which disagreed about `" "`: the row said "not saved" while the
 * store saved it. A rule the user is told and a rule the code applies must be
 * the same expression, or the notice is a lie in the corner nobody tests.
 */
export function isSaveableAssignment(a: Assignment): boolean {
  return a.principal.id.trim() !== "" && AssignmentSchema.safeParse(a).success;
}

async function persist(state: {
  assignments: Assignment[];
  dynamicViews: DynamicView[];
  mentionGrants: MentionGrant[];
}) {
  try {
    await configSave(
      CONFIG_NAME,
      JSON.stringify({
        /**
         * ⚠⚠ **Only what can be READ BACK.** `+ Add assignment` creates a draft
         * with an empty `principal.id`, and `AssignmentSchema` requires at least
         * one character — so the draft was written and then silently dropped by
         * `parseFile` on the next load. The user added an assignment, restarted,
         * and it was gone with nothing said.
         *
         * ⚠ Filtering here rather than refusing to create the row keeps the
         * panel's behaviour: the draft is live in the session and editable, and
         * naming somebody saves it. `PermissionsPanel` shows "not saved until
         * you name somebody" on exactly this condition, so the rule is visible
         * rather than inferred.
         *
         * ⚠ **`isSaveableAssignment` is the only judge**, and the panel calls
         * the same function — see its note for why a `safeParse` here and a
         * `.trim()` there was wrong.
         */
        assignments: state.assignments.filter(isSaveableAssignment),
        dynamicViews: state.dynamicViews,
        mentionGrants: state.mentionGrants,
      }),
    );
  } catch {
    /**
     * Nothing actionable — the rules are still live in the session.
     *
     * ⚠⚠ **This `catch` is why the defect above lasted.** With the name wrong,
     * every save was refused by Rust and swallowed here, so nothing ever
     * appeared on screen or in a log. Only `hydrate`'s LOAD — which has no
     * catch — surfaced, as an unhandled rejection visible to nothing but a
     * console nobody can open on the desktop.
     *
     * ⚠ Left as a swallow deliberately: a toast on every keystroke that fails
     * to persist would be worse. But it means **a persistence bug here is
     * invisible by construction**, and the guard for that is
     * `configName.test.ts`, not this line.
     */
  }
}

/**
 * ⚠ A bad entry is skipped, not fatal, and the rest still load.
 *
 * Same rule the output templates follow, and it matters more here: a permission
 * file that failed to parse as a whole would leave a workspace with NO rules,
 * which on the day a server enforces them is the difference between "one rule
 * was dropped" and "everyone lost their access at once".
 */
function parseFile(raw: string | null): {
  assignments: Assignment[];
  dynamicViews: DynamicView[];
  mentionGrants: MentionGrant[];
} {
  if (!raw) return { assignments: [], dynamicViews: [], mentionGrants: [] };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { assignments: [], dynamicViews: [], mentionGrants: [] };
  }
  const whole = FileSchema.safeParse(value);
  if (whole.success) return whole.data;
  const v = value as { assignments?: unknown[]; dynamicViews?: unknown[]; mentionGrants?: unknown[] };
  const assignments = (v?.assignments ?? [])
    .map((a) => AssignmentSchema.safeParse(a))
    .filter((r) => r.success)
    .map((r) => (r as { data: Assignment }).data);
  const dynamicViews = (v?.dynamicViews ?? [])
    .map((d) => DynamicViewSchema.safeParse(d))
    .filter((r) => r.success)
    .map((r) => (r as { data: DynamicView }).data);
  const mentionGrants = (v?.mentionGrants ?? [])
    .map((m) => MentionGrantSchema.safeParse(m))
    .filter((r) => r.success)
    .map((r) => (r as { data: MentionGrant }).data);
  return { assignments, dynamicViews, mentionGrants };
}

export const usePermissionsStore = create<PermissionsState>((set, get) => ({
  assignments: [],
  dynamicViews: [],
  mentionGrants: [],

  hydrate: async (read = () => configLoad(CONFIG_NAME), readLegacy = legacyWebBlob) => {
    const blob = await read();
    if (blob !== null) {
      set(parseFile(blob));
      return;
    }
    /**
     * ⚠ Nothing under the new name. On the web that may mean the old key still
     * holds it — see `LEGACY_WEB_KEY`. Migrate by WRITING it back rather than
     * reading the old key forever, so this path stops being taken.
     *
     * ⚠ `parseFile` first: a blob that no longer parses must not be copied to
     * the new name, where it would look like current data.
     */
    const legacy = readLegacy();
    if (legacy === null) {
      set(parseFile(null));
      return;
    }
    const parsed = parseFile(legacy);
    set(parsed);
    // ⚠ Through `persist`, not a second `configSave` — one writer owns the file's
    // shape, or the migration and the app disagree about what a saved file holds.
    await persist(parsed);
    // ⚠ Guarded: the migration is reachable in a test now, and `localStorage`
    // does not exist there. `legacyWebBlob` already checks the same way — the
    // removal had no matching guard, so a test could reach it and throw AFTER
    // the data had been migrated correctly.
    if (typeof localStorage !== "undefined") localStorage.removeItem(LEGACY_WEB_KEY);
  },

  addMentionGrant: (g) => {
    /**
     * ⚠ **One grant per person per row.** A mention repeated in five comments is
     * still one piece of access, and five records would make revoking it a game of
     * whack-a-mole — the reader keeps their sight of the row until the last is
     * found.
     */
    const existing = get().mentionGrants.find(
      (m) => m.principal.id === g.principal.id && m.rowId === g.rowId && m.sheetId === g.sheetId,
    );
    if (existing) return existing;
    const grant: MentionGrant = { ...g, id: newId("permission") };
    set((s) => ({ mentionGrants: [...s.mentionGrants, grant] }));
    void persist(get());
    return grant;
  },

  removeMentionGrant: (id) => {
    set((s) => ({ mentionGrants: s.mentionGrants.filter((m) => m.id !== id) }));
    void persist(get());
  },

  addAssignment: (a) => {
    const assignment: Assignment = { ...a, id: newId("permission") };
    set((s) => ({ assignments: [...s.assignments, assignment] }));
    void persist(get());
    return assignment;
  },
  updateAssignment: (id, patch) => {
    set((s) => ({
      assignments: s.assignments.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    }));
    void persist(get());
  },
  removeAssignment: (id) => {
    set((s) => ({ assignments: s.assignments.filter((a) => a.id !== id) }));
    void persist(get());
  },

  addDynamicView: (name) => {
    const view = DynamicViewSchema.parse({ id: newId("dynamicView"), name });
    set((s) => ({ dynamicViews: [...s.dynamicViews, view] }));
    void persist(get());
    return view;
  },
  updateDynamicView: (id, patch) => {
    set((s) => ({
      dynamicViews: s.dynamicViews.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
    void persist(get());
  },
  removeDynamicView: (id) => {
    set((s) => ({ dynamicViews: s.dynamicViews.filter((d) => d.id !== id) }));
    void persist(get());
  },
}));

// Dev-only handle, matching `__sqStore` and `__sqCollab`. §14.2's authoring has
// no filter builder on its own panel yet, so the one thing that cannot be reached
// by clicking is the thing most worth being able to set while looking at the panel.
//
// ⚠ `import.meta.env` is Vite's and does not exist in Node, so it is PROBED.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqPerms?: unknown }).__sqPerms = usePermissionsStore;
}

export type { Role, Scope };
