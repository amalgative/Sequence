/**
 * The command palette — `keymap.md` (`Ctrl`/`Cmd` + `Shift` + `P`), `plan.md` A13.
 *
 * Like the menu bar, this contains no behaviour: it lists `conductor.list()`,
 * filters it, and dispatches a name. Unlike the menu bar it needs no curation at
 * all — **every registered action appears here the moment it is registered**,
 * including the ones no menu has got round to. That makes it the honest view of
 * what the product can actually do.
 *
 * Parameters come from the action's own JSON Schema (`conductor.manifest()`), so
 * an action that needs a name or a date asks for it without the palette knowing
 * anything about that action in particular.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { commandFor } from "../keys";
import { conductor } from "../conductor/actions";
import { askConsent } from "./consent";
import type { ActionTool } from "../conductor/conductor";
import { coerceParam, isGatherable, typesOf, type SchemaShape } from "../common/promptParam";
import {
  COMMAND_CATEGORIES,
  filterAndRankCommands,
  filterCommandsByCategory,
  type CommandCategory,
} from "./commandRank";
import { useCommandPaletteStore } from "../state/commandPaletteStore";
import { useT } from "../i18n";

/**
 * ⚠ `SchemaShape` and the coercion moved to `./common/promptParam` when the
 * MENU BAR turned out to need the same two things and to have been doing
 * neither — see that file for the defect this shape was already avoiding here.
 */

/**
 * Ask for whatever the action's schema says it needs.
 *
 * Only required scalars are gathered — an action wanting an array or an object
 * is not something a prompt box can collect honestly, and pretending otherwise
 * would dispatch a half-formed call. Those are refused with a reason instead.
 */
async function gather(tool: ActionTool): Promise<Record<string, unknown> | null> {
  const schema = tool.inputSchema as SchemaShape;
  const required = schema.required ?? [];
  if (required.length === 0) return {};
  const params: Record<string, unknown> = {};
  for (const key of required) {
    const prop = schema.properties?.[key];
    // ⚠ `isGatherable`, shared with the menu bar: this read `prop.type` as a
    // bare string, so a `z.string().nullable()` param — schema type
    // `["string","null"]` — was refused as an uncollectable type called
    // "string,null". A nullable string is exactly what a prompt box collects.
    if (!isGatherable(schema, key)) {
      window.alert(
        `“${tool.title}” needs a ${typesOf(schema, key).join(" or ")} for “${key}”, which this palette ` +
          `cannot collect. Use the menu item or an MCP client.`,
      );
      return null;
    }
    const answer = window.prompt(
      `${tool.title} — ${key}${prop?.description ? `\n\n${prop.description}` : ""}`,
      String(prop?.default ?? ""),
    );
    if (answer === null) return null;
    params[key] = coerceParam(schema, key, answer);
  }
  return params;
}

export function CommandPalette({
  onResult,
}: {
  onResult?: (title: string, result: unknown, action: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CommandCategory>("all");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const recent = useCommandPaletteStore((s) => s.recent);
  const pinned = useCommandPaletteStore((s) => s.pinned);
  const togglePin = useCommandPaletteStore((s) => s.togglePin);
  const recordRecent = useCommandPaletteStore((s) => s.recordRecent);
  /**
   * ⚠ A dialog holding a combobox and its list, so a screen reader hears what the arrows move to.
   * Until 2026-10-06 it was unnamed divs and a field whose only name was its placeholder, and Tab
   * walked out of it into the grid behind. `modalFocus.ts` keeps focus in and gives it back.
   */
  const dialogRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  useModalFocus(dialogRef, { open });
  const { t, tr } = useT();

  const tools = useMemo(
    () =>
      open
        ? conductor.manifest().map((tool) => ({
            ...tool,
            localizedTitle: tr(tool.title),
          }))
        : [],
    [open, tr],
  );
  const matches = useMemo(() => {
    const inCategory = filterCommandsByCategory(tools, category);
    if (query.trim()) return filterAndRankCommands(inCategory, query);
    const byName = new Map(inCategory.map((t) => [t.name, t]));
    const top: typeof inCategory = [];
    const seen = new Set<string>();
    for (const pName of pinned) {
      const hit = byName.get(pName);
      if (hit && !seen.has(pName)) {
        seen.add(pName);
        top.push(hit);
      }
    }
    for (const rName of recent) {
      const hit = byName.get(rName);
      if (hit && !seen.has(rName)) {
        seen.add(rName);
        top.push(hit);
      }
    }
    for (const t of inCategory) {
      if (!seen.has(t.name)) top.push(t);
    }
    return top;
  }, [tools, category, query, pinned, recent]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ⚠ The chord was hardcoded here AND described in `keymap.md`, which is
      // two places for one fact. It comes from the registry now (ROADMAP 2.9),
      // so rebinding it rebinds it everywhere.
      if (commandFor(e, { app: true }) === "app.commandPalette") {
        e.preventDefault();
        setOpen((v) => !v);
        setQuery("");
        setCategory("all");
        setIndex(0);
      }
      // ⚠ Only while it is the modal on top — `isTopModalNow`; else the key is left for the one that is.
      if (e.key === "Escape" && isTopModalNow(dialogRef.current)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  // The arrows move the highlight past the bottom of the list; keep it in view.
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: "nearest" });
  }, [open, index, listId]);

  const run = useCallback(
    async (tool: ActionTool) => {
      setOpen(false);
      recordRecent(tool.name);
      const params = await gather(tool);
      if (params === null) return;
      // A guarded action needs consent (plan.md §3.1). The palette is a human at
      // a keyboard, so asking here IS the consent — but it still has to be asked,
      // because the guard exists to stop things happening unattended.
      const consent =
        askConsent(tool.guard, tool.title);
      if (consent === null) return;
      const result = await conductor.dispatch(tool.name, params, consent ? { consent } : undefined);
      onResult?.(tool.title, result.ok ? result.result : { error: result.error }, tool.name);
    },
    [onResult, recordRecent],
  );

  if (!open) return null;

  return (
    <div
      onMouseDown={() => setOpen(false)}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        background: "rgba(0,0,0,0.4)",
        display: "flex",
        justifyContent: "center",
        paddingTop: "12vh",
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("palette.label")}
        data-command-palette
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(680px, 90vw)",
          maxHeight: "70vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          boxShadow: "0 16px 48px rgba(0,0,0,0.5)",
          overflow: "hidden",
        }}
      >
        <input
          ref={inputRef}
          value={query}
          placeholder={t("palette.placeholder")}
          role="combobox"
          aria-label="Command"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={matches[index] ? `${listId}-${index}` : undefined}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(matches.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && matches[index]) {
              e.preventDefault();
              void run(matches[index]);
            }
          }}
          style={{
            padding: "10px 14px",
            fontSize: 14,
            background: "transparent",
            border: 0,
            borderBottom: "1px solid var(--border)",
            color: "var(--text)",
          }}
        />
        <div
          style={{
            display: "flex",
            gap: 6,
            flexWrap: "wrap",
            padding: "6px 12px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-elev)",
          }}
        >
          {COMMAND_CATEGORIES.map((cat) => {
            const labelMap: Record<CommandCategory, string> = {
              all: "All",
              schedule: "Schedule",
              views: "Views",
              exports: "Exports",
              panels: "Panels",
            };
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                data-palette-category={cat}
                aria-pressed={active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setCategory(cat);
                  setIndex(0);
                  inputRef.current?.focus();
                }}
                style={{
                  font: "inherit",
                  fontSize: 11,
                  padding: "2px 8px",
                  borderRadius: 10,
                  cursor: "pointer",
                  border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
                  background: active ? "var(--accent)" : "transparent",
                  color: active ? "var(--bg-app)" : "var(--text)",
                }}
              >
                {tr(labelMap[cat])}
              </button>
            );
          })}
        </div>
        {matches.length === 0 && (
          <div role="status" style={{ padding: 14, fontSize: 12, color: "var(--text-dim)" }}>
            {t("palette.empty")}
          </div>
        )}
        <div id={listId} role="listbox" aria-label="Commands" style={{ overflow: "auto" }}>
          {matches.map((tool, i) => (
            <div
              key={tool.name}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === index}
              onMouseEnter={() => setIndex(i)}
              onMouseDown={() => void run(tool)}
              style={{
                padding: "7px 14px",
                cursor: "pointer",
                background: i === index ? "var(--bg-elev)" : "transparent",
                borderLeft: `2px solid ${i === index ? "var(--accent)" : "transparent"}`,
              }}
            >
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 13, color: "var(--text)" }}>{tool.localizedTitle ?? tool.title}</span>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{tool.name}</span>
                {pinned.includes(tool.name) && (
                  <span style={{ fontSize: 10, color: "var(--accent)" }}>{tr("Pinned")}</span>
                )}
                {!pinned.includes(tool.name) && recent.includes(tool.name) && (
                  <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{tr("Recent")}</span>
                )}
                <span style={{ flex: 1 }} />
                {/* Say which actions change something, and which need consent. */}
                {tool.kind === "mutate" && (
                  <span style={{ fontSize: 10, color: "var(--text-dim)" }}>changes data</span>
                )}
                {tool.guard !== "none" && (
                  <span style={{ fontSize: 10, color: "var(--danger)" }}>{tool.guard}</span>
                )}
                <button
                  type="button"
                  data-palette-pin={tool.name}
                  aria-label={pinned.includes(tool.name) ? tr("Unpin command") : tr("Pin command")}
                  aria-pressed={pinned.includes(tool.name)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    togglePin(tool.name);
                  }}
                  style={{
                    background: "transparent",
                    border: 0,
                    padding: "0 4px",
                    font: "inherit",
                    fontSize: 12,
                    cursor: "pointer",
                    color: pinned.includes(tool.name) ? "var(--accent)" : "var(--text-dim)",
                  }}
                >
                  {pinned.includes(tool.name) ? "★" : "☆"}
                </button>
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: "var(--text-dim)",
                  lineHeight: 1.4,
                  marginTop: 2,
                  overflow: "hidden",
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                }}
              >
                {/*
                  ⚠⚠ `summary`, NOT `description`. `description` is written for
                  an agent and carries clause references, backticked parameter
                  names and decision ids — 169 of 193 did, one of them 1,029
                  characters opening with a clause number, and every one of them
                  rendered here. The MCP manifest still sends `description`; a
                  person gets the sentence written for a person.
                */}
                {tool.summary}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
