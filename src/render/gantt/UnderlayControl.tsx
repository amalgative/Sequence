import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../../conductor/actions";
import { Tooltip } from "../../common/Tooltip";
import { PICTURE_ACCEPT, usePictureChooser } from "../milestoneMap/usePictureChooser";

/**
 * §6.6 — the underlay behind the GANTT's bars, from the view toolbar: place one (a picture or a PDF
 * page), then set how far across and down, how wide and how see-through it is.
 *
 * ⚠ Every change is `view.setUnderlay` / `view.removeUnderlay` — the conductor, so an agent places
 * one the same way (invariant 9). A VIEW property, like the link mode beside it: saving a view
 * keeps it with the file, and the popover says so rather than letting it vanish on reopen unseen.
 */
export function UnderlayControl() {
  const underlays = useSheetStore((s) => s.view.underlays);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const show = (on: boolean) => {
    const r = button.current?.getBoundingClientRect();
    if (on && r) setAt({ top: r.bottom + 4, right: Math.max(4, window.innerWidth - r.right) });
    setOpen(on);
  };
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const chooser = usePictureChooser((text, error) => setNote({ text, error }));
  const u = underlays[0];

  const run = async (name: string, params: Record<string, unknown>) => {
    const r = await conductor.dispatch(name, params);
    const res = (r.ok ? r.result : { error: r.error }) as { error?: string; note?: string | null } | null;
    if (res?.error) setNote({ text: res.error, error: true });
    else if (res?.note) setNote({ text: res.note });
    return res;
  };

  const place = async (file: File | undefined) => {
    if (!file) return;
    const pic = await chooser.choose(file);
    if (!pic) return;
    setNote({ text: `Placing ${pic.name}…` });
    const r = await run("view.setUnderlay", { ...(u ? { underlayId: u.id } : {}), src: pic.src, name: pic.name, ...(pic.page ? { page: pic.page } : {}) });
    if (r && !r.error) {
      setNote(r.note ? { text: r.note } : { text: `Placed ${pic.name} behind the bars.` });
      show(true);
    }
  };

  const slider = (key: "opacity" | "scale" | "x" | "y", label: string, min: number, max: number) =>
    u && (
      <label key={key} style={{ display: "grid", gridTemplateColumns: "56px 1fr", alignItems: "center", gap: 6 }}>
        {label}
        <input type="range" aria-label={`Gantt underlay ${key}`} min={min} max={max} step={0.01} value={u[key]} onChange={(e) => void run("view.setUnderlay", { underlayId: u.id, [key]: Number(e.target.value) })} />
      </label>
    );

  return (
    <span>
      {chooser.dialog}
      <input ref={input} type="file" accept={PICTURE_ACCEPT} hidden aria-label="Choose a Gantt underlay" onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        void place(f);
      }} />
      <Tooltip content="A site plan or diagram behind the bars, so phases read against the places they happen">
        <button ref={button} className="tool" data-gantt-underlay aria-expanded={open} onClick={() => (u ? show(!open) : input.current?.click())}>
          {u ? "Underlay ▾" : "Underlay…"}
        </button>
      </Tooltip>
      {/*
        ⚠ PORTALLED and FIXED, from the button's own rect, with the buttons FIRST. Found by driving,
        twice: absolutely positioned inside the toolbar it was clipped by the schedule pane (Replace
        / Remove / Done cut off the bottom); fixed but NOT portalled, an ancestor in the dock made
        "fixed" mean the pane, and it ran off the right of the window. `common/`'s popups portal to
        `document.body` for the same reason.
      */}
      {open && u && at && createPortal(
        <div role="group" aria-label="Gantt underlay" style={{ position: "fixed", top: at.top, right: at.right, zIndex: 20, width: 340, boxSizing: "border-box", padding: 10, display: "grid", gap: 6, fontSize: 11, background: "var(--bg-elev)", border: "1px solid var(--border)", borderRadius: 4 }}>
          <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <strong style={{ fontSize: 11, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name || "Underlay"}</strong>
            <button className="tool" onClick={() => input.current?.click()}>
              Replace…
            </button>
            <button className="tool" onClick={async () => {
              await run("view.removeUnderlay", { underlayId: u.id });
              setOpen(false);
            }}>
              Remove
            </button>
            <button className="btn" onClick={() => setOpen(false)}>
              Done
            </button>
          </span>
          {slider("opacity", "Opacity", 0, 1)}
          {slider("scale", "Width", 0.05, 2)}
          {slider("x", "Across", -0.5, 1)}
          {slider("y", "Down", -0.5, 1)}
          <span style={{ color: "var(--text-dim)" }}>Placed along the programme's dates. Save a view to keep it with the file.</span>
          {note && <span style={{ color: note.error ? "var(--danger)" : "var(--text-dim)" }}>{note.text}</span>}
        </div>,
        document.body,
      )}
      {!open && note?.error && <span style={{ marginLeft: 6, color: "var(--danger)", fontSize: 11 }}>{note.text}</span>}
    </span>
  );
}
