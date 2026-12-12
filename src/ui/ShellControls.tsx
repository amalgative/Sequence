import { ThemeSelect } from "./ThemeSelect";
import { ProfileSelect } from "./ProfileSelect";
import { useNativeMenuBar } from "./nativeMenu";

/**
 * The theme and profile pickers — declared once, in whichever chrome is that platform's home.
 *
 * ## ⛔⛔ WHY THE STATUS BAR ON macOS
 *
 * Asked for twice: move the theme and profile dropdowns to the line below, to save space. Once
 * the menus moved to the system bar, the shell's own row held nothing but these two — a whole bar
 * of chrome for two selects.
 *
 * The line directly below is the SCHEDULE's toolbar, and it was built and abandoned: dockview's
 * default renderer is `onlyWhenVisible`, so that panel unmounts when you change to the Board or
 * Calendar tab. The controls would have jumped between rows on a tab change — whether they would pop
 * between the two was asked before anyone had looked, and they would have.
 *
 * ▶ The STATUS BAR is shell-level and always mounted, so it never unmounts with a panel. On macOS
 * these live there and the top row is gone entirely — the whole row saved, and nothing moves.
 *
 * ## ⚠ ONE DECLARATION, TWO POSSIBLE HOMES
 *
 * Both call sites render this component; each passes where IT is, and the component renders only in
 * the home this platform uses. A copy in each place would be the two-copies defect that has cost
 * this family a Stamp shortcut, four versions of one naming rule, and an interchange table that
 * under-reported the product for weeks.
 *
 * ⚠ Windows and Linux are unchanged: their row still carries the menus, so moving two controls out
 * of it would save nothing and alter a layout nobody complained about.
 */
export function ShellControls({ home }: { home: "shell" | "status" }) {
  /*
   * ⚠ INSTALLED, not the platform. If `set_app_menu` fails, the in-window menus stay — and so must
   * their row, and so must these controls in it. One flag decides all three, so they cannot
   * disagree and leave the controls in a row that is not being drawn.
   */
  const nativeMenuBar = useNativeMenuBar();
  if (home !== (nativeMenuBar ? "status" : "shell")) return null;
  return (
    <>
      <ThemeSelect />
      <ProfileSelect />
    </>
  );
}
