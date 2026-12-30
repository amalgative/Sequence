/**
 * Sequence's actions — the content half of `plan.md` A12. Forked from nothing:
 * the editor's `actions.ts` is 1,307 lines of `markup.draw` and none of it
 * generalizes.
 *
 * **Invariant 9: nothing is reachable only by clicking.** Every user-facing
 * capability registers here *before* it gets a button, because the registry is
 * what the GUI, the keymap, the command palette, automation actions
 * (`spec.md` §11.4) and MCP (`spec.md` §15.5) all dispatch through. A feature
 * that ships as a click handler is a feature all five surfaces silently lack.
 *
 * The menu bar is a RENDERING of this registry, not a parallel implementation —
 * that is the whole payoff of A13, and what stops the surfaces drifting. Adding
 * a feature means adding an action here first.
 *
 * Only capabilities that actually work are registered: a tool in the MCP
 * manifest that fails when called is worse than an honest short list.
 */

// Registration order is preserved across modules so `surface.json` and
// `COMMAND_REGISTER.html` stay unchanged.
import "./actions/appFileActions";
import "./actions/taskTemplateActions";
import "./actions/fileIoActions";
import "./actions/editScheduleActions";
import "./actions/costScenarioActions";
import "./actions/sovActions";
import "./actions/resourceAutomationActions";
import "./actions/myWorkActions";
import "./actions/interopActions";
import "./actions/spreadsheetActions";
import "./actions/columnSetActions";
import "./actions/taskEditActions";
import "./actions/viewFilterGroupActions";
import "./actions/viewFormatActions";
import "./actions/mapReportPackActions";
import "./actions/reportPackSnapshotActions";
import "./actions/outputLookaheadActions";
import "./actions/searchShellActions";
import "./actions/permissionSettingsActions";
import "./actions/workspaceCollabActions";
import "./actions/historyCalendarActions";
import "./actions/projectActions";
import "./actions/networkActions";
import "./actions/moodboardActions";
import "./actions/tailActions";

import { conductor } from "./conductor";
import { recordDiagnostic } from "../state/diagnosticsStore";

conductor.setObserver((e) => {
  if (e.name === "developer.diagnostics") return;
  recordDiagnostic({
    kind: "action",
    name: e.name,
    durationMs: Math.round(e.durationMs * 10) / 10,
    ok: e.ok,
    detail: e.error,
  });
});

export { conductor };
export { readyPlotContext } from "./actions/plotContext";
export { ganttImageRequest } from "./actions/outputLookaheadActions";
export { summarizeLink, type PublishedLinkSummary } from "./actions/workspaceCollabActions";
