/**
 * A colleague unshares a scenario this person can see (0.6.6) — said politely, and focus put somewhere
 * that still exists.
 *
 * ⚠⚠ **The control that had focus goes without anybody pressing it.** Looking at a colleague's shared
 * scenario puts its banner above the grid, a Return to live button in the Scenarios panel and, if it
 * is open there, its conversation. When the colleague unshares it, all of them go at once: focus on any
 * of them fell to `<body>`, where the app's keys do nothing and a screen reader has nowhere to be — the
 * failure the 0.6.5 re-walk fixed for controls that remove themselves (`focusRescue.ts`). The same
 * rule decides here (`rescueTarget`, through `rescueFocusSoon`): only focus that was LOST moves.
 *
 * ⚠ The store records the withdrawal (`scenarioUnshared`, set by `applyRemoteScenario` from the room
 * only), so a person's own Return or Unshare — which say and rescue for themselves — never comes here.
 */

import type { ScenarioUnshared, useSheetStore } from "../store/sheetStore";
import { rescueFocusSoon } from "./focusRescue";

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** The sentence a screen reader hears — who unshared what, and what became of it here. */
export function unsharedSentence(u: ScenarioUnshared): string {
  const who = capital(u.by);
  return u.wasOpen
    ? `${who} unshared “${u.name}”, so it has closed and the live schedule is back.`
    : `${who} unshared “${u.name}”; it has gone from your Scenarios panel.`;
}

/**
 * What the always-mounted unshare region says — `""` when the scenario was OPEN (0.6.6 accessibility walk).
 *
 * ⚠⚠ **Heard twice, once from each.** Closing a scenario that was open to look at also shows the
 * transient notice ("“…” is no longer shared — Kim unshared it — so it has closed…",
 * `sheetStore.applyRemoteScenario`), and the notice is a live region too: a screen reader read the same
 * news back to back. The notice is the one a sighted person sees, so it is the one voice there; this
 * region speaks only for the scenario that was NOT open, whose going is shown by nothing but a line
 * leaving the Scenarios panel. `""` also clears it, so the next unshare is a change and is heard.
 */
export function unsharedSpeech(u: ScenarioUnshared): string {
  return u.wasOpen ? "" : unsharedSentence(u);
}

/** Where focus that WAS in the Scenarios panel lands: the panel's next room scenario, else its first own one. */
function panelCandidates(): (HTMLElement | null)[] {
  return [
    document.querySelector<HTMLElement>("[data-room-scenario] button"),
    document.querySelector<HTMLElement>("[data-scenario-row] button"),
  ];
}

/**
 * Watch the store for a room scenario withdrawn by its sharer: say it, and rescue focus once React has
 * taken its controls away. Returns the unsubscribe. `say` is the always-mounted polite live region's
 * setter — a region that arrives already holding its words says nothing (the 0.6.5 re-walk's rule).
 */
export function watchScenarioUnshared(store: typeof useSheetStore, say: (text: string) => void): () => void {
  return store.subscribe((s, prev) => {
    const u = s.scenarioUnshared;
    if (!u || u === prev.scenarioUnshared) return;
    say(unsharedSpeech(u));
    // ⚠ Read NOW, before React re-renders: the element that has focus is still the one that is going.
    const from = typeof document === "undefined" ? null : (document.activeElement as (Element & { closest?: (sel: string) => Element | null }) | null);
    const inPanel = !!from?.closest?.("[data-room-scenarios], [data-scenario-conversation], [data-scenario-row]");
    rescueFocusSoon(() => (inPanel ? panelCandidates() : []));
  });
}
