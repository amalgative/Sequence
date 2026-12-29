import { ptToPx, fitDate, cellTextFor, type RowBox, type PageContext } from "./plotTypes";
import type { Column } from "../model";
import type { ArrangedRow } from "../model/arrange";
import { defaultHeaderAlign, headerAnchor, headerTextRoom } from "../model/headerAngle";
import { applyVariant } from "./template";
import { pageCaption } from "./layout";
import type { OutputScale } from "./scale";
import { fitText, estimateTextWidth, type DrawOp } from "./draw";
import { EAC_FORMULA_NAMES } from "../engine/earnedValue";
import { extractExecutiveMilestoneGates } from "../engine/milestoneGates";
import { encodeQr } from "./qrEncode";

function safeHttpQrUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function titleBlock(ctx: PageContext, y?: number): DrawOp[] {
  const { input, page, palette, m } = ctx;
  const { template } = input;
  const family = template.type.family;
  const ops: DrawOp[] = [];
  // ⚠ From the CONTENT box, not from `marginPx` against the sheet edge. With a
  // bleed the sheet is bigger than the finished page, and a title measured from
  // the sheet lands nearer the cut than intended — or past it.
  const x = page.contentX;
  const topY = y ?? page.bleedPx + page.marginPx;
  const fullWidth = page.contentWidth;

  let qrSize = 0;
  let qrOps: DrawOp[] = [];
  if (template.showQrReviewLink) {
    const qrUrl = safeHttpQrUrl(input.qrReviewUrl);
    if (qrUrl) {
      try {
        const qr = encodeQr(qrUrl);
        const bandH = Math.max(24, m.titleHeight || m.title + m.subtitle * 2.2);
        const labelH = Math.max(6, Math.min(8, m.subtitle * 0.8));
        qrSize = Math.max(22, Math.min(bandH - labelH - 4, 52));
        const qrX = x + fullWidth - qrSize;
        const qrY = topY + Math.max(0, (bandH - qrSize - labelH) / 2);
        const cell = qrSize / (qr.size + 2);
        qrOps.push({
          op: "rect",
          x: qrX,
          y: qrY,
          w: qrSize,
          h: qrSize,
          fill: "#ffffff",
          stroke: palette.grid,
          strokeWidth: 0.5,
        });
        for (let r = 0; r < qr.size; r++) {
          for (let c = 0; c < qr.size; c++) {
            if (!qr.modules[r]?.[c]) continue;
            qrOps.push({
              op: "rect",
              x: qrX + (c + 1) * cell,
              y: qrY + (r + 1) * cell,
              w: cell + 0.05,
              h: cell + 0.05,
              fill: "#111827",
            });
          }
        }
        qrOps.push({
          op: "text",
          x: qrX + qrSize / 2,
          y: qrY + qrSize + labelH,
          text: "Review",
          size: labelH,
          family,
          fill: palette.dim,
          baseline: "alphabetic",
          anchor: "middle",
        });
      } catch {
        qrSize = 0;
        qrOps = [];
      }
    }
  }

  const width = qrSize > 0 ? Math.max(80, fullWidth - qrSize - 10) : fullWidth;

  const title = template.title || input.sheet.name || "Schedule";
  const fittedTitle = fitText(title, m.title, width, ctx.measure, true);
  ops.push({
    op: "text",
    x,
    y: topY + m.title,
    text: fittedTitle,
    size: m.title,
    family,
    fill: palette.text,
    weight: 600,
    baseline: "alphabetic",
    maxWidth: width,
  });

  const gates = extractExecutiveMilestoneGates(input.sheet, input.result, 4);
  if (gates.length > 0) {
    const titleW = ctx.measure(fittedTitle, m.title, true);
    const avail = width - titleW - 24;
    if (avail >= 120) {
      const gateLine = `KEY GATES: ${gates.map((g) => `◆ ${g.title} (${g.date})`).join("  ·  ")}`;
      ops.push({
        op: "text",
        x: x + width,
        y: topY + m.title,
        text: fitText(gateLine, Math.max(7.5, m.subtitle), avail, ctx.measure),
        size: Math.max(7.5, m.subtitle),
        family,
        fill: palette.dim,
        baseline: "alphabetic",
        anchor: "end",
        maxWidth: avail,
      });
    }
  }

  // §12.11 — "every plotted output records its data date, snapshot, template
  // name and version, and who produced it — in the title block, not in a file
  // property". A deliverable whose provenance lives in metadata is a deliverable
  // nobody can check once it has been printed.
  const provenance = [
    template.subtitle,
    input.dataDate ? `Data date ${input.dataDate}` : "",
    input.snapshotName ? `Snapshot ${input.snapshotName}` : "Live data",
    `${template.name}${input.templateVersion ? ` v${input.templateVersion}` : ""}`,
    input.sheet.costingEnabled ? `Currency ${input.sheet.cost?.baseCurrency ?? "USD"}` : "",
    input.sheet.costingEnabled ? `EAC: ${EAC_FORMULA_NAMES[input.sheet.cost?.eacFormula ?? "cpi"]}` : "",
    input.sheet.costingEnabled && input.revisedBudgetNote ? input.revisedBudgetNote : "",
    input.producedBy ? `Produced by ${input.producedBy}` : "",
  ]
    .filter(Boolean)
    .join("  ·  ");

  ops.push({
    op: "text",
    x,
    y: topY + m.title + m.subtitle * 1.4,
    text: fitText(provenance, m.subtitle, width, ctx.measure),
    size: m.subtitle,
    family,
    fill: palette.dim,
    baseline: "alphabetic",
    maxWidth: width,
  });
  if (qrOps.length > 0) ops.push(...qrOps);
  return ops;
}

export function timescaleHeader(
  ctx: PageContext,
  scale: OutputScale,
  timelineX: number,
  timelineW: number,
): DrawOp[] {
  const { page, palette, m, input } = ctx;
  const family = input.template.type.family;
  const ops: DrawOp[] = [];
  const top = page.contentY;

  ops.push({
    op: "rect",
    x: timelineX,
    y: top,
    w: timelineW,
    h: m.headerHeight,
    fill: palette.background,
    stroke: palette.grid,
    strokeWidth: input.template.type.gridLineWidth,
  });

  /**
   * ⚠⚠ **The tiers sit at the FOOT of the band, not its top.** The band grows
   * for §12.7's angled column headers, and a timescale anchored to the top would
   * leave the gap BELOW itself — a strip of empty paper between the dates and the
   * bars they date. The extra room belongs above, where the headers lean.
   */
  const tiersTop = top + m.headerHeight - scale.tiers.length * m.tierHeight;
  scale.tiers.forEach((tier, i) => {
    const y = tiersTop + i * m.tierHeight;
    for (const cell of tier.cells) {
      const x = timelineX + cell.x;
      ops.push({
        op: "line",
        x1: x,
        y1: y,
        x2: x,
        y2: y + m.tierHeight,
        stroke: palette.grid,
        strokeWidth: input.template.type.gridLineWidth,
      });
      const pad = m.timescale * 0.4;
      const room = cell.width - pad * 2;
      const text = fitText(cell.label, m.timescale, room, ctx.measure);
      if (!text) continue;
      const align = tier.spec.align ?? "start";
      const anchor = align === "middle" ? "middle" : align === "end" ? "end" : "start";
      const tx = align === "middle" ? x + cell.width / 2 : align === "end" ? x + cell.width - pad : x + pad;
      ops.push({
        op: "text",
        x: tx,
        y: y + m.tierHeight / 2,
        text,
        size: m.timescale,
        family,
        fill: i === 0 ? palette.text : palette.dim,
        anchor,
        baseline: "middle",
        weight: i === 0 ? 600 : 400,
        maxWidth: room,
      });
    }
    if (i > 0) {
      ops.push({
        op: "line",
        x1: timelineX,
        y1: y,
        x2: timelineX + timelineW,
        y2: y,
        stroke: palette.grid,
        strokeWidth: input.template.type.gridLineWidth,
      });
    }
  });
  return ops;
}

export function gridColumns(
  ctx: PageContext,
  pageRows: ArrangedRow[],
  columns: Column[],
  bodyY: number,
  bodyH: number,
  boxOf: (i: number) => RowBox,
): DrawOp[] {
  const { page, palette, m, input } = ctx;
  const { template, result } = input;
  const family = template.type.family;
  const ops: DrawOp[] = [];
  const gridX = page.contentX;
  const gridW = page.splitX - gridX;
  if (gridW <= 0 || columns.length === 0) return ops;
  const rowIds = input.numberedRows ?? input.sheet.rows.map((r) => r.id);

  // Widths in proportion to the sheet's own, so a template inherits the column
  // sizing someone already tuned rather than dividing the strip equally.
  const totalWidth = columns.reduce((s, c) => s + (c.width || 120), 0);
  const xs: number[] = [];
  let acc = gridX;
  for (const c of columns) {
    xs.push(acc);
    acc += ((c.width || 120) / totalWidth) * gridW;
  }
  const widthOf = (i: number) => (i + 1 < xs.length ? xs[i + 1] : gridX + gridW) - xs[i];

  // Header
  ops.push({
    op: "rect",
    x: gridX,
    y: page.contentY,
    w: gridW,
    h: m.headerHeight,
    fill: palette.background,
    stroke: palette.grid,
    strokeWidth: template.type.gridLineWidth,
  });
  columns.forEach((col, i) => {
    const pad = m.columnHeader * 0.4;
    /**
     * §12.7's header angle: the column's own, or the template's default.
     *
     * ⚠ `?? `, not `||`. A column that deliberately wants a LEVEL header on an
     * otherwise diagonal sheet stores 0 — and `||` would read that 0 as "unset"
     * and hand it the template's angle, which is the one value it asked not to
     * have.
     */
    const angle = col.headerAngle ?? template.type.columnHeaderAngle;
    // ⚠⚠ The bound moves with the angle — §12.7's whole clause. `bandMax` is
    // what the band was allowed to grow to, so a rotated header may use it.
    const room = headerTextRoom(angle, widthOf(i) - pad * 2, m.headerHeight - pad * 2);
    const text = fitText(col.name, m.columnHeader, room, ctx.measure, true);
    if (text) {
      const align =
        col.headerAlign ?? template.type.columnHeaderAlign ?? defaultHeaderAlign(angle);
      /**
       * ⚠ `text`, not `col.name` — the FITTED run. §12.7's alignment places the
       * header's extent across its column, and a run that was truncated to fit
       * occupies the truncated width. Measuring the untruncated name would push
       * every long header left of where it is actually drawn.
       */
      const at = headerAnchor({
        angleDeg: angle,
        columnX: xs[i],
        columnWidth: widthOf(i),
        bandTop: page.contentY,
        bandHeight: m.headerHeight,
        pad,
        align,
        textLength: ctx.measure(text, m.columnHeader, true),
      });
      ops.push({
        op: "text",
        x: at.x,
        y: angle ? at.y : page.contentY + m.headerHeight - m.columnHeader * 0.8,
        text,
        size: m.columnHeader,
        family,
        fill: palette.text,
        weight: 600,
        baseline: "alphabetic",
        maxWidth: room,
        ...(at.anchor !== "start" ? { anchor: at.anchor } : {}),
        ...(angle ? { angle } : {}),
      });
    }
  });

  // Rows
  pageRows.forEach((row, i) => {
    // ⚠ The row's OWN height, from the same list the timeline uses. The printed
    // grid and the printed bars are one view, exactly as the two panels on
    // screen are, and a row that grew for a tall bar has to grow in both.
    const { y, h: rowH } = boxOf(i);
    if (y + rowH > bodyY + bodyH) return;
    const r = result.tasks.get(row.row.id);
    const isSummary = r?.role === "summary";

    if (template.type.rowBanding && i % 2 === 1) {
      ops.push({ op: "rect", x: gridX, y, w: gridW, h: rowH, fill: palette.grid, opacity: 0.25 });
    }

    /**
     * §3.5's cell BACKGROUND — "`Total Float < 5d AND Critical = false` → amber
     * row", the spec's own worked example, which the plotted grid drew in
     * `palette.text` like every other cell.
     *
     * ⚠ Drawn per CELL rather than per row, because §3.5 rules are "scoped to
     * the whole row or named columns" and a column-scoped rule that painted the
     * whole row would be a different rule from the one the author wrote.
     *
     * ⚠ Before the row separator below, not after: a background pushed later
     * paints over the grid line and the row loses its bottom edge — paint order
     * is array order, and there are no z-indices to fall back on.
     */
    columns.forEach((col, ci) => {
      const bg = ctx.rules.cell(row.row.id, col.id).background;
      if (!bg) return;
      ops.push({
        op: "rect",
        x: xs[ci],
        y,
        w: widthOf(ci),
        h: rowH,
        // The print-safe / mono variant applies, as it does to a rule's bar
        // fill: a tint off the screen landing on a page that gets photocopied.
        fill: applyVariant(bg, palette.variant),
      });
    });

    ops.push({
      op: "line",
      x1: gridX,
      y1: y + rowH,
      x2: gridX + gridW,
      y2: y + rowH,
      stroke: palette.grid,
      strokeWidth: template.type.gridLineWidth,
    });

    // ⚠ Fit at the size the text is actually DRAWN at. A summary row uses
    // `summaryRow`, which is larger than `cell` in both shipped families, and
    // fitting against the smaller budget let a bold 9pt date overflow a column
    // sized for 8pt — on screen the summary's Start and Finish ran together as
    // "2026-01-052026-02-03". The two sizes must be one variable.
    const size = isSummary ? ptToPx(template.type.summaryRow, m.dpi) : m.cell;
    columns.forEach((col, ci) => {
      const pad = size * 0.4;
      // §12.7's indentation guide: the first column carries the hierarchy, and a
      // WBS printed flat loses the only structure the programme has.
      const indent = ci === 0 ? row.depth * size * 1.1 : 0;
      const room = widthOf(ci) - pad * 2 - indent;
      const raw = cellTextFor(row, col, r, rowIds, input.baseline, input.costOf, ctx.backed);
      // §3.5's remaining three cell properties. A rule's weight and colour win
      // over the template's summary styling, as they do in the grid on screen.
      // ⚠ Read BEFORE fitting, because the weight decides how wide the text
      // actually is — measuring a bold cell with the regular face is how one
      // fits by a hair and then overflows the column it was fitted to.
      const fmt = ctx.rules.cell(row.row.id, col.id);
      const drawnBold = !!fmt.bold || (isSummary && template.type.summaryBold);
      // ⚠ A date SHORTENS before it truncates — see `fitDate`. Applied here and
      // not inside `fitText`, because `fitText` fits arbitrary labels and has no
      // business knowing what a date is; only this call site knows the column.
      const text = fitText(
        col.type === "date" ? fitDate(raw, size, room, ctx.measure, drawnBold) : raw,
        size,
        room,
        ctx.measure,
        drawnBold,
      );
      if (!text) return;
      ops.push({
        op: "text",
        x: xs[ci] + pad + indent,
        y: y + rowH / 2,
        text,
        size,
        family,
        /**
         * ⚠ A rule's text colour is used AS AUTHORED, or dropped entirely on a
         * print-safe or mono palette — never mapped through `applyVariant` the
         * way its background is.
         *
         * The variant transforms are built for FILLS: print-safe pulls a colour
         * toward white, which is right behind text and illegible as text, and
         * mono flattens hue to luma, which turns a light amber into #b4b4b4 on
         * white paper. A photocopy that loses a colour still reads; one that
         * loses the words does not, and the cell's own background still carries
         * the distinction on both variants.
         */
        fill:
          fmt.textColor && palette.variant === "colour"
            ? fmt.textColor
            : row.contextOnly
              ? palette.dim
              : palette.text,
        weight: fmt.bold ? 700 : isSummary && template.type.summaryBold ? 600 : 400,
        ...(fmt.italic ? { italic: true } : {}),
        baseline: "middle",
        maxWidth: room,
      });
    });
  });

  // Column separators, drawn last so they sit over the banding.
  xs.forEach((x, i) => {
    if (i === 0) return;
    ops.push({
      op: "line",
      x1: x,
      y1: page.contentY,
      x2: x,
      y2: bodyY + bodyH,
      stroke: palette.grid,
      strokeWidth: template.type.gridLineWidth,
    });
  });
  return ops;
}

/**
 * §12.9 — **the legend is generated, not drawn.** It lists the bar styles that
 * actually appear on this page plus the settings that change what the dates
 * mean. A hand-maintained legend is a legend that is wrong, and a legend that
 * omits §4.7's out-of-sequence setting is hiding the one switch that changes
 * every forecast date on the sheet.
 *
 * ## §12.9 names SIX things. Five are here; the sixth cannot be.
 *
 * bar styles used ✅ · formatting rules in force ✅ (`palette.byValue`) ·
 * the calendar key ✅ · the data date ✅ · out-of-sequence ✅
 *
 * ⚠⚠ **"Relationship types" is NOT here, and §6.2 says it must not be.** Its
 * *Relationship-line styling* section rules the question closed: *"A line's
 * appearance states what the line is doing, not what type it is… Type is
 * available on selection and in the detail panel (§3.7); it does not get the
 * visual budget."* On endpoints it adds *"Direction is the only thing an
 * endpoint encodes."*
 *
 * So `linkOps` styling by driving/critical, and attaching finish→start
 * regardless of type, is **what the spec requires** — and a legend keying types
 * would give type exactly the visual budget §6.2 withholds. Type lives in the
 * `predecessors` cell, which renders `3SS+2d` (`formatPredecessorCell`), and in
 * §3.7's panel, which reads it. **Five of §12.9's six, and the sixth is
 * deliberately absent.**
 *
 * ⚠⚠ Recorded because I got this WRONG first: on 2026-08-22 I read the missing
 * legend entry as an upstream defect ("an SS link is drawn as an FS") and filed
 * it as needing a ruling. **§6.2 had already ruled it, in a section I had not
 * read.** The rule this repo keeps relearning — read the spec before recording
 * an open question, not only before recording a refusal.
 */
export function legend(ctx: PageContext, pageRows: ArrangedRow[], y: number): DrawOp[] {
  const { input, palette, m, page } = ctx;
  const { template, result } = input;
  const family = template.type.family;
  const ops: DrawOp[] = [];

  const roles = new Set<string>();
  let anyCritical = false;
  for (const row of pageRows) {
    const r = result.tasks.get(row.row.id);
    if (!r) continue;
    roles.add(r.role);
    if (r.critical) anyCritical = true;
  }

  const entries: { color: string; label: string }[] = [];
  if (roles.has("task")) entries.push({ color: palette.bar, label: "Task" });
  if (roles.has("summary")) entries.push({ color: palette.summary, label: "Summary" });
  if (roles.has("hammock")) entries.push({ color: palette.bar, label: "Hammock" });
  if (roles.has("milestone")) entries.push({ color: palette.bar, label: "Milestone" });
  if (anyCritical) entries.push({ color: palette.critical, label: "Critical" });
  if (template.showBaseline && input.baseline) {
    entries.push({ color: palette.baseline, label: `Baseline: ${input.baseline.name}` });
  }
  for (const [value, color] of Object.entries(palette.byValue)) entries.push({ color, label: value });
  /**
   * §12.9's **calendar key** — one of the six things the clause names and one of
   * three that were missing.
   *
   * ⚠ Conditional on `showNonWorking`, because this legend's own rule is that it
   * lists "the bar styles that ACTUALLY appear on this page". A key for shading
   * the reader cannot see is the hand-maintained legend §12.9 forbids, arrived
   * at from the other direction.
   *
   * ⚠ The label follows the SOURCE of the shading, not a fixed word: with a
   * calendar the non-working days are that calendar's, and without one they are
   * Sat/Sun by fallback — which the reader has no other way to tell apart.
   */
  if (template.showNonWorking) {
    entries.push({
      color: palette.nonWorking,
      label: input.calendar ? `Non-working (${input.calendar.name})` : "Non-working (Sat/Sun)",
    });
  }

  const swatch = m.legend * 1.1;
  let x = page.contentX;
  const ly = y + m.legendHeight / 2;
  for (const e of entries) {
    const text = fitText(e.label, m.legend, page.contentX + page.contentWidth - x - swatch * 2, ctx.measure);
    if (!text) break;
    ops.push({ op: "rect", x, y: ly - swatch / 2, w: swatch, h: swatch, fill: e.color });
    ops.push({
      op: "text",
      x: x + swatch * 1.4,
      y: ly,
      text,
      size: m.legend,
      family,
      fill: palette.text,
      baseline: "middle",
    });
    x += swatch * 1.4 + estimateTextWidth(text, m.legend) + m.legend * 1.6;
  }

  // The settings that change what the dates mean, not just what they look like.
  const notes = [
    input.dataDate ? `Data date ${input.dataDate}` : "",
    /**
     * §12.9 names §4.7's out-of-sequence setting explicitly, and the note at the
     * top of this function says why: omitting it "is hiding the one switch that
     * changes every forecast date on the sheet".
     *
     * ⚠⚠ **The comment demanded it and the code did not do it** — found by
     * reading §12.9's six named legend contents against what this function
     * emits, 2026-08-22.
     *
     * ⚠ Only when it is NOT the default. `retainedLogic` is what the engine
     * assumes and what most readers expect, so printing it on every page would
     * be noise — and noise is how a legend stops being read, which is the same
     * argument §13.1 makes for the comment badge appearing only above zero.
     */
    input.sheet.schedule.outOfSequence === "progressOverride" ? "Out of sequence: progress override" : "",
    result.cycles.length ? `⚠ ${result.cycles.length} logic cycle(s) — dates unreliable` : "",
  ]
    .filter(Boolean)
    /**
     * ⚠ A MIDDOT, not spaces. With one note the old three-space join was
     * invisible; with two it printed "Data date 2026-01-12 Out of sequence:
     * progress override" as a single run-on phrase. **Only the raster showed
     * it** — every op was correct and the text assertion passed either way.
     * `·` is what the toolbar, the footer and the resource cells already use.
     */
    .join("  ·  ");
  if (notes) {
    ops.push({
      op: "text",
      x: page.contentX + page.contentWidth,
      y: ly,
      text: notes,
      size: m.legend,
      family,
      fill: result.cycles.length ? palette.critical : palette.dim,
      anchor: "end",
      baseline: "middle",
    });
  }
  return ops;
}

export function footer(ctx: PageContext): DrawOp[] {
  const { input, page, palette, m } = ctx;
  const caption = pageCaption(page, input.result.projectStart);
  return [
    {
      op: "text",
      x: page.contentX,
      y: page.heightPx - page.bleedPx - page.marginPx / 2,
      text: caption,
      size: m.footnote,
      family: input.template.type.family,
      fill: palette.dim,
      baseline: "middle",
    },
  ];
}
