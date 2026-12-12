import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
// @ts-expect-error — untyped tool module; the public copy leaves NEXT_SESSION_LOCAL.md out
import { publicCopySkip } from "../tools/public-snapshot.mjs";

/**
 * ⚠⚠ **TWO DOCUMENTS CLASSIFY EVERY SECTION, AND THIS KEEPS THE TABLES HONEST.**
 *
 * Added 2026-08-28 for `plan.md`, after a sweep found **twelve** false claims in
 * it — more than every other live document combined. Extended to
 * `NEXT_SESSION_LOCAL.md` the same day, after that file was brought into the
 * live-document scope list and swept for the first time.
 *
 * ⚠ **This was `planSections.test.ts`.** Renamed when it stopped being about one
 * document, because a guard whose name misdescribes its scope is how the next
 * reader concludes the other document is unguarded.
 *
 * ## ⚠⚠ Why a TABLE and not a boundary line
 *
 * `nextSessionRecord.test.ts` gates a single `▶ EVERYTHING BELOW THIS LINE`
 * marker, because `NEXT_SESSION.md` is CHRONOLOGICAL — live state on top, dated
 * entries below, so one line splits it.
 *
 * ⚠⚠ **Neither document here is shaped like that.** `plan.md` is TOPICAL: its
 * record-shaped sections are INTERLEAVED, §7.9/§7.10 are numbered as part of §7,
 * and §10.1–§10.6 are analyses §10's table cites BY NUMBER — one boundary meant
 * relocating ~970 of 1,600 lines. **And §2 has no honest side of such a line**:
 * its own rule is that a decision is permanent, so A11 — superseded by A14 — is
 * neither *true now* nor *a dated record*. A two-way split cannot say that; a
 * three-way classification can.
 *
 * ⚠⚠ **`NEXT_SESSION_LOCAL.md` needed something else again: its two largest
 * sections held 62% of the file**, so classifying at `##` as it stood would have
 * labelled 1,371 lines with two words — a gate that passes without saying much,
 * which is vacuity wearing a different coat. **The fix was to split at the class
 * boundaries FIRST**, promoting five headings in place. ⚠ Nothing was moved, and
 * the line multiset was compared before and after: **a restructure that drops or
 * duplicates a line looks exactly like a successful one.**
 *
 * ## ⚠ What it enforces, and what it deliberately does not
 *
 * Both directions, which is the half an exemption list never gets unless
 * something checks it:
 *
 * - a `##` section the table does not classify → **red**
 * - a classified section that no longer exists → **red**
 * - a `RECORD` row with no date → **red**, because a dated entry ages honestly
 *   and an undated one claims the current moment forever
 *
 * ⚠ **It cannot tell a stale sentence from a fresh one; nothing can.** A `LIVE`
 * section is not a promise that every sentence in it is true. It makes the
 * reader's question ANSWERABLE — *am I reading a claim about now, a decision, or
 * a record?* — which is the question that had no answer when the twelve were
 * written. **It raises the floor; it does not close the class.**
 *
 * ⚠ Subsections (`###`) are deliberately NOT classified. Requiring it would
 * fight how a day's findings get written up, and **a noisy gate gets ignored** —
 * the same ruling `nextSessionRecord.test.ts` made for the same reason.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
/** ⚠ Anchored on `import.meta.url`, never on this repo's folder name — `selfRepoName.test.ts` lints exactly that. */
const root = (f: string) => resolve(HERE, "..", f);

const CLASSES = ["PERMANENT", "LIVE", "RECORD"] as const;

type Doc = {
  file: string;
  start: string;
  end: string;
  /** What identifies a section. ⚠ Returns null for a heading this document does not classify. */
  keyOf: (heading: string) => string | null;
  minSections: number;
};

const DOCS: Doc[] = [
  {
    file: "plan.md",
    start: "<!-- plan-sections: start -->",
    end: "<!-- plan-sections: end -->",
    // §0, §3.1, §10.6 — the numbering IS the stable key here.
    keyOf: (h) => /^## (\d+(?:\.\d+)?)\.?\s/.exec(h)?.[1] ?? null,
    minSections: 15,
  },
  {
    file: "NEXT_SESSION_LOCAL.md",
    start: "<!-- local-sections: start -->",
    end: "<!-- local-sections: end -->",
    /**
     * ⚠⚠ **The heading TEXT is the key, because this document has no section
     * numbers.** Editing a heading therefore turns this red and forces the row to
     * be revisited — **which is correct, not noise**: the row is a claim about
     * that section, and a retitled section is one nobody has re-classified.
     * ⚠ Verified safe: no `##` heading in the file contains a `|`.
     */
    keyOf: (h) => h.slice(3).trim() || null,
    minSections: 12,
  },
];

const lines = (d: Doc) => readFileSync(root(d.file), "utf8").split("\n");

function headings(d: Doc, ls: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const l of ls) {
    if (!l.startsWith("## ")) continue;
    const k = d.keyOf(l);
    if (k) out.set(k, l);
  }
  return out;
}

function classified(d: Doc, ls: string[]): Map<string, string> {
  const from = ls.indexOf(d.start);
  const to = ls.indexOf(d.end);
  const out = new Map<string, string>();
  if (from < 0 || to < 0 || to < from) return out;
  for (const l of ls.slice(from + 1, to)) {
    const m = /^\|\s*(.+?)\s*\|\s*([^|]+?)\s*\|/.exec(l);
    // ⚠ Skip the table's own header and rule rows ONLY. Deliberately narrow: a
    // loose skip is how a malformed row gets swallowed and the gate passes over it.
    if (!m || /^-+$/.test(m[1]) || m[2] === "class") continue;
    out.set(m[1], m[2]);
  }
  return out;
}

for (const d of DOCS) {
  /**
   * ⚠ `NEXT_SESSION_LOCAL.md` is an internal document the public snapshot leaves out
   * (`tools/public-snapshot.mjs`). There, and only there, its five tests skip with that
   * reason; in this tree the helper returns `false` and a missing file fails as before.
   */
  const skip = publicCopySkip(root(""), d.file);
  test(`⚠⚠ ${d.file} — the classification table exists, exactly once`, { skip }, () => {
    const ls = lines(d);
    for (const marker of [d.start, d.end]) {
      const n = ls.filter((l) => l.trim() === marker).length;
      assert.equal(
        n,
        1,
        `${d.file} must carry exactly one "${marker}" line — found ${n}. ` +
          "Without the pair, every assertion below passes over an empty set.",
      );
    }
    assert.ok(ls.indexOf(d.start) < ls.indexOf(d.end), "the start marker must come before the end marker");
  });

  test(`⚠⚠ ${d.file} — VACUITY CONTROL: document and table are both non-empty`, { skip }, () => {
    const ls = lines(d);
    const h = headings(d, ls);
    const c = classified(d, ls);
    /**
     * ⚠⚠ "Every heading is classified" is true FOR FREE of zero headings, and a
     * regex that quietly stops matching — after a heading style changes, or the
     * markers drift together — is exactly how that happens with the gate green.
     */
    assert.ok(h.size >= d.minSections, `only ${h.size} classifiable sections found in ${d.file} — the heading parse has probably broken, not the document`);
    assert.ok(c.size >= d.minSections, `only ${c.size} rows parsed from ${d.file}'s table — the table parse has probably broken`);
  });

  test(`⚠⚠ ${d.file} — every section is classified (the GROWING direction)`, { skip }, () => {
    const ls = lines(d);
    const c = classified(d, ls);
    const missing = [...headings(d, ls).entries()].filter(([k]) => !c.has(k));
    assert.deepEqual(
      missing.map(([, h]) => h),
      [],
      `these sections of ${d.file} carry no row in the classification table:\n` +
        missing.map(([, h]) => `    ${h}`).join("\n") +
        "\n  Add one, and say which it is: PERMANENT (a decision, kept as written),\n" +
        "  LIVE (claims to be true now) or RECORD (true when written, dated).",
    );
  });

  test(`⚠⚠ ${d.file} — every classified section still EXISTS (the SHRINKING direction)`, { skip }, () => {
    const ls = lines(d);
    const h = headings(d, ls);
    const gone = [...classified(d, ls).keys()].filter((k) => !h.has(k));
    assert.deepEqual(
      gone,
      [],
      `these are classified in ${d.file}'s table and no longer exist in it: ${gone.join(" | ")}.\n` +
        "  Delete the rows. A stale entry covering nothing is a hole nobody is watching —\n" +
        "  and if a section was RENAMED or RENUMBERED rather than removed, the table is now\n" +
        "  describing the wrong text, which is worse than describing nothing.",
    );
  });

  test(`⚠ ${d.file} — every class is one of the three, and every RECORD carries a DATE`, { skip }, () => {
    const rows = [...classified(d, lines(d)).entries()];

    const wrong = rows.filter(([, v]) => !CLASSES.some((c) => v.startsWith(c)));
    assert.deepEqual(wrong.map(([k, v]) => `${k}: ${v}`), [], `a class must be one of ${CLASSES.join(", ")}`);

    const undated = rows.filter(([, v]) => v.startsWith("RECORD") && !/\b20\d\d-\d\d-\d\d\b/.test(v));
    assert.deepEqual(
      undated.map(([k]) => k),
      [],
      `these are marked RECORD in ${d.file} and carry no date:\n` +
        undated.map(([k, v]) => `    ${k} — ${v}`).join("\n") +
        "\n  A dated entry ages honestly because the date does the work. An undated one\n" +
        "  claims the current moment forever, which is what produced the twelve.",
    );
  });
}
