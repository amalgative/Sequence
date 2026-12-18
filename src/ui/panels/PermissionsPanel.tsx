/**
 * Permissions — `spec.md` §14, `plan.md` D12, invariant 6.
 *
 * D12 put this panel entirely in Sequence, tenant and seat administration
 * included, rather than splitting it with the collaboration server's own admin
 * GUI. What D12 explicitly did NOT do is move enforcement.
 *
 * ⚠ **The banner at the top of this panel is the most important thing in the
 * file.** Every rule authored here is inert until Phase 4's server evaluates it
 * (invariant 6, `docs/hosting.md` §2.6). An author who believed a dynamic view
 * was already hiding rows from a subcontractor would be wrong, and would find
 * out from the subcontractor. Nothing in this panel filters anything on screen,
 * on purpose: a client-side filter would be "a UI convenience wearing a
 * permission's clothes", and building one here would teach exactly the trust
 * that the sentence warns against.
 *
 * ⚠ The exposure counts beside a dynamic view are an AUTHORING aid — §14.4's
 * "exactly the rows and columns that object exposes", shown as a number before
 * the thing is sent rather than after.
 */

import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { isSaveableAssignment, usePermissionsStore } from "../../state/permissionsStore";
import { Select } from "../../common/Select";
import { conductor } from "../../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import {
  ROLES,
  SCOPES,
  viewExposure,
  type Role,
  type Scope,
} from "../../model/permissions";
import { matchesFilter } from "../../model/arrange";
import { formatPermissionsAuditMarkdown } from "../../model/panelSummaries";
import { SpecRef, specRef } from "../specRef";

import { row, field, groupTitle } from "./permissionsPanelStyles";
import { EffectiveRole, MentionGrants } from "./PermissionsGrantsSection";
import { RoomSection, ServerModel } from "./PermissionsRoomSection";
import { ViewRowFilter, ShareControls, PublishedLinks } from "./PermissionsSharingSection";
import { useT } from "../../i18n";

export function PermissionsPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const assignments = usePermissionsStore((s) => s.assignments);
  const dynamicViews = usePermissionsStore((s) => s.dynamicViews);
  const store = usePermissionsStore();
  const [permSearch, setPermSearch] = useState("");
  const [exportNote, setExportNote] = useState<string | null>(null);
  const query = permSearch.trim().toLowerCase();
  const visibleAssignments = assignments.filter((a) => {
    if (!query) return true;
    return `${a.principal.id} ${a.role} ${a.scope}`.toLowerCase().includes(query);
  });
  const visibleDynamicViews = dynamicViews.filter((v) => {
    if (!query) return true;
    const principals = v.principals.map((p) => p.id).join(" ");
    return `${v.name} ${principals}`.toLowerCase().includes(query);
  });

  const exportMatrixCsv = async () => {
    const r = await conductor.dispatch("permission.exportMatrixCsv", {});
    const res = (r.ok ? r.result : { error: String(r.error) }) as { filename?: string; csv?: string; assignments?: number; error?: string };
    if (res.error || typeof res.csv !== "string") {
      setExportNote(res.error ?? "Could not export permissions matrix.");
      return;
    }
    const written = await saveArtifact({
      defaultName: res.filename ?? "permissions.csv",
      data: res.csv,
      mime: "text/csv;charset=utf-8",
      format: ARTIFACT_FORMATS.csv,
      title: tr("Export permissions matrix CSV"),
    });
    setExportNote(written ? `Exported permissions matrix (${res.assignments ?? 0} assignments).` : "Export cancelled.");
  };
  /**
   * Row lookup for the exposure counts below.
   *
   * ⚠ One map for every dynamic view, not a `find` per row. See the note at the
   * list itself — the naive version is quadratic and looks fine on eight rows.
   */
  const rowById = new Map<string, (typeof sheet.rows)[number]>(
    sheet.rows.map((r) => [r.id, r]),
  );

  return (
    <div className="rail-panel-body">
      {/*
        ⚠ Not a dismissible toast, not a tooltip. The one claim this panel must
        never let an author make by accident is "I have restricted this", and the
        sentence has to be visible at the moment they write a rule.
      */}
      <div
        className="rail-card"
        style={{
          border: "1px solid var(--warning, #f5b301)",
          fontSize: 11,
          lineHeight: 1.5,
          color: "var(--text)",
        }}
      >
        <div>
          <strong>These rules are enforced by the SERVER, not by this app.</strong>{" "}
          Permission is evaluated per reader, per row, per column, when somebody joins
          this schedule&rsquo;s room — so they apply to people who connect, and to nobody
          else. <strong>A schedule with no room, or a copy of the file, carries no
          restrictions at all:</strong> anyone holding it has the whole thing.
        </div>
      </div>

      <RoomSection />

      <MentionGrants />

      <ServerModel />

      <PublishedLinks />

      <div style={{ ...groupTitle, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
        <span>{tr("Role assignments")}<SpecRef style="dot">§14.1</SpecRef></span>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          <button
            type="button"
            data-permissions-copy-audit
            onClick={async () => {
              const rowsMap = new Map(sheet.rows.map((r) => [String(r.id), r]));
              const dynamicSummary = visibleDynamicViews.map((v) => {
                const exp = viewExposure(sheet, v, (rowId) => {
                  const r = rowsMap.get(rowId);
                  return r ? matchesFilter(sheet, r, { filter: v.rows }) : false;
                });
                return {
                  name: v.name,
                  rows: exp.rows,
                  totalRows: exp.totalRows,
                  columns: exp.columns,
                  totalColumns: exp.totalColumns,
                  editableColumns: v.editableColumnIds.length,
                };
              });
              const md = formatPermissionsAuditMarkdown({
                sheetName: sheet.name,
                assignments: visibleAssignments,
                dynamicViews: dynamicSummary,
              });
              try {
                if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
                await navigator.clipboard.writeText(md);
                setExportNote(`Copied permissions audit (${visibleAssignments.length} assignments, ${dynamicSummary.length} views).`);
              } catch {
                setExportNote("Could not access system clipboard — try Export matrix CSV instead.");
              }
            }}
            className="rail-btn"
            style={{ fontSize: 10 }}
          >
            {tr("Copy audit (MD)")}
          </button>
          <button
            type="button"
            data-permissions-export-csv
            onClick={() => void exportMatrixCsv()}
            className="rail-btn"
            style={{ fontSize: 10 }}
          >
            {tr("Export matrix CSV…")}
          </button>
        </div>
      </div>
      <div style={{ padding: "0 12px 6px" }}>
        <input
          type="search"
          data-permissions-search
          aria-label={tr("Search permissions")}
          placeholder={tr("Search permissions…")}
          value={permSearch}
          onChange={(e) => setPermSearch(e.target.value)}
          className="rail-input"
        />
        {exportNote && (
          <div role="status" aria-live="polite" style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 4 }}>
            {exportNote}
          </div>
        )}
      </div>
      {assignments.length === 0 ? (
        <div style={{ ...row, color: "var(--text-dim)" }}>None yet.</div>
      ) : visibleAssignments.length === 0 ? (
        <div style={{ ...row, color: "var(--text-dim)" }}>{tr("No grants match search.")}</div>
      ) : null}
      {visibleAssignments.map((a) => (
        <div key={a.id}>
        <div style={{ ...row, flexWrap: "wrap" }}>
          <Select
            ariaLabel="Principal kind"
            value={a.principal.kind}
            onChange={(v) =>
              store.updateAssignment(a.id, {
                principal: { ...a.principal, kind: v as "user" | "group" },
              })
            }
            options={[
              { value: "user", label: "User" },
              { value: "group", label: "Group" },
            ]}
          />
          <input
            aria-label="Principal"
            value={a.principal.id}
            placeholder="name@example.com"
            onChange={(e) =>
              store.updateAssignment(a.id, { principal: { ...a.principal, id: e.target.value } })
            }
            style={{ ...field, flex: "1 1 130px", minWidth: 110 }}
          />
          <Select
            ariaLabel="Role"
            value={a.role}
            onChange={(v) => store.updateAssignment(a.id, { role: v as Role })}
            options={ROLES.map((r) => ({ value: r, label: r }))}
          />
          <Select
            ariaLabel="Scope"
            value={a.scope}
            onChange={(v) => store.updateAssignment(a.id, { scope: v as Scope })}
            options={SCOPES.map((s) => ({ value: s, label: s }))}
          />
          <button type="button" onClick={() => store.removeAssignment(a.id)} aria-label="Remove assignment">
            ✕
          </button>
        </div>
          {/**
           * ⚠⚠ **A row with no principal is NOT SAVED, and has to say so.**
           * `AssignmentSchema` requires a principal of at least one character,
           * so a draft written to disk was silently dropped on the next load —
           * the user added an assignment, restarted, and it was simply gone.
           * `permissionsStore` now declines to write it; this is the other half,
           * because a rule the user cannot see is a rule that surprises them.
           *
           * ⚠ The row stays fully editable. Naming somebody saves it — there is
           * no separate confirm step to forget.
           *
           * ⚠⚠ **On its OWN LINE, not beside the controls.** Written inline
           * first and ✅ driven: at the rail's real width the four controls and
           * the ✕ already fill the row, and the notice was cut off mid-word.
           * A warning nobody can read is not a warning — and this panel is
           * "laid out for the rail's 220px floor" for exactly this reason.
           */}
          {!isSaveableAssignment(a) && (
            <div
              style={{
                ...row,
                paddingTop: 0,
                paddingBottom: 2,
                color: "var(--text-dim)",
                fontSize: 10,
              }}
            >
              Not saved until you name somebody.
            </div>
          )}
        </div>
      ))}
      <div style={row}>
        <button
          type="button"
          onClick={() =>
            store.addAssignment({
              principal: { kind: "user", id: "" },
              role: "viewer",
              scope: "sheet",
              objectId: "",
            })
          }
        >
          ＋ Add assignment
        </button>
      </div>

      <EffectiveRole />

      <div style={groupTitle}>{tr("Dynamic views")}<SpecRef style="dot">§14.2</SpecRef></div>
      <div style={{ ...row, color: "var(--text-dim)", display: "block", lineHeight: 1.5 }}>
        A filtered, column-restricted slice of this sheet. The recipient never
        sees the sheet, the other rows, the hidden columns, or each other.
      </div>
      {/*
        ⚠ Built ONCE, outside the map. `viewExposure` calls its predicate per
        ROW, and a `sheet.rows.find()` in there is a full scan per row — 160,000
        of them on a four-hundred-row programme with one view, per render, and
        again for every view. That is the shape HANDOFF records from the engine:
        "a full scan per node is invisible at demo size and quadratic at real
        size."
      */}
      {visibleDynamicViews.map((v) => {
        // ⚠ Authoring aid only — never used to hide anything on this screen.
        // ⚠ The SAME matcher the grid uses (`arrange`). §14.4 says a shared
        // object exposes exactly what it names, so the count an author is shown
        // has to be produced by the code that decides membership everywhere
        // else — a second filter implementation here would put a different
        // number in front of the person deciding what to send.
        const exposure = viewExposure(sheet, v, (rowId) => {
          const r = rowById.get(rowId);
          return r ? matchesFilter(sheet, r, { filter: v.rows }) : false;
        });
        return (
          <div key={v.id} style={{ ...row, display: "block" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                aria-label="Dynamic view name"
                value={v.name}
                onChange={(e) => store.updateDynamicView(v.id, { name: e.target.value })}
                style={{ ...field, flex: "1 1 130px", minWidth: 110 }}
              />
              <button type="button" onClick={() => store.removeDynamicView(v.id)} aria-label="Remove view">
                ✕
              </button>
            </div>
            {/*
              §14.2's substance: "only these six columns, and may edit only %
              Complete and Comment". A view you can name but not scope would be
              a share button with no share in it.

              ⚠ Two checkboxes per column, not one tri-state: "can see" and "can
              write" are different grants, and the second is meaningless without
              the first — which is why ticking Edit ticks Show with it.
            */}
            <div style={{ paddingTop: 6, display: "flex", flexWrap: "wrap", gap: 8 }}>
              {sheet.columns.map((col) => {
                const shown = v.columnIds.includes(col.id);
                const editable = v.editableColumnIds.includes(col.id);
                return (
                  <label
                    key={col.id}
                    style={{ display: "flex", gap: 4, alignItems: "center", opacity: shown ? 1 : 0.55 }}
                  >
                    <input
                      type="checkbox"
                      checked={shown}
                      aria-label={`Expose ${col.name}`}
                      onChange={(e) =>
                        store.updateDynamicView(v.id, {
                          columnIds: e.target.checked
                            ? [...v.columnIds, col.id]
                            : v.columnIds.filter((c) => c !== col.id),
                          // Un-exposing a column must drop its write grant too,
                          // or the view keeps an editable column nobody can see.
                          editableColumnIds: e.target.checked
                            ? v.editableColumnIds
                            : v.editableColumnIds.filter((c) => c !== col.id),
                        })
                      }
                    />
                    <span>{col.name}</span>
                    <input
                      type="checkbox"
                      checked={editable}
                      aria-label={`Allow editing ${col.name}`}
                      title="May edit"
                      onChange={(e) =>
                        store.updateDynamicView(v.id, {
                          editableColumnIds: e.target.checked
                            ? [...v.editableColumnIds, col.id]
                            : v.editableColumnIds.filter((c) => c !== col.id),
                          columnIds:
                            e.target.checked && !shown ? [...v.columnIds, col.id] : v.columnIds,
                        })
                      }
                    />
                    <span style={{ opacity: 0.7 }}>edit</span>
                  </label>
                );
              })}
            </div>

            <ViewRowFilter view={v} />
            <ShareControls view={v} />

            {/* §14.4 as a number, before it is sent rather than after. */}
            <div style={{ color: "var(--text-dim)", paddingTop: 4 }}>
              {`Exposes ${exposure.rows} of ${exposure.totalRows} rows · ${exposure.columns} of ${exposure.totalColumns} columns · ${exposure.editableColumns} editable`}
              {exposure.editableButHidden.length > 0 && (
                <span style={{ color: "var(--warning, #f5b301)" }}>
                  {` · ⚠ ${exposure.editableButHidden.length} editable column(s) not exposed`}
                </span>
              )}
            </div>
          </div>
        );
      })}
      <div style={row}>
        <button type="button" onClick={() => store.addDynamicView(`View ${dynamicViews.length + 1}`)}>
          ＋ Add dynamic view
        </button>
      </div>

      {/*
        ⚠ **This block goes stale silently, and has TWICE.** It claimed the row
        filter had no builder here after one landed, and claimed §14.3's published
        links were unbuilt while the section above was serving them. A "not built"
        list is the one piece of copy that rots by other work succeeding, so it is
        wrong in the direction that matters — it tells somebody a capability is
        missing when it is on the same screen. **Re-read it whenever anything on
        this panel ships.**
      */}
      <div style={groupTitle}>Not built</div>
      <div style={{ ...row, color: "var(--text-dim)", display: "block", lineHeight: 1.5 }}>
        A dynamic view's row filter is restricted here on purpose — equality and
        emptiness on text and dropdown columns only — because a shared filter is a
        permission and both sides have to evaluate it identically. ⚠ The ordinary
        view filter in the Views panel is wider and is not a permission. Groups as
        workspace objects, and seat and tenant administration, are still
        unbuilt. Free viewers and commenters are a licensing matter{specRef("§16.4")}.
        ⚠ Published links{specRef("§14.3")} are built and serve a frozen export, but
        MINTING one needs the server's admin token above, so today only an admin can
        publish — self-hosted has no other authentication (see{" "}
        <code>docs/hosting.md</code>{specRef("§4a")}).
      </div>
    </div>
  );
}
