/**
 * Workspace-level Studio Brand Kit (firm identity, accents, default sheet size, footer).
 *
 * Pure module (`model/`): imports ONLY `zod` and `./pack`.
 * Inherited across Design Board exports, PDF plots, PPTX decks, Report Packs, and HTML Handouts
 * whenever per-sheet/per-pack fields are left empty.
 */

import { z } from "zod";
import { PACK_PAGE_SIZES } from "./pack";

export const StudioBrandKitSchema = z
  .object({
    firmName: z.string().default(""),
    subtitle: z.string().default(""),
    logoDataUrl: z.string().default(""),
    primaryAccent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#2e7d32"),
    secondaryAccent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#1f4e79"),
    defaultPageSize: z.enum(PACK_PAGE_SIZES).default("11x17 landscape"),
    titleBlockFooter: z.string().default(""),
  })
  .strict();

export type StudioBrandKit = z.infer<typeof StudioBrandKitSchema>;

export const DEFAULT_STUDIO_BRAND_KIT: StudioBrandKit = StudioBrandKitSchema.parse({});

export function parseStudioBrandKit(raw: string | null): StudioBrandKit {
  if (!raw) return DEFAULT_STUDIO_BRAND_KIT;
  try {
    const parsed = StudioBrandKitSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_STUDIO_BRAND_KIT;
  } catch {
    return DEFAULT_STUDIO_BRAND_KIT;
  }
}

export interface EffectiveExportHeader {
  readonly clientName?: string;
  readonly subtitle?: string;
  readonly logoDataUrl?: string;
  readonly accent: string;
}

/** Merge a per-board export header with the workspace Studio Brand Kit (board values win). */
export function mergeExportHeaderWithBrand(
  header: { clientName?: string; subtitle?: string; logoDataUrl?: string } | undefined,
  brand: StudioBrandKit,
): EffectiveExportHeader {
  const clientName = header?.clientName?.trim() || brand.firmName.trim() || undefined;
  const subtitle = header?.subtitle?.trim() || brand.subtitle.trim() || undefined;
  const logoDataUrl = header?.logoDataUrl?.trim() || brand.logoDataUrl.trim() || undefined;
  return {
    ...(clientName ? { clientName } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(logoDataUrl ? { logoDataUrl } : {}),
    accent: brand.primaryAccent,
  };
}
