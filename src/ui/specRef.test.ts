/**
 * Spec clause references reach a dev build only — never beta, rc or release
 * (ruled 2026-10-02: dev builds only; it was dev and beta until then).
 *
 * ⚠⚠ **THE FINDING THAT STARTED THIS WAS NOT THE FINDING THAT SURVIVED IT.**
 * The sweep was opened expecting `PLANNED_SECTIONS.waitingOn` all over again —
 * developer notes leaking into product copy. What 93 instances across 22
 * components actually showed was a CONVENTION: `PermissionsPanel` uses the
 * `· §N` title suffix seven times in one file, and `ActivityBar` carries one in
 * the rail tooltip under a comment explaining the choice. **A pattern repeated
 * that many times is a decision, and deleting it would have thrown away
 * something somebody chose.** Priced before believed — the rule ruling H died
 * on.
 *
 * ⚠ So the references are GATED, not removed, on the split
 * `licensing/core/stage.ts` already stated for panels: *"A dev build still
 * shows every panel, disabled, with its spec reference. A beta tester is not
 * that audience."* The product had the mechanism and the reasoning and had
 * never joined them.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { specRef, showSpecRefs } from "../specRef";
import { VERSION } from "../version";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function tsx(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) {
      // ⛔ `licensing/` is VENDORED from amalgative-support — its copy is not
      // ours to restyle, and a guard over it would go red on their commit.
      if (!/node_modules|licensing/.test(p)) tsx(p, out);
    } else if (/\.tsx$/.test(p) && !/\.test\./.test(p)) out.push(p);
  }
  return out;
}

/**
 * Lines that put a `§` on screen without gating it.
 *
 * ⚠⚠ **The detector had a blind spot and the fix is the interesting part.** It
 * skipped lines whose FIRST non-space characters were `//` or `/*`, and missed
 * four comments that begin mid-line after a ternary — `? /* ⚠ §4.8's weighting`.
 * They read as four surviving defects right up until they were opened. **A
 * scanner that cannot see a comment reports it as product copy**, so it now
 * cuts each line at the first comment opener rather than testing how it starts.
 */
function ungated(): string[] {
  const bad: string[] = [];
  for (const f of tsx(src)) {
    if (/specRef\.tsx$/.test(f)) continue;
    let block = false;
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      let l = line;
      if (block) {
        if (!l.includes("*/")) return;
        l = l.slice(l.indexOf("*/") + 2);
        block = false;
      }
      // Cut at whichever comment opens first, and remember an unclosed block.
      for (;;) {
        const lc = l.indexOf("//");
        const bc = l.indexOf("/*");
        if (bc >= 0 && (lc < 0 || bc < lc)) {
          const close = l.indexOf("*/", bc + 2);
          if (close < 0) { l = l.slice(0, bc); block = true; break; }
          l = l.slice(0, bc) + l.slice(close + 2);
          continue;
        }
        if (lc >= 0) l = l.slice(0, lc);
        break;
      }
      const bare = l
        .replace(/specRef\((["'`])[^"'`]*\1(,\s*"[a-z]+")?\)/g, "")
        .replace(/<SpecRef[^>]*>[^<]*<\/SpecRef>/g, "");
      if (bare.includes("§")) bad.push(`${f.slice(src.length + 1)}:${i + 1}  ${line.trim().slice(0, 100)}`);
    });
  }
  return bad;
}

test("⛔ no spec clause reference reaches the screen ungated", () => {
  /**
   * ⛔ The escape hatch is `specRef()` / `<SpecRef>`, which return nothing on a
   * shipped build. A `§` written straight into JSX or a string bypasses the
   * ruling entirely and nothing else would notice — this file is the only thing
   * that can, because the difference is invisible on a dev build, which is the
   * only build anyone develops against.
   */
  assert.deepEqual(ungated(), [], "gate these with specRef() — see src/specRef.ts");
});

test("⚠⚠ the gate is checked on EVERY channel, not just this build's", () => {
  /**
   * ⚠⚠ **This test could not fail until `showSpecRefs` took the channel as a
   * parameter.** It read `VERSION.channel` internally, this build is `beta`, and
   * so `return true` — the whole gate defeated — was indistinguishable from the
   * real predicate. **It passed against the bug it exists to catch**, which is
   * the failure `NEXT_SESSION_LOCAL.md` records about `configLoad`. Proved by
   * mutation: `return true` now turns this red, and did not before.
   */
  assert.equal(showSpecRefs("dev"), true);
  // ⛔ Ruled 2026-10-02: dev builds only. A beta is shipped to people who have
  // never been given the spec — it was `true` here until that ruling.
  assert.equal(showSpecRefs("beta"), false, "a beta tester must not see section numbers");
  assert.equal(showSpecRefs("rc"), false, "an rc must look like the release it tests");
  assert.equal(showSpecRefs("release"), false);
  // And the default still reads the real build, or the parameter would be a
  // second thing to keep in step rather than the same thing made testable.
  assert.equal(showSpecRefs(), showSpecRefs(VERSION.channel));
});

test("⚠ what a caller actually gets, on this build's channel", () => {
  if (showSpecRefs()) {
    assert.equal(specRef("§4.3"), " (§4.3)");
    assert.equal(specRef("§4.3", "dot"), " · §4.3");
  } else {
    assert.equal(specRef("§4.3"), "");
    assert.equal(specRef("§4.3", "dot"), "");
  }
});

test("⚠⚠ the separator is INSIDE the return, so a shipped build leaves no gap", () => {
  /**
   * The specific defect this signature exists to prevent. A caller writing
   * `"…change" + " " + specRef("§4.3") + "."` reads fine in dev and ships
   * `"…change ."` — a space before a full stop, in every tooltip, visible only
   * in the build nobody develops against.
   */
  const dev = `Recalculate on every change${specRef("§4.3")}. The shipped default.`;
  assert.equal(dev.includes("  "), false, "double space");
  assert.equal(dev.includes(" ."), false, "space before a full stop");
  assert.match(dev, /change(\s\(§4\.3\))?\. The shipped default\.$/);
});
