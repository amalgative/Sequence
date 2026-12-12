/**
 * Licence texts SUPPLIED for packages that ship none, and the rules that keep them honest.
 *
 * ⚠ The format is Amalgative Draft's (`tools/noticesSupply.mjs` there, 2026-09): a `supply` map in
 * `tools/notices.config.json`, keyed `name@version`, each row carrying `source` and `read`, and the
 * entry gaining a `supplied` provenance string. Same file, same key, same field names, so the three
 * apps' tools can converge. Sequence adds one thing Draft has no need of — texts FETCHED from the
 * project's repository and committed as files (2026-10-07):
 *
 *   "textFiles": ["tools/notices-texts/<name>@<version>/LICENSE-MIT", …]
 *   "fetched":   [{ "file", "url", "ref", "sha256" }, …]   — one per text file
 *
 * A row has `text` (Draft's inline form) OR `textFiles`, never both.
 *
 * And one thing more (decided 2026-10-07: add the standard texts): a project's own licence file that
 * NAMES licences without reproducing them (objc2's LICENSE.md: "trio-licensed under the Zlib,
 * Apache-2.0 or MIT license") is followed by the STANDARD text of each, from SPDX's
 * license-list-data. Such a `fetched` record carries `"standard": "<SPDX id>"` and `"tag"`, and its
 * part is headed `standardHeading(rec)` — which says, on the screen, that it is SPDX's standard text
 * and not a file from the project.
 *
 * ## ⚠⚠ THE RULES
 *
 * - ⚠⚠ **A supply NEVER overrides a text the package ships.** A package that starts shipping its
 *   own licence makes its supply an ERROR — silently preferring the supplied copy is how a stale
 *   licence outlives the package it describes. (Draft's rule.)
 * - ⚠⚠ **Provenance is REQUIRED** — `source` and `read`, and for a fetched file its URL, the ref it
 *   was read at and its sha256. **A supplied text with no provenance is worse than a missing one**,
 *   because a missing one is visibly missing.
 * - ⚠ **The sha256 is CHECKED on every run.** A committed text edited by hand stops matching the
 *   bytes that were fetched, and the record would otherwise go on vouching for it.
 * - ⚠ **A supply for a version no longer in the tree is a WARNING, not an error** (decided 2026-10-07 —
 *   Draft refuses it). A dependency bump already fails the run where it matters: the NEW version has
 *   no text, and `missingTexts` below refuses that.
 * - ⚠⚠ **A standard text is supplied BESIDE the project's own file, never instead of it**, only for a
 *   licence the package DECLARES (an Apache-2.0 text under an MIT-only crate is refused), and only
 *   from `spdx/license-list-data` at a pinned commit, named `text/<id>.txt` for the id it claims.
 * - ⚠ **The screen shows where a supplied text came from.** The Acknowledgements dialog renders only
 *   the text (it is the support hub's, vendored here), so the provenance is the text's FIRST PART —
 *   Draft records `supplied` and its dialog never shows it.
 */
import { licenseParts } from "./noticesText.mjs";

const PROVENANCE = ["source", "read"];
const FETCH_FIELDS = ["file", "url", "ref", "sha256"];

/** Where SPDX publishes its standard licence texts: `text/<id>.txt` in license-list-data, at a commit. */
export const SPDX_TEXT_URL = /^https:\/\/raw\.githubusercontent\.com\/spdx\/license-list-data\/([0-9a-f]{40})\/text\/([A-Za-z0-9.+-]+)\.txt$/;

/**
 * The heading over a STANDARD licence text — it must say what it is, because it sits under a
 * project's name on the Acknowledgements screen and is not that project's file.
 */
export const standardHeading = (rec) =>
  `── ${rec.standard}: the standard text of this license as published by SPDX, not a file from this project ` +
  `(spdx/license-list-data ${rec.tag}, commit ${rec.ref}: ${rec.url}) ──`;

/** The SPDX ids a licence expression names (`Zlib OR Apache-2.0 OR MIT`, `MIT/Apache-2.0`, `(A AND B)`). */
export const licenceIds = (expr) =>
  new Set(String(expr ?? "").split(/[()\s/]+/).filter((t) => t && !/^(OR|AND|WITH)$/i.test(t)));

/** Why a `standard` fetched record is not acceptable for this entry — or null. */
function standardProblem(rec, entry) {
  const m = SPDX_TEXT_URL.exec(rec.url);
  if (!m || m[1] !== rec.ref || m[2] !== rec.standard) {
    return `${rec.file} claims to be SPDX's standard ${rec.standard} text but ${rec.url} is not text/${rec.standard}.txt in spdx/license-list-data at commit ${rec.ref}`;
  }
  if (!rec.tag) return `${rec.file} (SPDX's standard ${rec.standard} text) records no license-list-data tag`;
  if (!licenceIds(entry.license).has(rec.standard)) {
    return `${rec.file} is the standard ${rec.standard} text, but the package declares "${entry.license ?? "(nothing)"}" — a standard text only for a licence the package names`;
  }
  return null;
}

/**
 * The first part of a supplied text: what it is, where it came from, when. Shown on the screen.
 * @param row a `supply` row
 */
export function provenancePart(row) {
  const lines = [`[Supplied license text. ${row.source}. Read ${row.read}.]`];
  for (const f of row.fetched ?? []) lines.push(`[${f.url}]`);
  return lines.join("\n");
}

/**
 * Fold `config.supply` into `entries` (a Map of `name@version` → entry with `parts`).
 *
 * Pure: it returns problems and warnings rather than exiting, so `notices.mjs` owns whether a problem
 * stops a build, and a test can drive every rule.
 *
 * @param io `{ exists(path), read(path) → string, sha256(path) → hex }`
 * @returns `{ problems: string[], warnings: string[], supplied: number }`
 */
export function applySupplies(entries, config, io) {
  const problems = [];
  const warnings = [];
  let supplied = 0;

  for (const [key, row] of Object.entries(config.supply ?? {})) {
    const entry = entries.get(key);
    if (!entry) {
      warnings.push(`supply "${key}" names a version that is not in the dependency tree — remove it (and its files)`);
      continue;
    }
    if (entry.parts && entry.parts.length) {
      problems.push(
        `supply "${key}" is no longer needed: the package now ships its own licence file. ` +
          `Remove the supply rather than letting it override what the package says.`,
      );
      continue;
    }
    const missing = PROVENANCE.filter((f) => !row[f]);
    const hasText = typeof row.text === "string" && row.text.trim() !== "";
    const hasFiles = Array.isArray(row.textFiles) && row.textFiles.length > 0;
    if (hasText === hasFiles) missing.unshift(hasText ? "text OR textFiles, not both" : "text or textFiles");
    if (missing.length) {
      problems.push(`supply "${key}" needs ${missing.join(", ")} — a supplied licence with no provenance cannot be checked by anyone`);
      continue;
    }
    if (hasText) {
      entry.parts = [provenancePart(row), row.text.trim()];
    } else {
      const fetched = Array.isArray(row.fetched) ? row.fetched : [];
      const bad = [];
      const files = [];
      for (const file of row.textFiles) {
        const rec = fetched.find((f) => f.file === file);
        if (!rec || FETCH_FIELDS.some((k) => !rec[k])) {
          bad.push(`${file} has no complete "fetched" record (${FETCH_FIELDS.join(", ")})`);
          continue;
        }
        if (!io.exists(file)) {
          bad.push(`${file} is not in the repository`);
          continue;
        }
        const got = io.sha256(file);
        if (got !== rec.sha256) {
          bad.push(`${file} does not match the sha256 recorded when it was fetched (${rec.sha256.slice(0, 12)}… recorded, ${got.slice(0, 12)}… now)`);
          continue;
        }
        if (rec.standard) {
          const why = standardProblem(rec, entry);
          if (why) {
            bad.push(why);
            continue;
          }
        }
        files.push({ name: file.slice(file.lastIndexOf("/") + 1), body: io.read(file), ...(rec.standard ? { heading: standardHeading(rec) } : {}) });
      }
      for (const rec of fetched) {
        if (!row.textFiles.includes(rec.file)) bad.push(`"fetched" records ${rec.file}, which textFiles does not list`);
      }
      if (!bad.length && files.length && files.every((f) => f.heading)) {
        bad.push("only standard licence texts — they are supplied BESIDE the project's own licence file, never instead of it");
      }
      const body = licenseParts(files);
      if (!bad.length && !body.length) bad.push("every text file is empty");
      if (bad.length) {
        problems.push(`supply "${key}": ${bad.join("; ")}`);
        continue;
      }
      entry.parts = [provenancePart(row), ...body];
    }
    entry.supplied = `${row.source}, read ${row.read}`;
    supplied++;
  }
  return { problems, warnings, supplied };
}

/**
 * ⛔ Every entry must END with a text — packaged, supplied or vendored. A notices screen that lists a
 * dependency with no licence text has not reproduced it, and until 2026-10-07 58 entries did exactly
 * that with nothing failing. This is what stops it regressing.
 */
export function missingTexts(entries) {
  return [...entries.values()]
    .filter((e) => !e.parts || e.parts.length === 0)
    .map(
      (e) =>
        `${e.name}@${e.version} (${e.source}): no licence text — the package ships no LICENSE/COPYING/COPYRIGHT/NOTICE file ` +
        `and tools/notices.config.json supplies none. Fetch it from the project's repository at that version: ` +
        `node tools/notices-fetch.mjs "${e.name}@${e.version}"`,
    );
}
