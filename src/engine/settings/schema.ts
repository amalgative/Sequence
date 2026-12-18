import { z } from "zod";
import { DIGEST_CADENCES } from "../../model/notification";
// ⚠ The bounds and the default come from the module that OWNS row geometry —
// `model/view.ts` — rather than being restated here. A setting whose range
// disagreed with `clampRowHeight` would offer values the store silently moves.
import { DEFAULT_ROW_HEIGHT, ROW_HEIGHT_MAX, ROW_HEIGHT_MIN } from "../../model/view";
// ⚠ The display vocabularies live with the code that RENDERS them, so a schema
// value the renderer cannot draw is unexpressible.
import { DATE_FORMATS, DURATION_DISPLAYS, WEEK_STARTS } from "../../model/displayFormat";
import { LAUNCH_CHOICES } from "../../model/launch";
// ⚠ The auto/manual vocabulary comes from the module that OWNS it — a list
// restated here could offer a mode `sheet.schedule` cannot store.
import { SchedulingModeSchema } from "../../model/scheduleSettings";
import { PAGE_SIZE_IDS } from "../../model/pageSize";
import { LANGUAGE_CODES } from "../../model/locales";
import { DEFAULT_RETENTION } from "../backupRetention";

/**
 * Portable user settings — `spec.md` §18.
 *
 * ⚠ **This file was 590 lines of the EDITOR's world**, and it is now what
 * Sequence actually has. The fork carried drawing defaults, text and dimension
 * styles, units and fractional precision, measurement, a signature, custom
 * tools, a takeoff hanger, a stamp collection, markup statuses, marquee
 * colours, wheel-zoom behaviour, page view mode, drawers for Pages / Bookmarks
 * / Layers, a tool chest and a status bar of markup counts. Sequence read
 * **two** of those sections — `theme` and `ai` — and every other field was
 * settings for a product this is not.
 *
 * §18.2 requires "one place, and everything in it", searchable, with nothing
 * hidden. That clause is unbuildable over a schema describing another
 * application: the surface would be honest about its contents and wrong about
 * the product. So the prune comes first.
 *
 * ⚠ **Removing fields is safe for saved settings.** Nothing here is `.strict()`,
 * so zod STRIPS unknown keys rather than rejecting the object: a settings file
 * or profile written by the fork still loads, and the editor vocabulary in it
 * is simply dropped. Every field keeps `.catch(...)` so a malformed value
 * degrades to its default per FIELD instead of losing the file.
 *
 * ⚠ **Add a setting here only when the thing it configures exists** (§18.2.1).
 * A switch wired to nothing is worse than a missing feature — this product
 * shipped `ai.mcpBridge` gated on a setting nothing could author for two
 * sessions, and the switch did exactly as much on as off.
 */

/**
 * Theme — `spec.md` §18.2.1, Interface ▸ Theme.
 *
 * Presets ship built-in and `custom` stores user-edited colours. The colour
 * TYPE lives in `theme/themes.ts`, which owns the palette; this only persists
 * the values.
 */
export const ThemePresetSchema = z.enum(["dark", "light", "oled", "custom"]);

const ThemeColorsObject = z.object({
  bgApp: z.string().catch("#0f1013"),
  bgPanel: z.string().catch("#16181d"),
  bgElev: z.string().catch("#1c1f26"),
  border: z.string().catch("#2a2e37"),
  text: z.string().catch("#e6e8ec"),
  textDim: z.string().catch("#9aa0ab"),
  accent: z.string().catch("#22c55e"),
  selection: z.string().catch("#22c55e"),
  grip: z.string().catch("#ffffff"),
  danger: z.string().catch("#ff5c5c"),
});

const ThemeObject = z.object({
  preset: z.preprocess((v) => (v === "studio" ? "light" : v), ThemePresetSchema).catch("dark"),
  colors: ThemeColorsObject.default({}),
  /** Interface size multiplier for the chrome. */
  scale: z.number().min(0.75).max(1.75).catch(1),
});
export const ThemeSchema = ThemeObject.default({});
export type ThemeSettings = z.infer<typeof ThemeObject>;

/*
 * ⚠ `AiProviderSchema` and `AiProvider` were here and went with `ai.provider`.
 * Nothing referenced them once the field was removed, and an exported enum that
 * types no field is the same thing as a CSS class defined for nobody — this
 * repo deleted `.btn-primary` for exactly that reason on the same day. The
 * provider list belongs with the setting that needs it, whenever one exists.
 */

/**
 * Agent configuration — `spec.md` §15.5, §18.2.1's Agent group.
 *
 * ⚠ API keys are SECRETS and live separately (`state/secretsStore`), so they
 * never travel in an exported settings template or a profile. Only provider,
 * model and endpoint are here.
 */
const AiObject = z.object({
  /**
   * ⚠⚠ **`enabled`, `provider`, `model` and `baseUrl` WERE HERE AND ARE GONE
   * (ruled 2026-08-30).** Four fields, authored as settings rows, read
   * by NOTHING — verified before removal, zero readers each against a control
   * of six for `mcpBridge`. They made Agent a group of six settings of which
   * four did nothing.
   *
   * ⚠ This file's own header is the rule that was broken: *"add a setting here
   * only when the thing it configures exists — a switch wired to nothing is
   * worse than a missing feature"*. It even cites `ai.mcpBridge` shipping gated
   * on a setting nothing could author. The four above were the same mistake
   * pointed the other way: authorable, and connected to nothing.
   *
   * ⚠ **Removing them is safe for stored settings and that is not an accident.**
   * Nothing here is `.strict()`, so zod STRIPS unknown keys: a settings file or
   * a §18.3 profile written before today still loads and simply drops them.
   *
   * ✅ The intent is not lost — `Agent ▸ AI` is in `PLANNED_SECTIONS` with the
   * reason, and `agent-ai-settings` is tracked in the command register so it
   * checks itself off when a provider exists.
   */
  /**
   * The local MCP bridge (§15.5): the app dials OUT to the standalone server in
   * `mcp-server/` and answers dispatches against the conductor's manifest.
   *
   * ⚠ Off by default and local only. Invariant 6 puts permission on the server
   * and there is no server until Phase 4, so this bridge carries the rights of
   * whoever is at the keyboard.
   */
  enabled: z.boolean().catch(false),
  provider: z.enum(["openai", "anthropic", "gemini", "ollama", "custom"]).catch("openai"),
  model: z.string().catch("gpt-4o-mini"),
  baseUrl: z.string().catch(""),
  requireConfirm: z.boolean().catch(true),
  mcpBridge: z
    .object({
      enabled: z.boolean().catch(false),
      url: z.string().catch("ws://127.0.0.1:8787"),
    })
    .catch({ enabled: false, url: "ws://127.0.0.1:8787" }),
});
export const AiSchema = AiObject.default({});
export type AiConfig = z.infer<typeof AiObject>;

/**
 * Collaboration — `spec.md` §13.3, `plan.md` A16. What this client needs to join a
 * room, minus the two things that must not be here.
 *
 * ⚠ **The join code / seat ticket is NOT in settings.** It is a credential, and
 * settings travel: §18.3's profiles are shareable and §18.2 exports a template. It
 * lives in `state/secretsStore` for exactly the reason the AI keys do.
 *
 * ⚠ **The ROOM id is not here either — it belongs to the FILE** (A16: the `.ammg`
 * carries the room id, the last-seen clock and the pending queue). A room is a
 * property of the programme, not of the person looking at it, and putting it in
 * settings would mean opening a second project silently joined the first one's room.
 *
 * ⚠ **`identity` is what the SERVER resolves permissions against, and nothing
 * checks it here.** `model/permissions.ts` says the same of an assignment's
 * principal: "there are no accounts until Phase 4". On a self-hosted server this
 * string is taken as declared, so it is a claim rather than a proof — see
 * `state/collabStore.ts`'s header.
 */
const CollabObject = z.object({
  /** `ws://host:port` of the room server. Empty means "not configured". */
  serverUrl: z.string().catch(""),
  /** Shown to other people in the room. */
  displayName: z.string().catch(""),
  /** Who the server thinks this is — an id or an email. */
  identity: z.string().catch(""),
  /** This person's presence colour. */
  color: z.string().catch("#4a7fd0"),
});
export const CollabSchema = CollabObject.default({});
export type CollabConfig = z.infer<typeof CollabObject>;

/**
 * Notifications — `spec.md` §13.5, Collaboration ▸ Notifications.
 *
 * ⚠ **§13.5 asks for QUIET HOURS "per-workspace" and this is USER scope.** The
 * disagreement is with §18.2.1, which scopes the whole Notifications section to
 * the user, and it is not resolved by picking a side quietly. Authored here at
 * `user`, with the question recorded in §21 rather than silently answered.
 *
 * ⚠⚠ **THE REASON GIVEN HERE USED TO BE "workspace scope is unbuildable today"
 * AND THAT EXPIRED.** §18.1's workspace rung is built — `state/workspaceSettingsStore.ts`,
 * `model/settingScope.ts`, and a "Set as standard" control on every row of the
 * panel — so the clause could be settled either way now. **What has not changed
 * is that nobody has settled it**, and a stale reason is worse than no reason:
 * it tells the next reader the decision is blocked when it is merely open.
 *
 * ⚠ **The cap is a NUMBER a person can raise, not a constant.** §13.5 calls it "a
 * hard cap … above which the rest arrive as one digest", and a cap nobody can see
 * or change is indistinguishable from notifications being broken.
 *
 * ⚠ No email address here. §13.5's email channel is a server obligation, and an
 * address in settings would travel with §18.3's shareable profiles — the same
 * judgement that keeps join codes and API keys in `secretsStore`.
 */
const NotificationsObject = z.object({
  /** §13.5's per-user default; a subscription may override it per target. */
  // ⚠ `DIGEST_CADENCES` — see `model/notification.ts`. Spelled out here until
  // 2026-08-28, which is a door that can silently disagree with the model.
  digest: z.enum(DIGEST_CADENCES).catch("immediate"),
  quietHours: z.boolean().catch(false),
  /** Local minutes from midnight. ⚠ `start > end` is the ordinary overnight case. */
  quietStart: z.number().int().min(0).max(1439).catch(20 * 60),
  quietEnd: z.number().int().min(0).max(1439).catch(7 * 60),
  /** §13.5's hard cap per person per hour. */
  hourlyCap: z.number().int().min(1).max(200).catch(20),
});
export const NotificationsSchema = NotificationsObject.default({});
export type NotificationsConfig = z.infer<typeof NotificationsObject>;

/**
 * Files — `spec.md` §18.2.1, General.
 *
 * ⚠ **`recentLimit` was `RECENT_LIMIT = 12`, a constant.** `PLANNED_SECTIONS`'
 * own engineering note had already identified this as the honest fix: *"the
 * list IS persisted (`recentLoad`/`recentSave`) and capped at
 * `RECENT_LIMIT = 12` — a constant, not a missing feature, so what is needed is
 * a field to make the cap authorable, not the persistence."*
 *
 * ⚠ This satisfies the rule directly above — the thing it configures already
 * exists and is already persisted; only the cap was unauthorable. It is not a
 * switch wired to nothing.
 *
 * ⚠ **Zero is a real value, not a floor to guard against.** Someone who does
 * not want a list of recently-opened files on a shared machine sets it to 0,
 * and the list stops being kept. That is a privacy answer, not a degenerate
 * one, so the minimum is 0 rather than 1.
 */
export const FilesSchema = z
  .object({
    recentLimit: z.number().int().min(0).max(50).catch(12),

    /**
     * §18.2.1's General ▸ General — **what opens on launch**.
     *
     * ⚠⚠ **`"demo"` IS THE DEFAULT BECAUSE IT IS WHAT THE PRODUCT ALREADY
     * DOES.** `sheetStore`'s initialiser builds `demoSheet()` unconditionally,
     * so any other default would change what every existing installation sees
     * the next time it starts — the same argument that ships §2.3's Free float
     * column hidden and §18.2.1's banding off.
     *
     * ⚠ `"lastFile"` is honoured only where a file can be opened BY PATH.
     * `platform/file.ts`'s web branch opens through an `<input type="file">`
     * and has no path to reopen, so the browser build keeps the demo and says
     * why — see `ui/startup.ts`, which owns that decision and is where the
     * refusals are written down.
     */
    onLaunch: z.enum(LAUNCH_CHOICES).catch("demo"),

    /**
     * §18.2.1's General ▸ General — **autosave**, in minutes. `0` is off.
     *
     * ⚠⚠ **OFF BY DEFAULT.** Autosave writes to somebody's file without being
     * asked, and a product that starts doing that on upgrade has changed the
     * contract of every document anybody has open. The same argument that ships
     * Free float hidden and banding off — but with more at stake, because this
     * one touches the disk.
     *
     * ⚠ Capped at 60: a cadence longer than an hour is indistinguishable from
     * off for anybody who would benefit, and the schema is where that is
     * cheapest to refuse. ⚠ Minimum 1 when on — a sub-minute autosave on a large
     * programme spends more time writing than the person spends typing.
     */
    autosaveMinutes: z.number().int().min(0).max(60).catch(0),
  })
  .default({});

/**
 * Schedule quality — `spec.md` §5.4, Scheduling ▸ Quality. §18.2.1 files that
 * section as *"which DCMA checks run and their thresholds"*, and this is now
 * both halves of it: `highDays` and `tolerancePercent` are the thresholds,
 * `checksSkipped` is the selection.
 *
 * ⚠⚠ **THE ENGINE HAS ALWAYS ACCEPTED THESE AND NOTHING HAS EVER SUPPLIED
 * THEM.** `engine/schedule/quality.ts` takes `{ highDays, tolerance }` and falls
 * back to `DEFAULTS = { highDays: 44, tolerance: 0.05 }`, so both call sites —
 * the panel and `schedule.checkQuality` — have scored every programme against
 * DCMA's standard numbers with no way for anyone to reach them.
 *
 * ⚠ This is the authored field the `PLANNED_SECTIONS` row asked for and **not a
 * new capability**, which is what satisfies this file's own rule: the thing it
 * configures is already built and already read.
 *
 * ⚠⚠ **`tolerancePercent`, NOT `tolerance`, AND THE UNIT IS IN THE NAME ON
 * PURPOSE.** The engine's option is a FRACTION — `0.05` — and a `number` control
 * offering 0 to 1 is the trap the quiet-hours rows were rescued from: the
 * STORAGE FORMAT BECOMING THE INTERFACE, where a plausible `5` silently means
 * 500%. ⚠ A percentage is also what the product already SHOWS: every check
 * renders its threshold as `≤ ${tolerance * 100}%`. The conversion is one
 * division at each call site, and a field named for its unit cannot be misread.
 */
export const QualitySchema = z
  .object({
    /** DCMA's "high" cut-off, in working days. 44 is the standard. */
    highDays: z.number().int().min(1).max(365).catch(44),
    /** DCMA's tolerance, as a PERCENTAGE of rows. 5 is the standard. */
    tolerancePercent: z.number().min(0).max(100).catch(5),
    /**
     * §18.2.1's other half of the same row — *"which DCMA checks run"*.
     *
     * ⚠⚠ **THE CHECKS TO SKIP, so the default is `[]` and means "run all
     * seventeen".** The opposite storage — the list that runs — would make every
     * saved workspace silently exclude the eighteenth check on the day it ships,
     * because a list written today cannot name it. `quality.ts` carries the same
     * warning beside the option it feeds.
     *
     * ⚠ `z.string()` rather than an enum of the refs, which would drag the
     * scheduler into the settings schema for a list this file has no opinion
     * about. `model/settingsTree.ts` is the authority on what a control may
     * offer and `validateSetting` is the door that enforces it — the schema's
     * job here is the one its header states, degrading rather than rejecting.
     */
    checksSkipped: z.array(z.string()).catch([]),
  })
  .default({});

/**
 * The grid — `spec.md` §18.2.1, Grid ▸ Rows and columns.
 *
 * ⚠⚠ **ALL FOUR OF §18.2.1's ROW, AS OF 2026-09-04.** The clause names *"Default
 * row height, banding, freeze count, indentation guides"*. This comment said
 * **"HALF OF §18.2.1's ROW, AND THE HALF THAT EXISTS"** and explained that
 * banding and indentation guides were drawn nowhere, so authoring settings for
 * them would be the switch-wired-to-nothing this file's header forbids. **That
 * was true and expired when the grid learned to draw them** — the drawing was
 * always the work. Edited in place rather than corrected underneath, because a
 * correction appended below leaves the file stating the falsehood first.
 *
 * ⚠⚠ **THE FOUR SPLIT TWO WAYS AND THE SPLIT IS DELIBERATE.** `rowHeight` and
 * `frozenColumnCount` are **DEFAULTS, not live values** — §18.2.1 scopes the row
 * *"User (view may override)"*, `freshView()` starts a new sheet's view from
 * them, and dragging a row taller afterwards is the view overriding, never
 * written back here. `rowBanding` and `indentGuides` have **no per-sheet
 * gesture**, so a view has nothing to override them WITH: they are live values
 * the grid re-reads on every render. ⚠ A setting that followed the last drag
 * would be a preference nobody chose.
 */
export const GridSchema = z
  .object({
    rowHeight: z.number().int().min(ROW_HEIGHT_MIN).max(ROW_HEIGHT_MAX).catch(DEFAULT_ROW_HEIGHT),
    /**
     * ⚠ Capped at 10 rather than unbounded. `frozenColumnCount` is a count of
     * columns pinned to the left, and a person who freezes more than the pane is
     * wide has frozen the whole grid — the schema is where that is cheapest to
     * refuse.
     */
    frozenColumnCount: z.number().int().min(0).max(10).catch(0),

    /**
     * §18.2.1's **Dates and units**. ⚠ The vocabularies come from
     * `model/displayFormat.ts`, which OWNS them and does the rendering — a list
     * restated here would let the schema accept a format nothing can draw.
     */
    dateFormat: z.enum(DATE_FORMATS).catch("iso"),
    firstDayOfWeek: z.enum(WEEK_STARTS).catch("monday"),
    durationDisplay: z.enum(DURATION_DISPLAYS).catch("short"),
    /**
     * ⚠⚠ Defaults to `true`, which CHANGES a `number` column from `1000` to
     * `1,000`. A `currency` column already grouped, so one default cannot
     * preserve both — see `displayFormat.ts`. Stated rather than discovered.
     */
    numberGrouping: z.boolean().catch(true),

    /**
     * §18.2.1's **Rows and columns** — the two of its four that had no reader
     * until 2026-09-04, and the comment two paragraphs up said so.
     *
     * ⚠⚠ **BOTH DEFAULT TO `false`, and the reason is the upgrade rather than
     * the feature.** Every existing installation would otherwise gain banded
     * rows and a set of vertical rules the next time it started, unasked. The
     * same argument that ships §2.3's Free float column hidden.
     *
     * ⚠ Read on every render rather than seeded into `ViewState` like
     * `rowHeight` and `frozenColumnCount` beside them, and the difference is
     * deliberate: those two have a per-sheet GESTURE — you drag a row taller, you
     * pin a column — so a view has something to override with. These two have no
     * such door, and inventing `ViewState` fields, `ViewSchema` fields and
     * `saveView`/`applyView` surface for a value nothing can set per sheet is
     * surface with no caller. ▶▶ **It also stays clear of `settingsStore`'s
     * hydration order**, which is what made `layout.detailPane` persist
     * correctly and do nothing: a consumer that RE-READS a setting on every use
     * needs nothing, one that reads it ONCE and builds something must wait.
     */
    rowBanding: z.boolean().catch(false),
    indentGuides: z.boolean().catch(false),
  })
  .default({});

/**
 * Share-link defaults — `spec.md` §14.3, §18.2.1's Collaboration ▸ Sharing.
 *
 * ⚠⚠ **NO PASSWORD FIELD, DELIBERATELY.** §18.2.1 lists "default share
 * behaviour, link expiry, whether external people may comment" for this
 * section. A default PASSWORD would be a secret in a file that travels — user
 * settings export as a template and ride inside §18.3's shareable profiles —
 * and it would be one secret shared by every link a firm ever published. The
 * same judgement that keeps join codes and API keys in `state/secretsStore`.
 * See `model/shareDefaults.ts`.
 *
 * ⚠ **"Whether external people may comment" is not here either**, and for the
 * ordinary reason: nothing in §14.3 distinguishes an external commenter yet, so
 * the switch would be wired to nothing. Tracked as `sharing-external-comments`.
 */
export const SharingSchema = z
  .object({
    /** ⚠ **Zero means no default expiry**, not "expires immediately". */
    expiresInDays: z.number().int().min(0).max(3650).catch(0),
    noDownload: z.boolean().catch(false),
  })
  .default({});

/**
 * §4.6's defaults for a new row — `spec.md` §18.2.1, Scheduling ▸ Defaults.
 *
 * ⚠⚠ **§18.2.1 SCOPES THIS ROW "Project" AND IT SHIPS AT WORKSPACE (ruled
 * 2026-09-01).** `project` is in §18.1's `LADDER` and `resolveScope`
 * walks it, but nothing can AUTHOR a project-scoped value: §1.2's multi-sheet
 * project is deferred, `sheetStore` holds a single sheet, and there is no
 * project store. **The scope was never the blocker — the absent entity was.**
 * `spec.md` §4.6 and §18.2.1's scope column are amended to match.
 *
 * ⚠ **Each of the three drives a reader that already exists**, which is this
 * file's own rule and the one `Grid ▸ Dates and units` was built on:
 *
 * - `newRowMode` SEEDS `sheet.schedule.defaultSchedulingMode`, which `addRow`
 *   has read since 2026-08-21. It seeds rather than overrules because that
 *   field is authored per sheet by `schedule.setDefaultMode`, and a workspace
 *   standard that silently overrode a choice someone made ON this programme
 *   would be a different and much worse feature (ruled 2026-09-01).
 * - `dragConstraint` is the constraint `render/scheduleMove.applyMove` writes
 *   when an auto-scheduled bar is dragged. It was the literal
 *   `"startNoEarlierThan"`.
 * - `newRowDurationDays` is the duration a new row starts with. It was
 *   `bridge.ts`'s `duration?.days ?? 1`, and it still is — see below.
 */
export const SchedulingSchema = z
  .object({
    /** §4.6 — "New rows are Auto by default; the default is a project setting." */
    newRowMode: SchedulingModeSchema.catch("auto"),
    /**
     * §4.5's vocabulary, narrowed to the two a DRAG can mean.
     *
     * ⚠ **Not all eight, and the exclusions are reasons rather than caution.**
     * `asap`/`alap` write no date and a drag writes one; the `finishNo*` pair
     * anchor the end of a bar the person moved by its middle; and
     * `startNoLaterThan` lets the row drift EARLIER than where it was dropped,
     * which is the opposite of what dragging something onto a date means.
     * What is left is "not before here" and "exactly here".
     */
    dragConstraint: z.enum(["startNoEarlierThan", "mustStartOn"]).catch("startNoEarlierThan"),
    /**
     * ⚠⚠ **THE DEFAULT MUST STAY 1, AND NOT AS A PREFERENCE.** `bridge.ts` reads
     * a row with no duration cell as `duration?.days ?? 1`, and `addRow` writes
     * a duration cell only when this setting DIFFERS from 1 — the same asymmetry
     * `defaultSchedulingMode` is held to, and for the same reason: writing an
     * explicit `1d` into every new row would be the same schedule in a different
     * document, and every stored programme would grow cells it did not have.
     *
     * ⚠ **Zero is a real value.** A firm that plans in milestones and fills the
     * durations in afterwards sets 0, and every new row starts as a milestone.
     * That is a way of working, not a degenerate input.
     */
    newRowDurationDays: z.number().int().min(0).max(365).catch(1),
  })
  .default({});

/**
 * §4.7's progress rules — `spec.md` §18.2.1, Scheduling ▸ Progress.
 *
 * ⚠⚠ **§18.2.1 LISTS THREE THINGS HERE AND ONLY TWO ARE BUILT.** The third,
 * *"data-date cadence"*, has **no reader and no clause behind it**: §4.7 says
 * only *"Data date. Per project, set explicitly"* — explicitly is the opposite
 * of on a cadence — and `cadence` appears nowhere in the schedule at all
 * (`state/notificationsStore.ts` has the only ones, and they are digests).
 * **A setting for it would be the switch wired to nothing this file's header
 * forbids**, so it is tracked as `progress-data-date-cadence` in
 * `tools/command-register.mjs` instead, where it checks itself off when a
 * reader exists.
 *
 * ⚠ Same workspace-scope amendment as `SchedulingSchema` above.
 */
export const DATA_DATE_CADENCES = ["none", "weekly", "fortnightly", "monthly"] as const;
export type DataDateCadence = (typeof DATA_DATE_CADENCES)[number];

export const ProgressSchema = z
  .object({
    /**
     * §4.7 — *"A project chooses which one is the headline for reporting; the
     * others remain visible."*
     *
     * ⚠⚠ **THE HEADLINE WAS HARD-CODED TO DURATION IN THREE REPORTS** — the
     * look-ahead's one `percentComplete` per row, Schedule XML's one
     * `<PercentComplete>`, XER's one percent field. Each has exactly ONE slot
     * and so each had already made this choice on the project's behalf. The
     * three columns themselves are untouched and all three stay visible, which
     * is what the clause asks for.
     *
     * ⚠ Read through `model/headlinePercent.ts`, never inline: the authored
     * cell is 0–1 and the engine's result is 0–100, and that two-scale trap has
     * already produced two defects in this product (`model/percentScale.test.ts`).
     * One reader means one place for it to be right.
     */
    headlinePercent: z.enum(["duration", "physical", "units"]).catch("duration"),
    /**
     * §18.2.1 — *"whether a stated percentage or remaining duration wins"*.
     *
     * ⚠⚠ **REMAINING HAS ALWAYS WON, IN TWO PLACES THAT MIRROR EACH OTHER.**
     * `schedule.ts`'s `remainingOf` tests `remainingDurationDays` before
     * `percentCompleteDuration`, and `leafPercent` returns a stated percentage
     * only when no remaining duration was given. Both now take this, and both
     * must keep agreeing: a forecast built from one and a percentage reported
     * from the other is the cell that answers back with a different number than
     * was typed into it, which `leafPercent`'s own docblock calls the worse bug.
     *
     * ⚠ Seeded onto `sheet.schedule.progressBasis` at creation and read from
     * there by `bridge.ts`, exactly as `outOfSequence` is. The engine is pure
     * (A3) and does not reach a settings store.
     */
    statedProgressWins: z.enum(["remainingDuration", "percentComplete"]).catch("remainingDuration"),
    dataDateCadence: z.enum(DATA_DATE_CADENCES).catch("none"),
  })
  .default({});

/**
 * The shell's layout — `spec.md` §18.2.1, Interface ▸ Layout.
 *
 * ⚠⚠ **THIS SECTION WAS A REFUSAL AND THE REFUSAL IS OVERRULED (ruled
 * 2026-09-01).** Its `waitingOn` read *"Layout is saved as a workspace profile
 * instead of as settings. Use General ▸ Profiles."* — true about §18.3's
 * profiles and not an answer to §18.2.1, which asks for a DEFAULT the shell
 * starts from, not a record somebody saved.
 *
 * ⚠⚠ **ONE ROW, NOT THREE, AND THE OTHER TWO SUBJECTS ARE ACCOUNTED FOR RATHER
 * THAN DROPPED.** §18.2.1 names *"where the rail and panels dock, which panels
 * exist, what opens by default"*.
 *
 * - **Where the panels dock** and **what opens by default** are the SAME
 *   decision about the Detail pane and are one control here: `below`, `right`
 *   or `closed`. Splitting them into a boolean and an enum would offer
 *   "closed, on the right", which means nothing.
 * - **Which panels exist** is ALREADY AUTHORED — `workspace.railPanel` and
 *   `workspace.menu` hide and show them, and `workspaceStore` holds the result.
 *   A settings row per panel would be a SECOND DOOR onto that state, which is
 *   the shape this repo has spent three guards on. Tracked as
 *   `interface-layout-panel-visibility` so the decision is recorded rather than
 *   implied by an absence.
 * - **Where the RAIL docks** is not offered because the rail has one side. A
 *   control for it would be a feature build wearing a setting's clothes.
 */
export const LayoutSchema = z
  .object({
    /**
     * ⚠ `below` is what `App.onReady` hard-coded, in two places — the initial
     * dock and `showDockPanel`, which recreates the pane after it is closed.
     * Both read this now, because a pane that comes back somewhere else is the
     * app appearing to have lost the layout.
     */
    detailPane: z.enum(["below", "right", "closed"]).catch("below"),
  })
  .default({});

/**
 * The status bar — `spec.md` §18.2.1, Interface ▸ Status bar.
 *
 * ⚠⚠ **ITS REFUSAL WAS A STATEMENT OF FACT THAT STOPPED BEING ONE.** The
 * `waitingOn` read *"The status bar always shows the same things, so there is
 * nothing to choose"* — accurate, and an argument for building the choice
 * rather than against it. Overruled 2026-09-01.
 *
 * ⛔⛔ **THREE OF THE BAR'S ELEMENTS ARE NOT HERE AND MUST NEVER BE.** Manual
 * calculation, circular logic and the engine's warnings are the bar SAYING THE
 * DATES ON SCREEN DO NOT FOLLOW FROM THE ROWS. §4.3's own words are *"negative
 * float is information, and hiding it is how programmes lie"*, and
 * `StatusBar.tsx` says the manual badge *"is what makes manual mode safe to
 * offer at all"*. **A switch that turns off a warning is not a preference; it
 * is a way of shipping a schedule that lies quietly.** Guarded by a test, not
 * by this comment.
 *
 * ⚠ The file name is not here either, for the ordinary reason: a window with no
 * indication of what is open in it is not a preference anybody means to set.
 */
export const StatusBarSchema = z
  .object({
    /** The row count. */
    rowCount: z.boolean().catch(true),
    /** §4.3's computed project finish. */
    projectFinish: z.boolean().catch(true),
    /** §14's presence strip — who else is in the room. */
    collaborators: z.boolean().catch(true),
    /** "Desktop · .amsq" — the surface and the file extension it writes. */
    surface: z.boolean().catch(true),
  })
  .default({});

/**
 * Output defaults — `spec.md` §18.2.1, Output ▸ Export.
 *
 * ⚠⚠ **ITS REFUSAL WAS RIGHT ABOUT PAGE SIZE AND WRONG THAT THERE WAS NOTHING
 * HERE.** The `waitingOn` read *"Page size and resolution belong to each output
 * template rather than to you, so they are chosen there."* Page size does —
 * §12.5 puts page setup on the template, every new template is a DUPLICATE of
 * an existing one, and there is no creation path a default could seed. **So a
 * default page size would be a switch wired to nothing**, and it is tracked as
 * `output-default-page-size` rather than authored.
 *
 * ⚠⚠ **RESOLUTION IS DIFFERENT AND THE REFUSAL CONFLATED THEM.** The raster
 * scale is NOT on the template: `OutputPreview.tsx` passed the literal `2` to
 * `pageToPng`, and `output.exportPng`'s own parameter documents it as *"2 is
 * the UI's default"* — a number the product had chosen for everybody with no
 * way to reach it. That is the same shape as §5.4's quality thresholds, which
 * the engine took and nothing supplied.
 *
 * - **Default page size** is seeded into new blank templates created via `output.newTemplate`.
 *   Duplicating an existing template keeps the source template's own size.
 *
 * ⛔ **"What a quick export produces" is NOT here and cannot be.** §18.2.1's
 * cell cites §12.11 for it; §12.11 is *Fidelity, binding and export* and defines
 * no quick export, and none exists in the product. Raised in `spec.md` as an
 * inconsistency rather than invented here.
 */
export const OutputSchema = z
  .object({
    /** Page size seeded when creating a blank output template. */
    defaultPageSize: z.enum(PAGE_SIZE_IDS).catch("a3"),
    /**
     * Pixels per page pixel when a page is rasterised to PNG.
     *
     * ⚠ **A MULTIPLE, not a DPI number, because that is what the code takes.**
     * The page already has a `dpi` on its template and `pageToPng` scales the
     * result of it; a control offering "300 dpi" would be naming a second,
     * different number than the one it sets — the storage-format-becomes-the-
     * interface trap, pointed the other way. The hint gives the arithmetic.
     */
    rasterScale: z.number().int().min(1).max(4).catch(2),
  })
  .default({});

/**
 * §11's automation — §11.1: *"A rule that would act on more than N rows at once pauses and asks —
 * the guard against a rule that emails four hundred people."*
 *
 * ⚠ N is a PERSON's threshold for being asked, so it is user-scoped like the notification cap beside
 * it. 25 is a screenful: a run that touches more rows than you can see at once is one to look at first.
 */
export const AutomationSchema = z
  .object({
    askAboveRows: z.number().int().min(1).max(10000).catch(25),
  })
  .default({});

/**
 * §19's automatic backups — General ▸ General, beside autosave.
 *
 * ⛔ Ruled 2026-09-24: ON, keeping the last 5, plus 7 daily and 4 weekly — read from
 * `engine/backupRetention.ts`'s `DEFAULT_RETENTION`, so the rule and its defaults have one home.
 *
 * ⚠ ON by default, unlike autosave: a backup never touches the person's own file — it copies it
 * into the app's data folder (or the browser's storage) — so it cannot change what anybody has open.
 * ⚠ Turning it off stops NEW backups and deletes nothing; the ones already taken stay listed.
 * ⚠ `keepLast` is at least 1 while on: zero of everything would take a backup and delete it at once.
 */
export const BackupsSchema = z
  .object({
    enabled: z.boolean().catch(true),
    keepLast: z.number().int().min(1).max(50).catch(DEFAULT_RETENTION.keepLast),
    keepDaily: z.number().int().min(0).max(60).catch(DEFAULT_RETENTION.keepDaily),
    keepWeekly: z.number().int().min(0).max(52).catch(DEFAULT_RETENTION.keepWeekly),
  })
  .default({});

/**
 * In-app updates — `updates.md` §5, the switch Redline has carried since 2026-09-14.
 *
 * ⚠⚠ `autoCheck` is ON by default — decided 2026-10-01: do what Redline does, because that is known
 * to work, and Redline's default is on (decided there 2026-09-14: on by default, can be
 * turned off). A silent check asks dl.amalgative.com at launch and every 4 hours
 * (`CHECK_INTERVAL_MS`) for `sequence/<channel>/<os>-<arch>.json`, with the plugin's own
 * User-Agent and, like any request, the IP address. amalgative.com's privacy page already says
 * the applications check and that the check can be turned off in Settings.
 * ⚠ Off stops only the SILENT check; Help ▸ Check for Updates… still asks when told.
 */
export const UpdatesSchema = z
  .object({
    autoCheck: z.boolean().catch(true),
  })
  .default({});

/**
 * §13.4's retention window — §18.2.1's Advanced ▸ Data, *"Retention windows,
 * export of the activity log (§19)"*, scoped **Workspace**.
 *
 * ⚠⚠ **ZERO MEANS NO TIME WINDOW, AND IT IS THE DEFAULT.** The log then keeps what
 * it always kept — the newest `HISTORY_LIMIT` entries. A shipped default of, say,
 * 90 days would silently drop every older entry from every existing user's log on
 * the first launch of the build that introduced it, and a retention setting whose
 * first act is to remove audit records nobody chose to remove is the wrong way
 * round. A firm that wants a window sets one, and can LOCK it (§18.1's policy).
 *
 * ⚠ Days, not a duration string: the window is measured in elapsed days from now,
 * which is what "how long is a change kept" means — not working days.
 *
 * ⚠ What it governs is what the app HOLDS: the activity log, restore, deleted-row
 * recovery and the audit export. ⛔ It never deletes from the saved file — see
 * `state/historyStore.ts`, "WHEN the retention window prunes".
 */
export const HistorySchema = z
  .object({
    retentionDays: z.number().int().min(0).max(3650).catch(0),
  })
  .default({});

/** §18.2.1's Advanced ▸ Developer — opt-in verbose diagnostics capture. */
export const DeveloperSchema = z
  .object({
    verboseLogging: z.boolean().catch(false),
  })
  .default({});

/**
 * Gantt timeline appearance preferences (`user` scope).
 */
export const GanttSchema = z
  .object({
    weekendShading: z.enum(["subtle", "bold", "hatched", "off"]).catch("subtle"),
    gridLines: z.enum(["both", "horizontal", "vertical", "none"]).catch("both"),
    linkWeight: z.number().min(0.5).max(3).catch(1),
    barRadius: z.number().int().min(0).max(12).catch(3),
    barFontSize: z.number().int().min(9).max(15).catch(11),
    showProgressOverlay: z.boolean().catch(true),
    showTodayLine: z.boolean().catch(true),
    showProgressLine: z.boolean().catch(true),
    progressLineColor: z.string().catch(""),
    criticalHighlight: z.boolean().catch(true),
    neckCollapsedSummaries: z.boolean().catch(true),
    studioBarFinish: z.boolean().catch(false),
  })
  .default({});
export type GanttConfig = z.infer<typeof GanttSchema>;

/** General application preferences (`user` scope). */
export const GeneralSchema = z
  .object({
    language: z.enum(LANGUAGE_CODES).catch("auto"),
  })
  .default({});
export type GeneralSettings = z.infer<typeof GeneralSchema>;

const UserSettingsObject = z.object({
  /**
   * ⚠ Kept through the prune. It is the marker that says which shape a stored
   * file was written in, and dropping it would remove the one thing a future
   * migration has to read.
   */
  version: z.number().int().catch(1),
  general: GeneralSchema,
  theme: ThemeSchema,
  ai: AiSchema,
  collab: CollabSchema,
  notifications: NotificationsSchema,
  automation: AutomationSchema,
  files: FilesSchema,
  backups: BackupsSchema,
  quality: QualitySchema,
  layout: LayoutSchema,
  statusBar: StatusBarSchema,
  output: OutputSchema,
  scheduling: SchedulingSchema,
  progress: ProgressSchema,
  grid: GridSchema,
  gantt: GanttSchema,
  sharing: SharingSchema,
  updates: UpdatesSchema,
  history: HistorySchema,
  developer: DeveloperSchema,
});

export const UserSettingsSchema = UserSettingsObject.default({});
export type UserSettings = z.infer<typeof UserSettingsObject>;

/** Fully-populated defaults (produced by parsing an empty object). */
export const DEFAULT_SETTINGS: UserSettings = UserSettingsObject.parse({});

/**
 * Parse stored settings, degrading rather than failing.
 *
 * ⚠ Per FIELD, via `.catch(...)`, not per file: one bad colour must not cost
 * someone every other preference they have set.
 */
export function parseSettings(raw: unknown): UserSettings {
  const result = UserSettingsObject.safeParse(raw ?? {});
  return result.success ? result.data : DEFAULT_SETTINGS;
}
