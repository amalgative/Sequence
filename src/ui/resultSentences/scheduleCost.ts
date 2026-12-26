/**
 * Human-readable action result sentences for schedules, calendars, cost/change control,
 * resources, quantities, rows, columns, and project sheets/settings.
 */

import {
  CONSTRAINT,
  calendarWho,
  durationNote,
  fileStem,
  finishNote,
  levellingSentence,
  num,
  plural,
  progressSentence,
  rec,
  str,
  type Rule,
} from "./helpers";

export const SCHEDULE_COST_RULES: Record<string, Rule> = {
  "row.insert": () => ({ kind: "quiet" }),

  /* ---- data that already has a panel -------------------------------------- */
  "schedule.checkQuality": () => ({ kind: "panel", panel: "quality" }),
  "schedule.exportQualityCsv": (r) =>
    typeof r.csv === "string"
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "schedule")}-quality.csv`, mime: "text/csv", artifact: "csv", text: r.csv }] }
      : null,
  "schedule.exportQualityPdf": (r) =>
    str(r.base64)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "schedule")}-quality.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }] }
      : null,
  "schedule.exportCompressionCsv": (r) =>
    typeof r.csv === "string"
      ? { kind: "files", files: [{ filename: str(r.filename) ?? "compression.csv", mime: "text/csv", artifact: "csv", text: r.csv }] }
      : null,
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
  // 0.6.6 — the split verbs. ⚠ A proposal is never quiet (its consent step): it is SAID, with the
  // way to the review where it can be accepted.
  "schedule.levelPropose": (r) => levellingSentence(r),
  "schedule.levelApply": (r) => levellingSentence(r),
  // The review dialog opening is the feedback.
  "schedule.levelReview": () => ({ kind: "quiet" }),
  "schedule.scenario.new": () => ({ kind: "panel", panel: "scenarios" }),
  "schedule.scenario.duplicate": () => ({ kind: "panel", panel: "scenarios" }),
  "schedule.scenario.merge": (r) =>
    r.applied === true
      ? { kind: "message", text: `Merged ${plural(num(r.merged) ?? 0, "change")} from the scenario into the schedule.` }
      : { kind: "panel", panel: "scenarios" },
  // Compare scenarios — the comparison itself lives in its view; from the palette, its headline.
  "schedule.scenario.compare": (r) => {
    const sides = Array.isArray(r.sides) ? r.sides.map(rec).filter((s): s is Record<string, unknown> => !!s) : [];
    const lines = sides.map(
      (s) =>
        `${str(s.name) ?? ""}: ${str(s.blocked) ?? `finish ${str(s.finish) ?? "—"}, ${plural(num(s.criticalCount) ?? 0, "critical task")}, ${plural(num(s.changedCount) ?? 0, "task")} different`}`,
    );
    return { kind: "message", text: `Compared ${plural(sides.length, "version")}.`, lines };
  },
  // Editing a scenario — the banner above the grid and the status bar say which one is open.
  "schedule.scenario.edit": () => ({ kind: "quiet" }),
  // Sharing a scenario (0.6.6) — the action's own sentence: who can now do what with it.
  "schedule.scenario.share": (r) => ({ kind: "notice", text: str(r.sentence) ?? "The scenario is shared with the room." }),
  "schedule.scenario.unshare": (r) => ({ kind: "notice", text: str(r.sentence) ?? "The scenario is no longer shared." }),
  // Looking at a colleague's — the banner says whose, and that it is read-only.
  "schedule.scenario.view": () => ({ kind: "quiet" }),
  "schedule.scenario.shared": (r) => {
    const mine = Array.isArray(r.mine) ? r.mine.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    const theirs = Array.isArray(r.colleagues) ? r.colleagues.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    if (mine.length + theirs.length === 0) {
      return { kind: "message", text: r.inRoom === true ? "No scenarios are shared with the room." : "This schedule is not shared, so no scenarios are." };
    }
    return {
      kind: "message",
      text: `${plural(mine.length + theirs.length, "shared scenario")}.`,
      lines: [
        ...mine.map((m) => `“${str(m.name) ?? ""}” — shared by you, ${plural(num(m.comments) ?? 0, "comment")}${str(m.problem) ? ` ⚠ ${str(m.problem)}` : ""}`),
        ...theirs.map((t) => `“${str(t.name) ?? ""}” — shared by ${str(t.sharedBy) ?? "a colleague"}, ${plural(num(t.comments) ?? 0, "comment")}`),
      ],
    };
  },
  // ⚠ Said when the visit changed something, because that is when Undo means something new.
  "schedule.scenario.stopEditing": (r) =>
    r.changed === true
      ? { kind: "notice", text: `Back on the live schedule. "${str(r.scenario) ?? ""}" keeps your edits — Undo here takes them back in one step.` }
      : { kind: "quiet" },
  // ⚠ Never quiet: without apply it is the proposal, and its sentence is what adopting would do.
  "schedule.scenario.adopt": (r) =>
    r.applied === true
      ? {
          kind: "message",
          text: `Adopted "${str(r.scenario) ?? ""}" — ${plural(num(r.changed) ?? 0, "task")} changed, ${num(r.added) ?? 0} added, ${num(r.removed) ?? 0} removed${Array.isArray(r.addsColumns) && r.addsColumns.length > 0 ? `, ${plural(r.addsColumns.length, "column")} added` : ""}. Undo puts the schedule back.`,
        }
      : { kind: "message", text: str(r.sentence) ?? "Nothing was adopted." },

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
  // 0.6.6 — quiet for the same reason: a resize and a card's move each show their own notice, with Undo.
  "row.resize": (r) => (typeof r.said === "string" ? { kind: "quiet" } : null),
  "board.moveCard": (r) => (typeof r.said === "string" ? { kind: "quiet" } : null),
  // The board's axes and the Calendar's person — a way of looking, said in words.
  "board.setLanes": (r) => (typeof r.lanes === "string" ? { kind: "message", text: `The board's lanes are now ${r.lanes}.` } : null),
  "board.setSwimlanes": (r) =>
    typeof r.swimlanes === "string"
      ? {
          kind: "message",
          text:
            r.swimlanes === "none"
              ? "The board has no swimlanes now."
              : r.swimlanes === "people"
                ? "The board's swimlanes are now the people on each task."
                : `The board's swimlanes are now ${r.swimlanes}.`,
        }
      : null,
  "board.setHideDates": (r) =>
    typeof r.hideDates === "boolean"
      ? { kind: "message", text: r.hideDates ? "Board dates are hidden (simple Kanban mode)." : "Board dates are shown." }
      : null,
  "row.checklist.list": (r) => {
    const items = Array.isArray(r.items) ? (r.items as { text?: string; done?: boolean }[]) : [];
    const done = items.filter((i) => i.done).length;
    return {
      kind: "message",
      text: items.length ? `Checklist: ${done}/${items.length} complete.` : "Checklist is empty.",
      lines: items.map((i) => `${i.done ? "✓" : "○"} ${i.text ?? ""}`),
    };
  },
  "row.checklist.add": (r) => ({
    kind: "message",
    text: str(r.added) ? "Added checklist item." : "Checklist updated.",
  }),
  "row.checklist.toggle": (r) => ({
    kind: "message",
    text: typeof r.done === "boolean" ? (r.done ? "Checked item." : "Unchecked item.") : "Updated checklist item.",
  }),
  "row.checklist.remove": () => ({
    kind: "message",
    text: "Removed checklist item.",
  }),
  "row.checklist.applyTemplate": (r) => ({
    kind: "message",
    text: str(r.templateName)
      ? `Applied "${str(r.templateName)}" checklist template (${plural(num(r.added) ?? 0, "new step")}).`
      : "Applied checklist template.",
  }),
  "network.setMode": (r) =>
    str(r.mode) ? { kind: "message", text: `Network mode switched to ${str(r.mode)}.` } : null,
  "network.setRouting": (r) => ({
    kind: "message",
    text: `Network canvas updated (${str(r.routing) ?? "curved"}, grid snap ${r.snapToGrid ? "on" : "off"}).`,
  }),
  "network.moveNodes": (r) => ({
    kind: "message",
    text: `Updated positions for ${plural(num(r.moved) ?? 0, "network card")}.`,
  }),
  "network.autoArrange": (r) => ({
    kind: "message",
    text: `Auto-arranged ${plural(num(r.arranged) ?? 0, "network card")} (${str(r.preset) ?? "pdm"}).`,
  }),
  "network.addFlowEdge": () => ({
    kind: "message",
    text: "Added flow connector on Network canvas.",
  }),
  "network.updateFlowEdge": () => ({
    kind: "message",
    text: "Updated flow connector on Network canvas.",
  }),
  "network.removeFlowEdge": () => ({
    kind: "message",
    text: "Removed flow connector from Network canvas.",
  }),
  "network.setNodeColor": (r) => ({
    kind: "message",
    text: r.color
      ? `Updated color on ${plural(num(r.updated) ?? 0, "network card")}.`
      : `Reset color on ${plural(num(r.updated) ?? 0, "network card")}.`,
  }),
  "network.setNodeShape": (r) => ({
    kind: "message",
    text: r.shape
      ? `Set network card shape to ${str(r.shape) ?? "rect"}.`
      : "Reset network card shape to default.",
  }),
  "network.setEdgeDefaults": () => ({
    kind: "message",
    text: "Updated default Network connector arrow, dash, and routing style.",
  }),
  "network.styleScheduleEdge": (r) => ({
    kind: "message",
    text: r.style ? "Updated schedule connector styling on Network canvas." : "Cleared schedule connector style override.",
  }),
  "interop.importRedlineMarkups": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.imported) ?? 0, "Redline markup")} into "${str(r.sheetName) ?? "sheet"}".`,
  }),
  "interop.importRedlineTakeoff": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.imported) ?? 0, "Redline takeoff item")}.`,
  }),
  "interop.importDraftPublishList": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.imported) ?? 0, "Draft sheet")} from "${str(r.listName) ?? "publish list"}".`,
  }),
  "interop.importDraftSubmittalZip": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.imported) ?? 0, "Draft submittal sheet")} from "${str(r.projectName) || "submittal package"}".`,
  }),
  "interop.exportSubmittalPackageZip": (r) => ({
    kind: "message",
    text: `Built review ZIP "${str(r.fileName) ?? "submittal-package.zip"}" (${plural(num(r.entryCount) ?? 0, "file")}, ${plural(num(r.sheetCount) ?? 0, "sheet")}).`,
  }),
  "interop.importAmspec": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.submittalsImported) ?? 0, "spec submittal")} and ${plural(num(r.materialsAdded) ?? 0, "material")} from "${str(r.projectName) || ".amspec"}".`,
  }),
  "interop.importRecordBundle": (r) => ({
    kind: "message",
    text: `Imported Record bundle "${str(r.projectName) || "job"}": ${plural(num(r.hoursUpdatedRows) ?? 0, "hour row")}, ${plural((num(r.documentsLinked) ?? 0) + (num(r.documentsUpdated) ?? 0), "document link")}, ${plural(num(r.delaysQueued) ?? 0, "delay")}, ${plural(num(r.costCodesMatched) ?? 0, "cost code")}.`,
  }),
  "interop.updateRecordDelayStatus": (r) => ({
    kind: "message",
    text: `Marked Record delay ${str(r.recordId) ?? ""} as ${str(r.status) ?? "reviewed"}.`,
  }),
  "interop.exportRecordMilestones": (r) => ({
    kind: "message",
    text: `Prepared ${plural(num(r.milestoneCount) ?? 0, "milestone")} for Record preview.`,
  }),
  "interop.exportDraftPublishList": (r) => ({
    kind: "message",
    text: `Built Draft publish list (${plural(num(r.count) ?? 0, "sheet")}).`,
  }),
  "interop.exportRecordTimeCsv": (r) =>
    typeof r.csv === "string"
      ? {
          kind: "files",
          files: [
            {
              filename: str(r.filename) ?? "timesheet.csv",
              mime: "text/csv;charset=utf-8",
              artifact: "csv",
              text: r.csv,
            },
          ],
          text: `Prepared timesheet CSV (${num(r.rows) ?? 0} rows).`,
        }
      : { kind: "message", text: "Exported timesheet CSV." },
  "row.bulkEdit": (r) => ({
    kind: "message",
    text: `Bulk edited ${num(r.updatedRows) ?? 0} row(s): ${Array.isArray(r.fields) ? r.fields.join(", ") : "updated"}.`,
  }),
  "project.listPresets": (r) => ({
    kind: "message",
    text: `Listed ${plural(Array.isArray(r.presets) ? r.presets.length : 0, "project preset")}.`,
  }),
  "project.newFromPreset": (r) => ({
    kind: "message",
    text: str(r.created)
      ? `Created "${str(r.created)}" (${plural(num(r.sheets) ?? 1, "sheet")}, ${str(r.view) ?? "grid"} view).`
      : "Created project from preset.",
  }),
  "calendar.showPerson": (r) =>
    typeof r.showing === "string"
      ? {
          kind: "message",
          text:
            r.showing === "everyone"
              ? "The Calendar shows everyone's tasks."
              : `The Calendar shows ${r.showing === "tasks nobody is assigned to" ? r.showing : `${r.showing}'s tasks`}.`,
        }
      : null,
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
  "column.setDateFormat": (r) => ({
    kind: "message",
    text: r.format === null ? "Column date format reset to global default." : "Column date format updated.",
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
  "project.addSovSheet": (r) => ({
    kind: "message",
    text: `Added ${r.direction === "incoming" ? "Subcontract Claim In" : "Owner Claim Out"} SOV sheet "${str(r.name) ?? "Schedule of Values"}".`,
  }),
  "project.addKanbanSheet": (r) => ({
    kind: "message",
    text: `Added Kanban board sheet "${str(r.name) ?? "Kanban Board"}" (no dates).`,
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
  "project.cloneSheetStructure": (r) => ({
    kind: "message",
    text: `Cloned structure of sheet as "${str(r.name) ?? "Sheet"}" (blank dates).`,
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
  "project.syncConventions": (r) => {
    const n = num(r.syncedSheets) ?? 0;
    return {
      kind: "message",
      text: n === 0
        ? str(r.note) ?? "No sibling sheets needed convention alignment."
        : `Aligned schedule calendar, data date, and rules across ${plural(n, "sibling sheet")}.`,
    };
  },
  "project.takeBaseline": (r) => {
    const count = num(r.sheetCount) ?? 0;
    const name = str(r.name) ?? "Project baseline";
    return {
      kind: "message",
      text: `Took project baseline "${name}" across ${plural(count, "scheduled sheet")}.`,
    };
  },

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
  // A person's own calendar. ⚠ The finish is the number somebody wanted: leave MOVES the tasks
  // they drive, so the sentence says where the programme now ends, or that it did not move.
  "resource.calendar": () => ({ kind: "panel", panel: "resources" }),
  "resource.setCalendar": (r) => ({ kind: "message", text: `${calendarWho(r)} calendar updated.${finishNote(r)}` }),
  "resource.addLeave": (r) => {
    const n = typeof r.added === "number" ? r.added : 0;
    return { kind: "message", text: `Added ${n} day${n === 1 ? "" : "s"} to ${calendarWho(r)} calendar.${finishNote(r)}` };
  },
  "resource.removeLeave": (r) => {
    const n = typeof r.removed === "number" ? r.removed : 0;
    return {
      kind: "message",
      text: n === 0 ? "Nothing was recorded on those dates." : `Removed ${n} day${n === 1 ? "" : "s"} from ${calendarWho(r)} calendar.`,
    };
  },
  // Recurring tasks — the pattern in words, and what happened to the occurrences.
  "recurrence.preview": (r) => {
    const dates = Array.isArray(r.dates) ? r.dates.length : 0;
    return { kind: "message", text: `${str(r.description) ?? "That pattern"} — ${dates} occurrence${dates === 1 ? "" : "s"}.` };
  },
  "recurrence.create": (r) => {
    const n = typeof r.created === "number" ? r.created : 0;
    return { kind: "message", text: `Inserted "${str(r.name) ?? ""}" with ${n} occurrence${n === 1 ? "" : "s"}: ${str(r.description) ?? ""}.` };
  },
  "recurrence.read": (r) => ({ kind: "message", text: `"${str(r.name) ?? ""}" repeats: ${str(r.description) ?? ""}.` }),
  "recurrence.edit": (r) => {
    const n = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : 0);
    const kept = n("kept");
    const changes = [
      n("moved") ? `${n("moved")} moved` : "",
      n("added") ? `${n("added")} added` : "",
      n("removed") ? `${n("removed")} removed` : "",
    ].filter(Boolean);
    const what = changes.length ? `${changes.join(", ")}.` : "No occurrence moved.";
    const keptNote = kept ? ` ${kept} already started or finished ${kept === 1 ? "was" : "were"} kept as ${kept === 1 ? "it was" : "they were"}.` : "";
    return { kind: "message", text: `"${str(r.name) ?? ""}" now repeats: ${str(r.description) ?? ""}. ${what}${keptNote}` };
  },
  "recurrence.stop": (r) => {
    const n = typeof r.kept === "number" ? r.kept : 0;
    return { kind: "message", text: `"${str(r.name) ?? ""}" no longer repeats; its ${n} occurrence${n === 1 ? "" : "s"} stay as ordinary tasks.` };
  },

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
  "sov.summary": (r) => {
    const sheets = num(r.sheetCount) ?? 0;
    const base = str(r.baseCurrency) ?? "USD";
    if (sheets === 0) {
      return { kind: "message", text: "No Schedule of Values sheets in this project yet." };
    }
    const out = rec(r.outgoing);
    const inc = rec(r.incoming);
    return {
      kind: "message",
      text: `SOV portfolio (${base}): ${plural(sheets, "sheet")}, Owner claim out ${num(out?.totalClaimed) ?? 0}, Subcontract actuals ${num(r.subcontractActualsRecognized) ?? 0}, Net spread ${num(r.netSpread) ?? 0}.`,
      lines: inc && num(inc.sheetCount)
        ? [`Incoming subcontract sum: ${num(inc.revisedContractSum) ?? 0}, certified actuals: ${num(inc.certifiedTotal) ?? 0}`]
        : undefined,
    };
  },
  "sov.configure": (r) =>
    str(r.name)
      ? { kind: "message", text: `Updated Schedule of Values settings for "${str(r.name)}".` }
      : null,
  "sov.proposeFromProgress": (r) => {
    if (r.applied === true) {
      const changes = Array.isArray(r.changes) ? r.changes.length : 0;
      return {
        kind: "message",
        text: `Applied progress-derived claim updates to ${plural(changes, "SOV line")}.`,
      };
    }
    return null;
  },
  "sov.submitApplication": (r) => {
    const app = rec(r.application);
    return app
      ? {
          kind: "message",
          text: `Saved Payment Application #${num(app.number) ?? "?"} (${str(app.periodLabel) ?? "period"}) as ${str(app.status) ?? "submitted"}.`,
        }
      : null;
  },
  "sov.certifyApplication": (r) => {
    const app = rec(r.application);
    const totals = rec(app?.totals);
    return app
      ? {
          kind: "message",
          text: `Application #${num(app.number) ?? "?"} marked ${str(app.status) ?? "certified"}: certified ${num(totals?.certifiedTotal) ?? 0}, payment due ${num(totals?.currentPaymentDue) ?? 0}${r.advanced === true ? " (advanced to next period)" : ""}.`,
        }
      : null;
  },
  "sov.releaseRetention": (r) => {
    const step = rec(r.step);
    return step
      ? {
          kind: "message",
          text: `Released "${str(step.label) ?? "retention"}" (${Math.round((num(r.releasedFraction) ?? 0) * 100)}% total released; +${num(r.releasedAmount) ?? 0} ${str(r.currency) ?? ""}).`,
        }
      : null;
  },
  "sov.export": (r) => {
    const artifact = str(r.artifact);
    if (
      typeof r.filename === "string" &&
      typeof r.mime === "string" &&
      (artifact === "csv" || artifact === "xlsx" || artifact === "json" || artifact === "pdf") &&
      (typeof r.text === "string" || typeof r.base64 === "string")
    ) {
      return {
        kind: "files",
        files: [
          {
            filename: r.filename,
            mime: r.mime,
            artifact,
            ...(typeof r.text === "string" ? { text: r.text } : {}),
            ...(typeof r.base64 === "string" ? { base64: r.base64 } : {}),
          },
        ],
      };
    }
    return null;
  },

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
  "work.openMyWork": () => ({ kind: "quiet" }),
  "work.myWork": (r) => {
    const sum = rec(r.summary);
    const total = num(sum?.total) ?? 0;
    const overdue = num(sum?.overdue) ?? 0;
    const dueWeek = num(sum?.dueThisWeek) ?? 0;
    const sheets = num(r.sheetCount) ?? 1;
    return {
      kind: "message",
      text: `My Work (${str(r.person) ?? "all people"} across ${plural(sheets, "sheet")}): ${plural(total, "open item")} (${overdue} overdue, ${dueWeek} due this week).`,
    };
  },
  "work.updateItem": (r) => ({
    kind: "message",
    text:
      r.markComplete === true
        ? `Marked item complete on "${str(r.sheetName) ?? "sheet"}".`
        : `Updated item on "${str(r.sheetName) ?? "sheet"}" (${plural(num(r.updated) ?? 1, "field")}).`,
  }),
  "schedule.forensicAsPlannedVsAsBuilt": (r) => {
    const sum = rec(r.summary);
    return {
      kind: "message",
      text: `As-Planned vs. As-Built: ${num(sum?.projectVarianceWorkingDays) ?? 0} working days finish variance (${plural(num(sum?.delayedCount) ?? 0, "delayed task")}).`,
    };
  },
  "schedule.forensicTia": (r) => ({
    kind: "message",
    text: `Time Impact Analysis: ${num(r.totalImpactWorkingDays) ?? 0} working days total finish impact (post-impact ${str(r.finalPostImpactFinish) ?? "?"}).`,
  }),
  "schedule.forensicCollapsedAsBuilt": (r) => ({
    kind: "message",
    text: `Collapsed As-Built: ${num(r.recoveredWorkingDays) ?? 0} recoverable working days (but-for finish ${str(r.butForFinish) ?? "?"}).`,
  }),
  "schedule.exportForensicDelay": (r) => ({
    kind: "message",
    text: `Prepared forensic delay ${str(r.format) ?? "markdown"} report.`,
  }),
  "resource.exportLoadCsv": (r) =>
    str(r.csv)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "resource-load")}-resource-load.csv`, mime: "text/csv;charset=utf-8", artifact: "csv", text: str(r.csv) }] }
      : null,
  "resource.exportLoadXlsx": (r) =>
    str(r.xlsxBase64)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "resource-load")}-resource-load.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", artifact: "xlsx", base64: str(r.xlsxBase64) }] }
      : null,
  "cost.exportSummaryCsv": (r) =>
    str(r.csv)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "cost-summary")}-cost-summary.csv`, mime: "text/csv;charset=utf-8", artifact: "csv", text: str(r.csv) }] }
      : null,
  "baseline.exportVarianceCsv": (r) =>
    str(r.csv)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "baseline")}-variance.csv`, mime: "text/csv;charset=utf-8", artifact: "csv", text: str(r.csv) }] }
      : null,
  "baseline.exportVariancePdf": (r) =>
    str(r.pdfBase64)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "baseline")}-variance.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.pdfBase64) }] }
      : null,
  "cost.exportSummaryXlsx": (r) =>
    str(r.xlsxBase64)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "cost-summary")}-cost-summary.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", artifact: "xlsx", base64: str(r.xlsxBase64) }] }
      : null,
  "resource.duplicate": (r) => ({
    kind: "message",
    text: `Duplicated resource "${str(r.name) ?? "resource"}".`,
  }),
  "resource.exportPoolJson": (r) =>
    str(r.json)
      ? {
          kind: "files",
          files: [{ filename: str(r.filename) ?? "amalgative-resource-pool.json", mime: "application/json", artifact: "json", text: str(r.json) }],
          text: `Prepared JSON export (${num(r.count) ?? 0} resources).`,
        }
      : { kind: "message", text: `Exported ${num(r.count) ?? 0} resources.` },
  "resource.importPoolJson": (r) => ({
    kind: "message",
    text: `Imported ${num(r.imported) ?? 0} resource(s)${(num(r.skipped) ?? 0) > 0 ? ` (${num(r.skipped)} skipped)` : ""}.`,
  }),
  "calendar.exportLibraryJson": (r) =>
    str(r.json)
      ? {
          kind: "files",
          files: [{ filename: str(r.filename) ?? "amalgative-calendars.json", mime: "application/json", artifact: "json", text: str(r.json) }],
          text: `Prepared JSON export (${num(r.count) ?? 0} calendars).`,
        }
      : { kind: "message", text: `Exported ${num(r.count) ?? 0} calendars.` },
  "calendar.importLibraryJson": (r) => ({
    kind: "message",
    text: `Imported ${num(r.imported) ?? 0} calendar(s)${(num(r.skipped) ?? 0) > 0 ? ` (${num(r.skipped)} skipped)` : ""}.`,
  }),
};
