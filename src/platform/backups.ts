/**
 * Where §19's automatic backups are KEPT — one adapter per shell.
 *
 * ⛔ Owner's ruling, 2026-09-24: desktop to the app's data folder, the web to browser storage.
 *
 * - **Desktop**: `<app data>/backups/<schedule id>/<timestamp>.amsq`, through the four Rust
 *   commands in `src-tauri/src/commands/backups.rs`. A backup is `VACUUM INTO` from the file just
 *   saved, so it carries the file's whole history and every comment, not the slice the app holds.
 * - **Web**: IndexedDB, a database of its own (`amalgative-sequence-backups`). ⚠ IndexedDB rather
 *   than the origin-private file system because every browser this build supports has it, and it
 *   holds a file's bytes and the facts the list shows in ONE record, so the list never reads a
 *   file. A backup is the bytes the save just wrote — the same `.amsq` the desktop writes.
 *   ⚠ A browser may clear site storage under pressure or when asked to; the Backups panel says so,
 *   and "Back up now" is how a person keeps a copy outside it.
 *
 * This layer only stores. WHEN to take one and WHICH to keep is `store/backups.ts` and
 * `engine/backupRetention.ts`.
 */

import { invoke } from "@tauri-apps/api/core";
import { base64ToArrayBuffer, hasTauri } from "../ipc/commands";
import { serialize } from "../io/amsq";
import { writeAmsqSqlite } from "../io/amsqSqlite";
import { loadSqlite } from "./sqlite";
import { openPath, openWebFile, type OpenedFile } from "./file";
import type { Sheet } from "../model";
import type { HistoryEntry } from "../model/history";
import type { Comment } from "../model/comment";

export interface BackupEntry {
  /** The schedule it belongs to — the sheet's id. */
  key: string;
  /** Its UTC timestamp, which is also its name. */
  id: string;
  /** On the desktop, the file. On the web, nothing a person could open by path. */
  path: string | null;
  size: number;
  /** How many rows the schedule had then. `null` when the file could not be read. */
  rows: number | null;
  /** The schedule's name then. */
  name: string | null;
}

/** What to take: the file just saved, and/or the document as it is on screen. */
export interface BackupRequest {
  key: string;
  id: string;
  /** Desktop — the path of the file just saved, copied whole. */
  sourcePath?: string | null;
  /** The document as the app serialises it, written OVER the copy (or alone, with no file). */
  docJson?: string | null;
  /** Web — the bytes the save just wrote, or the file's last-known bytes to write `docJson` over. */
  bytes?: Uint8Array | null;
  /** Web — the facts the desktop reads out of the file itself. */
  rows?: number;
  name?: string;
}

export interface BackupStorage {
  /** Said in the Backups panel: where these are. */
  readonly where: string;
  take(req: BackupRequest): Promise<BackupEntry>;
  /** One schedule's, or every schedule's when `key` is null. Unordered. */
  list(key: string | null): Promise<BackupEntry[]>;
  remove(key: string, id: string): Promise<void>;
  /** The whole file. */
  bytes(entry: BackupEntry): Promise<Uint8Array>;
}

// ── desktop ─────────────────────────────────────────────────────────────────────────────────

interface RustEntry {
  key: string;
  id: string;
  path: string;
  size: number;
  rows: number | null;
  name: string | null;
}

const desktop: BackupStorage = {
  where: "this computer's application data folder",
  take: async (req) =>
    await invoke<RustEntry>("backup_take", { key: req.key, id: req.id, source: req.sourcePath ?? null, docJson: req.docJson ?? null }),
  list: async (key) => await invoke<RustEntry[]>("backup_list", { key }),
  remove: async (key, id) => {
    await invoke("backup_delete", { key, id });
  },
  bytes: async (entry) => new Uint8Array(base64ToArrayBuffer(await invoke<string>("backup_bytes", { key: entry.key, id: entry.id }))),
};

// ── web ─────────────────────────────────────────────────────────────────────────────────────

const DB = "amalgative-sequence-backups";
const STORE = "backups";

interface Stored extends BackupEntry {
  bytes: Uint8Array;
}

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: ["key", "id"] });
      s.createIndex("byKey", "key");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const req = run(t.objectStore(STORE));
      // ⚠ Resolved on the TRANSACTION completing, not the request: a write is only durable then.
      let result: T;
      req.onsuccess = () => (result = req.result);
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error ?? req.error);
      t.onabort = () => reject(t.error ?? new Error("The browser refused to store the backup."));
    });
  } finally {
    d.close();
  }
}

const withoutBytes = ({ bytes: _b, ...e }: Stored): BackupEntry => e;

/**
 * ⚠ Needs the bytes: the web has no file to copy, so the caller hands over what the save wrote
 * (`platform/file.ts`'s `lastWrittenBytes`). For "Back up now" it also sends the document, which is
 * written over those bytes here, as a save would.
 */
const web: BackupStorage = {
  where: "this browser's storage for this site",
  take: async (req) => {
    // ⚠ The desktop's two steps, in the browser: the file as saved, then what is on screen written
    //   over it with sql.js — rows replaced, history appended, comments upserted, as a save does.
    const bytes = req.docJson ? writeAmsqSqlite(await loadSqlite(), req.docJson, req.bytes ?? null) : req.bytes;
    if (!bytes || bytes.length === 0) throw new Error("There is nothing to back up: the schedule has not been written yet.");
    const existing = await tx("readonly", (s) => s.get([req.key, req.id]));
    if (existing) throw new Error(`A backup called ${req.id} already exists.`);
    const record: Stored = { key: req.key, id: req.id, path: null, size: bytes.length, rows: req.rows ?? null, name: req.name ?? null, bytes };
    await tx("readwrite", (s) => s.add(record));
    return withoutBytes(record);
  },
  list: async (key) => {
    const all = (await tx("readonly", (s) => (key === null ? s.getAll() : s.index("byKey").getAll(key)))) as Stored[];
    return all.map(withoutBytes);
  },
  remove: async (key, id) => {
    await tx("readwrite", (s) => s.delete([key, id]));
  },
  bytes: async (entry) => {
    const got = (await tx("readonly", (s) => s.get([entry.key, entry.id]))) as Stored | undefined;
    if (!got) throw new Error("That backup is no longer in this browser's storage.");
    return got.bytes;
  },
};

/** The storage this shell uses. */
export function backupStorage(): BackupStorage {
  return hasTauri() ? desktop : web;
}

/** The document as a save would write it — for "Back up now", which includes unsaved changes. */
export function documentJson(sheet: Sheet, history: HistoryEntry[], comments: Comment[]): string {
  return serialize(sheet, undefined, history, comments);
}

/**
 * Read a backup back as a document.
 * ⚠ The returned `path` is the BACKUP's, and the caller must not adopt it — a restored document
 * that saved back into the backup folder would overwrite the very copy it came from.
 */
export async function openBackup(storage: BackupStorage, entry: BackupEntry): Promise<OpenedFile> {
  if (hasTauri() && entry.path) {
    const opened = await openPath(entry.path);
    if (!opened) throw new Error("That backup is no longer in the backups folder.");
    return opened;
  }
  return await openWebFile(`${entry.id}.amsq`, await storage.bytes(entry));
}
