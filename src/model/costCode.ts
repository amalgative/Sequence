/**
 * §8.3's cost breakdown structure.
 *
 * > §8.3: *"**Cost codes** are a workspace-level coded list, hierarchical,
 * > independent of the WBS. A row carries a cost code; a row may split its cost
 * > across several. Reporting rolls up either tree — by WBS for the programme, by
 * > cost code for the commercial team — from the same data. Keeping these
 * > independent is what lets one sheet serve both, and **conflating them is the
 * > usual mistake**."*
 *
 * ## ⚠⚠ Two trees over ONE set of numbers
 *
 * The WBS rollup (§4.8) and the cost-code rollup are **views of the same
 * `RowCost` data**, and neither is derived from the other. That is the whole
 * clause: a programme manager reads the work breakdown, a QS reads the chart of
 * accounts, and they are looking at the same money.
 *
 * The conflation §8.3 warns about would be making the code tree a property of the
 * WBS — inheriting a parent row's code down its children, or ordering codes by
 * where their rows sit. Nothing here does that: a code's parent is another code,
 * and a row's allocation names codes directly.
 *
 * ## ⚠ Where this lives, and a spec contradiction worth knowing about
 *
 * §8.3 says **workspace**-level, and §18.1's scope table — the section that
 * defines the scopes — lists "cost codes (§8.3)" under Workspace. But §1.1's
 * containment tree puts them under Project:
 *
 *     └ Project    calendar, data date, baselines, cost codes, permissions
 *
 * ⚠⚠ **Two against one, and the two are the defining section plus the scope
 * authority**, so this is workspace-level. ⚠ The reconciliation is probably
 * §18.1's own ladder — the workspace holds the standard list a firm sets once,
 * and a project overrides it under §18.1's "anything a job legitimately does
 * differently". That cannot be built today: §18.1's project rung is not
 * implemented. Recorded rather than resolved by an implementation.
 *
 * ⚠ Note §1.1's tree disagrees with §18.1 about named calendars in exactly the
 * same way, which suggests the tree is loose about workspace standards versus
 * project instances rather than that either is wrong about cost codes.
 */

import { z } from "zod";
import { idSchema } from "./ids";

export const CostCodeSchema = z
  .object({
    id: idSchema("costCode"),
    /**
     * The code itself — `01`, `01.100`, `02-300`. Free text, deliberately.
     *
     * ⚠⚠ **The hierarchy is `parentId`, NOT the code string.** Deriving it by
     * splitting on dots is the obvious shortcut and it breaks the first time a
     * firm uses a scheme that does not encode depth — `A`, `B1`, `SUB-7` are all
     * ordinary — and it silently reparents a whole subtree the moment somebody
     * corrects a typo in a code. The string is a label; the tree is the tree.
     */
    code: z.string().min(1),
    name: z.string().default(""),
    /** Another cost code, or `null` for a root. Never a row id (§8.3). */
    parentId: z.string().nullable().default(null),
  })
  .strict();
export type CostCode = z.infer<typeof CostCodeSchema>;

/**
 * §8.3's "a row may split its cost across several".
 *
 * ⚠ `share` is a PERCENTAGE, and the shares on a row are not forced to sum to
 * 100 — see `allocationProblem`. A model that normalised silently would make a
 * half-entered split look complete.
 */
export const CostAllocationSchema = z
  .object({
    codeId: z.string().min(1),
    share: z.number().min(0).max(100),
  })
  .strict();
export type CostAllocation = z.infer<typeof CostAllocationSchema>;

/** Row id → how that row's cost is split. Absent means uncoded. */
export type AllocationsByRow = Record<string, CostAllocation[]>;

/** Codes whose parent is `parentId`, in declared order. */
export function childrenOf(codes: CostCode[], parentId: string | null): CostCode[] {
  return codes.filter((c) => c.parentId === parentId);
}

/**
 * A code and everything beneath it.
 *
 * ⚠ Cycle-safe. A code list is authored, and an authored tree can be given a
 * loop — `plan.md` invariant 8's "report, do not hang" applied to a structure
 * nobody would design on purpose but somebody can certainly type.
 */
export function descendantsOf(codes: CostCode[], id: string): CostCode[] {
  const out: CostCode[] = [];
  const seen = new Set<string>([id]);
  const walk = (parentId: string) => {
    for (const child of childrenOf(codes, parentId)) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      out.push(child);
      walk(child.id);
    }
  };
  walk(id);
  return out;
}

/**
 * What is wrong with a row's split, or `null` when nothing is.
 *
 * ⚠⚠ **Under- and over-allocation are reported, never corrected.** §8.3 lets a
 * row split across several codes, and a split totalling 90% is either a mistake
 * or a job half-coded — both are states a commercial team needs to SEE. Scaling
 * them to 100% would produce a chart of accounts that always balances and is
 * sometimes wrong, which is the worst combination available.
 */
export function allocationProblem(allocations: CostAllocation[]): string | null {
  if (allocations.length === 0) return null;
  const total = allocations.reduce((sum, a) => sum + a.share, 0);
  // ⚠ A cent of floating-point drift is not a problem; a percent is.
  if (Math.abs(total - 100) < 0.01) return null;
  return total < 100
    ? `Only ${round(total)}% of this row's cost is coded — ${round(100 - total)}% is unallocated.`
    : `This row's cost is over-allocated: the split totals ${round(total)}%.`;
}

const round = (n: number) => Math.round(n * 100) / 100;

export interface CodeTotal {
  codeId: string;
  code: string;
  name: string;
  /** This code's own allocated cost, excluding children. */
  own: number;
  /** `own` plus every descendant — what a chart of accounts prints. */
  rolled: number;
}

/**
 * §8.3's "by cost code" rollup, over the same `RowCost` totals the WBS uses.
 *
 * ⚠⚠ **A row's cost is split by its SHARES, and an uncoded row contributes to
 * nothing.** It is not quietly parked under a first or default code: §8.3's tree
 * is a chart of accounts, and inventing a home for unclassified money is how a
 * cost report comes to balance while being wrong. `uncoded` reports it instead.
 *
 * ⚠ A row whose split names a code this workspace does not have contributes to
 * `unknownCode`, not to nothing — the same reasoning `resolveAssignments` uses
 * for a resource from another workspace: the money was coded, we merely cannot
 * name where.
 */
export function rollUpByCostCode(
  costs: { rowId: string; total: number; priced: boolean }[],
  allocations: AllocationsByRow,
  codes: CostCode[],
): { totals: CodeTotal[]; uncoded: number; unknownCode: number } {
  const own = new Map<string, number>();
  let uncoded = 0;
  let unknownCode = 0;

  for (const cost of costs) {
    if (!cost.priced) continue;
    const split = allocations[cost.rowId] ?? [];
    if (split.length === 0) {
      uncoded += cost.total;
      continue;
    }
    for (const a of split) {
      const amount = cost.total * (a.share / 100);
      if (!codes.some((c) => c.id === a.codeId)) {
        unknownCode += amount;
        continue;
      }
      own.set(a.codeId, (own.get(a.codeId) ?? 0) + amount);
    }
  }

  const totals = codes.map((c) => {
    const mine = own.get(c.id) ?? 0;
    const below = descendantsOf(codes, c.id).reduce((sum, d) => sum + (own.get(d.id) ?? 0), 0);
    return { codeId: c.id, code: c.code, name: c.name, own: mine, rolled: mine + below };
  });

  return { totals, uncoded, unknownCode };
}

/** Parse a stored list, discarding entries that no longer validate. */
export function parseCostCodes(json: string | null): CostCode[] {
  if (!json) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: CostCode[] = [];
  for (const entry of raw) {
    const parsed = CostCodeSchema.safeParse(entry);
    // ⚠ Skipped rather than thrown — one unreadable code must not cost a firm
    // its whole chart of accounts. The rule `parseResources` follows.
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}
