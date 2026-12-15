/**
 * Human-readable action result sentences for schedules, calendars, cost/change control,
 * resources, quantities, rows, columns, and project sheets/settings.
 */

import { CONSTRAINT, durationNote, num, plural, progressSentence, rec, str, type Rule } from "./helpers";

export const SCHEDULE_COST_RULES: Record<string, Rule> = {
  "row.insert": () => ({ kind: "quiet" }),

  /* ---- data that already has a panel -------------------------------------- */
  "schedule.checkQuality": () => ({ kind: "panel", panel: "quality" }),
  "schedule.lookAhead": () => ({ kind: "panel", panel: "lookahead" }),
  // The window it set is what the panel shows, anchor and step included.
  "schedule.setLookAhead": () => ({ kind: "panel", panel: "lookahead" }),
  "schedule.listBaselines": () => ({ kind: "panel", panel: "baselines" }),
  "schedule.explain": () => ({ kind: "panel", panel: "detail" }), // §4.9 lives in Row detail
  "schedule.scenario.diff": () => ({ kind: "panel", panel: "scenarios" }),
  // ⚠ The Resources panel holds the whole levelling review — over-allocations, the
  // proposal, and the desktop-only Apply. A proposal needs that, not a sentence.
  "schedule.level": (r) =>
    r.applied === true
      ? { kind: "message", text: `Levelling applied — ${plural(Array.isArray(r.moves) ? r.moves.length : 0, "row")} moved.` }
      : { kind: "panel", panel: "resources" },
  "schedule.scenario.new": () => ({ kind: "panel", panel: "scenarios" }),
  "schedule.scenario.merge": (r) =>
    r.applied === true
      ? { kind: "message", text: `Merged ${plural(num(r.merged) ?? 0, "change")} from the scenario into the schedule.` }
      : { kind: "panel", panel: "scenarios" },

  // §5.5's wall print — the look-ahead panel saves it itself; from the palette it is a file to save.
  "schedule.exportLookAheadPdf": (r) =>
    str(r.base64)
      ? { kind: "files", files: [{ filename: str(r.filename) ?? "look-ahead.pdf", mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }] }
      : null,
  "schedule.exportStatus": (r) =>
    str(r.text)
      ? { kind: "files", files: [{ filename: "schedule-status.json", mime: "application/json", artifact: "json", text: str(r.text) }] }
      : null,

  "row.lock": (r) => (typeof r.rows === "number" ? { kind: "message", text: `${r.locked ? "Locked" : "Unlocked"} ${plural(r.rows, "row")}.${r.locked ? " Its cells refuse edits until it is unlocked." : ""}` } : null),
  "row.unlock": (r) => (typeof r.rows === "number" ? { kind: "message", text: `Unlocked ${plural(r.rows, "row")}.` } : null),
  "row.markComplete": (r) => progressSentence(r, "Marked", "complete", "already finished"),
  "row.markNotStarted": (r) => progressSentence(r, "Reopened", "", "already not started"),
  // The Gantt bar menu's verbs. The result carries row ids, not names, so the sentence names none.
  "row.link": (r) => (r.linked === true ? { kind: "message", text: `Added the link (${str(r.type) ?? "FS"}${num(r.lagDays) ? ` ${num(r.lagDays)! > 0 ? "+" : ""}${num(r.lagDays)}d` : ""}). Undo takes it back.` } : null),
  "row.unlink": (r) => (r.unlinked === true ? { kind: "message", text: "Removed the link. Undo puts it back." } : null),
  // ⚠ Quiet: the move's own notice, at the foot of the window, already said what it wrote (with Undo)
  // or why it moved nothing — saying a refusal here too printed it twice. A refusal with NO notice
  // comes back as `error`, which `describeRaw` shows before reaching this rule.
  "row.nudge": (r) => (typeof r.said === "string" ? { kind: "quiet" } : null),
  // §4.2's split task — the action's own sentence ("Cure: split — a 1-day pause after 3 days of work.").
  "row.split": (r) => (typeof r.said === "string" ? { kind: "message", text: `${r.said} Undo takes it back.` } : null),
  "row.unsplit": (r) => (typeof r.said === "string" ? { kind: "message", text: `${r.said} Undo takes it back.` } : null),
  "row.setSplit": (r) => (typeof r.said === "string" ? { kind: "message", text: `${r.said} Undo takes it back.` } : null),
  // Quiet for the same reason: the group move's one notice already said how many moved, and why any did not.
  "rows.move": (r) => (typeof r.said === "string" ? { kind: "quiet" } : null),
  // Quiet for the same reason: Link / Unlink selected show ONE notice themselves, with Undo.
  "rows.link": (r) => (typeof r.said === "string" ? { kind: "quiet" } : null),
  "rows.unlink": (r) => (typeof r.said === "string" ? { kind: "quiet" } : null),
  // Quiet for the same reason: the action shows its own notice, with Undo, from every door.
  "rows.duplicate": (r) => (typeof r.said === "string" ? { kind: "quiet" } : null),
  "row.delete": (r) => {
    const n = num(r.deleted) ?? 0;
    return n === 0
      ? { kind: "message", text: "No row was selected, so nothing was deleted." }
      : { kind: "message", text: `Deleted ${plural(n, "row")}.` };
  },
  "row.setHammock": (r) => ({ kind: "message", text: str(r.said) ?? "Hammock endpoints updated." }),
  "row.clearHammock": (r) => ({ kind: "message", text: str(r.said) ?? "Hammock cleared — row converted back to a task." }),

  "column.insert": (r) =>
    str(r.name)
      ? {
          kind: "message",
          text:
            num(r.index) !== undefined && num(r.columns) !== undefined
              ? `Added "${str(r.name)}" as column ${num(r.index)! + 1} of ${num(r.columns)}.`
              : `Added "${str(r.name)}".`,
        }
      : null,
  // ⚠ Only the "already that type" answer. Every other result is a PROPOSAL with an
  // accept, and `ConvertTypeProposal` renders it — returning null hands it over.
  "column.convertType": (r) => (str(r.unchanged) ? { kind: "message", text: str(r.unchanged)! } : null),
  "column.setFormula": (r) => ({ kind: "message", text: r.formula === null ? "Column formula removed." : "Column formula set." }),
  "column.setHeaderStyle": (r) => ({
    kind: "message",
    text: r.angle === null && r.align === null ? "Header style cleared." : "Header style updated.",
  }),
  "column.setValidation": (r) => ({ kind: "message", text: r.validation === null ? "Validation removed." : "Validation updated." }),
  /**
   * §2.1's picker list, read from the palette: one line per choice, drawn as the picker draws
   * it — a symbol's mark first, a contact's source after.
   */
  "column.choices": (r) => {
    const choices = (Array.isArray(r.choices) ? r.choices : []).map(rec).filter((c): c is Record<string, unknown> => c !== null);
    const name = str(r.name) ?? "This column";
    const typed = r.free === true ? " Other values can be typed too." : "";
    if (choices.length === 0) return { kind: "message", text: `${name} has nothing to choose from yet.${typed}` };
    return {
      kind: "message",
      text: `${name} offers ${plural(choices.length, "choice")}.${typed}`,
      lines: choices.map((c) => [str(c.mark), str(c.value), str(c.from) ? `(${str(c.from)})` : undefined].filter(Boolean).join(" ")),
    };
  },
  "column.setValues": (r) => ({
    kind: "message",
    text: Array.isArray(r.values) ? `The column's options are now ${plural(r.values.length, "value")}.` : "The column's options were updated.",
  }),

  "schedule.recalculate": (r) =>
    str(r.projectFinish)
      ? {
          kind: "message",
          text: `Recalculated — the project finishes ${str(r.projectFinish)}.${r.wasOutOfDate === false ? " Nothing had changed." : ""}`,
        }
      : { kind: "message", text: "Recalculated." },
  "schedule.setAutoCalculate": (r) => ({
    kind: "message",
    text: r.autoCalculate === true
      ? "Dates now recalculate automatically."
      : // ⚠ Named Schedule ▸ CALCULATE until 2026-10-02 — the submenu just used, which updates nothing
        // (`menuPathsInCopy.test.ts`). Recalculate is the item, F9 its key.
        "Automatic calculation is off — press F9 or use Schedule ▸ Recalculate when you want dates updated.",
  }),
  "schedule.setDefaultSchedulingMode": (r) => ({
    kind: "message",
    text: `New rows will be ${r.defaultSchedulingMode === "manual" ? "manually" : "automatically"} scheduled.`,
  }),
  "schedule.setCriticalThreshold": (r) =>
    num(r.criticalThresholdDays) !== undefined
      ? {
          kind: "message",
          text: `Rows with ${plural(num(r.criticalThresholdDays)!, "day")} of float or less are critical${
            num(r.critical) !== undefined ? ` — ${plural(num(r.critical)!, "row")} now` : ""
          }.`,
        }
      : null,
  "schedule.setCalendar": (r) =>
    str(r.note)
      ? { kind: "message", text: str(r.note)! }
      : {
          kind: "message",
          text: `Project calendar updated.${str(r.projectFinish) ? ` The project finishes ${str(r.projectFinish)}.` : ""}`,
        },
  "schedule.constraint": (r) => {
    const label = CONSTRAINT[str(r.constraint) ?? ""] ?? str(r.constraint);
    return label ? { kind: "message", text: `Constraint set: ${label}${str(r.date) ? ` ${str(r.date)}` : ""}.` } : null;
  },
  "schedule.deadline": (r) => ({
    kind: "message",
    text: str(r.deadline) ? `Deadline set to ${str(r.deadline)}.` : "Deadline cleared.",
  }),
  "schedule.takeBaseline": (r) =>
    str(r.name)
      ? { kind: "message", text: `Took the baseline "${str(r.name)}"${num(r.rows) !== undefined ? ` — ${plural(num(r.rows)!, "row")}` : ""}.` }
      : null,
  "schedule.setPrimaryBaseline": (r) => ({
    kind: "message",
    text: str(r.primaryBaseline) ? `"${str(r.primaryBaseline)}" is now the primary baseline.` : "No baseline is primary now.",
  }),
  "calendar.listLibrary": (r) => {
    const cals = Array.isArray(r.calendars) ? r.calendars.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    return {
      kind: "message",
      text: plural(cals.length, "saved calendar"),
      lines: cals.map((c) => `${str(c.name) ?? str(c.id) ?? "?"} (${str(c.id) ?? ""})`),
    };
  },
  "calendar.saveToLibrary": (r) => ({
    kind: "message",
    text: str(r.saved) ? `Saved "${str(r.saved)}" to workspace calendar library.` : "Calendar saved to library.",
  }),
  "calendar.applyFromLibrary": (r) => ({
    kind: "message",
    text: str(r.applied)
      ? `Applied "${str(r.applied)}" as ${r.target === "row" ? "a per-row calendar" : "the project calendar"}${
          str(r.projectFinish) ? `. Project finishes ${str(r.projectFinish)}.` : "."
        }`
      : "Calendar applied.",
  }),
  "calendar.removeFromLibrary": (r) => ({
    kind: "message",
    text: str(r.removed) ? `Removed "${str(r.removed)}" from workspace calendar library.` : "Calendar removed.",
  }),

  "project.listSheets": (r) => {
    const sheets = Array.isArray(r.sheets) ? r.sheets.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    return {
      kind: "message",
      text: plural(sheets.length, "project sheet"),
      lines: sheets.map((sh) => `${sh.active === true ? "● " : "  "}${str(sh.name) ?? "?"} (${num(sh.rows) ?? 0} rows)`),
    };
  },
  "project.addSheet": (r) => ({
    kind: "message",
    text: `Added sheet "${str(r.name) ?? "Sheet"}".`,
  }),
  "project.addChangeSheet": (r) => ({
    kind: "message",
    text: `Added Change Control sheet "${str(r.name) ?? "Change Control"}".`,
  }),
  "project.switchSheet": (r) => ({
    kind: "message",
    text: `Switched to "${str(r.name) ?? "sheet"}".`,
  }),
  "project.renameSheet": (r) => ({
    kind: "message",
    text: `Renamed sheet to "${str(r.name) ?? ""}".`,
  }),
  "project.duplicateSheet": (r) => ({
    kind: "message",
    text: `Duplicated sheet as "${str(r.name) ?? "Sheet"}".`,
  }),
  "project.reorderSheet": (r) => ({
    kind: "message",
    text: `Moved sheet "${str(r.name) ?? ""}" to position ${(num(r.index) ?? 0) + 1}.`,
  }),
  "project.setScheduleEnabled": (r) => ({
    kind: "message",
    text: r.scheduleEnabled === true
      ? `Enabled scheduling on "${str(r.name) ?? "sheet"}".`
      : `Disabled scheduling on "${str(r.name) ?? "sheet"}".`,
  }),
  "project.deleteSheet": (r) => ({
    kind: "message",
    text: `Removed sheet "${str(r.deleted) ?? ""}".`,
  }),
  "project.settings": (r) => {
    const items = Array.isArray(r.overrides) ? r.overrides.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    return {
      kind: "message",
      text: plural(items.length, "project override"),
      lines: items.map((x) => `${str(x.path) ?? "?"}: ${String(x.applies ?? x.projectValue ?? "")}`),
    };
  },
  "project.setSetting": (r) => ({
    kind: "message",
    text: r.ignored === true
      ? `Saved project override for ${str(r.path) ?? ""}, overruled by a locked workspace policy.`
      : `Set project override for ${str(r.path) ?? "setting"}.`,
  }),
  "project.clearSetting": (r) => ({
    kind: "message",
    text: r.cleared === false
      ? str(r.note) ?? "Nothing was overridden at project level."
      : `Cleared project override for ${str(r.path) ?? "setting"}.`,
  }),

  // ⚠ A DIFFERENT import report from the file importers': it describes quantities
  // bound to rows, not rows. `refused` is the whole file being rejected.
  "quantity.import": (r) => {
    if (str(r.refused)) return { kind: "error", text: str(r.refused)! };
    const rep = rec(r.report);
    if (!rep) return null;
    const flagged = Array.isArray(rep.flagged) ? rep.flagged.length : 0;
    const unchanged = num(rep.unchanged) ?? 0;
    const unbound = Array.isArray(rep.unbound) ? rep.unbound.length : 0;
    const bits = [`${plural(unchanged, "quantity", "quantities")} unchanged`];
    if (flagged) bits.push(`${flagged} changed and flagged for you to accept`);
    if (unbound) bits.push(`${unbound} not bound to any row`);
    return { kind: "message", text: `Read the quantities from Build: ${bits.join(", ")}.`, lines: str(r.warning) ? [str(r.warning)!] : undefined };
  },
  "quantity.accept": () => ({ kind: "message", text: "Accepted the new quantity." }),
  "quantity.bind": (r) => ({
    kind: "message",
    text: `Bound the row to Build's quantity${num(r.value) !== undefined ? ` — ${num(r.value)}${str(r.unit) ? ` ${str(r.unit)}` : ""}` : ""}.`,
  }),

  "resource.pool": () => ({ kind: "panel", panel: "resources" }),
  "resource.assignments": () => ({ kind: "panel", panel: "resources" }),
  // ⚠ The figures, not the panel: the panel lists over-allocated DAYS, and this is per resource.
  "resource.load": (r) => {
    if (str(r.blocked)) return { kind: "message", text: str(r.blocked)! };
    const list = Array.isArray(r.resources) ? r.resources.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    const over = list.filter((x) => (num(x.overAllocatedDays) ?? 0) > 0);
    return {
      kind: "message",
      text: over.length
        ? `${over.length} of ${list.length} resource${list.length === 1 ? " is" : "s are"} over capacity on this schedule.`
        : `No resource is over capacity on this schedule (${list.length} checked).`,
      lines: list.map((x) => `${str(x.name) ?? "Unknown resource"}: busiest day ${Math.round(num(x.peak) ?? 0)}%${(num(x.overAllocatedDays) ?? 0) > 0 ? `, over capacity on ${num(x.overAllocatedDays)} day${num(x.overAllocatedDays) === 1 ? "" : "s"}` : ""}`),
    };
  },
  "resource.assign": (r) => ({ kind: "message", text: `Resource assigned.${durationNote(r)}` }),
  "resource.unassign": (r) => ({ kind: "message", text: `Assignment removed.${durationNote(r)}` }),
  "resource.update": (r) => ({ kind: "message", text: `Assignment updated.${durationNote(r)}` }),
  "resource.setDetails": (r) => ({ kind: "message", text: `Updated ${str(r.name) ?? "the resource"}.` }),

  "cost.byCode": () => ({ kind: "panel", panel: "cost" }),
  "cost.earnedValue": () => ({ kind: "panel", panel: "cost" }),
  "cost.allocate": (r) => ({
    kind: "message",
    text: num(r.codes) !== undefined ? `Allocated across ${plural(num(r.codes)!, "cost code")}.` : "Cost allocated.",
  }),
  "cost.currencies": (r) => {
    const base = str(r.baseCurrency) ?? "USD";
    const rates = Array.isArray(r.exchangeRates) ? r.exchangeRates.length : 0;
    const missing = Array.isArray(r.missingRates) ? r.missingRates.filter((x): x is string => typeof x === "string") : [];
    const lines = missing.length > 0 ? [`Missing rates for: ${missing.join(", ")}`] : undefined;
    return {
      kind: "message",
      text: `Base currency is ${base} with ${plural(rates, "exchange rate")}.`,
      ...(lines ? { lines } : {}),
    };
  },
  "cost.setBaseCurrency": (r) =>
    str(r.baseCurrency) ? { kind: "message", text: `Base currency set to ${str(r.baseCurrency)}.` } : null,
  "cost.setExchangeRate": (r) =>
    str(r.currency) && num(r.rateToBase) !== undefined
      ? {
          kind: "message",
          text: `Set rate: 1 ${str(r.currency)} = ${num(r.rateToBase)} ${str(r.baseCurrency) ?? "base"}${str(r.effectiveFrom) ? ` from ${str(r.effectiveFrom)}` : ""}.`,
        }
      : null,
  "cost.removeExchangeRate": (r) =>
    str(r.currency)
      ? {
          kind: "message",
          text:
            num(r.removed) === 0
              ? `No matching exchange rates found for ${str(r.currency)}.`
              : `Removed ${plural(num(r.removed) ?? 0, "exchange rate")} for ${str(r.currency)}.`,
        }
      : null,
  "cost.changeSummary": (r) =>
    num(r.sheetCount) === 0
      ? { kind: "message", text: "No Change Control sheets in this project yet." }
      : {
          kind: "message",
          text: `Change Control (${str(r.baseCurrency) ?? "USD"}): approved ${num(r.approvedBudgetDelta) ?? 0}, pending ${num(r.pendingBudgetDelta) ?? 0}, committed ${num(r.committedTotal) ?? 0}, actual ${num(r.actualTotal) ?? 0}.`,
        },
  "cost.exportChangeSummaryCsv": (r) =>
    typeof r.csv === "string"
      ? {
          kind: "files",
          files: [
            {
              filename: str(r.filename) ?? "change-control-summary.csv",
              mime: "text/csv",
              artifact: "csv",
              text: r.csv,
            },
          ],
        }
      : null,

  "schedule.dataDateCadence": (r) => {
    const status = str(r.status);
    if (status === "unconfigured") {
      return { kind: "message", text: "Data-date reporting cadence is set to manual." };
    }
    if (status === "noDataDate") {
      return {
        kind: "message",
        text: `No data date set yet — next ${str(r.cadence)} reporting date is ${str(r.nextDate) ?? "today"}.`,
      };
    }
    if (status === "overdue") {
      return {
        kind: "message",
        text: `Data date is ${plural(num(r.overdueDays) ?? 0, "day")} overdue (${str(r.cadence)}; expected ${str(r.nextDate)}).`,
      };
    }
    if (status === "dueToday") {
      return {
        kind: "message",
        text: `Data date update is due today (${str(r.nextDate)}).`,
      };
    }
    return {
      kind: "message",
      text: `Data date is on track — next ${str(r.cadence)} update due ${str(r.nextDate)}.`,
    };
  },

  "schedule.rowDetail": () => ({ kind: "panel", panel: "detail" }),
  // §5.6 — compression, windows analysis and fragnet impact are all computed in
  // the Impact and recovery panel.
  "schedule.compression": () => ({ kind: "panel", panel: "recovery" }),
  "schedule.windows": () => ({ kind: "panel", panel: "recovery" }),
  "schedule.windows.finish": () => ({ kind: "panel", panel: "recovery" }),
  "schedule.fragnet.insert": () => ({ kind: "panel", panel: "recovery" }),

  "schedule.read": (r) => {
    const rows = Array.isArray(r.rows) ? r.rows.length : 0;
    return {
      kind: "message",
      text: str(r.projectFinish)
        ? `${plural(rows, "row")}, from ${str(r.projectStart) ?? "?"} to ${str(r.projectFinish)}.`
        : `${plural(rows, "row")}.`,
      lines: Array.isArray(r.warnings) ? r.warnings.filter((w): w is string => typeof w === "string") : undefined,
    };
  },
  "schedule.calendars": (r) => {
    const cals = Array.isArray(r.calendars) ? r.calendars.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    return {
      kind: "message",
      text: plural(cals.length, "working calendar"),
      lines: cals.map((c) => `${str(c.name) ?? str(c.id) ?? "?"}${str(c.id) && str(c.name) ? `  (${str(c.id)})` : ""}`),
    };
  },

  "schedule.defineCalendar": (r) => ({
    kind: "message",
    text: `${str(r.removed) ? "Calendar removed." : "Calendar saved."}${str(r.projectFinish) ? ` The project finishes ${str(r.projectFinish)}.` : ""}`,
  }),
  "schedule.scenario.remove": (r) => ({ kind: "message", text: `Removed the scenario "${str(r.name) ?? ""}".` }),
  "schedule.setHourPrecision": (r) => ({
    kind: "message",
    text: str(r.note) ?? (r.hourPrecision === true ? "Hour precision is on." : "Hour precision is off."),
  }),
};
