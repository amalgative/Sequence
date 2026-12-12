import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useOutputStore } from "../../state/outputStore";
import { useSnapshotViewStore } from "../../state/snapshotViewStore";
import { conductor } from "../../conductor/actions";
import { Select } from "../../common/Select";
import { PERIOD_UNITS } from "../../model/dashboard";
import { PACK_PAGE_SIZES, PACK_PART_KINDS, numberParts, type Pack, type PackPart } from "../../model/pack";
import { specRef } from "../../specRef";
import { OrphanSnapshots, SnapshotList } from "../SnapshotView";

/**
 * §12.10 — report packs: write one, produce it, reprint what was produced.
 *
 * ⚠ Saves, deletes and productions go through the CONDUCTOR (`pack.save`, `pack.delete`,
 * `pack.produce`), the door an agent uses (invariant 9).
 * ⚠ "Produce" is the one click §12.10 asks for, and it FREEZES the pages (owner's ruling): what it
 * made hangs under the pack as a snapshot, and reprinting last month's is opening that one and
 * exporting it — never producing again.
 */

type Draft = Omit<Pack, "id" | "parts"> & { id?: string; parts: Record<string, unknown>[] };

const KIND_LABEL: Record<string, string> = {
  narrative: "Narrative — text you write",
  programme: "Programme — through an output template",
  milestones: "Milestones — through an output template",
  milestoneMap: "Milestone map — the view, as laid out",
  lookahead: "Look-ahead",
  report: "Report table",
  dashboard: "Dashboard",
  sCurve: "S-curve (cost over time)",
  quality: "Quality scorecard",
  changes: "Change register — what moved since the last pack",
};

const starter = (kind: string): Record<string, unknown> => {
  switch (kind) {
    case "narrative":
      return { kind, title: "", appendix: false, text: "" };
    case "programme":
    case "milestones":
      return { kind, title: "", appendix: false, templateId: null };
    case "milestoneMap":
      return { kind, title: "", appendix: false, mapId: null };
    case "lookahead":
      return { kind, title: "", appendix: false, weeks: 3 };
    case "report":
      return { kind, title: "", appendix: false, reportId: "" };
    case "dashboard":
      return { kind, title: "", appendix: false, dashboardId: "" };
    case "sCurve":
      return { kind, title: "", appendix: false, unit: "month" };
    default:
      return { kind, title: "", appendix: false };
  }
};

const blank = (): Draft => ({ name: "", title: "", subtitle: "", organisation: "", logo: null, accent: "#1f4e79", size: "A3 landscape", cover: true, contents: true, parts: [] });

export function PacksPanel() {
  const sheet = useSheetStore((s) => s.sheet);
  const templates = useOutputStore((s) => s.templates);
  const openSnapshot = useSnapshotViewStore((s) => s.open);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean; open?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const packs = sheet.packs ?? [];
  const reportOptions = (sheet.reports ?? []).map((r) => ({ value: r.id, label: r.name }));
  const dashboardOptions = (sheet.dashboards ?? []).map((d) => ({ value: d.id, label: d.name }));
  const templateOptions = [{ value: "", label: "The first output template" }, ...templates.map((t) => ({ value: t.id, label: t.name }))];

  const save = async () => {
    if (!draft) return;
    const { id, ...rest } = draft;
    const r = await conductor.dispatch("pack.save", { ...(id ? { id } : {}), ...rest, name: draft.name.trim() });
    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({ text: `Saved “${draft.name.trim()}”. Produce it to make the document.` });
    setDraft(null);
  };

  const produce = async (pack: Pack) => {
    setBusy(pack.id);
    setMessage({ text: `Producing “${pack.name}”…` });
    const r = await conductor.dispatch("pack.produce", { packId: pack.id });
    setBusy(null);
    const res = (r.ok ? r.result : { error: r.error }) as { taken?: string; name?: string; pages?: number; problems?: string[]; error?: string };
    if (!res.taken) return setMessage({ text: res.error ?? "The pack could not be produced.", error: true });
    const warn = res.problems?.length ? ` ⚠ ${res.problems.join(" ")}` : "";
    setMessage({ text: `Produced “${res.name}”: ${res.pages} page${res.pages === 1 ? "" : "s"}, frozen.${warn}`, open: res.taken, error: !!warn });
  };

  const setPart = (i: number, patch: Record<string, unknown>) => draft && setDraft({ ...draft, parts: draft.parts.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const move = (i: number, by: number) => {
    if (!draft) return;
    const ps = [...draft.parts];
    const [p] = ps.splice(i, 1);
    ps.splice(Math.max(0, Math.min(ps.length, i + by)), 0, p);
    setDraft({ ...draft, parts: ps });
  };
  const readLogo = (file: File | undefined) => {
    if (!file || !draft) return;
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" && setDraft({ ...draft, logo: reader.result });
    reader.readAsDataURL(file);
  };
  // What the parts will print as, in print order — appendices last, lettered.
  const numbering = draft ? new Map(numberParts(draft.parts as unknown as PackPart[]).map(({ part, number }) => [part, number])) : new Map();

  return (
    // ⚠ Scrolls itself, like every rail panel — see the same note in `ReportsPanel`.
    <div style={{ overflow: "auto", height: "100%", fontSize: 12 }}>
      <div style={head}>REPORT PACKS{specRef("§12.10")}</div>
      <p style={note}>A pack prints several outputs as one numbered document. Producing it freezes the pages, so it can be reprinted exactly, whatever changes later.</p>
      {message && (
        <p role={message.error ? "alert" : "status"} style={{ ...note, color: message.error ? "var(--danger)" : "var(--text)" }}>
          {message.text}{" "}
          {message.open && (
            <button className="tool" onClick={() => openSnapshot(message.open!)}>
              Open it
            </button>
          )}
        </p>
      )}

      {!draft && (
        <div style={{ padding: "4px 12px" }}>
          <button className="tool" onClick={() => (setDraft(blank()), setMessage(null))}>
            New pack
          </button>
        </div>
      )}
      {!draft &&
        packs.map((p) => (
          <div key={p.id}>
            <div data-pack-item style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)", display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
              <button className="btn" disabled={busy !== null} onClick={() => void produce(p)} title="Produce the document from the schedule as it is now, and freeze it">
                {busy === p.id ? "Producing…" : "Produce"}
              </button>
              <button className="tool" onClick={() => (setDraft({ ...p, parts: p.parts as unknown as Record<string, unknown>[] }), setMessage(null))}>
                Edit
              </button>
              <button
                className="tool"
                aria-label={`Delete ${p.name}`}
                onClick={async () => {
                  const r = await conductor.dispatch("pack.delete", { packId: p.id });
                  setMessage(r.ok ? { text: `Deleted “${p.name}” — the packs it produced are kept. Undo brings it back.` } : { text: r.error, error: true });
                }}
              >
                ✕
              </button>
            </div>
            <SnapshotList sourceId={p.id} />
          </div>
        ))}
      {!draft && packs.length === 0 && <p style={note}>No packs yet.</p>}
      {!draft && <OrphanSnapshots kind="pack" />}

      {draft && (
        <div style={{ padding: "6px 12px", display: "grid", gap: 8 }}>
          <label style={lab}>
            Name
            <input aria-label="Pack name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} style={field} />
          </label>
          <fieldset style={box}>
            <legend>Cover and branding</legend>
            <div style={{ display: "grid", gap: 4 }}>
              <label style={check}>
                <input type="checkbox" aria-label="Cover page" checked={draft.cover} onChange={(e) => setDraft({ ...draft, cover: e.target.checked })} /> Cover page
              </label>
              <label style={check}>
                <input type="checkbox" aria-label="Contents page" checked={draft.contents} onChange={(e) => setDraft({ ...draft, contents: e.target.checked })} /> Contents page
              </label>
              <input aria-label="Pack title" placeholder="Title on the cover (default: the name)" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} style={field} />
              <input aria-label="Pack subtitle" placeholder="Subtitle (optional)" value={draft.subtitle} onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })} style={field} />
              <input aria-label="Pack organisation" placeholder="Organisation (optional)" value={draft.organisation} onChange={(e) => setDraft({ ...draft, organisation: e.target.value })} style={field} />
              <label style={lab}>
                Page size of the pack's own pages
                <Select ariaLabel="Pack page size" value={draft.size} options={PACK_PAGE_SIZES.map((s) => ({ value: s, label: s }))} onChange={(v) => setDraft({ ...draft, size: v as Draft["size"] })} />
              </label>
              <label style={{ ...check, justifyContent: "space-between" }}>
                Accent colour
                <input type="color" aria-label="Pack accent colour" value={draft.accent} onChange={(e) => setDraft({ ...draft, accent: e.target.value })} />
              </label>
              <label style={lab}>
                Logo
                <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input type="file" accept="image/png,image/jpeg" aria-label="Pack logo" onChange={(e) => readLogo(e.target.files?.[0])} />
                  {draft.logo && (
                    <button className="tool" onClick={() => setDraft({ ...draft, logo: null })}>
                      Remove
                    </button>
                  )}
                </span>
              </label>
            </div>
          </fieldset>

          {draft.parts.map((p, i) => (
            <fieldset key={i} data-part-editor={String(p.kind)} style={box}>
              <legend>
                {numbering.get(p as unknown as PackPart) ?? i + 1}. {KIND_LABEL[String(p.kind)]}
              </legend>
              <div style={{ display: "grid", gap: 4 }}>
                <input aria-label={`Part ${i + 1} title`} placeholder="Title (optional)" value={String(p.title ?? "")} onChange={(e) => setPart(i, { title: e.target.value })} style={field} />
                <label style={check}>
                  <input type="checkbox" aria-label={`Part ${i + 1} appendix`} checked={p.appendix === true} onChange={(e) => setPart(i, { appendix: e.target.checked })} /> Appendix (prints after the numbered sections)
                </label>
                {p.kind === "narrative" && <textarea aria-label={`Part ${i + 1} text`} value={String(p.text ?? "")} onChange={(e) => setPart(i, { text: e.target.value })} rows={5} style={field} placeholder="Paragraphs separated by a blank line; “- ” starts a bullet." />}
                {(p.kind === "programme" || p.kind === "milestones") && (
                  <Select ariaLabel={`Part ${i + 1} template`} value={String(p.templateId ?? "")} options={templateOptions} onChange={(v) => setPart(i, { templateId: v || null })} />
                )}
                {p.kind === "milestoneMap" && (
                  <Select
                    ariaLabel={`Part ${i + 1} milestone map`}
                    value={String(p.mapId ?? "")}
                    options={[{ value: "", label: "The first milestone map" }, ...(sheet.milestoneMaps ?? []).map((m) => ({ value: m.id as string, label: m.name }))]}
                    onChange={(v) => setPart(i, { mapId: v || null })}
                  />
                )}
                {p.kind === "lookahead" && (
                  <Select ariaLabel={`Part ${i + 1} weeks`} value={String(p.weeks)} options={Array.from({ length: 12 }, (_, k) => ({ value: String(k + 1), label: `${k + 1} week${k ? "s" : ""} from the data date` }))} onChange={(v) => setPart(i, { weeks: Number(v) })} />
                )}
                {p.kind === "report" && (
                  <Select ariaLabel={`Part ${i + 1} report`} value={String(p.reportId ?? "")} options={reportOptions.length ? reportOptions : [{ value: "", label: "No reports yet — write one first" }]} onChange={(v) => setPart(i, { reportId: v })} />
                )}
                {p.kind === "dashboard" && (
                  <Select ariaLabel={`Part ${i + 1} dashboard`} value={String(p.dashboardId ?? "")} options={dashboardOptions.length ? dashboardOptions : [{ value: "", label: "No dashboards yet — write one first" }]} onChange={(v) => setPart(i, { dashboardId: v })} />
                )}
                {p.kind === "sCurve" && <Select ariaLabel={`Part ${i + 1} period`} value={String(p.unit)} options={PERIOD_UNITS.map((u) => ({ value: u, label: `By ${u}` }))} onChange={(v) => setPart(i, { unit: v })} />}
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="tool" aria-label={`Move part ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button className="tool" aria-label={`Move part ${i + 1} down`} disabled={i === draft.parts.length - 1} onClick={() => move(i, 1)}>
                    ↓
                  </button>
                  <button className="tool" onClick={() => setDraft({ ...draft, parts: draft.parts.filter((_, j) => j !== i) })}>
                    Remove
                  </button>
                </div>
              </div>
            </fieldset>
          ))}

          <Select
            ariaLabel="Add a part"
            value=""
            placeholder="Add a part…"
            options={[{ value: "", label: "Add a part…" }, ...PACK_PART_KINDS.map((value) => ({ value, label: KIND_LABEL[value] }))]}
            onChange={(v) => v && setDraft({ ...draft, parts: [...draft.parts, starter(v)] })}
          />
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" disabled={!draft.name.trim()} onClick={() => void save()}>
              Save
            </button>
            <button className="tool" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const head: React.CSSProperties = { padding: "8px 12px 4px", color: "var(--text-dim)", fontSize: 10, letterSpacing: 0.4 };
const note: React.CSSProperties = { padding: "0 12px", margin: "4px 0", color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 };
const lab: React.CSSProperties = { display: "grid", gap: 3 };
const check: React.CSSProperties = { display: "flex", gap: 6, alignItems: "center" };
const box: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 4, padding: "4px 8px", margin: 0 };
const field: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "2px 5px",
  minWidth: 0,
};
