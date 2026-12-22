import { localToday, NO_ARGS, register, store } from "./context";
import { z } from "zod";
import { sequenceHost } from "../../licensing/sequenceHost";
import { openTour } from "../../state/tourStore";
import { KOFI_URL, SUPPORT_EMAIL, githubIssueUrl, issueMailBody, issueMailSubject } from "../../licensing/core/host.ts";
import { isOpenLicence, type OpenLicence } from "../../licensing/core/types.ts";
import { COLUMN_TYPES, CONSTRAINT_TYPES, RELATIONSHIP_TYPES, VIEW_TYPES } from "../../model";
import { KEPT, LEFT_OUT, instantiateTemplate, isDateStr, nextMonday } from "../../model/scheduleTemplate";
import { STARTER_TEMPLATES } from "../../model/starterTemplates";
import { useTemplatesStore } from "../../state/templatesStore";
import { activateInitialView } from "./projectActions";
import { hasTauri } from "../../ipc/commands";
import { UNWIRED, formatChord, parseChord, keys } from "../../keys";
import { hasUnsavedWork } from "../../store/sheetStore";
import { useCollabStore } from "../../state/collabStore";

/**
 * How many empty rows `File ▸ New` starts a schedule with.
 *
 * ⚠ Ten is the number decided on (about ten), and the reason is mechanical rather than aesthetic: every way
 * of adding a row acts relative to an existing one, so zero rows is a state with no exit.
 */
const STARTER_ROWS = 10;
register({
  name: "app.info",
  title: "Application info",
  summary: "Which surface this is (desktop or web) and what it can do",
  description:
    "Which surface this is (desktop or web) and what it can do. An agent should call this first — several operations are withheld from the web surface, and they are refused by capability rather than hidden.",
  kind: "read",
  params: z.object({}),
  handler: () => ({
    product: "Amalgative Sequence",
    surface: hasTauri() ? "desktop" : "web",
    phase: 0,
    capabilities: {
      /**
       * ⚠⚠ **These read `false` on BOTH surfaces, and used to read `hasTauri()`.**
       * §15.2 makes them desktop-only, which is true and was the whole of what
       * this said — so on desktop an agent was told levelling, scenario merge and
       * XER import were available while none of the three was built.
       *
       * ⚠⚠ **Two of the three are built now, and this paragraph was STALE about
       * them until 2026-08-18.** `schedule.level` (ROADMAP 6.2) and
       * `schedule.scenario.new/diff/remove/merge` (6.11) all landed 2026-08-12
       * and are all registered — the note directly below flipped `levelling` on
       * that day and this one was left describing the world before it. Scenario
       * merge is documented at `amalgative.com/docs/manage/scenarios.html`.
       *
       * ⚠ Still true of the THIRD: §17's schedule interchange is named in the
       * menu bar and registered nowhere (6.17, ⬜). Since 2026-08-18 the menu
       * drops it outside a dev build rather than rendering it dead —
       * `MenuBar.tsx`'s `withBuiltOnly` — so a beta tester never sees an import
       * that throws. **The entries are still there and still unbuilt.**
       *
       * ⚠⚠ They were briefly DELETED that day, on the reading that the
       * direction had been ruled out. It was scoped out of the BETA, not out of
       * the product: `spec.md` §17 specifies interchange in full and §17.2
       * argues for it on principle. Deleting the row turned "not yet" into
       * "never" in a file that only records status.
       *
       * ⚠ The comment above them said "stated rather than silently missing",
       * which is the right instinct implemented backwards — it stated them as
       * PRESENT. A capability report that overstates is worse than none: an agent
       * calling `app.info` first, exactly as the description tells it to, plans
       * around three operations that cannot run.
       *
       * ⚠ A capability is `available && built`. Restore the surface test on the
       * line that ships the feature, not before.
       */
      /**
       * ⚠ **Flipped 2026-08-12, on the line that ships the feature** — which is
       * exactly what the note above asks for. `schedule.level` is registered and
       * §7.6's proposal is built, so `available && built` is now `hasTauri()`
       * rather than a flat `false`.
       *
       * ⚠⚠ **And the handler REFUSES on web, not merely reports unavailable.**
       * §15.2 lists levelling among the operations not in the web surface, and
       * `plan.md` §7's table says they are "refused by capability, not hidden".
       * A capability that says no while the action quietly works is the same
       * class of lie as one that says yes while it does not exist.
       *
       * ⚠⚠ **Split 2026-08-12 — this now reports the APPLY half only.** §15.2 was
       * amended so a proposal may be previewed on web, so a flat `hasTauri()`
       * would now be the *other* lie this comment warns about: saying no while
       * the action works. `levellingPreview` below is the read half.
       */
      /**
       * ⛔ `true` since 2026-09-23: the owner allowed applying on the web behind confirmation, so
       * `hasTauri()` here would now be the under-reporting lie the comment above warns about.
       */
      levelling: true,
      /**
       * ⚠ Always true, and it is not decoration: an agent planning around
       * `levelling: false` on web would otherwise never call `schedule.level` at
       * all and would miss a proposal it is entitled to read.
       *
       * ⚠ The pair mirrors `plotSetup` / `outputPreview` immediately below —
       * setup-or-apply gated, reading open — which §15.2 already drew for §12
       * before levelling was built.
       */
      levellingPreview: true,
      /**
       * ⚠ Flipped 2026-08-12 on the line that ships the feature, as the note
       * above asks. `schedule.scenario.merge` is registered and §4.10's merge is
       * built, so `available && built` is `hasTauri()`.
       *
       * ⚠⚠ **§15.2 says "scenario MERGE", not "scenarios"** — and that wording
       * is load-bearing. `.new` and `.diff` are absent from the exclusion list,
       * so forking and comparing work on the web surface and only the merge
       * refuses. The spec draws the preview/apply line itself here, which is
       * evidence for the same split on levelling — except §15.2 lists
       * "levelling" wholesale, so that one stays refused entire and the question
       * stays with the owner.
       */
      // ⛔ `true` since 2026-09-23, with levelling — allowed on the web behind confirmation.
      scenarioMerge: true,
      /**
       * ⚠⚠ **`false` UNTIL 2026-09-17, AND IT WAS FALSE FOR THE WRONG REASON.** It
       * meant "neither direction exists". Both do now — `file.exportXer` (09-14)
       * and `file.importXer` — so reporting `false` would deny a capability the
       * menu offers, which is the under-reporting direction this repo keeps
       * finding in its own documents.
       *
       * ⛔⛔ **AND IT IS `true`, NOT `hasTauri()`, WHICH IS A FINDING RATHER THAN A
       * CHOICE.** `spec.md` §15.2 said the web surface would not import or export
       * XER and Schedule XML files. **Nothing enforces that for any of the four actions** —
       * `file.importXer`, `file.exportXer`, `file.importScheduleXml` and
       * `file.exportScheduleXml` all run on the web surface today, unlike
       * `schedule.level` and `schedule.scenario.merge`, which refuse there by
       * name. ▶ Advertising `hasTauri()` would claim a restriction that does not
       * happen, which is worse than either answer: this flag reports what the
       * product DOES.
       * ⚠ **Enforcing §15.2 would REMOVE working capability from the web build**,
       * including Schedule XML interchange that has shipped for weeks. That is a product
       * decision, not a tidy-up — it needs the owner, and until then this is the
       * honest reading.
       */
      importExportInterchange: true,
      /**
       * ⚠ `importExportInterchange` under its OLD name, which named an application rather than
       * the formats (decided 2026-10-10: renamed, with the old names kept as aliases). An agent's instructions written
       * against the old key still read the same answer; drop it only as a recorded removal.
       */
      importExportP6: true,
      /**
       * ⚠ This was `plotting: hasTauri()`, and that was a misreading of §15.2.
       * What the web surface is denied is **plot setup** — the low-frequency,
       * high-consequence page-and-template configuration nobody should do from
       * a phone at a site meeting. §15.2's *available* list says the opposite
       * about output itself: "reports, dashboards, snapshots, and export to
       * PDF/XLSX". Producing an artifact is exactly what a free viewer or an
       * external collaborator needs to be able to do.
       */
      /**
       * ⛔ `true` since 2026-09-23 (owner's ruling, WEB_PARITY.md #31): template editing always
       * worked on the web and this reported `false` — the under-reporting lie again. §15.2 amended.
       */
      plotSetup: true,
      outputPreview: true,
      outputExport: true,
    },
  }),
});

/**
 * The Help menu's actions — `plan.md` invariant 9: a capability an agent cannot
 * name is not a capability. `help.about` in particular EXISTED IN THE MENU AND
 * IN `menuActions.test.ts` SINCE BEFORE 2026-08-18 WITH NO HANDLER, so clicking
 * it did nothing at all: `MenuBar.run` drops any action the conductor does not
 * have, silently.
 *
 * ⚠ The four that open no dialog do their work in the handler and return what
 * happened. The three that do (`eula`, `acknowledgements`, `about`) return the
 * DATA as well, so an agent asking "what did I agree to" or "what build is this"
 * gets an answer without a window opening.
 */
/**
 * ⚠⚠ Sequence is OPEN SOURCE from 0.6.4 (2026-10-10): nothing is accepted and nothing
 * expires, so `help.about` names the LICENCE where it named an expiry, and `help.eula` — the id is
 * kept, so no agent or menu wiring breaks — returns the licence where it returned an agreement.
 * The compiled-in document is the licensing module's (`licensing/eula.ts`, `kind: "open"`), so
 * both read it rather than restating it.
 */
const sequenceLicence = (): OpenLicence => {
  const e = sequenceHost.eula;
  if (!isOpenLicence(e)) throw new Error("Sequence's compiled-in document is not an open license — re-sync src/licensing from amalgative-support");
  return e;
};

register({
  name: "help.about",
  title: "About Amalgative Sequence",
  summary: "This build's identity — version, channel, release date, and the open-source license it is released under",
  description:
    "This build's identity — version, channel, release date, and the open-source license it is released under. The identifier is the only thing that identifies a build, so it is what a bug report needs.",
  kind: "read",
  params: z.object({}),
  handler: () => {
    const licence = sequenceLicence();
    return {
      product: sequenceHost.build.product,
      version: sequenceHost.build.display,
      build: sequenceHost.build.canonical,
      identifier: sequenceHost.build.full,
      channel: sequenceHost.build.channel,
      releasedOn: sequenceHost.build.releasedOn,
      platform: sequenceHost.build.platform,
      licence: licence.name,
      spdx: licence.spdx,
      copyright: licence.copyright,
    };
  },
});

register({
  name: "help.eula",
  title: "License",
  summary: "The open-source license this build is released under, and its full text",
  description:
    "The open-source license this build is released under — Apache License 2.0 — with its SPDX identifier, copyright line and full text, exactly as the repository's LICENSE states it.",
  kind: "read",
  params: z.object({}),
  handler: () => {
    const licence = sequenceLicence();
    return {
      name: licence.name,
      spdx: licence.spdx,
      copyright: licence.copyright,
      sha256: licence.sha256,
      text: licence.markdown,
    };
  },
});

register({
  name: "help.acknowledgements",
  title: "Acknowledgements",
  summary: "The open-source components this build is made of, with their licenses",
  description:
    "The open-source components this build is made of, with their licenses. Reproducing these is a license obligation under MIT, BSD and Apache-2.0 rather than a courtesy.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    const mod = await sequenceHost.loadNotices?.();
    return {
      count: mod?.NOTICES.length ?? 0,
      components: (mod?.NOTICES ?? []).map((n) => ({ name: n.name, version: n.version, license: n.license })),
    };
  },
});

register({
  name: "app.checkForUpdates",
  title: "Check for updates",
  summary: "Ask whether a newer build exists, and report what was found",
  description:
    "Check whether a newer build of Sequence is available. ⚠⚠ It REPORTS; it never installs. Nothing may install without consent, so installing is a separate click after the unsaved-changes prompt. ⚠ A copy installed by a package manager answers `unavailable` with the reason rather than offering something it must not do: replacing a `.deb`'s binary from inside the app would leave the package database describing a file that is no longer there.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    /**
     * ⚠ Through the LICENCE host's `checkForUpdate`, the seam the licensing module's expiry
     * screen calls (`LicenseGate.tsx`) — a screen an open product never shows, and Sequence is
     * open source from 0.6.4. One implementation, kept for the module's other modes — a second
     * path that checked directly would be a second answer to "can this build update itself".
     */
    // ⚠ Attached by `main.tsx`; absent in a test that never booted the app, and the fallback
    // below is the safe answer rather than a throw.
    const outcome = await sequenceHost.checkForUpdate?.();
    return outcome ?? { kind: "unavailable", reason: "This build cannot update itself." };
  },
});

register({
  name: "help.docs",
  title: "Documentation",
  summary: "Open the documentation website in the default browser",
  description: "Open the documentation website in the default browser.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    // ⚠ AWAITED. `openExternal` rejects when the launch fails, and this action
    // reporting `{ opened }` over a browser that never opened was the bug.
    await sequenceHost.openExternal(sequenceHost.docsUrl);
    return { opened: sequenceHost.docsUrl };
  },
});

register({
  name: "help.report",
  title: "Report an Issue",
  summary: "Compose a bug report in the default mail client, with this build's identifier prefilled",
  description:
    "Compose a bug report in the default mail client, with this build's identifier prefilled. ⚠ The prefill is the point: Sequence is open source and issues no license key, so the identifier is the only thing that places a report against a build.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    await sequenceHost.openMail(
      SUPPORT_EMAIL,
      issueMailSubject(sequenceHost.build, "Issue"),
      issueMailBody(sequenceHost.build, "Issue", sequenceHost.eula),
    );
    return { composed: "issue", identifier: sequenceHost.build.full };
  },
});

register({
  name: "help.feature",
  title: "Request a Feature",
  summary: "Compose a feature request in the default mail client, with this build's identifier prefilled",
  description: "Compose a feature request in the default mail client, with this build's identifier prefilled.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    await sequenceHost.openMail(
      SUPPORT_EMAIL,
      issueMailSubject(sequenceHost.build, "Feature request"),
      issueMailBody(sequenceHost.build, "Feature request", sequenceHost.eula),
    );
    return { composed: "feature", identifier: sequenceHost.build.full };
  },
});

/**
 * Help ▸ Open an Issue on GitHub… — decided 2026-10-10: both routes, with email listed first. The two emails above
 * stay the private route; this opens a pre-filled NEW issue in Sequence's PUBLIC repository, through
 * the same `openExternal` that opens `mailto:` (the system browser, via `license_open_external`).
 * ⚠ The URL is the licensing module's (`githubIssueUrl`), built from the repository its product record
 * names — never spelled here.
 */
register({
  name: "help.github",
  title: "Open an Issue on GitHub",
  summary: "Open a new, PUBLIC issue on Sequence's GitHub repository, with this build's version prefilled",
  description:
    "Open a new issue on Sequence's public GitHub repository in the default browser, with this build's version and platform prefilled. ⚠ The issue is PUBLIC and needs a GitHub account — do not include project names, schedules or drawings; Report an Issue (email) is the private route.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    const url = githubIssueUrl(sequenceHost.build, sequenceHost.eula);
    if (!url) throw new Error("This build names no public repository to open an issue in.");
    // ⚠ AWAITED, like the mail actions: a browser that fails to launch must fail the action.
    await sequenceHost.openExternal(url);
    return { opened: url, public: true };
  },
});

register({
  name: "help.support",
  title: "Support Development",
  summary: "Open the Ko-fi page",
  description:
    "Open the Ko-fi page. ⚠ A contribution is a gift: it grants no license, no entitlement and no claim on any future release, and Settings ▸ License says so.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    await sequenceHost.openExternal(KOFI_URL);
    return { opened: "ko-fi", grants: "nothing — a contribution is a gift" };
  },
});

/**
 * Help ▸ Take the tour — the welcome tour again, after the first launch has shown it once.
 *
 * ⚠ It OPENS a surface rather than returning data, like `app.checkForUpdates` does when an update is
 * ready: the tour is a walk round the window, and there is nothing in it an agent could read instead.
 * Registered so the menu item has a handler at all (`MenuBar.run` drops any action the conductor
 * does not have, silently) and so an agent can show a person round — `plan.md` invariant 9.
 * ⚠ With no window to open it in (a test, an agent before the shell mounts) it says so as a value.
 */
register({
  name: "help.tour",
  title: "Take the tour",
  summary: "Show the short welcome tour of the main parts of the window",
  description:
    "Show the short welcome tour: six steps, each pointing at a part of the window — the panels rail, the grid and Gantt, recording progress, the look-ahead, reports and export, and updates. Back, Next and Skip tour move through it; Esc skips. With no schedule open it opens the example schedule when a step needs one to point at. Returns started: false with a reason when there is no window to show it in.",
  kind: "read",
  params: NO_ARGS,
  handler: () =>
    openTour() ? { started: true } : { started: false, reason: "There is no window to show the tour in." },
});

register({
  name: "help.shortcuts",
  title: "Keyboard shortcuts",
  summary: "Every key binding for this platform, plus the ones specified but not wired yet and why",
  description:
    "Every key binding, resolved for this platform, plus the ones that are planned but not wired yet, and why. An agent asking 'what can I press' gets the same answer the Help menu shows.",
  kind: "read",
  params: z.object({}),
  handler: () => ({
    // ⚠ Read from the registry, never from a hand-written list. A shortcut
    // reference that is maintained separately from the bindings is wrong within
    // one release, and being wrong about which key does what is worse than
    // having no reference at all.
    bound: keys
      .all()
      .map((b) => ({
        chord: formatChord(b.chord, keys.platformInfo),
        command: b.command,
        title: b.title ?? b.command,
        when: b.when ?? "always",
      }))
      .sort((a, b) => a.command.localeCompare(b.command)),
    // ⚠ Formatted the same way as the bound ones. Printing `Mod+G` beside `⌘Z`
    // in the same table makes the unwired rows look like a different kind of
    // thing rather than the same key, not yet listening.
    unwired: UNWIRED.map((u) => ({
      chord: formatChord(parseChord(u.key) ?? u.key, keys.platformInfo),
      title: u.title,
      why: u.why,
    })),
  }),
});

register({
  name: "schema.describe",
  title: "Describe the data model",
  summary: "The column types, constraint types, relationship types and view types this build understands",
  description:
    "The column types, constraint types, relationship types and view types this build understands. Lets a client discover the vocabulary instead of hardcoding it.",
  kind: "read",
  params: z.object({}),
  handler: () => ({
    columnTypes: COLUMN_TYPES,
    constraintTypes: CONSTRAINT_TYPES,
    relationshipTypes: RELATIONSHIP_TYPES,
    viewTypes: VIEW_TYPES,
  }),
});

// ---------------------------------------------------------------------------
// File
// ---------------------------------------------------------------------------

register({
  name: "file.new",
  title: "New schedule",
  summary: "Discard the current sheet and start an empty schedule-enabled one",
  description: "Discard the current sheet and start an empty schedule-enabled one.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    /**
     * ⚠⚠ **TEN EMPTY ROWS, NOT NONE.** Reported 2026-09-14: there was no easy way to add a cell
     * without one already on the screen — rows are inserted RELATIVE to a row, so a genuinely blank sheet
     * has no way in. ⚠ The store primitive still makes a blank one: ten test files call it and index
     * from `rows[0]`, and shifting those underneath would be a change nobody asked for. This is the
     * door a PERSON uses, and both of them — File ▸ New and the start screen — come through here.
     */
    store().newSheet(STARTER_ROWS);
    return null;
  },
});

register({
  name: "file.close",
  title: "Close",
  summary: "Close the current schedule and return to the start screen",
  description:
    "Close the open schedule and return to the start screen. Refuses when there are unsaved changes unless discardUnsaved is true. Disconnects any active collaboration room before closing.",
  kind: "mutate",
  params: z.object({
    discardUnsaved: z.boolean().optional().describe("Discard unsaved changes on the open schedule"),
  }),
  handler: ({ discardUnsaved }) => {
    const s = store();
    if (!s.documentOpen) return { error: "No schedule is currently open." };
    if (hasUnsavedWork(s) && !discardUnsaved) {
      return { error: "The open schedule has unsaved changes. Save it first, or close anyway to discard them." };
    }
    const collab = useCollabStore.getState();
    if (collab.room !== null || collab.status !== "idle") {
      collab.disconnect();
    }
    s.closeDocument();
    return { closed: true };
  },
});

// ---------------------------------------------------------------------------
// Templates — §18.4. The chooser (`ui/NewScheduleDialog.tsx`) and Save as template… are doors
// onto these; the list and the name resolution are `conductor/templates.ts`.
// ---------------------------------------------------------------------------

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");

register({
  name: "file.newFromTemplate",
  title: "New schedule…",
  summary: "Start a new schedule — blank, from a shipped starter, or from one of your saved templates",
  description:
    "Start a new schedule from a template, dated from a chosen start. The choices are listed by template.list: Blank, three shipped starters (a building fit-out, an earthworks and drainage package, and a skeleton programme with a 5-day and a 7-day calendar), and any templates saved with template.save. Every date in the template moves with the start date, except calendar holidays, which are real dates. The start defaults to next Monday. It replaces what is on screen, so a schedule with unsaved changes is refused unless replaceUnsaved is true.",
  kind: "mutate",
  params: z.object({
    template: z.string().describe("Blank, or a template's name or id from template.list"),
    start: ISO_DAY.optional().describe("The project start, YYYY-MM-DD. Defaults to next Monday"),
    name: z.string().optional().describe("The new schedule's name. Defaults to the template's"),
    initialView: z
      .enum(["auto", "grid", "board", "network", "calendar", "dashboard"])
      .optional()
      .describe("Optional surface to open after creating from template"),
    replaceUnsaved: z.boolean().optional().describe("Discard unsaved changes on the open schedule"),
  }),
  handler: async ({ template, start, name, initialView, replaceUnsaved }) => {
    const s = store();
    if (s.documentOpen && hasUnsavedWork(s) && !replaceUnsaved) {
      return { error: "The open schedule has unsaved changes. Save it first, or start the new one anyway to discard them." };
    }
    const when = start ?? nextMonday(localToday());
    if (!isDateStr(when)) return { error: `${when} is not a date. Use YYYY-MM-DD.` };
    const { resolveTemplate } = await import("../templates");
    const found = resolveTemplate(template);
    if ("error" in found) return found;
    if (found.kind === "blank") {
      store().newSheet(STARTER_ROWS, when);
      // Renamed through the new-document door, so the name is not an undo step.
      if (name?.trim()) store().newFromTemplate({ ...store().sheet, name: name.trim() });
      if (initialView && initialView !== "auto") activateInitialView(initialView);
      return { created: store().sheet.name, from: "Blank", start: when, rows: store().sheet.rows.length };
    }
    const sheet = instantiateTemplate(found, { start: when, name });
    store().newFromTemplate(sheet);
    if (initialView && initialView !== "auto") activateInitialView(initialView);
    const result = store().derived;
    return {
      created: sheet.name,
      from: found.name,
      start: when,
      finish: result?.projectFinish ?? null,
      rows: sheet.rows.length,
    };
  },
});

register({
  name: "template.list",
  title: "List schedule templates",
  summary: "The templates a new schedule can start from — blank, the shipped starters and your own",
  description:
    "Every template File > New offers, in its order: Blank, the three shipped starters, then the templates saved in this workspace. Shipped starters cannot be renamed or deleted. Saved templates are kept with the workspace (the app's settings folder on desktop, the browser's storage on the web), not in any schedule file.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => ({ templates: (await import("../templates")).templateChoices() }),
});

register({
  name: "template.save",
  title: "Save as template…",
  summary: "Save this schedule's structure as a template a new schedule can start from",
  description:
    "Save the open schedule's STRUCTURE as a named template in this workspace. Kept: " +
    KEPT.join("; ") +
    ". Left out: " +
    LEFT_OUT.join("; ") +
    ". It is a copy taken now: later edits to the schedule do not change the template. A name already used by a saved template is refused unless replace is true; the shipped starters' names cannot be reused.",
  kind: "mutate",
  params: z.object({
    name: z.string().describe("What to call the template"),
    description: z.string().optional().describe("A line saying what it is for"),
    replace: z.boolean().optional().describe("Overwrite a saved template of the same name"),
  }),
  handler: async ({ name, description, replace }) => {
    const s = store();
    if (!s.documentOpen) return { error: "Open a schedule to save it as a template." };
    if (s.sheet.rows.length === 0) return { error: "This schedule has no rows to save as a template." };
    const { BLANK_TEMPLATE } = await import("../templates");
    if (STARTER_TEMPLATES.some((t) => t.name.toLowerCase() === name.trim().toLowerCase()) || name.trim().toLowerCase() === BLANK_TEMPLATE) {
      return { error: `"${name.trim()}" is the name of a shipped template. Choose another name.` };
    }
    const saved = await useTemplatesStore.getState().save(s.sheet, name, { description, replace });
    if ("error" in saved) return saved;
    return {
      saved: saved.template.name,
      id: saved.template.id,
      replaced: saved.replaced,
      rows: saved.template.sheet.rows.length,
      kept: KEPT,
      leftOut: LEFT_OUT,
    };
  },
});

/** A saved template by id or name, or the reason it cannot be changed. */
async function savedTemplateFor(ref: string): Promise<{ id: string; name: string } | { error: string }> {
  const { resolveTemplate } = await import("../templates");
  const found = resolveTemplate(ref);
  if ("error" in found) return found;
  if (found.kind !== "saved") return { error: `${found.kind === "blank" ? "Blank" : found.name} ships with the app and cannot be changed.` };
  return { id: found.id, name: found.name };
}

register({
  name: "template.rename",
  title: "Rename a schedule template",
  summary: "Rename one of your saved templates",
  description: "Rename a saved template, found by name or id. The shipped starters cannot be renamed. An empty name is refused.",
  kind: "mutate",
  params: z.object({ template: z.string(), name: z.string() }),
  handler: async ({ template, name }) => {
    const found = await savedTemplateFor(template);
    if ("error" in found) return found;
    if (!name.trim()) return { error: "A template needs a name." };
    const { templateChoices } = await import("../templates");
    const clash = templateChoices().find((c) => c.id !== found.id && c.name.toLowerCase() === name.trim().toLowerCase());
    if (clash) return { error: `There is already a template called "${clash.name}".` };
    useTemplatesStore.getState().rename(found.id, name);
    return { renamed: found.name, to: name.trim() };
  },
});

register({
  name: "template.delete",
  title: "Delete a schedule template",
  summary: "Delete one of your saved templates. Schedules made from it are not affected",
  description:
    "Delete a saved template, found by name or id. Schedules already made from it are separate files and are not touched. The shipped starters cannot be deleted.",
  kind: "mutate",
  params: z.object({ template: z.string() }),
  handler: async ({ template }) => {
    const found = await savedTemplateFor(template);
    if ("error" in found) return found;
    useTemplatesStore.getState().remove(found.id);
    return { deleted: found.name, remaining: useTemplatesStore.getState().templates.length };
  },
});

