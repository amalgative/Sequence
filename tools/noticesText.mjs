/**
 * Which files ARE a package's licence, how several of them become one text, and how the texts are
 * stored — as pure functions, so they can be TESTED (`notices.mjs` runs `npm ls` and `cargo
 * metadata` the moment it is imported, so nothing in it can be reached by a test).
 *
 * ⚠⚠ **EVERY licence file, not the first one** (2026-10-07). `licenseText()` used to return
 * the first match in `readdir` order — which is filesystem order, not even stable — so a crate
 * dual-licensed as LICENSE-APACHE + LICENSE-MIT reproduced one of the two, and a package with a
 * NOTICE file dropped it whenever LICENSE sorted first. Apache-2.0 §4(d) requires the NOTICE's
 * contents to travel with the binary; MIT requires ITS copyright line, which lives only in
 * LICENSE-MIT. So all of them, in a fixed order, each under its own file name.
 *
 * ⚠ **The name pattern missed real licence files.** `LICENSE_MIT` and `LICENSE_APACHE-2.0` (an
 * underscore: Tauri's eight crates and `@tauri-apps/api`) and `COPYRIGHT` (`cesu8` ships only
 * COPYRIGHT-RUST.txt) all fell through, and those packages showed no text at all.
 */

/** A licence, copyright or notice file: LICENSE, LICENCE, COPYING, COPYRIGHT, NOTICE, + `[._-]…`. */
export const LICENSE_FILE = /^(LICEN[CS]E|COPYING|COPYRIGHT|NOTICE)([._-].*)?$/i;

/**
 * ⚠ Named like a licence but NOT a licence text. `LICENSE.spdx` is an SPDX tag-value record (it
 * names the licence; it does not reproduce it) — and for three `@tauri-apps/plugin-*` packages it was
 * the ONLY match, so the screen showed metadata where the MIT/Apache text belonged and nothing said
 * it was missing. Source files that happen to be named `license.rs` and the like are code.
 */
const NOT_A_TEXT = /\.(spdx|rs|js|mjs|cjs|ts|json|toml|py|sh)$/i;

/** Is `name` a licence/copyright/notice document? */
export const isLicenseFileName = (name) => LICENSE_FILE.test(name) && !NOT_A_TEXT.test(name);

/**
 * The licence files among `names`, in a FIXED order — plain code-unit order, never `localeCompare`
 * (whose answer depends on the ICU build, and a notices file must not differ by machine).
 */
export const licenseFileNames = (names) => names.filter(isLicenseFileName).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** The heading a file's text sits under when a package has more than one. */
export const fileHeading = (name) => `── ${name} ──`;

/**
 * The PARTS of one package's licence text, from its files `[{ name, body }]` (bodies trimmed, empty
 * ones dropped). One file is its body alone — byte-for-byte the text this tool always produced, so
 * single-licence packages do not change. Several are `heading, body, heading, body…`. None → `[]`.
 *
 * ⚠ A file may carry its own `heading` (a standard licence text supplied beside a project's own
 * file must SAY it is not the project's file — see `noticesSupply.mjs#standardHeading`). Such a
 * heading is never dropped, even when it is the only file.
 */
export function licenseParts(files) {
  const real = files.map((f) => ({ name: f.name, heading: f.heading, body: String(f.body).trim() })).filter((f) => f.body);
  if (real.length === 1 && !real[0].heading) return [real[0].body];
  return real.flatMap((f) => [f.heading ?? fileHeading(f.name), f.body]);
}

/** How parts are joined into the text the Acknowledgements screen shows. */
export const PART_SEPARATOR = "\n\n";

/**
 * ⚠⚠ **DEDUPLICATED BY PART, NOT BY WHOLE TEXT** — and the size is why. Reproducing every file
 * means a dual-licensed crate's text is Apache-2.0 + its own MIT line; deduplicated as whole texts
 * that is ~200 distinct ~10 KB documents (1.8 MB of Rust alone, measured 2026-10-07) because each
 * MIT copyright line makes the pair unique. Deduplicated by part, the Apache body is stored once and
 * each text is a list of part indices (~0.7 MB). Nothing is summarised or normalised: a part is a
 * file's exact trimmed body, and the joined text is what the screen shows.
 *
 * `entries` are visited in the order given and must carry `parts` (string[]). Returns the distinct
 * parts, the distinct texts as part-index lists, and sets `entry.textIndex` (null where `parts` is
 * empty).
 */
export function buildTextTable(entries) {
  const parts = [];
  const partIndex = new Map();
  const texts = [];
  const textIndex = new Map();
  for (const e of entries) {
    if (!e.parts || e.parts.length === 0) {
      e.textIndex = null;
      continue;
    }
    const ix = e.parts.map((p) => {
      let i = partIndex.get(p);
      if (i === undefined) {
        i = parts.length;
        parts.push(p);
        partIndex.set(p, i);
      }
      return i;
    });
    const key = ix.join(",");
    let t = textIndex.get(key);
    if (t === undefined) {
      t = texts.length;
      texts.push(ix);
      textIndex.set(key, t);
    }
    e.textIndex = t;
  }
  return { parts, texts };
}

/** The text a part-index list stands for — exactly what the generated module computes at load. */
export const joinParts = (parts, ix) => ix.map((i) => parts[i]).join(PART_SEPARATOR);
