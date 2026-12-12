/**
 * File ▸ Export ▸ Gantt as PNG… — the size, the dates, the rows and the colours, then Save or Copy.
 *
 * ⚠ The choices and what they send are `ganttImageDialog.ts`, tested there; this file only draws
 * them and dispatches. Save writes through `saveArtifact` (the in-app chooser on the desktop, a
 * download on the web); Copy goes through `output.copyImage`, whose result the shell reports like
 * the Edit menu's.
 */

import { useState, type ReactNode } from "react";
import { Dialog } from "../common/Dialog";
import { conductor } from "../conductor/actions";
import { hasTauri } from "../ipc/commands";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { useNoticeStore } from "../state/noticeStore";
import { IMAGE_WIDTH_PRESETS } from "../output/ganttImage";
import { DEFAULT_FORM, formParams, useGanttImageDialogStore, type GanttImageForm } from "./ganttImageForm";

/** One labelled line: the label in a fixed column, the choices wrapping beside it — the modal is 420px. */
function Field({ label, group, children }: { label: string; group?: string; children: ReactNode }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "60px 1fr", alignItems: "baseline", gap: 8, margin: "7px 0", fontSize: 12 }}>
      <span style={{ color: "var(--text-dim)" }}>{label}</span>
      <div role={group ? "radiogroup" : undefined} aria-label={group} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 12px" }}>
        {children}
      </div>
    </div>
  );
}

function Radio<T extends string>({ name, value, current, onPick, children }: { name: string; value: T; current: T; onPick: (v: T) => void; children: ReactNode }) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer", whiteSpace: "nowrap" }}>
      <input type="radio" name={name} checked={current === value} onChange={() => onPick(value)} />
      {children}
    </label>
  );
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function GanttImageDialog({ onClose, onResult }: { onClose: () => void; onResult?: (title: string, result: unknown, action: string) => void }) {
  const [form, setForm] = useState<GanttImageForm>(DEFAULT_FORM);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof GanttImageForm>(k: K, v: GanttImageForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const checked = formParams(form);
  const error = "error" in checked ? checked.error : null;

  const save = async () => {
    if ("error" in checked) return;
    setBusy(true);
    const notice = useNoticeStore.getState();
    try {
      const r = await conductor.dispatch("output.exportImage", checked.params);
      const res = (r.ok ? r.result : { error: r.error }) as Record<string, unknown> | null;
      if (!res || typeof res.error === "string") return void notice.show(String(res?.error ?? "The image could not be drawn."), { tone: "refusal" });
      const b64 = String(res.dataUrl ?? "").split("base64,")[1] ?? "";
      const written = await saveArtifact({
        defaultName: String(res.filename ?? "gantt.png"),
        data: fromBase64(b64),
        mime: "image/png",
        format: ARTIFACT_FORMATS.png,
        title: "Export Gantt as PNG",
      });
      // ⚠ Cancelling the chooser is not exporting, and is not reported as one.
      if (!written) return void notice.show("Export cancelled.");
      notice.show(`${String(res.summary)} — ${hasTauri() ? `written to ${written}` : `downloaded ${written}`}.`);
      onClose();
    } catch (e) {
      notice.show(`Could not write the image: ${e instanceof Error ? e.message : String(e)}`, { tone: "refusal" });
    } finally {
      setBusy(false);
    }
  };

  const copy = () => {
    if ("error" in checked) return;
    // ⚠ Dispatched straight from the click, so the clipboard write starts inside the gesture.
    void conductor.dispatch("output.copyImage", checked.params).then((r) => onResult?.("Copy Gantt as image", r.ok ? r.result : { error: r.error }, "output.copyImage"));
    onClose();
  };

  return (
    <Dialog title="Export Gantt as PNG" onConfirm={() => void save()} onCancel={onClose} confirmLabel={busy ? "Drawing…" : "Save PNG…"} error={error}>
      <div data-gantt-image-dialog>
        <Field label="Width" group="Size">
          {IMAGE_WIDTH_PRESETS.map((w) => (
            <Radio key={w} name="gi-size" value={`${w}` as GanttImageForm["size"]} current={form.size} onPick={(v) => set("size", v)}>
              {w}
            </Radio>
          ))}
          <Radio name="gi-size" value="custom" current={form.size} onPick={(v) => set("size", v)}>
            Custom
          </Radio>
          <Radio name="gi-size" value="scale" current={form.size} onPick={(v) => set("size", v)}>
            Scale
          </Radio>
        </Field>
        {form.size === "custom" && (
          <Field label="">
            <span>
              <input aria-label="Width in pixels" type="number" min={320} max={8000} step={10} value={form.customWidth} onChange={(e) => set("customWidth", e.target.value)} style={{ width: 90 }} /> px wide
            </span>
          </Field>
        )}
        {form.size === "scale" && (
          <Field label="">
            <span>
              <input aria-label="Scale" type="number" min={0.25} max={8} step={0.25} value={form.scale} onChange={(e) => set("scale", e.target.value)} style={{ width: 70 }} /> × the size on screen
            </span>
          </Field>
        )}
        <Field label="Dates" group="Dates">
          <Radio name="gi-range" value="visible" current={form.range} onPick={(v) => set("range", v)}>
            On screen
          </Radio>
          <Radio name="gi-range" value="programme" current={form.range} onPick={(v) => set("range", v)}>
            Whole programme
          </Radio>
          <Radio name="gi-range" value="custom" current={form.range} onPick={(v) => set("range", v)}>
            From…to
          </Radio>
        </Field>
        {form.range === "custom" && (
          <Field label="">
            <input aria-label="From" type="date" value={form.from} onChange={(e) => set("from", e.target.value)} />
            <span>to</span>
            <input aria-label="To" type="date" value={form.to} onChange={(e) => set("to", e.target.value)} />
          </Field>
        )}
        <Field label="Rows" group="Rows">
          <Radio name="gi-rows" value="view" current={form.rows} onPick={(v) => set("rows", v)}>
            As the view shows them
          </Radio>
          <Radio name="gi-rows" value="all" current={form.rows} onPick={(v) => set("rows", v)}>
            Every row
          </Radio>
        </Field>
        <Field label="Colours" group="Colours">
          <Radio name="gi-theme" value="light" current={form.theme} onPick={(v) => set("theme", v)}>
            Light, for slides and print
          </Radio>
          <Radio name="gi-theme" value="app" current={form.theme} onPick={(v) => set("theme", v)}>
            Match the app
          </Radio>
        </Field>
        <Field label="Include">
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}>
            <input type="checkbox" checked={form.grid} onChange={(e) => set("grid", e.target.checked)} /> Grid columns
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}>
            <input type="checkbox" checked={form.titleBlock} onChange={(e) => set("titleBlock", e.target.checked)} /> Title block
          </label>
        </Field>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
          <button type="button" className="tool" onClick={copy} disabled={!!error}>
            Copy to clipboard
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Mounted once in `App`; File ▸ Export ▸ Gantt as PNG… opens it through its store. */
export function GanttImageDialogHost({ onResult }: { onResult?: (title: string, result: unknown, action: string) => void }) {
  const open = useGanttImageDialogStore((s) => s.open);
  const close = useGanttImageDialogStore((s) => s.close);
  return open ? <GanttImageDialog onClose={close} onResult={onResult} /> : null;
}
