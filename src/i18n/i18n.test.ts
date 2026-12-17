import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOCALE_META,
  RESOLVED_LOCALES,
  formatLocaleCurrency,
  formatLocaleNumber,
  loadLocaleBundle,
  longMonths,
  narrowWeekdays,
  resolveLocale,
  shortMonths,
  shortWeekdays,
  t,
  tr,
  type ResolvedLocale,
} from "./index";
import { CATALOG_PHRASES_EN, MESSAGES_EN, type LocaleBundle } from "./messages/en";
import { SETTINGS_TREE } from "../model/settingsTree";
import { PANELS } from "../panels/panels";
import { TOOLBAR_GROUPS } from "../ui/toolbarItems";
import { PROJECT_PRESETS } from "../model/projectPresets";
import { DASHBOARD_STARTERS } from "../ui/dashboardWidgetHelper";
import { REPORT_PRESETS } from "../model/reportPresets";
import { PACK_PRESETS } from "../model/packPresets";
import { filterAndRankCommands } from "../ui/commandRank";

function extractPlaceholders(text: string): string[] {
  return [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]!).sort();
}

test("resolveLocale handles explicit settings, regional prefixes, and fallback", () => {
  assert.equal(resolveLocale("es"), "es");
  assert.equal(resolveLocale("pt-BR"), "pt-BR");
  assert.equal(resolveLocale("ar"), "ar");
  assert.equal(resolveLocale("auto", ["es-MX", "en-US"]), "es");
  assert.equal(resolveLocale("auto", ["pt_PT"]), "pt-BR");
  assert.equal(resolveLocale("auto", ["zh-Hans-CN"]), "zh-CN");
  assert.equal(resolveLocale("auto", ["zh-Hant-TW"]), "zh-TW");
  assert.equal(resolveLocale("auto", ["zh-HK"]), "zh-TW");
  assert.equal(resolveLocale("auto", ["ja-JP"]), "ja");
  assert.equal(resolveLocale("auto", ["ko-KR"]), "ko");
  assert.equal(resolveLocale("auto", ["it-IT"]), "it");
  assert.equal(resolveLocale("auto", ["nl-NL"]), "nl");
  assert.equal(resolveLocale("auto", ["pl-PL"]), "pl");
  assert.equal(resolveLocale("auto", ["ar-AE"]), "ar");
  assert.equal(resolveLocale("auto", ["sv-SE"]), "sv");
  assert.equal(resolveLocale("auto", ["nb-NO"]), "no");
  assert.equal(resolveLocale("auto", ["nn-NO"]), "no");
  assert.equal(resolveLocale("auto", ["da-DK"]), "da");
  assert.equal(resolveLocale("auto", ["tr-TR"]), "tr");
  assert.equal(resolveLocale("auto", ["vi-VN"]), "vi");
  assert.equal(resolveLocale("auto", ["hi-IN"]), "hi");
  assert.equal(resolveLocale("auto", ["he-IL"]), "he");
  assert.equal(resolveLocale("auto", ["iw"]), "he");
  assert.equal(resolveLocale("auto", ["de-AT"]), "de");
  assert.equal(resolveLocale("auto", ["fr-CA"]), "fr");
  assert.equal(resolveLocale("auto", ["fi-FI", "is-IS"]), "en");
});

test("RTL metadata is enabled strictly for Arabic and Hebrew and LTR for all others", () => {
  assert.equal(LOCALE_META.ar.dir, "rtl");
  assert.equal(LOCALE_META.he.dir, "rtl");
  for (const loc of RESOLVED_LOCALES) {
    if (loc !== "ar" && loc !== "he") assert.equal(LOCALE_META[loc].dir, "ltr", `${loc} must be ltr`);
  }
});

test("all 19 non-English locale bundles have 100% key, placeholder, and catalog phrase parity", async () => {
  const enKeys = Object.keys(MESSAGES_EN).sort();
  const nonEn = RESOLVED_LOCALES.filter((l): l is Exclude<ResolvedLocale, "en"> => l !== "en");
  assert.equal(nonEn.length, 19);

  for (const loc of nonEn) {
    const bundle: LocaleBundle | undefined = await loadLocaleBundle(loc);
    assert.ok(bundle, `bundle for ${loc} failed to load`);

    const keys = Object.keys(bundle.messages).sort();
    assert.deepEqual(keys, enKeys, `message keys mismatch for ${loc}`);

    for (const k of enKeys) {
      const enVal = MESSAGES_EN[k as keyof typeof MESSAGES_EN];
      const locVal: string = bundle.messages[k as keyof typeof MESSAGES_EN];
      assert.ok(typeof locVal === "string" && locVal.trim().length > 0, `empty translation for ${loc}:${k}`);
      assert.deepEqual(
        extractPlaceholders(locVal),
        extractPlaceholders(enVal),
        `placeholder mismatch for ${loc}:${k}`,
      );
    }

    for (const phrase of CATALOG_PHRASES_EN) {
      const translated: string | undefined = bundle.phrases[phrase];
      assert.ok(
        typeof translated === "string" && translated.trim().length > 0,
        `missing catalog phrase translation in ${loc}: ${JSON.stringify(phrase)}`,
      );
    }
  }
});

test("CATALOG_PHRASES_EN covers shipped panels, toolbar items, presets, and settings groups/sections", () => {
  const catalog = new Set<string>(CATALOG_PHRASES_EN);
  for (const p of PANELS) assert.ok(catalog.has(p.label), `missing panel label: ${p.label}`);
  for (const g of TOOLBAR_GROUPS) {
    for (const item of g.items) assert.ok(catalog.has(item.label), `missing toolbar item: ${item.label}`);
  }
  for (const p of PROJECT_PRESETS) assert.ok(catalog.has(p.name), `missing project preset: ${p.name}`);
  for (const d of DASHBOARD_STARTERS) assert.ok(catalog.has(d.title), `missing dashboard starter: ${d.title}`);
  for (const r of REPORT_PRESETS) assert.ok(catalog.has(r.title), `missing report preset: ${r.title}`);
  for (const pk of PACK_PRESETS) assert.ok(catalog.has(pk.title), `missing pack preset: ${pk.title}`);
  for (const g of SETTINGS_TREE) {
    assert.ok(catalog.has(g.label), `missing settings group: ${g.label}`);
    for (const s of g.sections) {
      assert.ok(catalog.has(s.label), `missing settings section: ${s.label}`);
    }
  }
});

test("t and tr translate keys, breadcrumbs, ellipsis stems, and fall back gracefully", async () => {
  await loadLocaleBundle("es");
  assert.equal(t("status.rows", { count: 42 }, "es"), "42 filas");
  assert.equal(t("status.rows", { count: 42 }, "en"), "42 rows");
  assert.equal(tr("File", "es"), "Archivo");
  assert.equal(tr("General ▸ Profiles", "es"), "General ▸ Perfiles");
  assert.equal(tr("Filters", "en"), "Filters");
  assert.equal(tr("Custom Project Name", "es"), "Custom Project Name");
});

test("Intl formatters return 12 months, 7 weekdays, and localized numbers", () => {
  assert.equal(shortMonths("es-ES").length, 12);
  assert.equal(longMonths("ja-JP").length, 12);
  assert.equal(shortWeekdays("ar-SA").length, 7);
  assert.equal(narrowWeekdays("de-DE").length, 7);
  assert.equal(shortMonths("he-IL").length, 12);
  assert.equal(longMonths("hi-IN").length, 12);
  assert.equal(shortMonths("zh-TW").length, 12);
  assert.equal(narrowWeekdays("sv-SE").length, 7);
  assert.ok(formatLocaleNumber(12345.67, "en-US").includes("12"));
  assert.ok(formatLocaleCurrency(2500, "EUR", "de-DE").includes("€"));
});

test("bilingual commandRank matches both English canonical titles and localized titles", () => {
  const tools = [
    { name: "view.board", title: "Board view", localizedTitle: "Vista Tablero", summary: "Open board", description: "" },
    { name: "file.save", title: "Save", localizedTitle: "Guardar", summary: "Save file", description: "" },
  ];
  assert.equal(filterAndRankCommands(tools, "Guardar")[0]?.name, "file.save");
  assert.equal(filterAndRankCommands(tools, "Save")[0]?.name, "file.save");
  assert.equal(filterAndRankCommands(tools, "Tablero")[0]?.name, "view.board");
});
