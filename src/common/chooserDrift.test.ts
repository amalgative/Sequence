import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { basename, join, resolve } from "node:path";
import {
  isFamilyDir,
  resolveSiblingRepo,
  siblingPath,
  workspaceDirs,
} from "../model/siblingRepo";

/**
 * The file chooser is a COPY, and copies drift.
 *
 * ⚠⚠ **Sequence now tracks Redline, not Draft.** The
 * chooser arrived here from Draft on 2026-08-13 (#44) and was replaced the same
 * day by Editor's version, by decision, because Editor's chooser was the
 * more mature version of Draft's. ⚠ **That product is now called Redline** —
 * renamed 2026-08-26 — so the two sentences above are a RECORD of what it was
 * called then, and everything below names it as it is now. Redline's own
 * `chooserDrift.test.ts` tracks Draft; this one tracks Redline. **The chain is
 * Draft → Redline → Sequence**, and
 * a fix made at the top has to be carried down it by hand — nothing here syncs
 * anything, it only refuses to let a divergence be silent.
 *
 * ⚠ **Skipped when Redline is not beside us, by design** — the rule Redline's and
 * Draft's own drift tests follow so a bare clone stays green. ⚠⚠ **A skip is what
 * a RENAME looks like from in here**, which is why `siblingRepoNames.test.ts`
 * exists: it fails when this file names a sibling that is not a checkout. ⚠ **A skip is not
 * a pass**, and `gate.yml` depends on that staying true. Do not pin counts.
 *
 * ## ⚠ What Sequence deliberately does NOT take
 *
 * `ChooserThumbnail.tsx` and `chooserZoom.ts` — Redline's PDF preview. They are
 * separate FILES rather than edits to the component, precisely so a host can
 * decline them, and `FileChooser.tsx` never imports them: the preview arrives
 * through the optional `preview` prop, which `ui/FileDialog.tsx` does not pass.
 * ⚠ Taking them to fill the slot would be building a feature because a prop
 * exists, which is the thing this repo is worst at.
 */

const HERE = fileURLToPath(new URL(".", import.meta.url));

/**
 * ⚠⚠ **THIS LINE READ `join(HERE, "..", "..", "..", "Amalgative Redline", …)` UNTIL
 * 2026-09-19, AND THE WHOLE FILE WAS DARK BECAUSE OF IT.** That is the LINUX host's
 * spelling; this Mac's checkout is underscored and lower-case. `existsSync` found nothing,
 * `ABSENT` went true, and **all five tests in this file skipped — 0 passed, 5 skipped**,
 * for as long as anyone was reading a green suite.
 *
 * ⚠ **Neither spelling is wrong.** The Linux host really does check out `~/Dev/Amalgative
 * Redline` and this Mac really does use an underscore. A gate that hardcodes either is
 * correct on one machine and blind on the other, **and blind does not announce itself**.
 *
 * ⚠⚠ **The fix is to stop naming the sibling at all.** `model/siblingRepo.ts` already
 * owned this — it folds case, spaces and dashes, so both spellings resolve — and three
 * `.drift.test.ts` files were already using it while this one was not.
 * ▶ `siblingRepoNames.test.ts` now refuses a hardcoded spelling here outright, so the
 * regression cannot be reintroduced quietly. Do not inline one again.
 */
const REDLINE = siblingPath("Redline/src/ui/common");
/**
 * The skip REASON when Redline is not beside us, else `false`. ⚠ A string, not a boolean: a bare
 * `true` skips with no reason printed, and in a public clone — where no sibling is ever beside it —
 * five tests read "# SKIP" with nothing to say why (measured 2026-10-13).
 */
const ABSENT = !existsSync(join(REDLINE, "FileChooser.tsx")) && `Redline is not a checkout beside us (looked for ${join(REDLINE, "FileChooser.tsx")})`;

/**
 * ⚠⚠ **THE VENDORING BANNER IS STRIPPED BEFORE COMPARING, and that is what lets
 * this survive the migration rather than blocking it.**
 *
 * These four files are becoming a vendored module at
 * `amalgative-support/common/`, and `sync.mjs` prepends a three-line
 * `VENDORED from …` banner to each copy. **The two repositories cannot receive
 * it in the same instant** — whichever syncs first would have a banner the other
 * lacks, and a whole-file compare would call that drift and turn the suite red
 * on work that is correct and half-landed.
 *
 * ⚠ So the comparison is of BODIES. Stripping the banner is not weakening the
 * guard: the banner is generated, identical by construction, and the thing this
 * test exists to catch is a hand-edit to the CODE. It keeps failing for that,
 * before the migration, during it, and after.
 *
 * ⛔ **This test retires once BOTH repos carry the banner** —
 * `licensingVendorDrift.test.ts` follows any `VENDORED from` marker to its
 * source and will then be comparing these against the hub, which is a stronger
 * check than comparing two copies to each other: it names a source of truth
 * rather than asserting two peers happen to agree.
 */
/**
 * ⚠ Anchored on the MARKER, not on "three comment lines". Three of these four
 * files open with a `/**` docblock of their own, and a rule that stripped any
 * three leading comment lines would one day eat real content — hiding a
 * difference in exactly the prose most likely to record why a copy diverged.
 * `sync.mjs` writes this marker on line one; nothing else does.
 */
const BANNER = /^\/\/ ⚠ VENDORED from [^\n]*\n(?:\/\/ [^\n]*\n){2}/;

/**
 * ⚠⚠ **A STRIPPED BANNER IS STILL CHECKED, and it was not until Redline 64
 * found the hole.**
 *
 * The first version stripped any banner from either side and compared what was
 * left. **Two copies vendored from DIFFERENT sources therefore passed** — give
 * ours a banner naming some other hub and the test stayed green, because both
 * banners were discarded before anything looked at them. Verified by mutation
 * before this was written: it passed 6/0.
 *
 * ⚠ So a banner that is present must name the expected module. A file may have
 * no banner (before its repo syncs) or the right one; anything else fails. That
 * permits the migration window without permitting two different hubs, which is
 * the distinction the first version could not make.
 */
const EXPECTED_SOURCE = (f: string) => `amalgative-support/common/src/${f}`;

function bodyOf(dir: string, f: string): string {
  const raw = readFileSync(join(dir, f), "utf8");
  const banner = raw.match(BANNER)?.[0];
  if (banner) {
    assert.ok(
      banner.includes(EXPECTED_SOURCE(f)),
      `${join(dir, f)} carries a vendoring banner naming something other than ` +
        `${EXPECTED_SOURCE(f)} — two copies from different sources would otherwise compare equal`,
    );
  }
  return raw.replace(BANNER, "");
}

const read = (dir: string, f: string) => bodyOf(dir, f);

/**
 * ⚠ The whole component, the request module and the accept rules — all three
 * byte-identical, because all three came over unchanged and nothing about
 * Sequence has any business changing them. Sequence's own knowledge of the chooser
 * lives in `ipc/chooserFs.ts` and `ui/FileDialog.tsx`, which is what
 * `portable.test.ts` enforces.
 *
 * ⚠ The COMPONENT is no longer among them — see the block below.
 */
/**
 * ⛔⛔ **`FileChooser.tsx` IS DELIBERATELY NOT IN THIS LIST — removed 2026-08-30,
 * and the reason is structural rather than a concession.**
 *
 * **A file that makes claims ABOUT ITS OWN REPOSITORY cannot be byte-identical
 * across repositories.** `FileChooser.tsx` says twice that *"`portable.test.ts`
 * is what keeps that honest"*. That file EXISTS here and guards this very
 * component — `portable.test.ts:75` asserts the sweep sees `FileChooser.tsx`.
 * It does **not** exist in Redline. Redline is correcting their copy to say so,
 * which is right for their tree, and pinning the bytes would have forced one of
 * us to carry a false statement to keep a test green. **That is the worse of the
 * two failures.**
 *
 * ⚠⚠ **AND THIS GATE WAS ONE-DIRECTIONAL, which is what made it wrong.** We pin
 * that file to Redline; Redline does not pin it to us — their guard
 * length-checks it against Draft, whose copy is ~630 lines away. So a correct
 * Redline edit landed on OUR suite invisibly and we found out by going red.
 * Redline 64 found it: their `fix/plot-drift-gate` branch already carries an
 * 8-line comment correction to that file, and merging it would have broken this
 * with nothing of ours changing.
 *
 * ⛔ **WHAT IS GIVEN UP, said plainly:** a genuine fork of `FileChooser.tsx` —
 * a real behavioural divergence, not prose — is no longer caught here. What
 * remains is the wiring assertion below, which catches the specific defect this
 * port was made for. **A weaker gate honestly scoped beats a stronger one
 * asserting something that is false by design.**
 *
 * ✅ The three `fileDialog*.ts` files STAY pinned. They are pure logic and make
 * no claim about their host, so byte-identity is the right invariant for them
 * and costs nothing.
 */
/**
 * ⚠⚠ Redline's file at a PUBLISHED REF, not its working tree (2026-10-13). Redline's checkout here
 * is a gating machine: it sits on whatever branch is being gated, so reading its working tree made
 * this test report on that session's activity rather than on what Redline ships — it went red the
 * moment the checkout moved to a branch on an older base. `origin/main` is the contract, as
 * `fileDialogTyped.ts` already reads Draft's. `null` when the checkout or the ref is absent.
 */
function redlineAt(ref: string, f: string): string | null {
  const repo = REDLINE.slice(0, REDLINE.length - "/src/ui/common".length);
  try {
    const raw = execFileSync("git", ["-C", repo, "show", `${ref}:src/ui/common/${f}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const banner = raw.match(BANNER)?.[0];
    if (banner) assert.ok(banner.includes(EXPECTED_SOURCE(f)), `Redline ${ref}:${f} names another vendoring source`);
    return raw.replace(BANNER, "");
  } catch {
    return null;
  }
}

for (const file of [
  "fileDialogRequest.ts",
  "fileDialogAccept.ts",
  "fileDialogModel.ts",
]) {
  test(`⚠⚠ ${file} is BYTE-IDENTICAL to Redline's origin/main`, { skip: ABSENT }, (t) => {
    const main = redlineAt("origin/main", file);
    if (main === null) return t.skip(`Redline's origin/main is not readable beside us (${REDLINE})`);
    assert.equal(read(HERE, file), main, `${file} has drifted from Redline's origin/main — port the difference, in whichever direction it belongs`);
  });
}

/**
 * ⚠⚠⚠ **THE SKIP MEANS A BARE CLONE — NOT A SIBLING THIS FILE CANNOT SPELL. THIS TEST
 * CARRIES NO `skip`, AND THAT IS THE ENTIRE POINT.**
 *
 * Measured 2026-09-19: this file was **0 passed, 5 skipped**, and the anti-vacuity guard
 * below — the one written to catch a comparison that had stopped comparing — carried
 * `{ skip: ABSENT }` itself. **The guard was disabled by exactly the condition it exists
 * to detect.** Every test here, including that one, was conditional on finding the
 * sibling, so nothing in the file could report that the sibling had not been found.
 *
 * ▶ So the outermost question — *is the skip honest?* — is now asked UNCONDITIONALLY. A
 * bare clone has no Amalgative siblings at all and this passes; a workspace that has
 * siblings but not Redline is a rename, a move, or a resolver that has gone blind, and
 * **skipping there disarms the gate at the one moment it matters.**
 *
 * ⚠ `.git` or `src`, never the bare directory: on 2026-08-26 a vite server holding a
 * stale cwd recreated the old path seconds after the rename, and that empty husk
 * satisfied a directory check while the gate it guarded stayed dark. **A build cache is
 * enough to forge a repository to a name check.**
 */
test("⚠⚠⚠ if this file is SKIPPING, it is because there is no Redline — not because we cannot spell it", () => {
  const self = basename(resolve(HERE, "..", ".."));
  const siblings = workspaceDirs().filter(
    (d) => isFamilyDir(d) && d !== self,
  );
  // VACUITY CONTROL. With no siblings at all there is nothing to mismatch, and the
  // assertion below would pass for free — say so rather than letting it look checked.
  if (siblings.length === 0) return;

  const redline = resolveSiblingRepo("Redline");
  assert.ok(
    redline !== null &&
      (existsSync(join(redline, ".git")) || existsSync(join(redline, "src"))),
    `Redline did not resolve, but these Amalgative checkouts ARE beside us ` +
      `(${siblings.join(", ")}) — so this is a RENAME or a husk, not a bare clone, and the ` +
      `four byte-identity tests in this file are SKIPPING rather than passing. ` +
      `\`model/siblingRepo.ts\` folds case, spaces and dashes; a spelling it cannot fold ` +
      `needs handling there, not a literal back in this file.`,
  );
});

test("⚠ the guard is actually comparing something", { skip: ABSENT }, () => {
  // A drift test that reads two empty strings passes forever. Redline's copy is
  // the one that could vanish from under us, so assert it has content and is
  // recognisably the chooser.
  const theirs = read(REDLINE, "FileChooser.tsx");
  assert.ok(theirs.length > 20_000, `Redline's FileChooser.tsx read as ${theirs.length} bytes`);
  assert.ok(theirs.includes("export function FileChooser"), "that is not the chooser");
});

test("⚠⚠ the accept rules are WIRED, not merely present", { skip: ABSENT }, () => {
  /**
   * ⚠ The reason this port was worth making, and the one thing a byte-compare
   * cannot see: `fileDialogAccept.ts` could sit here unimported and every test
   * above would still pass. Sequence's copy of Draft's chooser ended
   * `if (selected) await chooseFile(selected)` with no directory check, so
   * selecting a folder and pressing **Open** handed the caller a directory and
   * the app answered `Is a directory (os error 21)`. Editor — Redline's name at
   * the time — found that by
   * driving; the sentence that fixes it is `acceptAction`.
   */
  const chooser = read(HERE, "FileChooser.tsx");
  assert.ok(
    chooser.includes('from "./fileDialogAccept"'),
    "FileChooser no longer imports the accept rules — the folder-on-Open defect is back",
  );
  assert.ok(chooser.includes("acceptAction("), "acceptAction is imported but never called");
  assert.ok(chooser.includes("acceptEnabled("), "acceptEnabled is imported but never called");
});

/**
 * ⚠⚠ **`fileDialogTyped.ts` is pinned to DRAFT, not to Redline — the one file
 * here that skips a link of the chain.**
 *
 * It arrived 2026-10-03 with the typed-name fix (Draft `fix/066-chooser-typed-name`,
 * merged to Draft main as 0c37c56c; copied at b414710e, unchanged since 819d82f9):
 * in open mode a name typed in the chooser's name field went nowhere and said
 * nothing, in Draft and here alike. Redline has no copy yet, so
 * there is no Redline file to compare it with, and waiting for one would leave a
 * byte-copy with nothing at all holding it. **When Redline takes it, move it into
 * the list above and delete this block** — the chain is still Draft → Redline →
 * Sequence, and one source per file is the rule.
 *
 * ⚠ **Two tests, and the first carries no `skip`.** Comparing with Draft needs a
 * Draft checkout that has the file — absent on a bare clone, and absent while
 * Draft's checkout sits on a branch without it — so on its own this pin would be
 * dark exactly when nobody is looking. The hash below is checked unconditionally:
 * an edit to our copy fails here whether or not Draft is beside us, and updating
 * the hash is the moment somebody has to decide the copy is still Draft's.
 */
const TYPED = "fileDialogTyped.ts";
// Re-synced 2026-10-10 to Draft main a26f8af4 (cb562e44: comments only — the worked example's home path is neutral, open-source prep). Before: fa130284.
const TYPED_SHA256 = "cb798441d99c8965172c1543d9a44900dc45f9087c0a14d00494f07882865ab2";
const DRAFT_TYPED = siblingPath(`Draft/src/ui/common/${TYPED}`);
/**
 * ⚠ Draft's file at **`origin/main`**, not its working tree (2026-10-03). The working tree is
 * whatever branch Draft's checkout sits on — mid-fix, it held a Windows-path change not yet on
 * Draft main, and this gate went red over work nobody had published. `origin/main` is the contract,
 * as `licensingVendorDrift.test.ts` already reads it. `null` when the checkout or the ref is absent.
 */
function draftMainTyped(): string | null {
  const repo = DRAFT_TYPED.slice(0, DRAFT_TYPED.length - `/src/ui/common/${TYPED}`.length);
  if (!existsSync(repo)) return null;
  try {
    return execFileSync("git", ["-C", repo, "show", `origin/main:src/ui/common/${TYPED}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

test(`⚠⚠ ${TYPED} is still the bytes copied from Draft (hash pin — never skips)`, () => {
  const ours = readFileSync(join(HERE, TYPED));
  assert.equal(
    createHash("sha256").update(ours).digest("hex"),
    TYPED_SHA256,
    `${TYPED} has changed. It is a byte-copy of Draft's src/ui/common/${TYPED}: a fix belongs ` +
      `in Draft and is copied down whole — then, and only then, update TYPED_SHA256`,
  );
});

test(`⚠⚠ ${TYPED} is BYTE-IDENTICAL to Draft's origin/main`, (t) => {
  const draft = draftMainTyped();
  if (draft === null) {
    return t.skip(`Draft's origin/main copy is not readable beside us (${DRAFT_TYPED}) — no checkout, or not on its main yet`);
  }
  assert.equal(
    readFileSync(join(HERE, TYPED), "utf8"),
    draft,
    `${TYPED} has drifted from Draft's origin/main — copy Draft's down whole and update TYPED_SHA256`,
  );
});
