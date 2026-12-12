/**
 * Named period bands — `spec.md` §6.2 and §12.8.
 *
 * "**Overlays**: today line, data date line, progress line (§4.7), non-working
 * time shading, and named period bands (phases, sections, contract milestones)
 * drawn behind the bars." (§6.2)
 *
 * ⚠ **These live on the SHEET, not on an output template, and that was a
 * deliberate move.** They began life inside `output/template.ts`'s
 * `TimescaleSchema.bands`, because §12.8 asked for them first and output was the
 * only thing that drew. §6.2 then wants the same bands on screen — and two lists
 * meaning "where Phase 2 runs" is the copy-paste drift this workspace already
 * fights everywhere else. Someone adds a shutdown band to the report, the Gantt
 * never hears about it, and the two artifacts quietly disagree about the
 * programme.
 *
 * The precedent is §3.5's rule list, which sits on the sheet and is read by the
 * grid, the Gantt *and* the plotter through one shared reader for exactly this
 * reason. `plan.md` A9 and §12.5 say the working view and the published artifact
 * are different OBJECTS — that is a claim about layout and presentation, not a
 * licence for them to disagree about the facts of the programme. Where a phase
 * starts is a fact.
 *
 * A template may still carry its own additional bands (`TimescaleSchema.bands`)
 * for things that are genuinely presentational — a band that marks the window a
 * particular report covers has no business on the working timeline.
 */

import { z } from "zod";

export const PeriodBandSchema = z
  .object({
    /** Inclusive `YYYY-MM-DD`, like every other date in the model. */
    from: z.string(),
    to: z.string(),
    label: z.string().default(""),
    color: z.string().default("#e8eef6"),
    opacity: z.number().default(1),
  })
  .strict();

export type PeriodBand = z.infer<typeof PeriodBandSchema>;
