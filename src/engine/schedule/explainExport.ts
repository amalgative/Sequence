export interface WhyExplanationPredecessor {
  rowId: string;
  label: string;
  detail: string;
}

export interface WhyExplanationHop {
  rowId: string;
  label: string;
  critical: boolean;
  link?: string;
}

export interface WhyExplanationExportInput {
  sheetName: string;
  rowId: string;
  rowNumber: number;
  rowName: string;
  start: string;
  finish: string;
  critical: boolean;
  totalFloat: number | null;
  freeFloat: number | null;
  drivenBy: string;
  otherPredecessors: WhyExplanationPredecessor[];
  constraint?: string | null;
  calendar: string;
  resourceCalendars?: string[];
  pauseLines?: string[];
  chainSummary: string;
  chainHops: WhyExplanationHop[];
}

export function formatWhyExplanationMarkdown(input: WhyExplanationExportInput): string {
  const lines: string[] = [
    `# Row ${input.rowNumber}: ${input.rowName} — Schedule Explanation`,
    "",
    `- **Schedule:** ${input.sheetName}`,
    `- **Dates:** ${input.start} → ${input.finish}`,
    `- **Critical:** ${input.critical ? "Yes" : "No"}`,
    `- **Total float:** ${input.totalFloat === null ? "N/A (finished)" : `${input.totalFloat}d`}`,
    `- **Free float:** ${input.freeFloat === null ? "N/A (finished)" : `${input.freeFloat}d`}`,
    `- **Driven by:** ${input.drivenBy}`,
  ];
  if (input.otherPredecessors.length > 0) {
    lines.push(
      `- **Other predecessors:** ${input.otherPredecessors.map((p) => `${p.label} (${p.detail})`).join(", ")}`,
    );
  }
  if (input.constraint) {
    lines.push(`- **Constraint:** ${input.constraint}`);
  }
  lines.push(`- **Calendar:** ${input.calendar}`);
  if (input.resourceCalendars && input.resourceCalendars.length > 0) {
    lines.push(`- **Resource calendars:** ${input.resourceCalendars.join("; ")}`);
  }
  if (input.pauseLines && input.pauseLines.length > 0) {
    lines.push(`- **Pauses:** ${input.pauseLines.join("; ")}`);
  }
  lines.push("", `## Forward Driving Chain`, "", input.chainSummary);
  if (input.chainHops.length > 0) {
    lines.push("");
    input.chainHops.forEach((h, i) => {
      const linkPrefix = i > 0 && h.link ? `${h.link} ` : "";
      lines.push(`${i + 1}. ${linkPrefix}${h.label}${h.critical ? " [critical]" : ""}`);
    });
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function formatWhyExplanationJson(input: WhyExplanationExportInput): string {
  return JSON.stringify(
    {
      version: 1,
      ...input,
    },
    null,
    2,
  );
}
