import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, copyFileSync, existsSync, rmSync, chmodSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module, imported so the REAL rules are tested
import { LICENCE_DIR, isBundledObject, resolveSystemPath, elfIdentity, collect, writeInto, indexText, sourceOffer, rpmAdapter, dpkgAdapter, archiveOrigins, releaseOrigins, appImagesToProcess } from "../tools/bundledLicences.mjs";

/**
 * ⛔ THE LINUX APPIMAGE CARRIES ~165 SYSTEM LIBRARIES — MOSTLY LGPL — AND NOW THEIR LICENCES AND A
 * SOURCE OFFER (decided 2026-10-07). `tools/appimage-licences.mjs` runs after every Linux `tauri build`;
 * these drive its rules with a fake AppDir and fake package managers. The real run (the container's
 * rpm, CI's dpkg) cannot happen in `npm test`.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

type Pkg = { name: string; version: string; arch: string; license: string; sourceName: string; sourceVersion: string; sourceRpm?: string; origin?: string | null };
const pkg = (name: string, over: Partial<Pkg> = {}): Pkg => ({ name, version: "1.0-1", arch: "x86_64", license: "LGPL-2.1-or-later", sourceName: name, sourceVersion: "1.0-1", origin: "Fedora Project", ...over });

/** A fake system: AppDir file → system path → package → licence files. */
function fakeIo(over: { paths?: Record<string, string | null>; owners?: Record<string, Pkg | null>; licences?: Record<string, { files: string[]; how: string }> } = {}) {
  const paths: Record<string, string | null> = {
    "usr/lib/libglib-2.0.so.0": "/usr/lib64/libglib-2.0.so.0.8800.3",
    "usr/lib/libgio-2.0.so": "/usr/lib64/libgio-2.0.so.0.8800.3",
    "usr/lib/libsoup-3.0.so.0": "/usr/lib64/libsoup-3.0.so.0.7.0",
    "usr/libexec/webkit2gtk-4.1/WebKitWebProcess": "/usr/libexec/webkit2gtk-4.1/WebKitWebProcess",
    ...over.paths,
  };
  const owners: Record<string, Pkg | null> = {
    "/usr/lib64/libglib-2.0.so.0.8800.3": pkg("glib2"),
    "/usr/lib64/libgio-2.0.so.0.8800.3": pkg("glib2"),
    "/usr/lib64/libsoup-3.0.so.0.7.0": pkg("libsoup3"),
    "/usr/libexec/webkit2gtk-4.1/WebKitWebProcess": pkg("webkit2gtk4.1", { license: "LGPL-2.0-or-later AND BSD-3-Clause" }),
    ...over.owners,
  };
  const licences: Record<string, { files: string[]; how: string }> = {
    glib2: { files: ["/usr/share/licenses/glib2/LGPL-2.1-or-later.txt"], how: "own" },
    libsoup3: { files: ["/usr/share/licenses/libsoup3/COPYING"], how: "own" },
    "webkit2gtk4.1": { files: ["/usr/share/licenses/webkit2gtk4.1/COPYING", "/usr/share/licenses/webkit2gtk4.1/LICENSE"], how: "own" },
    ...over.licences,
  };
  return {
    resolve: (rel: string) => paths[rel] ?? null,
    owner: (p: string) => owners[p] ?? null,
    licences: (p: Pkg) => licences[p.name] ?? { files: [], how: "none" },
    files: Object.keys(paths),
  };
}

test("⛔ what counts as bundled: shared objects and libexec helpers — not our binary, not AppRun, not our own output", () => {
  for (const yes of ["usr/lib/libglib-2.0.so.0", "usr/lib/libgio-2.0.so", "usr/lib/libicudata.so.77.1", "usr/lib64/gtk-3.0/3.0.0/printbackends/libprintbackend-cups.so", "usr/libexec/webkit2gtk-4.1/WebKitNetworkProcess", "usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitNetworkProcess", "usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitWebProcess", "usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/injected-bundle/libwebkit2gtkinjectedbundle.so"]) {
    assert.equal(isBundledObject(yes), true, yes);
  }
  for (const no of ["usr/bin/amalgative-sequence", "AppRun", "AppRun.wrapped", "usr/share/glib-2.0/schemas/gschemas.compiled", `${LICENCE_DIR}/glib2/libfoo.so`, "usr/lib64/gdk-pixbuf-2.0/2.10.0/loaders.cache", "usr/lib/libfoo.so.txt", "usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/README", "usr/share/webkit2gtk-4.1/WebKitWebProcess", "usr/bin/WebKitWebProcess"]) {
    assert.equal(isBundledObject(no), false, no);
  }
});

test("⛔ the system copy: same path under / first, else the loader's name; a -devel symlink resolves to the runtime file", () => {
  const real = (p: string) => (p === "/usr/lib64/libgio-2.0.so" ? "/usr/lib64/libgio-2.0.so.0.8800.3" : p);
  const io = { exists: (p: string) => p === "/usr/lib64/gtk-3.0/3.0.0/printbackends/libprintbackend-cups.so", byName: (b: string) => (b === "libgio-2.0.so" ? "/usr/lib64/libgio-2.0.so" : null), realpath: real };
  assert.equal(resolveSystemPath("usr/lib64/gtk-3.0/3.0.0/printbackends/libprintbackend-cups.so", io), "/usr/lib64/gtk-3.0/3.0.0/printbackends/libprintbackend-cups.so");
  assert.equal(resolveSystemPath("usr/lib/libgio-2.0.so", io), "/usr/lib64/libgio-2.0.so.0.8800.3", "followed to the file whose package owns the bytes");
  assert.equal(resolveSystemPath("usr/lib/libnowhere.so.1", io), null);
});

/* -- multilib: the system copy is the one with the bundled file's machine code -------------------- */
/**
 * ⛔ 2026-10-18. linuxdeploy flattens libraries into `usr/lib/`; on a Fedora-family host with the i686
 * libraries installed, `/usr/lib/libglib-2.0.so.0` is the 32-bit copy and `/usr/lib64/…` the one the
 * AppImage carries. The same-path-first rule named the i686 package and path in INDEX.tsv. The ELF
 * header decides now — of the bundled file and of each candidate.
 */

/** The first 64 bytes of an ELF file: class (1 = 32-bit, 2 = 64-bit), byte order (1 = LE, 2 = BE), e_machine. */
const elfHeader = (cls: number, order: number, machine: number) => {
  const b = new Uint8Array(64);
  b.set([0x7f, 0x45, 0x4c, 0x46, cls, order, 1]);
  if (order === 1) b.set([machine & 0xff, machine >> 8], 18);
  else b.set([machine >> 8, machine & 0xff], 18);
  return b;
};
const X64 = "64-bit LE machine 62";
const I686 = "32-bit LE machine 3";
const A64 = "64-bit LE machine 183";

test("⛔ elfIdentity: class, byte order and machine from the header — null for anything that is not ELF", () => {
  assert.equal(elfIdentity(elfHeader(2, 1, 62)), X64);
  assert.equal(elfIdentity(elfHeader(1, 1, 3)), I686);
  assert.equal(elfIdentity(elfHeader(2, 1, 183)), A64);
  assert.equal(elfIdentity(elfHeader(2, 2, 21)), "64-bit BE machine 21", "big-endian e_machine is read high byte first");
  assert.equal(elfIdentity(elfHeader(2, 1, 0x1234)), "64-bit LE machine 4660", "both bytes of e_machine count");
  assert.equal(elfIdentity(new TextEncoder().encode("#!/bin/sh\necho not an ELF file at all\n")), null);
  assert.equal(elfIdentity(elfHeader(2, 1, 62).subarray(0, 19)), null, "too short to hold e_machine");
  assert.equal(elfIdentity(elfHeader(3, 1, 62)), null, "an unknown class");
});

/** A fake host: path → ELF identity (every key exists), with the bundled files under /App. */
const host = (files: Record<string, string>, byName: Record<string, string[]> = {}) => ({
  exists: (p: string) => p in files,
  byName: (b: string) => byName[b] ?? [],
  realpath: (p: string) => p,
  elf: (p: string) => files[p] ?? null,
  appDir: "/App",
});

test("⛔ multilib Fedora: a 64-bit bundled library is /usr/lib64's copy, not the i686 one at the same path", () => {
  const io = host({ "/App/usr/lib/libglib-2.0.so.0": X64, "/usr/lib/libglib-2.0.so.0": I686, "/usr/lib64/libglib-2.0.so.0": X64 }, { "libglib-2.0.so.0": ["/usr/lib/libglib-2.0.so.0", "/usr/lib64/libglib-2.0.so.0"] });
  assert.equal(resolveSystemPath("usr/lib/libglib-2.0.so.0", io), "/usr/lib64/libglib-2.0.so.0");
  // ...and a 32-bit bundled file (an i686 AppImage) is the /usr/lib copy — it is the header, not "prefer lib64".
  const i686 = host({ "/App/usr/lib/libglib-2.0.so.0": I686, "/usr/lib/libglib-2.0.so.0": I686, "/usr/lib64/libglib-2.0.so.0": X64 });
  assert.equal(resolveSystemPath("usr/lib/libglib-2.0.so.0", i686), "/usr/lib/libglib-2.0.so.0");
});

test("⛔ multiarch Debian: the bundled file's own arch directory, past an i386 copy the loader lists first", () => {
  const io = host(
    { "/App/usr/lib/libglib-2.0.so.0": X64, "/usr/lib/i386-linux-gnu/libglib-2.0.so.0": I686, "/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0": X64, "/usr/lib/aarch64-linux-gnu/libglib-2.0.so.0": A64 },
    { "libglib-2.0.so.0": ["/usr/lib/i386-linux-gnu/libglib-2.0.so.0"] },
  );
  assert.equal(resolveSystemPath("usr/lib/libglib-2.0.so.0", io), "/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0");
  const arm = host({ "/App/usr/lib/libglib-2.0.so.0": A64, "/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0": X64, "/usr/lib/aarch64-linux-gnu/libglib-2.0.so.0": A64 });
  assert.equal(resolveSystemPath("usr/lib/libglib-2.0.so.0", arm), "/usr/lib/aarch64-linux-gnu/libglib-2.0.so.0", "an aarch64 AppImage's library is aarch64's, though x86_64's directory is asked first");
  // The loader's own list is searched by header too: the 64-bit one, though listed second.
  const listed = host({ "/App/usr/lib/libpulsecommon-17.0.so": X64, "/opt/a/libpulsecommon-17.0.so": I686, "/opt/b/libpulsecommon-17.0.so": X64 }, { "libpulsecommon-17.0.so": ["/opt/a/libpulsecommon-17.0.so", "/opt/b/libpulsecommon-17.0.so"] });
  assert.equal(resolveSystemPath("usr/lib/libpulsecommon-17.0.so", listed), "/opt/b/libpulsecommon-17.0.so");
});

test("⛔ only copies of the WRONG machine code: no system copy (a failure), never the wrong one", () => {
  const io = host({ "/App/usr/lib/libglib-2.0.so.0": X64, "/usr/lib/libglib-2.0.so.0": I686 }, { "libglib-2.0.so.0": ["/usr/lib/libglib-2.0.so.0"] });
  assert.equal(resolveSystemPath("usr/lib/libglib-2.0.so.0", io), null);
  // A bundled file that is not ELF has nothing to match: the first copy that exists, as before.
  const script = host({ "/usr/lib/libweird.so": I686, "/usr/lib64/libweird.so": X64 });
  assert.equal(resolveSystemPath("usr/lib/libweird.so", script), "/usr/lib/libweird.so");
});

/* -- the CLI end to end, on a fake rpm host: tools/appimage-licences.mjs itself -------------------- */
/**
 * ⚠ The CLI's own plumbing — the loader index, the ELF reads, the config it hands `collect` — driven
 * for real: a fake `rpm` and `ldconfig` first on PATH, a fake os-release (a Fedora DERIVATIVE, `ID=derivlinux`),
 * and a fake tree holding BOTH copies of one library, the i686 one listed first — a file name no real host
 * has, so the host's own /usr/lib64 cannot answer for it (hyphen's own name did, on Fedora). Under node_modules/
 * (`fixtureIsolation.test.ts`). ⚠ POSIX `sh` scripts stand in for the package manager, so not on Windows,
 * where the AppImage is never built.
 */
function fakeRpmHost(run: (r: { status: number | null; out: string; index: () => string[] }) => void) {
  const base = mkdtempSync(join(REPO, "node_modules", ".appimage-multilib-"));
  try {
    const bin = join(base, "bin");
    const sys32 = join(base, "sys32");
    const sys64 = join(base, "sys64");
    const doc = join(base, "doc", "hyphen");
    const appDir = join(base, "App.AppDir");
    for (const d of [bin, sys32, sys64, doc, join(appDir, "usr", "lib")]) mkdirSync(d, { recursive: true });
    writeFileSync(join(sys32, "libamalgative-multilib-fixture.so.0"), elfHeader(1, 1, 3));
    writeFileSync(join(sys64, "libamalgative-multilib-fixture.so.0"), elfHeader(2, 1, 62));
    writeFileSync(join(appDir, "usr", "lib", "libamalgative-multilib-fixture.so.0"), elfHeader(2, 1, 62));
    writeFileSync(join(doc, "README"), "LibHnj is dual licensed under LGPL and MPL.\n");
    writeFileSync(join(base, "os-release"), 'ID=derivlinux\nID_LIKE="fedora"\nPRETTY_NAME="Deriv Linux 44"\n');
    const sh = (name: string, body: string) => {
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    sh("ldconfig", `printf '2 libs found in cache\\n\\tlibamalgative-multilib-fixture.so.0 (libc6) => %s\\n\\tlibamalgative-multilib-fixture.so.0 (libc6,x86-64) => %s\\n' '${sys32}/libamalgative-multilib-fixture.so.0' '${sys64}/libamalgative-multilib-fixture.so.0'`);
    sh(
      "rpm",
      [
        `case "$1 $2" in`,
        `  "-qf --qf") case "$4" in`,
        `      '${sys32}/libamalgative-multilib-fixture.so.0') printf 'hyphen\\t2.8.8-27.fc44\\ti686\\tGPL-2.0-or-later OR LGPL-2.1-or-later OR MPL-1.1\\thyphen-2.8.8-27.fc44.src.rpm\\tFedora Project\\n' ;;`,
        `      '${sys64}/libamalgative-multilib-fixture.so.0') printf 'hyphen\\t2.8.8-27.fc44\\tx86_64\\tGPL-2.0-or-later OR LGPL-2.1-or-later OR MPL-1.1\\thyphen-2.8.8-27.fc44.src.rpm\\tFedora Project\\n' ;;`,
        `      *) echo "file $4 is not owned by any package"; exit 1 ;;`,
        `    esac ;;`,
        `  "-qL hyphen") ;;`,
        `  "-qd hyphen") printf '%s\\n' '${doc}/README' ;;`,
        `  "-qa --qf") printf 'hyphen\\thyphen-2.8.8-27.fc44.src.rpm\\n' ;;`,
        `  *) echo "fake rpm: $*" >&2; exit 2 ;;`,
        `esac`,
      ].join("\n"),
    );
    const tool = join(REPO, "tools", "appimage-licences.mjs");
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, APPIMAGE_OS_RELEASE: join(base, "os-release") };
    const r = spawnSync(process.execPath, [tool, appDir], { encoding: "utf8", env });
    run({ status: r.status, out: `${r.stdout}${r.stderr}`, index: () => readFileSync(join(appDir, LICENCE_DIR, "INDEX.tsv"), "utf8").trim().split("\n") });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const posixOnly = process.platform === "win32" ? "fake package managers are POSIX sh scripts; the AppImage is built on Linux only" : false;

test("⛔ the CLI on a multilib host: INDEX.tsv names the 64-bit package and path, though ldconfig lists the i686 copy first", { skip: posixOnly }, () => {
  fakeRpmHost(({ status, out, index }) => {
    assert.equal(status, 0, out);
    const row = index().find((l) => l.startsWith("usr/lib/libamalgative-multilib-fixture.so.0\t"));
    assert.ok(row, index().join("\n"));
    const cols = row.split("\t");
    assert.equal(cols[3], "x86_64", `the arch column: ${row}`);
    assert.match(cols[7]!, /[/\\]sys64[/\\]libamalgative-multilib-fixture\.so\.0$/, `copied from: ${row}`);
  });
});

test("⛔ the CLI hands collect the committed docFallback whole — keyed by package origin, so a Fedora derivative's Fedora hyphen passes", { skip: posixOnly }, () => {
  // Reverted to `config.docFallback?.[m.distro.id]`, the host's ID (`derivlinux`) finds no entry and the
  // README-only hyphen fails the build — the unreachable entry found on a Fedora derivative on 2026-10-18.
  fakeRpmHost(({ status, out }) => {
    assert.doesNotMatch(out, /installs no licence file/, out);
    assert.equal(status, 0, out);
    assert.match(out, /1 bundled files → 1 attributed to 1 packages installed on Deriv Linux 44/);
  });
});

test("⛔ collect: every file attributed to its package, each package once with its licence files", () => {
  const io = fakeIo();
  const r = collect(io.files, io);
  assert.deepEqual(r.problems, []);
  assert.equal(r.rows.length, 4);
  assert.deepEqual([...r.packages.keys()].sort(), ["glib2", "libsoup3", "webkit2gtk4.1"]);
  assert.deepEqual(r.packages.get("glib2").objects, ["usr/lib/libgio-2.0.so", "usr/lib/libglib-2.0.so.0"], "two libraries, one package");
});

test("⛔ FAILS on a library with no system copy, no owning package, or no licence file", () => {
  const nopath = fakeIo({ paths: { "usr/lib/libmystery.so.1": null } });
  const a = collect(nopath.files, nopath);
  assert.equal(a.problems.length, 1);
  assert.match(a.problems[0], /^usr\/lib\/libmystery\.so\.1: no copy of it on this system/);

  const unowned = fakeIo({ paths: { "usr/lib/libhand.so.1": "/usr/local/lib/libhand.so.1" } });
  const b = collect(unowned.files, unowned);
  assert.equal(b.problems.length, 1);
  assert.match(b.problems[0], /libhand\.so\.1: \/usr\/local\/lib\/libhand\.so\.1 is owned by no distribution package/);

  const unlicensed = fakeIo({ licences: { libsoup3: { files: [], how: "none" } } });
  const c = collect(unlicensed.files, unlicensed);
  assert.equal(c.problems.length, 1);
  assert.match(c.problems[0], /package libsoup3 1\.0-1 has no licence file/);
});

test("⚠ a README-only package is refused unless docFallback names it — and a docFallback nothing needs is refused too", () => {
  const io = fakeIo({ licences: { libsoup3: { files: ["/usr/share/doc/libsoup3/README"], how: "doc-fallback" } } });
  assert.match(collect(io.files, io).problems[0], /libsoup3 \(Fedora Project\) installs no licence file — only \/usr\/share\/doc\/libsoup3\/README/);
  const allowed = collect(io.files, io, { docFallback: { "Fedora Project": { libsoup3: "its README states LGPL" } } });
  assert.deepEqual(allowed.problems, []);
  // ...and its WHERE-FROM note, which ships in the AppImage, says so in the family's one spelling.
  const written: Record<string, string> = {};
  writeInto("/A", allowed, { product: "P", version: "1", holder: "H", contact: "c@x", distro: { id: "fedora", pretty: "F" } }, { mkdir: () => {}, copy: () => {}, write: (p: string, t: string) => void (written[p] = t) });
  assert.equal(written[`/A/${LICENCE_DIR}/libsoup3/WHERE-FROM.txt`], "This package installs no license file; these are its own documentation files carrying its license statement.\n");
  const clean = fakeIo();
  const stale = collect(clean.files, clean, { docFallback: { "Fedora Project": { hyphen: "reason" } } });
  assert.deepEqual(stale.problems, ["docFallback names hyphen (Fedora Project), which no bundled object needs — remove it"]);
});

test("⛔ the committed docFallback is keyed by package ORIGIN — its Fedora hyphen entry reaches a Fedora-built hyphen", () => {
  const config = JSON.parse(readFileSync(join(REPO, "tools/appimage-licences.config.json"), "utf8"));
  assert.deepEqual(Object.keys(config.docFallback), ["Fedora Project"], "an os-release ID (`fedora`) here is unreachable from a derivative and matches no package");
  const io = fakeIo({
    paths: { "usr/lib/libhyphen.so.0": "/usr/lib64/libhyphen.so.0.3.0" },
    owners: { "/usr/lib64/libhyphen.so.0.3.0": pkg("hyphen") },
    licences: { hyphen: { files: ["/usr/share/doc/hyphen/README"], how: "doc-fallback" } },
  });
  assert.deepEqual(collect(io.files, io, { docFallback: config.docFallback }).problems, []);
});

test("⛔ docFallback belongs to the PACKAGE's origin, not the host: a derivative reaches Fedora's entry, a COPR build of the same name does not", () => {
  const fallback = { "Fedora Project": { libsoup3: "Fedora's libsoup3 README states LGPL" } };
  // No host appears anywhere in `collect` — so a Fedora derivative (ID=derivlinux) reaches the Fedora entry by construction.
  const fedoraBuilt = fakeIo({ licences: { libsoup3: { files: ["/usr/share/doc/libsoup3/README"], how: "doc-fallback" } } });
  assert.deepEqual(collect(fedoraBuilt.files, fedoraBuilt, { docFallback: fallback }).problems, []);
  // The same package NAME from a COPR is another party's build: Fedora's reason does not cover it.
  const copr = fakeIo({
    owners: { "/usr/lib64/libsoup-3.0.so.0.7.0": pkg("libsoup3", { origin: "Fedora Copr - user ublue-os" }) },
    licences: { libsoup3: { files: ["/usr/share/doc/libsoup3/README"], how: "doc-fallback" } },
  });
  const c = collect(copr.files, copr, { docFallback: fallback });
  assert.equal(c.problems.length, 2, c.problems.join("\n"));
  assert.match(c.problems[0], /libsoup3 \(Fedora Copr - user ublue-os\) installs no licence file/);
  assert.equal(c.problems[1], "docFallback names libsoup3 (Fedora Project), which no bundled object needs — remove it", "Fedora packages ARE bundled here, so Fedora's entry is checked — and nothing of Fedora's needs it");
  // An AppImage of Ubuntu's packages: Fedora's entries are out of scope, not stale.
  const ubuntu = fakeIo({ owners: { "/usr/lib64/libglib-2.0.so.0.8800.3": pkg("glib2", { origin: "Ubuntu" }), "/usr/lib64/libgio-2.0.so.0.8800.3": pkg("glib2", { origin: "Ubuntu" }), "/usr/lib64/libsoup-3.0.so.0.7.0": pkg("libsoup3", { origin: "Ubuntu" }), "/usr/libexec/webkit2gtk-4.1/WebKitWebProcess": pkg("webkit2gtk4.1", { origin: "Ubuntu" }) } });
  assert.deepEqual(collect(ubuntu.files, ubuntu, { docFallback: { "Fedora Project": { hyphen: "reason" } } }).problems, []);
  // annotate runs BEFORE docFallback is consulted (dpkg learns origins there).
  const late = fakeIo({ owners: { "/usr/lib64/libsoup-3.0.so.0.7.0": pkg("libsoup3", { origin: null }) }, licences: { libsoup3: { files: ["/usr/share/doc/libsoup3/README"], how: "doc-fallback" } } });
  const annotated = collect(late.files, { ...late, annotate: (m: Map<string, { pkg: Pkg }>) => void (m.get("libsoup3")!.pkg.origin = "Fedora Project") }, { docFallback: fallback });
  assert.deepEqual(annotated.problems, []);
});

test("⛔ written into a fake AppDir: licence files per package, the index, the offer with the EULA's contact", () => {
  const dir = mkdtempSync(join(REPO, "node_modules", ".bundled-licences-"));
  try {
    const sys = join(dir, "sys");
    mkdirSync(sys);
    const files: Record<string, string> = {};
    for (const [name, text] of [["glib2-LGPL", "GNU LESSER GENERAL PUBLIC LICENSE 2.1"], ["soup-COPYING", "soup copying"], ["wk-COPYING", "webkit copying"], ["wk-LICENSE", "webkit bsd"]]) {
      writeFileSync(join(sys, name), text);
      files[name] = join(sys, name);
    }
    // A second file with the SAME name (a package's own + another directory's) must not overwrite the first.
    mkdirSync(join(sys, "other"));
    writeFileSync(join(sys, "other", "wk-COPYING"), "webkit third-party copying");
    files["other/wk-COPYING"] = join(sys, "other", "wk-COPYING");
    const io = fakeIo({
      licences: {
        glib2: { files: [files["glib2-LGPL"]], how: "own" },
        libsoup3: { files: [files["soup-COPYING"]], how: "the libsoup3-common package" },
        "webkit2gtk4.1": { files: [files["wk-COPYING"], files["wk-LICENSE"], files["other/wk-COPYING"]], how: "own" },
      },
    });
    const r = collect(io.files, io);
    const appDir = join(dir, "App.AppDir");
    mkdirSync(appDir);
    const meta = { product: "Amalgative Sequence", version: "0.6.4", holder: "Amalgative LLC", contact: "support@amalgative.com", distro: { id: "fedora", pretty: "Fedora Linux 44" } };
    const { copied } = writeInto(appDir, r, meta, { mkdir: (p: string) => mkdirSync(p, { recursive: true }), copy: (a: string, b: string) => copyFileSync(a, b), write: (p: string, t: string) => writeFileSync(p, t) });
    assert.equal(copied, 5);
    const root = join(appDir, LICENCE_DIR);
    assert.deepEqual(readdirSync(root).sort(), ["INDEX.tsv", "README.txt", "SOURCE-OFFER.txt", "glib2", "libsoup3", "webkit2gtk4.1"]);
    assert.equal(readFileSync(join(root, "glib2", "glib2-LGPL"), "utf8"), "GNU LESSER GENERAL PUBLIC LICENSE 2.1");
    assert.deepEqual(readdirSync(join(root, "webkit2gtk4.1")).sort(), ["wk-COPYING", "wk-COPYING.2", "wk-LICENSE"]);
    assert.equal(readFileSync(join(root, "webkit2gtk4.1", "wk-COPYING.2"), "utf8"), "webkit third-party copying");
    assert.match(readFileSync(join(root, "libsoup3", "WHERE-FROM.txt"), "utf8"), /from the libsoup3-common package/, "a sibling's licence says so");
    assert.ok(!existsSync(join(root, "glib2", "WHERE-FROM.txt")), "a package's own licence needs no note");
    // What a person opening the AppImage reads is spelled one way family-wide: "License" (decided 2026-10-13).
    const shipped = ["README.txt", "SOURCE-OFFER.txt", "INDEX.tsv", "libsoup3/WHERE-FROM.txt"].map((f) => readFileSync(join(root, f), "utf8"));
    assert.match(shipped[0]!, /^Licenses of the system libraries bundled in this AppImage\./);
    assert.match(shipped[2]!, /^object\tpackage\tversion\tarch\tlicense\t/);
    assert.match(shipped[3]!, /installs no license file of its own/);
    assert.deepEqual(shipped.filter((t) => /licence/i.test(t)), [], "a shipped AppImage file says 'licence'");

    const index = readFileSync(join(root, "INDEX.tsv"), "utf8").trim().split("\n");
    assert.equal(index.length, 5, "header + one line per bundled file");
    assert.ok(index.includes("usr/lib/libgio-2.0.so\tglib2\t1.0-1\tx86_64\tLGPL-2.1-or-later\tglib2\t1.0-1\t/usr/lib64/libgio-2.0.so.0.8800.3"));

    const offer = readFileSync(join(root, "SOURCE-OFFER.txt"), "utf8");
    assert.match(offer, /^Amalgative Sequence 0\.6\.4 — Linux AppImage\nSOURCE CODE FOR THE BUNDLED LIBRARIES\n/);
    assert.match(offer, /for at least three years[\s\S]*Amalgative LLC[\s\S]*Write to: support@amalgative\.com/);
    assert.match(offer, /Packages \(3\):/);
    assert.match(offer, /webkit2gtk4\.1 1\.0-1 \(x86_64\) — LGPL-2\.0-or-later AND BSD-3-Clause/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* -- the source offer: the distribution's archive FIRST, the written offer as the fallback ----------- */
/**
 * ⛔ Decided 2026-10-07: point to the distributions' sources. The PRIMARY route to each bundled package's source is
 * the distribution's own archive, for the exact source package and version, derived from the package
 * manager at build time; the three-year written offer stays, worded as the FALLBACK. These drive it
 * end to end — a fake `rpm` and a fake `dpkg`, through the adapters, `collect`, the offer and the index.
 */

const META = { product: "Amalgative Sequence", version: "0.6.4", holder: "Amalgative LLC", contact: "support@amalgative.com" };

/** The package block for `name` in an offer: its line and the indented lines under it. */
const block = (offer: string, name: string) => {
  const lines = offer.split("\n");
  const at = lines.findIndex((l) => l.startsWith(`${name} `));
  assert.ok(at >= 0, `${name} is not in the offer`);
  const out = [lines[at]];
  for (const l of lines.slice(at + 1)) {
    if (!l.startsWith("    ")) break;
    out.push(l);
  }
  return out.join("\n");
};

test("⛔ the offer: the distribution's archive is the PRIMARY route, the written offer the FALLBACK — in that order, and saying so", () => {
  const packages = new Map([["glib2", { pkg: pkg("glib2", { version: "2.88.3-1.fc44", sourceRpm: "glib2-2.88.3-1.fc44.src.rpm", sourceVersion: "2.88.3-1.fc44" }) }]]);
  const offer = sourceOffer({ ...META, distro: { id: "fedora", pretty: "Fedora Linux 44" }, packages });
  const primary = offer.indexOf("1. FROM EACH PACKAGE'S PUBLISHER (the primary route)");
  const fallback = offer.indexOf("2. WRITTEN OFFER (the fallback, if you cannot obtain it there)");
  const list = offer.indexOf("Packages (1):");
  assert.ok(primary > 0 && fallback > primary && list > fallback, `primary ${primary}, fallback ${fallback}, list ${list}`);
  assert.match(offer.slice(primary, fallback), /\n\nEach package listed below names the party that publishes its complete corresponding source\ncode, the exact source package and version it was built from, where that source is published,\nand the command that downloads it\. A package for which no address is given is covered by the\nwritten offer below\.\n\n$/);
  assert.match(offer.slice(fallback, list), /^2\. WRITTEN OFFER[^\n]*\n\nIf a publisher's copy is not available to you, or none is named, then for at least three years\nfrom the date you received this AppImage, Amalgative LLC will give anyone who asks a complete\nmachine-readable copy[\s\S]*Write to: support@amalgative\.com\n/);
  assert.match(block(offer, "glib2"), /^glib2 2\.88\.3-1\.fc44 \(x86_64\) — LGPL-2\.1-or-later\n    source: source RPM glib2-2\.88\.3-1\.fc44\.src\.rpm, published by Fedora\n/, "the publisher is named on the package's own line");
});

test("⛔ the host is never named as the publisher: on a Fedora derivative the heading names no party, Fedora's packages say Fedora", () => {
  // Redline's port printed "1. FROM DerivLinux ITSELF … published by DerivLinux" over kojipkgs.fedoraproject.org urls.
  const packages = new Map([["glib2", { pkg: pkg("glib2", { version: "2.88.3-1.fc44", sourceRpm: "glib2-2.88.3-1.fc44.src.rpm", sourceVersion: "2.88.3-1.fc44" }) }]]);
  const offer = sourceOffer({ ...META, distro: { id: "derivlinux", like: "fedora", pretty: "DerivLinux" }, packages });
  const list = offer.indexOf("Packages (1):");
  assert.deepEqual(offer.slice(0, list).match(/DerivLinux/g), ["DerivLinux"], "the host appears ONCE above the list — as the system that built it");
  assert.match(offer, /copied from the packages installed\non the system that built it \(DerivLinux\)\./);
  assert.doesNotMatch(offer, /ITSELF|published by DerivLinux/);
  assert.match(block(offer, "glib2"), /, published by Fedora\n {12}https:\/\/kojipkgs\.fedoraproject\.org\/packages\/glib2\/2\.88\.3\/1\.fc44\/src\//, "a derivative's Fedora-built package keeps Fedora's urls — it got NONE when this keyed on ID");
});

test("⛔ Fedora, from a fake rpm: each package names its source RPM, Koji's copy of it, its dist-git and the download command", () => {
  const run = (cmd: string, args: string[]) => {
    assert.equal(cmd, "rpm");
    if (args[0] === "-qf") assert.equal(args[2], "%{NAME}\\t%{VERSION}-%{RELEASE}\\t%{ARCH}\\t%{LICENSE}\\t%{SOURCERPM}\\t%{VENDOR}\\n", "the fake answers the query the adapter asks — six columns");
    if (args[0] === "-qf" && args[3] === "/usr/lib64/libcairo-gobject.so.2.11804.4") return "cairo-gobject\t1.18.4-6.fc44\tx86_64\tLGPL-2.1-only OR MPL-1.1\tcairo-1.18.4-6.fc44.src.rpm\tFedora Project\n";
    if (args[0] === "-qf" && args[3] === "/usr/lib64/libglib-2.0.so.0.8800.3") return "glib2\t2.88.3-1.fc44\tx86_64\tLGPL-2.1-or-later\tglib2-2.88.3-1.fc44.src.rpm\tFedora Project\n";
    // ⛔ Third parties on a Fedora(-like) host — Redline's host has 233 such packages. None is Fedora's to point at.
    if (args[0] === "-qf" && args[3] === "/usr/lib64/libavcodec.so.61.19.101") return "libavcodec-freeworld\t7.1.1-3.fc44\tx86_64\tLGPL-2.1-or-later\tffmpeg-7.1.1-3.fc44.src.rpm\tRPM Fusion\n";
    if (args[0] === "-qf" && args[3] === "/usr/lib64/libfoo-copr.so.1.0.0") return "libfoo\t1.0-1.fc44\tx86_64\tMIT\tlibfoo-1.0-1.fc44.src.rpm\tFedora Copr - user ublue-os\n";
    if (args[0] === "-qf" && args[3] === "/usr/lib64/libnovendor.so.2") return "libnovendor\t2-1\tx86_64\tMIT\tlibnovendor-2-1.src.rpm\t(none)\n";
    if (args[0] === "-qL") return `/usr/share/licenses/${args[1]}/COPYING\n`;
    throw new Error(`unexpected rpm ${args.join(" ")}`);
  };
  const a = rpmAdapter(run);
  const paths: Record<string, string> = {
    "usr/lib/libcairo-gobject.so.2": "/usr/lib64/libcairo-gobject.so.2.11804.4",
    "usr/lib/libglib-2.0.so.0": "/usr/lib64/libglib-2.0.so.0.8800.3",
    "usr/lib/libavcodec.so.61": "/usr/lib64/libavcodec.so.61.19.101",
    "usr/lib/libfoo.so.1": "/usr/lib64/libfoo-copr.so.1.0.0",
    "usr/lib/libnovendor.so.2": "/usr/lib64/libnovendor.so.2",
  };
  const r = collect(Object.keys(paths), { resolve: (rel: string) => paths[rel], owner: (p: string) => a.owner(p), licences: (p: { name: string }) => a.licences(p) });
  assert.deepEqual(r.problems, []);
  assert.equal(r.packages.get("libnovendor").pkg.origin, null, "rpm's `(none)` is no vendor, not a vendor called (none)");
  // The host does not decide: pure Fedora and a derivative give the SAME offer below the heading.
  const offer = sourceOffer({ ...META, distro: { id: "fedora", pretty: "Fedora Linux 44" }, packages: r.packages });
  const derived = sourceOffer({ ...META, distro: { id: "derivlinux", like: "fedora", pretty: "DerivLinux" }, packages: r.packages });
  assert.equal(derived.slice(derived.indexOf("Packages (5):")), offer.slice(offer.indexOf("Packages (5):")), "ID=derivlinux and ID=fedora list the same urls");
  assert.equal(
    block(offer, "libavcodec-freeworld"),
    "libavcodec-freeworld 7.1.1-3.fc44 (x86_64) — LGPL-2.1-or-later\n    source: source RPM ffmpeg-7.1.1-3.fc44.src.rpm — from RPM Fusion; no address is given for it here (see 2. WRITTEN OFFER)",
    "an RPM Fusion package gets no src.fedoraproject.org url — it would 404",
  );
  assert.equal(block(offer, "libfoo"), "libfoo 1.0-1.fc44 (x86_64) — MIT\n    source: source RPM libfoo-1.0-1.fc44.src.rpm — from Fedora Copr - user ublue-os; no address is given for it here (see 2. WRITTEN OFFER)", "a COPR is not Fedora");
  assert.equal(block(offer, "libnovendor"), "libnovendor 2-1 (x86_64) — MIT\n    source: source RPM libnovendor-2-1.src.rpm — its package names no vendor; no address is given for it here (see 2. WRITTEN OFFER)");
  assert.equal(offer.match(/fedoraproject\.org/g)?.length, 4, "two Fedora packages, two urls each — and none for the other three");
  assert.equal(
    block(offer, "cairo-gobject"),
    [
      "cairo-gobject 1.18.4-6.fc44 (x86_64) — LGPL-2.1-only OR MPL-1.1",
      "    source: source RPM cairo-1.18.4-6.fc44.src.rpm, published by Fedora",
      "            https://kojipkgs.fedoraproject.org/packages/cairo/1.18.4/6.fc44/src/cairo-1.18.4-6.fc44.src.rpm",
      "            https://src.fedoraproject.org/rpms/cairo",
      "            dnf download --source cairo-1.18.4-6.fc44",
    ].join("\n"),
    "a subpackage points at the SOURCE RPM it was built from, not at its own name",
  );
  assert.match(block(offer, "glib2"), /kojipkgs\.fedoraproject\.org\/packages\/glib2\/2\.88\.3\/1\.fc44\/src\/glib2-2\.88\.3-1\.fc44\.src\.rpm/);
  const index = indexText(r.rows).split("\n");
  assert.ok(index.includes("usr/lib/libcairo-gobject.so.2\tcairo-gobject\t1.18.4-6.fc44\tx86_64\tLGPL-2.1-only OR MPL-1.1\tcairo\t1.18.4-6.fc44\t/usr/lib64/libcairo-gobject.so.2.11804.4"), "INDEX.tsv records the source package and its version");
});

/** `apt-cache policy` with no names, in the real shape (ubuntu:22.04, 2026-10-18), plus a PPA and a Debian index. */
const POLICY = [
  "Package files:",
  " 100 /var/lib/dpkg/status",
  "     release a=now",
  " 500 http://security.ubuntu.com/ubuntu jammy-security/main amd64 Packages",
  "     release v=22.04,o=Ubuntu,a=jammy-security,n=jammy,l=Ubuntu,c=main,b=amd64",
  "     origin security.ubuntu.com",
  " 500 http://archive.ubuntu.com/ubuntu jammy-updates/universe amd64 Packages",
  "     release v=22.04,o=Ubuntu,a=jammy-updates,n=jammy,l=Ubuntu,c=universe,b=amd64",
  "     origin archive.ubuntu.com",
  " 500 http://archive.ubuntu.com/ubuntu jammy-updates/main amd64 Packages",
  "     release v=22.04,o=Ubuntu,a=jammy-updates,n=jammy,l=Ubuntu,c=main,b=amd64",
  "     origin archive.ubuntu.com",
  " 500 http://archive.ubuntu.com/ubuntu jammy/universe amd64 Packages",
  "     release v=22.04,o=Ubuntu,a=jammy,n=jammy,l=Ubuntu,c=universe,b=amd64",
  "     origin archive.ubuntu.com",
  " 500 http://archive.ubuntu.com/ubuntu jammy/main amd64 Packages",
  "     release v=22.04,o=Ubuntu,a=jammy,n=jammy,l=Ubuntu,c=main,b=amd64",
  "     origin archive.ubuntu.com",
  " 500 https://ppa.launchpadcontent.net/someone/webkit/ubuntu jammy/main amd64 Packages",
  "     release v=22.04,o=LP-PPA-someone-webkit,a=jammy,n=jammy,l=WebKit PPA,c=main,b=amd64",
  "     origin ppa.launchpadcontent.net",
  " 500 http://deb.debian.org/debian bookworm/main amd64 Packages",
  "     release v=12.7,o=Debian,a=stable,n=bookworm,l=Debian,c=main,b=amd64",
  "     origin deb.debian.org",
  "Pinned packages:",
].join("\n") + "\n";

test("⛔ Ubuntu, from a fake dpkg: the source package on Launchpad, its .dsc in the pool for a package in main, and apt-get source", () => {
  const db: Record<string, { pkg: string; q: string }> = {
    "/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4": { pkg: "libglib2.0-0:amd64", q: "2.72.4-0ubuntu2.6\tamd64\tglib2.0\t2.72.4-0ubuntu2.6\tlibs" },
    "/usr/lib/x86_64-linux-gnu/libzstd.so.1.4.8": { pkg: "libzstd1:amd64", q: "1.4.8+dfsg-3build1\tamd64\tlibzstd\t1.4.8+dfsg-3build1\tlibs" },
    "/usr/lib/x86_64-linux-gnu/libnss3.so": { pkg: "libnss3:amd64", q: "2:3.98-0ubuntu0.22.04.2\tamd64\tnss\t2:3.98-0ubuntu0.22.04.2\tlibs" },
    // ⛔ dpkg says plain `libs` for a UNIVERSE package — measured on ubuntu:22.04, 2026-10-18 (libsoup-3.0-0).
    // The component is only in the archive, which `apt-cache policy` + `madison` read.
    "/usr/lib/x86_64-linux-gnu/libayatana-appindicator3.so.1.0.0": { pkg: "libayatana-appindicator3-1:amd64", q: "0.5.90-7ubuntu2\tamd64\tlibayatana-appindicator\t0.5.90-7ubuntu2\tlibs" },
    "/usr/lib/x86_64-linux-gnu/libsoup-3.0.so.0.0.7": { pkg: "libsoup-3.0-0:amd64", q: "3.0.7-0ubuntu1\tamd64\tlibsoup3\t3.0.7-0ubuntu1\tlibs" },
    // installed at a version no index carries (an older one is in main): nothing says who built THIS one
    "/usr/lib/x86_64-linux-gnu/libpinned.so.2": { pkg: "libpinned2:amd64", q: "2.1-1local1\tamd64\tpinned\t2.1-1local1\tlibs" },
    // from a PPA: Launchpad hosts it, but it is NOT Ubuntu's source package — no Ubuntu url for it
    "/usr/lib/x86_64-linux-gnu/libwpe-1.0.so.1": { pkg: "libwpe-1.0-1:amd64", q: "1.14.0-1ppa1\tamd64\tlibwpe\t1.14.0-1ppa1\tlibs" },
  };
  // The real output's shape: padded versions, one line per index.
  const madison =
    [
      "libglib2.0-0 | 2.72.4-0ubuntu2.6 | http://archive.ubuntu.com/ubuntu jammy-updates/main amd64 Packages",
      "libglib2.0-0 | 2.72.4-0ubuntu2.6 | http://security.ubuntu.com/ubuntu jammy-security/main amd64 Packages",
      "libglib2.0-0 | 2.72.0-1 | http://archive.ubuntu.com/ubuntu jammy/main amd64 Packages",
      "  libzstd1 | 1.4.8+dfsg-3build1 | http://archive.ubuntu.com/ubuntu jammy/main amd64 Packages",
      "   libnss3 | 2:3.98-0ubuntu0.22.04.2 | http://archive.ubuntu.com/ubuntu jammy-updates/main amd64 Packages",
      "libayatana-appindicator3-1 | 0.5.90-7ubuntu2 | http://archive.ubuntu.com/ubuntu jammy/universe amd64 Packages",
      "libsoup-3.0-0 | 3.0.7-0ubuntu1 | http://archive.ubuntu.com/ubuntu jammy-updates/universe amd64 Packages",
      "libsoup-3.0-0 |    3.0.5-1 | http://archive.ubuntu.com/ubuntu jammy/universe amd64 Packages",
      "libpinned2 |      2.0-1 | http://archive.ubuntu.com/ubuntu jammy/main amd64 Packages",
      "libwpe-1.0-1 | 1.14.0-1ppa1 | https://ppa.launchpadcontent.net/someone/webkit/ubuntu jammy/main amd64 Packages",
      "libwpe-1.0-1 | 1.12.0-1 | http://archive.ubuntu.com/ubuntu jammy/main amd64 Packages",
    ].join("\n") + "\n";
  const aptCalls: string[][] = [];
  const run = (cmd: string, args: string[]): string => {
    if (cmd === "apt-cache") {
      aptCalls.push(args);
      if (args[0] === "madison") return madison;
      if (args[0] === "policy" && args.length === 1) return POLICY;
    }
    if (cmd === "dpkg" && db[args[1]]) return `${db[args[1]].pkg}: ${args[1]}\n`;
    if (cmd === "dpkg-query") {
      assert.equal(args[1], "-f=${Version}\\t${Architecture}\\t${source:Package}\\t${source:Version}\\t${Section}");
      const hit = Object.values(db).find((d) => d.pkg === args[2]);
      if (hit) return hit.q;
    }
    throw new Error(`unexpected ${cmd} ${args.join(" ")}`);
  };
  const a = dpkgAdapter(run, () => true);
  const rels = Object.fromEntries(Object.keys(db).map((p) => [`usr/lib/${p.slice(p.lastIndexOf("/") + 1)}`, p]));
  const io = (ad: ReturnType<typeof dpkgAdapter>) => ({ resolve: (rel: string) => rels[rel], owner: (p: string) => ad.owner(p), licences: (p: { name: string }) => ad.licences(p), annotate: (m: unknown) => ad.annotate(m) });
  const r = collect(Object.keys(rels), io(a));
  assert.deepEqual(r.problems, []);
  assert.deepEqual(aptCalls.map((c) => c[0]).sort(), ["madison", "policy"], "ONE madison and ONE policy — per package it is ~1.4 s each");
  assert.deepEqual(aptCalls.find((c) => c[0] === "madison"), ["madison", ...r.packages.keys()]);
  const offer = sourceOffer({ ...META, distro: { id: "ubuntu", pretty: "Ubuntu 22.04.5 LTS" }, packages: r.packages });
  assert.match(offer, /1\. FROM EACH PACKAGE'S PUBLISHER \(the primary route\)/);
  assert.equal(
    block(offer, "libglib2.0-0"),
    [
      "libglib2.0-0 2.72.4-0ubuntu2.6 (amd64)",
      "    source: source package glib2.0 2.72.4-0ubuntu2.6, published by Ubuntu",
      "            https://launchpad.net/ubuntu/+source/glib2.0/2.72.4-0ubuntu2.6",
      "            http://archive.ubuntu.com/ubuntu/pool/main/g/glib2.0/glib2.0_2.72.4-0ubuntu2.6.dsc",
      "            apt-get source glib2.0=2.72.4-0ubuntu2.6",
    ].join("\n"),
  );
  assert.match(block(offer, "libzstd1"), /\n {12}http:\/\/archive\.ubuntu\.com\/ubuntu\/pool\/main\/libz\/libzstd\/libzstd_1\.4\.8\+dfsg-3build1\.dsc\n/, "a lib… source lives under pool/main/lib<letter>/");
  const nss = block(offer, "libnss3");
  assert.match(nss, /https:\/\/launchpad\.net\/ubuntu\/\+source\/nss\/2:3\.98-0ubuntu0\.22\.04\.2\n/, "Launchpad names the version WITH its epoch");
  assert.match(nss, /pool\/main\/n\/nss\/nss_3\.98-0ubuntu0\.22\.04\.2\.dsc\n/, "a pool file name carries no epoch");
  const aya = block(offer, "libayatana-appindicator3-1");
  assert.match(aya, /https:\/\/launchpad\.net\/ubuntu\/\+source\/libayatana-appindicator\/0\.5\.90-7ubuntu2/);
  assert.doesNotMatch(aya, /pool\//, "a binary in universe may come from a source in main — no pool path is guessed");
  assert.match(aya, /apt-get source libayatana-appindicator=0\.5\.90-7ubuntu2$/);
  const soup = block(offer, "libsoup-3.0-0");
  assert.match(soup, /, published by Ubuntu\n {12}https:\/\/launchpad\.net\/ubuntu\/\+source\/libsoup3\/3\.0\.7-0ubuntu1\n/);
  assert.doesNotMatch(soup, /pool\//, "dpkg said `libs`, the archive says universe — the archive decides (pool/main/libs/libsoup3/… was a 404 in the 2026-10-18 rehearsal)");
  // ⛔ Not Ubuntu's, or not known to be: no url at all, the vendor named, the written offer the route.
  assert.equal(
    block(offer, "libwpe-1.0-1"),
    "libwpe-1.0-1 1.14.0-1ppa1 (amd64)\n    source: source package libwpe 1.14.0-1ppa1 — from LP-PPA-someone-webkit; no address is given for it here (see 2. WRITTEN OFFER)",
    "a PPA's package is not Ubuntu's: no launchpad.net/ubuntu url, no pool, no apt-get source",
  );
  assert.equal(
    block(offer, "libpinned2"),
    "libpinned2 2.1-1local1 (amd64)\n    source: source package pinned 2.1-1local1 — its package names no vendor; no address is given for it here (see 2. WRITTEN OFFER)",
    "an older version in Ubuntu's main says nothing about who built the installed one",
  );
  // No apt index at all: nothing is known to be Ubuntu's, so NOTHING gets an Ubuntu url.
  const bare = dpkgAdapter((cmd: string, args: string[]) => {
    if (cmd === "apt-cache") throw new Error("no lists");
    return run(cmd, args);
  }, () => true);
  const offer2 = sourceOffer({ ...META, distro: { id: "ubuntu", pretty: "Ubuntu 22.04.5 LTS" }, packages: collect(Object.keys(rels), io(bare)).packages });
  assert.doesNotMatch(offer2, /https?:\/\//);
  assert.equal(offer2.match(/its package names no vendor; no address is given/g)?.length, Object.keys(db).length);
  const index = indexText(r.rows).split("\n");
  assert.ok(index.includes("usr/lib/libnss3.so\tlibnss3\t2:3.98-0ubuntu0.22.04.2\tamd64\t(see the package's copyright file)\tnss\t2:3.98-0ubuntu0.22.04.2\t/usr/lib/x86_64-linux-gnu/libnss3.so"), "INDEX.tsv records the source package and its version");
  assert.equal(indexText([]), "object\tpackage\tversion\tarch\tlicense\tsource package\tsource version\tcopied from\n");
});

test("⛔ apt's origin: policy's Release `o=`/`c=` per index, madison's indexes per installed version — binary indexes only, versions trimmed", () => {
  const rel = releaseOrigins(POLICY);
  assert.deepEqual(rel.get("http://archive.ubuntu.com/ubuntu jammy-updates/universe amd64 Packages"), { origin: "Ubuntu", component: "universe" });
  assert.deepEqual(rel.get("https://ppa.launchpadcontent.net/someone/webkit/ubuntu jammy/main amd64 Packages"), { origin: "LP-PPA-someone-webkit", component: "main" });
  assert.deepEqual(rel.get("http://deb.debian.org/debian bookworm/main amd64 Packages"), { origin: "Debian", component: "main" });
  assert.equal(rel.has("/var/lib/dpkg/status"), false, "the status file is not an index");
  assert.equal(rel.size, 7);
  // ⚠ The ORIGIN, not the mirror: CI's runner reads azure.archive.ubuntu.com.
  const azure = releaseOrigins(" 500 http://azure.archive.ubuntu.com/ubuntu jammy/main amd64 Packages\n     release v=22.04,o=Ubuntu,a=jammy,n=jammy,l=Ubuntu,c=main,b=amd64\n");
  assert.deepEqual(azure.get("http://azure.archive.ubuntu.com/ubuntu jammy/main amd64 Packages"), { origin: "Ubuntu", component: "main" });

  const m = archiveOrigins(
    [
      "libsoup-3.0-0 |    3.0.5-1 | http://archive.ubuntu.com/ubuntu jammy/universe amd64 Packages",
      "libgtk-3-0 | 3.24.33-1ubuntu2.2 | http://archive.ubuntu.com/ubuntu jammy-updates/main amd64 Packages",
      "libgtk-3-0 | 3.24.33-1ubuntu2.2 | http://security.ubuntu.com/ubuntu jammy-security/main amd64 Packages",
      "  libxy1 | 1.0-1 | http://deb.debian.org/debian bookworm/main amd64 Packages",
      "  libxy1 | 1.0-1 | https://ppa.launchpadcontent.net/someone/webkit/ubuntu jammy/main amd64 Packages",
      "  libz9 | 9-1 | http://mirror.example/ubuntu jammy/main amd64 Packages",
      "  gtk+3.0 | 3.24.33-1ubuntu2.2 | http://archive.ubuntu.com/ubuntu jammy-updates/main Sources",
      "N: Unable to locate package nope",
      "",
    ].join("\n"),
    rel,
  );
  assert.deepEqual([...m.keys()].sort(), ["libgtk-3-0\t3.24.33-1ubuntu2.2", "libsoup-3.0-0\t3.0.5-1", "libxy1\t1.0-1", "libz9\t9-1"]);
  assert.deepEqual(m.get("libsoup-3.0-0\t3.0.5-1"), [{ origin: "Ubuntu", component: "universe" }]);
  assert.deepEqual(m.get("libgtk-3-0\t3.24.33-1ubuntu2.2"), [{ origin: "Ubuntu", component: "main" }, { origin: "Ubuntu", component: "main" }]);
  assert.deepEqual(m.get("libz9\t9-1"), [{ origin: null, component: null }], "an index policy did not describe is of unknown origin");

  // annotate: one origin → that origin; two (Debian AND a PPA carry the same version) → neither.
  const ad = (madison: string) => dpkgAdapter((cmd: string, args: string[]) => (cmd === "apt-cache" ? (args[0] === "policy" ? POLICY : madison) : ""), () => true);
  const pk = () => new Map([["libxy1", { pkg: { name: "libxy1", version: "1.0-1", sourceName: "xy", sourceVersion: "1.0-1" } as Record<string, unknown> }]]);
  const two = pk();
  ad("libxy1 | 1.0-1 | http://deb.debian.org/debian bookworm/main amd64 Packages\nlibxy1 | 1.0-1 | https://ppa.launchpadcontent.net/someone/webkit/ubuntu jammy/main amd64 Packages\n").annotate(two);
  assert.deepEqual([two.get("libxy1")!.pkg.origin, two.get("libxy1")!.pkg.component], [null, null]);
  const deb = pk();
  ad("libxy1 | 1.0-1 | http://deb.debian.org/debian bookworm/main amd64 Packages\n").annotate(deb);
  assert.deepEqual([deb.get("libxy1")!.pkg.origin, deb.get("libxy1")!.pkg.component], ["Debian", "main"]);
  const debOffer = sourceOffer({ ...META, distro: { id: "debian", pretty: "Debian GNU/Linux 12" }, packages: deb });
  assert.match(block(debOffer, "libxy1"), /published by Debian\n {12}https:\/\/snapshot\.debian\.org\/package\/xy\/1\.0-1\/\n {12}https:\/\/deb\.debian\.org\/debian\/pool\/main\/x\/xy\/xy_1\.0-1\.dsc\n/);
  // one Ubuntu index in main and one in universe for the same version: Ubuntu's, but no component → no pool guess
  const mixed = pk();
  ad("libxy1 | 1.0-1 | http://archive.ubuntu.com/ubuntu jammy/main amd64 Packages\nlibxy1 | 1.0-1 | http://archive.ubuntu.com/ubuntu jammy/universe amd64 Packages\n").annotate(mixed);
  assert.deepEqual([mixed.get("libxy1")!.pkg.origin, mixed.get("libxy1")!.pkg.component], ["Ubuntu", null]);
  const mixedOffer = block(sourceOffer({ ...META, distro: { id: "ubuntu", pretty: "Ubuntu 22.04.5 LTS" }, packages: mixed }), "libxy1");
  assert.match(mixedOffer, /published by Ubuntu\n {12}https:\/\/launchpad\.net\/ubuntu\/\+source\/xy\/1\.0-1\n {12}apt-get source xy=1\.0-1$/, "Ubuntu's, component unknown: Launchpad, and NO guessed pool/main path");
});

test("⛔ dpkg: owner from `dpkg -S` (trying the usr-merged spelling), licence = /usr/share/doc/<pkg>/copyright", () => {
  const calls: string[] = [];
  const run = (cmd: string, args: string[]) => {
    calls.push(`${cmd} ${args.join(" ")}`);
    if (cmd === "dpkg" && args[1] === "/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4") throw new Error("dpkg-query: no path found");
    if (cmd === "dpkg" && args[1] === "/lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4") return "diversion by x from: y\nlibglib2.0-0:amd64: /lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4\n";
    if (cmd === "dpkg-query") return "2.72.4-0ubuntu2.6\tamd64\tglib2.0\t2.72.4-0ubuntu2.6\tlibs";
    throw new Error("unexpected");
  };
  const a = dpkgAdapter(run, (f: string) => f === "/usr/share/doc/libglib2.0-0/copyright");
  const p = a.owner("/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0.7200.4");
  assert.deepEqual(p, { name: "libglib2.0-0", version: "2.72.4-0ubuntu2.6", arch: "amd64", license: "", sourceName: "glib2.0", sourceVersion: "2.72.4-0ubuntu2.6", section: "libs" });
  assert.ok(calls.some((c) => c.startsWith("dpkg-query") && c.endsWith("libglib2.0-0:amd64")), "the arch-qualified name is queried");
  assert.deepEqual(a.licences(p), { files: ["/usr/share/doc/libglib2.0-0/copyright"], how: "own" });
  assert.deepEqual(a.licences({ ...p, name: "nolicence" }), { files: [], how: "none" });
  assert.equal(dpkgAdapter(() => { throw new Error("not owned"); }, () => true).owner("/opt/x.so"), null);
});

test("⛔ rpm: own %license files, else its docs, else a sibling from the same source RPM, else README (doc-fallback)", () => {
  const db: Record<string, { L: string[]; d: string[] }> = {
    glib2: { L: ["/usr/share/licenses/glib2/LGPL-2.1-or-later.txt"], d: [] },
    libXau: { L: [], d: ["/usr/share/doc/libXau/COPYING", "/usr/share/doc/libXau/README"] },
    "cairo-gobject": { L: [], d: [] },
    cairo: { L: ["/usr/share/licenses/cairo/COPYING", "/usr/share/licenses/cairo/COPYING-LGPL-2.1"], d: [] },
    "cairo-devel": { L: [], d: [] },
    hyphen: { L: [], d: ["/usr/share/doc/hyphen/AUTHORS", "/usr/share/doc/hyphen/README", "/usr/share/doc/hyphen/ChangeLog"] },
  };
  const run = (cmd: string, args: string[]) => {
    if (args[0] === "-qL") return (db[args[1]]?.L ?? ["(contains no files)"]).join("\n") + "\n";
    if (args[0] === "-qd") return db[args[1]].d.join("\n") + "\n";
    if (args[0] === "-qa") return "cairo-devel\tcairo-1.18.4-6.fc44.src.rpm\ncairo\tcairo-1.18.4-6.fc44.src.rpm\ncairo-gobject\tcairo-1.18.4-6.fc44.src.rpm\nglib2\tglib2-2.88.3-1.fc44.src.rpm\n";
    if (args[0] === "-qf") {
      if (args[3] === "/usr/lib64/libcairo-gobject.so.2.11804.4") return "cairo-gobject\t1.18.4-6.fc44\tx86_64\tLGPL-2.1-only OR MPL-1.1\tcairo-1.18.4-6.fc44.src.rpm\tFedora Project\n";
      return "file /x is not owned by any package\n";
    }
    throw new Error(`unexpected ${cmd} ${args}`);
  };
  const a = rpmAdapter(run);
  const cg = a.owner("/usr/lib64/libcairo-gobject.so.2.11804.4");
  assert.deepEqual(cg, { name: "cairo-gobject", version: "1.18.4-6.fc44", arch: "x86_64", license: "LGPL-2.1-only OR MPL-1.1", sourceRpm: "cairo-1.18.4-6.fc44.src.rpm", origin: "Fedora Project", sourceName: "cairo", sourceVersion: "1.18.4-6.fc44" });
  assert.equal(a.owner("/x"), null, "not owned");
  assert.deepEqual(a.licences({ name: "glib2" }), { files: ["/usr/share/licenses/glib2/LGPL-2.1-or-later.txt"], how: "own" });
  assert.deepEqual(a.licences({ name: "libXau" }), { files: ["/usr/share/doc/libXau/COPYING"], how: "own" }, "a COPYING in the docs is the package's own");
  assert.deepEqual(a.licences(cg), { files: ["/usr/share/licenses/cairo/COPYING", "/usr/share/licenses/cairo/COPYING-LGPL-2.1"], how: "the cairo package" }, "the sibling that HAS licence files, not cairo-devel");
  assert.deepEqual(a.licences({ name: "hyphen", sourceRpm: "hyphen-2.8.8-28.fc44.src.rpm" }), { files: ["/usr/share/doc/hyphen/AUTHORS", "/usr/share/doc/hyphen/README"], how: "doc-fallback" });
});

test("⛔ the tauri.mjs hook: only a Linux `build`, only AppImages written during this run", () => {
  const candidates = [
    { path: "/r/src-tauri/target/release/bundle/appimage/App_0.6.4_amd64.AppImage", mtimeMs: 2000 },
    { path: "/r/src-tauri/target/release/bundle/appimage/App_0.6.2_amd64.AppImage", mtimeMs: 500 },
    { path: "/r/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage/App_0.6.4_amd64.AppImage", mtimeMs: 1000 },
    { path: "/r/src-tauri/target/release/bundle/appimage/.licences-work/repacked.AppImage", mtimeMs: 3000 },
  ];
  const fresh = ["/r/src-tauri/target/release/bundle/appimage/App_0.6.4_amd64.AppImage", "/r/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage/App_0.6.4_amd64.AppImage"].sort();
  assert.deepEqual(appImagesToProcess({ platform: "linux", argv: ["build"], candidates, startedMs: 1000 }), fresh);
  assert.deepEqual(appImagesToProcess({ platform: "linux", argv: ["build", "--bundles", "appimage"], candidates, startedMs: 1000 }), fresh);
  assert.deepEqual(appImagesToProcess({ platform: "linux", argv: ["dev"], candidates, startedMs: 1000 }), [], "not dev");
  assert.deepEqual(appImagesToProcess({ platform: "linux", argv: ["signer", "sign", "x"], candidates, startedMs: 1000 }), [], "not signer");
  assert.deepEqual(appImagesToProcess({ platform: "darwin", argv: ["build"], candidates, startedMs: 1000 }), [], "not off Linux");
});
