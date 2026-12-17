/**
 * Cross-platform File Explorer directory adapter (`platform/` layer: imports only `ipc/`).
 *
 * Supports:
 * 1. Desktop (Tauri): native directory picker (`pickSaveDirectory`), `chooserFs.listDir`,
 *    `parentDir`, `userPlaces`, and `readFileBytesBase64` -> `data:` URLs.
 * 2. Web Browser (File System Access API): `window.showDirectoryPicker({ mode: "read" })`
 *    with hierarchical folder navigation.
 * 3. Web Fallback (`<input type="file" webkitdirectory multiple />`): builds a navigable
 *    virtual directory tree from `webkitRelativePath` in browsers without `showDirectoryPicker`.
 */

import { chooserFs } from "../ipc/chooserFs";
import { hasTauri, pickSaveDirectory, readFileBytesBase64 } from "../ipc/commands";

export type ExplorerCategory = "dir" | "image" | "pdf" | "drawing" | "schedule" | "document" | "other";

export interface ExplorerEntry {
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modified: number;
  hidden: boolean;
  ext: string;
  category: ExplorerCategory;
  mime: string;
  /** Present for browser directory handles / virtual webkitdirectory uploads. */
  file?: File;
}

export interface ExplorerPlace {
  label: string;
  path: string;
}

export interface WebDirectoryNode {
  name: string;
  path: string;
  childrenDirs: Map<string, WebDirectoryNode>;
  files: ExplorerEntry[];
}

export interface ExplorerSession {
  kind: "tauri" | "fsa" | "virtual";
  rootLabel: string;
  /** Current path (desktop POSIX/Windows path or virtual `"sub/dir"`). */
  currentPath: string;
  breadcrumbs: { label: string; path: string }[];
  entries: ExplorerEntry[];
  /** Browser `FileSystemDirectoryHandle` stack for FSA navigation. */
  fsaStack?: { label: string; handle: FileSystemDirectoryHandle }[];
  /** Virtual tree root for `<input webkitdirectory>` uploads. */
  virtualRoot?: WebDirectoryNode;
}

export const EXPLORER_LAST_DIR_KEY = "amalgative.sequence.explorerDir";

export function fileExt(name: string): string {
  const m = /\.([a-zA-Z0-9]{1,10})$/.exec(name.trim());
  return m ? m[1]!.toLowerCase() : "";
}

export function inferMime(name: string): string {
  const ext = fileExt(name);
  switch (ext) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "svg":
      return "image/svg+xml";
    case "bmp":
      return "image/bmp";
    case "avif":
      return "image/avif";
    case "pdf":
      return "application/pdf";
    case "json":
    case "amsq":
    case "ammg":
      return "application/json";
    case "csv":
      return "text/csv";
    case "txt":
    case "md":
      return "text/plain";
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    default:
      return "application/octet-stream";
  }
}

export function classifyExplorerFile(name: string, isDir = false): ExplorerCategory {
  if (isDir) return "dir";
  const ext = fileExt(name);
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "avif", "ico", "tif", "tiff"].includes(ext)) {
    return "image";
  }
  if (ext === "pdf") return "pdf";
  if (["dwg", "dxf", "rvt", "rfa", "skp", "3dm", "ifc", "amed", "dgn", "step", "stp", "iges", "igs"].includes(ext)) {
    return "drawing";
  }
  if (["amsq", "ammg", "xer", "xml", "mpp", "pp"].includes(ext)) return "schedule";
  if (["doc", "docx", "xls", "xlsx", "csv", "txt", "md", "rtf", "ppt", "pptx"].includes(ext)) return "document";
  return "other";
}

export function sortExplorerEntries(entries: readonly ExplorerEntry[]): ExplorerEntry[] {
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
  });
}

export function filterExplorerEntries(
  entries: readonly ExplorerEntry[],
  opts: { search?: string; category?: "all" | ExplorerCategory; showHidden?: boolean },
): ExplorerEntry[] {
  const q = (opts.search ?? "").trim().toLowerCase();
  const cat = opts.category ?? "all";
  const showHidden = Boolean(opts.showHidden);
  return entries.filter((e) => {
    if (!showHidden && e.hidden) return false;
    if (cat !== "all" && !e.isDir && e.category !== cat) return false;
    if (q && !e.name.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function buildDesktopBreadcrumbs(fullPath: string): { label: string; path: string }[] {
  if (!fullPath) return [];
  const norm = fullPath.replace(/\\+/g, "/").replace(/\/+$/, "");
  if (!norm) return [{ label: "/", path: "/" }];
  const parts = norm.split("/").filter(Boolean);
  const crumbs: { label: string; path: string }[] = [];
  if (fullPath.startsWith("/")) {
    crumbs.push({ label: "/", path: "/" });
    let cur = "";
    for (const part of parts) {
      cur += `/${part}`;
      crumbs.push({ label: part, path: cur });
    }
  } else {
    let cur = "";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      cur = i === 0 ? `${part}\\` : `${cur}${cur.endsWith("\\") ? "" : "\\"}${part}`;
      crumbs.push({ label: part, path: cur });
    }
  }
  return crumbs;
}

export async function getDesktopPlaces(): Promise<ExplorerPlace[]> {
  if (!hasTauri()) return [];
  try {
    const raw = await chooserFs.userPlaces();
    return raw.map(([label, path]) => ({ label, path }));
  } catch {
    return [];
  }
}

export async function openDesktopDirectory(path: string): Promise<ExplorerSession> {
  const raw = await chooserFs.listDir(path);
  const entries = sortExplorerEntries(
    raw.map((e) => ({
      id: e.path,
      name: e.name,
      path: e.path,
      isDir: e.isDir,
      size: e.size,
      modified: e.modified,
      hidden: e.hidden,
      ext: e.isDir ? "" : fileExt(e.name),
      category: classifyExplorerFile(e.name, e.isDir),
      mime: e.isDir ? "" : inferMime(e.name),
    })),
  );
  const crumbs = buildDesktopBreadcrumbs(path);
  const rootLabel = crumbs[crumbs.length - 1]?.label ?? path;
  try {
    globalThis.localStorage?.setItem(EXPLORER_LAST_DIR_KEY, path);
  } catch {
    // ignore storage limits
  }
  return {
    kind: "tauri",
    rootLabel,
    currentPath: path,
    breadcrumbs: crumbs,
    entries,
  };
}

export async function pickDesktopFolder(): Promise<ExplorerSession | null> {
  if (!hasTauri()) return null;
  const picked = await pickSaveDirectory();
  if (!picked) return null;
  return openDesktopDirectory(picked);
}

interface ShowDirectoryPickerWindow {
  showDirectoryPicker?: (opts?: { mode?: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandle>;
}

export function supportsBrowserDirectoryPicker(): boolean {
  return typeof window !== "undefined" && typeof (window as unknown as ShowDirectoryPickerWindow).showDirectoryPicker === "function";
}

async function listFsaHandle(
  stack: { label: string; handle: FileSystemDirectoryHandle }[],
): Promise<ExplorerSession> {
  const current = stack[stack.length - 1]!;
  const out: ExplorerEntry[] = [];
  const dirHandle = current.handle as FileSystemDirectoryHandle & {
    values: () => AsyncIterable<FileSystemHandle>;
  };
  for await (const child of dirHandle.values()) {
    const isDir = child.kind === "directory";
    const name = child.name;
    const prefix = stack.map((s) => s.label).join("/");
    const entryPath = `${prefix}/${name}`;
    if (isDir) {
      out.push({
        id: entryPath,
        name,
        path: entryPath,
        isDir: true,
        size: 0,
        modified: 0,
        hidden: name.startsWith("."),
        ext: "",
        category: "dir",
        mime: "",
      });
    } else {
      let fileObj: File | undefined;
      let size = 0;
      let modified = 0;
      let mime = inferMime(name);
      try {
        fileObj = await (child as FileSystemFileHandle).getFile();
        size = fileObj.size;
        modified = fileObj.lastModified;
        if (fileObj.type) mime = fileObj.type;
      } catch {
        // Skip unreadable metadata safely
      }
      out.push({
        id: entryPath,
        name,
        path: entryPath,
        isDir: false,
        size,
        modified,
        hidden: name.startsWith("."),
        ext: fileExt(name),
        category: classifyExplorerFile(name, false),
        mime,
        ...(fileObj ? { file: fileObj } : {}),
      });
    }
  }
  return {
    kind: "fsa",
    rootLabel: stack[0]!.label,
    currentPath: stack.map((s) => s.label).join("/"),
    breadcrumbs: stack.map((s, i) => ({
      label: s.label,
      path: stack.slice(0, i + 1).map((x) => x.label).join("/"),
    })),
    entries: sortExplorerEntries(out),
    fsaStack: stack,
  };
}

export async function pickBrowserFsaFolder(): Promise<ExplorerSession | null> {
  const win = window as unknown as ShowDirectoryPickerWindow;
  if (typeof win.showDirectoryPicker !== "function") return null;
  const handle = await win.showDirectoryPicker({ mode: "read" });
  return listFsaHandle([{ label: handle.name, handle }]);
}

export async function enterFsaSubdir(session: ExplorerSession, dirName: string): Promise<ExplorerSession | null> {
  if (session.kind !== "fsa" || !session.fsaStack?.length) return null;
  const current = session.fsaStack[session.fsaStack.length - 1]!;
  const sub = await current.handle.getDirectoryHandle(dirName);
  return listFsaHandle([...session.fsaStack, { label: dirName, handle: sub }]);
}

export async function navigateFsaBreadcrumb(session: ExplorerSession, index: number): Promise<ExplorerSession | null> {
  if (session.kind !== "fsa" || !session.fsaStack?.length) return null;
  const sliced = session.fsaStack.slice(0, Math.max(1, index + 1));
  return listFsaHandle(sliced);
}

/** Build a navigable virtual directory tree from browser `<input type="file" webkitdirectory>` files. */
export function buildVirtualTree(
  files: readonly { name: string; size: number; lastModified?: number; type?: string; webkitRelativePath?: string; fileRef?: File }[],
): WebDirectoryNode {
  const firstRel = files[0]?.webkitRelativePath?.split("/")[0]?.trim() || "Folder";
  const root: WebDirectoryNode = { name: firstRel, path: "", childrenDirs: new Map(), files: [] };

  for (const f of files) {
    const rawRel = (f.webkitRelativePath || f.name).replace(/^\/+/, "");
    const parts = rawRel.split("/").filter(Boolean);
    const relInsideRoot = parts.length > 1 && parts[0] === root.name ? parts.slice(1) : parts;
    const leafName = relInsideRoot[relInsideRoot.length - 1] || f.name;
    let node = root;
    let curPath = "";
    for (let i = 0; i < relInsideRoot.length - 1; i++) {
      const seg = relInsideRoot[i]!;
      curPath = curPath ? `${curPath}/${seg}` : seg;
      let child = node.childrenDirs.get(seg);
      if (!child) {
        child = { name: seg, path: curPath, childrenDirs: new Map(), files: [] };
        node.childrenDirs.set(seg, child);
      }
      node = child;
    }
    const entryPath = node.path ? `${node.path}/${leafName}` : leafName;
    node.files.push({
      id: `${root.name}/${entryPath}`,
      name: leafName,
      path: entryPath,
      isDir: false,
      size: f.size,
      modified: f.lastModified ?? 0,
      hidden: leafName.startsWith("."),
      ext: fileExt(leafName),
      category: classifyExplorerFile(leafName, false),
      mime: f.type || inferMime(leafName),
      ...(f.fileRef ? { file: f.fileRef } : f instanceof File ? { file: f } : {}),
    });
  }
  return root;
}

export function listVirtualNode(root: WebDirectoryNode, subPath: string): ExplorerSession {
  const parts = subPath ? subPath.split("/").filter(Boolean) : [];
  let node = root;
  const crumbs: { label: string; path: string }[] = [{ label: root.name, path: "" }];
  let acc = "";
  for (const seg of parts) {
    const next = node.childrenDirs.get(seg);
    if (!next) break;
    node = next;
    acc = acc ? `${acc}/${seg}` : seg;
    crumbs.push({ label: seg, path: acc });
  }
  const dirEntries: ExplorerEntry[] = [...node.childrenDirs.values()].map((d) => ({
    id: `${root.name}/${d.path}`,
    name: d.name,
    path: d.path,
    isDir: true,
    size: 0,
    modified: 0,
    hidden: d.name.startsWith("."),
    ext: "",
    category: "dir",
    mime: "",
  }));
  return {
    kind: "virtual",
    rootLabel: root.name,
    currentPath: node.path,
    breadcrumbs: crumbs,
    entries: sortExplorerEntries([...dirEntries, ...node.files]),
    virtualRoot: root,
  };
}

export function openVirtualDirectoryFromFileList(files: FileList | File[]): ExplorerSession {
  const list = Array.from(files);
  const root = buildVirtualTree(
    list.map((file) => ({
      name: file.name,
      size: file.size,
      lastModified: file.lastModified,
      type: file.type,
      webkitRelativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      fileRef: file,
    })),
  );
  return listVirtualNode(root, "");
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result ?? ""));
    fr.onerror = () => reject(fr.error ?? new Error("Failed to read file."));
    fr.readAsDataURL(file);
  });
}

export async function readExplorerEntryDataUrl(entry: ExplorerEntry): Promise<string> {
  if (entry.isDir) throw new Error("Cannot read a folder as file data.");
  if (entry.file) return fileToDataUrl(entry.file);
  if (hasTauri()) {
    const b64 = await readFileBytesBase64(entry.path);
    const mime = entry.mime || inferMime(entry.name);
    return `data:${mime};base64,${b64}`;
  }
  throw new Error(`No readable file handle for "${entry.name}".`);
}

export async function navigateUpDirectory(session: ExplorerSession): Promise<ExplorerSession | null> {
  if (session.kind === "tauri") {
    const parent = await chooserFs.parentDir(session.currentPath);
    if (!parent || parent === session.currentPath) return null;
    return openDesktopDirectory(parent);
  }
  if (session.kind === "fsa") {
    if (!session.fsaStack || session.fsaStack.length <= 1) return null;
    return navigateFsaBreadcrumb(session, session.fsaStack.length - 2);
  }
  if (session.kind === "virtual" && session.virtualRoot) {
    if (!session.currentPath) return null;
    const parts = session.currentPath.split("/").filter(Boolean);
    parts.pop();
    return listVirtualNode(session.virtualRoot, parts.join("/"));
  }
  return null;
}

export function isDesktopExplorer(): boolean {
  return hasTauri();
}
