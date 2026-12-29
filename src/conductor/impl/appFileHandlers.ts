import { localToday, store } from "./handlerHelpers";
import { sequenceHost } from "../../licensing/sequenceHost";
import { openTour } from "../../state/tourStore";
import { KOFI_URL, SUPPORT_EMAIL, githubIssueUrl, issueMailBody, issueMailSubject } from "../../licensing/core/host.ts";
import { isOpenLicence, type OpenLicence } from "../../licensing/core/types.ts";
import { COLUMN_TYPES, CONSTRAINT_TYPES, RELATIONSHIP_TYPES, VIEW_TYPES } from "../../model";
import { KEPT, LEFT_OUT, instantiateTemplate, isDateStr, nextMonday } from "../../model/scheduleTemplate";
import { STARTER_TEMPLATES } from "../../model/starterTemplates";
import { useTemplatesStore } from "../../state/templatesStore";
import { activateInitialView } from "../actions/projectActions";
import { hasTauri } from "../../ipc/commands";
import { UNWIRED, formatChord, parseChord, keys } from "../../keys";
import { hasUnsavedWork } from "../../store/sheetStore";
import { useCollabStore } from "../../state/collabStore";
import type * as _AT from "../actions/appFileActions";

const STARTER_ROWS = 10;
const sequenceLicence = (): OpenLicence => {
  const e = sequenceHost.eula;
  if (!isOpenLicence(e)) throw new Error("Sequence's compiled-in document is not an open license — re-sync src/licensing from amalgative-support");
  return e;
};

async function savedTemplateFor(ref: string): Promise<{ id: string; name: string } | { error: string }> {
  const { resolveTemplate } = await import("../templates");
  const found = resolveTemplate(ref);
  if ("error" in found) return found;
  if (found.kind !== "saved") return { error: `${found.kind === "blank" ? "Blank" : found.name} ships with the app and cannot be changed.` };
  return { id: found.id, name: found.name };
}

export const h_app_info = () => ({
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
  });
export const h_help_about = () => {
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
  };
export const h_help_eula = () => {
    const licence = sequenceLicence();
    return {
      name: licence.name,
      spdx: licence.spdx,
      copyright: licence.copyright,
      sha256: licence.sha256,
      text: licence.markdown,
    };
  };
export const h_help_acknowledgements = async () => {
    const mod = await sequenceHost.loadNotices?.();
    return {
      count: mod?.NOTICES.length ?? 0,
      components: (mod?.NOTICES ?? []).map((n) => ({ name: n.name, version: n.version, license: n.license })),
    };
  };
export const h_app_checkForUpdates = async () => {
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
  };
export const h_help_docs = async () => {
    // ⚠ AWAITED. `openExternal` rejects when the launch fails, and this action
    // reporting `{ opened }` over a browser that never opened was the bug.
    await sequenceHost.openExternal(sequenceHost.docsUrl);
    return { opened: sequenceHost.docsUrl };
  };
export const h_help_report = async () => {
    await sequenceHost.openMail(
      SUPPORT_EMAIL,
      issueMailSubject(sequenceHost.build, "Issue"),
      issueMailBody(sequenceHost.build, "Issue", sequenceHost.eula),
    );
    return { composed: "issue", identifier: sequenceHost.build.full };
  };
export const h_help_feature = async () => {
    await sequenceHost.openMail(
      SUPPORT_EMAIL,
      issueMailSubject(sequenceHost.build, "Feature request"),
      issueMailBody(sequenceHost.build, "Feature request", sequenceHost.eula),
    );
    return { composed: "feature", identifier: sequenceHost.build.full };
  };
export const h_help_github = async () => {
    const url = githubIssueUrl(sequenceHost.build, sequenceHost.eula);
    if (!url) throw new Error("This build names no public repository to open an issue in.");
    // ⚠ AWAITED, like the mail actions: a browser that fails to launch must fail the action.
    await sequenceHost.openExternal(url);
    return { opened: url, public: true };
  };
export const h_help_support = async () => {
    await sequenceHost.openExternal(KOFI_URL);
    return { opened: "ko-fi", grants: "nothing — a contribution is a gift" };
  };
export const h_help_tour = () =>
    openTour() ? { started: true } : { started: false, reason: "There is no window to show the tour in." };
export const h_help_shortcuts = () => ({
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
  });
export const h_schema_describe = () => ({
    columnTypes: COLUMN_TYPES,
    constraintTypes: CONSTRAINT_TYPES,
    relationshipTypes: RELATIONSHIP_TYPES,
    viewTypes: VIEW_TYPES,
  });
export const h_file_new = () => {
    /**
     * ⚠⚠ **TEN EMPTY ROWS, NOT NONE.** Reported 2026-09-14: there was no easy way to add a cell
     * without one already on the screen — rows are inserted RELATIVE to a row, so a genuinely blank sheet
     * has no way in. ⚠ The store primitive still makes a blank one: ten test files call it and index
     * from `rows[0]`, and shifting those underneath would be a change nobody asked for. This is the
     * door a PERSON uses, and both of them — File ▸ New and the start screen — come through here.
     */
    store().newSheet(STARTER_ROWS);
    return null;
  };
export const h_file_close: (args: _AT.P_file_close) => unknown = ({ discardUnsaved }) => {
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
  };
export const h_file_newFromTemplate: (args: _AT.P_file_newFromTemplate) => unknown = async ({ template, start, name, initialView, replaceUnsaved }) => {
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
  };
export const h_template_list = async () => ({ templates: (await import("../templates")).templateChoices() });
export const h_template_save: (args: _AT.P_template_save) => unknown = async ({ name, description, replace }) => {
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
  };
export const h_template_rename: (args: _AT.P_template_rename) => unknown = async ({ template, name }) => {
    const found = await savedTemplateFor(template);
    if ("error" in found) return found;
    if (!name.trim()) return { error: "A template needs a name." };
    const { templateChoices } = await import("../templates");
    const clash = templateChoices().find((c) => c.id !== found.id && c.name.toLowerCase() === name.trim().toLowerCase());
    if (clash) return { error: `There is already a template called "${clash.name}".` };
    useTemplatesStore.getState().rename(found.id, name);
    return { renamed: found.name, to: name.trim() };
  };
export const h_template_delete: (args: _AT.P_template_delete) => unknown = async ({ template }) => {
    const found = await savedTemplateFor(template);
    if ("error" in found) return found;
    useTemplatesStore.getState().remove(found.id);
    return { deleted: found.name, remaining: useTemplatesStore.getState().templates.length };
  };
