/**
 * The rules `tools/notices.mjs` applies, as pure functions — so they can be TESTED.
 *
 * ⚠ `notices.mjs` runs `npm ls` and `cargo metadata` the moment it is imported, so no test could
 * reach its logic, and the 2026-10-03 mutation sweep left every mutant in it open. Decided 2026-10-03:
 * extract it and test it. This holds the platform-neutral rule; the script imports it.
 */

/**
 * Is `name` a per-platform binary — package-lock marks it OPTIONAL with an `os` or `cpu` restriction?
 * (`@napi-rs/canvas` installs exactly one of eleven: `-linux-x64-gnu` here, `-darwin-arm64` on a Mac.)
 */
export function isPlatformBinary(lockPackages, name) {
  const p = lockPackages?.[`node_modules/${name}`];
  return Boolean(p && p.optional && (p.os || p.cpu));
}

/**
 * The census name: a per-platform binary named `<parent>-…` under that parent becomes
 * `<parent>-<platform>`, so the notices file is the same on every machine (gate.yml's macOS job
 * failed `notices:check` on every run while it named the Linux binary). Nothing else is renamed.
 */
export function platformNeutralName(name, parent, platformBinary) {
  return parent && platformBinary && name.startsWith(`${parent}-`) ? `${parent}-<platform>` : name;
}

/**
 * ⚠⚠ THE RUST STANDARD LIBRARY'S NOTICE NAMES ONE TOOLCHAIN; THE BUILD MAY USE ANOTHER (2026-10-07).
 * `tools/vendored.json` records "Rust standard library" at the version its texts were read from — the
 * `sequence-build` container's Fedora rust — while CI builds with rustup's current stable. So the
 * Acknowledgements screen can name a std that is not the one in the binary, and a later std could
 * carry a licence the recorded texts do not.
 *
 * ⚠ Why a loud WARNING at the build rather than a failing `notices:check`: the committed notices file
 * must be the same on every machine, and the two builders (container, CI) run different rustc
 * versions by design — an equality that fails one of them on every run is a gate nobody can pass.
 * So every `npm run tauri build` (and `npm run notices`) compares the rustc it is about to use with
 * the record and says so — on CI as a `::warning::` annotation on the run — naming the fix.
 *
 * @param rustcVersion stdout of `rustc --version` ("" if rustc could not be run)
 * @param vendored the parsed `tools/vendored.json`
 * @returns null when they agree, else the warning
 */
export function rustStdDrift(rustcVersion, vendored) {
  const rec = (vendored?.assets ?? []).find((a) => a.name === "Rust standard library");
  if (!rec) return `tools/vendored.json has no "Rust standard library" entry — the std compiled into the binary is attributed nowhere`;
  const got = String(rustcVersion ?? "").trim();
  const m = /^rustc (\d+\.\d+\.\d+)/.exec(got);
  if (!m) return `could not read the rustc version (got ${JSON.stringify(got)}) — cannot tell whether the Rust standard library notice (${rec.version}) matches this build`;
  if (m[1] === rec.version) return null;
  return (
    `this build compiles the Rust standard library ${m[1]} into the binary, but Help > Acknowledgements lists the texts of ${rec.version} ` +
    `(tools/vendored.json). Before shipping it, compare ${m[1]}'s COPYRIGHT, LICENSE-APACHE, LICENSE-MIT and licenses/ ` +
    `(github.com/rust-lang/rust at tag ${m[1]}) with tools/notices-texts/rust-std@${rec.version}/ and update the entry.`
  );
}

/** The warning, as loud as the place it is printed allows: a banner, and on GitHub Actions an annotation. */
export function rustStdWarningLines(warning, { githubActions }) {
  if (!warning) return [];
  const lines = ["", "⚠⚠⚠ RUST STANDARD LIBRARY NOTICE ⚠⚠⚠", `  ${warning}`, ""];
  if (githubActions) lines.push(`::warning title=Rust standard library notice::${warning}`);
  return lines;
}

/** Normalise the several shapes a package.json `license` field takes. */
export function licenseOf(pkg) {
  if (!pkg) return null;
  if (typeof pkg.license === "string") return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type ?? l).join(" OR ");
  return null;
}

/** Scan a built directory for references to a package name (used to validate exclusions). */
export function bundleMentionsInDir(dir, name, fsOps) {
  if (!fsOps.existsSync(dir)) return false;
  const stack = [dir];
  const needle = name.replace(/^@[^/]+\//, "");
  while (stack.length) {
    const cur = stack.pop();
    for (const entry of fsOps.readdirSync(cur, { withFileTypes: true })) {
      const p = fsOps.join(cur, entry.name);
      if (entry.isDirectory()) stack.push(p);
      else if (/\.(js|mjs|cjs|html|css)$/.test(entry.name) && fsOps.readFileSync(p, "utf8").includes(needle)) {
        return true;
      }
    }
  }
  return false;
}

/** Record one npm dependency into `entries` using the platform-neutral census name. */
export function collectNpmDep(entries, rawName, dep, parent, lock, deps) {
  const name = platformNeutralName(rawName, parent, isPlatformBinary(lock, rawName));
  if (dep.version && !entries.has(`${name}@${dep.version}`)) {
    const pkgPath = dep.path ? deps.join(dep.path, "package.json") : null;
    const fallbackPkg = pkgPath && deps.existsSync(pkgPath) ? JSON.parse(deps.readFileSync(pkgPath, "utf8")) : {};
    const lic = licenseOf(dep) ?? licenseOf(fallbackPkg);
    entries.set(`${name}@${dep.version}`, {
      name,
      version: dep.version,
      license: lic,
      parts: deps.licenseText(dep.path),
      source: "npm",
    });
    return true;
  }
  return false;
}

/** Return the audit problem string for a non-excluded notice entry, or `null` if permissive. */
export function classifyAndCheckNotice(entry, classifyFn) {
  if (!entry.license) {
    return `${entry.name}@${entry.version} (${entry.source}): no licence declared`;
  }
  const verdict = classifyFn(entry.license);
  if (verdict === "copyleft") {
    return `⚠ COPYLEFT with no permissive alternative — ${entry.name}@${entry.version}: ${entry.license}`;
  }
  if (verdict === "unknown") {
    return `${entry.name}@${entry.version}: unrecognised licence "${entry.license}" — add it to PERMISSIVE or check it`;
  }
  return null;
}

/** True iff `outPath` exists on disk and its UTF-8 content matches `body` byte-for-byte. */
export function isNoticesInSync(outPath, body, fsOps) {
  return fsOps.existsSync(outPath) && fsOps.readFileSync(outPath, "utf8") === body;
}

/** Format the single-line summary printed by `tools/notices.mjs` after writing `OUT`. */
export function formatNoticesSummary(list, textsCount, partsCount) {
  const withText = list.filter((e) => e.textIndex !== null).length;
  return (
    `notices: ${list.length} dependencies (${list.filter((e) => e.source === "npm").length} npm, ` +
    `${list.filter((e) => e.source === "cargo").length} cargo, ` +
    `${list.filter((e) => e.source === "vendored").length} vendored), ${withText} with licence text ` +
    `(${list.filter((e) => e.supplied).length} supplied), ${textsCount} distinct texts from ${partsCount} parts`
  );
}
