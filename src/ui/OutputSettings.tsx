/**
 * Template settings — `spec.md` §12.5–§12.8, `plan.md` invariant 5.
 *
 * "Bindings, styles, palettes, templates and column sets are **data, not
 * code**." A template whose fields cannot be changed is code wearing a schema:
 * §12.12 ships two families precisely because "most users will only ever adjust
 * a shipped one", and until this panel existed there was no way to adjust
 * anything at all.
 *
 * ⚠ **This is not §12.11's WYSIWYG layout designer** (ROADMAP 5.6). It edits the
 * template's *fields*; the designer lets you drag a title block around the page.
 * Building the second by accident, one control at a time, is the obvious failure
 * mode here — so this panel deliberately holds form controls only, and nothing
 * in it is positional.
 *
 * ⚠ **Shipped templates are read-only.** §12.12's families are the reference
 * point people compare their own against, and a workspace where "Report —
 * monthly pack" means something different on every machine has lost that. Edit
 * means duplicate first, which is one click and is what §12.5 means by
 * "duplicable".
 */

import { useState } from "react";
import { useOutputStore } from "../state/outputStore";
import { isTemplateLocked } from "../output/template";
import { anchorRowChoices } from "../output/annotation";
import { useSheetStore } from "../store/sheetStore";
import { PAGE_SIZES, PeriodBandSchema, type OutputTemplate, type PeriodBand } from "../output/template";
import {
  MAX_IMAGE_BYTES,
  bytesToImageSrc,
  encodePng,
  imageByteLength,
  pngScanlines,
  readImageSrc,
} from "../output/image";
import { ANNOTATION_KINDS, createAnnotation, type Annotation } from "../output/annotation";
import { Select } from "../common/Select";
import { Toggle } from "../common/Toggle";
import { specRef } from "../specRef";

const row: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  padding: "3px 0",
  fontSize: 11,
  color: "var(--text-dim)",
};

const groupTitle: React.CSSProperties = {
  fontSize: 10,
  textTransform: "uppercase",
  letterSpacing: 0.6,
  color: "var(--text-dim)",
  opacity: 0.75,
  margin: "12px 0 4px",
  paddingBottom: 3,
  borderBottom: "1px solid var(--border)",
};

const numberInput: React.CSSProperties = {
  width: 62,
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "2px 5px",
};

const TIER_UNITS = [
  { value: "day", label: "Days" },
  { value: "week", label: "Weeks" },
  { value: "month", label: "Months" },
  { value: "quarter", label: "Quarters" },
  { value: "year", label: "Years" },
  { value: "fiscalYear", label: "Fiscal years" },
  { value: "projectWeek", label: "Project weeks" },
] as const;

/**
 * How many rows the §12.9 anchor picker offers. A dropdown of a 16,000-row
 * programme is not a control; the cap is right and the COUNT it drops is
 * surfaced beside it (invariant 8).
 */
const ROW_OPTION_LIMIT = 200;

/**
 * One period band's fields.
 *
 * ⚠⚠ **Extracted so the sheet's list and the template's cannot drift.** Two
 * band editors is the UI-shaped version of the exact hazard `model/periodBand.ts`
 * describes for two band LISTS — the same object edited through two different
 * sets of controls acquires two different behaviours, and the one nobody looks
 * at is the one that rots. One editor, two callers.
 *
 * ⚠ `prefix` keeps the aria labels distinct. Two controls both called
 * "Band 1 label" is ambiguous to a screen reader and to anything driving the
 * app, and this panel is driven in verification.
 */
function BandFields({
  band,
  index,
  prefix,
  onChange,
  onRemove,
}: {
  band: PeriodBand;
  index: number;
  prefix: string;
  onChange: (patch: Partial<PeriodBand>) => void;
  onRemove: () => void;
}) {
  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: 4,
        padding: "5px 6px",
        marginBottom: 5,
      }}
    >
      <div style={{ ...row, paddingTop: 0 }}>
        <input
          aria-label={`${prefix} ${index + 1} label`}
          value={band.label}
          placeholder="Label…"
          onChange={(e) => onChange({ label: e.target.value })}
          style={{ ...numberInput, flex: 1, minWidth: 0 }}
        />
        <button
          aria-label={`Remove ${prefix.toLowerCase()} ${index + 1}`}
          onClick={onRemove}
          style={{
            background: "transparent",
            border: "1px solid var(--border)",
            borderRadius: 4,
            color: "var(--text-dim)",
            cursor: "pointer",
            font: "inherit",
            fontSize: 11,
            padding: "1px 6px",
          }}
        >
          ✕
        </button>
      </div>
      <div style={{ ...row, paddingBottom: 0 }}>
        <span>From</span>
        <input
          aria-label={`${prefix} ${index + 1} from`}
          type="date"
          value={band.from}
          onChange={(e) => onChange({ from: e.target.value })}
          style={{ ...numberInput, width: 118 }}
        />
      </div>
      <div style={{ ...row, paddingBottom: 0 }}>
        <span>To</span>
        <input
          aria-label={`${prefix} ${index + 1} to`}
          type="date"
          value={band.to}
          onChange={(e) => onChange({ to: e.target.value })}
          style={{ ...numberInput, width: 118 }}
        />
      </div>
      <div style={{ ...row, paddingBottom: 0 }}>
        <span>Colour</span>
        <input
          aria-label={`${prefix} ${index + 1} colour`}
          type="color"
          value={band.color}
          onChange={(e) => onChange({ color: e.target.value })}
          style={{ ...numberInput, width: 44, padding: 1 }}
        />
      </div>
    </div>
  );
}

/**
 * A picked file → the one PNG shape `output/image.ts` can embed.
 *
 * ⚠⚠ **THIS IS WHERE THE CONSTRAINT IS MET, and it has to be here.** The PDF can
 * embed only 8-bit non-interlaced RGB without alpha, and almost no logo on disk
 * is that: they are transparent PNGs, palettes, JPEGs. If normalisation happened
 * anywhere later, the failure mode would be a logo that shows in the preview and
 * is missing from the client's PDF — the worst outcome this feature has. Doing
 * it before the bytes are ever stored makes the stored form embeddable BY
 * CONSTRUCTION.
 *
 * ⚠ **Transparency is composited onto the page colour, and that is a real
 * limitation, not a detail.** A logo authored against a white page keeps a white
 * box if the palette's background later changes. The alternative is an `/SMask`
 * built from decompressed samples inside a module that must stay pure and
 * synchronous, which is a much larger change than the ruling asked for.
 *
 * ⚠ The long edge is capped. A 3000px logo is a photograph's worth of samples
 * for a title block, and it would hit `MAX_IMAGE_BYTES` for reasons the author
 * cannot see. The cap is reported alongside the result (invariant 8).
 */
const MAX_IMAGE_EDGE = 1200;

/**
 * §12.11's page scope — the WRITER for a page anchor's `onPage`.
 *
 * ⚠⚠ **It exists because the field would otherwise have none.** A page anchor
 * has always drawn on every sheet, and `onPage` is what lets an author say it
 * should not; a field read by `resolveAnchor` and written by nothing is this
 * repo's signature defect (`bar.fill`, `timescale.bands`, §12.7's header
 * fields), so the control lands in the same commit as the field.
 *
 * ⚠ Its own component, so the narrowing survives into the callbacks. Inside the
 * annotation list `anchor.kind === "page"` narrows the JSX and NOT the arrow
 * functions inside it, which is where a cast would have crept in.
 *
 * ⚠ The number is only shown when a page is actually chosen. A disabled input
 * carrying a stale sheet number reads as though the annotation were pinned to
 * it, which is the opposite of what `null` means.
 */
function PageScopeRow({
  anchor,
  index,
  total,
  onChange,
}: {
  anchor: Extract<Annotation["anchor"], { kind: "page" }>;
  index: number;
  /** How many sheets this template currently plots to, or 0 when unknown. */
  total: number;
  onChange: (anchor: Extract<Annotation["anchor"], { kind: "page" }>) => void;
}) {
  return (
    <div style={{ ...row, paddingBottom: 0 }}>
      <span>Shown on</span>
      <Select
        ariaLabel={`Annotation ${index + 1} page scope`}
        value={anchor.onPage === null ? "all" : "one"}
        onChange={(v) => onChange({ ...anchor, onPage: v === "all" ? null : Math.max(1, anchor.onPage ?? 1) })}
        options={[
          { value: "all", label: "Every page" },
          { value: "one", label: "One page" },
        ]}
      />
      {anchor.onPage !== null && (
        <input
          aria-label={`Annotation ${index + 1} page number`}
          type="number"
          min={1}
          step={1}
          value={anchor.onPage}
          /**
           * ⚠ Floored at 1 rather than allowed to reach 0. `onPage` is compared
           * against a 1-based `PageLayout.index`, so 0 matches no page at all —
           * the annotation would simply stop appearing and the panel would show
           * a number that looks like an answer.
           */
          onChange={(e) => onChange({ ...anchor, onPage: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
          style={{ ...numberInput, width: 52 }}
        />
      )}
      {/*
        Invariant 8 — a sheet number past the end is not refused, because the
        programme grows and a template outlives one month's page count. It is
        SAID, so an annotation that has quietly stopped appearing has a reason
        on screen rather than only in the plot.
      */}
      {anchor.onPage !== null && total > 0 && anchor.onPage > total && (
        <span style={{ color: "var(--text-dim)", fontSize: 10 }} title={`This template currently plots ${total} page${total === 1 ? "" : "s"}, so nothing is drawn on page ${anchor.onPage}.`}>
          past page {total}
        </span>
      )}
    </div>
  );
}

/**
 * A stored image's size, in units a reader can act on.
 *
 * ⚠ **Because `Math.round(bytes / 1024)` printed "0 KB" for a real logo**, which
 * says "nothing was stored" about a file that stored perfectly — the same
 * invariant-8 failure as not reporting at all, arrived at by rounding. Found by
 * driving the panel and reading what it actually said.
 */
function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  const kb = bytes / 1024;
  return kb < 10 ? `${kb.toFixed(1)} KB` : `${Math.round(kb)} KB`;
}

async function normaliseImage(
  file: File,
  background: string,
): Promise<{ src: string; width: number; height: number; scaled: boolean }> {
  const bitmap = await createImageBitmap(file);
  const long = Math.max(bitmap.width, bitmap.height);
  const k = long > MAX_IMAGE_EDGE ? MAX_IMAGE_EDGE / long : 1;
  const width = Math.max(1, Math.round(bitmap.width * k));
  const height = Math.max(1, Math.round(bitmap.height * k));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("No 2D canvas context is available to prepare the image.");
  // The composite that removes the alpha channel. Painting the background FIRST
  // is what makes the drop lossless rather than a black fringe on every edge.
  c.fillStyle = background;
  c.fillRect(0, 0, width, height);
  c.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const rgba = c.getImageData(0, 0, width, height).data;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }

  /**
   * ⚠ Real compression when the platform has it. `CompressionStream('deflate')`
   * emits an RFC 1950 zlib stream, which is exactly what a PNG's `IDAT` is —
   * and without it a modest logo lands near the ceiling on stored blocks alone,
   * so the cap would bite for a reason that has nothing to do with the ruling
   * it enforces. `encodePng` falls back on its own if this is absent.
   */
  let deflated: string | undefined;
  const raw = pngScanlines(rgb, width, height);
  if (typeof CompressionStream === "function") {
    const packed = new Uint8Array(
      await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate")))
        .arrayBuffer(),
    );
    let out = "";
    for (let i = 0; i < packed.length; i++) out += String.fromCharCode(packed[i]);
    deflated = out;
  }

  return { src: bytesToImageSrc(encodePng(rgb, width, height, deflated)), width, height, scaled: k < 1 };
}

export function OutputSettings({
  pageTotal,
}: {
  /**
   * How many sheets the template currently plots to — §12.11's page scope uses
   * it to say when a chosen sheet number is past the end.
   *
   * ⚠ **Required, and passed in rather than recomputed.** This panel has no
   * plot of its own, and calling `plot()` a second time to count pages would be
   * a second opinion about the pagination — the one that disagrees with the
   * preview standing next to it. The preview already holds the answer.
   */
  pageTotal: number;
}) {
  const templates = useOutputStore((s) => s.templates);
  const activeId = useOutputStore((s) => s.activeId);
  const update = useOutputStore((s) => s.update);
  const duplicate = useOutputStore((s) => s.duplicate);

  const derived = useSheetStore((s) => s.derived);
  const sheet = useSheetStore((s) => s.sheet);

  const t = templates.find((x) => x.id === activeId) ?? templates[0];

  // Rows by name, so an anchor is chosen the way a person thinks about it.
  const rowLabel = (r: (typeof sheet.rows)[number]) =>
    String(r.cells[sheet.columns[0]?.id ?? ""] ?? "(unnamed)").slice(0, 28) || "(unnamed)";
  /**
   * ⚠ **Capped, and the cap is SURFACED** (invariant 8: "anywhere a limit is
   * hit, the count that was dropped is surfaced"). A dropdown of a 16,000-row
   * programme is not a control, so the cap is right — but it silently offered
   * the first 200 and said nothing, so on a 400-row job you could not anchor an
   * annotation past row 200 and nothing explained why.
   *
   * ⚠ **And any row already anchored is kept, wherever it sits.** Without this
   * an annotation anchored past the cap — by a file, or by `output.setTemplate`
   * — had no matching option in its own picker, so the control showed something
   * other than the anchor actually in force. A limit that misreports existing
   * data is worse than one that merely omits.
   */
  const choices = anchorRowChoices(
    sheet.rows.map((r) => r.id),
    t.annotations,
    ROW_OPTION_LIMIT,
  );
  const byId = new Map<string, (typeof sheet.rows)[number]>(sheet.rows.map((r) => [r.id, r]));
  const rowOptions = choices.rowIds.map((id) => ({
    value: id,
    label: byId.has(id) ? rowLabel(byId.get(id)!) : id,
  }));
  const rowsOmitted = choices.omitted;
  // The programme's own span, so switching emphasis on lands on something
  // meaningful instead of an empty field the user has to guess at.
  const defaultFrom = derived?.projectStart ?? "";
  const defaultTo = derived?.projectFinish ?? "";
  // §12.12's families are a fixed reference point — adjusting one means
  // duplicating it, which is exactly what §12.5 calls "duplicable".
  // ⚠ Shared with `output.setTemplate`, which refuses on the same test. Two
  // copies of this rule is two chances for the action to rewrite a reference
  // template the panel would not let anyone touch.
  const locked = isTemplateLocked(t);
  /**
   * What the last image pick actually did — resized, how many bytes, or why it
   * was refused. ⚠ Invariant 8: a limit that is applied is a limit that is SAID.
   * Silently shrinking somebody's logo, or silently dropping it, is the failure
   * this panel exists to avoid.
   */
  const [imageNote, setImageNote] = useState<string | null>(null);

  const set = (patch: Partial<OutputTemplate>) => update(t.id, patch);
  const setPage = (patch: Partial<OutputTemplate["page"]>) => set({ page: { ...t.page, ...patch } });
  const setBar = (patch: Partial<OutputTemplate["bar"]>) => set({ bar: { ...t.bar, ...patch } });
  const setType = (patch: Partial<OutputTemplate["type"]>) => set({ type: { ...t.type, ...patch } });
  const setScale = (patch: Partial<OutputTemplate["timescale"]>) =>
    set({ timescale: { ...t.timescale, ...patch } });

  /**
   * ⚠⚠ **TWO band lists, and which one you are editing is the whole point.**
   *
   * The SHEET's bands are facts about the programme — where Phase 2 runs — and
   * §6.2 draws them on the Gantt as well, so one list serves both and the two
   * artifacts cannot disagree (`model/periodBand.ts`).
   *
   * The TEMPLATE's own `timescale.bands` are genuinely presentational: the
   * window a particular report covers has no business on the working timeline.
   * The plotter has always drawn them — `plot.ts` concatenates the two lists —
   * and until now **nothing authored them**, which is this repo's signature
   * defect: a field finished at both ends with nothing in the middle, exactly as
   * `bar.fill` was before it was wired.
   *
   * ⚠ They are kept visibly apart in the panel rather than merged into one
   * editor. A merged list would be the drift `periodBand.ts` warns about wearing
   * a nicer coat — a reader could put a phase on the template, where the Gantt
   * would never show it.
   */
  const bands = sheet.periodBands;
  const addPeriodBand = useSheetStore((st) => st.addPeriodBand);
  const updatePeriodBand = useSheetStore((st) => st.updatePeriodBand);
  const deletePeriodBand = useSheetStore((st) => st.deletePeriodBand);
  const setBand = (i: number, patch: Partial<(typeof bands)[number]>) =>
    updatePeriodBand(i, patch);

  /**
   * The template's own bands. No store action and no undo entry: a template is
   * data on the output store (invariant 5), like every other field in this
   * panel — the sheet's bands need `updatePeriodBand` because they are a SHEET
   * edit and belong on the sheet's undo stack.
   */
  const templateBands = t.timescale.bands;
  const setTemplateBand = (i: number, patch: Partial<PeriodBand>) =>
    setScale({ bands: templateBands.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const deleteTemplateBand = (i: number) =>
    setScale({ bands: templateBands.filter((_, j) => j !== i) });
  const addTemplateBand = () =>
    setScale({
      // ⚠ Built through the SCHEMA rather than by hand, so a band added here is
      // the same object a stored template parses back — `colour` and `opacity`
      // take their declared defaults instead of whatever this file guesses.
      bands: [
        ...templateBands,
        PeriodBandSchema.parse({ from: defaultFrom, to: defaultTo, label: "Report window" }),
      ],
    });

  const setAnnotation = (i: number, patch: Partial<Annotation>) =>
    set({ annotations: t.annotations.map((a, j) => (j === i ? { ...a, ...patch } : a)) });

  const pickImage = async (i: number, file: File) => {
    setImageNote(null);
    try {
      const out = await normaliseImage(file, t.palette.background);
      const bytes = imageByteLength(out.src);
      // ⚠ REFUSED rather than stored, and the number is given. A template syncs;
      // an image past the ceiling is the imagery A8 puts in a document store.
      if (bytes > MAX_IMAGE_BYTES) {
        setImageNote(
          `That image is ${sizeLabel(bytes)} once prepared, over the ` +
            `${Math.round(MAX_IMAGE_BYTES / 1024)} KB a template may carry. A logo belongs on a ` +
            `template; a picture that size belongs in a document store. Try a smaller one.`,
        );
        return;
      }
      // ⚠ Read it back through the SAME reader the plotter uses before storing.
      // A file that only this panel can parse is a logo that vanishes from the PDF.
      if (!readImageSrc(out.src)) {
        setImageNote("That image could not be prepared for embedding, so it was not stored.");
        return;
      }
      setAnnotation(i, { src: out.src, width: 0, height: 0 });
      setImageNote(
        `${out.width}×${out.height}, ${sizeLabel(bytes)}` +
          (out.scaled ? ` — scaled down to ${MAX_IMAGE_EDGE}px on its long edge` : "") +
          ". Transparency was flattened onto the page colour.",
      );
    } catch (e) {
      setImageNote(e instanceof Error ? e.message : String(e));
    }
  };

  /** A fresh anchor of the chosen kind, with defaults that land somewhere real. */
  const anchorOf = (kind: string): Annotation["anchor"] => {
    if (kind === "row") return { kind: "row", rowId: rowOptions[0]?.value ?? "", dx: 4, dy: -4 };
    if (kind === "date") return { kind: "date", date: defaultFrom, y: 0.5, dx: 0 };
    return { kind: "page", x: 0.5, y: 0.5, onPage: null };
  };

  const tiers = t.timescale.tiers;
  const setTier = (i: number, unit: string) => {
    const next = tiers.map((tier, j) => (j === i ? { ...tier, unit: unit as never } : tier));
    setScale({ tiers: next });
  };

  return (
    <div
      style={{
        width: 250,
        flex: "0 0 auto",
        borderLeft: "1px solid var(--border)",
        background: "var(--bg-panel)",
        overflow: "auto",
        padding: "8px 10px 16px",
      }}
    >
      {locked && (
        <div
          style={{
            fontSize: 11,
            lineHeight: 1.45,
            color: "var(--text-dim)",
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            padding: "6px 8px",
          }}
        >
          <strong style={{ color: "var(--text)" }}>{t.name}</strong> is a shipped
          template, so it stays as it shipped — it is the thing your own is
          compared against.
          <button
            onClick={() => duplicate(t.id, `${t.name} (copy)`)}
            style={{
              marginTop: 6,
              width: "100%",
              background: "var(--accent, #2c6fb5)",
              border: 0,
              borderRadius: 4,
              color: "var(--accent-fg)",
              cursor: "pointer",
              font: "inherit",
              fontSize: 11,
              padding: "4px 8px",
            }}
          >
            Duplicate to edit
          </button>
        </div>
      )}

      <fieldset
        disabled={locked}
        style={{ border: 0, margin: 0, padding: 0, opacity: locked ? 0.5 : 1 }}
      >
        {/* ---- page, §12.6 ---- */}
        <div style={groupTitle}>Page</div>
        <div style={row}>
          <span>Size</span>
          <Select
            ariaLabel="Page size"
            value={t.page.sizeId}
            onChange={(v) => setPage({ sizeId: v })}
            options={PAGE_SIZES.map((p) => ({ value: p.id, label: p.label }))}
          />
        </div>
        <div style={row}>
          <span>Orientation</span>
          <Select
            ariaLabel="Orientation"
            value={t.page.orientation}
            onChange={(v) => setPage({ orientation: v as "portrait" | "landscape" })}
            options={[
              { value: "landscape", label: "Landscape" },
              { value: "portrait", label: "Portrait" },
            ]}
          />
        </div>
        <div style={row}>
          <span>Fit</span>
          <Select
            ariaLabel="Fit mode"
            value={t.page.fitToPages === null ? "tile" : "fit"}
            onChange={(v) => setPage({ fitToPages: v === "tile" ? null : 1 })}
            options={[
              { value: "fit", label: "Fit to N pages" },
              { value: "tile", label: "Fix scale, tile" },
            ]}
          />
        </div>
        {t.page.fitToPages === null ? (
          <div style={row}>
            <span title="Millimetres per day — a physical scale, not pixels">mm / day</span>
            <input
              aria-label="Millimetres per day"
              type="number"
              min={0.2}
              step={0.5}
              value={t.page.mmPerDay}
              onChange={(e) => setPage({ mmPerDay: Number(e.target.value) || 1 })}
              style={numberInput}
            />
          </div>
        ) : (
          <div style={row}>
            <span>Pages wide</span>
            <input
              aria-label="Pages wide"
              type="number"
              min={1}
              step={1}
              value={t.page.fitToPages}
              onChange={(e) => setPage({ fitToPages: Math.max(1, Number(e.target.value) || 1) })}
              style={numberInput}
            />
          </div>
        )}
        <div style={row}>
          <span title="0 is timeline only — the presentation case">Grid share</span>
          <input
            aria-label="Grid share"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={t.page.splitRatio}
            onChange={(e) => setPage({ splitRatio: Number(e.target.value) })}
            style={{ width: 90 }}
          />
        </div>
        <div style={row}>
          <span>Collapse to level</span>
          <input
            aria-label="Collapse to level"
            type="number"
            min={0}
            step={1}
            placeholder="all"
            value={t.page.collapseToLevel ?? ""}
            onChange={(e) =>
              setPage({ collapseToLevel: e.target.value === "" ? null : Math.max(1, Number(e.target.value)) })
            }
            style={numberInput}
          />
        </div>

        {/* ---- timescale, §12.8 ---- */}
        <div style={groupTitle}>Timescale</div>
        {[0, 1, 2].map((i) => (
          <div style={row} key={i}>
            <span>Tier {i + 1}</span>
            <Select
              ariaLabel={`Timescale tier ${i + 1}`}
              value={tiers[i]?.unit ?? "none"}
              onChange={(v) => {
                if (v === "none") setScale({ tiers: tiers.slice(0, i) });
                else if (i >= tiers.length)
                  setScale({ tiers: [...tiers, { unit: v as never, align: "start" }] });
                else setTier(i, v);
              }}
              options={[
                { value: "none", label: "— none —" },
                ...TIER_UNITS.map((u) => ({ value: u.value as string, label: u.label })),
              ]}
            />
          </div>
        ))}

        {/* ---- style, §12.7 ---- */}
        <div style={groupTitle}>Style</div>
        <div style={row}>
          <span title="Print-safe and monochrome exist because the monthly A3 gets photocopied">
            Palette
          </span>
          <Select
            ariaLabel="Palette variant"
            value={t.palette.variant}
            onChange={(v) =>
              set({ palette: { ...t.palette, variant: v as "colour" | "printSafe" | "mono" } })
            }
            options={[
              { value: "colour", label: "Full colour" },
              { value: "printSafe", label: "Print-safe" },
              { value: "mono", label: "Monochrome" },
            ]}
          />
        </div>
        {/*
          §12.5 — "a page is not obliged to look like the screen". This is
          `bar.fill`, and it is the field the comment below used to cite as the
          example of the product's standing failure: finished at both ends with
          nothing in the middle. It is now wired (`plot.ts` `barFill`) and
          authored here, so that list is one shorter.

          ⚠ **Two controls for one field, because `null` is a real state.** The
          swatch cannot express "unset" — an `<input type="color">` always holds a
          colour — so the choice of WHETHER the template states a colour is its
          own control. Collapsing them would have meant either no way back to the
          palette, or a magic colour meaning "inherit", which is the sentinel
          problem the v1→v2 migration exists to clean up.
        */}
        <div style={row}>
          <span title="Below the critical path and below a rule — above the palette's default">
            Bar colour
          </span>
          <Select
            ariaLabel="Bar colour source"
            value={t.bar.fill ? "template" : ""}
            onChange={(v) => setBar({ fill: v === "template" ? (t.bar.fill ?? t.palette.bar) : null })}
            options={[
              { value: "", label: "From palette" },
              { value: "template", label: "This template" },
            ]}
          />
        </div>
        {t.bar.fill !== null && (
          <>
            <div style={row}>
              <span>Colour</span>
              <input
                aria-label="Template bar colour"
                type="color"
                value={t.bar.fill}
                onChange={(e) => setBar({ fill: e.target.value })}
                style={{ ...numberInput, width: 44, padding: 1 }}
              />
            </div>
            <p style={{ ...row, display: "block", lineHeight: 1.4, opacity: 0.8 }}>
              Used for ordinary task bars only. The critical path, a conditional
              formatting rule{specRef("§3.5")} and a palette mapping all still win, and
              summary bars keep the palette's summary colour — one colour cannot speak for
              both.
            </p>
          </>
        )}
        {/*
          §12.7 — "Height, as a fixed value or scaled from a numeric column
          (§3.5)". ⚠ Authored HERE rather than left as a schema field: this
          product's standing failure is a field finished at both ends with
          nothing in the middle.
        */}
        <div style={row}>
          <span>Bar height</span>
          <Select
            ariaLabel="Bar height source"
            value={t.bar.heightBy ?? ""}
            onChange={(v) => setBar({ heightBy: v === "" ? null : v })}
            options={[
              { value: "", label: "Fixed" },
              // Only numeric columns: "scaled from a NUMERIC column". Offering a
              // text column would produce a page of identical bars and no
              // explanation of why.
              ...sheet.columns
                .filter((c) => c.type === "number" || c.type === "currency" || c.type === "percent")
                .map((c) => ({ value: c.id, label: `Scale by ${c.name}` })),
            ]}
          />
        </div>
        {t.bar.heightBy && (
          <p style={{ ...row, display: "block", lineHeight: 1.4, opacity: 0.8 }}>
            Normalized across the whole sheet, so the same task is the same
            height on every page of a tiled plot. The smallest value draws at{" "}
            {Math.round(t.bar.heightMin * 100)}% of the row and the largest at{" "}
            {Math.round(t.bar.height * 100)}%. A blank or non-numeric cell draws
            at the full height rather than vanishing.
          </p>
        )}
        <div style={row}>
          <span>Stroke cap</span>
          <Select
            ariaLabel="Stroke cap"
            value={t.bar.cap}
            onChange={(v) => setBar({ cap: v as OutputTemplate["bar"]["cap"] })}
            options={[
              { value: "butt", label: "Butt" },
              { value: "round", label: "Round" },
              { value: "square", label: "Square" },
            ]}
          />
        </div>
        <div style={row}>
          <span>Bar shape</span>
          <Select
            ariaLabel="Bar shape"
            value={t.bar.shape}
            onChange={(v) => setBar({ shape: v as never })}
            options={[
              { value: "rectangle", label: "Rectangle" },
              { value: "rounded", label: "Rounded" },
              { value: "chevron", label: "Chevron" },
              { value: "hairline", label: "Hairline" },
            ]}
          />
        </div>
        <div style={row}>
          <span>Progress</span>
          <Select
            ariaLabel="Progress rendering"
            value={t.bar.progress}
            onChange={(v) => setBar({ progress: v as never })}
            options={[
              { value: "overlay", label: "Overlay bar" },
              { value: "hatch", label: "Hatch" },
              { value: "darken", label: "Darken" },
              { value: "none", label: "None" },
            ]}
          />
        </div>
        <div style={row}>
          <span>Milestone</span>
          <Select
            ariaLabel="Milestone shape"
            value={t.bar.milestoneShape}
            onChange={(v) => setBar({ milestoneShape: v as never })}
            options={[
              { value: "diamond", label: "Diamond" },
              { value: "triangle", label: "Triangle" },
              { value: "circle", label: "Circle" },
              { value: "square", label: "Square" },
              { value: "flag", label: "Flag" },
            ]}
          />
        </div>
        <div style={row}>
          <span>Baseline bar</span>
          <Select
            ariaLabel="Baseline rendering"
            value={t.bar.baseline}
            onChange={(v) => setBar({ baseline: v as never })}
            options={[
              { value: "beneath", label: "Beneath" },
              { value: "behind", label: "Behind" },
              { value: "ghost", label: "Ghosted" },
              { value: "none", label: "None" },
            ]}
          />
        </div>
        <div style={row}>
          <span>Row banding</span>
          <Toggle
            label=""
            checked={t.type.rowBanding}
            onChange={(v) => setType({ rowBanding: v })}
          />
        </div>

        {/* ---- §12.7's column header angle ---- */}
        <div style={row}>
          <span title="Turning headers lets a narrow column keep a readable name">
            Header angle
          </span>
          <input
            aria-label="Column header angle"
            type="number"
            min={0}
            max={90}
            step={5}
            value={t.type.columnHeaderAngle}
            onChange={(e) =>
              // ⚠ Clamped here as well as in the schema. A number input will hand
              // you 900 quite happily, and the schema would reject the whole
              // template rather than the keystroke.
              setType({ columnHeaderAngle: Math.max(0, Math.min(90, Number(e.target.value) || 0)) })
            }
            style={{ ...numberInput, width: 56 }}
          />
          <span style={{ opacity: 0.7, fontSize: 10 }}>0 = level, 90 = vertical</span>
        </div>
        <div style={row}>
          <span>Header position</span>
          <Select
            ariaLabel="Column header position"
            /**
             * ⚠ "Automatic" is a real value, not a blank. §12.7's default DEPENDS
             * ON THE ANGLE — level headers start at the leading edge, rotated ones
             * centre — so "unset" is the setting most templates should keep, and
             * it has to be selectable to be returned to.
             */
            value={t.type.columnHeaderAlign ?? "auto"}
            onChange={(v) =>
              setType({ columnHeaderAlign: v === "auto" ? undefined : (v as never) })
            }
            options={[
              { value: "auto", label: "Automatic" },
              { value: "start", label: "Start" },
              { value: "middle", label: "Middle" },
              { value: "end", label: "End" },
            ]}
          />
        </div>
        <p style={{ ...row, display: "block", lineHeight: 1.4, opacity: 0.8, paddingTop: 0 }}>
          {t.type.columnHeaderAngle === 0
            ? "Headers read across. A narrow column truncates its name."
            : `Headers lean at ${t.type.columnHeaderAngle}°, and the header band grows to fit them. ` +
              "Right-click a column header to set one on its own."}
        </p>

        {/* ---- emphasis, §12.8 ---- */}
        <div style={groupTitle}>Emphasis</div>
        <div style={row}>
          <span title="A curtain greys everything outside the window; a highlight does the inverse">
            Window
          </span>
          <Select
            ariaLabel="Emphasis mode"
            value={t.curtain ? t.curtain.mode : "off"}
            onChange={(v) =>
              set({
                curtain:
                  v === "off"
                    ? null
                    : {
                        // Seed from the programme's own span rather than "".
                        // An empty date is not a neutral starting value: the
                        // plotter used to throw on it and take the app to a
                        // blank page. It is defensive there now too, but a
                        // control should not hand a module a value it cannot
                        // read.
                        from: t.curtain?.from || defaultFrom,
                        to: t.curtain?.to || defaultTo,
                        mode: v as "curtain" | "highlight",
                      },
              })
            }
            options={[
              { value: "off", label: "Off" },
              { value: "curtain", label: "Curtain" },
              { value: "highlight", label: "Highlight" },
            ]}
          />
        </div>
        {t.curtain && (
          <>
            <div style={row}>
              <span>From</span>
              <input
                aria-label="Emphasis from"
                type="date"
                value={t.curtain.from}
                onChange={(e) => set({ curtain: { ...t.curtain!, from: e.target.value } })}
                style={{ ...numberInput, width: 118 }}
              />
            </div>
            <div style={row}>
              <span>To</span>
              <input
                aria-label="Emphasis to"
                type="date"
                value={t.curtain.to}
                onChange={(e) => set({ curtain: { ...t.curtain!, to: e.target.value } })}
                style={{ ...numberInput, width: 118 }}
              />
            </div>
          </>
        )}

        {/* ---- period bands, §12.8 ---- */}
        {/*
          §12.7's inherit / override / layer. ⚠ Surfaced in the panel rather than
          left as a field, because the clause's whole reason for existing is that
          "inheriting silently is how a client deliverable ends up carrying the
          scheduler's private amber highlighting" — a switch nobody can see is
          exactly as silent as no switch.
        */}
        <div style={groupTitle}>Sheet formatting</div>
        <div style={row}>
          <span>Screen rules</span>
          <Select
            ariaLabel="Sheet formatting"
            value={t.bar.sheetFormatting}
            onChange={(v) => setBar({ sheetFormatting: v as OutputTemplate["bar"]["sheetFormatting"] })}
            options={[
              { value: "inherit", label: "Inherit" },
              { value: "override", label: "Ignore (template only)" },
              { value: "layer", label: "Layer (template colour on top)" },
            ]}
          />
        </div>
        <p style={{ ...row, display: "block", lineHeight: 1.4, opacity: 0.8 }}>
          {/*
            ⚠ The wording names CELLS now. The switch is stored under `bar`, but
            it has always meant "the sheet's screen formatting" (§12.7) and the
            §3.5 rules it governs are one list — since those rules reach the
            plotted grid as well as the bars, a line that mentioned only bars
            would understate what the switch does, which is the same silence the
            clause was written against.
          */}
          {t.bar.sheetFormatting === "inherit"
            ? `This template reproduces the sheet's conditional formatting rules${specRef("§3.5")} on the bars AND in the table — colours, weight, bar height, labels — plus any per-bar overrides, including anything you styled for your own use.`
            : t.bar.sheetFormatting === "override"
              ? "The sheet's rules and per-bar overrides are ignored everywhere; the deliverable looks like this template and nothing else."
              : "The template's palette drives the colour; the sheet's shapes, dashes, heights, labels and cell styling still come through."}
        </p>

        <div style={groupTitle}>Period bands</div>
        <p style={{ ...row, display: "block", lineHeight: 1.4, opacity: 0.8 }}>
          {/*
            ⚠ This line used to end "data-driven bands wait on §3.5's rule engine
            reaching §12". It has reached §12 (2026-07-28), so the sentence
            promised a dependency that no longer exists. Bands driven by data
            (§12.8) are simply not built; say that instead.
          */}
          Drawn behind the bars — phases, sections, shutdowns. Held on the sheet,
          so these show on the Gantt as well as in output and the two cannot
          disagree. Entered by hand — bands driven from a column{specRef("§12.8")} are
          not built.
        </p>
        {bands.map((b, i) => (
          <BandFields
            key={i}
            band={b}
            index={i}
            prefix="Band"
            onChange={(patch) => setBand(i, patch)}
            onRemove={() => deletePeriodBand(i)}
          />
        ))}
        <button
          onClick={() =>
            // Seeded from the programme, like the emphasis window — an empty
            // date is not a neutral starting value, it is one the plotter and
            // the Gantt both have to defend against.
            addPeriodBand({ from: defaultFrom, to: defaultTo, label: "Phase" })
          }
          style={{
            width: "100%",
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            color: "var(--text)",
            cursor: "pointer",
            font: "inherit",
            fontSize: 11,
            padding: "3px 8px",
          }}
        >
          Add a band
        </button>

        <div style={{ ...groupTitle, marginTop: 10 }}>This template's own bands</div>
        <p style={{ ...row, display: "block", lineHeight: 1.4, opacity: 0.8 }}>
          {/*
            ⚠ The distinction has to be stated, not implied by which heading the
            control sits under. A reader who puts a PHASE here gets a band that
            the Gantt never shows — the drift `model/periodBand.ts` exists to
            prevent, arrived at through the UI instead of the model.
          */}
          Drawn on this template only, and never on the Gantt — for bands that
          are about the report rather than about the programme, like the window
          this issue covers. Put phases and shutdowns above instead, so the
          screen and the page agree.
        </p>
        {templateBands.map((b, i) => (
          <BandFields
            key={i}
            band={b}
            index={i}
            prefix="Template band"
            onChange={(patch) => setTemplateBand(i, patch)}
            onRemove={() => deleteTemplateBand(i)}
          />
        ))}
        <button
          onClick={addTemplateBand}
          style={{
            width: "100%",
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            color: "var(--text)",
            cursor: "pointer",
            font: "inherit",
            fontSize: 11,
            padding: "3px 8px",
          }}
        >
          Add a template band
        </button>

        {/* ---- annotations, §12.9 ---- */}
        <div style={groupTitle}>Annotations</div>
        <p style={{ ...row, display: "block", lineHeight: 1.4, opacity: 0.8 }}>
          Notes that live on the template, so next month's report is a re-run
          rather than a rebuild. Anchor one to a row and it follows that row.
        </p>
        {t.annotations.map((a, i) => (
          <div
            key={a.id}
            style={{
              border: "1px solid var(--border)",
              borderRadius: 4,
              padding: "5px 6px",
              marginBottom: 5,
            }}
          >
            <div style={{ ...row, paddingTop: 0 }}>
              <Select
                ariaLabel={`Annotation ${i + 1} kind`}
                value={a.kind}
                onChange={(v) => setAnnotation(i, { kind: v as Annotation["kind"] })}
                options={ANNOTATION_KINDS.map((k) => ({ value: k as string, label: k }))}
              />
              <button
                aria-label={`Remove annotation ${i + 1}`}
                onClick={() => set({ annotations: t.annotations.filter((x) => x.id !== a.id) })}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: 4,
                  color: "var(--text-dim)",
                  cursor: "pointer",
                  font: "inherit",
                  fontSize: 11,
                  padding: "1px 6px",
                }}
              >
                ✕
              </button>
            </div>
            {/* ⚠ A north point has no text — its `N` is drawn, not authored —
                so the box is replaced by the one control it does need. A field
                offered where it does nothing invites somebody to type in it and
                wonder why nothing happened. */}
            {a.kind === "image" ? (
              <div style={{ marginTop: 3 }}>
                <input
                  aria-label={`Annotation ${i + 1} image`}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    // ⚠ Cleared so re-picking the SAME file fires a change again.
                    e.target.value = "";
                    if (file) void pickImage(i, file);
                  }}
                  style={{ ...numberInput, width: "100%", fontSize: 10 }}
                />
                <p style={{ ...row, display: "block", lineHeight: 1.4, opacity: 0.8, paddingBottom: 0 }}>
                  {a.src
                    ? `Stored on the template — ${sizeLabel(imageByteLength(a.src))}.`
                    : "No image yet. A logo travels with the template; a picture belongs in a document store."}
                </p>
                {imageNote && (
                  <p style={{ ...row, display: "block", lineHeight: 1.4, paddingTop: 0, fontSize: 10 }}>
                    {imageNote}
                  </p>
                )}
              </div>
            ) : a.kind === "northPoint" ? (
              <div style={{ ...row, paddingBottom: 0 }}>
                <span>Bearing°</span>
                <input
                  aria-label={`Annotation ${i + 1} bearing`}
                  type="number"
                  value={a.bearingDeg}
                  onChange={(e) => setAnnotation(i, { bearingDeg: Number(e.target.value) || 0 })}
                  style={{ ...numberInput, width: 64 }}
                />
                <span style={{ opacity: 0.7, fontSize: 10 }}>0 = up the sheet</span>
              </div>
            ) : (
              <input
                aria-label={`Annotation ${i + 1} text`}
                value={a.text}
                placeholder="Text…"
                onChange={(e) => setAnnotation(i, { text: e.target.value })}
                style={{ ...numberInput, width: "100%", marginTop: 3 }}
              />
            )}
            <div style={{ ...row, paddingBottom: 0 }}>
              <span>Anchored to</span>
              <Select
                ariaLabel={`Annotation ${i + 1} anchor`}
                value={a.anchor.kind}
                onChange={(v) => setAnnotation(i, { anchor: anchorOf(v) })}
                options={[
                  { value: "page", label: "The page" },
                  { value: "row", label: "A row" },
                  { value: "date", label: "A date" },
                ]}
              />
            </div>
            {a.anchor.kind === "row" && (
              <div style={{ ...row, paddingBottom: 0 }}>
                <span>Row</span>
                <Select
                  ariaLabel={`Annotation ${i + 1} row`}
                  value={a.anchor.rowId || rowOptions[0]?.value || ""}
                  onChange={(v) => setAnnotation(i, { anchor: { kind: "row", rowId: v, dx: 4, dy: -4 } })}
                  options={rowOptions}
                />
                {/* Invariant 8 — the cap says what it dropped rather than
                    leaving a row simply absent from the list. */}
                {rowsOmitted > 0 && (
                  <span
                    style={{ color: "var(--text-dim)", fontSize: 10 }}
                    title={`This picker lists the first ${ROW_OPTION_LIMIT} rows, plus any row already anchored. ${rowsOmitted} more exist.`}
                  >
                    +{rowsOmitted} not listed
                  </span>
                )}
              </div>
            )}
            {a.anchor.kind === "page" && (
              <PageScopeRow
                anchor={a.anchor}
                index={i}
                total={pageTotal}
                onChange={(anchor) => setAnnotation(i, { anchor })}
              />
            )}
            {a.anchor.kind === "date" && (
              <div style={{ ...row, paddingBottom: 0 }}>
                <span>Date</span>
                <input
                  aria-label={`Annotation ${i + 1} date`}
                  type="date"
                  value={a.anchor.date}
                  onChange={(e) =>
                    setAnnotation(i, { anchor: { kind: "date", date: e.target.value, y: 0.5, dx: 0 } })
                  }
                  style={{ ...numberInput, width: 118 }}
                />
              </div>
            )}
          </div>
        ))}
        <button
          onClick={() =>
            set({
              annotations: [
                ...t.annotations,
                createAnnotation({ kind: "text", text: "Note", anchor: { kind: "page", x: 0.5, y: 0.5, onPage: null } }),
              ],
            })
          }
          style={{
            width: "100%",
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            color: "var(--text)",
            cursor: "pointer",
            font: "inherit",
            fontSize: 11,
            padding: "3px 8px",
          }}
        >
          Add an annotation
        </button>

        {/* ---- what is drawn ---- */}
        <div style={groupTitle}>Show</div>
        {(
          [
            ["showLinks", "Relationship lines"],
            ["showBaseline", "Baseline"],
            ["showNonWorking", "Non-working shading"],
            ["showDataDate", "Data date line"],
            ["showToday", "Today line"],
            ["showLegend", "Legend"],
            ["showTitleBlock", "Title block"],
          ] as const
        ).map(([key, label]) => (
          <div style={row} key={key}>
            <span>{label}</span>
            <Toggle label="" checked={t[key]} onChange={(v) => set({ [key]: v })} />
          </div>
        ))}

        {/* ---- §12.11's bands, sized ---- */}
        <div style={groupTitle}>Region heights</div>
        <p style={{ ...row, display: "block", lineHeight: 1.4, opacity: 0.8 }}>
          Drag a region's edge on the preview, or set it here. <em>Auto</em> sizes the band from
          its own type, which is what every template did before these existed.
        </p>
        {(
          [
            ["titleBlockHeightMm", "Title block", t.showTitleBlock],
            ["legendHeightMm", "Legend", t.showLegend],
          ] as const
        ).map(([key, label, shown]) => (
          <div style={row} key={key}>
            <span style={{ color: shown ? undefined : "var(--text-dim)" }}>{label}</span>
            {/*
              ⚠ Not disabled when the region is hidden — the height and the
              toggle answer different questions, and greying the number out
              would say the band cannot be sized when what is true is that it is
              not being drawn. The label dims; the control stays live.
            */}
            <Select
              ariaLabel={`${label} height mode`}
              value={t[key] === null ? "auto" : "fixed"}
              onChange={(v) =>
                set({ [key]: v === "auto" ? null : Math.round(((t[key] ?? 10) + Number.EPSILON) * 10) / 10 })
              }
              options={[
                { value: "auto", label: "Auto" },
                { value: "fixed", label: "Fixed" },
              ]}
            />
            {t[key] !== null && (
              <input
                aria-label={`${label} height`}
                type="number"
                min={0}
                step={1}
                value={t[key] ?? 0}
                onChange={(e) => set({ [key]: Math.max(0, Number(e.target.value) || 0) })}
                style={{ ...numberInput, width: 56 }}
              />
            )}
            {t[key] !== null && <span style={{ color: "var(--text-dim)", fontSize: 10 }}>mm</span>}
          </div>
        ))}
      </fieldset>
    </div>
  );
}
