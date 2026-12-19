import { useRef, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useOutputStore } from "../../state/outputStore";
import { useSnapshotViewStore } from "../../state/snapshotViewStore";
import { conductor } from "../../conductor/actions";
import { Select } from "../../common/Select";
import { PERIOD_UNITS } from "../../model/dashboard";
import { PACK_CADENCES, PACK_DELIVERY_MODES, PACK_PAGE_SIZES, PACK_PART_KINDS, numberParts, type Pack, type PackPart, type PackSchedule } from "../../model/pack";
import { computeNextPackDue, dueScheduledPacks, validateWebhookUrl } from "../../engine/packSchedule";
import { PACK_PRESETS } from "../../model/packPresets";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { specRef } from "../../specRef";
import { OrphanSnapshots, SnapshotList } from "../SnapshotView";
import { useT } from "../../i18n";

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
  network: "Network diagram — PDM / PERT & phase swimlanes",
  moodboard: "Design board — visual canvas & swatches",
  finishSchedule: "Finish / FF&E schedule — specs, swatches & approvals",
  sheetComposer: "Architectural sheet set — composed ID-01, ID-02…",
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
    case "network":
      return { kind, title: "", appendix: false, layoutStyle: "standard", criticalOnly: false, showSummaries: false };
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

const DEFAULT_SCHEDULE: PackSchedule = {
  enabled: false,
  cadence: "weekly",
  dayOfWeek: 1,
  dayOfMonth: 1,
  timeUtc: "08:00",
  recipients: [],
  deliveryMode: "local",
};

const WEEKDAYS = [
  { value: "0", label: "Sunday" },
  { value: "1", label: "Monday" },
  { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" },
  { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" },
  { value: "6", label: "Saturday" },
];

export function PacksPanel() {
  const sheet = useSheetStore((s) => s.sheet);
  const templates = useOutputStore((s) => s.templates);
  const openSnapshot = useSnapshotViewStore((s) => s.open);
  const { t, tr } = useT();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState<{ text: string; error?: boolean; open?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const logoRef = useRef<HTMLInputElement | null>(null);
  const packs = sheet.packs ?? [];
  const snapshots = sheet.snapshots ?? [];
  const nowIso = new Date().toISOString();
  const duePacks = dueScheduledPacks(packs, nowIso);
  const reportOptions = (sheet.reports ?? []).map((r) => ({ value: r.id, label: r.name }));
  const dashboardOptions = (sheet.dashboards ?? []).map((d) => ({ value: d.id, label: d.name }));
  const templateOptions = [{ value: "", label: "The first output template" }, ...templates.map((t) => ({ value: t.id, label: t.name }))];

  const packQuery = search.trim().toLowerCase();
  const filteredPacks = packs.filter((p) => {
    if (!packQuery) return true;
    const partText = p.parts.map((pt) => `${pt.kind} ${pt.title ?? ""}`).join(" ");
    return `${p.name} ${p.title} ${p.subtitle} ${partText}`.toLowerCase().includes(packQuery);
  });

  const duplicatePack = async (p: Pack) => {
    const { id: _ignored, schedule: _sched, ...rest } = p;
    const r = await conductor.dispatch("pack.save", {
      ...rest,
      name: `${p.name} (copy)`,
    });
    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({ text: `Duplicated “${p.name}” as “${p.name} (copy)”.` });
  };

  const exportPacksJson = async () => {
    const r = await conductor.dispatch("pack.exportJson", {});
    const res = (r.ok ? r.result : { error: String(r.error) }) as { filename?: string; json?: string; count?: number; error?: string };
    if (res.error || typeof res.json !== "string") {
      return setMessage({ text: res.error ?? "Could not export report packs.", error: true });
    }
    const written = await saveArtifact({
      defaultName: res.filename ?? "packs.json",
      data: res.json,
      mime: "application/json;charset=utf-8",
      format: ARTIFACT_FORMATS.json,
      title: tr("Export report packs JSON"),
    });
    setMessage({ text: written ? `Exported ${res.count ?? 0} report pack${res.count === 1 ? "" : "s"}.` : "Export cancelled." });
  };

  const importPacksJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const json = await file.text();
      const r = await conductor.dispatch("pack.importJson", { json });
      const res = (r.ok ? r.result : { error: String(r.error) }) as { imported?: number; error?: string };
      if (res.error) return setMessage({ text: res.error, error: true });
      const n = res.imported ?? 0;
      setMessage({ text: n > 0 ? `Imported ${n} report pack${n === 1 ? "" : "s"}.` : "No valid report packs found in file.", error: n === 0 });
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), error: true });
    }
  };

  const save = async () => {
    if (!draft) return;
    const { id, schedule, ...rest } = draft;
    const cleanedSchedule = schedule
      ? {
          ...schedule,
          nextDueAt: schedule.enabled ? (computeNextPackDue(schedule, new Date().toISOString()) ?? undefined) : undefined,
        }
      : undefined;
    const r = await conductor.dispatch("pack.save", {
      ...(id ? { id } : {}),
      ...rest,
      ...(cleanedSchedule ? { schedule: cleanedSchedule } : {}),
      name: draft.name.trim(),
    });
    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({ text: `Saved “${draft.name.trim()}”. Produce it to make the document.` });
    setDraft(null);
  };

  const runDue = async () => {
    setBusy("runDue");
    const r = await conductor.dispatch("pack.runDue", {});
    setBusy(null);
    const res = (r.ok ? r.result : { error: r.error }) as { count?: number; error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({
      text: res.count ? `Produced ${res.count} due scheduled pack${res.count === 1 ? "" : "s"}.` : "No scheduled packs are due right now.",
    });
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
    <div style={{ overflow: "auto", height: "100%", fontSize: 12, boxSizing: "border-box" }}>
      <p style={{ ...note, paddingTop: 8 }}>
        Print several outputs as one numbered document{specRef("§12.10")}. Producing a pack freezes the pages for identical reprints.
      </p>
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
        <div style={{ padding: "4px 12px", display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className="tool" onClick={() => (setDraft(blank()), setMessage(null))}>
              New pack
            </button>
            <button
              type="button"
              className="tool"
              data-packs-export-json
              disabled={packs.length === 0}
              onClick={() => void exportPacksJson()}
            >
              {tr("Export JSON…")}
            </button>
            <button
              type="button"
              className="tool"
              data-packs-import-json
              onClick={() => importRef.current?.click()}
            >
              {tr("Import JSON…")}
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.currentTarget.value = "";
                void importPacksJson(file);
              }}
            />
            {packs.some((p) => p.schedule?.enabled) && (
              <button
                type="button"
                className="tool"
                disabled={busy !== null}
                onClick={() => void runDue()}
                title="Produce all enabled scheduled packs that are currently due"
              >
                {busy === "runDue" ? "Running…" : `Run due (${duePacks.length})`}
              </button>
            )}
          </div>
          {packs.length > 0 && (
            <input
              type="search"
              data-packs-search
              aria-label={tr("Search packs")}
              placeholder={tr("Search packs…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={field}
            />
          )}
          <div style={{ display: "grid", gap: 4 }}>
            <span style={{ color: "var(--text-dim)", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.4 }}>
              {t("packs.premade")}
            </span>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
              {PACK_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="tool"
                  title={preset.description}
                  style={{ fontSize: 11, textAlign: "left", whiteSpace: "normal", lineHeight: 1.25, padding: "4px 6px" }}
                  onClick={async () => {
                    const spec = preset.build(
                      {
                        name: sheet.name,
                        scheduleEnabled: sheet.scheduleEnabled,
                        reports: sheet.reports?.map((r) => ({ id: r.id, name: r.name })),
                        dashboards: sheet.dashboards?.map((d) => ({ id: d.id, name: d.name })),
                      },
                      packs.map((p) => p.name),
                    );
                    const r = await conductor.dispatch("pack.save", spec);
                    const res = (r.ok ? r.result : { error: r.error }) as { saved?: string; error?: string };
                    if (res.error) return setMessage({ text: res.error, error: true });
                    setMessage({ text: `Saved “${spec.name}”. Click Produce to generate the document.` });
                  }}
                >
                  {tr(preset.title)}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {!draft &&
        filteredPacks.map((p) => {
          const isDue = duePacks.some((d) => d.id === p.id);
          const snapCount = snapshots.filter((sn) => sn.kind === "pack" && sn.sourceId === p.id).length;
          return (
            <div key={p.id}>
              <div data-pack-item={p.id} style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 110px", minWidth: 0 }}>
                  <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                  <div data-pack-meta={p.id} style={{ fontSize: 10, color: "var(--text-dim)" }}>
                    {p.parts.length} {tr("parts")} · {snapCount} {tr("snapshots")}
                  </div>
                  {p.schedule?.enabled && (
                    <div style={{ fontSize: 10, color: isDue ? "var(--warn, #e09132)" : "var(--text-dim)" }}>
                      {p.schedule.cadence} @ {p.schedule.timeUtc} UTC
                      {isDue ? " · Due now" : p.schedule.nextDueAt ? ` · next ${p.schedule.nextDueAt.slice(0, 10)}` : ""}
                    </div>
                  )}
                </div>
                <button type="button" className="btn" disabled={busy !== null} onClick={() => void produce(p)} title="Produce the document from the schedule as it is now, and freeze it">
                  {busy === p.id ? "Producing…" : "Produce"}
                </button>
                <button type="button" className="tool" onClick={() => (setDraft({ ...p, parts: p.parts as unknown as Record<string, unknown>[] }), setMessage(null))}>
                  Edit
                </button>
                <button type="button" className="tool" data-pack-duplicate={p.id} onClick={() => void duplicatePack(p)}>
                  {tr("Duplicate")}
                </button>
                <button
                  type="button"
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
          );
        })}
      {!draft && packs.length === 0 ? (
        <p style={note}>No packs yet.</p>
      ) : !draft && filteredPacks.length === 0 ? (
        <p style={note}>{tr("No report packs match search.")}</p>
      ) : null}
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
                  <input
                    ref={logoRef}
                    type="file"
                    accept="image/png,image/jpeg"
                    aria-label="Pack logo"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      readLogo(e.target.files?.[0]);
                      e.currentTarget.value = "";
                    }}
                  />
                  <button type="button" className="tool" onClick={() => logoRef.current?.click()}>
                    {draft.logo ? tr("Replace logo…") : tr("Choose logo…")}
                  </button>
                  {draft.logo && (
                    <button type="button" className="tool" onClick={() => setDraft({ ...draft, logo: null })}>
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
                {p.kind === "network" && (
                  <div style={{ display: "grid", gap: 4 }}>
                    <Select
                      ariaLabel={`Part ${i + 1} layout`}
                      value={String(p.layoutStyle ?? "standard")}
                      options={[
                        { value: "standard", label: "Layout: Standard PDM" },
                        { value: "compact", label: "Layout: Compact" },
                        { value: "phase", label: "Layout: Phase swimlanes" },
                      ]}
                      onChange={(v) => setPart(i, { layoutStyle: v })}
                    />
                    <label style={check}>
                      <input type="checkbox" checked={p.criticalOnly === true} onChange={(e) => setPart(i, { criticalOnly: e.target.checked })} /> Critical path only
                    </label>
                    <label style={check}>
                      <input type="checkbox" checked={p.showSummaries === true} onChange={(e) => setPart(i, { showSummaries: e.target.checked })} /> Include summary tasks
                    </label>
                  </div>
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

          <fieldset style={box}>
            <legend>Scheduled delivery</legend>
            {(() => {
              const sched = draft.schedule ?? DEFAULT_SCHEDULE;
              const setSched = (patch: Partial<PackSchedule>) =>
                setDraft({ ...draft, schedule: { ...sched, ...patch } });
              return (
                <div style={{ display: "grid", gap: 6 }}>
                  <label style={check}>
                    <input
                      type="checkbox"
                      aria-label="Enable scheduled delivery"
                      checked={sched.enabled}
                      onChange={(e) => setSched({ enabled: e.target.checked })}
                    />
                    Enable recurring schedule
                  </label>
                  <label style={lab}>
                    Cadence
                    <Select
                      ariaLabel="Schedule cadence"
                      value={sched.cadence}
                      options={PACK_CADENCES.map((c) => ({ value: c, label: c[0]!.toUpperCase() + c.slice(1) }))}
                      onChange={(v) => setSched({ cadence: v as PackSchedule["cadence"] })}
                    />
                  </label>
                  {(sched.cadence === "weekly" || sched.cadence === "fortnightly") && (
                    <label style={lab}>
                      Day of week
                      <Select
                        ariaLabel="Schedule weekday"
                        value={String(sched.dayOfWeek)}
                        options={WEEKDAYS}
                        onChange={(v) => setSched({ dayOfWeek: Number(v) })}
                      />
                    </label>
                  )}
                  {sched.cadence === "monthly" && (
                    <label style={lab}>
                      Day of month (1–28)
                      <input
                        type="number"
                        min={1}
                        max={28}
                        aria-label="Day of month"
                        value={sched.dayOfMonth}
                        onChange={(e) => setSched({ dayOfMonth: Math.max(1, Math.min(28, Number(e.target.value) || 1)) })}
                        style={field}
                      />
                    </label>
                  )}
                  <label style={lab}>
                    Time (UTC HH:MM)
                    <input
                      aria-label="Schedule UTC time"
                      value={sched.timeUtc}
                      placeholder="08:00"
                      onChange={(e) => setSched({ timeUtc: e.target.value })}
                      style={field}
                    />
                  </label>
                  <label style={lab}>
                    Recipients (comma-separated)
                    <input
                      aria-label="Schedule recipients"
                      value={sched.recipients.join(", ")}
                      placeholder="pm@example.com, client@example.com"
                      onChange={(e) =>
                        setSched({
                          recipients: e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      style={field}
                    />
                  </label>
                  <label style={lab}>
                    Delivery mode
                    <Select
                      ariaLabel="Schedule delivery mode"
                      value={sched.deliveryMode ?? "local"}
                      options={PACK_DELIVERY_MODES.map((m) => ({
                        value: m,
                        label: m === "webhook" ? "Local snapshot + HTTPS webhook POST" : "Local snapshot only",
                      }))}
                      onChange={(v) => setSched({ deliveryMode: v as PackSchedule["deliveryMode"] })}
                    />
                  </label>
                  {sched.deliveryMode === "webhook" && (() => {
                    const urlCheck = sched.webhookUrl ? validateWebhookUrl(sched.webhookUrl) : null;
                    return (
                      <label style={lab}>
                        Webhook URL
                        <input
                          aria-label="Schedule webhook URL"
                          value={sched.webhookUrl ?? ""}
                          placeholder="https://hooks.example.com/sequence-pack"
                          onChange={(e) => setSched({ webhookUrl: e.target.value })}
                          style={field}
                        />
                        {urlCheck && !urlCheck.ok && (
                          <span style={{ fontSize: 10, color: "var(--danger)" }}>{urlCheck.reason}</span>
                        )}
                      </label>
                    );
                  })()}
                  {sched.enabled && (
                    <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                      Next due:{" "}
                      {computeNextPackDue(sched, new Date().toISOString()) ?? "Check HH:MM format"}
                      {sched.lastDeliveredAt ? ` · Last delivered: ${sched.lastDeliveredAt.slice(0, 16).replace("T", " ")} UTC` : ""}
                    </div>
                  )}
                </div>
              );
            })()}
          </fieldset>

          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="btn" disabled={!draft.name.trim()} onClick={() => void save()}>
              Save
            </button>
            <button type="button" className="tool" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const note: React.CSSProperties = { padding: "0 12px", margin: "4px 0", color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 };
const lab: React.CSSProperties = { display: "grid", gap: 3 };
const check: React.CSSProperties = { display: "flex", gap: 6, alignItems: "center" };
const box: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 6, background: "var(--bg-elev)", padding: "6px 8px", margin: 0 };
const field: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "3px 6px",
  minWidth: 0,
  width: "100%",
  boxSizing: "border-box",
};
