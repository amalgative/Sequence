/**
 * File I/O behind the platform adapter — `plan.md` A1, §5.1.
 *
 * ⛔⛔ **Both shells write the sqlite `.amsq` since 2026-09-23.** This paragraph used to say the
 * sqlite file was desktop-only because a browser would need "a WASM engine" for it — and the owner
 * ruled that it should have one (`WEB_PARITY.md` question 1). The web reads and writes through
 * `io/amsqSqlite.ts` (sql.js), proven against Rust by fixtures in both directions. The JSON
 * container below is what the web wrote BEFORE that, and both shells still open it.
 *
 * Both shells read and write the identical document shape (`io/amsq.ts`), so a
 * file written on the web opens on the desktop and is saved as real sqlite from
 * then on. Nothing is lost crossing between them — only the container changes.
 *
 * ⚠⚠ **That paragraph was untrue until 2026-09-23** (WEB_PARITY.md #2). The desktop
 * chooser offered only `.amsq`/`.ammg`, so a web file was not even listed, and one
 * reached by "All files" went to `amsq_read`, which opened it as sqlite and failed.
 * The desktop now reads `.json` as the JSON container. ⚠ The OTHER direction is still
 * one-way: a browser cannot read sqlite, and the owner ruled on 2026-09-23 that it will
 * learn to (WASM sqlite) rather than the desktop learning to write JSON.
 */

import { downloadBlob, hasTauri } from "../ipc/commands";
import {
  fileDialogAvailable,
  requestFilePath,
  type FileFormat,
} from "../common/fileDialogRequest";
import { commentsOf, deserializeProject, historyOf, serialize, suggestedFilename, AmsqError } from "../io/amsq";
import { isSqlite, readAmsqSqlite, writeAmsqSqlite } from "../io/amsqSqlite";
import { loadSqlite } from "./sqlite";
import { forgetHandle, handleFor, isWebFileKey, keepHandle } from "./webHandles";
import type { Sheet } from "../model";
import type { HistoryEntry } from "../model/history";
import type { Comment } from "../model/comment";
import type { ScopedValue } from "../model/settingScope";

export interface OpenedFile {
  sheet: Sheet;
  /** All sheets in the project (includes `sheet`). */
  sheets?: Sheet[];
  /** Per-project settings overrides (§18.1). */
  projectSettings?: Record<string, ScopedValue>;
  /** Absolute path on desktop; the filename on the web, which has no paths. */
  path: string;
  /** True when the container was JSON rather than sqlite (web, or hand-edited). */
  json: boolean;
  /** §13.4's log, newest first. Empty for a file written before schema 4. */
  entries?: HistoryEntry[];
  /** ⚠ How many the FILE holds, which may exceed what was handed back. */
  total?: number;
  /**
   * §13.1's comments. Empty for a file written before schema 5.
   *
   * ⚠ **Not bounded, unlike `entries`, so there is no `total` beside it.** A capped
   * read would make the per-row badge lie: `commentCount` would report the newest
   * slice rather than the thread, and a row whose only comment fell outside the
   * window would show no badge at all.
   */
  comments?: Comment[];
}

async function tauri() {
  const [{ invoke }, dialog] = await Promise.all([
    import("@tauri-apps/api/core"),
    import("@tauri-apps/plugin-dialog"),
  ]);
  return { invoke, ...dialog };
}

/**
 * Every document extension the OPEN side accepts, newest first.
 *
 * ⚠⚠ **`ammg` must stay in this list.** `.ammg` was the extension of
 * `Amalgative Manage` — this product's name until 2026-08-26 — so dropping it
 * here would make every file written before that date unopenable through the
 * dialog. ⚠ The old name is quoted deliberately and must NOT be renamed
 * forward: it is a RECORD of what the product was called, not a reference to
 * what it is called now. A sweep already corrupted this very sentence once, by
 * matching line-by-line while the name was split across a line break.
 * ⚠ The READER never consults the extension at all — `io/amsq.ts` validates
 * `schemaVersion` inside the file — so this list is the whole of what "we still
 * open old files" means, and `file.test.ts` pins it.
 *
 * ⚠ Stated ONCE because it used to be stated three times: this list, Tauri's
 * filter, and the web `accept` string each carried their own copy.
 */
export const OPEN_EXTENSIONS = ["amsq", "ammg"] as const;

/** What a NEW document is saved as. Only ever one — see `OPEN_EXTENSIONS`. */
export const SAVE_EXTENSION = "amsq";

/** Tauri's own dialog filter — only reached by the fallback path now. */
const FILTER = { name: "Amalgative Sequence schedule", extensions: [...OPEN_EXTENSIONS] };

/**
 * The same thing the portable chooser understands.
 *
 * ⚠ Two shapes rather than one because they belong to different owners: `FILTER`
 * is Tauri's plugin API and `AMSQ_FORMAT` is `common/`'s, which may not import
 * anything of ours. ⚠ **`ALL_FILES` is appended by the DIALOG**, so it must not
 * be listed here — a caller that adds it would offer it twice.
 */
const AMSQ_FORMAT: FileFormat = {
  label: "Amalgative Sequence schedule",
  extensions: [...OPEN_EXTENSIONS],
};

/**
 * What the web build saves — `<name>.amsq.json`, whose extension is `json`.
 *
 * ⚠ OPEN only, and deliberately not in `OPEN_EXTENSIONS`: that list is what the
 * desktop SAVES and remembers, and a `.json` path is neither — `sheetStore` opens
 * one with no path and dirty, so the next save writes a real `.amsq` beside it.
 */
const WEB_FORMAT: FileFormat = { label: "Schedule saved by the web version", extensions: ["json"] };
const WEB_FILTER = { name: WEB_FORMAT.label, extensions: [...WEB_FORMAT.extensions] };

/** Is this path the JSON container rather than sqlite? Decided by NAME, as the chooser offers it. */
export function isJsonContainerPath(path: string): boolean {
  return /\.json$/i.test(path);
}

/**
 * Can a save write back to the file it came from, with no dialog and no download?
 *
 * ⚠⚠ **The web cannot, and autosave depended on it without asking** (WEB_PARITY.md
 * #7): once a web document was saved its download NAME stood in as a path, and every
 * autosave tick with changes handed the browser another download. ⚠ When the web gains
 * File System Access handles (owner ruling 2026-09-23: Chromium, with the download as
 * the fallback) this becomes "has a handle", not `hasTauri()`.
 */
export function canSaveInPlace(sheet?: Pick<Sheet, "id">): boolean {
  if (hasTauri()) return true;
  // ⚠ Chromium's File System Access, once a save has proved it may write (owner's ruling,
  //   2026-09-23). Not merely "has a handle": autosave runs with no click behind it, and a
  //   handle whose permission is still "prompt" cannot ask without one.
  const h = sheet ? webHandleFor(sheet) : null;
  return !!h && h.writable;
}

/**
 * Ask for a path and write. Returns the path, or null if the user cancelled.
 *
 * ⚠ **History is PASSED IN, not read from a store.** This module is the shell
 * adapter (`plan.md` §5.1) and reaching into app state from here would put a
 * dependency the wrong way round — the same reason it takes a `Sheet` rather than
 * fetching one.
 */
export async function saveAs(
  sheet: Sheet,
  history: HistoryEntry[] = [],
  comments: Comment[] = [],
  project?: { sheets?: Sheet[]; projectSettings?: Record<string, ScopedValue> },
): Promise<string | null> {
  const json = serialize(sheet, undefined, history, comments, project);
  if (hasTauri()) {
    const { invoke } = await tauri();
    /**
     * ⚠⚠ **The in-app chooser, not the native one** (adopted from
     * Draft, 2026-08-13). A GTK dialog is styled by the toolkit and
     * never by us, so it can never look like the app.
     *
     * ⚠ **Falls back to the native dialog when nothing is mounted**, rather than
     * refusing. `fileDialogAvailable()` is false before `<FileDialog/>` renders
     * and in any harness that mounts less than the whole app — and a save that
     * silently does nothing because a component is missing is far worse than one
     * that looks wrong for a moment.
     */
    const path = fileDialogAvailable()
      ? await requestFilePath({
          mode: "save",
          title: "Save schedule as",
          formats: [AMSQ_FORMAT],
          /**
           * ⚠ NO extension appended here — `suggestedFilename` already returns
           * `<name>.amsq`. Written first as `` `${suggestedFilename(sheet)}.ammg` ``
           * and the dialog offered **`Ground-floor-worked-example.amsq.amsq`**.
           * ⚠ The native fallback below passes the same value to `defaultPath`,
           * so the two paths agree rather than each having their own idea.
           */
          defaultName: suggestedFilename(sheet),
        })
      : await (await tauri()).save({
          defaultPath: suggestedFilename(sheet),
          filters: [FILTER],
        });
    if (!path) return null;
    await invoke("amsq_write", { path, docJson: json });
    return path;
  }
  // Web: hand the browser a download. There is no path to return, so the caller
  // treats the filename as the document's identity from here on.
  /**
   * ⛔ A real `.amsq` since 2026-09-23 (owner's ruling: the web learns the desktop's file), written
   * by `io/amsqSqlite.ts` OVER the bytes this schedule was opened from or last saved as — which is
   * what keeps the history and comments the app no longer holds (WEB_PARITY.md #12). It was a
   * `.amsq.json` the desktop could not open.
   */
  const name = suggestedFilename(sheet);
  const SQL = await loadSqlite();
  const picker = fsa().showSaveFilePicker;
  if (picker) {
    let handle: FileHandle;
    try {
      handle = await picker({ suggestedName: name, types: SAVE_TYPES });
    } catch (e) {
      if (isAbort(e)) return null; // cancelled — not an error, and the document stays unsaved
      throw e;
    }
    const bytes = writeAmsqSqlite(SQL, json, webBaseFor(sheet));
    await writeHandle(handle, bytes);
    rememberWebBase(sheet, bytes);
    webHandle = { sheetId: String(sheet.id), handle, writable: true, key: await keepHandle(handle).catch(() => null) };
    return handle.name;
  }
  // ⚠ Firefox and Safari: the download, as before — owner's ruling, the fallback stays.
  const bytes = writeAmsqSqlite(SQL, json, webBaseFor(sheet));
  rememberWebBase(sheet, bytes);
  downloadBlob(name, new Blob([bytes as BlobPart], { type: "application/vnd.sqlite3" }));
  return name;
}

/**
 * Write to a known path. On the web, back into the file it came from when the browser allows it
 * (File System Access), else a Save As.
 *
 * ⚠ Returns `null` when a web fallback's picker was CANCELLED, so the store does not mark the
 * document saved — telling somebody their work is saved when they cancelled is the lie the store's
 * own `saveAs` already refuses to tell.
 */
export async function saveTo(
  sheet: Sheet,
  path: string,
  history: HistoryEntry[] = [],
  comments: Comment[] = [],
  project?: { sheets?: Sheet[]; projectSettings?: Record<string, ScopedValue> },
): Promise<string | null> {
  if (!hasTauri()) {
    const h = webHandleFor(sheet);
    if (h && (h.writable || (await askToWrite(h.handle)))) {
      h.writable = true;
      /**
       * ⚠⚠ The base is the FILE, read now — not the bytes held in memory. It survives a reload
       * and anything else that wrote to the file since, which is what keeps its history.
       */
      const onDisk = new Uint8Array(await (await h.handle.getFile()).arrayBuffer());
      const bytes = writeAmsqSqlite(
        await loadSqlite(),
        serialize(sheet, undefined, history, comments, project),
        isSqlite(onDisk) ? onDisk : webBaseFor(sheet),
      );
      await writeHandle(h.handle, bytes);
      rememberWebBase(sheet, bytes);
      return path;
    }
    return await saveAs(sheet, history, comments, project);
  }
  const { invoke } = await tauri();
  await invoke("amsq_write", {
    path,
    docJson: serialize(sheet, undefined, history, comments, project),
  });
  return path;
}

export async function open(): Promise<OpenedFile | null> {
  if (hasTauri()) {
    const { invoke } = await tauri();
    // ⚠ Same split as `saveAs` above, and the same fallback for the same reason.
    let path: string | null;
    if (fileDialogAvailable()) {
      path = await requestFilePath({
        mode: "open",
        title: "Open schedule",
        formats: [AMSQ_FORMAT, WEB_FORMAT],
      });
    } else {
      const { open: openDialog } = await tauri();
      const picked = await openDialog({ multiple: false, directory: false, filters: [FILTER, WEB_FILTER] });
      path = typeof picked === "string" ? picked : null;
    }
    if (!path) return null;
    if (isJsonContainerPath(path)) {
      const text = await invoke<string>("read_text_file", { path });
      const { sheet, sheets, projectSettings } = deserializeProject(text);
      return { sheet, sheets, projectSettings, path, json: true, ...historyOf(text), comments: commentsOf(text) };
    }
    const json = await invoke<string | null>("amsq_read", { path });
    if (!json) throw new AmsqError("That file could not be read.");
    const { sheet, sheets, projectSettings } = deserializeProject(json);
    return {
      sheet,
      sheets,
      projectSettings,
      path,
      json: false,
      ...historyOf(json),
      comments: commentsOf(json),
    };
  }

  // Web: File System Access where the browser has it, so a later Save can write back to the file.
  const pickOpen = fsa().showOpenFilePicker;
  if (pickOpen) {
    let handles: FileHandle[];
    try {
      handles = await pickOpen({ multiple: false, types: OPEN_TYPES });
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
    const handle = handles[0];
    if (!handle) return null;
    const file = await handle.getFile();
    const opened = await openWebFile(file.name, new Uint8Array(await file.arrayBuffer()));
    // ⚠ Only a sqlite file is kept to save back INTO. A `.amsq.json` is the old container, and
    //   writing sqlite into a file named `.json` would make a file neither version reads by name.
    if (!opened.json) {
      webHandle = {
        sheetId: String(opened.sheet.id),
        handle,
        writable: (await permissionOf(handle)) === "granted",
        key: await keepHandle(handle).catch(() => null),
      };
    }
    return opened;
  }
  // Web without it (Firefox, Safari): a file input. A desktop `.amsq` (sqlite, decided by its
  // header) is read in the browser since 2026-09-23; a `.amsq.json` from before still opens.
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = [".json", ...OPEN_EXTENSIONS.map((e) => `.${e}`)].join(",");
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        resolve(await openWebFile(file.name, new Uint8Array(await file.arrayBuffer())));
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}

/**
 * Open a KNOWN path, with no dialog — the recent-files list (ROADMAP 2.10).
 *
 * ⚠ **Desktop only, and it says so rather than silently falling back to a file
 * picker.** A browser cannot read an arbitrary path, and a "recent file" that
 * quietly opens a chooser instead is a menu item that lies about what it does.
 */
export async function openPath(path: string, opts: { canAsk?: boolean } = {}): Promise<OpenedFile | null> {
  if (!hasTauri()) {
    if (!isWebFileKey(path)) {
      throw new AmsqError("Recent files open by path, which a browser cannot do. Use Open… , or the desktop app.");
    }
    return await openWebKey(path, opts.canAsk ?? true);
  }
  const { invoke } = await tauri();
  const json = await invoke<string | null>("amsq_read", { path });
  // A path that no longer resolves is ordinary — a moved or deleted job — and
  // the caller drops it from the list rather than showing a failure.
  if (!json) return null;
  const { sheet, sheets, projectSettings } = deserializeProject(json);
  return {
    sheet,
    sheets,
    projectSettings,
    path,
    json: false,
    ...historyOf(json),
    comments: commentsOf(json),
  };
}

/** What the UI should call this surface's save target, for menus and tooltips. */
export function fileCapabilities(): { native: boolean; extension: string; note?: string } {
  // ⚠ The web writes the same `.amsq` as the desktop since 2026-09-23; this said it saved JSON.
  return hasTauri()
    ? { native: true, extension: `.${SAVE_EXTENSION}` }
    : {
        native: false,
        extension: `.${SAVE_EXTENSION}`,
        note: fsa().showSaveFilePicker
          ? "This browser saves back into the file you chose, like the desktop app."
          : "This browser saves by downloading the file — each save is a new copy in your downloads.",
      };
}

/**
 * A file the web was handed, by name and bytes — sqlite or the old JSON container.
 * ⚠ Exported for the browser drive; the file input above is its only caller in the app.
 */
export async function openWebFile(name: string, bytes: Uint8Array): Promise<OpenedFile> {
  if (isSqlite(bytes)) {
    let json: string;
    try {
      json = readAmsqSqlite(await loadSqlite(), bytes);
    } catch (e) {
      throw new AmsqError(e instanceof Error ? e.message : String(e));
    }
    const { sheet, sheets, projectSettings } = deserializeProject(json);
    const opened = { sheet, sheets, projectSettings, path: name, json: false, ...historyOf(json), comments: commentsOf(json) };
    rememberWebBase(opened.sheet, bytes);
    return opened;
  }
  const text = new TextDecoder().decode(bytes);
  // ⚠ The JSON container carries everything in the document, so it is no base to save over.
  const { sheet, sheets, projectSettings } = deserializeProject(text);
  return { sheet, sheets, projectSettings, path: name, json: true, ...historyOf(text), comments: commentsOf(text) };
}

/**
 * The bytes the web's current schedule was opened from or last saved as — what its next save is
 * written OVER. Keyed by sheet id, so File ▸ New or opening another schedule cannot hand one
 * schedule's history to another.
 * ⚠ In memory only: after a reload the next save starts a new file from what the app holds, which
 * is what the web did before this existed. File System Access (next) reads the real file instead.
 */
let webBase: { sheetId: string; bytes: Uint8Array } | null = null;
function webBaseFor(sheet: Sheet): Uint8Array | null {
  return webBase && webBase.sheetId === String(sheet.id) ? webBase.bytes : null;
}
function rememberWebBase(sheet: Sheet, bytes: Uint8Array): void {
  webBase = { sheetId: String(sheet.id), bytes };
}

/**
 * The web's copy of what this schedule's file holds — what §19's automatic backup keeps after a
 * save (`platform/backups.ts`). `null` on the desktop, which backs up from the file itself.
 */
export function lastWrittenBytes(sheet: Pick<Sheet, "id">): Uint8Array | null {
  return webBase && webBase.sheetId === String(sheet.id) ? webBase.bytes : null;
}

/*
 * ── File System Access (Chromium) ─────────────────────────────────────────────────────────────
 *
 * ⚠ Declared here rather than taken from `lib.dom`, which does not have the pickers: they are a
 * Chromium API, and `fsa()` answering `undefined` for them IS the fallback test.
 */
interface FileHandle {
  readonly name: string;
  isSameEntry?(other: FileHandle): Promise<boolean>;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: BlobPart): Promise<void>; close(): Promise<void> }>;
  queryPermission?(d: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission?(d: { mode: "readwrite" }): Promise<PermissionState>;
}
type PickerType = { description: string; accept: Record<string, string[]> };
interface FsaWindow {
  showOpenFilePicker?: (o: { multiple: boolean; types: PickerType[] }) => Promise<FileHandle[]>;
  showSaveFilePicker?: (o: { suggestedName: string; types: PickerType[] }) => Promise<FileHandle>;
}
const fsa = (): FsaWindow => (typeof window === "undefined" ? {} : (window as unknown as FsaWindow));

const SAVE_TYPES: PickerType[] = [
  { description: "Amalgative Sequence schedule", accept: { "application/vnd.sqlite3": [".amsq"] } },
];
const OPEN_TYPES: PickerType[] = [
  { description: "Amalgative Sequence schedule", accept: { "application/vnd.sqlite3": OPEN_EXTENSIONS.map((e) => `.${e}`) } },
  { description: "Schedule saved by an earlier web version", accept: { "application/json": [".json"] } },
];

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

async function permissionOf(h: FileHandle): Promise<PermissionState> {
  return (await h.queryPermission?.({ mode: "readwrite" })) ?? "prompt";
}
/** ⚠ Asks the person — so only from a Save they clicked, never from autosave's timer. */
async function askToWrite(h: FileHandle): Promise<boolean> {
  if ((await permissionOf(h)) === "granted") return true;
  return (await h.requestPermission?.({ mode: "readwrite" })) === "granted";
}

/** ⚠ `createWritable` writes a swap file and replaces the original on `close`, so a failed write
 *  leaves the old file whole rather than half-written. */
async function writeHandle(h: FileHandle, bytes: Uint8Array): Promise<void> {
  const w = await h.createWritable();
  await w.write(bytes as BlobPart);
  await w.close();
}

/** The file the current web schedule saves back into, keyed by sheet id like `webBase`. */
let webHandle: { sheetId: string; handle: FileHandle; writable: boolean; key: string | null } | null = null;

/**
 * The Open Recent key of the file the web's current schedule came from or was saved to — what
 * `sheetStore` records instead of a path, which a browser does not have. `null` without File
 * System Access, where there is nothing to reopen.
 */
export function webRecentKeyFor(sheet: Pick<Sheet, "id">): string | null {
  return webHandleFor(sheet)?.key ?? null;
}
function webHandleFor(sheet: Pick<Sheet, "id">) {
  return webHandle && webHandle.sheetId === String(sheet.id) ? webHandle : null;
}

/**
 * Reopen a kept file by its Open Recent key.
 *
 * ⚠ `canAsk` is false at LAUNCH: the browser only lets a page ask for permission from a click, and
 * asking without one fails — so a launch that has no permission yet says what to click instead.
 * Returns `null` when the handle or the file is gone, which the store treats as "forget it".
 */
async function openWebKey(key: string, canAsk: boolean): Promise<OpenedFile | null> {
  const handle = await handleFor<FileHandle>(key);
  if (!handle) return null;
  let state = (await handle.queryPermission?.({ mode: "readwrite" })) ?? "granted";
  if (state !== "granted" && canAsk) state = (await handle.requestPermission?.({ mode: "readwrite" }).catch(() => "denied" as const)) ?? "denied";
  if (state !== "granted") {
    throw new AmsqError(
      canAsk
        ? `The browser did not allow opening ${handle.name}. Use Open… to choose it again.`
        : `To reopen ${handle.name}, choose it from File ▸ Open Recent — the browser asks before a page may open a file again.`,
    );
  }
  let file: File;
  try {
    file = await handle.getFile();
  } catch {
    await forgetHandle(key).catch(() => {});
    return null; // moved or deleted: ordinary, and the store drops the entry
  }
  const opened = await openWebFile(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!opened.json) webHandle = { sheetId: String(opened.sheet.id), handle, writable: true, key };
  return opened;
}
