/**
 * DOCUMENT AUDIT — check only the parts that CLAIM TO BE TRUE NOW.
 *
 * ⚠⚠ The first version of this flagged 33 findings and most were nonsense: these
 * documents are newest-first DATED RECORDS, and an old entry quoting an old count
 * is correct — it claims what was true on its day. A checker that ignores the
 * boundary reports the archive as drift. ⛔ Its control passed throughout, because
 * the control tested path existence while the SEMANTICS were wrong.
 *
 * Live regions:
 *   NEXT_SESSION.md        — above "# ▶ EVERYTHING BELOW THIS LINE IS A DATED RECORD"
 *   HANDOFF.md             — the first "## " entry only (newest-first)
 *   NEXT_SESSION_PROMPT.md — the whole file; it has NO boundary, by design
 *   MUTATION_SURVIVORS.md  — the intro, down to the first sweep heading
 */
import { readFileSync, existsSync } from "node:fs";

const rec = JSON.parse(readFileSync("MUTATION_SURVIVORS.json", "utf8"));
const rows = rec.survivors.length;

const liveOf = (doc) => {
  const text = readFileSync(doc, "utf8");
  const lines = text.split("\n");
  if (doc === "NEXT_SESSION.md") {
    const i = lines.findIndex((l) => l.startsWith("# ▶ EVERYTHING BELOW THIS LINE IS A DATED RECORD"));
    return lines.slice(0, i < 0 ? lines.length : i).join("\n");
  }
  if (doc === "HANDOFF.md") {
    const starts = lines.map((l, i) => (l.startsWith("## ") ? i : -1)).filter((i) => i >= 0);
    return lines.slice(0, starts[1] ?? lines.length).join("\n");
  }
  if (doc === "MUTATION_SURVIVORS.md") {
    const i = lines.findIndex((l) => /^#{2,3} .*SWEEP/.test(l));
    return lines.slice(0, i < 0 ? lines.length : i).join("\n");
  }
  return text;
};

// --- controls: the live region must be found, and must be smaller than the file
const controls = [];
for (const doc of ["NEXT_SESSION.md", "HANDOFF.md", "MUTATION_SURVIVORS.md"]) {
  const whole = readFileSync(doc, "utf8").length, live = liveOf(doc).length;
  if (live >= whole) controls.push(`${doc}: live region is the WHOLE file — the boundary was not found`);
  if (live === 0) controls.push(`${doc}: live region is empty`);
}


if (!existsSync("tools/mutation-sweep.mjs") || existsSync("tools/nope-does-not-exist.mjs")) {
  controls.push("the existence check itself is broken");
}
if (controls.length) { console.log("⛔ CONTROLS FAILED, refusing to report:"); controls.forEach((c) => console.log("   " + c)); process.exit(2); }

const findings = [];
const DOCS = ["NEXT_SESSION.md", "HANDOFF.md", "MUTATION_SURVIVORS.md", "NEXT_SESSION_PROMPT.md"];
// ⚠ Other repositories are referenced by name on the same line; their paths are
// not ours to resolve.
const OTHER = /amalgative\.com|amalgative-support|sequence-artefacts/;
// ⚠ A line that QUOTES a past wrong figure in order to correct it is not drift —
// it is the record doing its job. Without this the audit reports every
// "this said X and was wrong" note as a finding.
const SELF_CORRECTION = /\bsaid\b|\bstale\b|\bcarried\b|\bsuperseded\b|\bwas wrong\b|\bfor a whole session\b/i;

/**
 * ⚠⚠ **A FIGURE UNDER A DATED MEASUREMENT STAMP IS HISTORY, NOT A LIVE CLAIM.**
 *
 * `NEXT_SESSION.md` and `NEXT_SESSION_PROMPT.md` both open with *"RE-MEASURED AT THE CLOSE OF
 * 2026-09-04"* and then quote that day's counts. **Those sentences are CORRECT** — they say what
 * was true on a named date, which is exactly what this file's header says a dated record does.
 * Reported as drift they were unfixable: rewriting them to today's numbers would FALSIFY dated
 * history, and leaving them meant three findings forever. Ruled 2026-09-09: teach the AUDIT.
 *
 * ⛔⛔ **THE RISK IS OVER-SUPPRESSION, AND IT IS THE WHOLE DANGER OF THIS RULE.** A checker that
 * goes quiet whenever a date appears anywhere nearby silences the drift it exists to catch, and
 * would do so INVISIBLY — a clean run and a blind run read identically. So the stamp must be
 * DELIBERATE: an ISO date and a measurement verb **on the SAME LINE**, within the six lines above
 * the figure. A date merely mentioned in passing does not qualify, and neither does a verb
 * without one.
 * ⚠ Both directions are asserted below before anything is reported — an undated stale figure must
 * still be CAUGHT, or this rule has replaced the audit with a rubber stamp.
 */
const ISO_DATE = /20\d\d-\d\d-\d\d/;
const MEASUREMENT_STAMP = /re-?measured|measured|verified|as of|at the close of/i;
const datedSnapshot = (lines, n, back = 6) =>
  lines.slice(Math.max(0, n - back), n + 1).some((l) => ISO_DATE.test(l) && MEASUREMENT_STAMP.test(l));

/**
 * ⛔⛔ **THE SUPPRESSION IS ASSERTED IN BOTH DIRECTIONS, OR IT IS NOT TRUSTED.**
 * A one-directional check — "the dated line is skipped" — would pass with `datedSnapshot`
 * hardwired to `true`, which silences the whole audit and still prints "controls ok".
 * `NEXT_SESSION_PROMPT.md` records the rule this obeys: *give every scan a known positive and
 * assert it finds it.*
 */
{
  const dated = ["⚠⚠ RE-MEASURED AT THE CLOSE OF 2026-09-04, ON THE HOST: suite 3496 / 0 / 0", "", "record 207 open · 55 equivalent"];
  const undated = ["Some prose with no stamp at all", "", "record 207 open · 55 equivalent"];
  const nearbyDateOnly = ["A release was tagged on 2026-08-27 and nothing is published", "", "record 207 open · 55 equivalent"];
  if (!datedSnapshot(dated, 2)) controls.push("dated-snapshot control: a stamped figure was NOT recognised as history");
  if (datedSnapshot(undated, 2)) controls.push("dated-snapshot control: an UNDATED figure was treated as history — the audit would go blind");
  if (datedSnapshot(nearbyDateOnly, 2)) controls.push("dated-snapshot control: a bare date with no measurement verb suppressed a live figure");
}

for (const doc of DOCS) {
  const live = liveOf(doc);
  // ⚠ A sibling repository is usually named a line or two ABOVE the path it owns,
  // not on the same line — `tools/deploy.mjs` sits under a paragraph about
  // `amalgative.com`. A single-line filter reports it as a missing local file.
  const liveArr = live.split("\n");
  for (const [n, line] of liveArr.entries()) {
    const near = liveArr.slice(Math.max(0, n - 3), n + 2).join("\n");
    if (OTHER.test(near)) continue;
    for (const m of line.matchAll(/(?:^|[\s`("'])((?:src|tools)\/[A-Za-z0-9_./-]+\.(?:ts|tsx|mjs|json|html))/g)) {
      if (!existsSync(m[1])) findings.push(`${doc}: LIVE text names a path that does not exist — ${m[1]}`);
    }
  }
  // ⚠ Line-aware rather than joined: a suppression has to know WHICH line a figure sits on to
  // ask what stands above it. The joined form could only ever filter line by line anyway.
  for (const [n, raw] of liveArr.entries()) {
    if (SELF_CORRECTION.test(raw)) continue;
    if (datedSnapshot(liveArr, n)) continue;
    for (const m of raw.matchAll(/(\d+) open [·|] (\d+) equivalent/g)) {
      if (Number(m[1]) !== rec.open || Number(m[2]) !== rec.equivalent) {
        findings.push(`${doc}: LIVE text quotes "${m[1]} open · ${m[2]} equivalent"; the record holds ${rec.open} open · ${rec.equivalent} equivalent`);
      }
    }
    // ⚠ Only the RECORD HEADER's own shape — "· N rows" — not any "N rows" in
    // prose. The greedy version flagged "17 rows in five actions", which is a
    // survivor subset, and the paginator table's "33 rows lost one".
    for (const m of raw.matchAll(/[·|] (\d+) rows\b/g)) {
      if (Number(m[1]) !== rows) findings.push(`${doc}: LIVE text quotes "${m[1]} ${m[0].split(" ")[1]}"; the record holds ${rows} rows`);
    }
  }
}

const tally = {};
rec.survivors.forEach((r) => (tally[r.status] = (tally[r.status] ?? 0) + 1));
for (const k of ["open", "equivalent", "unmounted", "unreachable", "closed", "gone", "refused"]) {
  if ((tally[k] ?? 0) !== (rec[k] ?? 0)) findings.push(`MUTATION_SURVIVORS.json: header ${k}=${rec[k] ?? 0}, rows say ${tally[k] ?? 0}`);
}

console.log("controls ok — live regions located and smaller than their files\n");
if (!findings.length) console.log("✅ no drift in the LIVE regions");
else { console.log(`⛔ ${findings.length} findings in LIVE text:`); findings.forEach((f) => console.log("   " + f)); }
