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
import { mediaSizeText } from "../model/milestoneMap";
import { CONSTRAINT_LABELS } from "../model/sheet";
import { countSentence, replaceSentence } from "../model/findReplace";

/** What to do with a finished action's result. */
export type Described =
  /** The visible change IS the feedback — a panel opened, a view changed. No result panel. */
  | { kind: "quiet" }
  /** Open this rail panel — the place that already shows this data properly. */
  | { kind: "panel"; panel: string }
  | { kind: "message"; text: string; lines?: string[] }
  /** One line in the transient notice at the foot of the window — the effect is elsewhere (the clipboard). */
  | { kind: "notice"; text: string }
  | { kind: "error"; text: string }
  /** A file to save — handed to the same Save renderer the exports use. */
  | { kind: "files"; files: FileToSave[]; note?: string }
  /** Not described here: a specific renderer (proposals, imports, exports) or the JSON fallback. */
  | null;

export type FileToSave = {
  filename: string;
  mime: string;
  artifact: "pdf" | "pptx" | "svg" | "png" | "json" | "csv" | "zip" | "amsq";
  text?: string;
  base64?: string;
};

/** The file-name rule `OutputPreview` uses for a plotted template — ONE definition. */
export const fileStem = (name: string) => name.replace(/[^\w-]+/g, "_");

const rec = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
/** A plot's font substitution, carried onto its Save result — said, never silent (WEB_PARITY.md #13). */
const noteOf = (r: Record<string, unknown>): { note?: string } => (str(r.fontNote) ? { note: str(r.fontNote) } : {});
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** A Gantt image result's picture, as a file to save. */
const pngFile = (r: Record<string, unknown>): FileToSave | null => {
  const b64 = str(r.dataUrl)?.split("base64,")[1];
  return b64 ? { filename: str(r.filename) ?? "gantt.png", mime: "image/png", artifact: "png", base64: b64 } : null;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const leaf = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Every rail panel id — an `{ opened: <one of these> }` result means the panel is on screen. */
const PANEL_IDS = new Set([
  "schedule", "detail", "quality", "baselines", "views", "reports", "dashboards", "packs", "backups", "rules", "resources", "cost", "scenarios",
  "lookahead", "recovery", "documents", "comments", "notifications", "history", "permissions",
  "settings", "automation",
]);

/** §19's facets, as a count reads: "3 rows, 1 comment". Plural, since a count is shown beside it. */
const KIND_WORD: Record<string, string> = {
  row: "in rows", comment: "in comments", report: "in reports", dashboard: "in dashboards", pack: "in packs",
  snapshot: "in snapshots", view: "in views", rule: "in formatting rules", setting: "in settings",
};

/**
 * §4.4's constraints, as a person says them — keyed by what `schedule.constraint` RETURNS.
 * ⚠ This was a local table keyed `snet`, `mfo`…, codes the action never returns, so six of the eight
 * fell through as `startNoEarlierThan` (`constraintWords.test.ts`). One table now, in the model.
 */
const CONSTRAINT: Readonly<Record<string, string>> = CONSTRAINT_LABELS;

/**
 * §7.4's duration triangle: an assignment change can re-plan the row. When it did,
 * that is the thing to say — a person changed a resource and a date moved.
 */
function durationNote(r: Record<string, unknown>): string {
  const d = rec(r.durationChanged);
  return d && (str(d.from) || num(d.from) !== undefined)
    ? ` The duration changed from ${String(d.from)} to ${String(d.to)}.`
    : "";
}

/**
 * Mark complete / Mark not started. States the counts and the date progress is stated AS OF —
 * the cut-off no actual passes. ⚠ Not "recorded as of": a task whose planned finish has passed
 * keeps that finish, and the probe showed "recorded as of today" beside a January finish.
 */
function progressSentence(r: Record<string, unknown>, verb: string, state: string, skipWord: string): Described {
  const changed = num(r.changed);
  if (changed === undefined) return null;
  const unchanged = num(r.unchanged) ?? 0;
  const locked = num(r.locked) ?? 0;
  const head = changed
    ? `${verb} ${plural(changed, "task")}${state ? ` ${state}` : ""}.`
    : `Nothing to change.`;
  const asOf =
    changed && state && str(r.asOf)
      ? r.asOfSource === "dataDate"
        ? ` Progress is stated as of the data date, ${str(r.asOf)}.`
        : ` Progress is stated as of today, ${str(r.asOf)}, because the sheet has no data date.`
      : "";
  const skipped = [
    unchanged ? `${plural(unchanged, "task")} ${unchanged === 1 ? "was" : "were"} ${skipWord}` : "",
    locked ? `${plural(locked, "locked row")} ${locked === 1 ? "was" : "were"} skipped` : "",
  ].filter(Boolean);
  return { kind: "message", text: `${head}${asOf}${skipped.length ? ` ${skipped.join("; ")}.` : ""}` };
}

type Rule = (r: Record<string, unknown>) => Described;

/**
 * A view action that had nothing to act on — `{ changed: false, note }`, the shape
 * `model/nothingToDo.ts`'s callers return. ⚠ Said, not quiet: "the view changed" is the
 * feedback for a real clear, and a run that changed nothing has no such feedback to give.
 * ⚠ A MESSAGE, not an error: nothing failed.
 */
const nothingDone: Rule = (r) => (r.changed === false && str(r.note) ? { kind: "message", text: str(r.note)! } : { kind: "quiet" });

/**
 * Per action. ⚠ Only entries whose result a person must READ are here — the generic
 * rules below already cover `null`, errors, and panels or views that opened.
 */
const RULES: Record<string, Rule> = {
  /* ---- things that open somewhere else ------------------------------------ */
  // ⚠ The MENU raises a dialog for these three (`MenuBar`'s HELP_DIALOG) and the
  // JSON panel used to open UNDERNEATH it. The dialog is the rendering.
  "help.about": () => ({ kind: "quiet" }),
  "help.eula": () => ({ kind: "quiet" }),
  "help.acknowledgements": () => ({ kind: "quiet" }),
  // The action opens the plot overlay itself (`useOutputStore.openPreview`).
  "output.preview": () => ({ kind: "quiet" }),
  "file.open": () => ({ kind: "quiet" }), // the file is on screen, or the chooser was cancelled
  "file.openRecent": () => ({ kind: "quiet" }),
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
  "rules.list": () => ({ kind: "panel", panel: "rules" }),
  "rules.listSets": () => ({ kind: "panel", panel: "rules" }),
  "rules.add": () => ({ kind: "panel", panel: "rules" }), // a new rule is edited there
  "settings.open": () => ({ kind: "panel", panel: "settings" }),
  "schedule.scenario.new": () => ({ kind: "panel", panel: "scenarios" }),
  "schedule.scenario.merge": (r) =>
    r.applied === true
      ? { kind: "message", text: `Merged ${plural(num(r.merged) ?? 0, "change")} from the scenario into the schedule.` }
      : { kind: "panel", panel: "scenarios" },

  /* ---- files ----------------------------------------------------------------- */
  // §5.5's wall print — the look-ahead panel saves it itself; from the palette it is a file to save.
  "schedule.exportLookAheadPdf": (r) =>
    str(r.base64)
      ? { kind: "files", files: [{ filename: str(r.filename) ?? "look-ahead.pdf", mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }], ...noteOf(r) }
      : null,
  "output.exportPdf": (r) =>
    str(r.base64)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.template) ?? "plot")}.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }], ...noteOf(r) }
      : null,
  "output.exportPptx": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [
            {
              filename: `${fileStem(str(r.template) ?? "plot")}.pptx`,
              mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              artifact: "pptx",
              base64: str(r.base64),
            },
          ],
          ...noteOf(r),
        }
      : null,
  "output.exportPng": (r) => {
    const b64 = str(r.dataUrl)?.split("base64,")[1];
    return b64
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.template) ?? "plot")}-page${num(r.page) ?? 1}.png`, mime: "image/png", artifact: "png", base64: b64 }], ...noteOf(r) }
      : null;
  },
  "output.exportSvg": (r) => {
    const docs = Array.isArray(r.documents) ? r.documents.filter((d): d is string => typeof d === "string") : [];
    const stem = fileStem(str(r.template) ?? "plot");
    return docs.length
      ? {
          kind: "files",
          files: docs.map((text, i) => ({
            // ⚠ One file per page — SVG has no pages, so a multi-page plot is several documents.
            filename: docs.length === 1 ? `${stem}.svg` : `${stem}-page${i + 1}.svg`,
            mime: "image/svg+xml",
            artifact: "svg" as const,
            text,
          })),
          ...noteOf(r),
        }
      : null;
  },
  /*
   * The Gantt as a picture. Copied: a notice says what went onto the clipboard — there is nothing to
   * show in a panel. NOT copied: the clipboard's refusal, said, with the picture to save instead —
   * never silent, and the picture is not lost.
   */
  "output.copyImage": (r) => {
    const notes = strings(r.notes);
    if (r.copied === true && str(r.summary)) return { kind: "notice", text: [`${str(r.summary)}.`, ...notes].join(" ") };
    const file = pngFile(r);
    if (!file) return null;
    const why = str(r.clipboardError) ?? "The clipboard would not take the image.";
    const what = (str(r.summary) ?? "").replace(/^Drew /, "");
    return { kind: "files", files: [file], note: [why, `Save it instead${what ? ` — ${what}` : ""}.`, ...notes].join(" ") };
  },
  "output.exportImage": (r) => {
    const file = pngFile(r);
    return file ? { kind: "files", files: [file], note: [`${str(r.summary) ?? "The Gantt"}.`, ...strings(r.notes)].join(" ") } : null;
  },
  "schedule.exportStatus": (r) =>
    str(r.text)
      ? { kind: "files", files: [{ filename: "schedule-status.json", mime: "application/json", artifact: "json", text: str(r.text) }] }
      : null,

  /* ---- a sentence -------------------------------------------------------------- */
  // ⚠ "Saved" only when the document is no longer dirty: a cancelled chooser leaves the path and
  //   the changes both in place, and must not be announced as a save.
  /* ---- §12.2 dashboards --------------------------------------------------- */
  "dashboard.save": (r) => (str(r.saved) ? { kind: "message", text: `${r.created ? "Created" : "Saved"} the dashboard “${str(r.name)}” (${plural(num(r.widgets) ?? 0, "widget")}).` } : null),
  "dashboard.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the dashboard “${str(r.name)}”. Undo brings it back.` } : null),
  "dashboard.open": () => ({ kind: "quiet" }),
  "dashboard.list": (r) => {
    const list = Array.isArray(r.dashboards) ? (r.dashboards as { name: string; widgets: string[] }[]) : [];
    return list.length
      ? { kind: "message", text: `${plural(list.length, "dashboard")} on this schedule.`, lines: list.map((d) => `${d.name} — ${plural(d.widgets.length, "widget")}`) }
      : { kind: "message", text: "No dashboards on this schedule yet. Report ▸ Dashboards… writes one." };
  },
  "dashboard.data": (r) => {
    const widgets = Array.isArray(r.widgets) ? (r.widgets as { title: string; data: { kind: string; notes: string[] } }[]) : [];
    if (!str(r.name)) return null;
    return {
      kind: "message",
      text: `“${str(r.name)}”: ${plural(widgets.length, "widget")}. ${str(r.scope) ?? ""}`.trim(),
      lines: widgets.map((w) => `${w.title || w.data.kind}${w.data.notes.length ? ` — ⚠ ${w.data.notes[0]}` : ""}`),
    };
  },
  "dashboard.exportPdf": (r) =>
    str(r.base64)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.template) ?? "dashboard")}.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }] }
      : null,

  /* ---- §6.5 milestone maps and §6.6 media ---------------------------------- */
  "map.open": () => ({ kind: "quiet" }),
  // ⚠ The map losing its controls IS the feedback — a result panel opening under a presenting map
  //   would put the editor's chrome straight back on the screen a room is looking at.
  "map.present": () => ({ kind: "quiet" }),
  "media.open": () => ({ kind: "quiet" }),
  "map.list": (r) => {
    const list = Array.isArray(r.maps) ? (r.maps as { name: string; placed: number; size: string }[]) : [];
    return list.length
      ? { kind: "message", text: `${plural(list.length, "milestone map")} on this schedule.`, lines: list.map((m) => `${m.name} — ${m.size}, ${plural(m.placed, "marker")} placed by hand`) }
      : { kind: "message", text: "No milestone maps on this schedule yet. View ▸ Milestone map shows one and saves it on the first change." };
  },
  "map.save": (r) => (str(r.saved) ? { kind: "message", text: `${r.created ? "Created" : "Saved"} the milestone map “${str(r.name)}”.` } : null),
  "map.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the milestone map “${str(r.name)}”. Undo brings it back.` } : null),
  "map.read": (r) => {
    const map = rec(r.map);
    const markers = Array.isArray(r.markers) ? (r.markers as { name: string; start: string; finish: string; kind: string }[]) : [];
    if (!map) return null;
    return {
      kind: "message",
      text: `“${str(map.name)}”: ${plural(markers.length, "marker")}, placed across by today's dates.`,
      lines: markers.map((m) => `${m.name} — ${m.kind === "phase" ? `${m.start} to ${m.finish}` : m.start}`),
    };
  },
  "map.placeMarker": (r) => (str(r.placed) ? { kind: "message", text: `Moved “${str(r.name)}” ${r.created ? "on a new map" : "on the map"}. Its date is unchanged${str(r.date) ? ` (${str(r.date)})` : ""} — that is the schedule's.` } : null),
  "map.resetMarker": (r) => (num(r.reset) !== undefined ? { kind: "message", text: `${plural(num(r.reset) ?? 0, "marker")} placed automatically again.` } : null),
  "map.hideMarker": (r) => (str(r.hid) ? { kind: "message", text: `Hid “${str(r.name)}” on this map. The row is untouched.` } : str(r.showed) ? { kind: "message", text: `Showed “${str(r.name)}” on this map again.` } : null),
  "map.connect": (r) => (str(r.connected) ? { kind: "message", text: `Connected “${str(r.from)}” to “${str(r.to)}”. The schedule's logic is unchanged.` } : null),
  "map.disconnect": (r) => (str(r.disconnected) ? { kind: "message", text: "Removed the connector." } : null),
  "map.annotate": (r) => (str(r.annotated) ? { kind: "message", text: `${r.replaced ? "Changed" : "Added"} the ${str(r.kind) ?? "note"}${str(r.text) ? ` “${str(r.text)}”` : ""}.` } : null),
  "map.removeAnnotation": (r) => (str(r.removed) ? { kind: "message", text: "Removed the note." } : null),
  "map.setUnderlay": (r) => (str(r.underlay) ? { kind: "message", text: `${r.created ? "Placed" : "Changed"} the underlay${str(r.name) ? ` “${str(r.name)}”` : ""}.${str(r.note) ? ` ${str(r.note)}` : ""}` } : null),
  "map.removeUnderlay": (r) => (str(r.removed) ? { kind: "message", text: `Removed the underlay${str(r.name) ? ` “${str(r.name)}”` : ""}.` } : null),
  "map.exportPdf": (r) =>
    str(r.base64) ? { kind: "files", files: [{ filename: `${fileStem(str(r.map) ?? "milestone-map")}.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }] } : null,
  "map.exportSvg": (r) =>
    str(r.document) ? { kind: "files", files: [{ filename: `${fileStem(str(r.map) ?? "milestone-map")}.svg`, mime: "image/svg+xml", artifact: "svg", text: str(r.document) }] } : null,
  "map.exportPng": (r) =>
    str(r.dataUrl) ? { kind: "files", files: [{ filename: `${fileStem(str(r.map) ?? "milestone-map")}.png`, mime: "image/png", artifact: "png", base64: str(r.dataUrl)!.split(",")[1] }] } : null,
  "media.pdfPages": (r) => (num(r.pages) !== undefined ? { kind: "message", text: `That PDF has ${plural(num(r.pages) ?? 0, "page")}.` } : null),
  "view.setUnderlay": (r) => (str(r.underlay) ? { kind: "message", text: `${r.created ? "Placed" : "Changed"} the underlay${str(r.name) ? ` “${str(r.name)}”` : ""} behind the Gantt. Save a view to keep it with the file.${str(r.note) ? ` ${str(r.note)}` : ""}` } : null),
  "view.removeUnderlay": (r) => (str(r.removed) ? { kind: "message", text: `Removed the underlay${str(r.name) ? ` “${str(r.name)}”` : ""} from behind the Gantt.` } : null),
  "view.setBoardWipLimit": (r) =>
    str(r.column) && str(r.lane)
      ? {
          kind: "message",
          text:
            typeof r.limit === "number"
              ? `Set the ${str(r.column)} “${str(r.lane)}” WIP limit to ${r.limit}.`
              : `Cleared the ${str(r.column)} “${str(r.lane)}” WIP limit.`,
        }
      : null,
  "media.attach": (r) => (str(r.attached) ? { kind: "message", text: str(r.note) ?? `Attached the picture to “${str(r.row)}”.` } : null),
  "media.remove": (r) => (str(r.removed) ? { kind: "message", text: `Removed ${str(r.name) ? `“${str(r.name)}”` : "the picture"} from “${str(r.row)}”. Undo brings it back.` } : null),
  "media.list": (r) => {
    const list = Array.isArray(r.media) ? (r.media as { name: string; row: string; bytes: number }[]) : [];
    return list.length
      ? { kind: "message", text: `${plural(list.length, "picture")}, ${mediaSizeText(num(r.totalBytes) ?? 0)} in the file.`, lines: list.map((m) => `${m.name || "Picture"} — on ${m.row}`) }
      : { kind: "message", text: "No pictures are attached to rows yet. Select a row and use Attach picture… in its detail panel, or on its marker on the Milestone Map." };
  },

  /* ---- §12.10 packs ------------------------------------------------------- */
  "pack.save": (r) => (str(r.saved) ? { kind: "message", text: `${r.created ? "Created" : "Saved"} the pack “${str(r.name)}” (${plural(num(r.parts) ?? 0, "part")}). Produce it to make the document.` } : null),
  "pack.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the pack “${str(r.name)}”. The packs it produced are kept; undo brings it back.` } : null),
  "pack.list": (r) => {
    const list = Array.isArray(r.packs) ? (r.packs as { name: string; parts: string[]; produced: number }[]) : [];
    return list.length
      ? { kind: "message", text: `${plural(list.length, "pack")} on this schedule.`, lines: list.map((x) => `${x.name} — ${plural(x.parts.length, "part")}, produced ${plural(x.produced, "time")}`) }
      : { kind: "message", text: "No report packs on this schedule yet. Report ▸ Report packs… writes one." };
  },
  "pack.produce": (r) => {
    if (!str(r.taken)) return null;
    const sections = Array.isArray(r.sections) ? (r.sections as { number: string; title: string; firstPage: number }[]) : [];
    const problems = Array.isArray(r.problems) ? (r.problems as string[]) : [];
    return {
      kind: "message",
      text: `Produced “${str(r.name)}”: ${plural(num(r.pages) ?? 0, "page")}, frozen — it reprints exactly as it is now.`,
      lines: [...sections.map((s) => `${s.number ? `${s.number} ` : ""}${s.title} — page ${s.firstPage}`), ...problems.map((p) => `⚠ ${p}`)],
    };
  },
  "pack.exportZip": (r) =>
    str(r.base64) ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "pack")}.zip`, mime: "application/zip", artifact: "zip", base64: str(r.base64) }] } : null,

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
  "automation.catchUp": (r) => {
    const ran = Array.isArray(r.ran) ? (r.ran as string[]) : [];
    const skipped = Array.isArray(r.skipped) ? (r.skipped as string[]) : [];
    return { kind: "message", text: `Ran ${plural(ran.length, "rule")}, skipped ${skipped.length}.`, lines: [...ran.map((n) => `Ran ${n}`), ...skipped.map((n) => `Skipped ${n}`)] };
  },
  "automation.checkDue": (r) => {
    const runs = Array.isArray(r.runs) ? (r.runs as { rule: string; outcome: string; cause: string }[]) : [];
    return runs.length ? { kind: "message", text: `${plural(runs.length, "rule")} came due.`, lines: runs.map((x) => `${x.rule} — ${x.outcome}: ${x.cause}`) } : { kind: "message", text: "Nothing has come due since the last check." };
  },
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

  /* ---- §12.3 snapshots ---------------------------------------------------- */
  "snapshot.take": (r) => (str(r.taken) ? { kind: "message", text: `Took the snapshot “${str(r.name)}”. It is frozen — it will not change with the schedule.` } : null),
  "snapshot.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the snapshot “${str(r.name)}”. Undo brings it back; its number is not reused.` } : null),
  "snapshot.open": () => ({ kind: "quiet" }),
  "snapshot.list": (r) => {
    const list = Array.isArray(r.snapshots) ? (r.snapshots as { name: string; takenAt: string }[]) : [];
    return list.length
      ? { kind: "message", text: `${plural(list.length, "snapshot")}, newest first.`, lines: list.map((s) => `${s.name} — taken ${s.takenAt.slice(0, 10)}`) }
      : { kind: "message", text: "No snapshots yet. Take snapshot, on an open report or dashboard, freezes one." };
  },
  "snapshot.read": (r) => (str(r.name) ? { kind: "message", text: `“${str(r.name)}”, a ${str(r.kind)} snapshot taken ${(str(r.takenAt) ?? "").slice(0, 10)}, frozen.` } : null),
  "snapshot.compare": (r) => {
    if (!str(r.earlier)) return null;
    const head = `From “${str(r.earlier)}” to “${str(r.later)}”`;
    if (r.kind === "pack") {
      const changes = Array.isArray(r.changes) ? (r.changes as { name: string; change: string; was: string; now: string }[]) : [];
      return changes.length
        ? { kind: "message", text: `${head}: ${plural(changes.length, "change")} to the schedule.`, lines: changes.map((c) => `${c.name} — ${c.change}${c.was || c.now ? `: ${c.was || "—"} → ${c.now || "—"}` : ""}`) }
        : { kind: "message", text: `${head}: no task was added, removed or moved.` };
    }
    if (r.kind === "dashboard") {
      const widgets = Array.isArray(r.widgets) ? (r.widgets as { title: string; changes: string[] }[]) : [];
      return widgets.length
        ? { kind: "message", text: `${head}: ${plural(widgets.length, "widget")} changed.`, lines: widgets.map((w) => `${w.title}: ${w.changes.join("; ")}`) }
        : { kind: "message", text: `${head}: no widget's numbers changed.` };
    }
    const count = (k: string) => (Array.isArray(r[k]) ? (r[k] as unknown[]).length : 0);
    const changed = Array.isArray(r.changed) ? (r.changed as { label: string; column: string; from: string; to: string }[]) : [];
    return {
      kind: "message",
      text: `${head}: ${plural(count("added"), "new row")}, ${plural(count("removed"), "row")} gone, ${plural(changed.length, "changed value")}.`,
      lines: changed.map((c) => `${c.label} — ${c.column}: ${c.from || "—"} → ${c.to || "—"}`),
    };
  },
  "snapshot.export": (r) =>
    typeof r.csv === "string" && str(r.name)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name)!)}.csv`, mime: "text/csv", artifact: "csv", text: r.csv }] }
      : str(r.base64)
        ? { kind: "files", files: [{ filename: `${fileStem(str(r.template) ?? "snapshot")}.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }] }
        : null,

  /* ---- §12.1 reports ------------------------------------------------------ */
  "report.save": (r) => (str(r.saved) ? { kind: "message", text: `${r.created ? "Created" : "Saved"} the report “${str(r.name)}”.` } : null),
  "report.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the report “${str(r.name)}”. Undo brings it back.` } : null),
  "report.open": () => ({ kind: "quiet" }), // the report is on screen
  "report.list": (r) => {
    const list = Array.isArray(r.reports) ? (r.reports as { name: string }[]) : [];
    return list.length
      ? { kind: "message", text: `${plural(list.length, "report")} on this schedule.`, lines: list.map((x) => x.name) }
      : { kind: "message", text: "No reports on this schedule yet. Reports ▸ New report writes one." };
  },
  "report.run": (r) => {
    const rows = num(r.rowCount);
    if (rows === undefined) return null;
    const sums = Array.isArray(r.summaries) ? (r.summaries as { fn: string; column: string; value: string }[]) : [];
    const problems = Array.isArray(r.problems) ? (r.problems as string[]) : [];
    return {
      kind: "message",
      text: `“${str(r.name)}”: ${plural(rows, "row")}. ${str(r.scope) ?? ""}`.trim(),
      lines: [...sums.map((x) => `${x.fn} of ${x.column}: ${x.value || "—"}`), ...problems.map((p) => `⚠ ${p}`)],
    };
  },

  "file.save": (r) => (str(r.path) && r.dirty !== true ? { kind: "message", text: `Saved ${leaf(str(r.path)!)}.` } : { kind: "quiet" }),
  "file.saveAs": (r) => (str(r.path) && r.dirty !== true ? { kind: "message", text: `Saved as ${leaf(str(r.path)!)}.` } : { kind: "quiet" }),
  "file.listRecent": (r) =>
    Array.isArray(r.recent) && r.recent.length === 0
      ? { kind: "message", text: "Nothing has been opened yet." }
      : { kind: "quiet" },
  "row.delete": (r) => {
    const n = num(r.deleted) ?? 0;
    return n === 0
      ? { kind: "message", text: "No row was selected, so nothing was deleted." }
      : { kind: "message", text: `Deleted ${plural(n, "row")}.` };
  },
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
  // ⚠ Picked from a dialog, so nothing else on screen confirms which baseline the variance now reads.
  "view.compareBaseline": (r) => {
    const c = rec(r.comparing);
    return {
      kind: "message",
      text: c && str(c.name) ? `Comparing against "${str(c.name)}". The primary baseline is unchanged.` : "Comparing against the primary baseline again.",
    };
  },
  "view.clearFilter": nothingDone,
  "view.clearSort": nothingDone,
  "view.clearGroupBy": nothingDone,
  "view.collapseToLevel": nothingDone,
  "rules.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the rule "${str(r.deleted)}".` } : null),
  "rules.deleteSet": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the standard "${str(r.deleted)}".` } : null),
  "rules.duplicate": (r) =>
    str(r.duplicated) ? { kind: "message", text: `Duplicated "${str(r.duplicated)}". The copy starts switched off.` } : null,
  "rules.enable": (r) =>
    str(r.rule) ? { kind: "message", text: `"${str(r.rule)}" is now ${r.enabled === true ? "on" : "off"}.` } : null,
  "rules.move": (r) =>
    str(r.rule) && num(r.position) !== undefined ? { kind: "message", text: `"${str(r.rule)}" is now rule ${num(r.position)}.` } : null,
  "rules.saveSet": (r) =>
    str(r.saved)
      ? { kind: "message", text: `Saved "${str(r.saved)}" as a standard${num(r.rules) !== undefined ? ` with ${plural(num(r.rules)!, "rule")}` : ""}.` }
      : null,
  "rules.applySet": (r) =>
    str(r.applied)
      ? { kind: "message", text: `Applied the standard "${str(r.applied)}"${str(r.position) ? ` as rules ${str(r.position)}` : ""}.` }
      : null,
  "output.newTemplate": (r) => ({
    kind: "message",
    text: `Created template${str(r.name) ? ` "${str(r.name)}"` : ""}${str(r.pageSize) ? ` (${str(r.pageSize)})` : ""}.`,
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
  "output.duplicateTemplate": () => ({ kind: "message", text: "Template duplicated." }),
  "output.listTemplates": (r) => {
    const t = Array.isArray(r.templates) ? r.templates.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    return {
      kind: "message",
      text: plural(t.length, "output template"),
      lines: t.map((x) => `${x.id === r.active ? "● " : "  "}${str(x.name) ?? str(x.id) ?? "?"}`),
    };
  },
  // §18.4's schedule templates. Creating one puts the schedule on screen, which is its own feedback.
  "file.newFromTemplate": () => ({ kind: "quiet" }),
  "template.list": (r) => {
    const t = Array.isArray(r.templates) ? r.templates.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    return {
      kind: "message",
      text: plural(t.length, "template"),
      lines: t.map((x) => `${str(x.name) ?? "?"}${x.kind === "saved" ? " (yours)" : ""}`),
    };
  },
  "template.save": (r) =>
    str(r.saved)
      ? {
          kind: "message",
          text: `${r.replaced === true ? "Replaced" : "Saved"} the template "${str(r.saved)}"${num(r.rows) !== undefined ? ` with ${plural(num(r.rows)!, "row")}` : ""}. Progress, baselines, comments and history were left out.`,
        }
      : null,
  "template.rename": (r) => (str(r.renamed) ? { kind: "message", text: `Renamed the template "${str(r.renamed)}" to "${str(r.to)}".` } : null),
  "template.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the template "${str(r.deleted)}".` } : null),
  "collab.connect": (r) =>
    r.connected === true ? { kind: "message", text: `Connected${str(r.room) ? ` to room ${str(r.room)}` : ""}.` } : null,
  "collab.disconnect": () => ({ kind: "message", text: "Disconnected from the room." }),
  "app.checkForUpdates": (r) =>
    r.kind === "installing"
      ? { kind: "quiet" } // the update panel opens itself
      : r.kind === "up-to-date"
        ? { kind: "message", text: "Sequence is up to date." }
        : str(r.reason)
          ? { kind: "message", text: str(r.reason)! }
          : null,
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
  /* ======================================================================
   * THE COMMAND PALETTE — actions reachable from nowhere else (2026-09-23)
   *
   * ⚠ The palette routes through the same panel and lists EVERY registered
   * action. After the menu was fixed, 76 actions reachable only from here still
   * showed raw JSON. The same five outcomes apply.
   * ====================================================================== */

  /* ---- reads with a home panel ---- */
  "permission.list": () => ({ kind: "panel", panel: "permissions" }),
  "permission.listViews": () => ({ kind: "panel", panel: "permissions" }),
  "permission.explain": () => ({ kind: "panel", panel: "permissions" }),
  "notifications.list": () => ({ kind: "panel", panel: "notifications" }),
  "notifications.following": () => ({ kind: "panel", panel: "notifications" }),
  "notifications.open": () => ({ kind: "panel", panel: "notifications" }),
  "history.points": () => ({ kind: "panel", panel: "history" }),
  "history.recoverable": () => ({ kind: "panel", panel: "history" }),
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
  "cost.byCode": () => ({ kind: "panel", panel: "cost" }),
  "cost.earnedValue": () => ({ kind: "panel", panel: "cost" }),
  "comment.list": () => ({ kind: "panel", panel: "comments" }),
  "settings.list": () => ({ kind: "panel", panel: "settings" }),
  "settings.scope": () => ({ kind: "panel", panel: "settings" }),
  "keys.list": () => ({ kind: "panel", panel: "settings" }), // General ▸ Shortcuts
  "schedule.rowDetail": () => ({ kind: "panel", panel: "detail" }),
  // §5.6 — compression, windows analysis and fragnet impact are all computed in
  // the Impact and recovery panel.
  "schedule.compression": () => ({ kind: "panel", panel: "recovery" }),
  "schedule.windows": () => ({ kind: "panel", panel: "recovery" }),
  "schedule.windows.finish": () => ({ kind: "panel", panel: "recovery" }),
  "schedule.fragnet.insert": () => ({ kind: "panel", panel: "recovery" }),
  "file.openDemo": () => ({ kind: "quiet" }), // the worked example is on screen

  /* ---- reads with no panel: a summary, never the dump ---- */
  "app.info": (r) => ({
    kind: "message",
    text: `${str(r.product) ?? "Amalgative Sequence"} — the ${r.surface === "desktop" ? "desktop" : "web"} build.`,
  }),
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
  // ⚠ Agent introspection: the model's vocabulary. A person gets its size, not its body.
  "schema.describe": (r) => ({
    kind: "message",
    text: `Sequence's data model: ${plural(Array.isArray(r.columnTypes) ? r.columnTypes.length : 0, "column type")}, ${plural(
      Array.isArray(r.constraintTypes) ? r.constraintTypes.length : 0,
      "constraint type",
    )}, ${plural(Array.isArray(r.relationshipTypes) ? r.relationshipTypes.length : 0, "relationship type")}.`,
  }),
  "collab.status": (r) => {
    const peers = Array.isArray(r.peers) ? r.peers.length : 0;
    if (str(r.room) && str(r.status)) {
      return { kind: "message", text: `Room ${str(r.room)}: ${str(r.status)}${peers ? ` — ${plural(peers, "other person", "other people")} here` : ""}.` };
    }
    return { kind: "message", text: "Not in a room." };
  },
  "publish.list": (r) => {
    const links = Array.isArray(r.links) ? r.links.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    return {
      kind: "message",
      text: links.length ? plural(links.length, "published link") : "Nothing is published.",
      lines: links.map((l) => str(l.url) ?? str(l.id) ?? "?"),
    };
  },

  /* ---- files ---- */
  "history.export": (r) =>
    str(r.csv)
      ? { kind: "files", files: [{ filename: "activity-log.csv", mime: "text/csv", artifact: "csv", text: str(r.csv) }] }
      : null,

  /* ---- mutations: a sentence ---- */
  "collab.createRoom": (r) =>
    str(r.room) ? { kind: "message", text: `Created room ${str(r.room)}.`, lines: str(r.note) ? [str(r.note)!] : undefined } : null,
  "collab.setRoom": (r) => (str(r.room) ? { kind: "message", text: `This schedule is now in room ${str(r.room)}.` } : null),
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
  "comment.add": () => ({ kind: "message", text: "Comment posted." }),
  "comment.resolve": (r) => ({ kind: "message", text: r.nowResolved === false ? "Thread reopened." : "Thread resolved." }),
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
  "file.forgetRecent": (r) => ({
    kind: "message",
    text: `Removed from recent files${num(r.remaining) !== undefined ? ` — ${num(r.remaining)} left` : ""}.`,
  }),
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
  // ── Shell polish: the toolbar (ROADMAP 3.5.3), rebinding (2.9), the rail (3.5.4) ──
  // ⚠ The toolbar appearing or vanishing IS the answer, as a view change is.
  "toolbar.toggle": () => ({ kind: "quiet" }),
  "keys.unbind": (r) => {
    const u = rec(r.unbound);
    return { kind: "message", text: `Turned off ${str(u?.key) ?? "the key"} for ${str(u?.command) ?? "that command"}.` };
  },
  // The Keyboard shortcuts screen opening is the answer.
  "keys.customize": () => ({ kind: "quiet" }),
  // The rail moving IS the answer; a hide or show from the palette is said, since the
  // icon it concerns may be one the person is not looking at.
  "rail.reorder": () => ({ kind: "quiet" }),
  "rail.reset": () => ({ kind: "quiet" }),
  "rail.hide": (r) => ({ kind: "message", text: `Took ${str(r.label) ?? "the panel"} off the rail. It still opens from View ▸ Panels.` }),
  "rail.show": (r) => ({ kind: "message", text: `Put ${str(r.label) ?? "the panel"} back on the rail.` }),
  "notifications.follow": (r) => ({ kind: "message", text: `Following ${str(r.following) ?? "it"}.` }),
  "notifications.read": (r) => ({ kind: "message", text: r.marked === "all" ? "Marked every notification read." : "Marked read." }),
  "notifications.unfollow": () => ({ kind: "message", text: "Stopped following." }),
  "output.selectTemplate": () => ({ kind: "message", text: "Output template selected." }),
  "output.setTemplate": (r) => ({ kind: "message", text: `Updated the template${str(r.template) ? ` "${str(r.template)}"` : ""}.` }),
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
  // ⚠ The URL is the result — a person must be able to copy it, and the note says why now.
  "publish.link": (r) =>
    str(r.url) ? { kind: "message", text: `Published: ${str(r.url)}`, lines: str(r.note) ? [str(r.note)!] : undefined } : null,
  "publish.revoke": () => ({ kind: "message", text: "Link revoked. Anyone holding it can no longer open it." }),
  "quantity.accept": () => ({ kind: "message", text: "Accepted the new quantity." }),
  "quantity.bind": (r) => ({
    kind: "message",
    text: `Bound the row to Build's quantity${num(r.value) !== undefined ? ` — ${num(r.value)}${str(r.unit) ? ` ${str(r.unit)}` : ""}` : ""}.`,
  }),
  "resource.assign": (r) => ({ kind: "message", text: `Resource assigned.${durationNote(r)}` }),
  "resource.unassign": (r) => ({ kind: "message", text: `Assignment removed.${durationNote(r)}` }),
  "resource.update": (r) => ({ kind: "message", text: `Assignment updated.${durationNote(r)}` }),
  "resource.setDetails": (r) => ({ kind: "message", text: `Updated ${str(r.name) ?? "the resource"}.` }),
  "rules.rename": (r) => ({ kind: "message", text: `Renamed "${str(r.renamed) ?? ""}" to "${str(r.to) ?? ""}".` }),
  "rules.renameSet": (r) => ({ kind: "message", text: `Renamed the standard "${str(r.renamed) ?? ""}" to "${str(r.to) ?? ""}".` }),
  "rules.scope": (r) => ({
    kind: "message",
    text: `"${str(r.rule) ?? ""}" now applies to ${r.scopedTo === "whole row" ? "the whole row" : plural(num(r.scopedTo) ?? 0, "column")}.`,
  }),
  "rules.setViews": (r) => ({
    kind: "message",
    text: Array.isArray(r.views)
      ? `"${str(r.rule) ?? ""}" now applies only in ${(r.views as string[]).join(", ")}.`
      : `"${str(r.rule) ?? ""}" now applies in all views.`,
  }),
  "rules.setCondition": (r) => ({
    kind: "message",
    text: `"${str(r.rule) ?? ""}" now has ${plural(num(r.conditions) ?? 0, "condition")}${r.matchesEveryRow === true ? " — so it matches every row" : ""}.`,
  }),
  "rules.setFormat": (r) => ({ kind: "message", text: `Updated the format of "${str(r.rule) ?? ""}".` }),
  "schedule.defineCalendar": (r) => ({
    kind: "message",
    text: `${str(r.removed) ? "Calendar removed." : "Calendar saved."}${str(r.projectFinish) ? ` The project finishes ${str(r.projectFinish)}.` : ""}`,
  }),
  "schedule.scenario.remove": (r) => ({ kind: "message", text: `Removed the scenario "${str(r.name) ?? ""}".` }),
  "schedule.setHourPrecision": (r) => ({
    kind: "message",
    text: str(r.note) ?? (r.hourPrecision === true ? "Hour precision is on." : "Hour precision is off."),
  }),
  "settings.set": () => ({ kind: "message", text: "Setting saved." }),
  "settings.setWorkspace": (r) => ({
    kind: "message",
    text: r.cleared === true ? "Workspace setting cleared." : `Workspace setting saved${r.locked === true ? " and locked" : ""}.`,
  }),
  "row.setHammock": (r) => ({ kind: "message", text: str(r.said) ?? "Hammock endpoints updated." }),
  "row.clearHammock": (r) => ({ kind: "message", text: str(r.said) ?? "Hammock cleared — row converted back to a task." }),
};

/**
 * Strip the repository's own references from text a PERSON reads.
 *
 * ⚠⚠ Action strings cite the spec on purpose — "Costing is not enabled on this
 * project (spec.md §8.1)" — because an AGENT reads them and the clause is how it
 * finds the rule. A person has no spec.md. `productCopy.test.ts` already bans these
 * from copy the UI renders; the difference here is that the text is the ACTION's,
 * so it is cleaned at the last step before display, and agents still get it whole.
 *
 * ⚠ Found by LOOKING at a rendered refusal on 2026-09-23. It had always been on
 * screen — inside the JSON dump — and became prominent only once it was readable.
 */
export function forPeople(text: string): string {
  return text
    .replace(/\s*\((?:spec\.md\s+|plan\.md\s+)?§[\d.]+(?:\s*[^)]*)?\)/g, "") // " (spec.md §15.2)", " (§1.2)"
    .replace(/(?:spec\.md|plan\.md)\s+§[\d.]+'s\s+/g, "the ") //                "see spec.md §7.1's rules" → "see the rules"
    .replace(/\s*(?:spec\.md|plan\.md)\s+§[\d.]+/g, "") //                       any bare "spec.md §8.1"
    .replace(/\s*§[\d.]+(?:'s)?/g, "") //                                        any remaining "§3.4"
    .replace(/\s+([.,;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const cleaned = (d: Described): Described =>
  d === null
    ? null
    : d.kind === "message"
      ? { ...d, text: forPeople(d.text), ...(d.lines ? { lines: d.lines.map(forPeople) } : {}) }
      : d.kind === "error" || d.kind === "notice"
        ? { ...d, text: forPeople(d.text) }
        : d;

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

  // ⚠ `panel.*` opens its panel before returning `{ opened: <id> }`; the Board and
  // Calendar views return `{ opened | closed: "board" | "calendar" }`. On screen.
  const opened = str(r.opened) ?? str(r.closed);
  if (opened && (PANEL_IDS.has(opened) || opened === "board" || opened === "calendar")) return { kind: "quiet" };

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
