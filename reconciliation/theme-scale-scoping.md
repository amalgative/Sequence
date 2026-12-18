# `theme.scale` — re-scoped by measurement, and it is not 448 sites

⚠⚠ **AMENDED 2026-08-31 — IT IS BUILT NOW.** This began as a scoping note
saying nothing was built, written because the queue's price was for one mechanism
and a different one does nearly all of it for almost nothing. **`theme.scale` is
applied**, `unapplied` is gone from the setting, and the two sections at the foot
record what driving found afterwards — including a defect that reached `main`.
**Price both readings before building either** is this repo's non-negotiable;
this is that, done, and then acted on.

## The setting

`theme.scale`, `number`, **0.75 – 1.75 step 0.05**, marked `unapplied`:

> **Interface size** — *"Scales the chrome — menus, panels, the rail. Not the
> schedule."*

⚠ **"Not the schedule" is the load-bearing half of that sentence** and it is what
rules out the obvious implementation (a root font-size, or a zoom on the whole
app).

## The inherited price, re-derived

The queue said *"125 px literals in `tokens.css` plus 323 inline `fontSize:` in
`.tsx` — 448 sites."* Re-run today: **125** and **324**. So the figure was
right, and the CONCLUSION drawn from it was not — because a count says how much,
never what. **Split by area:**

| where | inline `fontSize:` | is it chrome? |
|---|---|---|
| `ui/` | **291** | yes — this is the chrome |
| `render/` | **30** | **NO — this is the schedule, and it must not scale** |
| `common/` | 3 | yes (the four portalled surfaces) |

⚠⚠ **The architecture already draws the exact line the setting needs.** `ui/`
against `render/` is chrome against schedule, and the 30 sites that must be left
alone are already separated from the 294 that must move. That was invisible in
the number 448.

## The mechanism, settled by driving rather than by argument

Every figure below was measured in the running app at 1440×960, by setting
`zoom` and reading `getBoundingClientRect`, then reverting.

### 1. The three top-level chrome containers — clean

| element | before | at `zoom: 1.25` | after revert |
|---|---|---|---|
| `menubar` | 44 px high | **55** (×1.25 exactly) | 44 |
| rail | 40 px wide | **50** (×1.25) | 40 |
| status bar | 24 px high | **30** (×1.25) | 24 |
| **the grid** | **620 × 623** | **620 × 623 — UNCHANGED** | 620 × 623 |

**That is the setting's promise, delivered by three style bindings.** It
reflowed rather than overlapping: the chrome taking more vertical space shrank
the dock area, which is the correct behaviour.

### 2. Dockview panels — also clean, and this was the doubt

The worry was that `zoom` would desync dockview's pixel layout model. **It does
not**, because dockview pins each panel to `width:100%; height:100%`:

- the panel's own box is **unchanged** (1400 × 232 before, during and after) —
  dockview's geometry is never touched;
- the CONTENT inside scales: a row of text went **19.6 → 24.5 px** (×1.25);
- the scroll container measures correctly in zoomed units: client height
  **232 → 186**, and 232 / 1.25 = 185.6.

So a panel keeps the size the user dragged it to, and its contents grow. ⚠ Each
panel is individually addressable — `dv-groupview` with an `aria-label` — so the
**schedule** panels can be excluded by name.

### 3. Portalled surfaces — the one that looked hardest and is not

`Select`, `ContextMenu`, `Dialog` and `Tooltip` all `createPortal` to the
document root, so they escape any container zoom. **Four surfaces, all in
`common/`.**

⚠⚠ **Their POSITIONING needs no change at all**, which is the finding that
shrinks this job: `getBoundingClientRect` returns **post-zoom viewport
coordinates**. A `File` menu button measured `x 10 → 12.5`, `h 24.8 → 31` under
`zoom: 1.25` — so code that positions a popup from a trigger's rect already
lands in the right place. **Only the portal roots need the same zoom applied, so
the popup renders at matching SIZE.**

## What the job actually is

Not 449 edits. Roughly:

1. A custom property written from `theme.scale`, one subscription. ⛔ **NOT
   `--ui-scale`** — that name was already taken by an abandoned `calc()` pass and
   using it scales the schedule. See the section below. It is `--chrome-zoom`.
2. `zoom` bound on: the menubar, the rail, the status bar, the non-schedule
   dockview panels, and the four portal roots.
3. A guard that the **schedule** views never inherit it — the one rule that
   makes this correct rather than merely working.
4. Tests, and a drive at 0.75 and 1.75 to see what actually breaks at the ends.

## ✅✅ THE RISK IS RETIRED — MEASURED IN WebKitGTK 2.52.5 ON 2026-08-31

⚠⚠ **The risk as written was real and the answer is yes.** `zoom` was unverified
in Tauri's WebKitGTK webview; `CSS.supports('zoom')` returning true in the
Browser pane was **CHROMIUM**, the same unverified-runtime shape as
`DecompressionStream`. Both were checked on 2026-08-31 and both hold.

**Measured against `libwebkit2gtk-4.1.so.0` itself** — a PyGObject
`WebKit2 4.1` harness loading the same shapes offscreen on `:96` — **not through
a rebuild.** The app binary was never touched, so ruling A was never at risk.

⚠ **`CSS.supports("zoom","1.25")` is `true`, and the probe carried both
controls**: `opacity` true, an invented property false. A capability probe whose
positive control is unchecked measures nothing — an earlier `strings` sweep the
same day returned 0 for `DecompressionStream` *and* 0 for its controls, and was
worthless until fixed.

| what | Chromium (this note) | WebKitGTK 2.52.5 |
|---|---|---|
| menubar height | 44 → 55 | **44 → 55** |
| rail width | 40 → 50 | **40 → 50** |
| status height | 24 → 30 | **24 → 30** |
| **the grid** | **unchanged 620 × 623** | **unchanged 620 × 623** |
| trigger rect under zoom | `x 10 → 12.5`, `h 24.8 → 31` | **identical** |
| pinned panel's own box | unchanged 1400 × 232 | **unchanged 1400 × 232** |
| its `clientHeight` | 232 → 186 | **232 → 186** |
| revert | exact | **exact** |

**Every load-bearing number reproduces.** Steps 1–3 of the job above are
unchanged, and `getBoundingClientRect` returning post-zoom coordinates — the
finding that shrank this from 449 edits — holds here too.

### ⛔⛔ WHAT NEITHER THE MEASUREMENT NOR THE PLAN SAW: `--ui-scale` ALREADY EXISTED

⚠⚠ **Found 2026-08-31 by driving, AFTER the feature was built and pushed.**
`tokens.css` already declared `--ui-scale: 1`, commented *"interface size
multiplier (chrome only; set by theme engine)"*, and about **eleven `calc()`
rules read it** — `.dockroot`, `body`, `.menubar`, `.uisel`, `.uisel-label svg`,
`.context-menu .uisel-option`, `.ui-toggle*`. **This is the `calc()` approach
this note priced at 449 sites and rejected, already started and abandoned.**
Nothing ever wrote the variable, so every rule was inert.

⛔ **Two of those eleven are not chrome, despite the comment on line 28.**
`body { font-size: calc(13px * var(--ui-scale)) }` cascades into `render/`, and
`.dockroot` contains the schedule. Writing the variable took the **grid cell font
from 13px to 22.75px** — the setting's own hint says *"Not the schedule"*.
⚠ And the chrome ones **compound** with a zoom: a menu option measured **2.596×**
rather than 1.75×, which is the discrepancy that exposed the whole thing.

✅ **The zoom now reads `--chrome-zoom`** and `--ui-scale` is left exactly as it
was. **Anyone reviving the `calc()` approach must fix `body` and `.dockroot`
first** — they are why it could not simply be switched on.

⚠⚠ **THE LESSON, AND IT IS ABOUT THE GUARD.** The architectural test scans for
the opt-in CLASS under `render/`. This leaked through the **CSS custom-property
cascade**, which carries no class — so the guard was sound and simply not as wide
as the mechanism. **A boundary is only guarded for the routes you thought of**,
and a variable name you did not invent is a route.

### ⚠⚠ The one divergence, and it lands on step 4

**`getComputedStyle().fontSize` does NOT report the zoom in WebKit.** It stays
`19.6` where Chromium reports `24.5`. **The text renders scaled regardless** —
the glyph box went `117.61 → 148.51` wide against an unzoomed twin that stayed
exactly `117.61` — so this is a REPORTING difference, not a rendering fault.

⛔ **A test that asserts scaling by reading computed `fontSize` will pass in the
Browser pane and mean nothing on the desktop.** Measure the glyph box with
`getBoundingClientRect`, and keep an unzoomed twin as the control. That is a
constraint on how step 4's tests are written, not on whether to build.

⚠ **A harness can manufacture a divergence too.** A first pass reported
`clientHeight` unchanged under zoom, contradicting the table above — it had
zoomed an ANCESTOR rather than the pinned panel, which is not the mechanism this
note proposes. Re-run faithfully, it reads 232 → 186. **The engine was never the
thing that differed.**

⚠ A second risk, named but not measured: anything inside a zoomed subtree that
does its own geometry arithmetic will read zoomed coordinates. **The heavy
geometry — the Grid and the Gantt — is NOT zoomed**, which is why this looks
survivable, but the panels have interactive parts and they have not been driven
at a non-default scale.
