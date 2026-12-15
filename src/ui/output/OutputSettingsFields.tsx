import type { PeriodBand } from "../../output/template";
import type { Annotation } from "../../output/annotation";
import { Select } from "../../common/Select";
import { numberInput, row } from "./outputSettingsStyles";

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
export function BandFields({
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
export function PageScopeRow({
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
