/**
 * §19's automatic backups — WHEN one is taken, and what is kept.
 *
 * ⛔ Owner's rulings, 2026-09-24: taken automatically on save; the last 5, plus 7 daily and 4
 * weekly, pruned automatically; a restore list; "Back up now"; on/off and the counts in Settings.
 *
 * - `backupAfterSave` runs after every successful save — File ▸ Save, Save As and autosave — and
 *   copies the file just written. Settings off → nothing is taken and nothing is pruned.
 * - `backupNow` takes one from the document AS IT IS ON SCREEN, unsaved changes included, over the
 *   file's last saved copy so its history comes too.
 * - Retention runs after each take, through `engine/backupRetention.ts`'s pure rule.
 *
 * ⚠⚠ **A failed backup never fails the save.** The save has already happened and said so; a
 * backup is a second copy. The failure is kept in `useBackupStore` and the Backups panel shows it,
 * because a backup that silently stopped working is the one kind nobody finds out about until the
 * day they need it.
 * ⚠ The storage, the clock and the time zone are PARAMETERS with the real ones as defaults, so a
 * test runs the whole path — take, list, prune — against an in-memory store and a fixed clock.
 */

import { create } from "zustand";
import type { Sheet } from "../model";
import type { HistoryEntry } from "../model/history";
import type { Comment } from "../model/comment";
import { atOfBackupId, backupKeyFor, freshBackupId, selectRetained, type RetentionPolicy } from "../engine/backupRetention";
import { backupStorage, documentJson, openBackup, type BackupEntry, type BackupStorage } from "../platform/backups";
import { lastWrittenBytes, type OpenedFile } from "../platform/file";
import { hasTauri } from "../ipc/commands";
import { useSettingsStore } from "../state/settingsStore";

export type { BackupEntry } from "../platform/backups";

/** A backup as the restore list shows it: the entry, and when it was taken. */
export interface ListedBackup extends BackupEntry {
  at: number;
}

interface BackupStatus {
  /** The last backup taken or attempted, so the panel can say "last backed up …" or why not. */
  last: { at: number; id?: string; error?: string } | null;
  /** Bumped by every take and prune, so an open list knows to read again. */
  version: number;
}

export const useBackupStore = create<BackupStatus>(() => ({ last: null, version: 0 }));

export interface BackupDeps {
  storage?: BackupStorage;
  now?: () => number;
  /** Minutes EAST of UTC — the negation of `getTimezoneOffset()`. */
  offsetMinutes?: number;
}

/**
 * What every call uses when it is not handed its own — `null` means the real storage and clock.
 * ⚠ The seam the conductor's tests use: an action cannot be handed a storage, and Node has neither
 * IndexedDB nor the Rust side.
 */
let defaults: BackupDeps | null = null;
export function setBackupDeps(d: BackupDeps | null): void {
  defaults = d;
}

const deps = (given: BackupDeps = {}) => {
  const d = { ...defaults, ...given };
  const now = d.now ?? Date.now;
  return {
    storage: d.storage ?? backupStorage(),
    now,
    offset: (at: number) => d.offsetMinutes ?? -new Date(at).getTimezoneOffset(),
  };
};

/** The policy the person has set. */
export function backupPolicy(): RetentionPolicy & { enabled: boolean } {
  return useSettingsStore.getState().settings.backups;
}

/** Newest first, with the instant each was taken. A file this build did not name is listed last. */
export function sortListed(entries: readonly BackupEntry[]): ListedBackup[] {
  return entries
    .map((e) => ({ ...e, at: atOfBackupId(e.id) ?? 0 }))
    .sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}

/**
 * Apply the retention rule to one schedule's backups. Returns how many were deleted.
 * ⚠ Only files whose name this build wrote are candidates: a file somebody put in the folder by
 * hand has no instant to judge it by, and deleting what we cannot date is not ours to do.
 */
export async function prune(key: string, policy: RetentionPolicy, d: BackupDeps = {}): Promise<number> {
  const { storage, now, offset } = deps(d);
  const dated = (await storage.list(key)).flatMap((e) => {
    const at = atOfBackupId(e.id);
    return at === null ? [] : [{ ...e, at }];
  });
  const { drop } = selectRetained(dated, policy, offset(now()));
  for (const b of drop) await storage.remove(b.key, b.id);
  return drop.length;
}

async function take(
  sheet: Sheet,
  build: (key: string, id: string) => Parameters<BackupStorage["take"]>[0],
  d: BackupDeps,
): Promise<{ entry: BackupEntry; pruned: number }> {
  const { storage, now } = deps(d);
  const key = backupKeyFor(String(sheet.id));
  if (!key) throw new Error("This schedule's id cannot name a backup folder, so it cannot be backed up.");
  const at = now();
  const taken = new Set((await storage.list(key)).map((e) => e.id));
  const entry = await storage.take(build(key, freshBackupId(at, taken)));
  const pruned = await prune(key, backupPolicy(), d);
  useBackupStore.setState((s) => ({ last: { at, id: entry.id }, version: s.version + 1 }));
  return { entry, pruned };
}

export type AfterSave = { taken: BackupEntry; pruned: number } | { skipped: "off" } | { error: string };

/**
 * After a successful save. ⚠ Never throws — see the header.
 * `path` is where the save wrote: the file on the desktop, a name on the web (unused there — the
 * web backs up the bytes the save just wrote).
 */
export async function backupAfterSave(sheet: Sheet, path: string | null, d: BackupDeps = {}): Promise<AfterSave> {
  if (!backupPolicy().enabled) return { skipped: "off" };
  try {
    const { entry, pruned } = await take(
      sheet,
      (key, id) =>
        hasTauri()
          ? { key, id, sourcePath: path }
          : { key, id, bytes: lastWrittenBytes(sheet), rows: sheet.rows.length, name: sheet.name },
      d,
    );
    return { taken: entry, pruned };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    useBackupStore.setState((s) => ({ last: { at: deps(d).now(), error }, version: s.version + 1 }));
    return { error };
  }
}

/**
 * "Back up now" — the document as it is on screen, whether or not it has been saved, and whether or
 * not automatic backups are on. ⚠ Throws: here a person asked, and they are told why not.
 */
export async function backupNow(
  sheet: Sheet,
  path: string | null,
  history: HistoryEntry[],
  comments: Comment[],
  d: BackupDeps = {},
): Promise<{ entry: BackupEntry; pruned: number }> {
  const docJson = documentJson(sheet, history, comments);
  return await take(
    sheet,
    (key, id) =>
      hasTauri()
        ? { key, id, sourcePath: path, docJson }
        : { key, id, bytes: lastWrittenBytes(sheet), docJson, rows: sheet.rows.length, name: sheet.name },
    d,
  );
}

/** One schedule's backups (or every schedule's with `key` null), newest first. */
export async function listBackups(key: string | null, d: BackupDeps = {}): Promise<ListedBackup[]> {
  return sortListed(await deps(d).storage.list(key));
}

/** A backup's whole file — "Back up now" hands the person this. */
export async function backupBytes(entry: BackupEntry, d: BackupDeps = {}): Promise<Uint8Array> {
  return await deps(d).storage.bytes(entry);
}

/** Read a backup as a document. The caller opens it as a NEW one — see `sheetStore.openAsNew`. */
export async function readBackup(entry: BackupEntry, d: BackupDeps = {}): Promise<OpenedFile> {
  return await openBackup(deps(d).storage, entry);
}

/** Where backups are kept, for a person. */
export function backupsWhere(d: BackupDeps = {}): string {
  return deps(d).storage.where;
}
