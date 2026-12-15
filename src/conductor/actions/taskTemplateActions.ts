import { NO_ARGS, register, selectedRowRange, store } from "./context";
import { z } from "zod";
import { newId } from "../../model/ids";
import { isDateStr } from "../../model/scheduleTemplate";
import {
  TASK_KEPT,
  TASK_LEFT_OUT,
  captureSentence,
  captureTaskTemplate,
  freeName,
  insertSentence,
  planTaskTemplateInsert,
  readTaskTemplateFile,
  taskTemplateFileName,
  taskTemplateFileText,
} from "../../model/taskTemplate";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useTaskTemplatesStore } from "../../state/taskTemplatesStore";
import { resolveTaskTemplate, taskTemplateChoices } from "../taskTemplates";

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");

register({
  name: "taskTemplate.list",
  title: "List task templates",
  summary: "Your saved task templates — groups of linked tasks to drop into any schedule",
  description:
    "Every saved task template, with how many rows and links it holds and which resources it names. Task templates are kept with your schedule templates (the app's settings folder on desktop, the browser's storage on the web), not in any schedule file, so every schedule you open can use them.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({ templates: taskTemplateChoices() }),
});

register({
  name: "taskTemplate.save",
  title: "Save as task template…",
  summary: "Save the selected rows, with their links, resources and formatting, as a task template",
  description:
    "Save rows as a named task template that can be dropped into any schedule. A selected summary brings every row beneath it. Kept: " +
    TASK_KEPT.join("; ") +
    ". Left out: " +
    TASK_LEFT_OUT.join("; ") +
    ". It is a copy taken now: later edits to the rows do not change it. Give rows, or the selected rows are saved. A name already used by a task template is refused unless replace is true. The schedule itself is not changed.",
  kind: "mutate",
  params: z.object({
    name: z.string().describe("What to call the task template"),
    description: z.string().optional().describe("A line saying what it is for"),
    rows: z.array(z.string().min(1)).optional().describe("Row ids to save; defaults to the selected rows"),
    replace: z.boolean().optional().describe("Overwrite a task template of the same name"),
  }),
  handler: async ({ name, description, rows, replace }) => {
    const s = store();
    if (!s.documentOpen) return { error: "Open a schedule to save rows from it." };
    if (!name.trim()) return { error: "A task template needs a name." };
    const ids = rows ?? selectedRowRange();
    const unknown = ids.find((id: string) => !s.sheet.rows.some((r) => r.id === id));
    if (unknown) return { error: `No row ${unknown} on this sheet.` };
    const captured = captureTaskTemplate(s.sheet, ids, {
      name,
      description,
      pool: useResourcePoolStore.getState().pool,
      starts: (id) => s.derived?.tasks.get(id)?.start,
    });
    if (!captured) return { error: "Select the rows to save as a task template first." };
    const saved = await useTaskTemplatesStore.getState().add(captured.template, { replace });
    if ("error" in saved) return saved;
    const said = captureSentence({ ...captured, template: saved.template });
    useNoticeStore.getState().show(said);
    return {
      saved: saved.template.name,
      id: saved.template.id,
      replaced: saved.replaced,
      rows: saved.template.rows.length,
      linksKept: captured.plan.linksKept,
      linksLeftOut: captured.plan.linksDropped,
      recurringTasks: Object.keys(captured.plan.recurrences).length,
      occurrencesAsOrdinaryTasks: captured.plan.occurrencesAsTasks,
      said,
    };
  },
});

register({
  name: "taskTemplate.insert",
  title: "Insert from task template…",
  summary: "Drop a saved task template into this schedule, below the selected row",
  description:
    "Insert a saved task template's rows as one block directly below the selected row (after everything under it, at its level), or at the end of the schedule when nothing is selected or atEnd is true. The links between them are recreated, so their dates follow from their own logic; progress starts empty. Give start (YYYY-MM-DD) to make each first task — one with no link into it from inside the template — start no earlier than that date; dated values the template carries, such as a deadline, move with it. Resources are assigned by name from your resource pool; any the pool does not have are not assigned and are named in the notice, as are values for columns this schedule does not have. A recurring task in the template repeats on its saved pattern from its moved first date, its occurrences re-dated to fit the pattern on this schedule's working days. The new rows are selected. One undo step.",
  kind: "mutate",
  params: z.object({
    template: z.string().describe("The task template's name or id, from taskTemplate.list"),
    start: ISO_DAY.optional().describe("Start no earlier than this date, YYYY-MM-DD, for each first task"),
    below: z.string().optional().describe("Row id to insert below; defaults to the last selected row"),
    atEnd: z.boolean().optional().describe("Insert at the end of the schedule instead"),
  }),
  handler: ({ template, start, below, atEnd }) => {
    const s = store();
    if (!s.documentOpen) return { error: "Open a schedule to insert a task template into it." };
    if (start !== undefined && !isDateStr(start)) return { error: `${start} is not a date. Use YYYY-MM-DD.` };
    if (below !== undefined && !s.sheet.rows.some((r) => r.id === below)) return { error: `No row ${below} on this sheet.` };
    const found = resolveTaskTemplate(template);
    if ("error" in found) return found;
    const picked = selectedRowRange();
    const anchor = atEnd ? null : (below ?? picked[picked.length - 1] ?? null);
    const plan = planTaskTemplateInsert(s.sheet, found, {
      below: anchor,
      start: start ?? null,
      pool: useResourcePoolStore.getState().pool,
      mint: { row: () => newId("row"), assignment: () => newId("assignment") },
    });
    store().insertTaskTemplate(plan);
    const said = insertSentence(found.name, plan);
    useNoticeStore.getState().show(said, { undoAfter: store().sheet });
    return {
      inserted: plan.rows.length,
      rows: plan.rows.map((r) => r.id as string),
      links: plan.linksMade,
      resourcesAssigned: plan.resourcesLinked,
      resourcesNotInPool: plan.missingResources,
      columnsLeftOut: plan.columnsMissing,
      startNoEarlierThan: plan.startNoEarlierThan,
      recurringTasks: plan.recurring,
      recurringNotKept: plan.recurringNotKept,
      said,
    };
  },
});

function taskTemplateNameProblem(name: string, exceptId?: string): string | null {
  if (!name.trim()) return "A task template needs a name.";
  const clash = useTaskTemplatesStore.getState().templates.find((t) => t.id !== exceptId && t.name.toLowerCase() === name.trim().toLowerCase());
  return clash ? `There is already a task template called "${clash.name}".` : null;
}

register({
  name: "taskTemplate.rename",
  title: "Rename a task template",
  summary: "Rename one of your task templates",
  description: "Rename a saved task template, found by name or id. An empty name, or one another task template already has, is refused.",
  kind: "mutate",
  params: z.object({ template: z.string(), name: z.string() }),
  handler: ({ template, name }) => {
    const found = resolveTaskTemplate(template);
    if ("error" in found) return found;
    const problem = taskTemplateNameProblem(name, found.id);
    if (problem) return { error: problem };
    useTaskTemplatesStore.getState().rename(found.id, name);
    return { renamed: found.name, to: name.trim() };
  },
});

register({
  name: "taskTemplate.delete",
  title: "Delete a task template",
  summary: "Delete one of your task templates. Rows already inserted from it are not affected",
  description: "Delete a saved task template, found by name or id. Rows already inserted from it are ordinary rows of their schedules and are not touched.",
  kind: "mutate",
  params: z.object({ template: z.string() }),
  handler: ({ template }) => {
    const found = resolveTaskTemplate(template);
    if ("error" in found) return found;
    useTaskTemplatesStore.getState().remove(found.id);
    return { deleted: found.name, remaining: useTaskTemplatesStore.getState().templates.length };
  },
});

register({
  name: "taskTemplate.export",
  title: "Export a task template…",
  summary: "A task template as a file, to keep or to give to someone else",
  description:
    "One saved task template as a file (.amtask) — to keep, or to hand to someone who imports it with taskTemplate.import. The file holds the rows, links, values, formatting and resource names; resources are found again by name in the pool of whoever imports it.",
  kind: "read",
  params: z.object({ template: z.string() }),
  handler: ({ template }) => {
    const found = resolveTaskTemplate(template);
    if ("error" in found) return found;
    return {
      filename: taskTemplateFileName(found),
      mime: "application/json",
      artifact: "amtask" as const,
      rows: found.rows.length,
      text: taskTemplateFileText(found),
    };
  },
});

register({
  name: "taskTemplate.import",
  title: "Import a task template…",
  summary: "Add a task template from a file someone exported",
  description:
    "Add a task template from an exported .amtask file to your saved task templates. If you already have one of the same name, the imported one is called “<name> (2)” and nothing is overwritten. A file made by a newer version, or one that is not a task template, is refused with the reason.",
  kind: "mutate",
  params: z.object({
    text: z.string().min(1).describe("The file contents"),
    name: z.string().optional().describe("A name to give it instead of the one in the file"),
  }),
  handler: async ({ text, name }) => {
    const read = readTaskTemplateFile(text);
    if ("error" in read) return read;
    const want = name?.trim() || read.template.name;
    const taken = useTaskTemplatesStore.getState().templates.map((t) => t.name);
    const given = freeName(want, taken);
    const added = await useTaskTemplatesStore.getState().add({ ...read.template, id: newId("taskTemplate"), name: given });
    if ("error" in added) return added;
    return {
      imported: added.template.name,
      ...(given !== want ? { renamedFrom: want } : {}),
      rows: added.template.rows.length,
    };
  },
});
