/**
 * Cross-view Studio Link resolution (§10.3 / Design Board ↔ Schedule / Submittals).
 *
 * Pure module (`model/`): imports ONLY from `./sheet` and `./suiteInterop` to satisfy `plan.md` §5.
 */

import type { Row } from "./row";
import type { Sheet } from "./sheet";
import { companionAppFor, parseDrawingRevisionBadge } from "./suiteInterop";

export interface RowBoardLink {
  readonly sheetId: string;
  readonly sheetName: string;
  readonly rowId: string;
  readonly approval?: "approved" | "revise" | "hold";
  readonly specKey?: string;
  readonly label: string;
}

export interface RowSubmittalLink {
  readonly count: number;
  readonly primaryApp: "draft" | "redline" | "pdf" | "doc";
  readonly label: string;
  readonly firstUrl?: string;
}

export interface RowStudioLinks {
  readonly board: RowBoardLink | null;
  readonly submittal: RowSubmittalLink | null;
}

const PROMOTE_FROM_BOARD_RE = /^From (?:Design|Mood) Board \(([^)]+)\)/i;

function firstTextTitle(row: Row, sheet: Sheet): string {
  const titleCol = sheet.columns[0];
  if (!titleCol) return "";
  return String(row.cells[titleCol.id] ?? "").trim();
}

function stripPromotedDecoration(title: string): { specKey: string | null; baseTitle: string } {
  let s = title.trim();
  let specKey: string | null = null;
  const keyMatch = /^\[([^\]]+)\]\s*(.+)$/.exec(s);
  if (keyMatch) {
    specKey = keyMatch[1]!.trim() || null;
    s = keyMatch[2]!.trim();
  }
  s = s.replace(/\s+[—-]\s+Submittal$/i, "").trim();
  return { specKey, baseTitle: s };
}

function formatBoardLabel(specKey?: string, approval?: "approved" | "revise" | "hold"): string {
  const mark =
    approval === "approved"
      ? "✓"
      : approval === "revise"
        ? "↻"
        : approval === "hold"
          ? "⏸"
          : "◆";
  if (specKey?.trim()) {
    return `${mark} ${specKey.trim()}`;
  }
  return `${mark} Board`;
}

function resolveBoardLink(
  row: Row,
  activeSheet: Sheet,
  allSheets: readonly Sheet[],
): RowBoardLink | null {
  const rowIdStr = String(row.id);

  // 1. Direct card on the active sheet's Design Board layout.
  const directCard = activeSheet.moodboard?.cards?.[rowIdStr];
  if (directCard && !directCard.hidden) {
    return {
      sheetId: String(activeSheet.id),
      sheetName: activeSheet.name,
      rowId: rowIdStr,
      approval: directCard.approval,
      specKey: directCard.specKey,
      label: formatBoardLabel(directCard.specKey, directCard.approval),
    };
  }

  // 2. Promoted sibling row referencing a Design Board sheet in a text/notes cell.
  let sourceBoardName: string | null = null;
  for (const val of Object.values(row.cells)) {
    if (typeof val !== "string") continue;
    const m = PROMOTE_FROM_BOARD_RE.exec(val.trim());
    if (m && m[1]) {
      sourceBoardName = m[1].trim();
      break;
    }
  }

  const rowTitle = firstTextTitle(row, activeSheet);
  const { specKey: parsedKey, baseTitle } = stripPromotedDecoration(rowTitle);
  const normalizedBase = baseTitle.toLowerCase();

  // Prioritize the explicitly referenced Design Board sheet if present.
  const candidates: Sheet[] = [];
  if (sourceBoardName) {
    for (const s of allSheets) {
      if (s.name === sourceBoardName) candidates.push(s);
    }
  }
  for (const s of allSheets) {
    if (s.name !== sourceBoardName && Object.keys(s.moodboard?.cards ?? {}).length > 0) {
      candidates.push(s);
    }
  }

  for (const sheet of candidates) {
    const cards = sheet.moodboard?.cards;
    if (!cards) continue;
    for (const cardRow of sheet.rows) {
      const card = cards[String(cardRow.id)];
      if (!card || card.hidden) continue;
      const cardTitle = firstTextTitle(cardRow, sheet).toLowerCase();
      const keyMatches = Boolean(parsedKey && card.specKey && card.specKey.trim() === parsedKey);
      const titleMatches = Boolean(normalizedBase && cardTitle && cardTitle === normalizedBase);
      if (
        (sourceBoardName && sheet.name === sourceBoardName && (keyMatches || titleMatches)) ||
        (keyMatches && (titleMatches || !normalizedBase))
      ) {
        return {
          sheetId: String(sheet.id),
          sheetName: sheet.name,
          rowId: String(cardRow.id),
          approval: card.approval,
          specKey: card.specKey,
          label: formatBoardLabel(card.specKey, card.approval),
        };
      }
    }
  }

  // Fallback: provenance note found even if target card lacks title/key match (point to board sheet's first visible card).
  if (sourceBoardName) {
    const boardSheet = allSheets.find((s) => s.name === sourceBoardName);
    if (boardSheet?.moodboard?.cards) {
      const firstVisible = Object.entries(boardSheet.moodboard.cards).find(([, c]) => !c.hidden);
      if (firstVisible) {
        const [cardRowId, card] = firstVisible;
        return {
          sheetId: String(boardSheet.id),
          sheetName: boardSheet.name,
          rowId: cardRowId,
          approval: card.approval,
          specKey: card.specKey,
          label: formatBoardLabel(card.specKey, card.approval),
        };
      }
    }
  }

  return null;
}

function classifyApp(url: string, name: string, mime?: string): "draft" | "redline" | "pdf" | "doc" {
  const lowerUrl = url.toLowerCase();
  const lowerName = name.toLowerCase();
  const lowerMime = (mime ?? "").toLowerCase();
  const comp = companionAppFor({ name, url, mime });
  if (comp?.app === "draft") return "draft";
  if (lowerUrl.startsWith("amalgative-redline://") || lowerUrl.includes("redline.amalgative.com")) {
    return "redline";
  }
  if (lowerMime === "application/pdf" || /\.pdf(?:$|\?|#)/i.test(lowerName) || /\.pdf(?:$|\?|#)/i.test(lowerUrl)) {
    return "pdf";
  }
  if (comp?.app === "redline") return "redline";
  return "doc";
}

function appBadgePrefix(app: RowSubmittalLink["primaryApp"]): string {
  switch (app) {
    case "draft":
      return "Draft";
    case "redline":
      return "Redline";
    case "pdf":
      return "PDF";
    case "doc":
      return "Submittal";
  }
}

function resolveSubmittalLink(row: Row, activeSheet: Sheet): RowSubmittalLink | null {
  const rowIdStr = String(row.id);
  const links = activeSheet.documentLinks?.[rowIdStr] ?? [];
  const attachments = (activeSheet.attachments ?? []).filter((a) => String(a.rowId) === rowIdStr);

  const items: Array<{ app: "draft" | "redline" | "pdf" | "doc"; sheetNo: string | null; url?: string }> = [];

  for (const link of links) {
    const docName = link.title?.trim() || link.url.trim();
    const app = classifyApp(link.url, docName);
    const badge = parseDrawingRevisionBadge(docName);
    const urlBadge = badge.sheetNo ? badge : parseDrawingRevisionBadge(link.url);
    const comp = companionAppFor({ name: docName, url: link.url });
    items.push({
      app,
      sheetNo: urlBadge.sheetNo,
      url: comp?.url ?? link.url,
    });
  }

  for (const att of attachments) {
    const comp = companionAppFor({ name: att.name, url: att.blobRef?.url, mime: att.mime });
    const badge = parseDrawingRevisionBadge(att.name);
    const isSubmittalDoc =
      comp !== null ||
      Boolean(badge.sheetNo) ||
      /\.(amdr|amdpub|pdf|dwg|dxf|docx?)(?:$|\?)/i.test(att.name);
    if (!isSubmittalDoc) continue;
    const app = classifyApp(att.blobRef?.url ?? "", att.name, att.mime);
    items.push({
      app,
      sheetNo: badge.sheetNo,
      url: att.blobRef?.url ?? comp?.url,
    });
  }

  if (items.length === 0) return null;

  const priority: Record<RowSubmittalLink["primaryApp"], number> = {
    draft: 0,
    redline: 1,
    pdf: 2,
    doc: 3,
  };
  items.sort((a, b) => priority[a.app] - priority[b.app]);

  const primary = items[0]!;
  const prefix = appBadgePrefix(primary.app);
  const sheetNo = items.find((i) => i.sheetNo)?.sheetNo ?? null;
  const count = items.length;
  const label = sheetNo
    ? `${prefix} ${sheetNo}${count > 1 ? ` +${count - 1}` : ""}`
    : `${prefix} (${count})`;

  return {
    count,
    primaryApp: primary.app,
    label,
    firstUrl: primary.url,
  };
}

/**
 * Resolve cross-view Design Board card & Draft/Redline submittal badges for a row.
 */
export function resolveRowStudioLinks(
  row: Row,
  activeSheet: Sheet,
  allSheets: readonly Sheet[],
): RowStudioLinks {
  return {
    board: resolveBoardLink(row, activeSheet, allSheets),
    submittal: resolveSubmittalLink(row, activeSheet),
  };
}
