/**
 * Pure contact/assignee badge helpers shared by Grid rows and Board cards.
 */

const BADGE_PALETTE = [
  "#2563eb",
  "#0d9488",
  "#7c3aed",
  "#d97706",
  "#db2777",
  "#16a34a",
  "#4f46e5",
  "#dc2626",
] as const;

export function contactInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return "?";
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0]!}${parts[parts.length - 1]![0]!}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function contactBadgeColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return BADGE_PALETTE[hash % BADGE_PALETTE.length]!;
}
