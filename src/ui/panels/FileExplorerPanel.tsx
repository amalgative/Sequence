/**
 * File Explorer rail panel (`files`) — point Sequence at a local folder (desktop Tauri
 * or browser File System Access / webkitdirectory fallback), browse subfolders, search
 * & filter by file type, and drag or click to pin images, PDFs, and drawings directly
 * onto the Mood Board / Design Board or attach them to any schedule row.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  enterFsaSubdir,
  EXPLORER_LAST_DIR_KEY,
  filterExplorerEntries,
  getDesktopPlaces,
  isDesktopExplorer,
  listVirtualNode,
  navigateFsaBreadcrumb,
  navigateUpDirectory,
  openDesktopDirectory,
  openVirtualDirectoryFromFileList,
  pickBrowserFsaFolder,
  pickDesktopFolder,
  readExplorerEntryDataUrl,
  supportsBrowserDirectoryPicker,
  type ExplorerCategory,
  type ExplorerEntry,
  type ExplorerPlace,
  type ExplorerSession,
} from "../../platform/fileExplorer";
import {
  EXPLORER_DRAG_MIME,
  getDraggedExplorerFile,
  openExplorerSchedule,
  registerWatchedFileReader,
  setDraggedExplorerFile,
  useFileExplorerStore,
} from "../../state/fileExplorerStore";
import { useBoardViewStore } from "../../state/boardViewStore";
import { useNoticeStore } from "../../state/noticeStore";
import { usePortfolioModalStore } from "../../state/portfolioModalStore";
import { useSheetStore } from "../../store/sheetStore";
import { showBoard } from "../../model/viewSurfaces";
import { formatAttachmentBytes } from "../../model/attachment";
import { fileExtensionBadge } from "../../model/moodboard";
import { companionAppFor } from "../../model/suiteInterop";
import { sequenceHost } from "../../licensing/sequenceHost";
import { isDesktopSurface } from "../../state/surface";
import { conductor } from "../../conductor/actions";
import { ImageLightbox } from "../../common/ImageLightbox";
import { Select } from "../../common/Select";
import { useT } from "../../i18n";

const CATEGORIES: { id: "all" | Exclude<ExplorerCategory, "dir">; label: string }[] = [
  { id: "all", label: "All" },
  { id: "image", label: "Images" },
  { id: "pdf", label: "PDFs" },
  { id: "drawing", label: "Drawings" },
  { id: "schedule", label: "Schedules" },
];

function categoryColor(cat: ExplorerCategory): string {
  switch (cat) {
    case "dir":
      return "#eab308";
    case "image":
      return "#16a34a";
    case "pdf":
      return "#dc2626";
    case "drawing":
      return "#2563eb";
    case "schedule":
      return "#2e7d32";
    case "document":
      return "#7c3aed";
    default:
      return "#64748b";
  }
}

export function FileExplorerPanel() {
  const { tr } = useT();
  const search = useFileExplorerStore((s) => s.search);
  const setSearch = useFileExplorerStore((s) => s.setSearch);
  const category = useFileExplorerStore((s) => s.category);
  const setCategory = useFileExplorerStore((s) => s.setCategory);
  const showHidden = useFileExplorerStore((s) => s.showHidden);
  const setShowHidden = useFileExplorerStore((s) => s.setShowHidden);
  const viewMode = useFileExplorerStore((s) => s.viewMode);
  const setViewMode = useFileExplorerStore((s) => s.setViewMode);
  const sortBy = useFileExplorerStore((s) => s.sortBy);
  const setSortBy = useFileExplorerStore((s) => s.setSortBy);
  const sortDir = useFileExplorerStore((s) => s.sortDir);
  const setSortDir = useFileExplorerStore((s) => s.setSortDir);
  const selectedRowId = useSheetStore((s) => s.selection.rowId);

  const [session, setSession] = useState<ExplorerSession | null>(null);
  const [places, setPlaces] = useState<ExplorerPlace[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; src: string } | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [pinningAll, setPinningAll] = useState(false);
  const webkitInputRef = useRef<HTMLInputElement>(null);

  const desktop = isDesktopExplorer();

  // Publish non-directory entries of the open folder to the Revision Watch store.
  useEffect(() => {
    const store = useFileExplorerStore.getState();
    if (!session) {
      store.setWatchedFolder(null, []);
      registerWatchedFileReader(null);
      return;
    }
    store.setWatchedFolder(
      session.currentPath,
      session.entries
        .filter((e) => !e.isDir)
        .map((e) => ({
          name: e.name,
          path: e.path,
          ...(e.modified ? { modifiedAt: e.modified } : {}),
          ...(typeof e.size === "number" ? { size: e.size } : {}),
        })),
    );
    registerWatchedFileReader(async (targetPath) => {
      const hit = session.entries.find((e) => !e.isDir && e.path === targetPath);
      if (!hit) return null;
      return readExplorerEntryDataUrl(hit);
    });
    return () => {
      registerWatchedFileReader(null);
    };
  }, [session]);

  // Restore last browsed directory on desktop & populate quick places.
  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    void getDesktopPlaces().then((list) => {
      if (!alive) return;
      setPlaces(list);
      let initialPath: string | null = null;
      try {
        initialPath = globalThis.localStorage?.getItem(EXPLORER_LAST_DIR_KEY) ?? null;
      } catch {
        // ignore storage errors
      }
      const target = initialPath || list[0]?.path;
      if (target) {
        setLoading(true);
        void openDesktopDirectory(target)
          .then((sess) => {
            if (alive) setSession(sess);
          })
          .catch(() => {
            if (list[0]?.path && target !== list[0].path) {
              void openDesktopDirectory(list[0].path).then((sess) => alive && setSession(sess)).catch(() => {});
            }
          })
          .finally(() => alive && setLoading(false));
      }
    });
    return () => {
      alive = false;
    };
  }, [desktop]);

  const chooseFolder = async () => {
    setError(null);
    if (desktop) {
      setLoading(true);
      try {
        const sess = await pickDesktopFolder();
        if (sess) setSession(sess);
      } catch (e) {
        setError(String(e));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (supportsBrowserDirectoryPicker()) {
      setLoading(true);
      try {
        const sess = await pickBrowserFsaFolder();
        if (sess) setSession(sess);
        return;
      } catch (e) {
        // User cancel throws AbortError; treat other errors by offering fallback input
        if ((e as { name?: string })?.name === "AbortError") {
          setLoading(false);
          return;
        }
      } finally {
        setLoading(false);
      }
    }

    webkitInputRef.current?.click();
  };

  const openDirEntry = async (entry: ExplorerEntry) => {
    if (!session || !entry.isDir) return;
    setError(null);
    setLoading(true);
    try {
      if (session.kind === "tauri") {
        setSession(await openDesktopDirectory(entry.path));
      } else if (session.kind === "fsa") {
        const next = await enterFsaSubdir(session, entry.name);
        if (next) setSession(next);
      } else if (session.kind === "virtual" && session.virtualRoot) {
        setSession(listVirtualNode(session.virtualRoot, entry.path));
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const goBreadcrumb = async (index: number) => {
    if (!session) return;
    const target = session.breadcrumbs[index];
    if (!target) return;
    setError(null);
    setLoading(true);
    try {
      if (session.kind === "tauri") {
        setSession(await openDesktopDirectory(target.path));
      } else if (session.kind === "fsa") {
        const next = await navigateFsaBreadcrumb(session, index);
        if (next) setSession(next);
      } else if (session.kind === "virtual" && session.virtualRoot) {
        setSession(listVirtualNode(session.virtualRoot, target.path));
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const goUp = async () => {
    if (!session) return;
    setError(null);
    setLoading(true);
    try {
      const next = await navigateUpDirectory(session);
      if (next) setSession(next);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const refresh = async () => {
    if (!session) return;
    setError(null);
    setLoading(true);
    try {
      if (session.kind === "tauri") {
        setSession(await openDesktopDirectory(session.currentPath));
      } else if (session.kind === "fsa") {
        const next = await navigateFsaBreadcrumb(session, Math.max(0, session.breadcrumbs.length - 1));
        if (next) setSession(next);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const pinToMoodboard = async (entry: ExplorerEntry) => {
    if (entry.isDir) return;
    try {
      const dataUrl = await readExplorerEntryDataUrl(entry);
      const res = await conductor.dispatch("moodboard.addFileCard", {
        name: entry.name,
        mime: entry.mime,
        bytes: entry.size,
        dataUrl,
      });
      const err = !res.ok ? res.error : (res.result as { error?: string } | null)?.error;
      if (err) {
        useNoticeStore.getState().show(err, { tone: "refusal", undoAfter: null });
        return;
      }
      useBoardViewStore.getState().setMode("moodboard");
      showBoard();
      useNoticeStore.getState().show(`Pinned "${entry.name}" to Design Board.`);
    } catch (e) {
      useNoticeStore.getState().show(String(e), { tone: "refusal", undoAfter: null });
    }
  };

  const attachToSelectedRow = async (entry: ExplorerEntry) => {
    if (entry.isDir) return;
    if (!selectedRowId) {
      useNoticeStore.getState().show("Select a row first to attach this file.", { tone: "refusal", undoAfter: null });
      return;
    }
    try {
      const dataUrl = await readExplorerEntryDataUrl(entry);
      const res = await conductor.dispatch("row.attachFile", {
        rowId: String(selectedRowId),
        name: entry.name,
        mime: entry.mime,
        bytes: entry.size,
        dataUrl,
      });
      const err = !res.ok ? res.error : (res.result as { error?: string } | null)?.error;
      if (err) {
        useNoticeStore.getState().show(err, { tone: "refusal", undoAfter: null });
        return;
      }
      useNoticeStore.getState().show(`Attached "${entry.name}" to selected row.`);
    } catch (e) {
      useNoticeStore.getState().show(String(e), { tone: "refusal", undoAfter: null });
    }
  };

  const openScheduleEntry = async (entry: ExplorerEntry) => {
    try {
      const ok = await openExplorerSchedule(
        session?.kind === "tauri"
          ? { kind: "path", path: entry.path, name: entry.name }
          : {
              kind: "bytes",
              name: entry.name,
              readBytes: async () => {
                if (entry.file) return new Uint8Array(await entry.file.arrayBuffer());
                const dataUrl = await readExplorerEntryDataUrl(entry);
                const comma = dataUrl.indexOf(",");
                const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : "";
                const bin = atob(b64);
                const out = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
                return out;
              },
            },
      );
      if (ok) {
        useNoticeStore.getState().show(`Opened "${entry.name}".`);
      } else {
        const ioErr = useSheetStore.getState().ioError;
        if (ioErr) useNoticeStore.getState().show(ioErr, { tone: "refusal", undoAfter: null });
      }
    } catch (e) {
      useNoticeStore.getState().show(String(e), { tone: "refusal", undoAfter: null });
    }
  };

  const openEntryPreview = async (entry: ExplorerEntry) => {
    if (entry.isDir) {
      await openDirEntry(entry);
      return;
    }
    if (entry.category === "schedule") {
      await openScheduleEntry(entry);
      return;
    }
    if (entry.category === "image") {
      try {
        const src = thumbs[entry.id] ?? (await readExplorerEntryDataUrl(entry));
        setPreview({ title: entry.name, src });
      } catch (e) {
        useNoticeStore.getState().show(String(e), { tone: "refusal", undoAfter: null });
      }
    }
  };

  const filteredEntries = useMemo(() => {
    const base = filterExplorerEntries(session?.entries ?? [], {
      search,
      category,
      showHidden,
    });
    const dirMul = sortDir === "asc" ? 1 : -1;
    return [...base].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      if (sortBy === "modified") return ((a.modified || 0) - (b.modified || 0)) * dirMul;
      if (sortBy === "size") return ((a.size || 0) - (b.size || 0)) * dirMul;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) * dirMul;
    });
  }, [session?.entries, search, category, showHidden, sortBy, sortDir]);

  // Lazily populate bounded live thumbnails (<= 4 MB, up to 40 visible images per folder)
  useEffect(() => {
    setThumbs({});
    if (!session) return;
    let cancelled = false;
    const candidates = filteredEntries
      .filter((entry) => !entry.isDir && entry.category === "image" && entry.size > 0 && entry.size <= 4 * 1024 * 1024)
      .slice(0, 40);
    if (candidates.length === 0) return;
    void (async () => {
      for (const entry of candidates) {
        if (cancelled) return;
        try {
          const url = await readExplorerEntryDataUrl(entry);
          if (cancelled) return;
          setThumbs((prev) => (prev[entry.id] ? prev : { ...prev, [entry.id]: url }));
        } catch {
          // ignore unreadable thumbnails cleanly
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.currentPath, filteredEntries]);

  // Hidden `<input webkitdirectory>` handler for browsers without File System Access API
  const webkitInputProps = {
    webkitdirectory: "",
    directory: "",
  } as Record<string, string>;

  return (
    <div
      data-surface="file-explorer-panel"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        padding: 10,
        gap: 8,
        fontSize: 12,
        color: "var(--text)",
      }}
    >
      <input
        ref={webkitInputRef}
        type="file"
        multiple
        {...webkitInputProps}
        style={{ display: "none" }}
        onChange={(e) => {
          const list = e.target.files;
          if (list && list.length > 0) {
            setSession(openVirtualDirectoryFromFileList(list));
          }
          e.target.value = "";
        }}
      />

      {/* Top folder controls */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn"
          data-explorer-choose-folder
          onClick={() => void chooseFolder()}
          style={{ flex: "1 1 auto", fontSize: 11, padding: "5px 8px" }}
        >
          {tr("Choose Folder…")}
        </button>
        {desktop && places.length > 0 && (
          <Select
            ariaLabel={tr("Quick places")}
            value=""
            onChange={(path) => {
              if (!path) return;
              setLoading(true);
              void openDesktopDirectory(path)
                .then((sess) => setSession(sess))
                .catch((e) => setError(String(e)))
                .finally(() => setLoading(false));
            }}
            options={[
              { value: "", label: tr("Places…") },
              ...places.map((p) => ({ value: p.path, label: p.label })),
            ]}
          />
        )}
        {session && session.entries.some((e) => !e.isDir && /\.(amsq|amseq)$/i.test(e.name)) && (
          <button
            type="button"
            className="tool"
            data-explorer-open-portfolio
            title={tr("Open all .amsq projects in this folder in Studio Portfolio")}
            onClick={() => {
              const schedFiles = session.entries.filter((e) => !e.isDir && /\.(amsq|amseq)$/i.test(e.name));
              void (async () => {
                const payload: { name: string; bytes: Uint8Array }[] = [];
                for (const entry of schedFiles) {
                  try {
                    const dataUrl = await readExplorerEntryDataUrl(entry);
                    const b64 = dataUrl.split(",")[1] ?? "";
                    const bin = atob(b64);
                    const bytes = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                    payload.push({ name: entry.name, bytes });
                  } catch {
                    // skip unreadable file
                  }
                }
                if (payload.length > 0) usePortfolioModalStore.getState().openWithFiles(payload);
                else usePortfolioModalStore.getState().openModal();
              })();
            }}
          >
            {tr("Portfolio")}
          </button>
        )}
      </div>

      {/* Navigation bar & breadcrumbs */}
      {session && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            background: "var(--bg-app)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            padding: "3px 6px",
            minWidth: 0,
          }}
        >
          <button
            type="button"
            className="tool"
            title={tr("Up one folder")}
            aria-label={tr("Up one folder")}
            onClick={() => void goUp()}
            disabled={loading}
          >
            ↑
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 2, overflowX: "auto", flex: "1 1 auto", minWidth: 0 }}>
            {session.breadcrumbs.map((crumb, idx) => (
              <span key={`${crumb.path}-${idx}`} style={{ display: "inline-flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
                {idx > 0 && <span style={{ color: "var(--text-dim)", fontSize: 10 }}>/</span>}
                <button
                  type="button"
                  onClick={() => void goBreadcrumb(idx)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: idx === session.breadcrumbs.length - 1 ? "var(--text)" : "var(--text-dim)",
                    fontWeight: idx === session.breadcrumbs.length - 1 ? 600 : 400,
                    fontSize: 11,
                    padding: "1px 3px",
                    cursor: "pointer",
                  }}
                >
                  {crumb.label}
                </button>
              </span>
            ))}
          </div>
          {session.kind !== "virtual" && (
            <button
              type="button"
              className="tool"
              title={tr("Refresh folder")}
              aria-label={tr("Refresh folder")}
              onClick={() => void refresh()}
            >
              ↻
            </button>
          )}
          <button
            type="button"
            className="tool"
            aria-pressed={showHidden}
            title={tr("Toggle hidden files")}
            onClick={() => setShowHidden(!showHidden)}
            style={{ opacity: showHidden ? 1 : 0.65 }}
          >
            .*
          </button>
        </div>
      )}

      {/* Search + Category filter */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <input
          type="search"
          aria-label={tr("Filter files")}
          placeholder={tr("Filter files by name…")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            width: "100%",
            boxSizing: "border-box",
            fontSize: 11,
            padding: "4px 7px",
            background: "var(--bg-app)",
            color: "var(--text)",
            border: "1px solid var(--border)",
            borderRadius: 4,
          }}
        />
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {CATEGORIES.map((c) => {
            const active = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                data-explorer-category={c.id}
                aria-pressed={active}
                onClick={() => setCategory(c.id)}
                style={{
                  fontSize: 10,
                  padding: "2px 6px",
                  borderRadius: 999,
                  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                  background: active ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "var(--bg-app)",
                  color: active ? "var(--text)" : "var(--text-dim)",
                  fontWeight: active ? 600 : 400,
                  cursor: "pointer",
                }}
              >
                {tr(c.label)}
              </button>
            );
          })}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
          <button
            type="button"
            className="tool"
            data-explorer-view="list"
            aria-pressed={viewMode === "list"}
            onClick={() => setViewMode("list")}
            style={{
              fontSize: 10,
              padding: "1px 6px",
              borderColor: viewMode === "list" ? "var(--accent)" : undefined,
              color: viewMode === "list" ? "var(--accent)" : "var(--text-dim)",
            }}
          >
            {tr("List")}
          </button>
          <button
            type="button"
            className="tool"
            data-explorer-view="grid"
            aria-pressed={viewMode === "grid"}
            onClick={() => setViewMode("grid")}
            style={{
              fontSize: 10,
              padding: "1px 6px",
              borderColor: viewMode === "grid" ? "var(--accent)" : undefined,
              color: viewMode === "grid" ? "var(--accent)" : "var(--text-dim)",
            }}
          >
            {tr("Thumbnails")}
          </button>
          <span style={{ flex: 1 }} />
          <div data-explorer-sort style={{ minWidth: 92 }}>
            <Select
              ariaLabel={tr("Sort files")}
              value={sortBy}
              onChange={(v) => setSortBy(v as "name" | "modified" | "size")}
              options={[
                { value: "name", label: tr("Name") },
                { value: "modified", label: tr("Modified") },
                { value: "size", label: tr("Size") },
              ]}
            />
          </div>
          <button
            type="button"
            className="tool"
            data-explorer-sort-dir
            aria-label={tr("Sort direction")}
            onClick={() => setSortDir(sortDir === "asc" ? "desc" : "asc")}
            style={{ fontSize: 10, padding: "1px 6px" }}
          >
            {sortDir === "asc" ? "↑" : "↓"}
          </button>
        </div>
        {session && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span data-explorer-count style={{ fontSize: 10, color: "var(--text-dim)", flex: 1 }}>
              {filteredEntries.filter((e) => !e.isDir).length}{" "}
              {filteredEntries.filter((e) => !e.isDir).length === 1 ? tr("file") : tr("files")}
            </span>
            <button
              type="button"
              className="tool"
              data-explorer-pin-all
              disabled={pinningAll || filteredEntries.every((e) => e.isDir)}
              onClick={async () => {
                const batch = filteredEntries.filter((e) => !e.isDir).slice(0, 20);
                if (batch.length === 0) return;
                setPinningAll(true);
                try {
                  for (const entry of batch) {
                    await pinToMoodboard(entry);
                  }
                  useNoticeStore.getState().show(`Pinned ${batch.length} ${batch.length === 1 ? "file" : "files"} to Design Board.`);
                } finally {
                  setPinningAll(false);
                }
              }}
              title={tr("Pin up to 20 visible files to the active Design Board")}
              style={{ fontSize: 10, padding: "1px 6px" }}
            >
              {pinningAll ? tr("Pinning…") : tr("Pin visible")}
            </button>
          </div>
        )}
      </div>

      {error && (
        <div style={{ fontSize: 11, color: "var(--danger)", padding: "4px 6px", border: "1px solid var(--danger)", borderRadius: 4 }}>
          {error}
        </div>
      )}

      {/* Entries list */}
      {!session ? (
        <div
          style={{
            flex: "1 1 auto",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            padding: 16,
            gap: 8,
            color: "var(--text-dim)",
            border: "1px dashed var(--border)",
            borderRadius: 6,
          }}
        >
          <div style={{ fontWeight: 600, color: "var(--text)" }}>{tr("Set a working directory")}</div>
          <div style={{ fontSize: 11, lineHeight: 1.5 }}>
            {tr("Choose any folder of images, drawings, PDFs, or sheets. Drag files directly onto the Design Board or Board cards, or click Pin to add them.")}
          </div>
          {!desktop && !supportsBrowserDirectoryPicker() && (
            <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
              {tr("Uses folder selection in your browser.")}
            </div>
          )}
        </div>
      ) : loading ? (
        <div style={{ fontSize: 11, color: "var(--text-dim)", padding: 12 }}>{tr("Loading folder…")}</div>
      ) : filteredEntries.length === 0 ? (
        <div style={{ fontSize: 11, color: "var(--text-dim)", padding: 12 }}>{tr("No matching files in this folder.")}</div>
      ) : viewMode === "grid" ? (
        <div
          data-explorer-grid
          style={{
            flex: "1 1 auto",
            overflowY: "auto",
            minHeight: 0,
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            alignContent: "start",
            gap: 6,
          }}
        >
          {filteredEntries.map((entry) => {
            const badgeColor = categoryColor(entry.category);
            return (
              <div
                key={entry.id}
                data-explorer-entry={entry.name}
                draggable={!entry.isDir}
                onDragStart={(e) => {
                  if (entry.isDir) return;
                  setDraggedExplorerFile({
                    id: entry.id,
                    name: entry.name,
                    mime: entry.mime,
                    size: entry.size,
                    readDataUrl: () => readExplorerEntryDataUrl(entry),
                  });
                  e.dataTransfer.setData(EXPLORER_DRAG_MIME, entry.id);
                  e.dataTransfer.setData("text/plain", entry.name);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onDragEnd={() => {
                  setTimeout(() => {
                    if (getDraggedExplorerFile()?.id === entry.id) setDraggedExplorerFile(null);
                  }, 50);
                }}
                onDoubleClick={() => void openEntryPreview(entry)}
                title={`${entry.name}${entry.isDir ? "" : ` (${formatAttachmentBytes(entry.size)})`}`}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                  padding: 6,
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg-app)",
                  cursor: entry.isDir || entry.category === "schedule" ? "pointer" : "grab",
                }}
              >
                <div
                  style={{
                    height: 64,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 3,
                    overflow: "hidden",
                    background: "var(--bg-panel)",
                  }}
                >
                  {thumbs[entry.id] ? (
                    <img
                      src={thumbs[entry.id]}
                      alt=""
                      data-explorer-thumb={entry.name}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: "3px 6px",
                        borderRadius: 3,
                        background: badgeColor,
                        color: "#ffffff",
                      }}
                    >
                      {entry.isDir ? "DIR" : fileExtensionBadge(entry.name)}
                    </span>
                  )}
                </div>
                <div
                  style={{
                    fontSize: 10,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {entry.name}
                </div>
                {!entry.isDir && (
                  <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                    <span style={{ fontSize: 9, color: "var(--text-dim)", flex: 1 }}>
                      {formatAttachmentBytes(entry.size)}
                    </span>
                    <button
                      type="button"
                      className="tool"
                      data-explorer-pin={entry.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        void pinToMoodboard(entry);
                      }}
                      title={tr("Pin to Design Board")}
                      style={{ fontSize: 9, padding: "1px 4px" }}
                    >
                      {tr("Pin")}
                    </button>
                    <button
                      type="button"
                      className="tool"
                      data-explorer-attach={entry.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        void attachToSelectedRow(entry);
                      }}
                      title={tr("Attach to selected row")}
                      style={{ fontSize: 9, padding: "1px 4px" }}
                    >
                      📎
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div
          style={{
            flex: "1 1 auto",
            overflowY: "auto",
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            gap: 3,
          }}
        >
          {filteredEntries.map((entry) => {
            const badgeColor = categoryColor(entry.category);
            return (
              <div
                key={entry.id}
                data-explorer-entry={entry.name}
                draggable={!entry.isDir}
                onDragStart={(e) => {
                  if (entry.isDir) return;
                  setDraggedExplorerFile({
                    id: entry.id,
                    name: entry.name,
                    mime: entry.mime,
                    size: entry.size,
                    readDataUrl: () => readExplorerEntryDataUrl(entry),
                  });
                  e.dataTransfer.setData(EXPLORER_DRAG_MIME, entry.id);
                  e.dataTransfer.setData("text/plain", entry.name);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onDragEnd={() => {
                  // Defer clear slightly so sync/async onDrop consumers on the same tick can read it
                  setTimeout(() => {
                    if (getDraggedExplorerFile()?.id === entry.id) setDraggedExplorerFile(null);
                  }, 50);
                }}
                onDoubleClick={() => void openEntryPreview(entry)}
                title={
                  entry.isDir
                    ? tr("Double-click to open folder")
                    : entry.category === "schedule"
                      ? `${entry.name} — ${tr("Double-click to open schedule")}`
                      : `${entry.name} (${formatAttachmentBytes(entry.size)})`
                }
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 6px",
                  borderRadius: 4,
                  border: "1px solid transparent",
                  background: "var(--bg-app)",
                  cursor: entry.isDir || entry.category === "schedule" ? "pointer" : "grab",
                }}
              >
                {thumbs[entry.id] ? (
                  <img
                    src={thumbs[entry.id]}
                    alt=""
                    data-explorer-thumb={entry.name}
                    style={{
                      width: 28,
                      height: 28,
                      objectFit: "cover",
                      borderRadius: 3,
                      border: "1px solid var(--border)",
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <span
                    style={{
                      fontSize: 9,
                      fontWeight: 700,
                      minWidth: 30,
                      textAlign: "center",
                      padding: "2px 4px",
                      borderRadius: 3,
                      background: badgeColor,
                      color: "#ffffff",
                      flexShrink: 0,
                    }}
                  >
                    {entry.isDir ? "DIR" : fileExtensionBadge(entry.name)}
                  </span>
                )}
                <span
                  style={{
                    flex: "1 1 auto",
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: 11,
                  }}
                >
                  {entry.name}
                </span>
                {!entry.isDir && (
                  <>
                    <span style={{ fontSize: 10, color: "var(--text-dim)", flexShrink: 0 }}>
                      {formatAttachmentBytes(entry.size)}
                    </span>
                    {entry.category === "schedule" && (
                      <button
                        type="button"
                        className="tool"
                        data-explorer-open={entry.name}
                        onClick={(e) => {
                          e.stopPropagation();
                          void openScheduleEntry(entry);
                        }}
                        title={tr("Open schedule file")}
                        style={{ fontSize: 10, padding: "1px 5px" }}
                      >
                        {tr("Open")}
                      </button>
                    )}
                    {(() => {
                      const companion = companionAppFor({ name: entry.name, url: entry.path || undefined, mime: entry.mime });
                      if (!companion) return null;
                      const launchUrl = isDesktopSurface() && companion.desktopUrl ? companion.desktopUrl : companion.url;
                      return (
                        <button
                          type="button"
                          className="tool"
                          data-explorer-companion={entry.name}
                          onClick={(e) => {
                            e.stopPropagation();
                            void sequenceHost.openExternal(launchUrl);
                          }}
                          title={tr(companion.label)}
                          style={{ fontSize: 10, padding: "1px 5px" }}
                        >
                          {companion.app === "draft" ? tr("Draft") : tr("Redline")}
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      className="tool"
                      data-explorer-pin={entry.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        void pinToMoodboard(entry);
                      }}
                      title={tr("Pin to Design Board")}
                      style={{ fontSize: 10, padding: "1px 5px" }}
                    >
                      {tr("Pin")}
                    </button>
                    <button
                      type="button"
                      className="tool"
                      data-explorer-attach={entry.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        void attachToSelectedRow(entry);
                      }}
                      title={tr("Attach to selected row")}
                      style={{ fontSize: 10, padding: "1px 5px" }}
                    >
                      📎
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {preview && (
        <ImageLightbox
          title={preview.title}
          src={preview.src}
          labels={{ close: tr("Close"), previous: tr("Previous"), next: tr("Next") }}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}
