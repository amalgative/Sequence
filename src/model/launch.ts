/**
 * §18.2.1's **what opens on launch** — the vocabulary.
 *
 * ⚠⚠ **IN `model/` FOR THE REASON `displayFormat.ts` RECORDS: three places need
 * the same list.** `engine/settings/schema.ts` validates it, `model/settingsTree.ts`
 * offers it, and `ui/startup.ts` decides on it. A list restated in any of them
 * is a second door that can drift — `enumDoors.test.ts` refuses exactly that,
 * and it refused this file's first draft, where the schema spelled the values
 * out inline while `ui/startup.ts` exported them.
 *
 * ⛔ It cannot live in `engine/settings/schema.ts`: `settingsTree.ts` needs the
 * values at RUNTIME to build the options, `settingsTree.ts` is `model/`, and
 * `architecture.test.ts` keeps `MODEL_REACHES_UP` empty — a model that reaches
 * up into engine is the direction that file exists to refuse.
 */

export const LAUNCH_CHOICES = ["demo", "blank", "lastFile"] as const;
export type LaunchChoice = (typeof LAUNCH_CHOICES)[number];

/**
 * What each choice is called on screen.
 *
 * ⚠ A `Record` keyed by the union rather than a parallel array, so adding a
 * fourth choice fails to COMPILE until it has a label — a settings row offering
 * a blank option is the shape this repo keeps finding.
 */
export const LAUNCH_LABELS: Record<LaunchChoice, string> = {
  demo: "The demo programme",
  blank: "An empty sheet",
  lastFile: "The file I had open last",
};
