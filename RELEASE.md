# Amalgative Sequence — release roadmap

> **This product is at `0.6.3`, channel `beta` (`0.6.3 B`, released 2026-10-01).
> The next release is `0.6.4 B`.** The authoritative source is `version.json` in
> this directory; everything else is generated from it by `npm run version:sync`.
> Run `git status -sb` and `cat version.json` before trusting any number written
> down here — this line said `0.5.0` through four published releases.

## The ladder to 1.0

⚠ **Every iteration ships, as the next patch** (owner, 2026-09-22: *"we just
release it with the next version"*). So the version column below no longer names
the release that opens a wave: `0.6.1 B`, `0.6.2 B`, `0.6.3 B` and `0.6.4 B` are
all patches inside the wave the family is in, and a wave opens at whatever
version is next when its gate is met. The wave is family-level (see below).

⚠⚠ **From `0.6.4 B` Sequence is open source (Apache-2.0) and its builds do not
expire** (Luke, 2026-10-10: no start-up agreement, no beta expiry). `version.json`
no longer carries `expiryDays` or `betaWave` — `tools/version-sync.mjs` refuses
either — and `tools/release.mjs` refuses to cut unless the compiled-in licence is
Apache-2.0 and the root `LICENSE` and `NOTICE` match it (`tools/licenceGuard.mjs`).

| Wave | Version | Gate |
|---|---|---|
| **W1 — now** | `0.5.0 B1` … `0.6.3 B` published; `0.6.4 B` next | shipped; 120-day expiry through `0.6.3 B`, none from `0.6.4 B` (open source) |
| **W2** | the next patch when the gate is met | signing + updater — ⚠ the updater and its signed update feeds ship already (`0.6.x`), and from `0.6.4 B` the app checks by itself; declaring the wave is a family call, with the Windows and macOS code-signing gates below still open |
| **W3** | the next patch when the gate is met | partials closed or reclassified |
| **W4** | the next patch when the gate is met | field feedback, no new scope |
| **Freeze** | `0.9.0 B1` | feature complete; `npm run surface` diff empty |
| **RC** | `1.0.0 RC1` | entity name (G5); ⚠ the solicitor review (G4) was written for the EULA, which Apache-2.0 replaced at `0.6.4 B` — what review remains is a family call |
| **1.0** | `1.0.0 R` | the release channel, nothing shipped knowingly broken — ⚠ no expiry to remove and no EULA to swap: both went at `0.6.4 B` (open source, Apache-2.0) |

⚠ **RC is numbered at the version it becomes** (`1.0.0-rc.1`, displayed
`1.0.0 RC1`), not at `0.9.x`. `0.9.0` is never released — it is the freeze.

## What must be resolved

### The roster — every entry the registry does not call `shipped`

⚠⚠ **This table is CHECKED against the registry** by `npm run release:doc`, which
`npm run release` runs. It exists because this file said `sequence.exportSchedule`
was `planned` and *"today a programme leaves only as a drawn plot"* for long
enough for it to be read that way — while the registry had it `partial` with the
gap *"CSV, iCalendar and .xlsx all ship"* and `file.exportCsv`,
`file.exportXlsx` and `file.exportIcs` were all registered actions in this repo.
**Nothing compared the two files.** A session reading that row would have gone
and built an exporter that already existed.

⚠ The state words below are the REGISTRY'S, not this file's opinion. Where they
disagree the registry wins and this table is the thing that is wrong — it is
`status.json` that the docs build evidence-checks against the source.

<!-- release-doc: state=partial -->

| `partial` — must be closed or reclassified before Freeze | |
|---|---|
| `sequence.plot` | `deferredGap` — ⚠ **RULED 2026-08-19.** The brand-typeface half is BUILT. What is left is CJK, and it is **not a missing font**: every CJK face on a typical machine is a `ttcf` of `OTTO` (CFF), which needs a second emitter path (`/FontFile3`, `CIDFontType0`) beside the TrueType one. |
| `sequence.permissions` | `settled` — permanently partial by ruling; the enforcement seam is architecture (invariant 6) and can only be stated |
| `sequence.annotations` | `deferredGap` — the imagery BOUNDARY and the template annotation layer |
| `sequence.automation` | Trigger, condition, action rules and workflow requests run in-app; server-side email delivery waits on external SMTP |
| `sequence.search` | Multi-sheet project search, filters, saved searches, and find/replace shipped; server-indexed history/comments search stays partial |

<!-- release-doc: state=not-planned -->

| `not-planned` | |
|---|---|
| `sequence.no.accounting` | §8's `[SCOPE SETTLED — 2026-07-29]` |
| `sequence.no.documentStorage` | §10.5, and already load-bearing for `sequence.annotations` |
| `sequence.no.targetDateSolving` | §5.6's own argument |

<!-- release-doc: end -->

**W3's gate is "partials closed or reclassified".** ⚠⚠ **As of 2026-08-20 all
six are sorted and SEQUENCE HAS NONE LEFT** — `sequence.outputTemplates`, the last
and the XL one, is `shipped`. Family-wide the gate stands at **3 still to
close**, and none of them is this product's. The sections below are the
REASONING — the roster above is the state.

⚠ `sequence.plot` was sorted by RULING, not by building CJK — which is what
"closed *or reclassified*" means and is exactly how the four before it went. It
is recorded in the registry as well (`amalgative-support` `0114441`), so this
file and the registry agree. ⚠ Nothing would have TOLD you if they did not:
`release:doc` compares STATES, and a `deferredGap` is a mark within an entry.

### Partial — must be closed or reclassified before Freeze

⚠ **SIX partials as of 2026-08-19 (late)**, down from eight. The count first went
UP, from one to eight, when six §12 output-template entries registered `shipped`
were corrected the same day — the registry getting more honest, not the product
getting worse. Two have since closed:

| closed | |
|---|---|
| `sequence.palettes` | the print-safe / mono variant now re-maps rich fills, not solids alone — and monochrome holds a fill's own two colours apart, or a hatch resolves to one grey and disappears |
| `sequence.barStyles` | gradient, hatch and pattern now apply to every §12.7 shape, each clipped to its own outline. ⚠ The SCREEN had drawn them correctly all along, so this was a page disagreeing with the app it was exported from |
| `sequence.exportSchedule` | shipped — CSV, iCalendar and .xlsx data export ship (distinct from `sequence.scheduleInterchange`) |
| `sequence.scheduleInterchange` | shipped — CSV, XLSX, Schedule XML, and XER import/export ship |

⚠⚠ **Both were BRANCH-SHAPED gaps — the kind no `absent` probe can ever
watch** — which is why closing them was worth doing ahead of larger items: they
were the two entries that could go stale in silence.

### ⚠⚠ The 2026-08-20 ruling — `sequence.calendars`, registered and CLOSED the same day

§4.1's working calendars had **no registry entry at all** — 37 Sequence entries
and not one covered them. It was registered `planned` in the morning and is
`shipped` by this evening, because the gap it described was closed the same day.

⚠⚠ **The gap was worth registering even so.** The engine had implemented
calendars from the beginning — prefix-sum index, both-direction exceptions,
per-row precedence, hours-per-day — and `scheduleSheet(sheet, calendars?)` had
seven callers, none of which passed the argument. **Every programme this product
scheduled ran Monday-to-Friday with no exceptions**, and nothing in the registry,
the roadmap or the menu said so; `Schedule ▸ Calendars…` was greyed, honestly,
and read as "not built yet" rather than "the engine is right there".

⚠ The `absent` probe added with the entry caught its own gap closing, by name,
within hours. It is gone now — `absent` means nothing on a `shipped` entry — and
`evidence` names `calendarsFor`, the caller-side link whose absence WAS the
defect, rather than a symbol that existed throughout.

⚠ **Per-ROW calendars are NOT built and are not recorded as a gap here.** §4.1
specifies them and the engine implements them, but a row names its calendar
through a `calendar` COLUMN and nothing in this product can add a column. The
limit is recorded on `ROADMAP.md` row 1.1 and against `column.insert`, which is
where somebody looking for it would go.

---

### ⚠⚠ The 2026-08-20 ruling — `sequence.outputTemplates` is CLOSED

§12.11's layout designer is built and the entry is `shipped`. **Sequence has no
unsorted W3 partial left.**

⚠ What §12.11 actually REQUIRES is one sentence — *"The designer is WYSIWYG.
What the layout designer shows is what plots, at the same page size, with the
same fonts and the same pagination"* — and that was already true by
construction: the preview and the PDF consume the same `PlottedPage[]` from one
`plot()` call. The gap was its own sentence, *"nothing on the page can be
positioned or dragged"*, and it is now false.

| built | |
|---|---|
| op identity + selection | a drawn op carries the id of the model thing that produced it; a click selects it |
| annotation drag | the inverse of `resolveAnchor` in the page under the pointer, so it edits the TEMPLATE; clamped, and it never changes an anchor's kind |
| page scope | an annotation can be confined to one sheet of a tiled plot |
| region resizing | the grid/timeline split and both bands, by dragging their edges, clamped so the plot body cannot vanish |

⚠⚠ **What is left was NOT recorded as a gap, deliberately.** Re-docking a band
to the sheet's other edge, and dragging a callout's `to` end separately, are
both things §12.11 and §12.9 are silent about. **A gap recorded from silence is
the 2026-08-18 failure** that struck schedule interchange from the roadmap and
had to be reverted — and a `deferredGap` naming something the spec never asks
for is the same mistake wearing a marker.

⚠ The entry's `evidence` moved. It grepped `template.ts` for `shippedTemplates`,
which existed throughout the partial period and would have passed in both states
— a guard watching nothing. It now names `moveAnchor` in `ui/output/drag.ts`, a
symbol that exists only because the gap closed, and renaming it makes
`verify.mjs` fail by name. ⚠ The `absent` probe was REMOVED: `absent` means
nothing on a `shipped` entry.

---

### The reclassification pass, 2026-08-19 — rulings, not a sweep

`spec.md` specifies every remaining clause, so **none of them is a refusal**.
The question W3 actually asks is whether each is in **1.0**, and this file
already answers what 1.0 means: not everything in the spec, but nothing
shipped knowingly broken. (Written when 1.0 also meant the expiry removed and a
release EULA; open source at `0.6.4 B` settled both — see *What 1.0 means here*.)

| ruling | |
|---|---|
| `sequence.outputTimescale` — media underlays | **Deferred past 1.0.** Waits on §6.6's media layer (`ROADMAP.md` 6.13, not started, L) |
| `sequence.exportSchedule` — the subscribable feed | **Deferred past 1.0.** Waits on a live-artifact path: §14.3's published links exist but serve a **frozen** artifact |
| `sequence.annotations` — imagery | ⚠⚠ **A BOUNDARY, like permissions.** D13 resolved document storage to a distinct product, **Amalgative Storage**; `plan.md` A8 — *"Sequence does document control, the server does document storage."* Building an asset store here would be the bug |
| `sequence.annotations` — a page-anchored **logo** | ⚠ **Excluded from that boundary by ruling: it is 1.0 work.** Branding of a few kilobytes carried as template data (invariant 5) is not a document. This is the one new build item the pass produced |
| `sequence.annotations` — the north point | **A real gap and depends on nothing.** §12.9 names it; it is simply not built |
| `sequence.outputTemplates` — no layout designer | **NOT a reclassification candidate** *(and it was not reclassified — it was BUILT, 2026-08-20)*. §12.11: *"The designer is WYSIWYG. What the layout designer shows is what plots"* — the spec assumes one exists, so the pass was right to refuse to rule it away. ⚠ The entry closed by building selection, annotation drag, page scope and region resizing; see the 2026-08-20 `sequence.outputTemplates` ruling ABOVE |
| `sequence.plot` — Latin-1 PDF text | **A genuine gap, and the one with real user harm.** Not blocked on anything but effort |

⚠ The registry gained a `deferredGap` marker to record the first two
(`amalgative-support` `06f7de1`): a gap that is real, closeable in principle and
not in this release — which neither `settled` (never closeable) nor a plain
partial (work somebody should do) could express. It requires `waitingOn` and
`target`, and **claims the whole REMAINING gap is postponed**, so
`sequence.annotations` carries neither flag.

⚠⚠ **Two stale attributions fell out of the pass.** The QR code was recorded as
waiting on "Phase 4" — but Phase 4's row 4.13, published read-only links,
shipped 2026-07-31. The real blocker is that those links are FROZEN, which is the
same substrate the ICS feed needs. **Two entries named one blocker and one
described it wrongly**, which is what a ruling pass catches and a status sweep
does not.

### What the pass then produced, and it is built

The ruling created two build items rather than only reclassifying, and both
landed the same day:

| | |
|---|---|
| **a north point** | §12.9's one clause depending on nothing, with an authored bearing — a compass that can only point up is a decoration |
| **a page-anchored logo** | template data, and ⚠⚠ **the boundary is now CHECKABLE rather than stated**: a stored image is capped at 512 KB, normalised to the one PNG form a PDF can embed before it is ever stored, and read back through the plotter's own reader before it is accepted |

`sequence.annotations` therefore reclassified too — what is left in it is the
imagery BOUNDARY and the deferred QR, and nothing else.

**W3 then: 5 still to close across the family** (was 8), and **Sequence's were
just `sequence.plot` and `sequence.outputTemplates`.** ⚠ Both are sorted now —
`sequence.plot` by the CJK ruling on 2026-08-19, `sequence.outputTemplates` by
building the designer on 2026-08-20. This paragraph is kept as the state it
described on the day; the roster at the top is the live one.

⚠ Closing them found **two pre-existing defects in the rectangular path that
already shipped**, both invisible to the suite and to every grep, both found by
rasterising the artifact: a duplicate `fill` attribute that made any SVG
containing a gradient invalid XML (PNG export failed outright; the preview drew
the bar as an empty outline), and a `dots` pattern that painted nothing in any
plotted artifact while drawing correctly on the canvas. **The lesson is the
standing one — look at the OUTPUT, not the log.**

#### `sequence.permissions` — RECLASSIFIED 2026-08-19, and it stays `partial`

**Ruling: the enforcement seam is ARCHITECTURE and must be stated, not fixed.
The entry stays `partial` with a gap that says so.**

⚠ This supersedes the earlier recommendation on this row, *"state as
authored-only for 1.0"*. That reading was right about the banner and wrong about
the word: **"authored-only" implies the authoring is complete, and it is
bounded.** Checked against the source rather than the roadmap:

| | |
|---|---|
| built | §14.1's six roles as a capability matrix, scope precedence, §14.2 dynamic views with per-column show/edit grants, row-filter authoring, §14.4 exposure counts, grant reporting (`effectiveRole`, `explainVerdict`), workspace persistence, push/pull to the admin API, §14.3 published links |
| a BOUNDARY, not a gap | **Enforcement is server-side by invariant 6.** `docs/hosting.md` §2.6: *"a client-side filter would be a UI convenience wearing a permission's clothes."* Building it here would be the bug |
| a BOUNDARY, not a gap | **Group MEMBERSHIP is not held here.** A grant can name a group; who is in it comes from identity, which Sequence does not own. The panel's `groups` box is an *effective-role explainer*, not authoring |
| a real limitation | `permission.push` **replaces the whole set** — two admins pushing at once means last write wins and **the loser is not told** |
| not built | seat/tenant admin, and push is admin-token-gated until a server can authenticate a person |

⚠⚠ **The panel is already honest and should not be softened**: *"These rules are
enforced by the SERVER, not by this app… A schedule with no room, or a copy of
the file, carries no restrictions at all: anyone holding it has the whole
thing."* That sentence is the most important one in the feature, and the registry
gap should carry it too — the registry is where a reader checks what a claim
actually covers.

### On the planned entries

⚠⚠ **This section used to carry a table that said `sequence.exportSchedule` was
`planned` and that "today a programme leaves only as a drawn plot".** Both were
false: the registry has it `partial`, and CSV, iCalendar and .xlsx have all
shipped. The likely cause is the collision `HANDOFF.md` already warns about —
`sequence.exportSchedule` is the DATA export, `file.exportSchedule` is §17's
interchange, and they sit at opposite ends of shipped-to-deferred. The roster
above is now the single place a state is written down, and it is checked.

`sequence.documents` and `sequence.automation` are both XL and neither is started.
**Defer both.** `sequence.outputPacks` is the other planned entry and is not 1.0 work.
⚠ `sequence.scheduleInterchange` stood beside it here as "planned … not 1.0 work" until
2026-09-23. Both halves were wrong: it had shipped in part since `0.5.2`, and keeping
§0.1's interchange promise in full IS a 1.0 condition (`plan.md` §7.11, condition 2).

### `not-planned` — done 2026-08-19, and the method matters more than the entries

Sequence now has **three** refusals and one recorded deferral.

⚠⚠ **THE ADVICE THIS SECTION USED TO GIVE WAS WRONG, AND FOLLOWING IT WOULD HAVE
INVENTED REFUSALS.** It said to go through `ROADMAP.md`'s Phase 6 and *Beyond*
and mark what is genuinely refused. **That list contains none.** Every item is
`[OPEN]` or scope-limited in `spec.md`: forensic delay analysis is *"out of scope
for **v1**"*, the native field app is *"[OPEN], deferred until the responsive
surface"*, multi-currency is `[OPEN]`, finance posting is *"[OPEN] and
deliberately not promised"*, SSO and cross-project logic are open questions in
§19's table. Marking any of them refused is precisely what happened on
2026-08-18 and had to be reverted.

**The refusals are in the spec's PROSE**, and two were already ruled and dated —
recording them decided nothing:

| | |
|---|---|
| `sequence.no.accounting` | §8's `[SCOPE SETTLED — 2026-07-29]`: scope ends at a certified claim; no ledger, invoice, tax treatment or payment run, and never the system of record for money that has moved. §8.8: *"reconciliation is the whole of the thing this section refuses to become"* |
| `sequence.no.documentStorage` | §10.5: *"Sequence does document CONTROL. It does not do document STORAGE."* No folder tree, no sync client, no document-management server. `plan.md`'s risk table says *"say no early"* |
| `sequence.no.targetDateSolving` | §5.6: *"probably should not exist — automatic compression produces programmes nobody believes"*. ⚠ Recorded WITH its deliberate alternative, the compression assistant, so the refusal is not a hole |
| `sequence.no.editablePptx` | ruled **deferred**, not refused, though §12.11 offers both. The argument against is recorded with it |

⚠ **A refusal needs a ruling and a place the reader can go instead.** The two
that read best are the ones naming what DOES own the job — the collaboration
server and Redline for documents, the compression assistant for target dates.

### Documentation

Sequence has **17 documentation pages** as of 2026-08-18, one per shipped panel.
⚠ They were written from THIS REPO'S SOURCE, so several gaps are now stated
publicly — close one and the page saying it is open becomes wrong. See
`HANDOFF.md` for the list.

## How this file relates to the others

| File | Answers |
|---|---|
| **`RELEASE.md`** (this) | What version is next, and what gates it |
| ``ROADMAP.md` and `ROADMAP_NOTES.md`` | What is built and what is not |
| `amalgative-support/site/status.json` | The PUBLISHED truth — evidence-checked against this repo on every docs build, and now checked against THIS file by `npm run release:doc`. ⚠ That check used to run in one direction only, which is how the roster above came to be wrong |
| `../Amalgative Licence Startup Eula/PLAN.md` | The cross-product hub: waves, signing, the critical path |

⚠ **The wave is family-level** (`version.json`'s `betaWave` until `0.6.4 B`). The
wave a build belongs to is set across all three products at once; the version number is this product's own. That is why
the ladder below has this repo's numbers and the wave names are shared.

⚠ **Do not edit `version.json` by hand to release.** `npm run release <bump>`
runs six gates first. `node tools/version-sync.mjs --check` is the first step of
`npm test` for the same reason.

## Cross-cutting gates — none of these are this repo's to fix alone

| | Blocks |
|---|---|
| minisign keypair (C1) | every wave from W2 |
| DreamObjects bucket `dl.amalgative.com` (C2) | every wave from W2 |
| Windows OV code-signing certificate | Windows builds |
| Apple Developer enrolment + a macOS runner | notarized macOS builds |
| Exact entity name (G5) — the copyright holder `LICENSE`'s notice and `NOTICE` name; ⚠ the solicitor review of the EULA (G4) lost its subject at `0.6.4 B`, when Apache-2.0 replaced the EULA | RC → 1.0 |

## What 1.0 means here

1.0 is not "everything in the spec". It is: **the release channel, and nothing
shipped is knowingly broken.** Anything deferred past it is listed above as
deferred, not as missing.

⚠ This said *"the beta expiry is removed, the EULA switches from beta text to
release text"* until 2026-10-13. Both happened earlier and differently: from
`0.6.4 B` Sequence is open source under Apache-2.0 (decided 2026-10-10), so no
build expires and there is no EULA to switch — 1.0 changes the channel, not the
licence.
