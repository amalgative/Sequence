#!/usr/bin/env node
/**
 * The Tauri CLI, with the one environment fix a Linux AppImage needs.
 *
 * WARNING: this exists because it already happened. On 2026-08-26 `npm run tauri
 * build` exited 1 in `sequence-build`: `.deb` and `.rpm` bundled cleanly and the
 * AppImage died on `failed to run linuxdeploy`. It was recorded as a probable
 * environment limit, possibly unsolvable in a container. It was neither.
 *
 * ⚠⚠ THE ERROR NAMES THE WRONG PROGRAM. `failed to run linuxdeploy` is what Tauri
 * prints for ANY non-zero exit from linuxdeploy, and linuxdeploy ran perfectly.
 * The real failure is only visible under `--verbose`, ~900 lines in, and it is
 * linuxdeploy's STRIP step:
 *
 *     ERROR: Strip call failed: .../usr/bin/strip: libzstd.so.1:
 *            unknown type [0x13] section `.relr.dyn'
 *
 * repeated for every bundled library. linuxdeploy carries its own **GNU strip
 * 2.35, built 2020**. Fedora 44 ships binutils **2.46.1** and links its libraries
 * with `.relr.dyn` (DT_RELR, ELF section type 0x13), a format that postdates the
 * bundled stripper by six years. Nothing is wrong with the libraries and nothing
 * is wrong with the container — the tool is simply older than what it is reading.
 *
 * `NO_STRIP=1` is linuxdeploy's own supported escape hatch ("$NO_STRIP environment
 * variable detected, not stripping binaries"). It is the ONLY relevant variable it
 * reads; there is no override to point it at a newer strip. The cost is an AppImage
 * whose bundled libraries keep their symbols — size, not correctness — and the host
 * `strip` (2.46.1) handles them fine if that size ever matters.
 *
 * ⚠ FUSE IS A RED HERRING, and it cost this session an hour. Run
 * `linuxdeploy-x86_64.AppImage` bare and it fails on `libfuse.so.2`, because the
 * container has FUSE 3 and AppImageKit's type-2 runtime wants FUSE 2. That is real,
 * and it is IRRELEVANT: Tauri already invokes linuxdeploy with
 * `--appimage-extract-and-run`, which never mounts and never touches FUSE. Do not
 * "fix" FUSE here and conclude anything — a bare invocation and Tauri's invocation
 * fail for different reasons and print the same sentence.
 *
 * ⚠ Set only on Linux, and never over an operator's own value.
 *
 * ⚠⚠ `1` VERSUS THE LITERAL `true` — RAISED AND CLOSED, 2026-08-31, and the
 * closing is worth more than the question. It reached here as "Draft has a dated
 * finding that `1` does not work", which is what evidence looks like from a
 * distance: a date and a `file:line`. VERIFIED DIRECTLY IN DRAFT'S TREE:
 *
 *   · `tools/update-proof.mjs:199` reads "⚠ NO_STRIP must be the literal
 *     `true`." — AN INSTRUCTION. It does not mention `1` at all.
 *   · `git log -S "NO_STRIP=1" --all` in Draft returns NOTHING. The string has
 *     never existed in that repository, so no experiment with `1` was ever run.
 *
 * ⛔⛔ SO THERE WAS NEVER A CONFLICT. An instruction about what to type had
 * hardened, in retelling, into a claim about the world — and "must be `true`" is
 * strictly weaker than "`1` does not work". ⚠ DO NOT record this anywhere as
 * "Draft measured `1` failing". That is the specific thing that is not true, and
 * it is how the story travelled this far.
 *
 * ⚠ The dates settle the rest. Draft's instruction is 2026-08-11, written
 * against a linuxdeploy whose bytes changed overnight on 08-12/08-13; `1` was
 * proved HERE on 08-27 against the bytes that are still in the cache today
 * (md5 `5a27dadc…`, unchanged since 08-13 — see `NEXT_SESSION_LOCAL.md`). The
 * binary a rebuild would use is the binary this was validated on, so no rebuild
 * could say more than 08-27 already did.
 *
 * ⚠ The ruling, before the above was known: keep `1`, record the conflict
 * rather than resolve it by preference. The evidence arrived afterwards and
 * agrees with it.
 *
 * ⚠ TO REPRODUCE THE ORIGINAL FAILURE, bypass this wrapper — do NOT try to unset
 * the variable through it. linuxdeploy tests NO_STRIP for PRESENCE, so `NO_STRIP=`
 * empty still disables stripping and would look like a fix that was not one:
 *
 *     rm -rf src-tauri/target/release/bundle && ./node_modules/.bin/tauri build
 *
 * That is the exact mutation this fix was proved against, on 2026-08-27, with
 * `fuse`/`fuse-libs` installed in both directions: bypassed it exits 1 and writes
 * no AppImage, through the wrapper it exits 0 and writes one. The FUSE packages
 * are in the container and are NOT what fixed this.
 *
 * Usage:  node tools/tauri.mjs <any tauri cli args>   (via `npm run tauri`)
 * Exit:   the Tauri CLI's own exit code, unaltered — a bundle step that fails must
 *         still fail. Death by signal reports 1, never 0. After a Linux `build` that
 *         succeeded, 1 if the bundled-library licences could not be added (below).
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { appImagesToProcess } from "./bundledLicences.mjs";
import { rustStdDrift, rustStdWarningLines } from "./noticesRules.mjs";

/** When this run started — an AppImage older than this is not this build's. */
const STARTED = Date.now();
/** Where Tauri writes bundles (`target/release/bundle/…`, `target/<triple>/release/bundle/…`). */
const TARGET = process.env.CARGO_TARGET_DIR ?? fileURLToPath(new URL("../src-tauri/target", import.meta.url));

const cli = createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js");

const env = { ...process.env };
if (process.platform === "linux" && env.NO_STRIP === undefined) env.NO_STRIP = "1";

/**
 * ⚠ Before a `build`: is the Rust standard library this build compiles in the one Help ▸
 * Acknowledgements attributes? A loud warning, never a failure — see `noticesRules.mjs#rustStdDrift`.
 * Asked in `src-tauri/`, where a toolchain file (if one is ever added) would choose the rustc.
 */
if (process.argv[2] === "build") {
  const rustc = spawnSync("rustc", ["--version"], { cwd: fileURLToPath(new URL("../src-tauri", import.meta.url)), encoding: "utf8", env });
  const vendored = JSON.parse(readFileSync(new URL("./vendored.json", import.meta.url), "utf8"));
  for (const line of rustStdWarningLines(rustStdDrift(rustc.stdout ?? "", vendored), { githubActions: env.GITHUB_ACTIONS === "true" })) {
    (line.startsWith("::") ? console.log : console.error)(line);
  }
}

const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], { stdio: "inherit", env });

child.on("error", (err) => {
  console.error(`tauri: could not start the Tauri CLI - ${err.message}`);
  process.exit(1);
});

// A signalled child has no exit code. Reporting 0 there would turn a killed build
// into a green one - the exact shape of failure this repository keeps finding.
child.on("close", (code, signal) => {
  if (signal) {
    console.error(`tauri: the Tauri CLI was killed by ${signal}`);
    process.exit(1);
  }
  if (code === 0) code = bundledLicences();
  process.exit(code ?? 1);
});

/**
 * ⛔ THE APPIMAGE CARRIES ~165 SYSTEM LIBRARIES, AND THEIR LICENCES GO IN WITH THEM (2026-10-07).
 * Tauri gives no hook between linuxdeploy copying the libraries and packing the squashfs, so a
 * successful Linux `build` is followed by `tools/appimage-licences.mjs --appimage`: extract, add each
 * library's distribution licence files, an index and where their source is (a written offer as the
 * fallback), repack, re-sign. Its failure is the BUILD's failure — an AppImage whose libraries' licences cannot be shown is not one
 * to ship. See `tools/bundledLicences.mjs`.
 */
function bundledLicences() {
  const candidates = [];
  const walk = (dir, depth) => {
    let list;
    try {
      list = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory() && depth > 0 && !e.name.endsWith(".AppDir")) walk(p, depth - 1);
      else if (e.isFile() && e.name.endsWith(".AppImage")) candidates.push({ path: p, mtimeMs: statSync(p).mtimeMs });
    }
  };
  walk(TARGET, 4);
  const tool = fileURLToPath(new URL("./appimage-licences.mjs", import.meta.url));
  for (const file of appImagesToProcess({ platform: process.platform, argv: process.argv.slice(2), candidates, startedMs: STARTED })) {
    const r = spawnSync(process.execPath, [tool, "--appimage", file], { stdio: "inherit", env });
    if (r.status !== 0) {
      console.error(`tauri: the bundled-library licences could not be added to ${file} — the build FAILS`);
      return 1;
    }
  }
  return 0;
}
