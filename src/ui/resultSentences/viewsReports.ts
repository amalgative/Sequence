/**
 * Human-readable action result sentences for views, output templates, dashboards,
 * milestone maps, media, packs, snapshots, reports, formatting rules, and templates.
 */

import { mediaSizeText } from "../../model/milestoneMap";
import { fileStem, noteOf, nothingDone, num, plural, pngFile, rec, str, strings, type Rule } from "./helpers";

export const VIEWS_REPORTS_RULES: Record<string, Rule> = {
  // The action opens the plot overlay itself (`useOutputStore.openPreview`).
  "output.preview": () => ({ kind: "quiet" }),

  "rules.list": () => ({ kind: "panel", panel: "rules" }),
  "rules.listSets": () => ({ kind: "panel", panel: "rules" }),
  "rules.add": () => ({ kind: "panel", panel: "rules" }), // a new rule is edited there

  /* ---- files ---- */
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
  "output.exportSvgZip": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [
            {
              filename: `${fileStem(str(r.template) ?? "plot")}-svg.zip`,
              mime: "application/zip",
              artifact: "zip" as const,
              base64: str(r.base64),
            },
          ],
          ...noteOf(r),
        }
      : null,
  "output.exportTemplate": (r) =>
    str(r.json)
      ? {
          kind: "files",
          files: [
            {
              filename: `${fileStem(str(r.name) ?? "output-template")}.amout`,
              mime: "application/json",
              artifact: "json" as const,
              text: str(r.json)!,
            },
          ],
        }
      : null,
  "output.importTemplate": (r) =>
    str(r.name)
      ? { kind: "message", text: `Imported output template "${str(r.name)}".` }
      : null,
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
  "dashboard.exportPptx": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [
            {
              filename: `${fileStem(str(r.template) ?? "dashboard")}.pptx`,
              mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              artifact: "pptx",
              base64: str(r.base64),
            },
          ],
        }
      : null,
  "dashboard.exportJson": (r) =>
    str(r.json)
      ? { kind: "files", files: [{ filename: str(r.filename) ?? "dashboards.json", mime: "application/json", artifact: "json", text: str(r.json)! }] }
      : null,
  "dashboard.importJson": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.imported) ?? 0, "dashboard")}${num(r.skipped) ? ` (${num(r.skipped)} skipped)` : ""}.`,
  }),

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
  "map.exportPptx": (r) =>
    str(r.base64) ? { kind: "files", files: [{ filename: `${fileStem(str(r.map) ?? "milestone-map")}.pptx`, mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", artifact: "pptx", base64: str(r.base64) }] } : null,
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
  "view.setBoardFields": (r) => ({
    kind: "message",
    text: Array.isArray(r.columns) && r.columns.length > 0
      ? `Board cards now show ${(r.columns as string[]).join(", ")}.`
      : "Reset Board card fields to default.",
  }),
  "media.attach": (r) => (str(r.attached) ? { kind: "message", text: str(r.note) ?? `Attached the picture to “${str(r.row)}”.` } : null),
  "media.updatePlacement": (r) =>
    str(r.updated)
      ? {
          kind: "message",
          text: r.reset
            ? `Reset Gantt picture placement for “${str(r.name) || "picture"}”.`
            : `Updated Gantt picture placement for “${str(r.name) || "picture"}”.`,
        }
      : null,
  "media.remove": (r) => (str(r.removed) ? { kind: "message", text: `Removed ${str(r.name) ? `“${str(r.name)}”` : "the picture"} from “${str(r.row)}”. Undo brings it back.` } : null),
  "media.list": (r) => {
    const list = Array.isArray(r.media) ? (r.media as { name: string; row: string; bytes: number }[]) : [];
    return list.length
      ? { kind: "message", text: `${plural(list.length, "picture")}, ${mediaSizeText(num(r.totalBytes) ?? 0)} in the file.`, lines: list.map((m) => `${m.name || "Picture"} — on ${m.row}`) }
      : { kind: "message", text: "No pictures are attached to rows yet. Select a row and use Attach picture… in its detail panel, or on its marker on the Milestone Map." };
  },
  "row.attachFile": (r) => (str(r.attached) ? { kind: "message", text: str(r.note) ?? `Attached “${str(r.name) ?? "file"}” to “${str(r.row)}”.` } : null),
  "row.removeAttachment": (r) => (str(r.removed) ? { kind: "message", text: `Removed “${str(r.name) ?? "attachment"}” from “${str(r.row)}”. Undo brings it back.` } : null),
  "row.listAttachments": (r) => {
    const list = Array.isArray(r.attachments) ? (r.attachments as { name: string; row: string }[]) : [];
    return list.length
      ? { kind: "message", text: `${plural(list.length, "file")} attached.`, lines: list.map((a) => `${a.name} — on ${a.row}`) }
      : { kind: "message", text: "No files are attached yet. Drop a file on a row or use Attach file… in Row Detail." };
  },

  "comment.exportCsv": (r) =>
    str(r.csv)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "comments")}-comments.csv`, mime: "text/csv;charset=utf-8", artifact: "csv", text: str(r.csv) }] }
      : null,
  "documents.exportIndexCsv": (r) =>
    str(r.csv)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "documents")}-register.csv`, mime: "text/csv;charset=utf-8", artifact: "csv", text: str(r.csv) }] }
      : null,

  /* ---- §12.10 packs ------------------------------------------------------- */
  "pack.save": (r) => (str(r.saved) ? { kind: "message", text: `${r.created ? "Created" : "Saved"} the pack “${str(r.name)}” (${plural(num(r.parts) ?? 0, "part")}). Produce it to make the document.` } : null),
  "pack.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the pack “${str(r.name)}”. The packs it produced are kept; undo brings it back.` } : null),
  "pack.setSchedule": (r) => ({
    kind: "message",
    text:
      r.enabled === true
        ? `Scheduled “${str(r.name) ?? "pack"}” (${str(r.cadence) ?? "weekly"})${str(r.nextDueAt) ? `, next due ${str(r.nextDueAt)}` : ""}.`
        : `Paused scheduled delivery for “${str(r.name) ?? "pack"}”.`,
  }),
  "pack.runDue": (r) => {
    const count = num(r.count) ?? 0;
    const ran = Array.isArray(r.ran) ? (r.ran as { name?: string; error?: string }[]) : [];
    return count > 0
      ? {
          kind: "message",
          text: `Ran ${plural(count, "due report pack")}.`,
          lines: ran.map((x) => `${x.name ?? "Pack"}: ${x.error ? `error — ${x.error}` : "produced snapshot"}`),
        }
      : { kind: "message", text: "No scheduled report packs are due right now." };
  },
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
  "pack.exportPptx": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [
            {
              filename: `${fileStem(str(r.name) ?? "pack")}.pptx`,
              mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              artifact: "pptx",
              base64: str(r.base64),
            },
          ],
        }
      : null,
  "pack.exportJson": (r) =>
    str(r.json)
      ? { kind: "files", files: [{ filename: str(r.filename) ?? "packs.json", mime: "application/json", artifact: "json", text: str(r.json)! }] }
      : null,
  "pack.importJson": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.imported) ?? 0, "report pack")}${num(r.skipped) ? ` (${num(r.skipped)} skipped)` : ""}.`,
  }),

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
  "report.exportCsv": (r) =>
    typeof r.csv === "string"
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "report")}.csv`, mime: "text/csv", artifact: "csv", text: r.csv }] }
      : null,
  "report.exportXlsx": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [
            {
              filename: `${fileStem(str(r.name) ?? "report")}.xlsx`,
              mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              artifact: "xlsx",
              base64: str(r.base64),
            },
          ],
        }
      : null,
  "report.exportPdf": (r) =>
    str(r.base64)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "report")}.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }] }
      : null,
  "report.exportJson": (r) =>
    str(r.json)
      ? { kind: "files", files: [{ filename: str(r.filename) ?? "reports.json", mime: "application/json", artifact: "json", text: str(r.json)! }] }
      : null,
  "report.importJson": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.imported) ?? 0, "report")}${num(r.skipped) ? ` (${num(r.skipped)} skipped)` : ""}.`,
  }),

  "column.autoFit": (r) => ({
    kind: "message",
    text: `Auto-fitted ${plural(num(r.resized) ?? 0, "column")}.`,
  }),
  "calendar.exportPdf": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [{ filename: `${fileStem(str(r.name) ?? "calendar")}-calendar.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }],
        }
      : null,
  "calendar.exportPng": (r) => {
    const dataUrl = str(r.dataUrl);
    if (!dataUrl) return null;
    const base64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
    return {
      kind: "files",
      files: [{ filename: `${fileStem(str(r.name) ?? "calendar")}-calendar.png`, mime: "image/png", artifact: "png", base64 }],
    };
  },
  "work.exportCsv": (r) =>
    typeof r.csv === "string"
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "my-work")}-my-work.csv`, mime: "text/csv", artifact: "csv", text: r.csv }] }
      : null,
  "work.exportXlsx": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [
            {
              filename: `${fileStem(str(r.name) ?? "my-work")}-my-work.xlsx`,
              mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              artifact: "xlsx",
              base64: str(r.base64),
            },
          ],
        }
      : null,
  "portfolio.exportCsv": (r) =>
    typeof r.csv === "string"
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "portfolio")}-portfolio.csv`, mime: "text/csv", artifact: "csv", text: r.csv }] }
      : null,
  "portfolio.exportXlsx": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [
            {
              filename: `${fileStem(str(r.name) ?? "portfolio")}-portfolio.xlsx`,
              mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              artifact: "xlsx",
              base64: str(r.base64),
            },
          ],
        }
      : null,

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
  "view.rename": (r) =>
    str(r.renamed) ? { kind: "message", text: `Renamed view to "${str(r.name) ?? ""}".` } : null,
  "view.exportJson": (r) =>
    str(r.json)
      ? {
          kind: "files",
          files: [
            {
              filename: str(r.filename) ?? "views.json",
              mime: "application/json",
              artifact: "json",
              text: str(r.json)!,
            },
          ],
        }
      : null,
  "view.importJson": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.imported) ?? 0, "saved view")}${num(r.skipped) ? ` (${num(r.skipped)} skipped)` : ""}.`,
  }),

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
  "format.setRowStyle": (r) => ({
    kind: "message",
    text:
      r.clearedAll === true
        ? `Cleared custom style on ${plural(num(r.updated) ?? 0, "row")}.`
        : `Updated custom style on ${plural(num(r.updated) ?? 0, "row")}.`,
  }),
  "format.openStudio": () => ({ kind: "quiet" }),
  "format.listStyles": (r) => {
    const builtin = Array.isArray(r.builtin) ? r.builtin.length : 0;
    const custom = Array.isArray(r.custom) ? r.custom.length : 0;
    return {
      kind: "message",
      text: `${plural(builtin, "built-in style")} and ${plural(custom, "custom style")}.`,
    };
  },
  "format.saveStyle": (r) => ({
    kind: "message",
    text: `Saved custom style “${str(r.name) ?? str(r.id) ?? "style"}”.`,
  }),
  "format.deleteStyle": (r) => ({
    kind: "message",
    text: `Deleted custom style “${str(r.deleted) ?? ""}”.`,
  }),
  "format.applyStyle": (r) => ({
    kind: "message",
    text: `Applied style “${str(r.style) ?? ""}” to ${plural(num(r.updated) ?? 0, "row")}.`,
  }),

  "output.newTemplate": (r) => ({
    kind: "message",
    text: `Created template${str(r.name) ? ` "${str(r.name)}"` : ""}${str(r.pageSize) ? ` (${str(r.pageSize)})` : ""}.`,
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
  "output.selectTemplate": () => ({ kind: "message", text: "Output template selected." }),
  "output.setTemplate": (r) => ({ kind: "message", text: `Updated the template${str(r.template) ? ` "${str(r.template)}"` : ""}.` }),
  "output.addQrAnnotation": (r) => ({
    kind: "message",
    text: `Added QR annotation${str(r.qrLabel) ? ` “${str(r.qrLabel)}”` : ""} (${str(r.qrUrl) ?? ""}).`,
  }),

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
  /* ---- task templates: save and insert show their own notice, so every door says one sentence ---- */
  "taskTemplate.save": (r) => (typeof r.said === "string" ? { kind: "quiet" } : null),
  "taskTemplate.insert": (r) => (typeof r.said === "string" ? { kind: "quiet" } : null),
  "taskTemplate.list": (r) => {
    const t = Array.isArray(r.templates) ? r.templates.map(rec).filter((x): x is Record<string, unknown> => !!x) : [];
    return { kind: "message", text: plural(t.length, "task template"), lines: t.map((x) => `${str(x.name) ?? "?"} (${plural(num(x.rows) ?? 0, "row")})`) };
  },
  // A file with a Save button, from the command palette — the dialog's Export… saves it directly.
  "taskTemplate.export": (r) =>
    str(r.text) && str(r.filename)
      ? { kind: "files", files: [{ filename: str(r.filename)!, mime: "application/json", artifact: "amtask", text: str(r.text) }] }
      : null,
  "taskTemplate.import": (r) =>
    str(r.imported)
      ? {
          kind: "message",
          text: `Imported the task template "${str(r.imported)}"${str(r.renamedFrom) ? `; "${str(r.renamedFrom)}" was taken, so it has a number` : ""}. Use it from Insert ▸ From task template….`,
        }
      : null,
  "taskTemplate.rename": (r) => (str(r.renamed) ? { kind: "message", text: `Renamed the task template "${str(r.renamed)}" to "${str(r.to)}".` } : null),
  "taskTemplate.delete": (r) => (str(r.deleted) ? { kind: "message", text: `Deleted the task template "${str(r.deleted)}".` } : null),

  "columnSet.list": (r) => {
    const sets = Array.isArray(r.sets) ? r.sets : [];
    return { kind: "message", text: `${plural(sets.length, "saved column set")}.` };
  },
  "columnSet.save": (r) => ({ kind: "message", text: `Saved column set "${str(r.name) ?? ""}" (${plural(num(r.columns) ?? 0, "column")}).` }),
  "columnSet.apply": (r) => {
    const added = Array.isArray(r.added) ? r.added.length : 0;
    const conflicts = Array.isArray(r.conflicts) ? r.conflicts.length : 0;
    return {
      kind: "message",
      text: `Applied column set "${str(r.name) ?? ""}": ${plural(added, "column")} added${conflicts > 0 ? `, ${plural(conflicts, "conflict")}` : ""}.`,
    };
  },
  "columnSet.delete": (r) => ({ kind: "message", text: `Deleted column set "${str(r.name) ?? ""}".` }),
  "standards.export": (r) =>
    str(r.json)
      ? {
          kind: "files",
          files: [{ filename: str(r.filename) ?? "workspace-standards.amstd", mime: "application/json", artifact: "json", text: str(r.json) }],
        }
      : null,
  "standards.import": (r) => {
    const imp = (r.imported as Record<string, number> | undefined) ?? {};
    return {
      kind: "message",
      text: `Imported workspace standards: ${plural(imp.columnSets ?? 0, "column set")}, ${plural(imp.namedStyles ?? 0, "style")}, ${plural(imp.profiles ?? 0, "profile")}, ${plural(imp.outputTemplates ?? 0, "template")}.`,
    };
  },

  /* ---- Board / Mood Board ------------------------------------------------ */
  "board.setMode": (r) => ({ kind: "message", text: `Board switched to ${str(r.mode) === "moodboard" ? "Design Board" : "Kanban"} mode.` }),
  "board.exportCsv": (r) =>
    str(r.csv)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "board")}-board.csv`, mime: "text/csv;charset=utf-8", artifact: "csv", text: str(r.csv) }] }
      : null,
  "board.exportPdf": (r) =>
    str(r.pdfBase64)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.name) ?? "board")}-board.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.pdfBase64) }] }
      : null,
  "moodboard.placeCard": () => ({ kind: "quiet" }),
  "moodboard.addFrame": (r) => ({ kind: "message", text: `Added section frame "${str(r.title) ?? "Section"}".` }),
  "moodboard.updateFrame": () => ({ kind: "quiet" }),
  "moodboard.removeFrame": () => ({ kind: "message", text: "Removed section frame from Design Board." }),
  "moodboard.addSwatch": (r) => ({ kind: "message", text: `Added swatch "${str(r.label) ?? ""}" (${str(r.hex) ?? ""}).` }),
  "moodboard.updateSwatch": () => ({ kind: "quiet" }),
  "moodboard.removeSwatch": () => ({ kind: "message", text: "Removed swatch from Design Board." }),
  "moodboard.setBackground": (r) => ({ kind: "message", text: `Design Board backdrop set to ${str(r.background) ?? "dots"}.` }),
  "moodboard.autoArrange": (r) => ({ kind: "message", text: `Arranged ${plural(num(r.count) ?? 0, "card")} in ${str(r.style) ?? "masonry"} layout.` }),
  "moodboard.addFileCard": (r) => ({ kind: "message", text: `Pinned "${str(r.name) ?? "file"}" to the Design Board.` }),
  "moodboard.exportPdf": (r) =>
    str(r.base64)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.board) ?? "mood-board")}.pdf`, mime: "application/pdf", artifact: "pdf", base64: str(r.base64) }] }
      : null,
  "moodboard.exportSvg": (r) =>
    str(r.document)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.board) ?? "mood-board")}.svg`, mime: "image/svg+xml", artifact: "svg", text: str(r.document) }] }
      : null,
  "moodboard.exportPng": (r) =>
    str(r.dataUrl)
      ? { kind: "files", files: [{ filename: `${fileStem(str(r.board) ?? "mood-board")}.png`, mime: "image/png", artifact: "png", base64: str(r.dataUrl)!.split(",")[1] }] }
      : null,
  "moodboard.exportPptx": (r) =>
    str(r.base64)
      ? {
          kind: "files",
          files: [
            {
              filename: `${fileStem(str(r.board) ?? "mood-board")}.pptx`,
              mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              artifact: "pptx",
              base64: str(r.base64),
            },
          ],
        }
      : null,
  "moodboard.addConnector": () => ({ kind: "quiet" }),
  "moodboard.updateConnector": () => ({ kind: "quiet" }),
  "moodboard.removeConnector": () => ({ kind: "message", text: "Removed connector from Design Board." }),
  "moodboard.alignCards": (r) => ({ kind: "message", text: `Aligned ${plural(num(r.count) ?? 0, "card")} (${str(r.edge) ?? "left"}).` }),
  "moodboard.distributeCards": (r) => ({ kind: "message", text: `Distributed ${plural(num(r.count) ?? 0, "card")} (${str(r.axis) ?? "horizontal"}).` }),
  "moodboard.matchCardSize": (r) => ({ kind: "message", text: `Matched ${str(r.axis) ?? "size"} across ${plural(num(r.count) ?? 0, "card")}.` }),
  "moodboard.addStroke": () => ({ kind: "quiet" }),
  "moodboard.removeStroke": () => ({ kind: "quiet" }),
  "moodboard.clearStrokes": (r) => ({ kind: "message", text: `Cleared ${plural(num(r.cleared) ?? 0, "ink stroke")}.` }),
  "moodboard.addShape": (r) => ({ kind: "message", text: `Added ${str(r.kind) ?? "shape"} to Design Board.` }),
  "moodboard.updateShape": () => ({ kind: "quiet" }),
  "moodboard.removeShape": () => ({ kind: "message", text: "Removed shape from Design Board." }),
  "moodboard.exportTemplate": (r) =>
    str(r.json)
      ? { kind: "files", files: [{ filename: str(r.filename) ?? "mood-board.ammb", mime: "application/json", artifact: "json", text: str(r.json) }] }
      : null,
  "moodboard.importTemplate": (r) => ({
    kind: "message",
    text: `Imported Design Board template "${str(r.name) ?? ""}" (${plural(num(r.frames) ?? 0, "frame")}, ${plural(num(r.shapes) ?? 0, "shape")}).`,
  }),
  "moodboard.importPalette": (r) => ({
    kind: "message",
    text: `Imported ${plural(num(r.added) ?? 0, "swatch", "swatches")} (${plural(num(r.total) ?? 0, "swatch", "swatches")} on board).`,
  }),
  "notifications.exportCsv": (r) =>
    typeof r.csv === "string"
      ? {
          kind: "files",
          files: [
            {
              filename: str(r.filename) ?? "notifications.csv",
              mime: "text/csv",
              artifact: "csv",
              text: r.csv,
            },
          ],
        }
      : null,
  "permission.exportMatrixCsv": (r) =>
    typeof r.csv === "string"
      ? {
          kind: "files",
          files: [
            {
              filename: str(r.filename) ?? "permissions.csv",
              mime: "text/csv",
              artifact: "csv",
              text: r.csv,
            },
          ],
        }
      : null,

  "moodboard.summary": (r) => ({
    kind: "message",
    text: `Design Board (${str(r.background) ?? "dots"}): ${plural(num(r.cardCount) ?? 0, "card")}, ${plural(num(r.frameCount) ?? 0, "frame")}, ${plural(num(r.swatchCount) ?? 0, "swatch")}.`,
  }),
  "settings.exportJson": (r) =>
    typeof r.json === "string"
      ? {
          kind: "files",
          files: [
            {
              filename: str(r.filename) ?? "amalgative-sequence-settings.json",
              mime: "application/json",
              artifact: "json",
              text: r.json,
            },
          ],
          text: `Prepared settings & ${num(r.profileCount) ?? 0} profile(s) JSON export.`,
        }
      : { kind: "message", text: "Exported settings JSON." },
  "settings.importJson": (r) => ({
    kind: "message",
    text: `${r.settingsApplied ? "Applied settings" : "Updated"}${num(r.profilesImported) ? `, imported ${num(r.profilesImported)} profile(s)` : ""}.`,
  }),
  "settings.resetSection": (r) => ({
    kind: "message",
    text: `Reset ${num(r.resetCount) ?? 0} modified setting(s) in "${str(r.sectionId) ?? "section"}".`,
  }),
};
