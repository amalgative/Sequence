/**
 * §5.3's alerts — the seven ready-made rules, evaluated against a schedule.
 *
 * §5.3 opens by saying these are "built on §11's automation engine, but shipped
 * as ready-made rules a project can switch on". **This is the second half of that
 * sentence and deliberately not the first.** §11's triggers/conditions/actions
 * BUILDER is ROADMAP 6.5 and XL; the seven rules below need none of it, because
 * every input they want already exists — the engine's float and criticality
 * (§4.3), §5.1's baselines, §4.7's progress, and `drivingPathForward`'s logic.
 *
 * ⚠ **Building the builder first would have been the wrong order.** §13.5's
 * notification centre landed 2026-08-11 with nothing to report but comments;
 * these are the content a scheduler actually opens it for, and they are reachable
 * without the object model §11 eventually needs.
 *
 * ## ⚠⚠ Why some rules need a PREVIOUS evaluation and some do not
 *
 * §5.3 is written in two tenses. "Total float dropped below N" and "a row went
 * critical" are TRANSITIONS; "is past its finish date and not marked complete" is
 * a STATE. A rule that fires on state alone would re-alert on every recalculation
 * — the flood §13.5's cap exists to survive rather than a thing to cause.
 *
 * So `evaluateAlerts` answers the STATE question only, and `firedSince` turns two
 * evaluations into the transitions. That split keeps the rules pure and testable
 * and leaves "what changed" to one place instead of seven.
 *
 * ⚠ **Summaries are excluded**, as the CPM passes exclude them and
 * `progressLine` does: a summary's float and criticality are rolled up from its
 * children, so alerting on both is alerting twice for one fact.
 *
 * ## ⚠⚠ TWO of the seven clauses have a SECOND HALF that is not built
 *
 * Recorded here because nothing said so: the module header, `ROADMAP.md` 4.9
 * and its note all read as though all seven shipped whole, and 4.9's note is
 * otherwise precise about what is missing (no per-project on/off switch, no
 * thresholds UI). Found by sweeping §5 on 2026-08-13.
 *
 * 1. **`overdue` — "notify, ESCALATING AFTER N DAYS".** Only the notify half
 *    exists. There is no escalation threshold in `AlertThresholds` and
 *    `grep -i escalat` finds nothing in the codebase. ⚠ It is NOT built here
 *    because §5.3 does not say what escalating DOES — a second notification, a
 *    louder one, or one addressed further up. Inventing an answer would be
 *    answering an open question by implementation, which is the move this repo
 *    keeps paying for. The `cause` does name the day count, so severity is
 *    visible; what is absent is any change in behaviour over time.
 * 2. **`staleInProgress` — "request an update (§11.4)".** This files a
 *    notification saying the row has not moved. §11.4's "request an update" is
 *    a FORM sent to a named person "editable without an account and without
 *    access to the sheet" — forms are Phase 6 and blocked on document control,
 *    so a notification is the honest subset rather than a shortfall anyone
 *    could have closed here.
 *
 * ⚠ Both are legitimately unbuilt. The defect was that a reader of this file —
 * or of 4.9's note — would have concluded §5.3 was complete.
 */

import type { ScheduleResult, TaskResult } from "../engine/schedule/types";
import type { Baseline } from "./baseline";
import { varianceFor } from "./baseline";
import { toDayIndex, type DateStr } from "./dates";

export const ALERT_RULES = [
  "baselineSlip",
  "wentCritical",
  "dueNoStart",
  "overdue",
  "floatBelow",
  "pushedByPredecessor",
  "staleInProgress",
] as const;
export type AlertRule = (typeof ALERT_RULES)[number];

/**
 * §5.3's "N"s, in one place.
 *
 * ⚠ Defaults rather than constants — `runQuality` takes `{ highDays, tolerance }`
 * the same way, and the `PLANNED_SECTIONS` row for Scheduling ▸ Quality records
 * what happens when an engine accepts thresholds nobody supplies: the setting is
 * reported as "fixed, not configurable" and somebody rebuilds what already exists.
 * ⚠ These are PROJECT scope per §18.2.1, which §18.1's ladder does not reach yet,
 * so nothing authors them today and this comment is the reason why.
 */
export interface AlertThresholds {
  /** "due to start within N days and has no Actual Start". */
  startsWithinDays: number;
  /** "total float on any row dropped below N days". */
  floatBelowDays: number;
  /** "unchanged for N days while showing in-progress". */
  staleAfterDays: number;
}

export const DEFAULT_THRESHOLDS: AlertThresholds = {
  startsWithinDays: 9,
  floatBelowDays: 5,
  staleAfterDays: 14,
};

export interface Alert {
  rule: AlertRule;
  rowId: string;
  /**
   * §5.3's own requirement, and the reason this is a string rather than a code:
   * "**The notification says why**, not just that something changed."
   */
  cause: string;
  /**
   * §7.7's owner of the row, or `null` where nobody is accountable.
   *
   * ⚠⚠ **REQUIRED, not optional, deliberately.** Every rule below builds an
   * `Alert` literal, so a required field makes the compiler demand a recipient
   * from any rule added later. An optional one would let rule eight ship
   * addressed to nobody and fail only in the notification centre, which is where
   * §5.3's first version already went wrong once — the rules were right and the
   * delivery was not.
   *
   * ⚠ It is **not** part of `alertKey`. See `firedSince`.
   */
  owner: string | null;
}

export interface AlertInput {
  result: ScheduleResult;
  /** The data date — §4.7's "now" for the schedule, never the wall clock. */
  dataDate: DateStr;
  /** §5.1's primary baseline. Absent means the baseline rules cannot fire. */
  baseline?: Baseline;
  thresholds?: Partial<AlertThresholds>;
  /**
   * When a row's cells last changed, from §13.4's history.
   *
   * ⚠ Injected rather than read, because history is a STORE and this module is
   * pure. Returning `null` disables `staleInProgress` for that row rather than
   * treating "no record" as "never touched" — a programme whose history has been
   * trimmed must not report every in-progress row as abandoned.
   */
  lastChangedAt?: (rowId: string) => number | null;
  /** Epoch ms, for `staleInProgress`. ⚠ An argument, never `Date.now()`. */
  now?: number;
  /** A row's name, for a cause somebody can read. */
  nameOf?: (rowId: string) => string;
  /**
   * §7.7's owner of a row — who the alert is FOR.
   *
   * ⚠ Injected for the reason `nameOf` is: this module never sees a `Sheet`, and
   * an owner lives in a cell. `model/owner.ts` builds one.
   *
   * ⚠ Absent means every alert is unowned, which is the correct reading of a
   * sheet with no Owner column — and `recordAlerts` then behaves exactly as it
   * did before §7.7 existed.
   */
  ownerOf?: (rowId: string) => string | null;
}

const DAY_MS = 86_400_000;

/**
 * Every rule that is TRUE right now. See the header for why this is state rather
 * than transitions.
 */
export function evaluateAlerts(input: AlertInput): Alert[] {
  const t = { ...DEFAULT_THRESHOLDS, ...input.thresholds };
  const name = input.nameOf ?? ((id: string) => id);
  const ownerRead = input.ownerOf ?? (() => null);
  const dataDay = toDayIndex(input.dataDate);
  const out: Alert[] = [];

  for (const [id, task] of input.result.tasks) {
    // ⚠ See the header: a summary's float and criticality are its children's.
    if (task.role === "summary") continue;

    // ⚠ Read ONCE per row, not once per rule: seven rules on one row must agree
    // about who owns it, and a reader called seven times invites a caller whose
    // reader is not a pure function of the row.
    const owner = ownerRead(id);

    // 1. "A row's finish moved past its baseline finish."
    if (input.baseline) {
      const v = varianceFor(input.baseline, id, {
        start: task.start,
        finish: task.finish,
        durationDays: 0,
      });
      if (v.status === "late") {
        out.push({
          rule: "baselineSlip",
          rowId: id,
          owner,
          cause: `${name(id)} finishes ${v.finishDays} day${v.finishDays === 1 ? "" : "s"} after its baseline`,
        });
      }
    }

    // 2. "A row went critical." State half; `firedSince` supplies the "went".
    if (task.critical) {
      out.push({
        rule: "wentCritical",
        rowId: id,
        owner,
        cause: `${name(id)} is on the critical path`,
      });
    }

    // 3. "Due to start within N days and has no Actual Start."
    if (task.status === "notStarted") {
      const until = task.startDay - dataDay;
      if (until >= 0 && until <= t.startsWithinDays) {
        out.push({
          rule: "dueNoStart",
          rowId: id,
          owner,
          cause: `${name(id)} starts in ${until} day${until === 1 ? "" : "s"} and has not started`,
        });
      }
    }

    // 4. "Past its finish date and not marked complete."
    if (task.status !== "complete" && task.finishDay < dataDay) {
      const by = dataDay - task.finishDay;
      out.push({
        rule: "overdue",
        rowId: id,
        owner,
        cause: `${name(id)} is ${by} day${by === 1 ? "" : "s"} past its finish and not complete`,
      });
    }

    // 5. "Total float dropped below N days."
    // ⚠ Not on a FINISHED row: it has no float (`null`, 2026-10-02), and the 0d it
    // used to read fired this alert on work that was already done.
    if (task.totalFloat !== null && task.totalFloat < t.floatBelowDays) {
      out.push({
        rule: "floatBelow",
        rowId: id,
        owner,
        cause: `${name(id)} has ${task.totalFloat} days of float, below ${t.floatBelowDays}`,
      });
    }

    // 6. "A predecessor slipped and pushed your row — naming the cause."
    //
    // ⚠⚠ **The DRIVING predecessor only.** A non-driving one being late did not
    // push anything, and saying it did would invent a chain the engine never
    // computed — the rule `model/linkStyle.ts` applies to the same relationship.
    const driver = task.explanation.drivingPredecessor;
    if (driver && input.baseline) {
      const d = input.result.tasks.get(driver.id);
      if (d && isLate(input.baseline, driver.id, d)) {
        out.push({
          rule: "pushedByPredecessor",
          rowId: id,
          owner,
          cause: `${name(id)} was pushed by ${name(driver.id)}, which is behind its baseline`,
        });
      }
    }

    // 7. "Unchanged for N days while showing in-progress."
    if (task.status === "inProgress" && input.lastChangedAt && input.now !== undefined) {
      const at = input.lastChangedAt(id);
      // ⚠ `null` disables the rule for this row — see `lastChangedAt`.
      if (at !== null) {
        const days = Math.floor((input.now - at) / DAY_MS);
        if (days >= t.staleAfterDays) {
          out.push({
            rule: "staleInProgress",
            rowId: id,
            owner,
            cause: `${name(id)} has shown in progress for ${days} days with no update`,
          });
        }
      }
    }
  }

  return out;
}

function isLate(baseline: Baseline, id: string, task: TaskResult): boolean {
  return (
    varianceFor(baseline, id, { start: task.start, finish: task.finish, durationDays: 0 }).status ===
    "late"
  );
}

/**
 * A stable identity for one alert, so two evaluations can be compared.
 *
 * ⚠⚠ **`owner` is deliberately NOT in the key.** An alert is about a schedule
 * condition, and reassigning a row changes who hears about it — not whether it is
 * news. Keying on the owner would re-fire every rule on the row the moment
 * somebody typed a name into the Owner cell, so filling the column in on a
 * forty-row programme would file forty alerts about nothing having happened.
 * That is the flood `firedSince` exists to prevent, arriving through the field
 * added to make delivery work.
 */
export function alertKey(a: Alert): string {
  return `${a.rule}:${a.rowId}`;
}

/**
 * The alerts that are NEW since the previous evaluation — §5.3's "went",
 * "dropped" and "moved".
 *
 * ⚠⚠ **This is what stops the flood.** Firing on state would re-alert on every
 * recalculation, and a recalculation happens on every edit. §13.5's cap exists to
 * survive a busy hour, not to absorb a rule that never stops shouting.
 *
 * ⚠ It compares by rule AND row, so a row that is still critical is silent while
 * a DIFFERENT row going critical is not — and a row that recovers and relapses
 * alerts again, which is correct: it is news both times.
 */
export function firedSince(previous: Alert[], current: Alert[]): Alert[] {
  const before = new Set(previous.map(alertKey));
  return current.filter((a) => !before.has(alertKey(a)));
}
