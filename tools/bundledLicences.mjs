/**
 * The licences of the SYSTEM LIBRARIES a Linux AppImage carries — found, copied in, indexed, and
 * where each one's source is published (a written offer as the fallback) beside them. The rules as
 * pure functions over injected lookups, so a test can drive them with a fake AppDir and fake package
 * managers; `tools/appimage-licences.mjs` is the CLI.
 *
 * ⛔ **WHY (2026-10-07): the AppImage bundles ~165 shared objects from the build machine** —
 * WebKitGTK, GTK, GLib, GStreamer, libsoup, gnutls, libgcrypt, PulseAudio, librsvg, ICU, krb5,
 * libxml2… — mostly LGPL, copied in by linuxdeploy, and until now with NO licence text and NO source
 * offer anywhere in the file. LGPL-2.1 §6 / LGPL-3 §4 and GPL-2 §3 require both to travel with a
 * binary distribution. Help ▸ Acknowledgements covers what we BUILD (npm, cargo); this covers what the
 * packaging step COPIES from the distribution.
 *
 * ⚠⚠ **It FAILS rather than skips.** A bundled object whose system copy cannot be found, whose owning
 * distribution package cannot be named, or whose package has no licence file is a FAILURE — the same
 * premise as `notices.mjs`: a list that silently omits something looks like compliance and is not.
 * The one escape is `docFallback` in `tools/appimage-licences.config.json`: a named package, with a
 * reason, whose licence statement lives only in its README (Fedora's `hyphen` installs no COPYING).
 */

/** Where, inside the AppDir, the bundled libraries' licences go. */
export const LICENCE_DIR = "usr/share/licenses/amalgative-sequence-bundled";

/**
 * Is `rel` (a path inside the AppDir) something linuxdeploy COPIED from the build system?
 * Shared objects anywhere, and WebKit's helper executables (its network and web processes) — under
 * usr/libexec on Fedora, and in WebKit's own library directory on Debian/Ubuntu — which leaves out
 * the application's own `usr/bin/` binary, linuxdeploy's `AppRun`, and (explicitly) anything this
 * tool wrote.
 *
 * ⚠ MEASURED 2026-10-18, ubuntu:22.04 rehearsal of the release build: Ubuntu ships the helpers as
 * `/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKit{Network,Web}Process` and linuxdeploy keeps that
 * path, so a `usr/libexec/`-only rule left both out of INDEX.tsv (their package was still listed,
 * through its `.so`) — 166 of 168 bundled ELF files indexed, on the very OS the release runs on.
 */
export function isBundledObject(rel) {
  if (rel.startsWith(`${LICENCE_DIR}/`)) return false;
  return /\.so(\.[0-9][0-9.]*)?$/.test(rel) || rel.startsWith("usr/libexec/") || /^usr\/lib[^/]*\/(?:[^/]+\/)*webkit2?gtk-[0-9.]+\/WebKit[A-Za-z]*Process$/.test(rel);
}

/**
 * What kind of machine code an ELF file holds — `"<32|64>-bit <LE|BE> machine <e_machine>"` from its
 * first 20 bytes — or `null` for anything that is not ELF (or too short to say).
 * `e_ident[EI_CLASS]` is byte 4, `[EI_DATA]` byte 5, `e_machine` the 16-bit word at offset 18.
 * @param bytes a `Uint8Array` of at least the file's first 20 bytes
 */
export function elfIdentity(bytes) {
  if (!bytes || bytes.length < 20 || bytes[0] !== 0x7f || bytes[1] !== 0x45 || bytes[2] !== 0x4c || bytes[3] !== 0x46) return null;
  const bits = { 1: "32", 2: "64" }[bytes[4]];
  const order = { 1: "LE", 2: "BE" }[bytes[5]];
  if (!bits || !order) return null;
  const machine = order === "LE" ? bytes[18] | (bytes[19] << 8) : (bytes[18] << 8) | bytes[19];
  return `${bits}-bit ${order} machine ${machine}`;
}

/**
 * The 64-bit library directories a flattened `usr/lib/<name>` may have come from: rpm's `lib64` and
 * Debian's multiarch directories, usr-merged or not.
 */
const ARCH_LIB_DIRS = ["usr/lib64", "lib64", "usr/lib/x86_64-linux-gnu", "lib/x86_64-linux-gnu", "usr/lib/aarch64-linux-gnu", "lib/aarch64-linux-gnu"];

/**
 * The system path an AppDir file was copied from: the same path under `/` if it exists there (gtk,
 * gio and webkit modules keep their layout), then the same file name in the 64-bit library
 * directories, then wherever the loader would find that name (`byName`, built from ldconfig and the
 * library directories — one path or several). `realpath` follows a symlink — the `.so` linuxdeploy
 * copied is often a symlink owned by a `-devel` package, while the BYTES belong to the runtime
 * package that owns its target.
 *
 * ⛔⛔ **A CANDIDATE COUNTS ONLY IF IT IS THE SAME KIND OF MACHINE CODE AS THE BUNDLED FILE (2026-10-18).**
 * linuxdeploy flattens libraries into `usr/lib/`, and on a Fedora-family host with the 32-bit (i686)
 * libraries installed, `/usr/lib/libglib-2.0.so.0` EXISTS — it is the i686 copy, and the 64-bit one the
 * AppImage carries is `/usr/lib64/libglib-2.0.so.0`. Taking the same path first named the wrong arch and
 * the wrong "copied from" in INDEX.tsv. The path cannot tell them apart; the ELF header can — so
 * `elf(path)` (→ `elfIdentity`) is asked of the bundled file (`${appDir}/${rel}`) and of each candidate,
 * and the first that matches wins. A bundled file with no ELF identity keeps the first candidate that
 * exists; ELF candidates of only the WRONG kind give `null` — "no copy on this system", never the wrong one.
 */
export function resolveSystemPath(rel, { exists, byName, realpath, elf, appDir }) {
  const base = rel.slice(rel.lastIndexOf("/") + 1);
  const tail = rel.startsWith("usr/lib/") ? rel.slice("usr/lib/".length) : null;
  const named = byName(base);
  // ⚠ The loader's names come from ldconfig and a directory walk — they exist; the guessed paths are asked.
  const candidates = [
    ...[`/${rel}`, ...(tail === null ? [] : ARCH_LIB_DIRS.map((d) => `/${d}/${tail}`))].filter((p) => exists(p)),
    ...(Array.isArray(named) ? named : named ? [named] : []),
  ].filter((p, i, all) => all.indexOf(p) === i);
  const want = elf && appDir ? elf(`${appDir}/${rel}`) : null;
  if (!want) return candidates.length ? realpath(candidates[0]) : null;
  for (const c of candidates) {
    const real = realpath(c);
    if (elf(real) === want) return real;
  }
  return null;
}

/**
 * Collect: for each bundled object, its system path, owning package and the package's licence files.
 *
 * @param files AppDir-relative paths, already filtered by `isBundledObject`
 * @param io `{ resolve(rel) → abs|null, owner(abs) → pkg|null, licences(pkg) → { files: abs[], how }, annotate?(packages) }`
 *           where `pkg` is `{ name, version, arch, license, sourceName, sourceVersion, origin }`. `annotate`, when
 *           given, runs once over the collected packages BEFORE `docFallback` is consulted — dpkg learns each
 *           package's `origin` there, in one batch, because asking per package costs ~1.4 s each.
 * @param config `{ docFallback: { [origin]: { [name]: reason } } }` — keyed by the PACKAGE's origin
 *           (rpm `%{VENDOR}`, apt's Release `Origin`), never by the host: see `docFallbackProblems`.
 * @returns `{ rows, packages, problems }` — `packages` is a Map name → { pkg, files, how, objects }
 */
export function collect(files, io, config = {}) {
  const rows = [];
  const packages = new Map();
  const problems = [];
  for (const rel of [...files].sort()) {
    const system = io.resolve(rel);
    if (!system) {
      problems.push(`${rel}: no copy of it on this system — cannot tell which package it came from`);
      continue;
    }
    const pkg = io.owner(system);
    if (!pkg) {
      problems.push(`${rel}: ${system} is owned by no distribution package — its licence cannot be established`);
      continue;
    }
    let p = packages.get(pkg.name);
    if (!p) {
      const lic = io.licences(pkg);
      p = { pkg, files: lic.files, how: lic.how, objects: [] };
      packages.set(pkg.name, p);
      if (!lic.files.length) problems.push(`${rel}: package ${pkg.name} ${pkg.version} has no licence file on this system`);
    }
    p.objects.push(rel);
    rows.push({ rel, system, name: pkg.name, version: pkg.version, arch: pkg.arch, license: pkg.license ?? "", sourceName: pkg.sourceName, sourceVersion: pkg.sourceVersion });
  }
  io.annotate?.(packages);
  problems.push(...docFallbackProblems(packages, config.docFallback ?? {}));
  return { rows, packages, problems };
}

/**
 * ⚠⚠ `docFallback` IS KEYED BY THE PACKAGE'S ORIGIN, NOT THE HOST'S `ID` (2026-10-18). Keyed by
 * `/etc/os-release` `ID`, `fedora.hyphen` was unreachable on a Fedora derivative (`ID=derivlinux`,
 * `ID_LIKE=fedora` — found by Redline's port against real rpm), and "Fedora's hyphen ships only a
 * README" is a fact about the package Fedora BUILT, so the package's vendor is what it belongs to.
 * - a README-only package is refused unless its origin's entry names it;
 * - an entry nothing needs is refused — but only where packages of that origin ARE bundled, so a
 *   Fedora entry is out of scope (not stale) in an AppImage built from Ubuntu's packages.
 */
export function docFallbackProblems(packages, docFallback) {
  const problems = [];
  for (const [name, p] of packages) {
    if (p.how === "doc-fallback" && p.files.length && !docFallback[p.pkg.origin ?? ""]?.[name]) {
      problems.push(
        `${p.objects[0]}: package ${name} (${p.pkg.origin ?? "no vendor"}) installs no licence file — only ${p.files.join(", ")}. ` +
          `If that README is the licence statement, name the package in docFallback under "${p.pkg.origin ?? ""}" with a reason`,
      );
    }
  }
  const present = new Set([...packages.values()].map((p) => p.pkg.origin ?? ""));
  for (const [origin, names] of Object.entries(docFallback)) {
    if (!present.has(origin)) continue;
    for (const name of Object.keys(names ?? {})) {
      const p = packages.get(name);
      if (p?.how !== "doc-fallback" || (p.pkg.origin ?? "") !== origin) problems.push(`docFallback names ${name} (${origin}), which no bundled object needs — remove it`);
    }
  }
  return problems;
}

/** A directory name that is safe for a package name (they are, but a `/` must never escape). */
export const packageDir = (name) => name.replace(/[^A-Za-z0-9._+-]/g, "_");

/** The index: one line per bundled object. Tab-separated, with a header. */
export function indexText(rows) {
  const head = ["object", "package", "version", "arch", "license", "source package", "source version", "copied from"];
  const lines = rows.map((r) => [r.rel, r.name, r.version, r.arch, r.license || "(see the package's copyright file)", r.sourceName, r.sourceVersion, r.system].join("\t"));
  return [head.join("\t"), ...lines].join("\n") + "\n";
}

/**
 * ⛔ WHERE A PACKAGE'S SOURCE IS PUBLISHED BY ITS DISTRIBUTION — the PRIMARY route (decided 2026-10-07:
 * point to the distributions' sources). Everything here is derived from what the package manager said at build
 * time (`rpm -qf --qf %{SOURCERPM}`; `dpkg-query` `${source:Package} ${source:Version} ${Section}`);
 * no URL is written down per package.
 *
 * - Fedora: the source RPM in Koji's archive (`kojipkgs…/packages/<name>/<version>/<release>/src/`,
 *   which keeps every build), and the package's history on src.fedoraproject.org.
 * - Ubuntu: the source package on Launchpad (every version ever published) and, for a package in
 *   `main`, its `.dsc` in archive.ubuntu.com's `pool/` (current versions).
 * - Debian: snapshot.debian.org (every version) and, for `main`, deb.debian.org's `pool/`.
 *
 * ⛔⛔ KEYED ON THE PACKAGE'S ORIGIN, NEVER ON THE HOST (2026-10-18). It keyed on `/etc/os-release`
 * `ID`, which failed both ways, measured by Redline's port against real rpm on `ID=derivlinux`
 * (`ID_LIKE=fedora`): every library got an EMPTY url list; and the obvious repair — map a Fedora-like
 * host to Fedora — would send that host's 233 non-Fedora packages (negativo17, Terra, ublue-os COPRs,
 * no vendor) to src.fedoraproject.org urls that resolve to nothing. The same is true on pure Fedora for
 * an RPMFusion or COPR library. So the oracle is what the PACKAGE says built it — rpm `%{VENDOR}`,
 * apt's Release `Origin` for the index the installed version came from — and only the three publishers
 * named here get urls. Any other (or none) gets NO invented url: the offer names the vendor and the
 * written offer is the route.
 *
 * @param pkg `{ name, version, sourceName, sourceVersion, origin, sourceRpm?, component? }`
 * @returns `{ what, publisher: string|null, urls: string[], command? }`
 */
export function sourceLocation(pkg) {
  if (pkg.origin === "Fedora Project") {
    const m = /^(.+)-([^-]+)-([^-]+)\.src\.rpm$/.exec(pkg.sourceRpm ?? "");
    if (!m) return { what: `source RPM ${pkg.sourceName}-${pkg.sourceVersion}`, publisher: "Fedora", urls: [`https://src.fedoraproject.org/rpms/${pkg.sourceName}`] };
    return {
      what: `source RPM ${pkg.sourceRpm}`,
      publisher: "Fedora",
      urls: [`https://kojipkgs.fedoraproject.org/packages/${m[1]}/${m[2]}/${m[3]}/src/${pkg.sourceRpm}`, `https://src.fedoraproject.org/rpms/${m[1]}`],
      command: `dnf download --source ${m[1]}-${m[2]}-${m[3]}`,
    };
  }
  const what = pkg.sourceRpm ? `source RPM ${pkg.sourceRpm}` : `source package ${pkg.sourceName} ${pkg.sourceVersion}`;
  const command = `apt-get source ${pkg.sourceName}=${pkg.sourceVersion}`;
  const pool = poolPath(pkg);
  if (pkg.origin === "Ubuntu") {
    return { what, publisher: "Ubuntu", urls: [`https://launchpad.net/ubuntu/+source/${pkg.sourceName}/${pkg.sourceVersion}`, ...(pool ? [`http://archive.ubuntu.com/ubuntu/${pool}`] : [])], command };
  }
  if (pkg.origin === "Debian") {
    return { what, publisher: "Debian", urls: [`https://snapshot.debian.org/package/${pkg.sourceName}/${pkg.sourceVersion}/`, ...(pool ? [`https://deb.debian.org/debian/${pool}`] : [])], command };
  }
  return { what, publisher: null, urls: [] };
}

/**
 * `pool/main/<p>/<source>/<source>_<version without epoch>.dsc`, where `<p>` is the source name's first
 * letter, or `lib` + its fourth for a `lib…` name.
 *
 * ⚠ The pool path needs the SOURCE's component, and only the BINARY's is known — `pkg.component`, read
 * from the archive index by `dpkgAdapter#annotate`. A binary in `main` means its source is in `main`; a
 * binary in `universe` may come from a source in `main` — so for anything but `main`, and for a
 * component that could not be read, no path is guessed (Launchpad, listed first, has every version
 * either way).
 *
 * ⛔ NOT dpkg's `Section`. It was, until the ubuntu:22.04 rehearsal of 2026-10-18 measured that an
 * installed universe package says plain `libs` there (Ubuntu's component is an ARCHIVE override, not
 * in the .deb): `libsoup-3.0-0` (universe) was given `pool/main/libs/libsoup3/…`, a 404, in the
 * SOURCE-OFFER of the very build that ships.
 */
export function poolPath(pkg) {
  if (pkg.component !== "main" || !pkg.sourceName) return null;
  const src = pkg.sourceName;
  const dir = src.startsWith("lib") && src.length > 3 ? src.slice(0, 4) : src[0];
  return `pool/main/${dir}/${src}/${src}_${pkg.sourceVersion.replace(/^\d+:/, "")}.dsc`;
}

/**
 * ⚠⚠ THE SOURCE OFFER. The PRIMARY route is the distribution's own source archive, for the exact source
 * package each bundled file was built from; the WRITTEN OFFER (three years — the period LGPL-2.1 §6(c)
 * and GPL-2 §3(b) name) is the FALLBACK, and says so. The licensor and contact are the EULA's
 * (`© Amalgative LLC`, `support@amalgative.com`) — passed in, not invented here.
 */
export function sourceOffer({ product, version, distro, packages, holder, contact }) {
  const list = [...packages.values()].sort((a, b) => (a.pkg.name < b.pkg.name ? -1 : 1));
  const lines = [
    `${product} ${version} — Linux AppImage`,
    `SOURCE CODE FOR THE BUNDLED LIBRARIES`,
    ``,
    `This AppImage contains shared libraries and helper programs copied from the packages installed`,
    `on the system that built it (${distro.pretty}). The only change made to them is the library`,
    `search path (RUNPATH) the packaging tool sets so they find each other. Many are licensed under`,
    `the GNU Lesser General Public License or the GNU General Public License; each package's own`,
    `license and copyright files are in the directory beside this file, and INDEX.tsv names the`,
    `package every bundled file came from and the source package it was built from.`,
    ``,
    /*
     * ⛔ THE HEADING NAMES NO PARTY (2026-10-18). It said "FROM <host> ITSELF … published by <host>",
     * which Redline's port printed as "FROM DerivLinux ITSELF" over kojipkgs.fedoraproject.org urls —
     * every url right, the sentence over them wrong, in a legal notice. One AppImage can carry
     * packages from two publishers, so only each package's own `source:` line can name its publisher.
     */
    `1. FROM EACH PACKAGE'S PUBLISHER (the primary route)`,
    ``,
    `Each package listed below names the party that publishes its complete corresponding source`,
    `code, the exact source package and version it was built from, where that source is published,`,
    `and the command that downloads it. A package for which no address is given is covered by the`,
    `written offer below.`,
    ``,
    `2. WRITTEN OFFER (the fallback, if you cannot obtain it there)`,
    ``,
    `If a publisher's copy is not available to you, or none is named, then for at least three years`,
    `from the date you received this AppImage, ${holder} will give anyone who asks a complete`,
    `machine-readable copy of the corresponding source code of any package listed below, for no`,
    `more than the cost of physically performing the distribution. Write to: ${contact}`,
    ``,
    `Packages (${list.length}):`,
    ``,
  ];
  for (const p of list) {
    const at = sourceLocation(p.pkg);
    lines.push(`${p.pkg.name} ${p.pkg.version} (${p.pkg.arch})${p.pkg.license ? ` — ${p.pkg.license}` : ""}`);
    const by = at.publisher
      ? `, published by ${at.publisher}`
      : ` — ${p.pkg.origin ? `from ${p.pkg.origin}` : "its package names no vendor"}; no address is given for it here (see 2. WRITTEN OFFER)`;
    lines.push(`    source: ${at.what}${by}`);
    for (const u of at.urls) lines.push(`            ${u}`);
    if (at.command) lines.push(`            ${at.command}`);
  }
  return lines.join("\n") + "\n";
}

/**
 * Write everything into the AppDir: each package's licence files under LICENCE_DIR/<package>/, the
 * index, the offer, and a README saying what this directory is.
 * @param io `{ mkdir(path), copy(from, to), write(path, text) }`
 */
export function writeInto(appDir, result, meta, io) {
  const root = `${appDir}/${LICENCE_DIR}`;
  io.mkdir(root);
  let copied = 0;
  for (const [name, p] of result.packages) {
    const dir = `${root}/${packageDir(name)}`;
    io.mkdir(dir);
    const used = new Set();
    for (const f of p.files) {
      // Two licence files with the same name (a package's own + a sibling's) must not overwrite.
      let base = f.slice(f.lastIndexOf("/") + 1);
      for (let n = 2; used.has(base); n++) base = `${f.slice(f.lastIndexOf("/") + 1)}.${n}`;
      used.add(base);
      io.copy(f, `${dir}/${base}`);
      copied++;
    }
    if (p.how !== "own") io.write(`${dir}/WHERE-FROM.txt`, `${p.how === "doc-fallback" ? "This package installs no license file; these are its own documentation files carrying its license statement." : `This package installs no license file of its own; these are from ${p.how}, built from the same source package.`}\n`);
  }
  io.write(`${root}/INDEX.tsv`, indexText(result.rows));
  io.write(`${root}/SOURCE-OFFER.txt`, sourceOffer({ ...meta, packages: result.packages }));
  io.write(
    `${root}/README.txt`,
    `Licenses of the system libraries bundled in this AppImage.\n\n` +
      `${meta.product}'s own third-party notices (the libraries it is built from) are under Help > Acknowledgements.\n` +
      `This directory covers what the AppImage additionally CARRIES from the packages installed on the system that built it (${meta.distro.pretty}): ` +
      `${result.rows.length} files from ${result.packages.size} packages. INDEX.tsv lists them; SOURCE-OFFER.txt says where their source is.\n`,
  );
  return { copied };
}

/* -- package managers ----------------------------------------------------- */

/** A licence-looking file name, for a package's documentation files. */
const LICENCE_NAME = /^(COPYING|LICEN[CS]E|COPYRIGHT|NOTICE)([._-].*)?$/i;

/**
 * RPM (Fedora, the `sequence-build` container). `run(cmd, args)` returns stdout or throws.
 * Licence files: the package's own `%license` files; else those of a package built from the same
 * source RPM (`cairo-gobject` has none, `cairo` has three); else its README/AUTHORS (`docFallback`).
 */
export function rpmAdapter(run) {
  /* ⚠ %{VENDOR} LAST, so the other positions do not move. It is the package's ORIGIN — who built it,
     which decides whether its source is Fedora's to point at (`sourceLocation`). On a Fedora-like host
     2903 packages said "Fedora Project" and 233 did not (negativo17.org, Terra, "Fedora Copr - user
     ublue-os", none) — Redline's measurement, 2026-10-18. */
  const Q = "%{NAME}\\t%{VERSION}-%{RELEASE}\\t%{ARCH}\\t%{LICENSE}\\t%{SOURCERPM}\\t%{VENDOR}\\n";
  let all = null;
  const lines = (s) => s.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("(contains no files)"));
  return {
    owner(path) {
      let out;
      try {
        out = run("rpm", ["-qf", "--qf", Q, path]);
      } catch {
        return null;
      }
      const [name, version, arch, license, sourceRpm, vendor] = lines(out)[0]?.split("\t") ?? [];
      if (!name || /not owned/.test(name)) return null;
      const m = /^(.+)-([^-]+-[^-]+)\.src\.rpm$/.exec(sourceRpm ?? "");
      // ⚠ rpm prints `(none)` for a package with no Vendor tag — that is "unknown", not a vendor called "(none)".
      const origin = vendor && vendor !== "(none)" ? vendor : null;
      return { name, version, arch, license, sourceRpm, origin, sourceName: m?.[1] ?? name, sourceVersion: m?.[2] ?? version };
    },
    licences(pkg) {
      const own = lines(run("rpm", ["-qL", pkg.name]));
      if (own.length) return { files: own, how: "own" };
      const docs = lines(run("rpm", ["-qd", pkg.name])).filter((f) => LICENCE_NAME.test(f.slice(f.lastIndexOf("/") + 1)));
      if (docs.length) return { files: docs, how: "own" };
      all ??= lines(run("rpm", ["-qa", "--qf", "%{NAME}\\t%{SOURCERPM}\\n"])).map((l) => l.split("\t"));
      for (const [sib] of all.filter(([, s]) => s === pkg.sourceRpm).sort()) {
        const files = lines(run("rpm", ["-qL", sib]));
        if (files.length) return { files, how: `the ${sib} package` };
      }
      const readme = lines(run("rpm", ["-qd", pkg.name])).filter((f) => /\/(README|AUTHORS)[^/]*$/.test(f));
      return { files: readme, how: readme.length ? "doc-fallback" : "none" };
    },
  };
}

/**
 * dpkg (Debian/Ubuntu — the CI release build runs on ubuntu-22.04). Debian policy puts every
 * package's copyright and licence in `/usr/share/doc/<package>/copyright`, so that is the licence file.
 * ⚠ Ubuntu 22.04 is usr-merged: `/usr/lib/x86_64-linux-gnu/libfoo.so.1` may be registered by dpkg
 * as `/lib/x86_64-linux-gnu/libfoo.so.1`, so both spellings are asked.
 */
export function dpkgAdapter(run, exists) {
  return {
    owner(path) {
      const tries = [path];
      if (path.startsWith("/usr/lib/")) tries.push(path.slice(4));
      else if (path.startsWith("/lib/")) tries.push(`/usr${path}`);
      for (const p of tries) {
        let out;
        try {
          out = run("dpkg", ["-S", p]);
        } catch {
          continue;
        }
        // "libfoo1:amd64: /usr/lib/…" — skip diversion lines.
        const line = out.split("\n").find((l) => l && !l.startsWith("diversion"));
        const m = /^([^:\s]+)(?::([^:\s]+))?: /.exec(line ?? "");
        if (!m) continue;
        const name = m[1];
        // ⚠ Section is recorded, NOT trusted for the component: on Ubuntu a universe package says plain `libs` — see poolPath.
        const [version, arch, sourceName, sourceVersion, section] = run("dpkg-query", ["-W", "-f=${Version}\\t${Architecture}\\t${source:Package}\\t${source:Version}\\t${Section}", `${name}${m[2] ? `:${m[2]}` : ""}`]).split("\t");
        return { name, version, arch, license: "", sourceName: sourceName || name, sourceVersion: sourceVersion || version, section: (section ?? "").trim() };
      }
      return null;
    },
    licences(pkg) {
      const f = `/usr/share/doc/${pkg.name}/copyright`;
      return exists(f) ? { files: [f], how: "own" } : { files: [], how: "none" };
    },
    /**
     * Set each collected package's `origin` (who built it: `Ubuntu`, `Debian`, `LP-PPA-…`) and
     * archive `component` (`main`, `universe`…) from the archive itself, which dpkg's status does not
     * carry (its `Origin` field is empty for Ubuntu's own packages, measured):
     *   · `apt-cache policy` (no names) — every index apt reads, with its Release file's `o=` and `c=`.
     *     The Release ORIGIN, not the mirror's host name: CI reads azure.archive.ubuntu.com.
     *   · ONE `apt-cache madison <every name>` — which indexes carry the INSTALLED version. One call:
     *     per package it is ~1.4 s of cache load each, measured.
     * `null` when the installed version is in no index (a local .deb), its index has no Release
     * origin, or two origins/components carry it — `sourceLocation`/`poolPath` then invent nothing.
     * @param packages `collect`'s Map name → { pkg }
     */
    annotate(packages) {
      const names = [...packages.keys()];
      const ask = (args) => {
        try {
          return run("apt-cache", args);
        } catch {
          return ""; // no apt index: every origin stays unknown
        }
      };
      const seen = names.length ? archiveOrigins(ask(["madison", ...names]), releaseOrigins(ask(["policy"]))) : new Map();
      for (const p of packages.values()) {
        const found = seen.get(`${p.pkg.name}\t${p.pkg.version}`) ?? [];
        const origins = new Set(found.map((f) => f.origin));
        const origin = origins.size === 1 ? [...origins][0] : null;
        const components = new Set(found.map((f) => f.component));
        p.pkg.origin = origin;
        p.pkg.component = origin && components.size === 1 ? [...components][0] : null;
      }
    },
  };
}

/**
 * `apt-cache policy` (no arguments) → Map index line → `{ origin, component }` from the line under it:
 *
 *      500 http://archive.ubuntu.com/ubuntu jammy-updates/universe amd64 Packages
 *          release v=22.04,o=Ubuntu,a=jammy-updates,n=jammy,l=Ubuntu,c=universe,b=amd64
 */
export function releaseOrigins(text) {
  const map = new Map();
  let index = null;
  for (const line of text.split("\n")) {
    const head = /^\s*-?\d+\s+(.+?)\s*$/.exec(line);
    if (head) {
      index = / Packages$/.test(head[1]) ? head[1] : null;
      continue;
    }
    const rel = /^\s+release\s+(.*?)\s*$/.exec(line);
    if (!rel || !index) continue;
    const f = Object.fromEntries(rel[1].split(",").map((kv) => [kv.slice(0, kv.indexOf("=")), kv.slice(kv.indexOf("=") + 1)]));
    map.set(index, { origin: f.o || null, component: f.c || null });
    index = null;
  }
  return map;
}

/**
 * `apt-cache madison` output → Map "name\tversion" → `[{ origin, component }]`, one per binary
 * (`Packages`) index carrying that version, looked up in `releaseOrigins`; an index it does not know
 * contributes `{ origin: null }`. A line:
 * `libsoup-3.0-0 | 3.0.7-0ubuntu1 | http://archive.ubuntu.com/ubuntu jammy-updates/universe amd64 Packages`.
 * Versions are padded in the real output (`   3.0.5-1`) — trimmed.
 */
export function archiveOrigins(madison, releases) {
  const map = new Map();
  for (const line of madison.split("\n")) {
    const [name, version, where] = line.split("|").map((s) => s.trim());
    if (!name || !version || !where || !/ Packages$/.test(where)) continue;
    const key = `${name}\t${version}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(releases.get(where) ?? { origin: null, component: null });
  }
  return map;
}

/* -- the hook in tools/tauri.mjs -------------------------------------------- */

/**
 * Which AppImages a finished `tauri` run must post-process: on Linux, after `build`, every AppImage
 * under a `bundle/appimage/` directory written DURING this run. An older AppImage left in the target
 * directory is not this build's and is not touched; `tauri dev`, `tauri signer …` touch none.
 * @param candidates `[{ path, mtimeMs }]` — the `*.AppImage` files found under `src-tauri/target`
 */
export function appImagesToProcess({ platform, argv, candidates, startedMs }) {
  if (platform !== "linux" || argv[0] !== "build") return [];
  return candidates
    .filter((c) => /\/bundle\/appimage\/[^/]+\.AppImage$/.test(c.path) && c.mtimeMs >= startedMs)
    .map((c) => c.path)
    .sort();
}
