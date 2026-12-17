/**
 * Core reactive internationalization engine for Amalgative Sequence.
 *
 * Non-English locale bundles are code-split via dynamic `import()` so initial launch stays fast
 * while still supporting instant live switching from Settings ▸ General ▸ Language or the Start Screen.
 */

import { create } from "zustand";
import {
  LOCALE_META,
  resolveLocale,
  type LanguageSetting,
  type LocaleMeta,
  type ResolvedLocale,
} from "./locales";
import { MESSAGES_EN, type LocaleBundle, type MessageKey } from "./messages/en";

interface I18nState {
  setting: LanguageSetting;
  locale: ResolvedLocale;
  version: number;
  bundles: Partial<Record<ResolvedLocale, LocaleBundle>>;
}

export const useI18nStore = create<I18nState>(() => ({
  setting: "auto",
  locale: resolveLocale("auto"),
  version: 0,
  bundles: {},
}));

const pendingLoads = new Map<ResolvedLocale, Promise<void>>();

export async function loadLocaleBundle(locale: ResolvedLocale): Promise<LocaleBundle | undefined> {
  if (locale === "en") return undefined;
  const existing = useI18nStore.getState().bundles[locale];
  if (existing) return existing;

  let pending = pendingLoads.get(locale);
  if (!pending) {
    pending = (async () => {
      let mod: { default: LocaleBundle } | null = null;
      switch (locale) {
        case "es":
          mod = await import("./bundles/es");
          break;
        case "fr":
          mod = await import("./bundles/fr");
          break;
        case "de":
          mod = await import("./bundles/de");
          break;
        case "pt-BR":
          mod = await import("./bundles/pt-BR");
          break;
        case "ja":
          mod = await import("./bundles/ja");
          break;
        case "zh-CN":
          mod = await import("./bundles/zh-CN");
          break;
        case "zh-TW":
          mod = await import("./bundles/zh-TW");
          break;
        case "ko":
          mod = await import("./bundles/ko");
          break;
        case "it":
          mod = await import("./bundles/it");
          break;
        case "nl":
          mod = await import("./bundles/nl");
          break;
        case "pl":
          mod = await import("./bundles/pl");
          break;
        case "ar":
          mod = await import("./bundles/ar");
          break;
        case "sv":
          mod = await import("./bundles/sv");
          break;
        case "no":
          mod = await import("./bundles/no");
          break;
        case "da":
          mod = await import("./bundles/da");
          break;
        case "tr":
          mod = await import("./bundles/tr");
          break;
        case "vi":
          mod = await import("./bundles/vi");
          break;
        case "hi":
          mod = await import("./bundles/hi");
          break;
        case "he":
          mod = await import("./bundles/he");
          break;
      }
      if (mod?.default) {
        useI18nStore.setState((s) => ({
          version: s.version + 1,
          bundles: { ...s.bundles, [locale]: mod!.default },
        }));
      }
    })().finally(() => {
      pendingLoads.delete(locale);
    });
    pendingLoads.set(locale, pending);
  }
  await pending;
  return useI18nStore.getState().bundles[locale];
}

export function getActiveLocale(): ResolvedLocale {
  return useI18nStore.getState().locale;
}

export function getActiveLocaleMeta(locale = getActiveLocale()): LocaleMeta {
  return LOCALE_META[locale];
}

export function getActiveBcp47(locale = getActiveLocale()): string {
  return LOCALE_META[locale].bcp47;
}

/**
 * Apply the active language setting to `document.documentElement` (`lang` + `dir`)
 * and ensure its bundle is loaded into `useI18nStore`.
 */
export function applyDocumentLocale(setting: LanguageSetting): ResolvedLocale {
  const resolved = resolveLocale(setting);
  const meta = LOCALE_META[resolved];
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = meta.bcp47;
    document.documentElement.dir = meta.dir;
  }
  useI18nStore.setState({ setting, locale: resolved });
  if (resolved !== "en") {
    void loadLocaleBundle(resolved);
  }
  return resolved;
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (whole, key) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : whole,
  );
}

/** Look up a structured translation key with optional `{placeholder}` interpolation. */
export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
  locale: ResolvedLocale = getActiveLocale(),
): string {
  const bundle = locale === "en" ? undefined : useI18nStore.getState().bundles[locale];
  const raw = bundle?.messages[key] ?? MESSAGES_EN[key];
  return interpolate(raw, params);
}

/**
 * Translate a canonical English catalog string (menu label, toolbar button, panel name,
 * settings label, preset title). Falls back gracefully to English and handles `…` and
 * `Group ▸ Section` breadcrumb labels.
 */
export function tr(
  englishText: string,
  locale: ResolvedLocale = getActiveLocale(),
): string {
  if (locale === "en" || !englishText) return englishText;
  const bundle = useI18nStore.getState().bundles[locale];
  if (!bundle) return englishText;

  const exact = bundle.phrases[englishText];
  if (exact !== undefined) return exact;

  if (englishText.includes(" ▸ ")) {
    return englishText
      .split(" ▸ ")
      .map((part) => tr(part, locale))
      .join(" ▸ ");
  }

  if (englishText.endsWith("…")) {
    const stem = englishText.slice(0, -1);
    const hit = bundle.phrases[stem];
    if (hit !== undefined) return `${hit}…`;
  } else {
    const hitWithEllipsis = bundle.phrases[`${englishText}…`];
    if (hitWithEllipsis !== undefined && hitWithEllipsis.endsWith("…")) {
      return hitWithEllipsis.slice(0, -1);
    }
  }

  return englishText;
}

/**
 * React hook subscribed to the active language setting and loaded bundle state so any UI component
 * using `useT()` re-renders immediately when switching languages or when a bundle chunk lands.
 */
export function useT() {
  const setting = useI18nStore((s) => s.setting);
  const locale = useI18nStore((s) => s.locale);
  const version = useI18nStore((s) => s.version);
  const meta = LOCALE_META[locale];

  // Trigger background load if switched before App effect fires (e.g. standalone dialog mount).
  if (locale !== "en" && !useI18nStore.getState().bundles[locale]) {
    void loadLocaleBundle(locale);
  }

  return {
    setting,
    locale,
    bcp47: meta.bcp47,
    dir: meta.dir,
    nativeName: meta.nativeName,
    version,
    t: (key: MessageKey, params?: Record<string, string | number>) => t(key, params, locale),
    tr: (englishText: string) => tr(englishText, locale),
  };
}

export type { MessageKey, LocaleBundle } from "./messages/en";
export * from "./locales";
export * from "./format";
