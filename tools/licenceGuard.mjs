#!/usr/bin/env node
/**
 * The open-source licence a release ships under — and the refusal when it is not the one decided.
 *
 *   node tools/licenceGuard.mjs        say whether this tree's licence can ship (exit 1 if not)
 *
 * ⚠⚠ **Sequence is open source from 0.6.4 under Apache-2.0** (decided 2026-10-10, for all three
 * applications). The licensing module compiles the licence in (`src/licensing/eula.ts`,
 * `kind: "open"`) and its sync writes the same text to the root `LICENSE`. A release must ship
 * exactly that: the decided licence, stated identically by the repository and the application,
 * with the `NOTICE` Apache-2.0 §4(d) asks a redistributor to carry.
 *
 * ▶ The RELEASE refuses (`tools/release.mjs`, before anything is written); `src/licenceGuard.test.ts`
 * runs this against the real tree, so the gate proves the tree WOULD pass rather than trusting it,
 * and holds each refusal against a fixture.
 * ▶ `tools/publish.mjs` asks it again (since 2026-10-13), before it plans or uploads anything, so a
 * tag pushed by hand — which never ran `release.mjs` — is stopped too. Only `--pull` runs before
 * it: withdrawing a bad build must never be blocked by the tree it runs from.
 * `src/publishBackend.test.ts` holds that refusal.
 *
 * Read from files rather than imported, so this runs under plain node.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The licence decided for Sequence. Anything else in `eula.ts` is not the release's licence. */
export const DECIDED_SPDX = "Apache-2.0";

/**
 * Why this licence cannot ship, or "" if it can. PURE — it takes the files' contents (`null` for
 * a file that does not exist), so a test can hand it any shape.
 * @param {{ eulaTs: string | null, licenseFile: string | null, noticeFile: string | null }} files
 */
export function licenceRefusal({ eulaTs, licenseFile, noticeFile }) {
  if (eulaTs === null) return "src/licensing/eula.ts is missing — re-sync src/licensing from amalgative-support";
  if (!/^\s*kind: "open",$/m.test(eulaTs)) {
    return "src/licensing/eula.ts is not an open-source licence — Sequence is open source from 0.6.4; its record in amalgative-support licence/eula/products.json must say so, then re-sync";
  }
  const spdx = /^\s*spdx: "([^"]*)",$/m.exec(eulaTs)?.[1] ?? "";
  if (spdx !== DECIDED_SPDX) {
    return `src/licensing/eula.ts names ${spdx ? `"${spdx}"` : "no licence"}, not ${DECIDED_SPDX} — the licence decided for Sequence (2026-10-10)`;
  }
  const literal = /markdown: ("(?:[^"\\]|\\.)*")/s.exec(eulaTs)?.[1];
  if (!literal) return "src/licensing/eula.ts has no licence text this guard can read — the module's shape changed";
  if (licenseFile === null) return "there is no LICENSE at the repository root";
  if (licenseFile !== JSON.parse(literal)) {
    return "LICENSE at the root is not the licence compiled into the app (src/licensing/eula.ts) — re-run the licensing module's tools/sync.mjs";
  }
  if (noticeFile === null || noticeFile.trim() === "") return "there is no NOTICE at the repository root (Apache-2.0 §4(d))";
  return "";
}

/** `licenceRefusal` over the files in `repo`. */
export function licenceRefusalIn(repo) {
  const read = (rel) => (existsSync(join(repo, rel)) ? readFileSync(join(repo, rel), "utf8") : null);
  return licenceRefusal({ eulaTs: read("src/licensing/eula.ts"), licenseFile: read("LICENSE"), noticeFile: read("NOTICE") });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const why = licenceRefusalIn(process.cwd());
  if (why) {
    console.error(`licence: CANNOT RELEASE — ${why}`);
    process.exit(1);
  }
  console.log(`licence: ${DECIDED_SPDX}, and LICENSE and NOTICE match the app`);
}
