import { z } from "zod";
import { NO_ARGS, register, store } from "./context";
import { COLUMN_TYPES, type SheetId } from "../../model";
import { ColumnValidationSchema } from "../../model/column";
import { parseWorkspaceStandards, serializeWorkspaceStandards } from "../../model/workspaceStandards";
import { defaultWorkspace, parseWorkspace } from "../../model/workspace";
import { parseSettings } from "../../engine/settings/schema";
import { useColumnSetsStore } from "../../state/columnSetsStore";
import { useNamedStylesStore } from "../../state/namedStylesStore";
import { useProfilesStore, type Profile } from "../../state/profilesStore";
import { useOutputStore } from "../../state/outputStore";

const ColumnInputSchema = z.object({
  name: z.string().min(1),
  type: z.enum(COLUMN_TYPES),
  width: z.number().positive().optional(),
  description: z.string().optional(),
  options: z.record(z.unknown()).default({}),
  validation: ColumnValidationSchema.optional(),
});

register({
  name: "columnSet.list",
  title: "Column sets",
  summary: "List reusable column sets saved in this workspace",
  description:
    "Lists every named column set stored at the workspace level, including its description and column definitions.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    sets: useColumnSetsStore.getState().sets,
  }),
});

register({
  name: "columnSet.save",
  title: "Save a column set…",
  summary: "Save custom columns from the active sheet (or a given list) as a reusable workspace column set",
  description:
    "Captures custom non-system columns from the active sheet under a workspace-wide name so they can be applied to sibling schedules or new sheets. Pass columns explicitly to define a custom set without reading the sheet.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe("Name of the column set"),
    description: z.string().optional().describe("Optional summary of when to use this column set"),
    replace: z.boolean().optional().describe("Overwrite an existing column set with the same name"),
    columns: z.array(ColumnInputSchema).optional().describe("Optional explicit column definitions instead of reading the active sheet"),
  }),
  handler: async ({ name, description, replace, columns }) => {
    const cs = useColumnSetsStore.getState();
    const res = columns
      ? await cs.saveEntries(name, columns, { description, replace })
      : await cs.saveFromSheet(store().sheet, name, { description, replace });
    if ("error" in res) return { error: res.error };
    return {
      saved: res.columnSet.id,
      name: res.columnSet.name,
      replaced: res.replaced,
      columns: res.columnSet.columns.length,
    };
  },
});

register({
  name: "columnSet.apply",
  title: "Apply a column set…",
  summary: "Add missing columns from a saved column set onto a sheet without touching existing columns",
  description:
    "Adds every column in the named workspace column set that does not yet exist on the sheet, in one undo step. Matching columns of the same type are skipped, and name collisions with a different type are reported without overwriting data.",
  kind: "mutate",
  params: z.object({
    setId: z.string().optional().describe("Saved column set id"),
    name: z.string().optional().describe("Saved column set name (used if setId is omitted)"),
    sheetId: z.string().optional().describe("Target sheet id (defaults to active sheet)"),
  }),
  handler: ({ setId, name, sheetId }) => {
    const sets = useColumnSetsStore.getState().sets;
    const found = setId
      ? sets.find((x) => x.id === setId)
      : name
        ? sets.find((x) => x.name.toLowerCase() === name.trim().toLowerCase())
        : undefined;
    if (!found) {
      return { error: `No column set matching ${setId ?? name ?? "(none)"}.` };
    }
    const s = store();
    const prevSheetId = s.sheet.id;
    if (sheetId && sheetId !== prevSheetId) {
      if (!s.sheets.some((x) => x.id === sheetId)) {
        return { error: `No sheet ${sheetId} in this project.` };
      }
      s.switchSheet(sheetId as SheetId);
    }
    const res = store().applyColumnSet(found.columns);
    return {
      setId: found.id,
      name: found.name,
      sheetId: store().sheet.id,
      ...res,
    };
  },
});

register({
  name: "columnSet.delete",
  title: "Delete a column set",
  summary: "Remove a saved reusable column set from the workspace",
  description:
    "Removes a saved column set from workspace storage. Columns already applied to sheets are not removed.",
  kind: "mutate",
  params: z.object({
    setId: z.string().optional().describe("Column set id"),
    name: z.string().optional().describe("Column set name (used if setId is omitted)"),
  }),
  handler: ({ setId, name }) => {
    const cs = useColumnSetsStore.getState();
    const found = setId
      ? cs.sets.find((x) => x.id === setId)
      : name
        ? cs.sets.find((x) => x.name.toLowerCase() === name.trim().toLowerCase())
        : undefined;
    if (!found) {
      return { error: `No column set matching ${setId ?? name ?? "(none)"}.` };
    }
    cs.remove(found.id);
    return { deleted: found.id, name: found.name };
  },
});

register({
  name: "standards.export",
  title: "Export workspace standards",
  summary: "Package Column Sets, custom Named Styles, Workspace Profiles, and Output Templates into a .amstd bundle",
  description:
    "Exports workspace-level standards (saved column sets, custom named styles, workspace profiles, and custom output templates) as a portable .amstd JSON bundle.",
  kind: "read",
  params: z.object({
    name: z.string().optional().describe("Optional bundle label"),
  }),
  handler: async ({ name }) => {
    const columnSets = useColumnSetsStore.getState().sets;
    const namedStyles = useNamedStylesStore.getState().custom;
    const profiles = useProfilesStore.getState().profiles as unknown as Record<string, unknown>[];
    const { shippedTemplates } = await import("../../output/template");
    const shippedIds = new Set(shippedTemplates().map((t) => t.id));
    const outputTemplates = useOutputStore
      .getState()
      .templates.filter((t) => !shippedIds.has(t.id)) as unknown as Record<string, unknown>[];
    const bundleName = name?.trim() || "Workspace Standards";
    const json = serializeWorkspaceStandards({
      name: bundleName,
      columnSets,
      namedStyles,
      profiles,
      outputTemplates,
    });
    const slug = bundleName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace-standards";
    return {
      filename: `${slug}.amstd`,
      json,
      counts: {
        columnSets: columnSets.length,
        namedStyles: namedStyles.length,
        profiles: profiles.length,
        outputTemplates: outputTemplates.length,
      },
    };
  },
});

register({
  name: "standards.import",
  title: "Import workspace standards",
  summary: "Load a .amstd workspace standards bundle into Column Sets, Named Styles, Profiles, and Output Templates",
  description:
    "Parses a .amstd bundle and imports Column Sets, custom Named Styles, Workspace Profiles, and Output Templates cleanly without duplicate bloat.",
  kind: "mutate",
  params: z.object({
    json: z.string().min(1).describe("Raw .amstd JSON bundle text"),
    replace: z.boolean().optional().describe("Overwrite matching items with the same name/id"),
  }),
  handler: async ({ json, replace }) => {
    const parsed = parseWorkspaceStandards(json);
    if (!parsed.ok) return { error: parsed.error };
    const { bundle } = parsed;
    const imported = { columnSets: 0, namedStyles: 0, profiles: 0, outputTemplates: 0 };
    let skipped = 0;

    const csStore = useColumnSetsStore.getState();
    for (const cs of bundle.columnSets) {
      const clash = csStore.sets.some((x) => x.name.toLowerCase() === cs.name.toLowerCase());
      if (clash && !replace) {
        skipped++;
        continue;
      }
      const res = await csStore.saveEntries(cs.name, cs.columns, {
        description: cs.description,
        replace: true,
      });
      if (!("error" in res)) imported.columnSets++;
      else skipped++;
    }

    const nsStore = useNamedStylesStore.getState();
    for (const st of bundle.namedStyles) {
      const clash = useNamedStylesStore
        .getState()
        .custom.some((x) => x.id === st.id || x.name.toLowerCase() === st.name.toLowerCase());
      if (clash && !replace) {
        skipped++;
        continue;
      }
      nsStore.saveStyle({
        id: replace ? st.id : undefined,
        name: st.name,
        description: st.description,
        category: st.category,
        format: st.format,
      });
      imported.namedStyles++;
    }

    const profStore = useProfilesStore.getState();
    const existingProfiles = [...profStore.profiles];
    for (const raw of bundle.profiles) {
      const nameVal = typeof raw.name === "string" ? raw.name.trim() : "";
      if (!nameVal) {
        skipped++;
        continue;
      }
      const idx = existingProfiles.findIndex((p) => p.name.toLowerCase() === nameVal.toLowerCase());
      if (idx >= 0 && !replace) {
        skipped++;
        continue;
      }
      const nextProf: Profile = {
        id: typeof raw.id === "string" && raw.id.trim() ? raw.id : crypto.randomUUID(),
        name: nameVal,
        settings: parseSettings(raw.settings),
        workspace: raw.workspace ? parseWorkspace(raw.workspace) : defaultWorkspace(),
      };
      if (idx >= 0) existingProfiles[idx] = nextProf;
      else existingProfiles.push(nextProf);
      imported.profiles++;
    }
    if (imported.profiles > 0) {
      profStore.hydrate({ profiles: existingProfiles, activeProfileId: profStore.activeProfileId });
    }

    const { OutputTemplateSchema, migrateTemplate } = await import("../../output/template");
    const outStore = useOutputStore.getState();
    for (const rawTpl of bundle.outputTemplates) {
      const check = OutputTemplateSchema.safeParse(migrateTemplate(rawTpl));
      if (!check.success) {
        skipped++;
        continue;
      }
      const clash = useOutputStore
        .getState()
        .templates.some((t) => t.name.toLowerCase() === check.data.name.toLowerCase());
      if (clash && !replace) {
        skipped++;
        continue;
      }
      const r = outStore.importTemplateJson(JSON.stringify(check.data));
      if (r.ok) imported.outputTemplates++;
      else skipped++;
    }

    return { imported, skipped };
  },
});
