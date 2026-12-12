/**
 * Where the Detail pane goes — `spec.md` §18.2.1, Interface ▸ Layout.
 *
 * ⚠⚠ **A FUNCTION BECAUSE THERE ARE TWO DOORS, AND THIS REPO HAS BEEN CAUGHT BY
 * THAT SHAPE BEFORE.** `App.onReady` places the pane when the shell starts and
 * `showDockPanel` places it again every time somebody reopens it from the rail,
 * the View menu or an action. Both hard-coded `direction: "below"` and the 26%
 * height, and `showDockPanel`'s own docblock explains why they had to match —
 * *"a pane that comes back a different size reads as the app having lost the
 * layout"*. The same is true of an edge. **Two call sites reading one setting
 * separately is one refactor away from disagreeing**, so they read one function.
 *
 * ⚠ Pure and React-free on purpose: the decision is testable without a dock,
 * and dockview cannot be stood up in the suite.
 */

export type DetailPaneSetting = "below" | "right" | "closed";

export interface DetailPanePlacement {
  /** Whether the pane is placed at all. */
  open: boolean;
  /** dockview's direction, when it is. */
  direction: "below" | "right";
  /**
   * Whether to force the pane's HEIGHT afterwards.
   *
   * ⚠ **Only below.** A pane docked to the right takes its width from
   * dockview's own split, and setting a height on it is a measurement in the
   * wrong axis — it would either do nothing or fight the split.
   */
  sizeToHeight: boolean;
}

/** §18.2.1's Detail-pane placement, from the setting. */
export function detailPanePlacement(setting: DetailPaneSetting): DetailPanePlacement {
  return {
    open: setting !== "closed",
    direction: setting === "right" ? "right" : "below",
    sizeToHeight: setting === "below",
  };
}

/**
 * The same decision for a pane somebody ASKED for.
 *
 * ⚠⚠ **`closed` MUST NOT REFUSE A DIRECT REQUEST.** The setting says what opens
 * on launch; clicking Detail in the rail is a person asking for it now. A
 * shell where the rail button silently did nothing because of a preference set
 * weeks ago is invariant 9's *"nothing reachable only by clicking"* failing from
 * the other side — the control is there and it does not work.
 */
export function detailPaneOnDemand(setting: DetailPaneSetting): DetailPanePlacement {
  return { ...detailPanePlacement(setting), open: true };
}
