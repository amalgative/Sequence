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
  "zh-TW",
  "ko",
  "it",
  "nl",
  "pl",
  "ar",
  "sv",
  "no",
  "da",
  "tr",
  "vi",
  "hi",
  "he",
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
  "zh-TW",
  "ko",
  "it",
  "nl",
  "pl",
  "ar",
  "sv",
  "no",
  "da",
  "tr",
  "vi",
  "hi",
  "he",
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
  "zh-TW": { code: "zh-TW", bcp47: "zh-TW", nativeName: "繁體中文", englishName: "Chinese (Traditional)", dir: "ltr" },
  ko: { code: "ko", bcp47: "ko-KR", nativeName: "한국어", englishName: "Korean", dir: "ltr" },
  it: { code: "it", bcp47: "it-IT", nativeName: "Italiano", englishName: "Italian", dir: "ltr" },
  nl: { code: "nl", bcp47: "nl-NL", nativeName: "Nederlands", englishName: "Dutch", dir: "ltr" },
  pl: { code: "pl", bcp47: "pl-PL", nativeName: "Polski", englishName: "Polish", dir: "ltr" },
  ar: { code: "ar", bcp47: "ar-SA", nativeName: "العربية", englishName: "Arabic", dir: "rtl" },
  sv: { code: "sv", bcp47: "sv-SE", nativeName: "Svenska", englishName: "Swedish", dir: "ltr" },
  no: { code: "no", bcp47: "nb-NO", nativeName: "Norsk", englishName: "Norwegian", dir: "ltr" },
  da: { code: "da", bcp47: "da-DK", nativeName: "Dansk", englishName: "Danish", dir: "ltr" },
  tr: { code: "tr", bcp47: "tr-TR", nativeName: "Türkçe", englishName: "Turkish", dir: "ltr" },
  vi: { code: "vi", bcp47: "vi-VN", nativeName: "Tiếng Việt", englishName: "Vietnamese", dir: "ltr" },
  hi: { code: "hi", bcp47: "hi-IN", nativeName: "हिन्दी", englishName: "Hindi", dir: "ltr" },
  he: { code: "he", bcp47: "he-IL", nativeName: "עברית", englishName: "Hebrew", dir: "rtl" },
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
  if (norm.startsWith("zh-tw") || norm.startsWith("zh-hk") || norm.startsWith("zh-mo") || norm.includes("hant")) {
    return "zh-TW";
  }
  if (norm === "zh" || norm.startsWith("zh-")) return "zh-CN";
  if (norm === "ko" || norm.startsWith("ko-")) return "ko";
  if (norm === "it" || norm.startsWith("it-")) return "it";
  if (norm === "nl" || norm.startsWith("nl-")) return "nl";
  if (norm === "pl" || norm.startsWith("pl-")) return "pl";
  if (norm === "ar" || norm.startsWith("ar-")) return "ar";
  if (norm === "sv" || norm.startsWith("sv-")) return "sv";
  if (
    norm === "no" ||
    norm.startsWith("no-") ||
    norm === "nb" ||
    norm.startsWith("nb-") ||
    norm === "nn" ||
    norm.startsWith("nn-")
  ) {
    return "no";
  }
  if (norm === "da" || norm.startsWith("da-")) return "da";
  if (norm === "tr" || norm.startsWith("tr-")) return "tr";
  if (norm === "vi" || norm.startsWith("vi-")) return "vi";
  if (norm === "hi" || norm.startsWith("hi-")) return "hi";
  if (norm === "he" || norm.startsWith("he-") || norm === "iw" || norm.startsWith("iw-")) return "he";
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
