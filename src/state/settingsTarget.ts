/**
 * Which Settings section to open on — a one-shot hint from an action to the panel.
 * ROADMAP 2.9: `keys.customize` opens the Keyboard shortcuts screen, which lives at
 * General ▸ Shortcuts, and Settings otherwise opens on the first group holding a
 * setting (`SettingsPanel.tsx` explains why that is not General).
 *
 * ⚠ The `viewSurfaces.ts` shape — a module-level slot, not a store — because this is
 * an instruction consumed once when the panel MOUNTS, not state anybody renders.
 * ⚠ Consumed on read, so a later plain *Settings…* opens where Settings always opens.
 */

export interface SettingsTarget {
  group: string;
  section: string;
}

let pending: SettingsTarget | null = null;

export function requestSettingsSection(target: SettingsTarget): void {
  pending = target;
}

export function takeSettingsSection(): SettingsTarget | null {
  const t = pending;
  pending = null;
  return t;
}
