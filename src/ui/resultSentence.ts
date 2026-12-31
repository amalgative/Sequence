/**
 * What a person sees when a menu item or command finishes — instead of raw JSON.
 *
 * ## ⛔⛔ WHY THIS EXISTS — MEASURED 2026-09-23
 *
 * Every menu click routes its result into `ActionResult`, and anything no specific
 * renderer claimed fell through to `JSON.stringify`. Driven through the real menu,
 * item by item on a fresh worked example: **100 of 137 enabled menu items showed a
 * person raw JSON** — `File ▸ Save`, `Schedule ▸ Recalculate`, `Edit ▸ Delete row`,
 * the quality check, every rail panel opened from the View menu. Actions returning
 * `null` (Undo, Redo, New, Indent…) printed the literal text `null`.
 *
 * ⚠ It was a DELIBERATE stopgap, and its reason was sound when written: *"until §12's
 * report surfaces exist, honest JSON beats a silent no-op."* Those surfaces exist now.
 *
 * ## ▶ THE DESIGN: ACTIONS STAY AS THEY ARE; THIS DESCRIBES THEM FOR A PERSON
 *
 * An action returns DATA, because an agent reads it. Adding a sentence to every
 * return would change the contract agents parse and churn every test that
 * `deepEqual`s a result. So the sentence lives HERE, keyed by action name, reading
 * the fields the action already returns. The guard (`resultSentence.test.ts`) is
 * what stops this table drifting from those fields.
 *
 * ⚠⚠ **A sentence here states only what the result says.** If a field is not in the
 * result, the sentence does not claim it — the same rule `fidelity.ts` learned from
 * "2 could not be read" sending a scheduler hunting for rows that had all landed.
 */

import { formatBytes } from "../engine/backupRetention";
import { countSentence, replaceSentence } from "../model/findReplace";
import {
  PANEL_IDS,
  KIND_WORD,
  cleaned,
  leaf,
  nothingDone,
  num,
  plural,
  rec,
  str,
  type Described,
  type Rule,
} from "./resultSentences/helpers";
import { SCHEDULE_COST_RULES } from "./resultSentences/scheduleCost";
import { VIEWS_REPORTS_RULES } from "./resultSentences/viewsReports";

export { fileStem, forPeople, type Described, type FileToSave } from "./resultSentences/helpers";

/**
 * Shell, workspace, file, collab, automation, search, backup, history, permission,
 * publish, settings, keybinding, and notification rules.
 */
const SHELL_WORKSPACE_RULES: Record<string, Rule> = {
  /* ---- things that open somewhere else ------------------------------------ */
  // ⚠ The MENU raises a dialog for these three (`MenuBar`'s HELP_DIALOG) and the
  // JSON panel used to open UNDERNEATH it. The dialog is the rendering.
  "help.about": () => ({ kind: "quiet" }),
  "help.eula": () => ({ kind: "quiet" }),
  "help.acknowledgements": () => ({ kind: "quiet" }),
  "file.open": () => ({ kind: "quiet" }), // the file is on screen, or the chooser was cancelled
  "file.openRecent": () => ({ kind: "quiet" }),
  "file.close": () => ({ kind: "quiet" }), // returning to the start screen is the visible outcome
  "moodboard.reorderZ": (r) => ({
    kind: "message",
    text: `Reordered ${plural(num(r.reordered) ?? 0, "item")} (${str(r.direction) ?? "front"}).`,
  }),
  "settings.open": () => ({ kind: "panel", panel: "settings" }),
  "window.newWindow": (r) =>
    r.opened ? { kind: "message", text: "Opened a new window." } : { kind: "quiet" },

  /* ---- §11 automation ---------------------------------------------------- */
  "automation.list": () => ({ kind: "panel", panel: "automation" }),
  "automation.history": () => ({ kind: "panel", panel: "automation" }),
  "automation.pending": () => ({ kind: "panel", panel: "automation" }),
  "automation.describe": (r) => {
    const out = Array.isArray(r.unavailableActions) ? (r.unavailableActions as { label: string; reason: string }[]) : [];
    return { kind: "message", text: `Rules can use ${plural(Array.isArray(r.triggers) ? r.triggers.length : 0, "trigger")} and ${plural(Array.isArray(r.actions) ? r.actions.length : 0, "action")}. Not available here:`, lines: out.map((x) => `${x.label} — ${x.reason}`) };
  },
  "automation.save": (r) => (str(r.saved) ? { kind: "message", text: `${r.created ? "Created" : "Saved"} the rule “${str(r.name)}”.`, lines: str(r.sentence) ? [str(r.sentence)!] : [] } : null),
  "automation.enable": (r) => (str(r.name) ? { kind: "message", text: `“${str(r.name)}” is ${r.enabled ? "on" : "off"}.` } : null),
  "automation.reorder": (r) => (Array.isArray(r.order) ? { kind: "message", text: "The rules now run in this order:", lines: (r.order as string[]).map((n, i) => `${i + 1}. ${n}`) } : null),
  "automation.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the rule “${str(r.name)}”. Its history is kept; undo brings it back.` } : null),
  "automation.run": (r) => {
    if (!str(r.name)) return null;
    const effects = Array.isArray(r.effects) ? (r.effects as string[]) : [];
    const problems = Array.isArray(r.problems) ? (r.problems as string[]) : [];
    const said = r.outcome === "paused" ? `would act on ${plural(num(r.rows) ?? 0, "row")}, so it is waiting for you to say yes` : `ran on ${plural(num(r.rows) ?? 0, "row")} and changed ${plural(num(r.changes) ?? 0, "value")}`;
    return { kind: "message", text: `“${str(r.name)}” ${said}. Undo takes the whole run back.`, lines: [...effects, ...problems.map((p) => `⚠ ${p}`)] };
  },
  "automation.answer": (r) => (typeof r.ran === "boolean" ? { kind: "message", text: r.ran ? "The paused run went ahead." : "The paused run was declined; its history says so." } : null),
  "automation.dryRun": (r) =>
    str(r.note)
      ? {
          kind: "message",
          text: `${str(r.ruleName) ?? "Rule"} dry-run: ${str(r.note)}`,
        }
      : null,
  "automation.catchUp": (r) => {
    const ran = Array.isArray(r.ran) ? (r.ran as string[]) : [];
    const skipped = Array.isArray(r.skipped) ? (r.skipped as string[]) : [];
    return { kind: "message", text: `Ran ${plural(ran.length, "rule")}, skipped ${skipped.length}.`, lines: [...ran.map((n) => `Ran ${n}`), ...skipped.map((n) => `Skipped ${n}`)] };
  },
  "automation.checkDue": (r) => {
    const runs = Array.isArray(r.runs) ? (r.runs as { rule: string; outcome: string; cause: string }[]) : [];
    return runs.length ? { kind: "message", text: `${plural(runs.length, "rule")} came due.`, lines: runs.map((x) => `${x.rule} — ${x.outcome}: ${x.cause}`) } : { kind: "message", text: "Nothing has come due since the last check." };
  },
  "automation.listRequests": (r) => ({
    kind: "message",
    text: `${plural(num(r.pendingCount) ?? 0, "pending request")} (${num(r.total) ?? 0} total).`,
  }),
  "automation.createRequest": (r) => {
    const req = rec(r.request);
    return {
      kind: "message",
      text: `Created ${str(req?.kind) === "approval" ? "approval" : "update"} request “${str(req?.title) ?? str(req?.rowLabel) ?? "Request"}”.`,
    };
  },
  "automate.updateRequest": (r) => {
    if (str(r.opened)) return { kind: "quiet" };
    const req = rec(r.request);
    return {
      kind: "message",
      text: `Sent update request for “${str(req?.rowLabel) ?? "row"}”.`,
    };
  },
  "automate.approval": (r) => {
    if (str(r.opened)) return { kind: "quiet" };
    const req = rec(r.request);
    return {
      kind: "message",
      text: `Sent approval request for “${str(req?.rowLabel) ?? "row"}”.`,
    };
  },
  "automation.respondUpdate": (r) => {
    const cols = Array.isArray(r.updatedColumns) ? (r.updatedColumns as string[]) : [];
    return cols.length ? { kind: "message", text: `Updated ${cols.join(", ")} from the update request.` } : { kind: "message", text: "Update request recorded." };
  },
  "automation.respondApproval": (r) => {
    const status = str(r.status) ?? "recorded";
    return { kind: "message", text: `Approval response recorded (${status}).` };
  },
  /* ---- §16 cross-app interoperability ------------------------------------ */
  "interop.setTimeFeedMode": (r) => ({
    kind: "message",
    text: `Approved hours feed mode set to ${str(r.mode) ?? "suggest"}.`,
  }),
  "interop.importRecordTime": (r) => {
    if (r.applied) {
      return { kind: "message", text: `Applied approved hours to ${plural(num(r.updatedRows) ?? 0, "row")}.` };
    }
    const diffs = Array.isArray(r.diffs) ? r.diffs.length : 0;
    return { kind: "message", text: `Previewed ${plural(diffs, "row update")} from approved hours (${str(r.mode) ?? "suggest"} mode).` };
  },
  "interop.importChangeFragnet": (r) => ({
    kind: "message",
    text: `Modeled change ${str(r.changeId) ?? ""} in scenario “${str(r.scenarioName) ?? ""}”.`,
  }),
  "interop.exportSovHandoff": (r) =>
    str(r.text)
      ? {
          kind: "message",
          text: `Prepared SOV handoff for application #${num(r.applicationNumber) ?? 1} (${str(r.status) ?? "draft"}, ${plural(num(r.lineCount) ?? 0, "line")}).`,
        }
      : null,
  "interop.linkDocument": () => ({
    kind: "message",
    text: "Linked document to row.",
  }),
  "interop.updateDocumentLink": (r) => ({
    kind: "message",
    text: `Updated linked document${rec(r.link)?.title ? ` “${str(rec(r.link)!.title)}”` : ""}.`,
  }),
  "interop.unlinkDocument": (r) => ({
    kind: "message",
    text: `Removed linked document${str(r.title) ? ` “${str(r.title)}”` : ""}. Undo brings it back.`,
  }),
  "interop.checkLinks": (r) => ({
    kind: "message",
    text: `Checked links: ${plural(num(r.buildBindingsTotal) ?? 0, "quantity binding")} (${num(r.buildBindingsStale) ?? 0} out of date), ${plural(num(r.documentLinksTotal) ?? 0, "document link")} (${num(r.documentAtRiskCount) ?? 0} at risk, ${num(r.documentLateCount) ?? 0} late).`,
  }),
  "interop.exportSubmittalIndex": (r) => ({
    kind: "message",
    text: `Exported Submittal Package Index (${plural(num(r.count) ?? 0, "deliverable")}${str(r.filename) ? ` · ${str(r.filename)}` : ""}).`,
  }),
  "interop.refreshDocumentRevision": (r) => ({
    kind: "message",
    text: `Refreshed revision to ${str(r.newRevision) ?? "latest"} (${str(r.newName) ?? "document"}).`,
  }),
  "interop.exportTransmittalPdf": (r) => ({
    kind: "message",
    text: `Exported Transmittal ${str(r.transmittalNo) ?? "T-001"} (${plural(num(r.count) ?? 0, "item")}${str(r.filename) ? ` · ${str(r.filename)}` : ""}).`,
  }),
  "interop.modelRecordDelay": (r) => {
    const scenario = str(r.scenarioName) ?? "scenario";
    const days = num(r.addedDays);
    const delta = num(rec(r.impact)?.deltaDays);
    const parts: string[] = [];
    if (days !== undefined) parts.push(`${days}d`);
    if (delta !== undefined) parts.push(`Δ ${delta > 0 ? `+${delta}` : delta}d`);
    return {
      kind: "message",
      text: `Modeled Record delay in sandboxed scenario “${scenario}”${parts.length ? ` (${parts.join(", ")})` : ""}. Live schedule unchanged.`,
    };
  },
  "interop.importBcf3Json": (r) => {
    const imp = num(r.imported) ?? 0;
    const upd = num(r.updated) ?? 0;
    const proj = str(r.project) ?? "BCF 3.0";
    const board = r.target === "moodboard" ? " and pinned to Design Board" : "";
    return {
      kind: "message",
      text: `Imported ${proj}: ${plural(imp, "new topic")}, ${plural(upd, "updated")}${board}.`,
    };
  },
  "interop.importRedline5dSov": (r) => {
    const imp = num(r.imported) ?? 0;
    const upd = num(r.updated) ?? 0;
    const name = str(r.sheetName) ?? str(r.projectTitle) ?? "Schedule of Values";
    return {
      kind: "message",
      text: `Imported Redline 5D SOV into “${name}”: ${plural(imp, "new line")}, ${plural(upd, "updated")}.`,
    };
  },
  "sheet.readSnapshot": (r) => ({
    kind: "message",
    text: `Read snapshot of “${str(r.title) ?? str(r.sheetId) ?? "sheet"}” (${plural(Array.isArray(r.rows) ? r.rows.length : 0, "row")}).`,
  }),
  "sheet.writeCell": (r) => ({
    kind: "message",
    text: `Updated cell on sheet ${str(r.sheetId) ?? ""}.`.trim(),
  }),
  "sheet.addRow": (r) => ({
    kind: "message",
    text: `Appended row ${str(r.rowId) ?? ""} (${plural(num(r.mapped) ?? 0, "mapped field")}).`,
  }),
  "interop.importRecordJobPacketZip": (r) => {
    const imp = num(r.imported) ?? 0;
    const upd = num(r.updated) ?? 0;
    const job = str(r.jobLabel) ?? str(r.jobId) ?? "Record job packet";
    return {
      kind: "message",
      text: `Imported Record job packet “${job}”: ${plural(imp, "new document")}, ${plural(upd, "updated")}.`,
    };
  },
  "schedule.publishCalendarFeed": (r) =>
    r.mode === "feed"
      ? {
          kind: "message",
          text: `Published calendar feed (${plural(num(r.events) ?? 0, "event")}): ${str(r.webcalUrl) ?? str(r.url) ?? ""}`,
          lines: [str(r.webcalUrl) ? `webcal: ${str(r.webcalUrl)}` : "", str(r.url) ? `HTTPS: ${str(r.url)}` : ""].filter(Boolean),
        }
      : {
          kind: "message",
          text: `Prepared local enhanced ICS feed (${plural(num(r.events) ?? 0, "event")}).${str(r.serverError) ? ` Server upload failed: ${str(r.serverError)}` : str(r.note) ? ` Server upload skipped: ${str(r.note)}` : ""}`,
        },
  /* ---- §2.4 / §18.4 column sets ------------------------------------------ */
  "columnSet.list": (r) => ({
    kind: "message",
    text: `${plural(Array.isArray(r.sets) ? r.sets.length : 0, "saved column set")} in this workspace.`,
  }),
  "columnSet.save": (r) =>
    str(r.saved)
      ? {
          kind: "message",
          text: `${r.replaced ? "Updated" : "Saved"} column set “${str(r.name)}” (${plural(num(r.columns) ?? 0, "column")}).`,
        }
      : null,
  "columnSet.apply": (r) => {
    const added = Array.isArray(r.added) ? (r.added as string[]) : [];
    const conflicts = Array.isArray(r.conflicts) ? (r.conflicts as { name: string }[]) : [];
    const extra = conflicts.length ? ` (${conflicts.length} type conflict${conflicts.length === 1 ? "" : "s"} skipped)` : "";
    return {
      kind: "message",
      text: added.length
        ? `Added ${plural(added.length, "column")} from “${str(r.name)}”: ${added.join(", ")}${extra}.`
        : `All columns from “${str(r.name)}” are already present${extra}.`,
    };
  },
  "columnSet.delete": (r) =>
    str(r.deleted) ? { kind: "message", text: `Deleted column set “${str(r.name)}”.` } : null,

  /* ---- find and replace ----------------------------------------------------- */
  "edit.findReplace": () => ({ kind: "quiet" }), // the dialog is on screen
  // Copy formatting: the armed notice is on screen. Only a row with nothing of its own is worth a line —
  // pasting it CLEARS, and that should not be a surprise.
  "format.copy": (r) => (str(r.note) ? { kind: "notice", text: str(r.note)! } : { kind: "quiet" }),
  "format.paste": (r) => {
    const painted = num(r.painted) ?? 0;
    const locked = num(r.locked) ?? 0;
    const head = painted ? `Formatting applied to ${plural(painted, "row")}.` : "Already formatted like that.";
    return { kind: "notice", text: `${head}${locked ? ` ${plural(locked, "locked row")} left alone.` : ""}` };
  },
  "format.stop": nothingDone,
  "edit.replace": (r) => {
    if (typeof r.matches !== "number") return null;
    const outcome = {
      matches: r.matches,
      replaced: num(r.dryRun === true ? r.wouldReplace : r.replaced) ?? 0,
      replacedRows: num(r.dryRun === true ? r.wouldReplaceRows : r.replacedRows) ?? 0,
      lockedRows: num(r.lockedRows) ?? 0,
      refused: Array.isArray(r.refused) ? (r.refused as { column: string; count: number }[]) : [],
      formulas: num(r.formulas) ?? 0,
      unchanged: num(r.unchanged) ?? 0,
    };
    if (r.dryRun === true) {
      const would = replaceSentence(outcome).replace(/^Replaced /, "Would replace ");
      return { kind: "message", text: `${countSentence({ matches: outcome.matches, rows: num(r.rows) ?? 0 })}.${outcome.matches ? ` ${would}` : ""}` };
    }
    return { kind: "message", text: `${replaceSentence(outcome)}${outcome.replaced ? " Undo puts every one back." : ""}` };
  },

  /* ---- §19 search and backups --------------------------------------------- */
  "search.open": () => ({ kind: "quiet" }), // the search box is on screen
  "search.run": (r) => {
    const results = Array.isArray(r.results) ? (r.results as { title: string; where: string; snippet: string }[]) : [];
    const total = num(r.total) ?? 0;
    const facets = rec(r.facets) ?? {};
    const counts = Object.entries(facets).filter(([, n]) => typeof n === "number" && n > 0).map(([k, n]) => `${n} ${KIND_WORD[k] ?? k}`);
    return {
      kind: "message",
      text: total ? `${plural(total, "match", "matches")} for “${str(r.query)}”${counts.length ? ` — ${counts.join(", ")}` : ""}.` : `Nothing matches “${str(r.query)}”.`,
      lines: [...results.slice(0, 12).map((h) => `${h.title} — ${h.where}: ${h.snippet}`), ...(num(r.more) ? [`…and ${num(r.more)} more.`] : []), ...(str(r.notSearched) ? [str(r.notSearched)!] : [])],
    };
  },
  "search.jump": (r) =>
    r.hiddenByFilter === true
      ? { kind: "message", text: `Selected row ${num(r.row) ?? ""}, but the filter or the search box is hiding it. Data ▸ Clear all filters shows it.` }
      : { kind: "quiet" },
  "search.save": (r) => (str(r.saved) ? { kind: "message", text: `${r.created ? "Saved" : "Updated"} the search “${str(r.name)}”. It is kept with this schedule.` } : null),
  "search.deleteSaved": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the saved search “${str(r.name)}”. Undo brings it back.` } : null),
  "search.list": (r) => {
    const saved = Array.isArray(r.saved) ? (r.saved as { name: string; query: string }[]) : [];
    const recent = Array.isArray(r.recent) ? (r.recent as { query: string }[]) : [];
    return saved.length || recent.length
      ? { kind: "message", text: `${plural(saved.length, "saved search", "saved searches")}, ${plural(recent.length, "recent one")}.`, lines: [...saved.map((x) => `Saved: ${x.name} — “${x.query}”`), ...recent.map((x) => `Recent: “${x.query}”`)] }
      : { kind: "message", text: "No saved or recent searches yet. Edit ▸ Search everything… finds anything in this schedule." };
  },
  "search.clearRecent": (r) => ({ kind: "message", text: `Forgot ${plural(num(r.cleared) ?? 0, "recent search", "recent searches")}.` }),
  "backup.list": (r) => {
    const list = Array.isArray(r.backups) ? (r.backups as { when: string; size: number; rows: number | null; name: string | null }[]) : [];
    const off = r.enabled === false ? " Automatic backups are off (Settings ▸ General)." : "";
    return list.length
      ? { kind: "message", text: `${plural(list.length, "backup")} in ${str(r.where) ?? "storage"}.${off}`, lines: list.map((b) => `${b.when} — ${b.name ?? "?"}, ${b.rows === null ? "unreadable" : plural(b.rows, "row")}, ${formatBytes(b.size)}`) }
      : { kind: "message", text: `No backups of this schedule yet. One is taken each time it is saved.${off}` };
  },
  "backup.restore": (r) =>
    str(r.restored)
      ? { kind: "message", text: `Opened the backup from ${str(r.when)} as a new, unsaved schedule “${str(r.name)}” (${plural(num(r.rows) ?? 0, "row")}). Save it to keep it — the original file is untouched.` }
      : null,
  "backup.now": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [{ filename: str(r.filename) ?? "schedule-backup.amsq", mime: "application/vnd.sqlite3", artifact: "amsq", base64: str(r.base64) }],
          note: `Backed up “${str(r.name)}” (${plural(num(r.rows) ?? 0, "row")}) to ${str(r.where)}. Save a copy anywhere you like.`,
        }
      : null,

  "file.save": (r) => (str(r.path) && r.dirty !== true ? { kind: "message", text: `Saved ${leaf(str(r.path)!)}.` } : { kind: "quiet" }),
  "file.saveAs": (r) => (str(r.path) && r.dirty !== true ? { kind: "message", text: `Saved as ${leaf(str(r.path)!)}.` } : { kind: "quiet" }),
  "file.listRecent": (r) =>
    Array.isArray(r.recent) && r.recent.length === 0
      ? { kind: "message", text: "Nothing has been opened yet." }
      : { kind: "quiet" },
  // §18.4's schedule templates. Creating one puts the schedule on screen, which is its own feedback.
  "file.newFromTemplate": () => ({ kind: "quiet" }),
  "file.openDemo": () => ({ kind: "quiet" }), // the worked example is on screen
  "file.openImportWizard": () => ({ kind: "quiet" }),
  "file.previewImport": () => ({ kind: "quiet" }),
  "view.presentDeck": () => ({ kind: "quiet" }),
  "view.exportPresentationDeck": (r) => ({
    kind: "message",
    text: `Exported presentation deck${str(r.filename) ? ` (${str(r.filename)})` : ""}.`,
  }),
  "view.exportClientHandout": (r) => ({
    kind: "message",
    text: `Exported interactive client handout${str(r.filename) ? ` (${str(r.filename)})` : ""}.`,
  }),
  "moodboard.setExportHeader": () => ({
    kind: "message",
    text: "Updated Design Board export cover header.",
  }),
  "moodboard.alignSwatches": (r) => ({
    kind: "message",
    text: `Aligned ${plural(num(r.count) ?? 0, "swatch")} (${str(r.mode) ?? "align"}).`,
  }),
  "moodboard.importClientFeedback": (r) => {
    const parts = [
      plural(num(r.updated) ?? 0, "card stamp"),
      plural(num(r.commented) ?? 0, "review note"),
    ];
    const pins = num(r.pinsAdded) ?? 0;
    const votes = num(r.votesRecorded) ?? 0;
    if (pins > 0) parts.push(plural(pins, "pin"));
    if (votes > 0) parts.push(plural(votes, "vote"));
    return {
      kind: "message",
      text: `Imported client feedback: ${parts.join(", ")}.`,
    };
  },
  "moodboard.exportMeetingRecap": (r) => ({
    kind: "message",
    text: `Exported meeting recap (${str(r.filename) ?? (r.format === "pdf" ? "recap.pdf" : "recap.md")}).`,
  }),
  "view.toggleTouchMode": (r) => ({
    kind: "message",
    text: r.enabled ? "Touch / iPad Studio Mode enabled." : "Touch / iPad Studio Mode disabled.",
  }),
  "view.openPortfolio": () => ({
    kind: "message",
    text: "Opened Studio Portfolio view.",
  }),
  "portfolio.summarizeCurrent": (r) => ({
    kind: "message",
    text: `Portfolio summary: ${plural(num(r.totalMilestones) ?? 0, "milestone")}, ${num(r.approvalRatePct) ?? 0}% Design Board approved.`,
  }),
  "portfolio.exportPdf": (r) => ({
    kind: "message",
    text: `Exported Studio Portfolio PDF (${str(r.filename) ?? "studio-portfolio.pdf"}).`,
  }),
  "view.openSheetComposer": () => ({
    kind: "message",
    text: "Opened Sheet Composer.",
  }),
  "moodboard.setComposedSheets": (r) => ({
    kind: "message",
    text: `Saved ${plural(num(r.saved) ?? 0, "composed sheet")} to project.`,
  }),
  "sheetComposer.exportPdf": (r) => ({
    kind: "message",
    text: `Exported ${plural(num(r.pageCount) ?? 1, "architectural sheet")} (${str(r.filename) ?? "architectural-sheets.pdf"}).`,
  }),
  "studio.proposePhaseSchedule": (r) => ({
    kind: "message",
    text: r.applied
      ? `Applied SD→DD→CD→CA schedule (${plural(num(r.rowsAdded) ?? 0, "task")}) on “${str(r.sheetName) ?? "Schedule"}”.`
      : `Drafted SD→DD→CD→CA phase schedule proposal (${str(r.estimatedWeeks) ?? 24}w).`,
  }),
  "studio.auditDesignBoard": (r) => ({
    kind: "message",
    text: `Design Board readiness: ${num(r.readinessScore) ?? 0}/100 (${plural(num(r.findingCount) ?? 0, "finding")}).`,
  }),
  "studio.draftPackNarrative": (r) => ({
    kind: "message",
    text: `Drafted cover narrative: ${str(r.headline) ?? "Report Pack Summary"}.`,
  }),
  "moodboard.setPresentationSlides": (r) => ({
    kind: "message",
    text: `Saved ${plural(num(r.saved) ?? 0, "presentation slide")} to project.`,
  }),
  "moodboard.autoKeySpecs": (r) => ({
    kind: "message",
    text: `Keyed ${plural(num(r.keyedCards) ?? 0, "card")} and ${plural(num(r.keyedSwatches) ?? 0, "swatch")}.`,
  }),
  "moodboard.addPin": (r) => ({
    kind: "message",
    text: `Placed callout pin ${str(r.code) ?? ""}.`.trim(),
  }),
  "moodboard.updatePin": () => ({
    kind: "message",
    text: "Updated callout pin.",
  }),
  "moodboard.removePin": () => ({
    kind: "message",
    text: "Removed callout pin.",
  }),
  "moodboard.createScheduleMilestones": (r) => ({
    kind: "message",
    text: `Synced to ${str(r.targetSheet) ?? "Schedule"}: ${plural(num(r.created) ?? 0, "task")} added (${num(r.skipped) ?? 0} already linked).`,
  }),
  "moodboard.flagLongLeadOnSchedule": (r) => ({
    kind: "message",
    text: `Long-lead procurement (${str(r.targetSheet) ?? "Schedule"}): ${plural(num(r.created) ?? 0, "task")} added, ${num(r.updated) ?? 0} updated.`,
  }),
  "moodboard.arrangeSelection": (r) => ({
    kind: "message",
    text: `Arranged ${plural(num(r.arranged) ?? 0, "Design Board item")} into ${num(r.columns) ?? 3} columns.`,
  }),
  "moodboard.groupItems": (r) => ({
    kind: "message",
    text:
      (num(r.count) ?? 0) >= 2
        ? `Grouped ${plural(num(r.count) ?? 0, "Design Board item")}.`
        : "Select at least 2 Design Board items to group.",
  }),
  "moodboard.ungroupItems": (r) => ({
    kind: "message",
    text: `Ungrouped ${plural(num(r.ungrouped) ?? 0, "Design Board item")}.`,
  }),
  "moodboard.fitFrame": (r) => ({
    kind: "message",
    text:
      r.fitted === true
        ? `Fitted section frame around ${plural(num(r.count) ?? 0, "item")}.`
        : "Section frame is empty — place items inside it first.",
  }),
  "moodboard.batchStyleCards": (r) => ({
    kind: "message",
    text: `Updated styling on ${plural(num(r.updated) ?? 0, "card")}.`,
  }),
  "moodboard.duplicateItems": (r) => ({
    kind: "message",
    text: `Duplicated ${plural(num(r.duplicated) ?? 0, "Design Board item")}.`,
  }),
  "moodboard.exportFinishSchedule": (r) => {
    const filename = str(r.filename) ?? "finish-schedule.csv";
    if (r.format === "xlsx" && str(r.xlsxBase64)) {
      return {
        kind: "files",
        files: [
          {
            filename,
            mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            artifact: "xlsx",
            base64: str(r.xlsxBase64),
          },
        ],
      };
    }
    if (typeof r.csv === "string") {
      return {
        kind: "files",
        files: [{ filename, mime: "text/csv", artifact: "csv", text: r.csv }],
      };
    }
    return {
      kind: "message",
      text: `Exported ${plural(num(r.count) ?? 0, "finish schedule item")}.`,
    };
  },
  "studio.getBrandKit": () => ({
    kind: "message",
    text: "Loaded Studio Brand Kit.",
  }),
  "studio.setBrandKit": () => ({
    kind: "message",
    text: "Updated Studio Brand Kit defaults.",
  }),
  "materialLibrary.list": (r) => ({
    kind: "message",
    text: `Found ${plural(num(r.count) ?? 0, "workspace material")}.`,
  }),
  "materialLibrary.save": (r) => ({
    kind: "message",
    text: r.updated === true ? "Updated material in library." : "Saved material to library.",
  }),
  "materialLibrary.delete": (r) => ({
    kind: "message",
    text: r.deleted === true ? "Deleted material from library." : "Material entry not found.",
  }),
  "materialLibrary.dropToBoard": (r) => ({
    kind: "message",
    text: str(r.name) ? `Dropped "${str(r.name)}" onto Design Board.` : "Dropped material onto Design Board.",
  }),
  "moodboard.saveRevision": (r) => ({
    kind: "message",
    text: str(r.name) ? `Saved Design Board revision "${str(r.name)}".` : "Saved Design Board revision.",
  }),
  "moodboard.restoreRevision": (r) => ({
    kind: "message",
    text: r.restored === true ? "Restored Design Board revision." : "Design Board revision not found.",
  }),
  "moodboard.deleteRevision": (r) => ({
    kind: "message",
    text: r.deleted === true ? "Deleted Design Board revision." : "Design Board revision not found.",
  }),
  "moodboard.updateCardTransform": (r) => ({
    kind: "message",
    text: r.updated === true ? "Updated card framing." : "Card not found on Design Board.",
  }),
  "file.forgetRecent": (r) => ({
    kind: "message",
    text: `Removed from recent files${num(r.remaining) !== undefined ? ` — ${num(r.remaining)} left` : ""}.`,
  }),

  "developer.diagnostics": (r) => {
    const count = num(r.count) ?? 0;
    const enabled = r.verboseLogging === true;
    if (r.cleared === true) return { kind: "message", text: `Cleared ${plural(count, "diagnostic entry")}.` };
    if (!enabled && count === 0) {
      return { kind: "message", text: "Verbose logging is off. Enable it in Settings ▸ Advanced ▸ Developer." };
    }
    return {
      kind: "message",
      text: plural(count, "diagnostic entry"),
      lines: Array.isArray(r.entries)
        ? r.entries.slice(-10).map((e) => {
            const x = rec(e);
            return `${str(x?.name) ?? "?"} (${num(x?.durationMs) ?? 0}ms, ${x?.ok === false ? "error" : "ok"})`;
          })
        : undefined,
    };
  },

  "collab.connect": (r) =>
    r.connected === true ? { kind: "message", text: `Connected${str(r.room) ? ` to room ${str(r.room)}` : ""}.` } : null,
  "collab.disconnect": () => ({ kind: "message", text: "Disconnected from the room." }),
  "collab.serverInfo": (r) =>
    str(r.version)
      ? {
          kind: "message",
          text: `Server v${str(r.version)} — Sequence schema ${str(r.serverSchema) ?? "legacy"}, auth ${(rec(r.auth)?.mode as string | undefined) ?? "off"}.`,
        }
      : null,
  "collab.listRooms": (r) =>
    Array.isArray(r.sheets)
      ? {
          kind: "message",
          text: `Found ${plural(r.sheets.length, "room")} on the server.`,
          lines: r.sheets.map((s) => `${String(rec(s)?.roomId ?? "")}`),
        }
      : null,
  "collab.emailStart": () => ({ kind: "message", text: "Verification code sent." }),
  "collab.emailVerify": (r) => ({
    kind: "message",
    text: `Signed in as ${str(r.identity) ?? "user"} (vouched session).`,
  }),
  "collab.logout": () => ({ kind: "message", text: "Signed out of the collaboration server." }),
  "collab.checkSession": (r) => {
    const id = str(rec(r.session)?.identity);
    return { kind: "message", text: id ? `Signed in as ${id}.` : "Vouched session is active." };
  },
  "collab.cloudMe": (r) => {
    const id = str(rec(r.profile)?.identity);
    return { kind: "message", text: id ? `Cloud profile loaded for ${id}.` : "Cloud profile loaded." };
  },
  "collab.cloudProjects": (r) =>
    Array.isArray(r.projects)
      ? {
          kind: "message",
          text: `${plural(r.projects.length, "cloud project")} available.`,
        }
      : null,
  "collab.cloudProjectLinks": (r) =>
    Array.isArray(r.links)
      ? {
          kind: "message",
          text: `${plural(r.links.length, "project link")} loaded.`,
        }
      : null,
  "collab.cloudOrg": (r) => {
    const name = str(rec(r.org)?.name);
    return { kind: "message", text: name ? `Cloud organization loaded: ${name}.` : "Cloud organization loaded." };
  },
  "collab.cloudCreateProject": (r) => {
    const name = str(rec(r.project)?.name);
    return { kind: "message", text: name ? `Created cloud project "${name}".` : "Created cloud project." };
  },
  "collab.cloudBillingCheckout": (r) =>
    str(r.url) ? { kind: "message", text: "Billing checkout URL ready." } : null,
  "collab.cloudBillingPortal": (r) =>
    str(r.url) ? { kind: "message", text: "Billing portal URL ready." } : null,
  "collab.cloudUpdateOrg": (r) => {
    const name = str(rec(r.org)?.name);
    return { kind: "message", text: name ? `Updated cloud organization to "${name}".` : "Updated cloud organization." };
  },
  "collab.cloudDeleteProject": (r) => {
    const id = str(r.projectId);
    return { kind: "message", text: id ? `Deleted cloud project ${id}.` : "Deleted cloud project." };
  },
  "collab.applyConnectUri": (r) =>
    str(r.serverUrl)
      ? {
          kind: "message",
          text: `Configured collaboration server: ${str(r.serverUrl)}${str(r.room) ? ` (room ${str(r.room)})` : ""}.`,
        }
      : null,
  "collab.listSessions": (r) =>
    Array.isArray(r.sessions)
      ? {
          kind: "message",
          text: `${plural(r.sessions.length, "active session")} on the server.`,
          lines: r.sessions.map((s) => {
            const o = rec(s);
            return `${o?.current ? "This session" : "Session"} · ${str(o?.provider) ?? "auth"}`;
          }),
        }
      : null,
  "collab.logoutOthers": (r) =>
    typeof r.revoked === "number"
      ? { kind: "message", text: `Signed out ${plural(r.revoked, "other session")}.` }
      : null,
  "collab.status": (r) => {
    const peers = Array.isArray(r.peers) ? r.peers.length : 0;
    if (str(r.room) && str(r.status)) {
      return { kind: "message", text: `Room ${str(r.room)}: ${str(r.status)}${peers ? ` — ${plural(peers, "other person", "other people")} here` : ""}.` };
    }
    return { kind: "message", text: "Not in a room." };
  },
  // §15.4 — every line a person needs to act on: what is waiting, what was refused and why, what replaced whose.
  "collab.pendingChanges": (r) => {
    const items = (k: string) => (Array.isArray(r[k]) ? r[k].map(rec).filter((x): x is Record<string, unknown> => !!x) : []);
    const changes = items("changes");
    const refused = items("refused");
    const overwritten = items("overwritten");
    const lines = [
      ...changes.map((c) => `Waiting: ${str(c.change) ?? "?"}${str(c.state) === "sent, not yet confirmed" ? " (sent, not yet confirmed)" : ""}`),
      ...refused.map((c) => `Refused: ${str(c.change) ?? "?"} — ${str(c.why) ?? ""}`),
      ...overwritten.map(
        (o) =>
          `${String(o.number)}. ${str(o.where) ?? "?"}: your offline change “${str(o.yours) ?? ""}” replaced “${str(o.theirs) ?? ""}”, written meanwhile by ${str(o.by) ?? "a colleague"}`,
      ),
    ];
    return { kind: "message", text: `${str(r.status) ?? "Not in a room"}.`, lines };
  },
  "collab.retrySend": (r) =>
    r.retrying === true
      ? { kind: "message", text: typeof r.waiting === "number" && r.waiting > 0 ? `Sending ${plural(r.waiting, "change")} now.` : "Reconnecting now." }
      : null,
  "collab.keepTheirs": (r) =>
    Array.isArray(r.restored)
      ? { kind: "message", text: `Put back ${plural(r.restored.length, "colleague's value", "colleagues' values")}.`, lines: r.restored.map(String) }
      : null,
  "collab.keepMine": (r) =>
    typeof r.kept === "number" ? { kind: "message", text: `Kept ${plural(r.kept, "offline change")} of yours.` } : null,
  "collab.dismissRefused": (r) =>
    typeof r.cleared === "number" ? { kind: "message", text: `Cleared ${plural(r.cleared, "refused change")}.` } : null,
  "collab.createRoom": (r) =>
    str(r.room) ? { kind: "message", text: `Created room ${str(r.room)}.`, lines: str(r.note) ? [str(r.note)!] : undefined } : null,
  "collab.setRoom": (r) => (str(r.room) ? { kind: "message", text: `This schedule is now in room ${str(r.room)}.` } : null),

  "app.checkForUpdates": (r) =>
    r.kind === "installing"
      ? { kind: "quiet" } // the update panel opens itself
      : r.kind === "up-to-date"
        ? { kind: "message", text: "Sequence is up to date." }
        : str(r.reason)
          ? { kind: "message", text: str(r.reason)! }
          : null,
  "app.info": (r) => ({
    kind: "message",
    text: `${str(r.product) ?? "Amalgative Sequence"} — the ${r.surface === "desktop" ? "desktop" : "web"} build.`,
  }),

  // The tour is its own rendering. (A refusal — `started: false` with a reason — is said by the generic rule above.)
  "help.tour": () => ({ kind: "quiet" }),
  "help.docs": () => ({ kind: "message", text: "Opened the documentation in your browser." }),
  "help.report": () => ({ kind: "message", text: "Opened a new email to support, with this build's version already filled in." }),
  "help.feature": () => ({ kind: "message", text: "Opened a new email to support for your request, with this build's version already filled in." }),
  "help.github": () => ({ kind: "message", text: "Opened a new GitHub issue in your browser. It will be public — leave out project names, schedules and drawings." }),
  "help.support": (r) => ({
    kind: "message",
    text: `Opened the Ko-fi page.${str(r.grants) ? ` A contribution is a gift — it doesn't unlock anything.` : ""}`,
  }),

  "permission.list": () => ({ kind: "panel", panel: "permissions" }),
  "permission.listViews": () => ({ kind: "panel", panel: "permissions" }),
  "permission.explain": () => ({ kind: "panel", panel: "permissions" }),
  // ⚠⚠ `enforced: false` is the WHOLE story: a role assigned here is not enforced
  // until it reaches the server (invariant 6). Saying only "assigned" would be a
  // security claim the product does not make.
  "permission.assign": (r) => ({
    kind: "message",
    text: `Gave ${str(r.who) ?? "them"} the ${str(r.role) ?? "chosen"} role.${
      r.enforced === false ? " ⚠ Not enforced until it is pushed to the server (Permissions ▸ Push)." : ""
    }`,
  }),
  "permission.revoke": () => ({ kind: "message", text: "Access revoked." }),
  "permission.createView": (r) => ({
    kind: "message",
    text: `Created the dynamic view "${str(r.created) ?? ""}".${str(r.exposes) === "nothing yet" ? " It exposes nothing yet." : ""}`,
  }),
  "permission.deleteView": (r) => ({ kind: "message", text: `Deleted the dynamic view "${str(r.deleted) ?? ""}".` }),
  "permission.updateView": () => ({ kind: "panel", panel: "permissions" }),
  "permission.shareView": (r) => ({
    kind: "message",
    text: `Shared the view${str(r.view) ? ` "${str(r.view)}"` : ""}.`,
    lines: str(r.note) ? [str(r.note)!] : undefined,
  }),
  "permission.push": (r) => ({ kind: "message", text: "Permissions pushed to the server.", lines: str(r.note) ? [str(r.note)!] : undefined }),
  "permission.pull": (r) => ({ kind: "message", text: "Permissions read from the server.", lines: str(r.note) ? [str(r.note)!] : undefined }),

  "notifications.list": () => ({ kind: "panel", panel: "notifications" }),
  "notifications.following": () => ({ kind: "panel", panel: "notifications" }),
  "notifications.open": () => ({ kind: "panel", panel: "notifications" }),
  "notifications.follow": (r) => ({ kind: "message", text: `Following ${str(r.following) ?? "it"}.` }),
  "notifications.read": (r) => ({ kind: "message", text: r.marked === "all" ? "Marked every notification read." : "Marked read." }),
  "notifications.unfollow": () => ({ kind: "message", text: "Stopped following." }),

  "history.points": () => ({ kind: "panel", panel: "history" }),
  "history.recoverable": () => ({ kind: "panel", panel: "history" }),
  "history.export": (r) =>
    str(r.json)
      ? { kind: "files", files: [{ filename: "activity-audit.json", mime: "application/json", artifact: "json", text: str(r.json) }] }
      : str(r.csv)
        ? { kind: "files", files: [{ filename: "activity-log.csv", mime: "text/csv", artifact: "csv", text: str(r.csv) }] }
        : null,
  "history.recoverRow": (r) => ({ kind: "message", text: str(r.note) ?? "Row recovered." }),
  "history.restoreRow": (r) =>
    r.restored === false
      ? { kind: "message", text: str(r.note) ?? "Nothing to restore." }
      : {
          kind: "message",
          text: `Restored the row${str(r.at) ? ` to how it stood at ${str(r.at)}` : ""}${
            num(r.changes) !== undefined ? ` — ${plural(num(r.changes)!, "change")} undone` : ""
          }.`,
        },

  "comment.list": () => ({ kind: "panel", panel: "comments" }),
  "comment.add": () => ({ kind: "message", text: "Comment posted." }),
  "comment.resolve": (r) => ({ kind: "message", text: r.nowResolved === false ? "Thread reopened." : "Thread resolved." }),

  "settings.list": () => ({ kind: "panel", panel: "settings" }),
  "settings.scope": () => ({ kind: "panel", panel: "settings" }),
  "settings.set": () => ({ kind: "message", text: "Setting saved." }),
  "settings.setWorkspace": (r) => ({
    kind: "message",
    text: r.cleared === true ? "Workspace setting cleared." : `Workspace setting saved${r.locked === true ? " and locked" : ""}.`,
  }),

  "keys.list": () => ({ kind: "panel", panel: "settings" }), // General ▸ Shortcuts
  // ⚠ "appliesOn: restart" is the thing a person must know, so it is said.
  "keys.bind": (r) => {
    const b = rec(r.bound);
    return {
      kind: "message",
      text: `Bound ${str(b?.key) ?? "the key"} to ${str(b?.command) ?? "the command"}.${r.appliesOn === "restart" ? " It takes effect after a restart." : ""}${
        // ROADMAP 2.9 — taking a chord is allowed; doing it unknowingly is how a person loses Undo.
        Array.isArray(r.shadows) && r.shadows.length ? ` It now takes the place of ${r.shadows.map(String).join(", ")} where both apply.` : ""
      }`,
    };
  },
  "keys.reset": (r) => ({
    kind: "message",
    text: `${str(r.binding) ? `Put ${str(r.binding)} back as shipped. ` : ""}Cleared ${plural(num(r.cleared) ?? 0, "custom binding")}.${r.appliesOn === "restart" ? " It takes effect after a restart." : ""}`,
  }),
  "keys.unbind": (r) => {
    const u = rec(r.unbound);
    return { kind: "message", text: `Turned off ${str(u?.key) ?? "the key"} for ${str(u?.command) ?? "that command"}.` };
  },
  // The Keyboard shortcuts screen opening is the answer.
  "keys.customize": () => ({ kind: "quiet" }),

  // ── Shell polish: the toolbar (ROADMAP 3.5.3), rebinding (2.9), the rail (3.5.4) ──
  // ⚠ The toolbar appearing or vanishing IS the answer, as a view change is.
  "toolbar.toggle": () => ({ kind: "quiet" }),
  // The rail moving IS the answer; a hide or show from the palette is said, since the
  // icon it concerns may be one the person is not looking at.
  "rail.reorder": () => ({ kind: "quiet" }),
  "rail.reset": () => ({ kind: "quiet" }),
  "rail.hide": (r) => ({ kind: "message", text: `Took ${str(r.label) ?? "the panel"} off the rail. It still opens from View ▸ Panels.` }),
  "rail.show": (r) => ({ kind: "message", text: `Put ${str(r.label) ?? "the panel"} back on the rail.` }),

  // ⚠ Agent introspection: the model's vocabulary. A person gets its size, not its body.
  "schema.describe": (r) => ({
    kind: "message",
    text: `Sequence's data model: ${plural(Array.isArray(r.columnTypes) ? r.columnTypes.length : 0, "column type")}, ${plural(
      Array.isArray(r.constraintTypes) ? r.constraintTypes.length : 0,
      "constraint type",
    )}, ${plural(Array.isArray(r.relationshipTypes) ? r.relationshipTypes.length : 0, "relationship type")}.`,
  }),
  "publish.list": (r) => {
    const links = Array.isArray(r.links) ? r.links.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    return {
      kind: "message",
      text: links.length ? plural(links.length, "published link") : "Nothing is published.",
      lines: links.map((l) => str(l.url) ?? str(l.id) ?? "?"),
    };
  },
  // ⚠ The URL is the result — a person must be able to copy it, and the note says why now.
  "publish.link": (r) =>
    str(r.url) ? { kind: "message", text: `Published: ${str(r.url)}`, lines: str(r.note) ? [str(r.note)!] : undefined } : null,
  "publish.revoke": () => ({ kind: "message", text: "Link revoked. Anyone holding it can no longer open it." }),

  "sheet.upsertGrid": (r) => ({
    kind: "message",
    text: `Upserted ${num(r.insertedRows) ?? 0} new and ${num(r.updatedRows) ?? 0} existing rows in "${str(r.sheetName) ?? "sheet"}" (key: ${str(r.keyColumn) ?? "id"}).`,
  }),
  "workbook.upsertTabs": (r) => ({
    kind: "message",
    text: `Upserted ${num(r.upserted) ?? 0} rows across ${plural(num(r.tabCount) ?? 0, "workbook tab")}.`,
  }),
  "payApp.advancePeriod": (r) => ({
    kind: "message",
    text: `Archived "${str(r.snapshotSheetName) ?? "Pay App"}" and rolled ${plural(num(r.rolledRowCount) ?? 0, "line item")} into Period #${num(r.nextPeriod) ?? 2}.`,
  }),
  "bim.analyzeReconciliation": (r) => ({
    kind: "message",
    text: `Reconciled 2D vs 3D quantities (${num(r.flaggedCount) ?? 0} flagged above tolerance).`,
  }),
  "bim.applyReconciliation": (r) => ({
    kind: "message",
    text: `Wrote ${plural(num(r.updatedRows) ?? 0, "reconciled quantity")} into "${str(r.columnName) ?? "Reconciled Qty"}".`,
  }),
  "spreadsheet.exportPdf": (r) => ({
    kind: "message",
    text: `Prepared ${str(r.filename) ?? "workbook.pdf"} (${plural(num(r.pages) ?? 1, "page")}).`,
  }),
  "spreadsheet.toggleShowFormulas": (r) => ({
    kind: "message",
    text: r.showFormulas ? "Showing raw formulas in grid cells." : "Showing evaluated values in grid cells.",
  }),
  "spreadsheet.saveScenario": (r) => ({
    kind: "message",
    text: `Saved VE scenario "${str(r.name) ?? "Scenario"}" (${plural(num(r.fieldCount) ?? 0, "variable")}).`,
  }),
  "spreadsheet.applyScenario": (r) => ({
    kind: "message",
    text: `Applied VE scenario "${str(r.name) ?? "Scenario"}".`,
  }),
  "spreadsheet.deleteScenario": (r) => ({
    kind: "message",
    text: r.deleted ? "Removed VE scenario." : "VE scenario not found.",
  }),
  "spreadsheet.compareScenarios": (r) => ({
    kind: "message",
    text: `Compared ${Array.isArray(r.columns) ? r.columns.length : 1} VE scenarios.`,
  }),
  "spreadsheet.audit5d": (r) => ({
    kind: "message",
    text: `5D workbook audit score: ${num(r.score) ?? 100}/100 (${num(r.formulaErrors) ?? 0} formula errors).`,
  }),
  "spreadsheet.proposeVePlan": (r) => ({
    kind: "message",
    text: r.solvedVariable
      ? `VE plan ready (adjust [${str(r.solvedVariable)}] to ${num(r.solvedValue) ?? 0}).`
      : "Prepared 5D VE savings plan.",
  }),
  "spreadsheet.draftPayAppSummary": (r) => ({
    kind: "message",
    text: r.ok
      ? `Drafted Pay Application #${num(r.applicationNumber) ?? 1} certification summary.`
      : "No AIA G702/G703 Pay Application found in this workbook.",
  }),
  "interop.pushRemoteWorkbook": (r) => ({
    kind: "message",
    text:
      r.mode === "allTabs"
        ? `Pushed ${plural(num(r.tabCount) ?? 1, "workbook tab")} to room "${str(r.roomId) ?? ""}".`
        : `Pushed "${str(r.sheetName) ?? "sheet"}" to room "${str(r.roomId) ?? ""}".`,
  }),
  "interop.pullRemoteSheet": (r) => ({
    kind: "message",
    text: `Pulled ${plural(num(r.pulledRows) ?? 0, "row")} from room "${str(r.roomId) ?? ""}".`,
  }),
  "sheet.setSummaryField": (r) => ({
    kind: "message",
    text: `Set summary variable [${str(r.name) ?? "Variable"}]# = ${r.evaluated ?? r.value ?? "—"}.`,
  }),
  "sheet.deleteSummaryField": (r) => ({
    kind: "message",
    text: r.deleted ? "Removed sheet summary variable." : "Summary variable not found.",
  }),
  "sheet.listSummaryFields": (r) => ({
    kind: "message",
    text: `${plural(num(r.count) ?? 0, "sheet summary variable")}.`,
  }),
  "spreadsheet.openMatrix": () => ({ kind: "quiet" }),
  "spreadsheet.computePivot": (r) => ({
    kind: "message",
    text: `Computed ${str(r.agg) ?? "sum"} pivot over ${num(r.sourceRowsEvaluated) ?? 0} rows (grand total ${num(r.grandTotal) ?? 0}).`,
  }),
  "spreadsheet.goalSeek": (r) => ({
    kind: "message",
    text: r.converged
      ? `Goal Seek converged to ${num(r.solvedValue) ?? 0} (achieved ${num(r.achievedValue) ?? 0}${r.applied ? ", applied" : ""}).`
      : `Goal Seek best approximation: ${num(r.solvedValue) ?? 0} (achieved ${num(r.achievedValue) ?? 0}).`,
  }),
  "bid.analyzeLeveling": (r) => ({
    kind: "message",
    text: `Leveled ${Array.isArray(r.bidders) ? r.bidders.length : 0} bidders against baseline ${num(r.baselineTotal) ?? 0} (split award ${num(r.combinedAwardTotal) ?? 0}).`,
  }),
  "bid.promoteToSov": (r) => ({
    kind: "message",
    text: `Promoted ${plural(num(r.lineCount) ?? 0, "awarded scope item")} into SOV sheet "${str(r.sheetName) ?? "SOV"}".`,
  }),
  "bid.promoteToSchedule": (r) => ({
    kind: "message",
    text: `Promoted ${plural(num(r.lineCount) ?? 0, "awarded scope item")} into schedule "${str(r.sheetName) ?? "Schedule"}".`,
  }),
  "bid.stampAwardsToSheet": (r) => ({
    kind: "message",
    text: `Stamped winning awards across ${plural(num(r.stampedRows) ?? 0, "scope line")} (split award ${num(r.combinedAwardTotal) ?? 0}).`,
  }),
  "interop.importRedlineBidDayBoard": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.divisionCount) ?? 0, "CSI division")} (${plural(num(r.collisionCount) ?? 0, "collision alert")}) into "${str(r.sheetName) ?? "CSI Bid-Day Board"}".`,
  }),
  "interop.importQuantityDriftReport": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.rowCount) ?? 0, "2D/3D quantity drift row")} (${num(r.driftedCount) ?? 0} drifted) into "${str(r.sheetName) ?? "2D vs 3D Drift"}".`,
  }),
};

/**
 * Per action. ⚠ Only entries whose result a person must READ are here — the generic
 * rules below already cover `null`, errors, and panels or views that opened.
 */
const RULES: Record<string, Rule> = {
  ...VIEWS_REPORTS_RULES,
  ...SCHEDULE_COST_RULES,
  ...SHELL_WORKSPACE_RULES,
};

/** The actions with a sentence of their own — the guard checks the menu against this. */
export const DESCRIBED_ACTIONS: readonly string[] = Object.keys(RULES);

/**
 * Describe one finished action for a person, or `null` to leave it to a specific
 * renderer (proposals, file imports, exports) and, failing that, the JSON fallback.
 */
function describeRaw(action: string, result: unknown): Described {
  // ⚠ `null` is what Undo, Redo, New, Indent, Outdent and Clear sort return. Their
  // effect is on screen; the panel used to print the literal word "null".
  if (result === null || result === undefined) return { kind: "quiet" };
  if (typeof result === "string") return { kind: "message", text: result };
  const r = rec(result);
  if (!r) return null;

  // ⚠ An error is an error whatever else the result carries — `collab.connect`
  // pairs it with `connected: false`, a scenario merge with the whole diff.
  if (str(r.error)) return { kind: "error", text: str(r.error)! };
  /*
   * ⚠ The palette's actions refuse in a second shape: `{ assigned: false, reason }`,
   * `{ posted: false, reason }`, `{ updated: false, reason }`. A `reason` beside a
   * flag that is FALSE is a refusal. ⚠⚠ Both halves: `{ restored: false, note }` is a
   * no-op ("That is already how this row stands"), not a failure, and has no reason.
   */
  if (str(r.reason) && Object.values(r).some((v) => v === false)) return { kind: "error", text: str(r.reason)! };

  const rule = RULES[action];
  if (rule) return rule(r);

  // ⚠ `panel.*` opens its panel before returning `{ opened: <id> }`; the Board,
  // Calendar, and Network views return `{ opened | closed: "board" | "calendar" | "network" }`. On screen.
  const opened = str(r.opened) ?? str(r.closed);
  if (opened && (PANEL_IDS.has(opened) || opened === "board" || opened === "calendar" || opened === "network")) return { kind: "quiet" };

  // ⚠ View and workspace changes — sort, filter, group, timescale, split, profile,
  // rail — are visible the moment they apply.
  if (action.startsWith("view.") || action.startsWith("workspace.")) return { kind: "quiet" };

  return null;
}

/**
 * Describe one finished action for a person, or `null` to leave it to a specific
 * renderer (proposals, file imports, exports) and, failing that, the JSON fallback.
 * Every word it returns has been through `forPeople`.
 */
export function describe(action: string, result: unknown): Described {
  return cleaned(describeRaw(action, result));
}
