/**
 * Supported application display languages (`spec.md` §18.2.1 General ▸ Language)
 * and dependency-free locale helpers shared across `model/`, `engine/`, `i18n/`, `render/`, and `ui/`.
 *
 * Canonical data (dates, durations, column system IDs, formulas, action IDs)
 * remains locale-independent on disk; this registry governs chrome, labels,
 * number/date display localization, and RTL document direction where applicable.
 */

export const LANGUAGE_CODES = [
  "auto",
  "en",
  "es",
  "fr",
  "de",
  "pt-BR",
  "ja",
  "zh-CN",
  "ko",
  "ar",
] as const;

export type LanguageSetting = (typeof LANGUAGE_CODES)[number];
export type ResolvedLocale = Exclude<LanguageSetting, "auto">;

export const RESOLVED_LOCALES: readonly ResolvedLocale[] = [
  "en",
  "es",
  "fr",
  "de",
  "pt-BR",
  "ja",
  "zh-CN",
  "ko",
  "ar",
];

export interface LocaleMeta {
  code: ResolvedLocale;
  bcp47: string;
  /** Native autonym shown regardless of the active UI language so anyone can switch back. */
  nativeName: string;
  englishName: string;
  dir: "ltr" | "rtl";
}

export const LOCALE_META: Record<ResolvedLocale, LocaleMeta> = {
  en: { code: "en", bcp47: "en-US", nativeName: "English", englishName: "English", dir: "ltr" },
  es: { code: "es", bcp47: "es-ES", nativeName: "Español", englishName: "Spanish", dir: "ltr" },
  fr: { code: "fr", bcp47: "fr-FR", nativeName: "Français", englishName: "French", dir: "ltr" },
  de: { code: "de", bcp47: "de-DE", nativeName: "Deutsch", englishName: "German", dir: "ltr" },
  "pt-BR": {
    code: "pt-BR",
    bcp47: "pt-BR",
    nativeName: "Português (Brasil)",
    englishName: "Portuguese (Brazil)",
    dir: "ltr",
  },
  ja: { code: "ja", bcp47: "ja-JP", nativeName: "日本語", englishName: "Japanese", dir: "ltr" },
  "zh-CN": { code: "zh-CN", bcp47: "zh-CN", nativeName: "简体中文", englishName: "Chinese (Simplified)", dir: "ltr" },
  ko: { code: "ko", bcp47: "ko-KR", nativeName: "한국어", englishName: "Korean", dir: "ltr" },
  ar: { code: "ar", bcp47: "ar-SA", nativeName: "العربية", englishName: "Arabic", dir: "rtl" },
};

/** Options presented in Settings ▸ General and Start Screen pickers. */
export const LANGUAGE_OPTIONS: { value: LanguageSetting; label: string }[] = [
  { value: "auto", label: "System default" },
  ...RESOLVED_LOCALES.map((code) => ({
    value: code,
    label: LOCALE_META[code].nativeName,
  })),
];

function matchTag(tag: string): ResolvedLocale | null {
  const norm = tag.trim().toLowerCase().replace(/_/g, "-");
  if (!norm) return null;
  if (norm === "en" || norm.startsWith("en-")) return "en";
  if (norm === "es" || norm.startsWith("es-")) return "es";
  if (norm === "fr" || norm.startsWith("fr-")) return "fr";
  if (norm === "de" || norm.startsWith("de-")) return "de";
  if (norm === "pt" || norm.startsWith("pt-")) return "pt-BR";
  if (norm === "ja" || norm.startsWith("ja-")) return "ja";
  if (norm === "zh" || norm.startsWith("zh-")) return "zh-CN";
  if (norm === "ko" || norm.startsWith("ko-")) return "ko";
  if (norm === "ar" || norm.startsWith("ar-")) return "ar";
  return null;
}

/**
 * Resolve `"auto"` or an explicit language setting into a concrete locale.
 * Safe in headless Node tests where `navigator` may be absent or minimal.
 */
export function resolveLocale(
  setting: LanguageSetting = "auto",
  navigatorLanguages?: readonly string[],
): ResolvedLocale {
  if (setting !== "auto") {
    return setting in LOCALE_META ? setting : "en";
  }
  const candidates: string[] = [];
  if (navigatorLanguages && navigatorLanguages.length > 0) {
    candidates.push(...navigatorLanguages);
  } else if (typeof navigator !== "undefined") {
    if (Array.isArray(navigator.languages)) candidates.push(...navigator.languages);
    if (typeof navigator.language === "string") candidates.push(navigator.language);
  }
  for (const tag of candidates) {
    const hit = matchTag(tag);
    if (hit) return hit;
  }
  return "en";
}

const EN_SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const shortMonthCache = new Map<string, readonly string[]>();

export function isEnglishTag(bcp47?: string): boolean {
  return !bcp47 || /^en(?:-|$)/i.test(bcp47);
}

export function shortMonths(bcp47 = "en-US"): readonly string[] {
  if (isEnglishTag(bcp47)) return EN_SHORT_MONTHS;
  const cached = shortMonthCache.get(bcp47);
  if (cached) return cached;
  try {
    const fmt = new Intl.DateTimeFormat(bcp47, { month: "short", timeZone: "UTC" });
    const out = Array.from({ length: 12 }, (_, m) => fmt.format(new Date(Date.UTC(2026, m, 15))));
    shortMonthCache.set(bcp47, out);
    return out;
  } catch {
    return EN_SHORT_MONTHS;
  }
}
