import { z } from "zod";
import { NO_ARGS, register, store } from "./context";
import { COLUMN_TYPES, type SheetId } from "../../model";
import { ColumnValidationSchema } from "../../model/column";
import { useColumnSetsStore } from "../../state/columnSetsStore";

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
