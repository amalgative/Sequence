import { NO_ARGS, register } from "./context";
import { z } from "zod";
import { KEPT, LEFT_OUT } from "../../model/scheduleTemplate";

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");

let _implPromise: Promise<typeof import("../impl/appFileHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/appFileHandlers"));

register({
  name: "app.info",
  title: "Application info",
  summary: "Which surface this is (desktop or web) and what it can do",
  description:
    "Which surface this is (desktop or web) and what it can do. An agent should call this first — several operations are withheld from the web surface, and they are refused by capability rather than hidden.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_app_info(),
});

register({
  name: "help.about",
  title: "About Amalgative Sequence",
  summary: "This build's identity — version, channel, release date, and the open-source license it is released under",
  description:
    "This build's identity — version, channel, release date, and the open-source license it is released under. The identifier is the only thing that identifies a build, so it is what a bug report needs.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_help_about(),
});

register({
  name: "help.eula",
  title: "License",
  summary: "The open-source license this build is released under, and its full text",
  description:
    "The open-source license this build is released under — Apache License 2.0 — with its SPDX identifier, copyright line and full text, exactly as the repository's LICENSE states it.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_help_eula(),
});

register({
  name: "help.acknowledgements",
  title: "Acknowledgements",
  summary: "The open-source components this build is made of, with their licenses",
  description:
    "The open-source components this build is made of, with their licenses. Reproducing these is a license obligation under MIT, BSD and Apache-2.0 rather than a courtesy.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_help_acknowledgements(),
});

register({
  name: "app.checkForUpdates",
  title: "Check for updates",
  summary: "Ask whether a newer build exists, and report what was found",
  description:
    "Check whether a newer build of Sequence is available. ⚠⚠ It REPORTS; it never installs. Nothing may install without consent, so installing is a separate click after the unsaved-changes prompt. ⚠ A copy installed by a package manager answers `unavailable` with the reason rather than offering something it must not do: replacing a `.deb`'s binary from inside the app would leave the package database describing a file that is no longer there.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_app_checkForUpdates(),
});

register({
  name: "help.docs",
  title: "Documentation",
  summary: "Open the documentation website in the default browser",
  description: "Open the documentation website in the default browser.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_help_docs(),
});

register({
  name: "help.report",
  title: "Report an Issue",
  summary: "Compose a bug report in the default mail client, with this build's identifier prefilled",
  description:
    "Compose a bug report in the default mail client, with this build's identifier prefilled. ⚠ The prefill is the point: Sequence is open source and issues no license key, so the identifier is the only thing that places a report against a build.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_help_report(),
});

register({
  name: "help.feature",
  title: "Request a Feature",
  summary: "Compose a feature request in the default mail client, with this build's identifier prefilled",
  description: "Compose a feature request in the default mail client, with this build's identifier prefilled.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_help_feature(),
});

register({
  name: "help.github",
  title: "Open an Issue on GitHub",
  summary: "Open a new, PUBLIC issue on Sequence's GitHub repository, with this build's version prefilled",
  description:
    "Open a new issue on Sequence's public GitHub repository in the default browser, with this build's version and platform prefilled. ⚠ The issue is PUBLIC and needs a GitHub account — do not include project names, schedules or drawings; Report an Issue (email) is the private route.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_help_github(),
});

register({
  name: "help.support",
  title: "Support Development",
  summary: "Open the Ko-fi page",
  description:
    "Open the Ko-fi page. ⚠ A contribution is a gift: it grants no license, no entitlement and no claim on any future release, and Settings ▸ License says so.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_help_support(),
});

register({
  name: "help.tour",
  title: "Take the tour",
  summary: "Show the short welcome tour of the main parts of the window",
  description:
    "Show the short welcome tour: six steps, each pointing at a part of the window — the panels rail, the grid and Gantt, recording progress, the look-ahead, reports and export, and updates. Back, Next and Skip tour move through it; Esc skips. With no schedule open it opens the example schedule when a step needs one to point at. Returns started: false with a reason when there is no window to show it in.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_help_tour(),
});

register({
  name: "help.shortcuts",
  title: "Keyboard shortcuts",
  summary: "Every key binding for this platform, plus the ones specified but not wired yet and why",
  description:
    "Every key binding, resolved for this platform, plus the ones that are planned but not wired yet, and why. An agent asking 'what can I press' gets the same answer the Help menu shows.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_help_shortcuts(),
});

register({
  name: "schema.describe",
  title: "Describe the data model",
  summary: "The column types, constraint types, relationship types and view types this build understands",
  description:
    "The column types, constraint types, relationship types and view types this build understands. Lets a client discover the vocabulary instead of hardcoding it.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_schema_describe(),
});

register({
  name: "file.new",
  title: "New schedule",
  summary: "Discard the current sheet and start an empty schedule-enabled one",
  description: "Discard the current sheet and start an empty schedule-enabled one.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_file_new(),
});

const _p_file_close = z.object({
    discardUnsaved: z.boolean().optional().describe("Discard unsaved changes on the open schedule"),
  });
export type P_file_close = z.infer<typeof _p_file_close>;
register({
  name: "file.close",
  title: "Close",
  summary: "Close the current schedule and return to the start screen",
  description:
    "Close the open schedule and return to the start screen. Refuses when there are unsaved changes unless discardUnsaved is true. Disconnects any active collaboration room before closing.",
  kind: "mutate",
  params: _p_file_close,
  handler: async (args) => (await _impl()).h_file_close(args),
});

const _p_file_newFromTemplate = z.object({
    template: z.string().describe("Blank, or a template's name or id from template.list"),
    start: ISO_DAY.optional().describe("The project start, YYYY-MM-DD. Defaults to next Monday"),
    name: z.string().optional().describe("The new schedule's name. Defaults to the template's"),
    initialView: z
      .enum(["auto", "grid", "board", "network", "calendar", "dashboard"])
      .optional()
      .describe("Optional surface to open after creating from template"),
    replaceUnsaved: z.boolean().optional().describe("Discard unsaved changes on the open schedule"),
  });
export type P_file_newFromTemplate = z.infer<typeof _p_file_newFromTemplate>;
register({
  name: "file.newFromTemplate",
  title: "New schedule…",
  summary: "Start a new schedule — blank, from a shipped starter, or from one of your saved templates",
  description:
    "Start a new schedule from a template, dated from a chosen start. The choices are listed by template.list: Blank, three shipped starters (a building fit-out, an earthworks and drainage package, and a skeleton programme with a 5-day and a 7-day calendar), and any templates saved with template.save. Every date in the template moves with the start date, except calendar holidays, which are real dates. The start defaults to next Monday. It replaces what is on screen, so a schedule with unsaved changes is refused unless replaceUnsaved is true.",
  kind: "mutate",
  params: _p_file_newFromTemplate,
  handler: async (args) => (await _impl()).h_file_newFromTemplate(args),
});

register({
  name: "template.list",
  title: "List schedule templates",
  summary: "The templates a new schedule can start from — blank, the shipped starters and your own",
  description:
    "Every template File > New offers, in its order: Blank, the three shipped starters, then the templates saved in this workspace. Shipped starters cannot be renamed or deleted. Saved templates are kept with the workspace (the app's settings folder on desktop, the browser's storage on the web), not in any schedule file.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_template_list(),
});

const _p_template_save = z.object({
    name: z.string().describe("What to call the template"),
    description: z.string().optional().describe("A line saying what it is for"),
    replace: z.boolean().optional().describe("Overwrite a saved template of the same name"),
  });
export type P_template_save = z.infer<typeof _p_template_save>;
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
  params: _p_template_save,
  handler: async (args) => (await _impl()).h_template_save(args),
});

const _p_template_rename = z.object({ template: z.string(), name: z.string() });
export type P_template_rename = z.infer<typeof _p_template_rename>;
register({
  name: "template.rename",
  title: "Rename a schedule template",
  summary: "Rename one of your saved templates",
  description: "Rename a saved template, found by name or id. The shipped starters cannot be renamed. An empty name is refused.",
  kind: "mutate",
  params: _p_template_rename,
  handler: async (args) => (await _impl()).h_template_rename(args),
});

const _p_template_delete = z.object({ template: z.string() });
export type P_template_delete = z.infer<typeof _p_template_delete>;
register({
  name: "template.delete",
  title: "Delete a schedule template",
  summary: "Delete one of your saved templates. Schedules made from it are not affected",
  description:
    "Delete a saved template, found by name or id. Schedules already made from it are separate files and are not touched. The shipped starters cannot be deleted.",
  kind: "mutate",
  params: _p_template_delete,
  handler: async (args) => (await _impl()).h_template_delete(args),
});
