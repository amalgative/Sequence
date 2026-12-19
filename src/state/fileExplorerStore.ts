/**
 * Reactive state and drag-and-drop transfer channel for the File Explorer rail panel.
 *
 * Keeps `state/` free of `platform/` imports (`plan.md` §5): panel UI (`ui/`) loads
 * directory sessions through `platform/fileExplorer.ts` and stores them here, while
 * `BoardView` / `MoodboardView` (`render/`) consume dropped explorer files through
 * the registered loader callback.
 */

import { create } from "zustand";

export interface DraggedExplorerFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  readDataUrl: () => Promise<string>;
}

let activeDraggedFile: DraggedExplorerFile | null = null;

export const EXPLORER_DRAG_MIME = "application/x-amalgative-explorer-file";

export function setDraggedExplorerFile(payload: DraggedExplorerFile | null): void {
  activeDraggedFile = payload;
}

export function getDraggedExplorerFile(): DraggedExplorerFile | null {
  return activeDraggedFile;
}

export function consumeDraggedExplorerFile(): DraggedExplorerFile | null {
  const cur = activeDraggedFile;
  activeDraggedFile = null;
  return cur;
}

export type AttachmentSaver = (name: string, dataUrl: string, mime: string) => Promise<boolean>;

let registeredAttachmentSaver: AttachmentSaver | null = null;

export function registerAttachmentSaver(saver: AttachmentSaver | null): void {
  registeredAttachmentSaver = saver;
}

export async function saveAttachedFile(name: string, dataUrl: string, mime: string): Promise<boolean> {
  if (!registeredAttachmentSaver) return false;
  return registeredAttachmentSaver(name, dataUrl, mime);
}

export type ExplorerScheduleTarget =
  | { kind: "path"; path: string; name: string }
  | { kind: "bytes"; name: string; readBytes: () => Promise<Uint8Array> };

export type ScheduleOpener = (target: ExplorerScheduleTarget) => Promise<boolean>;

let registeredScheduleOpener: ScheduleOpener | null = null;

export function registerScheduleOpener(opener: ScheduleOpener | null): void {
  registeredScheduleOpener = opener;
}

export async function openExplorerSchedule(target: ExplorerScheduleTarget): Promise<boolean> {
  if (!registeredScheduleOpener) return false;
  return registeredScheduleOpener(target);
}

export type WatchedFileReader = (path: string) => Promise<string | null>;

let registeredWatchedFileReader: WatchedFileReader | null = null;

export function registerWatchedFileReader(reader: WatchedFileReader | null): void {
  registeredWatchedFileReader = reader;
}

export async function readWatchedFileDataUrl(path: string): Promise<string | null> {
  if (!registeredWatchedFileReader) return null;
  return registeredWatchedFileReader(path);
}

export type ExplorerSortField = "name" | "modified" | "size";
export type ExplorerViewMode = "list" | "grid";

export interface WatchedFolderFile {
  readonly name: string;
  readonly path: string;
  readonly modifiedAt?: number;
  readonly size?: number;
}

interface FileExplorerUiState {
  search: string;
  category: "all" | "image" | "pdf" | "drawing" | "schedule" | "document" | "other";
  showHidden: boolean;
  viewMode: ExplorerViewMode;
  sortBy: ExplorerSortField;
  sortDir: "asc" | "desc";
  watchedFolderPath: string | null;
  watchedFiles: readonly WatchedFolderFile[];
  setSearch: (search: string) => void;
  setCategory: (category: FileExplorerUiState["category"]) => void;
  setShowHidden: (show: boolean) => void;
  setViewMode: (mode: ExplorerViewMode) => void;
  setSortBy: (sortBy: ExplorerSortField) => void;
  setSortDir: (sortDir: "asc" | "desc") => void;
  setWatchedFolder: (path: string | null, files: readonly WatchedFolderFile[]) => void;
}

export const useFileExplorerStore = create<FileExplorerUiState>((set) => ({
  search: "",
  category: "all",
  showHidden: false,
  viewMode: "list",
  sortBy: "name",
  sortDir: "asc",
  watchedFolderPath: null,
  watchedFiles: [],
  setSearch: (search) => set({ search }),
  setCategory: (category) => set({ category }),
  setShowHidden: (showHidden) => set({ showHidden }),
  setViewMode: (viewMode) => set({ viewMode }),
  setSortBy: (sortBy) => set({ sortBy }),
  setSortDir: (sortDir) => set({ sortDir }),
  setWatchedFolder: (watchedFolderPath, watchedFiles) => set({ watchedFolderPath, watchedFiles }),
}));
