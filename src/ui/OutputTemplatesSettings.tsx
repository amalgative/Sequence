/**
 * Settings ▸ Output ▸ Templates — `spec.md` §18.2.1's row, §12.5's clause.
 *
 * ⚠⚠ **A BESPOKE SURFACE, ON §18.2.1's OWN TEST.** The clause sanctions one for
 * a section with *"no value to point a control at"*, and says in as many words
 * that *"the test is whether the section has a value to point a control at, not
 * which section it is"*. A template is a record a person creates — §18.3's
 * reasoning for Profiles, one row up — so the list is not a setting. **And an
 * `enum` control could only have offered the SHIPPED ids**, which means the one
 * template a firm actually made could never have been its default: half a
 * feature, wearing the shape of a whole one.
 *
 * ⚠⚠ **THIS SECTION WAS A REFUSAL AND THE REFUSAL IS OVERRULED (ruled
 * 2026-09-01).** Its `waitingOn` read *"Templates are edited in the output panel
 * rather than here."* — true, and not an answer to §18.2.1, which asks for
 * *"the workspace's output templates and WHICH IS THE DEFAULT"*. **Nothing in
 * the product could name a default.** `outputStore.hydrate` fell to
 * `templates[0].id`, so a firm's own template was never the one a session opened
 * on, however many times it was chosen.
 *
 * ⚠ **EDITING STAYS IN THE OUTPUT PANEL.** This surface publishes a default and
 * lists what exists; page setup, columns, timescale and styles are authored
 * where the preview is, because a template is edited against the page it draws.
 * A second editor here would be the two-doors defect this repo has spent three
 * guards on — and the old refusal was right about that half.
 */

import { useState } from "react";
import { useOutputStore } from "../state/outputStore";
import { useSettingsStore } from "../state/settingsStore";
import { PAGE_SIZE_LABELS } from "../model/pageSize";
import { pageSize } from "../output/template";
import { heading, hint, label, metaBtn } from "./settingsType";
import { specRef } from "./specRef";

/** Shared with `ProfilesSettings`, which lists records the same way. */
const row: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  flexWrap: "wrap",
  padding: "8px 0",
  borderBottom: "1px solid var(--border)",
};

export function OutputTemplatesSettings() {
  const templates = useOutputStore((s) => s.templates);
  const defaultId = useOutputStore((s) => s.defaultId);
  const defaultPageSize = useSettingsStore((s) => s.settings.output.defaultPageSize);
  const [newName, setNewName] = useState("");

  /**
   * ⚠ **`null` is rendered as the first template, not as "none".** That is what
   * the product actually does — `hydrate` falls to `templates[0].id` — and a
   * list where nothing is marked while a session demonstrably opens on
   * something is the surface disagreeing with the app about its own state.
   */
  const effective = defaultId ?? templates[0]?.id;

  return (
    <div>
      <div style={{ ...hint, marginBottom: 10 }}>
        An output template owns its page setup, columns, timescale and styles
        {specRef("§12.5")}, and owns no data — which is why one schedule can
        produce a forty-page working print and a one-page board slide that cannot
        disagree with each other. They are edited in the output panel, beside the
        page they draw; what is chosen here is which one this workspace opens on.
      </div>

      <div style={heading}>Templates</div>
      {templates.map((t) => (
        <div key={t.id} style={row}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={label}>
              {t.name}
              {t.id === effective && <span style={{ ...hint, marginLeft: 6 }}>· default</span>}
            </div>
            {/*
              ⚠⚠ **`sizeId.toUpperCase()` WAS HERE AND DRIVING CAUGHT IT.** It
              reads fine for `a3` → "A3" and renders the slide as
              **"SLIDE-16-9"**, which is an id shouted at a person rather than a
              page size. `PAGE_SIZES` owns the labels — "Slide 16:9",
              "ANSI A (Letter)" — and a second rendering of the same vocabulary
              was always going to disagree with it.
            */}
            <div style={hint}>
              {t.family} · {pageSize(t.page.sizeId)?.label ?? t.page.sizeId} {t.page.orientation}
            </div>
          </div>
          {t.id === effective ? (
            // ⚠ Disabled rather than absent. A row whose control vanishes when it
            // is chosen makes the list jump under the pointer, and there is
            // nothing to press that would change anything.
            <button style={metaBtn} disabled aria-label={`${t.name} is the default`}>
              Default
            </button>
          ) : (
            <button
              style={metaBtn}
              aria-label={`Make default: ${t.name}`}
              onClick={() => useOutputStore.getState().setDefault(t.id)}
            >
              Make default
            </button>
          )}
        </div>
      ))}

      {defaultId !== null && (
        <button
          style={{ ...metaBtn, marginTop: 10 }}
          aria-label="Clear the default output template"
          onClick={() => useOutputStore.getState().setDefault(null)}
        >
          Clear
        </button>
      )}
      <div style={{ ...hint, marginTop: 8 }}>
        With none chosen, a session opens on the first template in the list.
      </div>

      <div style={{ display: "flex", gap: 6, marginTop: 12, alignItems: "center" }}>
        <input
          type="text"
          value={newName}
          placeholder="New template name…"
          aria-label="New blank template name"
          onChange={(e) => setNewName(e.target.value)}
          style={{
            flex: 1,
            minWidth: 0,
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            color: "var(--text)",
            font: "inherit",
            fontSize: 12,
            padding: "4px 8px",
          }}
        />
        <button
          style={metaBtn}
          aria-label="New blank template"
          onClick={() => {
            const name = newName.trim() || `Template ${templates.length + 1}`;
            useOutputStore.getState().create(name);
            setNewName("");
          }}
        >
          New ({PAGE_SIZE_LABELS[defaultPageSize]})
        </button>
      </div>
    </div>
  );
}
