import { newId, orderAtEnd, type RowId, type Sheet } from "../../model";
import { type Assignment } from "../../model/assignment";
import { ImpactRecordSchema, insertFragnet as insertFragnetRows, type Fragnet } from "../../model/fragnet";
import { forkScenario as forkScenarioOf, type Scenario } from "../../model/scenario";
import { recompute } from "../sheetHelpers";
import { type SheetState } from "../sheetTypes";
import { type SheetCommit, type SheetGet } from "./artifactsSlice";

type ResourceScenarioSlice = Pick<
  SheetState,
  | "setResourcingEnabled"
  | "setCostingEnabled"
  | "forkScenario"
  | "duplicateScenario"
  | "saveFragnet"
  | "insertFragnet"
  | "setCostAllocation"
  | "assign"
  | "updateAssignment"
  | "setAssignmentRange"
  | "unassign"
>;

/** Resourcing, costing mode/allocations, assignments, what-if scenarios, and fragnet impact actions. */
export function createResourceScenarioSlice(
  get: SheetGet,
  commit: SheetCommit,
  applyTriangle: (sheet: Sheet, rowId: RowId, before: Assignment[], after: Assignment[]) => Sheet,
): ResourceScenarioSlice {
  return {
    /**
     * §7.2 — turn resourcing on or off for this project.
     *
     * ⚠ A commit, so it undoes. Turning resourcing off does NOT discard the
     * assignments: §7.2 makes this a per-project mode, not a data operation, and
     * a toggle that deleted the resourcing you had just authored would be the
     * most expensive misclick in the product. DCMA 10 goes back to
     * `notApplicable` and the assignments wait.
     */
    setResourcingEnabled: (on) =>
      commit((sheet) => (sheet.resourcingEnabled === on ? sheet : { ...sheet, resourcingEnabled: on })),

    /**
     * §8.1 — turn costing on or off for this project.
     *
     * ⚠ A commit, so it undoes, and it keeps every costed figure exactly as
     * `setResourcingEnabled` keeps the assignments. §8.1 is a per-project MODE,
     * not a data operation: discarding fixed costs, unit rates and cost codes
     * because somebody switched the mode off would be the most expensive misclick
     * in the product, and §8.3's codes are a workspace standard that outlives any
     * one programme's setting anyway.
     */
    setCostingEnabled: (on) =>
      commit((sheet) => (sheet.costingEnabled === on ? sheet : { ...sheet, costingEnabled: on })),

    forkScenario: (name, createdAt, createdBy) => {
      // ⚠ Built before `set`, never inside the updater — the rule the resource
      // pool and the rule sets both record.
      const created = forkScenarioOf(get().sheet, {
        id: newId("scenario"),
        name: name.trim() || "Untitled scenario",
        createdAt,
        createdBy,
      });
      commit((sheet) => ({ ...sheet, scenarios: [...sheet.scenarios, created] }));
      return created;
    },

    duplicateScenario: (scenarioId, name, createdAt, createdBy) => {
      const state = get();
      const src =
        state.sheet.scenarios.find((s) => s.id === scenarioId) ??
        state.sharedScenarios.find((r) => r.scenario.id === scenarioId)?.scenario;
      if (!src) return null;
      const cloned: Scenario = {
        id: newId("scenario"),
        name: name.trim() || `${src.name} (copy)`,
        createdAt,
        createdBy: createdBy ?? src.createdBy ?? "",
        note: src.note ?? "",
        columns: structuredClone(src.columns),
        rows: structuredClone(src.rows),
        schedule: structuredClone(src.schedule),
        recurrences: src.recurrences ? structuredClone(src.recurrences) : {},
      };
      commit((sheet) => ({ ...sheet, scenarios: [...sheet.scenarios, cloned] }));
      return cloned;
    },

    saveFragnet: (fragnet: Fragnet) => {
      commit((sheet) => ({
        ...sheet,
        fragnets: [...sheet.fragnets.filter((f) => f.id !== fragnet.id), fragnet],
      }));
    },

    insertFragnet: (fragnetId, scenarioId, attachToRowId, name, createdAt) => {
      const { sheet } = get();
      const fragnet = sheet.fragnets.find((f) => f.id === fragnetId);
      const scenario = sheet.scenarios.find((s2) => s2.id === scenarioId);
      if (!fragnet || !scenario) return null;

      /**
       * ⚠⚠ The BEFORE is the scenario as it stands, not the live sheet. §5.6
       * measures "the effect on the project finish" OF THE FRAGNET — comparing
       * against live would fold in every other change the scenario already
       * carries and attribute all of it to this delay event.
       */
      /**
       * ⚠ Only the three forkable fields are spread. `{ ...sheet, ...scenario }`
       * also copies the scenario's OWN id, name and createdAt over the sheet's —
       * and a `Sheet` whose id is a `scn_…` is a different object wearing the
       * right shape. Caught by the compiler; it would have been silent at
       * runtime and confusing anywhere downstream that keys on sheet id.
       */
      const asSheet = (content: { columns: typeof scenario.columns; rows: typeof scenario.rows; schedule: typeof scenario.schedule }) => ({
        ...sheet,
        columns: content.columns,
        rows: content.rows,
        schedule: content.schedule,
      });
      const before = recompute(asSheet(scenario));

      const { rows, inserted, droppedLinks } = insertFragnetRows(
        fragnet,
        attachToRowId,
        scenario.rows,
        scenario.columns,
        () => newId("row"),
        (i: number) => orderAtEnd([...scenario.rows], null) + String(i),
      );
      // ⚠ `rows` is the WHOLE spliced list, not just the new ones — the existing
      // rows that followed the insertion point have been re-pointed at the
      // fragnet's tail, which is what makes the delay propagate.
      const nextScenario = { ...scenario, rows };
      const after = recompute(asSheet(nextScenario));

      const blocked = !before
        ? "The scenario did not schedule before the insertion, so no effect can be measured."
        : !after
          ? "The scenario does not schedule with the fragnet inserted."
          : before.cycles.length || after.cycles.length
            ? "The logic contains a cycle, so no effect can be measured."
            : droppedLinks.length
              ? `Inserted, but ${droppedLinks.length} link(s) in the fragnet named rows it does not contain and were dropped: ${droppedLinks.join(", ")}.`
              : "";

      const measurable = Boolean(before && after && !before.cycles.length && !after.cycles.length);
      const record = ImpactRecordSchema.parse({
        id: newId("impact"),
        name: name.trim() || fragnet.name,
        createdAt,
        fragnetId,
        scenarioId,
        insertedRowIds: inserted,
        projectFinishBefore: measurable ? before!.projectFinish : "",
        projectFinishAfter: measurable ? after!.projectFinish : "",
        deltaDays:
          measurable
            ? after!.projectFinishDay - before!.projectFinishDay
            : 0,
        blocked,
      });

      // ⚠ Into the scenario that is OPEN, the rows on screen take the fragnet too — they are that
      // scenario's content, and its stored copy follows them (`keepEditedScenario`).
      const open = get().scenarioEdit?.scenarioId === scenarioId;
      commit((s2) => ({
        ...s2,
        ...(open ? { rows } : {}),
        scenarios: s2.scenarios.map((x) => (x.id === scenarioId ? nextScenario : x)),
        impacts: [...s2.impacts, record],
      }));
      return record;
    },

    setCostAllocation: (rowId, allocations) =>
      commit((sheet) => {
        const next = { ...sheet.costAllocations };
        // ⚠ The key is REMOVED when the split is emptied, not left as `[]` — the
        // rule `unassign` follows, so an `.ammg` does not accumulate a dead key
        // per row anybody ever coded and uncoded.
        if (allocations.length === 0) delete next[rowId];
        else next[rowId] = allocations;
        return { ...sheet, costAllocations: next };
      }),

    assign: (rowId, assignment) =>
      commit((sheet) => {
        const before = sheet.assignments[rowId] ?? [];
        const after = [...before, assignment];
        return applyTriangle(
          { ...sheet, assignments: { ...sheet.assignments, [rowId]: after } },
          rowId,
          before,
          after,
        );
      }),

    /**
     * §7.3's date sub-range.
     *
     * ⚠ Does NOT run the triangle. §7.4's units are the row's staffing level and
     * a sub-range does not change how many people are on it — it changes WHEN
     * they are. Re-closing the triangle here would shorten a Fixed Work row for
     * narrowing a window, which is the opposite of what narrowing it means.
     */
    updateAssignment: (rowId, assignmentId, patch) =>
      commit((sheet) => {
        const before = sheet.assignments[rowId] ?? [];
        let changed = false;
        const after = before.map((a) => {
          if (a.id !== assignmentId) return a;
          const next = { ...a, ...patch };
          // ⚠ Identity comparison keeps a no-op edit off the undo stack, the
          // rule every mutation here follows.
          if (
            next.units === a.units &&
            next.unitKind === a.unitKind &&
            next.rateName === a.rateName &&
            next.driving === a.driving
          ) {
            return a;
          }
          changed = true;
          return next;
        });
        if (!changed) return sheet;
        return applyTriangle(
          { ...sheet, assignments: { ...sheet.assignments, [rowId]: after } },
          rowId,
          before,
          after,
        );
      }),

    setAssignmentRange: (rowId, assignmentId, from, to) =>
      commit((sheet) => {
        const current = sheet.assignments[rowId] ?? [];
        let changed = false;
        const next = current.map((a) => {
          if (a.id !== assignmentId || (a.from === from && a.to === to)) return a;
          changed = true;
          return { ...a, from, to };
        });
        if (!changed) return sheet;
        return { ...sheet, assignments: { ...sheet.assignments, [rowId]: next } };
      }),

    unassign: (rowId, assignmentId) =>
      commit((sheet) => {
        const current = sheet.assignments[rowId] ?? [];
        const next = current.filter((a) => a.id !== assignmentId);
        if (next.length === current.length) return sheet;
        const assignments = { ...sheet.assignments };
        // ⚠ The key is REMOVED when the last assignment goes, not left as an
        // empty array. `isResourced` reads length so both behave the same, but an
        // empty array survives into the `.ammg` and accumulates one dead key per
        // row anybody ever assigned and unassigned.
        if (next.length === 0) delete assignments[rowId];
        else assignments[rowId] = next;
        return applyTriangle({ ...sheet, assignments }, rowId, current, next);
      }),
  };
}
