/**
 * General ▸ Shortcuts — the Keyboard shortcuts screen. `spec.md` §18.2.1, ROADMAP 2.9,
 * `keymap.md` open item 1.
 *
 * §18.2.1 files this row as "the keybinding registry, **including unbound
 * commands and their reasons**", and that second clause is why the unwired list
 * is here rather than only in Help. A shortcut a person cannot find is
 * indistinguishable from one that does not exist; a shortcut that does not exist
 * and says why is a promise you can hold the product to.
 *
 * ## What it does (ROADMAP 2.9, 2026-09-23)
 *
 * Search every binding; see the chord each has NOW and the one it shipped with;
 * **record** a new one by pressing it; turn one **off**; **reset** one or all.
 * Reached from Help ▸ Customise keyboard shortcuts (`keys.customize`).
 *
 * ## ⚠ The things this surface has to be honest about
 *
 * 1. ~~**A rebind takes effect on RESTART.**~~ **It takes effect NOW.** This banner
 *    used to say restart, because the registry could only append a layer;
 *    `KeyRegistry.replaceLayer` rebuilds it in place, so the next keystroke, the
 *    menus and the toolbar's tooltips all read the new chord.
 * 2. **What a new chord would TAKE OVER.** Rebinding onto an occupied chord is
 *    legitimate — `keymap.md`'s cascade is built for it — but doing it unknowingly
 *    is how a person loses Undo. The recorder names what currently owns the chord
 *    before anything is saved.
 * 3. **What CANNOT be a shortcut, and why.** A bare letter types into the cell,
 *    Delete never removes a row, the grid owns its arrows, and a browser owns
 *    Ctrl/Cmd+W. `keys/reserved.ts` holds the rule; this shows its sentence and
 *    will not save.
 * 4. **Which layer a binding came from.** "Why is this key doing that" is the
 *    question a cascade creates — so a changed row says what it shipped as.
 *
 * ⚠⚠ **Every change DISPATCHES `keys.bind` / `keys.unbind` / `keys.reset`**, the
 * actions an agent calls, so the refusal, the conflict report and the file written
 * are one path for both (`state/keybindingsEdit.ts`). The screen that preceded this
 * called the store directly and wrote `{ key, command }` — dropping the binding's
 * `when` clause, so a rebound Undo fired inside a cell editor, and its arguments,
 * so a rebound *Collapse to level 3* collapsed to the default.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { chordFromEvent, formatChord, keys, shortcutRows, DEFAULT_BINDINGS, UNWIRED, type ShortcutRow } from "../keys";
import { parseUserBindings, useKeybindingsStore } from "../state/keybindingsStore";
import { chordConflicts, refusalFor } from "../state/keybindingsEdit";
import { conductor } from "../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { heading, hint, label, meta, metaBtn } from "./settingsType";
import { affirming } from "./buttonWeight";

const btn: React.CSSProperties = {
  ...metaBtn,
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  padding: "2px 7px",
};

const platform = keys.platformInfo;
const show = (chord: string) => formatChord(chord, platform);

/** Does a row match the search box — by name, by command, or by the chord as displayed? */
export function rowMatches(row: ShortcutRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const chords = [row.chord, row.shippedChord].filter((c): c is string => !!c).map(show);
  return [row.title, row.command, ...chords].some((s) => s.toLowerCase().includes(q));
}

export function ShortcutsSettings() {
  const userBindings = useKeybindingsStore((s) => s.bindings);

  /** The row being recorded, or null. */
  const [capturing, setCapturing] = useState<ShortcutRow | null>(null);
  const [captured, setCaptured] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [modifiedOnly, setModifiedOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  const rows = useMemo(() => shortcutRows(DEFAULT_BINDINGS, userBindings), [userBindings]);
  const shown = rows.filter((r) => rowMatches(r, query) && (!modifiedOnly || r.state !== "shipped"));
  const changed = rows.filter((r) => r.state !== "shipped").length;

  const exportJson = () => {
    void saveArtifact({
      defaultName: "sequence-shortcuts.json",
      data: JSON.stringify(userBindings, null, 2),
      mime: "application/json",
      format: ARTIFACT_FORMATS.json,
      title: "Export keyboard shortcuts",
    });
    setError(null);
    setStatus(`Exported ${userBindings.length} custom shortcut override${userBindings.length === 1 ? "" : "s"}.`);
  };

  const importJson = async (file: File) => {
    const text = await file.text();
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(text);
    } catch (e) {
      setError(`Could not read shortcuts JSON: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    if (!Array.isArray(parsedRaw)) {
      setError("Shortcuts JSON must be an array of key binding objects.");
      return;
    }
    const valid = parseUserBindings(text);
    await useKeybindingsStore.getState().setBindings(valid);
    const skipped = parsedRaw.length - valid.length;
    setError(null);
    setStatus(
      `Imported ${valid.length} shortcut override${valid.length === 1 ? "" : "s"}${
        skipped > 0 ? ` (${skipped} invalid skipped)` : ""
      }.`,
    );
  };

  const stop = () => {
    setCapturing(null);
    setCaptured(null);
  };

  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      // ⚠ Swallow the keystroke entirely while capturing. Without this, pressing
      // Ctrl+Z to rebind it would ALSO undo — the surface would fire the very
      // command it is trying to change.
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return stop();
      const chord = chordFromEvent(e, platform);
      // ⚠ A bare modifier is not a chord. `chordFromEvent` returns null for one,
      // and treating that as a capture would bind Ctrl on its own.
      if (chord) setCaptured(chord);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturing]);

  /** Dispatch one of the three actions; an `{ error }` result is shown, not swallowed. */
  const act = async (name: string, params: Record<string, unknown>): Promise<boolean> => {
    const r = await conductor.dispatch(name, params);
    const err = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
    setError(err ?? null);
    return !err;
  };

  const save = async () => {
    if (!capturing || !captured) return;
    const from = capturing.chord ?? capturing.shippedChord!;
    if (await act("keys.bind", { key: captured, command: capturing.command, replaces: from })) stop();
  };

  const refusal = captured ? refusalFor(captured) : null;
  const conflicts = captured && capturing && !refusal ? chordConflicts(captured, capturing.command) : [];

  return (
    <div style={{ ...label, lineHeight: 1.5 }}>
      <div style={{ ...hint, marginBottom: 10 }}>
        Search for a command, then <strong>Record</strong> and press the keys you want. Changes
        take effect straight away and are saved to your <code>keybindings.json</code>.
      </div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <input
          aria-label="Search shortcuts"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or key…"
          style={{
            flex: "1 1 160px",
            minWidth: 140,
            padding: "4px 8px",
            fontSize: 12,
            background: "var(--bg-app)",
            border: "1px solid var(--border)",
            borderRadius: 3,
            color: "var(--text)",
          }}
        />
        <button
          type="button"
          data-shortcuts-modified-only
          aria-pressed={modifiedOnly}
          onClick={() => setModifiedOnly((v) => !v)}
          style={{
            ...btn,
            borderColor: modifiedOnly ? "var(--accent)" : "var(--border)",
            color: modifiedOnly ? "var(--accent)" : "var(--text)",
          }}
        >
          Modified only
        </button>
        <button type="button" style={btn} data-shortcuts-export-json onClick={exportJson}>
          Export JSON…
        </button>
        <button type="button" style={btn} data-shortcuts-import-json onClick={() => importFileRef.current?.click()}>
          Import JSON…
        </button>
        <input
          ref={importFileRef}
          type="file"
          accept=".json,application/json"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importJson(f);
          }}
        />
        {changed > 0 && (
          <>
            <span style={{ ...meta, color: "var(--text)" }}>{changed} changed</span>
            <button type="button" style={btn} onClick={() => void act("keys.reset", {})}>
              Reset all
            </button>
          </>
        )}
      </div>

      {status && (
        <div role="status" data-shortcuts-status style={{ ...hint, color: "var(--text)", marginBottom: 8 }}>
          {status}
        </div>
      )}

      {error && <div style={{ ...hint, color: "var(--danger)", marginBottom: 8 }}>{error}</div>}

      {capturing && (
        <div
          // ⚠ The marker `SettingsPanel` asks for, so Escape cancels THIS and not the modal.
          data-key-capture
          style={{ border: "1px solid var(--accent)", borderRadius: 3, padding: "8px 10px", marginBottom: 10 }}
        >
          <div style={{ color: "var(--text)" }}>
            Press the keys for <strong>{capturing.title}</strong>
          </div>
          <div style={{ ...meta, marginTop: 2, fontSize: 13, color: "var(--text)" }} aria-live="polite">
            {captured ? show(captured) : "Waiting… Escape to cancel."}
          </div>
          {refusal && <div style={{ ...hint, color: "var(--danger)", marginTop: 4 }}>{refusal}</div>}
          {/* ⚠ The take-over warning — the whole reason recording is a two-step. */}
          {conflicts.length > 0 && (
            <div style={{ ...hint, color: "var(--warning, var(--accent))", marginTop: 4 }}>
              {show(captured!)} already does: {conflicts.join(", ")}. Saving makes it do{" "}
              {capturing.title} instead wherever both apply.
            </div>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
            {/*
              ⚠ `affirming` — Save COMMITS a new binding and Cancel throws the
              capture away, and until 2026-08-30 both were `style={btn}`, so the
              two were the same button with different words on them.
            */}
            <button
              style={{ ...btn, ...affirming }}
              disabled={!captured || !!refusal}
              onClick={() => void save()}
            >
              Save
            </button>
            <button style={btn} onClick={stop}>
              Cancel
            </button>
            <span style={{ flex: 1 }} />
            {capturing.chord && (
              <button
                style={btn}
                onClick={async () => {
                  if (await act("keys.unbind", { key: capturing.chord!, command: capturing.command })) stop();
                }}
              >
                Turn off
              </button>
            )}
          </div>
        </div>
      )}

      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id} data-row={r.id} style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={{ padding: "3px 0", color: "var(--text)" }}>
                {r.title}
                {r.state === "added" && <span style={{ ...meta, color: "var(--accent)", marginLeft: 6 }}>yours</span>}
              </td>
              <td style={{ padding: "3px 8px", whiteSpace: "nowrap" }}>
                <span style={{ color: r.chord ? "var(--text)" : "var(--text-dim)" }}>{r.chord ? show(r.chord) : "Off"}</span>
                {/* ⚠ Named, because a cascade makes "why is this key doing that" a real question. */}
                {r.state !== "shipped" && r.shippedChord && (
                  <span style={{ ...meta, marginLeft: 6 }}>was {show(r.shippedChord)}</span>
                )}
              </td>
              <td style={{ padding: "3px 0", textAlign: "right", whiteSpace: "nowrap" }}>
                {r.state !== "shipped" && (
                  <button
                    style={{ ...btn, marginRight: 6 }}
                    onClick={() => void act("keys.reset", { key: r.chord ?? r.shippedChord!, command: r.command })}
                  >
                    {r.state === "added" ? "Remove" : "Reset"}
                  </button>
                )}
                <button
                  style={btn}
                  onClick={() => {
                    setError(null);
                    setCaptured(null);
                    setCapturing(r);
                  }}
                >
                  Record
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length === 0 && (
        <div style={{ ...hint, marginTop: 6 }}>
          {modifiedOnly && !query.trim() ? "No custom shortcut overrides yet." : `No shortcut matches “${query}”.`}
        </div>
      )}

      {/*
        §18.2.1's own clause: "including unbound commands and their reasons".
        ⚠ Shown rather than hidden, on `panels.ts`'s rule — a list that quietly
        omits what does not exist tells you nothing about what the product is
        going to be.
      */}
      <div style={{ ...heading, marginTop: 16 }}>Specified, not wired</div>
      {/*
        ⚠ This read "`keymap.md` binds these…" — a repository filename in
        backticks, in JSX, so the backticks rendered as literal characters to
        somebody who cannot open the file.
      */}
      <div style={{ ...hint, marginBottom: 6 }}>
        A key is already reserved for each of these and the command behind it does
        not exist yet.
      </div>
      <ul style={{ ...hint, margin: 0, paddingLeft: 16 }}>
        {UNWIRED.map((u) => (
          <li key={u.key} style={{ marginBottom: 2 }}>
            <span style={{ color: "var(--text)" }}>{u.title}</span> — {u.why}
          </li>
        ))}
      </ul>

      {/*
        ⚠ The registry's own problems, surfaced where somebody can act on them.
        A binding this app could not read is exactly the thing a person editing
        `keybindings.json` by hand needs told, and it was reported to nobody until
        `keys.list` landed.
      */}
      {keys.problems.length > 0 && (
        <>
          <div style={{ ...heading, marginTop: 16, color: "var(--danger)" }}>Could not be read</div>
          <ul style={{ ...meta, margin: 0, paddingLeft: 16 }}>
            {keys.problems.map((p, i) => (
              <li key={i}>
                <code>{p.binding.key}</code> → {p.binding.command} ({p.source}): {p.reason}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
