/**
 * Command Palette filtering and relevance ranking.
 *
 * Prioritizes exact title/name hits, prefix matches, and word-boundary matches over weak
 * substring or fuzzy matches (so e.g. searching "Board" ranks "Board" / "view.board" above
 * "Keyboard shortcuts").
 */

function fuzzySubsequence(needle: string, haystack: string): boolean {
  if (!needle) return true;
  const n = needle.toLowerCase();
  const h = haystack.toLowerCase();
  let i = 0;
  for (const ch of h) {
    if (ch === n[i]) i++;
    if (i === n.length) return true;
  }
  return false;
}

function hasWordBoundaryMatch(text: string, queryLower: string): boolean {
  const lower = text.toLowerCase();
  let idx = lower.indexOf(queryLower);
  while (idx >= 0) {
    if (idx === 0) return true;
    const prev = text[idx - 1]!;
    const curr = text[idx]!;
    if (/[\s.\-/_]/.test(prev) || (prev === prev.toLowerCase() && curr === curr.toUpperCase() && curr !== curr.toLowerCase())) {
      return true;
    }
    idx = lower.indexOf(queryLower, idx + 1);
  }
  return false;
}

export interface CommandLike {
  name: string;
  title: string;
  localizedTitle?: string;
  summary: string;
  localizedSummary?: string;
  description: string;
}

export function scoreCommandMatch(tool: CommandLike, query: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const title = tool.title.toLowerCase();
  const locTitle = (tool.localizedTitle ?? "").toLowerCase();
  const name = tool.name.toLowerCase();
  if (title === q || locTitle === q || name === q) return 0;
  if (title.startsWith(q) || locTitle.startsWith(q) || name.startsWith(q)) return 1;
  if (
    hasWordBoundaryMatch(tool.title, q) ||
    (tool.localizedTitle && hasWordBoundaryMatch(tool.localizedTitle, q)) ||
    hasWordBoundaryMatch(tool.name, q)
  ) {
    return 2;
  }
  if (title.includes(q) || locTitle.includes(q) || name.includes(q)) return 3;
  if (tool.summary.toLowerCase().includes(q) || (tool.localizedSummary ?? "").toLowerCase().includes(q)) return 4;
  if (
    fuzzySubsequence(q, tool.title) ||
    (tool.localizedTitle && fuzzySubsequence(q, tool.localizedTitle)) ||
    fuzzySubsequence(q, tool.name)
  ) {
    return 5;
  }
  if (tool.description.toLowerCase().includes(q)) return 6;
  return null;
}

export function filterAndRankCommands<T extends CommandLike>(tools: readonly T[], query: string): T[] {
  if (!query.trim()) return [...tools];
  const scored: Array<{ tool: T; rank: number; index: number }> = [];
  for (let i = 0; i < tools.length; i++) {
    const tool = tools[i]!;
    const rank = scoreCommandMatch(tool, query);
    if (rank !== null) scored.push({ tool, rank, index: i });
  }
  scored.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.index - b.index));
  return scored.map((s) => s.tool);
}

export const COMMAND_CATEGORIES = ["all", "schedule", "views", "exports", "panels"] as const;
export type CommandCategory = (typeof COMMAND_CATEGORIES)[number];

export function categoryOfCommand(name: string): Exclude<CommandCategory, "all"> {
  if (/\.export|export[A-Z]|saveAs|pdf|xlsx|csv|pptx|json/i.test(name)) return "exports";
  if (name.startsWith("view.") || name.startsWith("filter.") || name.startsWith("calendar.") || name.startsWith("network.") || name.startsWith("moodboard.") || name.startsWith("dashboard.") || name.startsWith("report.") || name.startsWith("pack.")) {
    return "views";
  }
  if (name.startsWith("panel.") || name.startsWith("workspace.") || name.startsWith("settings.") || name.startsWith("help.") || name.startsWith("permission.") || name.startsWith("search.")) {
    return "panels";
  }
  return "schedule";
}

export function filterCommandsByCategory<T extends CommandLike>(
  tools: readonly T[],
  category: CommandCategory,
): T[] {
  if (category === "all") return [...tools];
  return tools.filter((t) => categoryOfCommand(t.name) === category);
}
