#!/usr/bin/env node
/**
 * Put the licences of the system libraries an AppImage bundles INTO the AppImage, with an index and a
 * statement of where their source is published, with a written offer as the fallback. The rules live
 * in `bundledLicences.mjs` (tested); this is the plumbing.
 *
 *   node tools/appimage-licences.mjs <AppDir>                 add them to an AppDir in place
 *   node tools/appimage-licences.mjs --appimage <X.AppImage>  extract, add, REPACK, RE-SIGN
 *   … --dry-run                                               collect and report; write nothing
 *
 * ⚠⚠ **WHY A REPACK.** Tauri's bundler builds the AppDir and hands it to linuxdeploy, whose
 * `--output appimage` packs it in the SAME call — there is no hook between "libraries copied" and
 * "squashfs written", and which libraries get copied is only known once linuxdeploy has run. So
 * `tools/tauri.mjs` runs this after a successful `tauri build`: it extracts the finished AppImage
 * (the shipped bytes, not the AppDir left beside it), adds the licences, and repacks with the SAME
 * tool Tauri used — `linuxdeploy-plugin-appimage` from Tauri's own tool cache — then re-signs, because
 * the updater's `.sig` covers the AppImage's bytes and a repacked file no longer matches the old one.
 *
 * ⚠ Without `TAURI_SIGNING_PRIVATE_KEY` the stale `.sig` is DELETED, never left beside a file it does
 * not match; linux-build.yml already fails a build with no `.sig`.
 *
 * Exit: 0 done | 1 a bundled file's package or licence could not be established, or a step failed.
 */
import { existsSync, readFileSync, readdirSync, lstatSync, mkdirSync, copyFileSync, writeFileSync, realpathSync, rmSync, renameSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve, dirname, basename, relative } from "node:path";
import { homedir, arch as osArch } from "node:os";
import { fileURLToPath } from "node:url";
import { LICENCE_DIR, isBundledObject, resolveSystemPath, elfIdentity, collect, writeInto, rpmAdapter, dpkgAdapter } from "./bundledLicences.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const appImageAt = args.indexOf("--appimage");
const target = appImageAt >= 0 ? args[appImageAt + 1] : args.find((a) => !a.startsWith("--"));
if (!target) {
  console.error("usage: node tools/appimage-licences.mjs <AppDir> | --appimage <file.AppImage> [--dry-run]");
  process.exit(1);
}

const run = (cmd, a) => execFileSync(cmd, a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
const fail = (msg) => {
  console.error(`appimage-licences: ${msg}`);
  process.exit(1);
};

/* -- what this build is, and who offers the source -------------------------- */
function meta() {
  const conf = JSON.parse(readFileSync(join(REPO, "src-tauri/tauri.conf.json"), "utf8"));
  // ⚠ The contact is the licensing module's, read from it — never written here.
  const contact = /SUPPORT_EMAIL = "([^"]+)"/.exec(readFileSync(join(REPO, "src/licensing/core/host.ts"), "utf8"))?.[1];
  /*
   * ⚠ The copyright holder, from the compiled-in licence's `copyright` line. It was read from the
   * beta agreement's "© 2026 Amalgative LLC. All rights reserved." until Sequence went open source
   * (0.6.4, 2026-10-10): `eula.ts` is now the open licence, whose `copyright` field the
   * licensing module's build writes as "Copyright © <year> <holder>".
   */
  const holder = /copyright: "Copyright © \d{4} ([^"]+)"/.exec(readFileSync(join(REPO, "src/licensing/eula.ts"), "utf8"))?.[1];
  if (!contact || !holder) fail("could not read the contact address (src/licensing/core/host.ts SUPPORT_EMAIL) or the copyright holder (src/licensing/eula.ts copyright) — the source offer needs both");
  /*
   * ⚠ The distribution the bundled libraries come from. The AppImage is built on Linux only, and off
   * Linux there is no `/etc/os-release` — measured 2026-10-13 on macOS, where the source-offer test
   * died with a bare ENOENT. `APPIMAGE_OS_RELEASE` names another file (the test's fake one, so the
   * holder check runs on every platform); with neither, it stops here and says why.
   */
  const osRelease = process.env.APPIMAGE_OS_RELEASE || "/etc/os-release";
  if (!existsSync(osRelease)) fail(`no ${osRelease} — the AppImage is built on Linux, which has one (APPIMAGE_OS_RELEASE names another)`);
  const osr = Object.fromEntries(
    readFileSync(osRelease, "utf8")
      .split("\n")
      .map((l) => /^([A-Z_]+)=(.*)$/.exec(l))
      .filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^"|"$/g, "")]),
  );
  return { product: conf.productName, version: conf.version, holder, contact, distro: { id: osr.ID, like: osr.ID_LIKE ?? "", pretty: osr.PRETTY_NAME ?? osr.ID } };
}

/* -- the library-name index the loader would use ---------------------------- */
const LIB_DIRS = ["/usr/lib64", "/lib64", "/usr/lib/x86_64-linux-gnu", "/lib/x86_64-linux-gnu", "/usr/lib/aarch64-linux-gnu", "/lib/aarch64-linux-gnu", "/usr/lib"];
/**
 * Name → EVERY path it was found at, in this order. ⚠ Every one, not the first: on a multilib host
 * the same name is both a 64-bit and a 32-bit library, and `resolveSystemPath` picks by ELF header.
 */
function byNameIndex() {
  const index = new Map();
  const add = (base, path) => {
    const at = index.get(base) ?? [];
    if (!at.includes(path)) index.set(base, [...at, path]);
  };
  try {
    for (const line of run("ldconfig", ["-p"]).split("\n")) {
      // ⚠ `(.+)`, not `(\S+)`: a library path may hold a space (the test's fake tree under this repo's own path does).
      const m = /^\s*(\S+) \(([^)]*)\) => (.+?)\s*$/.exec(line);
      if (m && (/x86-64|AArch64/.test(m[2]) || !/,/.test(m[2]))) add(m[1], m[3]);
    }
  } catch {
    /* no ldconfig cache: the directory walk below still answers */
  }
  // ⚠ Modules (gtk print backends, gio, pulseaudio's private libpulsecommon) are not in the cache.
  const walk = (dir, depth) => {
    let list;
    try {
      list = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory() && depth > 0) walk(p, depth - 1);
      else if (!e.isDirectory()) add(e.name, p);
    }
  };
  for (const d of LIB_DIRS) walk(d, 4);
  return index;
}

/** The ELF identity of a file (`elfIdentity`), or null — unreadable or not ELF. */
function elfOf(path) {
  let fd;
  try {
    fd = openSync(path, "r");
    const head = Buffer.alloc(20);
    return elfIdentity(head.subarray(0, readSync(fd, head, 0, 20, 0)));
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/* -- the AppDir ------------------------------------------------------------- */
function bundledFiles(appDir) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      const st = lstatSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) {
        const rel = relative(appDir, p);
        if (isBundledObject(rel)) out.push(rel);
      }
    }
  };
  walk(appDir);
  return out;
}

function addLicences(appDir) {
  const m = meta();
  const debianish = m.distro.id === "debian" || m.distro.id === "ubuntu" || /debian/.test(m.distro.like);
  const adapter = debianish ? dpkgAdapter(run, existsSync) : rpmAdapter(run);
  const config = JSON.parse(readFileSync(join(REPO, "tools/appimage-licences.config.json"), "utf8"));
  const names = byNameIndex();
  const files = bundledFiles(appDir);
  const result = collect(
    files,
    {
      // ⚠ elf + appDir: the system copy must be the bundled file's KIND of machine code (multilib hosts).
      resolve: (rel) => resolveSystemPath(rel, { exists: existsSync, byName: (b) => names.get(b) ?? [], realpath: realpathSync, elf: elfOf, appDir }),
      owner: (p) => adapter.owner(p),
      licences: (pkg) => adapter.licences(pkg),
      // ⚠ dpkg only: each package's archive origin and component, asked of apt in one batch.
      annotate: (packages) => adapter.annotate?.(packages),
    },
    // ⚠ Keyed by each PACKAGE's origin (rpm vendor / apt Release origin), never by this host's os-release ID.
    { docFallback: config.docFallback ?? {} },
  );
  const fileCount = [...result.packages.values()].reduce((n, p) => n + p.files.length, 0);
  console.log(
    `appimage-licences: ${files.length} bundled files → ${result.rows.length} attributed to ${result.packages.size} packages installed on ${m.distro.pretty}, ` +
      `${fileCount} licence files` + (result.problems.length ? `, ${result.problems.length} PROBLEM(S)` : ""),
  );
  if (result.problems.length) {
    for (const p of result.problems) console.error(`  * ${p}`);
    fail("the AppImage would carry libraries whose licence cannot be shown — not packaging it");
  }
  if (DRY) return result;
  if (existsSync(join(appDir, LICENCE_DIR))) rmSync(join(appDir, LICENCE_DIR), { recursive: true });
  const { copied } = writeInto(appDir, result, m, {
    mkdir: (p) => mkdirSync(p, { recursive: true }),
    copy: (a, b) => copyFileSync(a, b),
    write: (p, t) => writeFileSync(p, t),
  });
  console.log(`appimage-licences: wrote ${copied} licence files, INDEX.tsv and SOURCE-OFFER.txt to ${LICENCE_DIR}/`);
  return result;
}

/* -- the AppImage: extract, add, repack, re-sign ---------------------------- */
function repack(appImage) {
  const file = resolve(appImage);
  if (!existsSync(file)) fail(`${file} does not exist`);
  const work = join(dirname(file), ".licences-work");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work);
  const ex = spawnSync(file, ["--appimage-extract"], {
    cwd: work,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: "1" },
  });
  if (ex.status !== 0) fail(`could not extract ${basename(file)} (exit ${ex.status})`);
  const appDir = join(work, "squashfs-root");
  addLicences(appDir);
  if (DRY) {
    rmSync(work, { recursive: true, force: true });
    return;
  }

  const cache = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  const plugin = process.env.LINUXDEPLOY_PLUGIN_APPIMAGE || join(cache, "tauri", "linuxdeploy-plugin-appimage.AppImage");
  if (!existsSync(plugin)) fail(`${plugin} is not there — it is the packer Tauri's own build downloaded; run \`npm run tauri build\` first`);
  // `--appimage-extract` leaves `squashfs-root/` and its directories at mode 0700 (and `AppRun.wrapped` 0770);
  // appimagetool >= build 370 refuses to pack an AppDir that is not world-readable/traversable.
  const ch = spawnSync("chmod", ["-R", "a+rX", appDir], { stdio: ["ignore", "ignore", "inherit"] });
  if (ch.status !== 0) fail(`could not normalize permissions on ${appDir} (chmod exit ${ch.status})`);
  if (existsSync(join(appDir, "AppRun"))) {
    const chRun = spawnSync("chmod", ["a+rx", join(appDir, "AppRun")], { stdio: ["ignore", "ignore", "inherit"] });
    if (chRun.status !== 0) fail(`could not make AppRun world-executable (chmod exit ${chRun.status})`);
  }
  const out = join(work, "repacked.AppImage");
  const ARCH = { x64: "x86_64", arm64: "aarch64" }[osArch()] ?? osArch();
  const pk = spawnSync(plugin, ["--appimage-extract-and-run", "--appdir", appDir], {
    cwd: work,
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, OUTPUT: out, ARCH, APPIMAGE_EXTRACT_AND_RUN: "1" },
  });
  if (pk.status !== 0 || !existsSync(out)) fail(`repacking failed (linuxdeploy-plugin-appimage exit ${pk.status})`);

  // ⚠ Prove the shipped file carries them: pull INDEX.tsv back OUT of the repacked AppImage.
  const check = join(work, "check");
  mkdirSync(check);
  spawnSync(out, ["--appimage-extract", `${LICENCE_DIR}/INDEX.tsv`], {
    cwd: check,
    stdio: "ignore",
    env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: "1" },
  });
  const back = join(check, "squashfs-root", LICENCE_DIR, "INDEX.tsv");
  if (!existsSync(back) || readFileSync(back, "utf8") !== readFileSync(join(appDir, LICENCE_DIR, "INDEX.tsv"), "utf8")) {
    fail("the repacked AppImage does not contain the index that was written — not replacing the original");
  }
  const before = statSync(file).size;
  renameSync(out, file);
  console.log(`appimage-licences: repacked ${basename(file)} (${before} → ${statSync(file).size} bytes)`);

  const sig = `${file}.sig`;
  rmSync(sig, { force: true });
  if (process.env.TAURI_SIGNING_PRIVATE_KEY || process.env.TAURI_SIGNING_PRIVATE_KEY_PATH) {
    const cli = join(REPO, "node_modules/@tauri-apps/cli/tauri.js");
    const s = spawnSync(process.execPath, [cli, "signer", "sign", file], { stdio: ["ignore", "ignore", "inherit"] });
    if (s.status !== 0 || !existsSync(sig)) fail("re-signing the repacked AppImage failed — the updater could not install it");
    console.log(`appimage-licences: re-signed → ${basename(sig)}`);
  } else {
    console.error(`appimage-licences: ⚠ no TAURI_SIGNING_PRIVATE_KEY — the old .sig no longer matches and was REMOVED; this AppImage is unsigned`);
  }
  rmSync(work, { recursive: true, force: true });
}

if (appImageAt >= 0) repack(target);
else addLicences(resolve(target));
