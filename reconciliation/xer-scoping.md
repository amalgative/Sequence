# `.xer` — priced, and what a fixture has to contain

⚠⚠ **AMENDED 2026-08-31 — THE EXPORT HALF IS NOW BUILT.** This began as a
scoping note saying nothing was built, and its own §7 is what identified that
export needed no fixture. `file.exportXer` ships. **Import is still unbuilt and
still blocked, for §5's reason.** ⛔ **Nothing written by it has been opened in
P6**, which is what the two asks at the foot of this file are for.
**Price both readings before building either** is this repo's non-negotiable;
this note is that, done, and then acted on.

⚠⚠ **THE BLOCKER IS A FIXTURE AND THIS NOTE EXISTS TO SAY EXACTLY WHY** — not as
a slogan, but as one specific arithmetic dependency named in §5 below. Every
other reason to want a fixture is convenience. That one is correctness.

## What is promised, and by whom

| where | the promise |
|---|---|
| `spec.md` §0.1 | *"`.xer`, MSP XML, CSV and XLSX are **imported and exported**, with an honest fidelity table"* |
| `spec.md` §17.2 | *"XLSX, CSV, PDF, PNG, ICS, MS Project XML, and P6 XER. Export is not a retention hostage"* |
| `spec.md` §17.3 | fidelity report both directions; unmapped fields **preserved as opaque columns** and written back |

⚠ §17.2 is the clause that really points here. *"A customer who wants to leave
can take a working schedule with them"* is aimed at the competitor people are
locked into, and that is Primavera. **CSV, MSP XML and XLSX are complete both
ways.** ⚠ **`.xer` had neither direction when this was written; it has EXPORT
now.** Import is the whole of the remaining gap.

## The shape: XER is `mspXml`-shaped, NOT `xlsx`-shaped

⚠⚠ **This is the finding that most changes the price, and it is the opposite of
the intuition** that the newest importer is the closest model.

`import/csv.ts` owns `importGrid` — header inference, type inference, mapping —
and `import/xlsx.ts` is thin (243 lines) **because a workbook is a grid** and it
hands straight to that seam. **XER is not a grid.** It is a set of related
tables — `PROJECT`, `PROJWBS`, `TASK`, `TASKPRED`, `CALENDAR`, `RSRC`,
`TASKRSRC`, `UDFTYPE`/`UDFVALUE` — with integer foreign keys between them.

So XER follows `import/mspXml.ts` (284 lines), which builds rows, hierarchy,
links and constraints directly and **imports none of `importGrid`**. ⛔ **Anyone
pricing this as "another XLSX" will be wrong by roughly the whole mapper.**

⚠ The one place XER is *cheaper* than XLSX: the container. XLSX needed
`zipRead.ts` (140 lines) and a platform decompressor. **XER is plain
tab-delimited text** — `%T` table, `%F` field names, `%R` row, `%E` end. The
tokenizer is small and has no runtime dependency at all.

## The price, measured against what the finished formats actually cost

| file | lines |
|---|---|
| `import/mspXml.ts` | **284** |
| `export/mspXml.ts` | **393** |
| `import/mspXml.test.ts` | 193 |
| `export/mspRoundTrip.test.ts` | 313 |
| `import/xlsx.ts` (grid seam reused) | 243 |
| `import/zipRead.ts` (container only) | 140 |

**Import ≈ 360 lines** — an `mspXml`-shaped mapper plus ~80 for the tokenizer.
**Export ≈ 400 lines** — an `mspXml`-shaped writer plus a `%T/%F/%R` serialiser.
**Tests ≈ 200–300 each**, and the round trip is one file, as `mspRoundTrip` is.

⚠ **The two directions are NOT equally blocked, and that is the useful half of
this note.** See §6.

## ⚠⚠ 5. WHY THE FIXTURE IS LOAD-BEARING — one arithmetic dependency

**XER stores durations in HOURS** (`target_drtn_hr_cnt`, `remain_drtn_hr_cnt`)
and link lags in hours (`lag_hr_cnt`). Sequence stores **days** (§4.2). So every
duration and every lag needs hours-per-day.

⚠⚠ **MSP XML hands that number over in plain sight and XER does not.**
`import/mspXml.ts` reads `HoursPerDay` straight out of the document and falls
back to 8. In XER the equivalent lives inside **`clndr_data`** on the `CALENDAR`
table — a packed, undocumented, version-dependent blob encoding work patterns
and exceptions. ~~**There is no element to read.**~~

> ## ⛔⛔ **THAT LAST SENTENCE IS FALSE, AND IT IS THE ONE THIS WHOLE NOTE RESTS ON — CORRECTED 2026-09-17**
>
> **`day_hr_cnt` is an ordinary column on `CALENDAR`.** Measured against a real P6
> **5.0** export (`ERMHDR 5.0 2012-10-17`), parsed by `io/import/xerTokens.ts`:
>
> ```
> CALENDAR fields: clndr_id default_flag clndr_name proj_id base_clndr_id
>                  last_chng_date clndr_type day_hr_cnt week_hr_cnt
>                  month_hr_cnt year_hr_cnt clndr_data
> 597  Standard 5 Day Workweek          day_hr_cnt=8
> 794  7-Day Workweek(TENDER CALENDAR)  day_hr_cnt=8   default=Y
> ```
>
> ▶ So an importer reads `day_hr_cnt` off the calendar a task names through its
> own `clndr_id` — **exactly as `mspXml.ts` reads `HoursPerDay`** — and the blob
> never has to be decoded at all. ⚠ **`TASK` carries `clndr_id`**, so this is
> per-task, not one number for the file.
>
> ⚠⚠ **THE CONTRADICTION WAS INSIDE THIS REPO THE WHOLE TIME.** `io/export/xer.ts`
> WRITES `day_hr_cnt` — it is in its own `%F` line for `CALENDAR` — so one half of
> the interchange assumed the field exists while the other half declared it did
> not. Neither had read a real file; that is what this note was right about.
>
> **Three independent readings of the same file agree on 8**, which is what makes
> this a measurement rather than a second guess:
> 1. `day_hr_cnt` = 8 on every calendar;
> 2. `clndr_data`'s own shifts — `s|08:00|f|12:00` plus `s|13:00|f|17:00` = 8h;
> 3. every duration divides cleanly by 8 — 184h→23d, 160h→20d, 200h→25d, 320h→40d.
>
> ⚠ **What is still NOT proven**: every calendar in this file says 8, so nothing
> here shows `day_hr_cnt` TRACKING a calendar that means something else. A file
> with a six-hour day would settle that, and until one turns up the importer
> should cross-check `day_hr_cnt` against the shifts in `clndr_data` and report a
> disagreement rather than silently trusting either.
>
> ▶ **The recommendation below — *"do not write the importer to the spec"* — was
> founded on this paragraph and no longer follows from it.** The arithmetic has a
> source now.

⛔ **So an importer written without a real file must hardcode 8, and this repo
has already shipped exactly that defect once and written it down:** an MSP XML
summary exported `PT240H0M0S`, *a CALENDAR span written into a field that means
WORKING time*. A wrong hours-per-day does not fail — **it rescales every
duration and every lag in the file at once, invisibly, and the result is still a
valid schedule.** `export/mspXml.ts`'s own docblock says this in as many words.

**That is the difference between a fixture that would be convenient and one that
is load-bearing.** Everything else on the list below could be guessed and
corrected later. This cannot, because nothing downstream reports it as wrong.

## 6. What a usable fixture must contain

⚠ **A file exported by P6 from a real programme, not a hand-written one.** A
hand-made `.xer` is written to the same guess the importer would be, which is
this repo's *"when the thing under test is a reader, the writer beside it is the
wrong fixture generator"* in a new costume.

**Load-bearing — the file is worthless without these:**

1. **`CALENDAR` with real `clndr_data`**, including at least one non-default
   working pattern and one exception day. This settles §5 and nothing else can.
2. **`TASK` rows** covering: a normal task, a **milestone** (`task_type` of
   `TT_Mile`/`TT_FinMile`), a **summary/WBS parent**, and a **completed** one —
   so `status_code` and `phys_complete_pct` are observed rather than assumed.
3. **`TASKPRED`** with **all four** `pred_type` values (`PR_FS`, `PR_SS`,
   `PR_FF`, `PR_SF`) and at least one **non-zero, negative** `lag_hr_cnt`.
4. **`PROJWBS`** at least three levels deep, so the hierarchy rebuild is tested
   against something a flat file cannot fake.
5. **`PROJECT`** with a **data date** (`last_recalc_date`) — §5's status date.

**Needed for §17.3's opaque-column promise:**

6. **`UDFTYPE` + `UDFVALUE`** — at least one user-defined field with a value,
   since §17.3 requires unmapped fields survive a round trip.
7. **Constraints** on a task (`cstr_type`, `cstr_date`) — §4.5.
8. **`RSRC` + `TASKRSRC`** — §7.1's typed resources have to map to something.

**Facts about the file itself, which only a real one can answer:**

9. **Encoding.** P6 commonly writes **cp1252, not UTF-8**. Every other importer
   here assumes UTF-8; a `£` or a name with an accent is where that surfaces.
10. **Line endings, and whether a trailing tab distinguishes NULL from empty.**
11. **Which `%F` names the exporting version emits, and in what order** — this
    varies by P6 version, so the mapper must key on NAME, never on position.
12. **The `%T` table order**, and whether forward references occur.

## 7. What could be built with no fixture at all

⚠ **The export half is far less blocked than the import half**, and this is the
option worth knowing about.

- **Export** writes hours from our days, using a project hours-per-day we
  already own — the same value `export/mspXml.ts` already stamps. It needs no
  `clndr_data` **if it emits a default calendar**, which the fidelity report then
  declares as approximated, exactly as the Schedule XML export already declares
  *"no calendar definitions are written; every task carries an 8-hour day"*.
- ⛔ **But an export nobody can open in P6 is not an export**, and only a real
  P6 can say whether ours loads. **A fixture is not required to WRITE the file;
  a P6 installation is required to VALIDATE it.** Those are different asks and
  the queue has been treating them as one.
- **Import** cannot be finished without the fixture, for §5's reason.

## Recommendation

1. **Ask for one real `.xer`** against the checklist in §6 — that unblocks the
   import half completely and is a smaller ask than it looks: one export from
   one real programme covers items 1–8.
2. ⚠ **Separately, establish who can open a `.xer` in a real P6** — the export
   half is blocked on *that*, not on a fixture, and the two have been conflated.
   ✅ **Both are now written as forwardable asks at the foot of this file.**
3. ~~⛔ **Do not write the importer to the spec in the meantime.** A hardcoded 8
   rescales the whole file invisibly, and the tests would pass.~~
   ✅ **LIFTED 2026-09-17 — see the correction in §5.** The importer never had to
   hardcode anything: `day_hr_cnt` is a column on `CALENDAR` and `TASK` names its
   calendar. ⚠ The *reasoning* stands and is worth keeping — a wrong
   hours-per-day rescales the file invisibly and the tests would pass — which is
   why the importer cross-checks the field against `clndr_data`'s shifts and
   reports a disagreement instead of picking one.

⚠ **What this note is NOT.** The table and field names above are from the domain,
not from a file in this tree — there is no `.xer` here to read, which is the
entire point. **Treat every name in §6 as the thing to CHECK against the first
real file, not as something already verified.** The one claim here that is
verified against this repo is §5's: `import/mspXml.ts` reads `HoursPerDay` from
the document, and XER has no equivalent element.

---

# ▶▶ THE TWO ASKS, WRITTEN TO BE FORWARDED

⚠⚠ **These are the only two things standing between here and finished XER
support, and NEITHER HAS ACTUALLY BEEN MADE.** Everything above is analysis;
this section is the artefact — plain enough to paste to a person who has never
seen this repository. **They are separate asks, to different people, of very
different sizes**, and the queue treated them as one for days.

## ASK 1 — one real `.xer` file (unblocks IMPORT)

> Could you send me one `.xer` file exported from P6 — from a real programme
> rather than something built for the purpose?
>
> I only need one, and it does not need to be a big or a current job. What
> matters is that P6 wrote it, because I am trying to read the format and a
> file written by anything else would just be my own guesses handed back to me.
>
> It is most useful if the programme happens to include:
>
> - **a calendar that is not the default** — a shift pattern, or some public
>   holidays marked as non-working. This is the single most important one.
> - **a few activities of different kinds** — a normal one, a milestone, and
>   one that is finished, so I can see how P6 records progress;
> - **relationships other than finish-to-start**, and ideally one with a lag;
> - **a WBS three or four levels deep**;
> - **a user-defined field with something in it**, if the job uses any.
>
> If it has commercially sensitive names in it, renaming the activities is
> completely fine — I am reading structure, not content. Durations, dates,
> logic and the calendar are what I need intact.

⚠ **Why the calendar line is first**: without it there is no way to know how
many hours P6 means by a day in that file, and every duration and lag we read
would be silently rescaled. See §5 above — it is the one blocker that cannot be
worked around.

## ASK 2 — someone with P6, for ten minutes (unblocks EXPORT)

> We now export `.xer` files. Nobody here has P6, so **no file we have written
> has ever been opened in it.**
>
> Could you take one file we produce, try to import it into P6, and tell me
> what happens? A screenshot of the error is just as useful as it working.
>
> Specifically worth checking, if it does open:
>
> - do the **activities land under the right WBS headings**;
> - are the **durations right** — a five-day activity should read five days,
>   not five hours or forty;
> - is the **logic there**, with the right relationship types and lags;
> - do any **names with accents or symbols** come through, or turn to
>   nonsense — we write UTF-8 and P6 usually writes Windows-1252.

⚠⚠ **This needs no fixture and no development.** It is a person, a file and ten
minutes, and until it happens `spec.md` §17.2's promise — *"a customer who wants
to leave can take a working schedule with them"* — is written but unproven. The
export declares its own unverified status in its fidelity report, so nobody is
misled meanwhile, but a declared unknown is still an unknown.

⚠ **Ask 2 is much smaller than Ask 1 and they are independent.** Either can be
answered without the other, and answering Ask 2 alone would close the export
half completely.
