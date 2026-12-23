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

export const STUDIO_BRAND_BUNDLE_FORMAT = "amalgative-sequence-brand-kit";
export const STUDIO_BRAND_BUNDLE_VERSION = 1;

export interface StudioBrandBundle {
  readonly format: typeof STUDIO_BRAND_BUNDLE_FORMAT;
  readonly version: typeof STUDIO_BRAND_BUNDLE_VERSION;
  readonly brand: StudioBrandKit;
}

/** Serialize a Studio Brand Kit to a portable `.ambrand.json` bundle string. */
export function serializeStudioBrandBundle(brand: StudioBrandKit): string {
  const validated = StudioBrandKitSchema.parse(brand);
  const bundle: StudioBrandBundle = {
    format: STUDIO_BRAND_BUNDLE_FORMAT,
    version: STUDIO_BRAND_BUNDLE_VERSION,
    brand: validated,
  };
  return JSON.stringify(bundle, null, 2);
}

/** Parse and validate a `.ambrand.json` bundle (or raw StudioBrandKit JSON). */
export function parseStudioBrandBundle(raw: string): { ok: true; brand: StudioBrandKit } | { error: string } {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return { error: "Could not parse brand kit file as valid JSON." };
  }
  if (!parsedJson || typeof parsedJson !== "object") {
    return { error: "Brand kit file must be a JSON object." };
  }
  const obj = parsedJson as Record<string, unknown>;
  const candidate = obj.format === STUDIO_BRAND_BUNDLE_FORMAT ? obj.brand : obj;
  if (obj.format !== undefined && obj.format !== STUDIO_BRAND_BUNDLE_FORMAT) {
    return { error: `Unexpected brand kit format "${String(obj.format)}".` };
  }
  const res = StudioBrandKitSchema.safeParse(candidate);
  if (!res.success) {
    return { error: "Brand kit file failed validation." };
  }
  return { ok: true, brand: res.data };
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
