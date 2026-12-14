// FORKED from Redline (src/engine/conductor/conductor.ts) on 2026-07-27.
// Domain-free by construction — plan.md A12's test finds no product noun in it.
// Sequence extends rather than rewrites; divergence is listed in ../../../SHARED_UI.md.

import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

/**
 * Central App Conductor (spec §61) — the ONE schema-validated seam through which
 * every programmatic capability is exposed. The GUI, the local-LLM gateway
 * (spec §33), the Action Wizard macros, and the external MCP server all dispatch
 * the SAME named, Zod-validated actions, so "AI plug-in" is a thin adapter over
 * this registry rather than a parallel code path.
 *
 * An action is either a `read` (pure query of serializable state) or a `mutate`
 * (routes through the command bus so it stays undoable — plan.md §3/§4). Params
 * are a Zod schema, which doubles as the MCP tool's JSON Schema (see `manifest`).
 */

export type ActionKind = "read" | "mutate";

/**
 * DIVERGENCE from the editor (plan.md §3.1). The editor is single-user and local,
 * so every action there is safe to run on request. Sequence is multi-user and has an
 * agent surface (spec.md §15.5), which makes two categories dangerous:
 *
 * - `proposal` — a mutate that would move many dates. Returns an accept/reject
 *   diff and applies nothing (invariant 4). An agent may propose; a person accepts.
 * - `confirm`  — anything outward-facing: transmittals (spec.md §10.7), scheduled
 *   delivery (§12.4), notifications, published links. Requires explicit human
 *   approval at the moment of sending. An agent must never email forty
 *   subcontractors on its own initiative.
 *
 * `none` is the default and covers every read and every single-row mutate.
 */
export type ActionGuard = "none" | "proposal" | "confirm";

export interface ActionDef<P extends z.ZodTypeAny = z.ZodTypeAny> {
  /** Dotted, stable id, e.g. "markup.draw", "view.navigate". */
  name: string;
  title: string;
  /**
   * One line, for a person — the command palette and the menu tooltips.
   *
   * ⚠⚠ **`description` AND THIS ARE ONE FIELD SPLIT IN TWO, and the split is
   * the fix.** `description` was written for an agent — it carries clause
   * references, backticked parameter names, decision ids and the reasoning
   * behind a refusal, all of which an MCP client benefits from. **It was also
   * rendered verbatim in the command palette and as menu tooltips**, so 169 of
   * 193 showed engineering notation to whoever opened the palette, one of them
   * 1,029 characters opening with a clause number.
   *
   * ⚠ Same remedy as `PLANNED_SECTIONS.waitingOn`/`note` on 2026-08-30: split
   * rather than rewrite, so neither audience loses. `description` keeps every
   * word it had; this is the sentence a person reads.
   *
   * ⚠ **REQUIRED, not optional.** An optional field would be omitted, and the
   * reader would fall back to `description` — which is exactly the state this
   * replaces, arriving quietly one action at a time. `productCopy.test.ts`
   * checks every one of these for notation and for length.
   */
  summary: string;
  description: string;
  kind: ActionKind;
  /** Consent required before this runs. Defaults to "none". */
  guard?: ActionGuard;
  /** Zod schema for the params object (also emitted as JSON Schema for MCP). */
  params: P;
  handler: (params: z.infer<P>) => unknown | Promise<unknown>;
}

/** Lightweight action listing (no schema). */
export interface ActionInfo {
  name: string;
  title: string;
  /** The one-line, person-facing sentence. See `ActionDef.summary`. */
  summary: string;
  description: string;
  kind: ActionKind;
  guard: ActionGuard;
}

/** An action plus its JSON Schema — the shape an MCP server registers as a tool. */
export interface ActionTool extends ActionInfo {
  inputSchema: Record<string, unknown>;
}

/**
 * Who is dispatching, and what they have consented to. `actor` is threaded so the
 * server can permission-check every call as that user (plan.md invariant 6) — a
 * tool call is never a permission bypass. Undefined actor means the local GUI,
 * which is already the signed-in user.
 */
export interface DispatchContext {
  actor?: string;
  consent?: ActionGuard;
}

export type DispatchResult =
  | { ok: true; result: unknown }
  | { ok: false; error: string };

/**
 * An OLD action name that still runs — Sequence divergence, 2026-10-10.
 *
 * ⚠⚠ **An action name is an API** (`tools/surface.mjs`, `plan.md` invariant 9): a saved
 * keybinding, an agent's instructions and a script all name actions, and none of them is updated
 * when the product renames one. So a rename keeps the old name as an alias: `dispatch` runs the
 * action it now names, and nothing that LISTS actions — the menus, the command palette, the MCP
 * manifest, the command register — shows it, so nobody learns the old name from the product.
 *
 * ⚠ `tools/surface.mjs` counts aliases into the census, so the old name stays on the recorded
 * surface and dropping one later is a removal `tools/release.mjs` refuses unless the changelog
 * says so.
 */
export interface ActionAlias {
  /** The old name, still dispatchable. */
  name: string;
  /** The action it runs. */
  target: string;
  /** "Old name of …" — what a reader of the census or a tool is told. */
  description: string;
}

export type DispatchObserver = (event: { name: string; ok: boolean; durationMs: number; error?: string }) => void;

class Conductor {
  private readonly actions = new Map<string, ActionDef>();
  private readonly aliasMap = new Map<string, ActionAlias>();
  private observer: DispatchObserver | null = null;

  /** Attach an optional dispatch observer (diagnostics, telemetry). */
  setObserver(observer: DispatchObserver | null): void {
    this.observer = observer;
  }

  /** Register an action. Throws on duplicate names (they must be unique ids). */
  register<P extends z.ZodTypeAny>(def: ActionDef<P>): void {
    if (this.actions.has(def.name) || this.aliasMap.has(def.name)) throw new Error(`Duplicate action: ${def.name}`);
    this.actions.set(def.name, def as unknown as ActionDef);
  }

  /**
   * Keep `name` working as an old name of the registered action `target`. Throws if `name` is
   * already taken or `target` is not registered — an alias to nothing would dispatch to nothing,
   * and an alias to an alias would hide a chain nobody can see.
   */
  alias(name: string, target: string): void {
    if (this.actions.has(name) || this.aliasMap.has(name)) throw new Error(`Duplicate action: ${name}`);
    if (!this.actions.has(target)) throw new Error(`Alias ${name} names no registered action: ${target}`);
    this.aliasMap.set(name, {
      name,
      target,
      description: `Old name of ${target}, kept so saved shortcuts, scripts and agent instructions that use it still run.`,
    });
  }

  /** The old names still dispatchable, and what each runs. Not part of `list()`. */
  aliases(): ActionAlias[] {
    return [...this.aliasMap.values()];
  }

  /**
   * A REGISTERED action, by its current name. ⚠ False for an alias, deliberately: the menus and
   * the toolbar enable an item by this, and an item naming an old name should look as broken as it
   * is rather than keep the old name alive in the product.
   */
  has(name: string): boolean {
    return this.actions.has(name);
  }

  /** All actions, sans schema (cheap enumeration). */
  list(): ActionInfo[] {
    return [...this.actions.values()].map(({ name, title, summary, description, kind, guard }) => ({
      name,
      title,
      summary,
      description,
      kind,
      guard: guard ?? "none",
    }));
  }

  /** MCP-ready tool manifest: every action with its JSON Schema input. */
  manifest(): ActionTool[] {
    return [...this.actions.values()].map((a) => ({
      name: a.name,
      title: a.title,
      summary: a.summary,
      description: a.description,
      kind: a.kind,
      guard: a.guard ?? "none",
      inputSchema: zodToJsonSchema(a.params, {
        target: "jsonSchema7",
        $refStrategy: "none",
      }) as Record<string, unknown>,
    }));
  }

  /**
   * Validate params against the action's schema and run its handler. Never
   * throws — every outcome is a serializable DispatchResult (so a remote caller,
   * e.g. the MCP bridge, always gets a clean value back).
   */
  async dispatch(
    name: string,
    rawParams?: unknown,
    ctx?: DispatchContext,
  ): Promise<DispatchResult> {
    const action = this.actions.get(name) ?? this.actions.get(this.aliasMap.get(name)?.target ?? "");
    if (!action) return { ok: false, error: `Unknown action: ${name}` };
    const parsed = action.params.safeParse(rawParams ?? {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid params for ${name}: ${parsed.error.message}` };
    }
    const guard = action.guard ?? "none";
    if (guard !== "none" && !ctx?.consent) {
      // Refused, not silently downgraded. A caller that ignores a guard must be
      // told so — plan.md §3.1, and docs/hosting.md §2.11 requires the server to
      // enforce the same rule rather than trust the client.
      return {
        ok: false,
        error:
          guard === "proposal"
            ? // ⚠⚠ This said "${name} moves many dates" until 2026-08-14, which
              // described `schedule.setDataDate` rather than the guard — it was
              // the only guarded action when this was written. §2.2's
              // `column.convertType` is guarded and moves no date at all; it
              // destroys CELLS, which is the other thing invariant 4 is for.
              // ⚠ A shared message must not describe one caller. The same lie
              // was live in `askConsent`'s dialog and is fixed in the same
              // commit.
              `${name} is destructive and must be run as a proposal — pass consent:"proposal" to receive the diff, then apply it explicitly.`
            : `${name} is outward-facing and requires explicit human approval — pass consent:"confirm".`,
      };
    }
    const startedAt = performance.now();
    try {
      const result = await action.handler(parsed.data);
      this.observer?.({ name, ok: true, durationMs: performance.now() - startedAt });
      return { ok: true, result: result ?? null };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.observer?.({ name, ok: false, durationMs: performance.now() - startedAt, error: message });
      return { ok: false, error: message };
    }
  }
}

/** App-wide conductor singleton. Actions are registered in ./actions. */
export const conductor = new Conductor();
