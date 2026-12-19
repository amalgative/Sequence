import { defaultMoodboardLayout } from "../model/moodboard";
import type { Sheet } from "../model/sheet";
import type { MeasureText, PlottedPage } from "./draw";
import { tablePages, type PackTable } from "./packPages";
import { applyArchitecturalTitleBlock } from "./titleBlock";

export interface MeetingRecapComment {
  readonly author: string;
  readonly body: string;
  readonly at?: number;
}

export interface MeetingRecapCardItem {
  readonly sheetName: string;
  readonly rowId: string;
  readonly specKey: string;
  readonly title: string;
  readonly approval: "approved" | "revise" | "hold" | "pending";
  readonly caption: string;
  readonly comments: readonly MeetingRecapComment[];
}

export interface MeetingRecapPin {
  readonly sheetName: string;
  readonly code: string;
  readonly label: string;
  readonly color: string;
}

export interface MeetingRecapSlideNote {
  readonly label: string;
  readonly note: string;
}

export interface MeetingRecapActionItem {
  readonly priority: "high" | "medium";
  readonly status: "Revise" | "Hold" | "Note";
  readonly sheetName: string;
  readonly item: string;
  readonly detail: string;
}

export interface MeetingRecapData {
  readonly projectName: string;
  readonly clientName: string;
  readonly subtitle: string;
  readonly reviewer: string;
  readonly date: string;
  readonly counts: {
    readonly approved: number;
    readonly revise: number;
    readonly hold: number;
    readonly pending: number;
    readonly total: number;
  };
  readonly items: readonly MeetingRecapCardItem[];
  readonly pins: readonly MeetingRecapPin[];
  readonly slideNotes: readonly MeetingRecapSlideNote[];
  readonly actionItems: readonly MeetingRecapActionItem[];
}

function isDesignBoardSheet(sheet: Sheet): boolean {
  return Boolean(
    sheet.moodboard &&
      (sheet.moodboard.swatches.length > 0 ||
        sheet.moodboard.frames.length > 0 ||
        Object.keys(sheet.moodboard.cards).length > 0 ||
        (sheet.moodboard.pins?.length ?? 0) > 0 ||
        !sheet.scheduleEnabled),
  );
}

export interface CollectMeetingRecapOptions {
  readonly clientName?: string;
  readonly subtitle?: string;
  readonly reviewer?: string;
  readonly date?: string;
  readonly commentsByRow?: Readonly<Record<string, readonly MeetingRecapComment[]>>;
  readonly deckSlides?: readonly {
    readonly id: string;
    readonly label: string;
    readonly note?: string;
    readonly enabled?: boolean;
  }[];
}

/**
 * Collect Design Board decisions, review comments, callout pins, presenter notes,
 * and follow-up action items into a structured recap model.
 */
export function collectMeetingRecap(
  sheets: readonly Sheet[],
  activeSheet: Sheet,
  opts: CollectMeetingRecapOptions = {},
): MeetingRecapData {
  const boardSheets = sheets.filter(isDesignBoardSheet);
  const targets = boardSheets.length > 0 ? boardSheets : [activeSheet];
  const commentsByRow = opts.commentsByRow ?? {};

  const items: MeetingRecapCardItem[] = [];
  const pins: MeetingRecapPin[] = [];
  const actionItems: MeetingRecapActionItem[] = [];
  let approved = 0;
  let revise = 0;
  let hold = 0;
  let pending = 0;

  for (const sh of targets) {
    const mb = sh.moodboard ?? defaultMoodboardLayout();
    const titleCol = sh.columns[0];
    for (const row of sh.rows) {
      const rid = String(row.id);
      const box = mb.cards[rid];
      if (box?.hidden) continue;
      const approval = box?.approval ?? "pending";
      if (approval === "approved") approved++;
      else if (approval === "revise") revise++;
      else if (approval === "hold") hold++;
      else pending++;

      const title =
        (titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "") || "Untitled Deliverable";
      const specKey = box?.specKey?.trim() || "";
      const caption = box?.caption?.trim() || "";
      const rowComments = commentsByRow[rid] ?? [];

      items.push({
        sheetName: sh.name || "Design Board",
        rowId: rid,
        specKey,
        title,
        approval,
        caption,
        comments: rowComments,
      });

      if (approval === "revise" || approval === "hold") {
        const latest = rowComments[rowComments.length - 1];
        actionItems.push({
          priority: approval === "hold" ? "high" : "medium",
          status: approval === "hold" ? "Hold" : "Revise",
          sheetName: sh.name || "Design Board",
          item: specKey ? `[${specKey}] ${title}` : title,
          detail: latest?.body?.trim() || caption || (approval === "hold" ? "Resolve hold before issue." : "Update design per review notes."),
        });
      } else if (rowComments.length > 0) {
        const latest = rowComments[rowComments.length - 1]!;
        actionItems.push({
          priority: "medium",
          status: "Note",
          sheetName: sh.name || "Design Board",
          item: specKey ? `[${specKey}] ${title}` : title,
          detail: `${latest.author ? `${latest.author}: ` : ""}${latest.body.trim()}`,
        });
      }
    }

    for (const pin of mb.pins ?? []) {
      if (!pin.label.trim() && !pin.code.trim()) continue;
      pins.push({
        sheetName: sh.name || "Design Board",
        code: pin.code || "—",
        label: pin.label || "Callout",
        color: pin.color || "#2e7d32",
      });
    }
  }

  const slideNotes: MeetingRecapSlideNote[] = [];
  for (const sl of opts.deckSlides ?? []) {
    if (sl.enabled === false) continue;
    const note = sl.note?.trim();
    if (!note) continue;
    slideNotes.push({ label: sl.label, note });
  }

  const projectName =
    opts.subtitle?.trim() || activeSheet.name || targets[0]?.name || "Design Review";

  return {
    projectName,
    clientName: opts.clientName?.trim() || activeSheet.moodboard?.exportHeader?.clientName?.trim() || "Amalgative Sequence",
    subtitle: opts.subtitle?.trim() || activeSheet.moodboard?.exportHeader?.subtitle?.trim() || "Client Design Review Meeting Recap",
    reviewer: opts.reviewer?.trim() || "",
    date: opts.date?.trim() || new Date().toISOString().slice(0, 10),
    counts: {
      approved,
      revise,
      hold,
      pending,
      total: items.length,
    },
    items,
    pins,
    slideNotes,
    actionItems,
  };
}

function approvalLabel(a: MeetingRecapCardItem["approval"]): string {
  switch (a) {
    case "approved":
      return "Approved";
    case "revise":
      return "Revise";
    case "hold":
      return "Hold";
    default:
      return "Pending";
  }
}

/**
 * Format a meeting recap as clean Markdown suitable for email, issue logs, or client minutes.
 */
export function formatMeetingRecapMarkdown(recap: MeetingRecapData): string {
  const lines: string[] = [];
  lines.push(`# ${recap.projectName} — Meeting Recap`);
  lines.push("");
  lines.push(`- **Client / Studio:** ${recap.clientName}`);
  lines.push(`- **Date:** ${recap.date}`);
  if (recap.reviewer) lines.push(`- **Reviewer:** ${recap.reviewer}`);
  lines.push(
    `- **Summary:** ${recap.counts.approved} Approved · ${recap.counts.revise} Revise · ${recap.counts.hold} Hold · ${recap.counts.pending} Pending (${recap.counts.total} total)`,
  );
  lines.push("");

  if (recap.actionItems.length > 0) {
    lines.push("## Action Items");
    lines.push("");
    for (const a of recap.actionItems) {
      lines.push(`- [ ] **[${a.status.toUpperCase()}] ${a.item}** (${a.sheetName}) — ${a.detail}`);
    }
    lines.push("");
  }

  lines.push("## Decisions by Deliverable");
  lines.push("");
  if (recap.items.length === 0) {
    lines.push("_No deliverables recorded._");
  } else {
    lines.push("| Key | Deliverable | Board | Status | Notes / Comments |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const it of recap.items) {
      const noteParts: string[] = [];
      if (it.caption) noteParts.push(it.caption);
      for (const c of it.comments.slice(-3)) {
        noteParts.push(`${c.author ? `${c.author}: ` : ""}${c.body.replace(/\|/g, "\\|").replace(/\r?\n/g, " ")}`);
      }
      const noteStr = noteParts.join("; ").replace(/\|/g, "\\|") || "—";
      lines.push(
        `| ${it.specKey || "—"} | ${it.title.replace(/\|/g, "\\|")} | ${it.sheetName.replace(/\|/g, "\\|")} | ${approvalLabel(it.approval)} | ${noteStr} |`,
      );
    }
  }
  lines.push("");

  if (recap.pins.length > 0) {
    lines.push("## Callout Pins");
    lines.push("");
    for (const p of recap.pins) {
      lines.push(`- **#${p.code}** (${p.sheetName}): ${p.label}`);
    }
    lines.push("");
  }

  if (recap.slideNotes.length > 0) {
    lines.push("## Presenter Talking Points");
    lines.push("");
    for (const s of recap.slideNotes) {
      lines.push(`### ${s.label}`);
      lines.push(s.note);
      lines.push("");
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

export interface MeetingRecapPdfOptions {
  readonly family?: string;
  readonly measure?: MeasureText;
  readonly accent?: string;
  readonly logoDataUrl?: string | null;
  readonly size?: "A4 landscape" | "11x17 landscape";
}

export function meetingRecapTable(recap: MeetingRecapData): PackTable {
  const rows: PackTable["rows"] = [];

  for (const it of recap.items) {
    const noteParts: string[] = [];
    if (it.caption) noteParts.push(it.caption);
    for (const c of it.comments.slice(-2)) {
      noteParts.push(`${c.author ? `${c.author}: ` : ""}${c.body.replace(/\r?\n/g, " ")}`);
    }
    rows.push({
      cells: [
        it.specKey || "—",
        it.title,
        it.sheetName,
        approvalLabel(it.approval),
        noteParts.join("; ") || "—",
      ],
      bold: it.approval === "hold" || it.approval === "revise",
    });
  }

  for (const p of recap.pins) {
    rows.push({
      cells: [`#${p.code}`, p.label, p.sheetName, "Pin", "Callout annotation"],
    });
  }

  for (const s of recap.slideNotes) {
    rows.push({
      cells: ["Deck", s.label, "Presentation", "Note", s.note.replace(/\r?\n/g, " ")],
    });
  }

  return {
    title: `${recap.projectName} — Meeting Recap`,
    notes: [
      `Client: ${recap.clientName} · Date: ${recap.date}${recap.reviewer ? ` · Reviewer: ${recap.reviewer}` : ""} · ${recap.counts.approved} Approved · ${recap.counts.revise} Revise · ${recap.counts.hold} Hold · ${recap.counts.pending} Pending`,
      recap.actionItems.length > 0
        ? `Action Items: ${recap.actionItems.length} open item${recap.actionItems.length === 1 ? "" : "s"} (highlighted in bold below).`
        : "Action Items: None open.",
    ],
    columns: [
      { name: "Key", width: 0.7, align: "left" },
      { name: "Deliverable / Topic", width: 2.6, align: "left" },
      { name: "Source", width: 1.5, align: "left" },
      { name: "Decision", width: 1.0, align: "left" },
      { name: "Notes & Comments", width: 3.4, align: "left" },
    ],
    rows,
    empty: "No Design Board cards, comments, or callout pins recorded yet.",
  };
}

/**
 * Render a Meeting Recap as architectural PDF pages with perimeter border and title block.
 */
export function meetingRecapToPdfPages(
  recap: MeetingRecapData,
  opts: MeetingRecapPdfOptions = {},
): PlottedPage[] {
  const size = opts.size ?? "11x17 landscape";
  const raw = tablePages({
    table: meetingRecapTable(recap),
    style: {
      size,
      family: opts.family ?? "sans-serif",
      measure: opts.measure,
      accent: opts.accent ?? "#2e7d32",
    },
  });
  return applyArchitecturalTitleBlock(raw, {
    clientName: recap.clientName,
    title: `${recap.projectName} — Meeting Recap`,
    sheetLabel: `MR-01 · ${size.toUpperCase()}`,
    date: recap.date,
    logoDataUrl: opts.logoDataUrl,
  });
}
