import { invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";

/**
 * Typed wrappers over the Rust command surface. All filesystem/DB access crosses
 * this bridge (plan.md §3) — the frontend never touches fs directly.
 *
 * DEV fallback: when running in a plain browser (no Tauri runtime), these degrade
 * to browser-friendly stand-ins (sample PDF via fetch, settings via localStorage)
 * so the app can be exercised without the desktop shell. Production always runs
 * inside Tauri and takes the real paths.
 *
 * ## ⚠⚠ Twelve wrappers were deleted from here on 2026-08-13
 *
 * `amedOpen`, `amedSave`, `amedSaveDoc`, `amedLoadDoc`, `amedEmbedPdf`,
 * `amedLoadPdf`, `readPdfBytes`, `readFileBytes`, `listDirectory`,
 * `parentDirectory`, `sessionLoad`, `sessionSave` — with `DirEntry`, which only
 * `listDirectory` used, and `LS_SESSION`.
 *
 * ⚠ **Every one named a Rust command that has never been registered**, so each
 * could only ever have thrown "command not found". They are Editor fork residue:
 * a `.amed` is the EDITOR's sidecar document and Sequence's file is a `.ammg`.
 * All twelve had zero callers, so this is dead code rather than broken paths —
 * ⚠ that distinction was checked before deleting, and it is the difference
 * between a tidy-up and a bug report.
 *
 * ⚠⚠ **`ipcSeam.test.ts` now enforces the seam**, because neither compiler can
 * see it: the command name is a string here and an identifier in `lib.rs`. It
 * also records the two ways the hand-run sweep got this wrong — a wrapped line
 * it could not match, and its own prose that it did.
 *
 * ⚠ Left in place deliberately, because unused is a judgement and not a defect:
 * `pickDocument`, `pickDocuments`, `pickFolder`, `pickDocumentSource`,
 * `pickAnyFile` and `base64ToArrayBuffer` have no callers either, but they work
 * — they go through the `plugin-dialog` surface, not a phantom command. ⚠ The
 * in-app chooser has superseded most of what they were for, which makes them the
 * OWNER's call to keep or cut, not a sweep's.
 */
export function hasTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const SAMPLE_PDF = "/sample.pdf";
const LS_SETTINGS = "amalgative-settings";
const LS_SECRETS = "amalgative-secrets";
const LS_PROFILES = "amalgative-profiles";
const LS_RECENT = "amalgative-recent";

/** Show a native file picker for a project (.amed) or a PDF to import. */
export async function pickDocument(): Promise<string | null> {
  if (!hasTauri()) return SAMPLE_PDF;
  const res = await openDialog({
    multiple: false,
    directory: false,
    filters: [
      { name: "Amalgative or PDF", extensions: ["amed", "pdf"] },
      { name: "Amalgative project", extensions: ["amed"] },
      { name: "PDF", extensions: ["pdf"] },
    ],
  });
  return typeof res === "string" ? res : null;
}

/**
 * Pick MANY PDFs at once — the input to every Automate/batch operation
 * (§364-390), each of which is phrased "…of multiple PDFs".
 *
 * Desktop only, deliberately: a batch reads a group of files and writes a group
 * of files, and the web build has neither real paths nor a directory to write
 * to. Returns [] there rather than a bundled sample, so the caller can say the
 * feature needs the desktop app instead of silently batching one fake document.
 */
export async function pickDocuments(): Promise<string[]> {
  if (!hasTauri()) return [];
  const res = await openDialog({
    multiple: true,
    directory: false,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (Array.isArray(res)) return res.filter((r): r is string => typeof r === "string");
  return typeof res === "string" ? [res] : [];
}



/** A picked document source: a real filesystem path (desktop native dialog) or
 *  an in-memory file the user chose via the browser input (web preview build). */
export type PickedDoc =
  | { kind: "path"; path: string }
  | { kind: "bytes"; name: string; bytes: ArrayBuffer };

/**
 * The REAL "Open": a native file dialog on the desktop (returns a path), or a
 * browser file input in the web preview (returns the chosen file's bytes, since
 * the web build has no filesystem paths). Resolves null if cancelled. Distinct
 * from {@link pickDocument}, whose web fallback silently loads the bundled sample
 * (kept for the temporary "Open Test" quick-load).
 */
export async function pickDocumentSource(): Promise<PickedDoc | null> {
  if (hasTauri()) {
    const res = await openDialog({
      multiple: false,
      directory: false,
      filters: [
        { name: "Amalgative or PDF", extensions: ["amed", "pdf"] },
        { name: "Amalgative project", extensions: ["amed"] },
        { name: "PDF", extensions: ["pdf"] },
      ],
    });
    return typeof res === "string" ? { kind: "path", path: res } : null;
  }
  // Web preview: pick a real file off disk via the browser input, read its bytes.
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf";
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => resolve({ kind: "bytes", name: f.name, bytes: reader.result as ArrayBuffer });
      reader.onerror = () => resolve(null);
      reader.readAsArrayBuffer(f);
    };
    input.click();
  });
}

/** Insert Image: pick a raster off disk (native input in both builds) and decode
 *  it to a self-contained data URL plus its natural pixel size. */
export function pickImage(): Promise<{ src: string; w: number; h: number } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/*";
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => {
        const src = reader.result as string;
        const img = new Image();
        img.onload = () => resolve({ src, w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve(null);
        img.src = src;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(f);
    };
    input.click();
  });
}

/**
 * Read an image off the system clipboard (markup-application-style paste-image) → a data
 * URL + natural pixel size, or null if the clipboard has no image / access is
 * denied. Uses the async Clipboard API (available in the browser + Tauri webview).
 */
export async function readClipboardImage(): Promise<{ src: string; w: number; h: number } | null> {
  const clip = navigator.clipboard as Clipboard & { read?: () => Promise<ClipboardItems> };
  if (!clip?.read) return null;
  let items: ClipboardItems;
  try {
    items = await clip.read();
  } catch {
    return null; // no permission or nothing readable
  }
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith("image/"));
    if (!type) continue;
    let blob: Blob;
    try {
      blob = await item.getType(type);
    } catch {
      continue;
    }
    const src = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    if (!src) continue;
    const dim = await new Promise<{ w: number; h: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth || 240, h: img.naturalHeight || 240 });
      img.onerror = () => resolve({ w: 240, h: 240 });
      img.src = src;
    });
    return { src, w: dim.w, h: dim.h };
  }
  return null;
}

/**
 * Write an image (a `data:` URL, as image markups carry) to the system
 * clipboard — the write half of `readClipboardImage`, so a Capture can be
 * pasted straight into another app. Returns false when the browser/webview
 * refuses (no permission, or no PNG support in ClipboardItem).
 *
 * The clipboard only reliably accepts PNG, so anything else is re-encoded
 * through a canvas first.
 */
export async function writeClipboardImage(dataUrl: string): Promise<boolean> {
  const clip = navigator.clipboard as Clipboard & { write?: (items: ClipboardItems) => Promise<void> };
  if (!clip?.write || typeof ClipboardItem === "undefined") return false;
  try {
    let blob: Blob;
    if (dataUrl.startsWith("data:image/png")) {
      blob = await (await fetch(dataUrl)).blob();
    } else {
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => resolve(null);
        el.src = dataUrl;
      });
      if (!img) return false;
      const c = document.createElement("canvas");
      c.width = img.naturalWidth || 1;
      c.height = img.naturalHeight || 1;
      c.getContext("2d")?.drawImage(img, 0, 0);
      const png = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, "image/png"));
      if (!png) return false;
      blob = png;
    }
    await clip.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false; // denied or unsupported — the caller reports it
  }
}








/** ArrayBuffer -> base64 (chunked to avoid call-stack limits). */
export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** base64 -> ArrayBuffer. */
export function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** Load the persisted settings JSON (config dir, or localStorage in browser). */
export async function settingsLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_SETTINGS);
  return await invoke<string | null>("settings_load");
}

/** Persist the settings JSON (config dir, or localStorage in browser). */
export async function settingsSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_SETTINGS, json);
    return;
  }
  await invoke("settings_save", { json });
}

/** Load locally-stored secrets JSON (config dir, or localStorage in browser). */
export async function secretsLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_SECRETS);
  return await invoke<string | null>("secrets_load");
}

/** Persist secrets JSON locally (never exported). */
export async function secretsSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_SECRETS, json);
    return;
  }
  await invoke("secrets_save", { json });
}

/** Load saved workspace profiles JSON (config dir, or localStorage in browser). */
export async function profilesLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_PROFILES);
  return await invoke<string | null>("profiles_load");
}

/** Persist workspace profiles JSON (config dir, or localStorage in browser). */
export async function profilesSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_PROFILES, json);
    return;
  }
  await invoke("profiles_save", { json });
}

/**
 * A named workspace-level JSON blob — config dir on desktop, localStorage in the
 * browser.
 *
 * ⚠ **Workspace level, not sheet level.** `spec.md` §12.5 wants output templates
 * branded once and applied to every project, so they cannot travel inside an
 * `.ammg` (A15); `state/outputStore.ts` records that reasoning and this is what
 * it was waiting for.
 *
 * ⚠ The name reaches a filesystem path on the Rust side, which validates it —
 * see `safe_config_name`. Keep names lowercase-slug shaped.
 *
 * ⚠ **The four pairs below (settings, secrets, profiles, recent, session) are
 * NOT migrated onto this, deliberately.** Their localStorage keys are already in
 * use on real machines, so changing them would silently lose whatever a browser
 * user has saved. Folding them in needs a key-compatibility shim, which is its
 * own change; new blobs should use this one.
 */
export async function configLoad(name: string): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(`amalgative-${name}`);
  return await invoke<string | null>("config_load", { name });
}

export async function configSave(name: string, json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(`amalgative-${name}`, json);
    return;
  }
  await invoke("config_save", { name, json });
}

/** Load the Open Recent list JSON (config dir, or localStorage in browser). */
export async function recentLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_RECENT);
  return await invoke<string | null>("recent_load");
}

/** Persist the Open Recent list JSON (config dir, or localStorage in browser). */
export async function recentSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_RECENT, json);
    return;
  }
  await invoke("recent_save", { json });
}

/** Read a text file by path (settings import). */
export async function readTextFile(path: string): Promise<string> {
  if (!hasTauri()) throw new Error("File read is unavailable outside the desktop app");
  return await invoke<string>("read_text_file", { path });
}

/** Write a text file by path (settings export). */
export async function writeTextFile(path: string, contents: string): Promise<void> {
  if (!hasTauri()) return;
  await invoke("write_text_file", { path, contents });
}

/**
 * Hand the browser a file to download — the web build's only way to give a person a file.
 *
 * ⚠⚠ **THE ONE COPY, because five hand-rolled ones got it wrong.** Each made a blob URL,
 * clicked an anchor that was never in the document and revoked the URL on the next line.
 * `platform/exportFile.ts` records why both halves are defects: some engines drop a click on
 * a detached anchor outright, and revoking synchronously races the browser's own read of the
 * blob — a download that works on a fast machine and fails on a slow one. The main schedule
 * Save on the web was one of the five (WEB_PARITY.md #9).
 *
 * ⚠ Web only. On the desktop an `<a download>` produces NO FILE AT ALL — WebKitGTK discards
 * it silently — so a desktop caller must write through Rust instead.
 */
export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Write raw bytes to a path (PDF save). In the browser, triggers a download. */
export async function writeFileBytes(path: string, bytes: Uint8Array): Promise<void> {
  if (!hasTauri()) {
    downloadBlob(path.split(/[\\/]/).pop() || "markup.pdf", new Blob([bytes as BlobPart], { type: "application/pdf" }));
    return;
  }
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  await invoke("write_file_bytes", { path, base64Data: arrayBufferToBase64(buf as ArrayBuffer) });
}

/** Read a file's raw bytes (up to 10 MiB) as base64 on desktop Tauri. */
export async function readFileBytesBase64(path: string): Promise<string> {
  if (!hasTauri()) {
    throw new Error("Filesystem path reading is only available in the desktop app.");
  }
  return invoke<string>("read_file_bytes", { path });
}

/** File picker for saving a PDF; browser returns just a filename for download. */
export async function pickSavePdf(defaultName: string): Promise<string | null> {
  if (!hasTauri()) return defaultName;
  const res = await saveDialog({
    defaultPath: defaultName,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  return typeof res === "string" ? res : null;
}

/**
 * Pick an output DIRECTORY for a multi-file save (e.g. Split Document). Returns
 * the chosen directory path on desktop, or the empty string in the web preview
 * (no filesystem — callers download each file by name instead). Null if cancelled.
 */
export async function pickSaveDirectory(): Promise<string | null> {
  if (!hasTauri()) return "";
  const res = await openDialog({ directory: true, multiple: false });
  return typeof res === "string" ? res : null;
}

/** File picker for saving a portable settings template (desktop only). */
/**
 * Save any file under a name of the user's choosing — used to extract a PDF's
 * embedded attachments (§1114 "Saves a copy of the selected file locally,
 * outside of the document it's attached to").
 *
 * No extension filter: an attachment is whatever someone embedded, and forcing
 * one would rename a `.xlsx` to `.pdf` on the way out.
 */
/**
 * Pick ANY file to attach (§1119), and read it.
 *
 * No extension filter: an attachment is whatever someone wants to embed.
 *
 * ⚠ This PICKS a path and nothing here reads it. The reader it used to name —
 * `readFileBytes`, over a `read_pdf_bytes` command — was deleted on 2026-08-13
 * because that command has never been registered on the Rust side, so calling
 * it could only ever have thrown "command not found". If an attachment ever
 * needs its bytes, add the Rust command first.
 */
export async function pickAnyFile(): Promise<string | null> {
  if (!hasTauri()) return null;
  const res = await openDialog({ multiple: false, directory: false });
  return typeof res === "string" ? res : null;
}


export async function pickSaveAnyFile(defaultName: string): Promise<string | null> {
  if (!hasTauri()) return null;
  const res = await saveDialog({ defaultPath: defaultName });
  return typeof res === "string" ? res : null;
}

export async function pickSaveJson(defaultName: string): Promise<string | null> {
  if (!hasTauri()) return null;
  const res = await saveDialog({
    defaultPath: defaultName,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  return typeof res === "string" ? res : null;
}

/** File picker for importing a settings template (desktop only). */
export async function pickOpenJson(): Promise<string | null> {
  if (!hasTauri()) return null;
  const res = await openDialog({
    multiple: false,
    directory: false,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  return typeof res === "string" ? res : null;
}

/** Save text via a native Save dialog (desktop) or a browser download. Returns
 *  true if written/downloaded, false if the user cancelled. */
export async function saveTextViaPicker(
  defaultName: string,
  ext: string,
  contents: string,
  mime = "text/plain",
): Promise<boolean> {
  if (!hasTauri()) {
    downloadBlob(defaultName, new Blob([contents], { type: mime }));
    return true;
  }
  const res = await saveDialog({ defaultPath: defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (typeof res !== "string") return false;
  await writeTextFile(res, contents);
  return true;
}

/** Read a text file the user picks. Uses a browser file input (works in both the
 *  web build and the Tauri webview). Resolves null if cancelled. */
export function pickTextFile(accept: string): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => resolve(null);
      reader.readAsText(f);
    };
    input.click();
  });
}

// ---------------------------------------------------------------------------
// §12.7's typeface — the fonts the machine already has
// ---------------------------------------------------------------------------

/** One installed family, and the files for the styles this pipeline can embed. */
export interface SystemFont {
  family: string;
  regular?: string | null;
  bold?: string | null;
  italic?: string | null;
  bold_italic?: string | null;
}

/**
 * What a scan found, INCLUDING what it refused.
 *
 * ⚠⚠ The skip counts are half the answer, not diagnostics. Every CJK font on a
 * typical Linux box is a `ttcf` collection of `OTTO` (CFF) fonts, and this
 * pipeline reads neither — `output/font.ts` parses TrueType `glyf` and
 * `output/pdf.ts` writes `/FontFile2`. Without a count, "my font is not in the
 * list" reads as a broken scan rather than as an unsupported format.
 */
export interface FontScan {
  families: SystemFont[];
  skipped_collections: number;
  skipped_cff: number;
  unreadable: number;
  roots: string[];
}

/**
 * The installed families this pipeline can embed.
 *
 * ⚠ Headers only — the Rust side reads the first 64 KB of each file, never the
 * whole thing. A font directory is hundreds of megabytes and the family name is
 * in the first few kilobytes.
 *
 * ⚠ In a plain browser this is EMPTY and says so through the counts, rather
 * than throwing: there is no way to read installed font files from a web page,
 * and the app must still plot in the shipped face.
 */
export async function fontsList(): Promise<FontScan> {
  if (!hasTauri()) return await webFontScan();
  return await invoke<FontScan>("fonts_list");
}

/*
 * ── Installed fonts in the browser: Local Font Access (Chromium) ──────────────────────────────
 *
 * ⛔ Owner's ruling, 2026-09-23 (WEB_PARITY.md #13): Chrome and Edge read the installed fonts, and
 * every other browser plots in the bundled face AND SAYS SO. Before this the web scan was an empty
 * list, and a template asking for Arial plotted in Liberation Sans without a word.
 *
 * ⚠ The browser asks the person the first time, and only from a click — so a scan that comes back
 * empty (refused, no click behind it, or no API) is not an answer to cache: `faceStore` asks again
 * on the next plot. A "path" here is `local-font:<postscript name>`, a key into the scan.
 */
interface LocalFontData {
  family: string;
  style: string;
  postscriptName: string;
  blob(): Promise<Blob>;
}
const LOCAL_FONT = "local-font:";
let localFonts = new Map<string, LocalFontData>();

/** Which of the four faces a style name is — or null for a weight this pipeline does not use. */
export function faceSlot(style: string): "regular" | "bold" | "italic" | "bold_italic" | null {
  const s = style.toLowerCase().replace(/[\s_-]+/g, " ").trim();
  if (["regular", "normal", "book", "roman", "plain"].includes(s)) return "regular";
  if (s === "bold") return "bold";
  if (s === "italic" || s === "oblique") return "italic";
  if (s === "bold italic" || s === "bold oblique") return "bold_italic";
  return null;
}

async function webFontScan(): Promise<FontScan> {
  const empty: FontScan = { families: [], skipped_collections: 0, skipped_cff: 0, unreadable: 0, roots: [] };
  const query = (globalThis as { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts;
  if (!query) return empty;
  let all: LocalFontData[];
  try {
    all = await query();
  } catch {
    return empty; // refused, or no click behind the request
  }
  localFonts = new Map(all.map((f) => [f.postscriptName, f]));
  const byFamily = new Map<string, SystemFont>();
  for (const f of all) {
    // ⚠ A family starting with "." is the OS's own (`.SF NS`, `.New York`): font menus
    // hide it and the webview refuses the name. The desktop scan drops it in
    // `src-tauri/src/commands/fonts.rs` `is_private_family`; this is the web copy.
    if (f.family.startsWith(".")) continue;
    const slot = faceSlot(f.style);
    if (!slot) continue;
    const entry = byFamily.get(f.family) ?? { family: f.family };
    entry[slot] ??= `${LOCAL_FONT}${f.postscriptName}`;
    byFamily.set(f.family, entry);
  }
  return { ...empty, families: [...byFamily.values()].filter((f) => f.regular), roots: ["this browser's installed fonts"] };
}

/**
 * One font file's bytes.
 *
 * ⚠ Base64 across the bridge, matching `write_file_bytes` — the webview's IPC is
 * JSON, so bytes travel as text either way and a second convention would be a
 * second thing to get wrong. The Rust side refuses any path outside a font
 * directory.
 */
export async function fontRead(path: string): Promise<Uint8Array | null> {
  if (!hasTauri()) {
    const f = path.startsWith(LOCAL_FONT) ? localFonts.get(path.slice(LOCAL_FONT.length)) : undefined;
    return f ? new Uint8Array(await (await f.blob()).arrayBuffer()) : null;
  }
  const b64 = await invoke<string>("font_read", { path });
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * How this build was installed — `appimage`, `windows-installer`, `macos-app`, `package`, `dev`
 * or `unknown`, from `src-tauri/src/updater.rs`'s `classify_install`.
 *
 * ⚠⚠ **Returns a bare `string`, deliberately.** `UpdatesSettings.tsx` VALIDATES it against the
 * union rather than casting, so a value the Rust side stopped producing — or a typo in a future
 * arm — lands on `unknown`, which WITHHOLDS the update button. That is the safe direction, and
 * `updaterSourceCoverage.test.ts` keeps the accepted list complete.
 */
export async function installSource(): Promise<string> {
  return invoke<string>("sequence_install_source");
}

/**
 * Tell the shell whether the open schedule has unsaved changes.
 *
 * ## ⛔⛔ THE CLOSE GUARD ASKS RUST, NOT THE WEBVIEW — and this is how Rust knows
 *
 * `src-tauri/src/closeguard.rs` holds the last value pushed here and answers
 * `WindowEvent::CloseRequested` with it. The guard moved out of the webview because the JS
 * `onCloseRequested` path could not close the window at all in `0.5.2 B`, and because Draft
 * measured that callback **attaching, reporting success and never being called** on
 * Linux/WebKitGTK. `on_window_event` is delivered by the runtime instead.
 *
 * ⚠ Pushed on every CHANGE of `dirty`, never read at close time: asking the webview during a close
 * request is a round trip inside an event the runtime is waiting on, and on a webview that never
 * answers it would hang the close rather than prevent it.
 * ⚠ A browser build has no shell to tell, so this is a no-op there rather than a throw.
 */
export async function setUnsaved(unsaved: boolean): Promise<void> {
  if (!hasTauri()) return;
  await invoke("set_unsaved", { unsaved });
}

export async function openNewWindow(): Promise<{ opened: true; mode: "desktop" | "web"; label?: string } | { opened: false; error: string }> {
  if (hasTauri()) {
    const label = await invoke<string>("open_new_window");
    return { opened: true, mode: "desktop", label };
  }
  if (typeof window !== "undefined" && typeof window.open === "function") {
    const win = window.open(window.location.href, "_blank", "noopener,noreferrer");
    if (!win) {
      return { opened: false, error: "Popup blocked while opening a new window." };
    }
    return { opened: true, mode: "web" };
  }
  return { opened: false, error: "Window creation is unavailable in this environment." };
}

/** One-shot desktop launch URI (`amalgative://` or `amalgative-sequence://`), or `null` on web. */
export async function takeLaunchDeepLink(): Promise<string | null> {
  if (!hasTauri()) return null;
  try {
    const uri = await invoke<string | null>("take_launch_deep_link");
    return typeof uri === "string" && uri.trim() ? uri.trim() : null;
  } catch {
    return null;
  }
}

export interface DesktopLanServer {
  readonly name: string;
  readonly host: string;
  readonly port: number;
  readonly url: string;
  readonly version: string | null;
  readonly path: string;
  readonly pki: boolean;
}

/** Pure-Rust RFC 6762 mDNS scan for `_amalgative._tcp.local` servers on desktop (`[]` on web). */
export async function scanLanServers(timeoutMs = 1000): Promise<DesktopLanServer[]> {
  if (!hasTauri()) return [];
  try {
    const list = await invoke<DesktopLanServer[]>("scan_lan_servers", { timeoutMs });
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
