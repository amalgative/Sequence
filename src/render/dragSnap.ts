/**
 * "Saturday 10 January is not a working day on A. Mason's own calendar — Pour starts Monday 12
 * January." — saying so when a drag lands on a day off (0.6.6, §6.2 and §6.4).
 *
 * The engine has always SNAPPED: a Start No Earlier Than on a day the task does not work starts it
 * on the next day it does, on the task's OWN calendar — its Calendar cell, else the people driving
 * it (§4.1's resource term), else the project's. What it never did was SAY so. The notice read
 * "Start No Earlier Than Sat 10 Jan" while the bar sat on Monday, and on a person's leave — a day
 * the project works and the shading shows white — nothing on screen explained the jump at all.
 *
 * ⚠ ONE implementation for both surfaces: `gantt/dragPreview.ts`'s `previewDrag` calls this, and
 * the Gantt and the Calendar both preview through it, so the two cannot word a snap differently.
 *
 * ⚠ The row's calendar is read off the RESULT (`explanation.calendar.id`, which always names a
 * defined calendar) and compiled from `scheduleCalendarsFor`, exactly as the progress line does
 * (`engine/progressCalendar.ts`) — the engine already decided which calendar a row is on, and a
 * second decision here would be a second answer.
 */

import type { Sheet } from "../model";
import { fromDayIndex, toDayIndex, type DateStr, type DayIndex } from "../model/dates";
import type { ScheduleResult, TaskResult } from "../engine/schedule/types";
import { scheduleCalendarsFor } from "../engine/bridge";
import { compileCalendars, type WorkingCalendar } from "../engine/calendar/calendar";
import { explainCalendar } from "../engine/resourceCalendar";
import { resolveResource } from "../model/resource";
import { formatDate } from "../model/displayFormat";
import { useSettingsStore } from "../state/settingsStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { rowNameOf } from "./scheduleMove";

export interface SnapSay {
  nameOf: (rowId: string) => string;
  fmt?: (d: DateStr) => string;
  /** A person's name by resource id — the pool's; `undefined` names them by id. */
  personName?: (resourceId: string) => string | undefined;
}

/**
 * The live app's `SnapSay` — the grid's row names, the date format the settings choose, and the
 * workspace pool's names for people. One builder, so the Gantt, the Calendar and the key say a snap
 * with the same names.
 */
export function liveSnapSay(sheet: Sheet): SnapSay {
  const dateFormat = useSettingsStore.getState().settings.grid.dateFormat;
  const pool = useResourcePoolStore.getState().pool;
  return {
    nameOf: rowNameOf(sheet),
    fmt: (d) => formatDate(d, dateFormat),
    personName: (id) => resolveResource(pool, id)?.name,
  };
}

/**
 * Each row's own calendar, and the project's, compiled over `[from, to]` (padded a fortnight each
 * side so a snap past the end of the window still has a next working day to find).
 */
export interface RowCalendars {
  project: WorkingCalendar;
  projectId: string;
  /** The row's calendar — the project's when the engine planned it on that. */
  of: (task: Pick<TaskResult, "explanation">) => WorkingCalendar;
  /** The row's calendar id, as the result names it. */
  idOf: (task: Pick<TaskResult, "explanation">) => string;
  /** The definition's display name, for a row's own named calendar. */
  nameOf: (calendarId: string) => string;
}

export function rowCalendars(sheet: Sheet, from: DayIndex, to: DayIndex): RowCalendars {
  const defs = scheduleCalendarsFor(sheet);
  const compiled = compileCalendars(defs, from - 14, to + 14);
  const projectId = defs[0]!.id;
  const project = compiled.get(projectId)!;
  const idOf = (task: Pick<TaskResult, "explanation">) => {
    const id = task.explanation?.calendar.id;
    return id !== undefined && compiled.has(id) ? id : projectId;
  };
  return {
    project,
    projectId,
    idOf,
    of: (task) => compiled.get(idOf(task))!,
    nameOf: (id) => defs.find((d) => d.id === id)?.name ?? id,
  };
}

/**
 * Which calendar a row works to, in words — "the project calendar", "the Night shift calendar (its
 * own)", or `explainCalendar`'s "A. Mason's own calendar (the person driving this row)".
 */
export function calendarWords(cals: RowCalendars, task: Pick<TaskResult, "explanation">, personName: SnapSay["personName"]): string {
  const id = cals.idOf(task);
  if (id === cals.projectId) return "the project calendar";
  const source = task.explanation.calendar;
  if (source.source === "resource") return explainCalendar(source, personName ?? (() => undefined));
  return `the ${cals.nameOf(id)} calendar (the task's own)`;
}

/**
 * The sentence for a START that landed later than the day asked for because that day is not worked
 * on the row's own calendar — or `null` when it landed where asked, or was held by something else
 * (logic says so in its own words, `scheduleMove.limitText`).
 */
export function startSnapSentence(
  sheet: Sheet,
  after: ScheduleResult,
  rowId: string,
  requested: DateStr,
  say: SnapSay,
): string | null {
  const task = after.tasks.get(rowId);
  if (!task) return null;
  const asked = toDayIndex(requested);
  // ⚠ Also an early exit before any calendar is compiled: a start ON the asked day is on a day the
  // row works, so the check below would answer null too — removing this changes no answer, only cost.
  if (task.startDay <= asked) return null;
  const cals = rowCalendars(sheet, asked, task.startDay);
  if (cals.of(task).isWorking(asked)) return null;
  const fmt = say.fmt ?? ((d: DateStr) => d);
  return `${fmt(requested)} is not a working day on ${calendarWords(cals, task, say.personName)} — ${say.nameOf(rowId) || "it"} starts ${fmt(task.start)}.`;
}

/**
 * The sentence for a FINISH edge dropped on a day the row does not work — the finish lands on the
 * last working day before it. `null` when the dropped day is worked.
 */
export function finishSnapSentence(
  cals: RowCalendars,
  task: Pick<TaskResult, "explanation">,
  dropped: DayIndex,
  landed: DayIndex,
  name: string,
  say: Pick<SnapSay, "fmt" | "personName">,
): string | null {
  if (landed === dropped || cals.of(task).isWorking(dropped)) return null;
  const fmt = say.fmt ?? ((d: DateStr) => d);
  return `${fmt(fromDayIndex(dropped))} is not a working day on ${calendarWords(cals, task, say.personName)} — ${name || "it"} finishes ${fmt(fromDayIndex(landed))}.`;
}
