import { test } from "node:test";
import assert from "node:assert/strict";
import { exportTemplateJson, parseImportedTemplate, useOutputStore } from "./outputStore";
import { conductor } from "../conductor/actions";
import { shippedTemplates } from "../output/template";

test("useOutputStore undo/redo tracks template mutations and exportTemplateJson/importTemplateJson round-trips .amout", async () => {
  const shipped = shippedTemplates();
  useOutputStore.setState({
    templates: shipped,
    past: [],
    future: [],
    canUndo: false,
    canRedo: false,
    activeId: shipped[0].id,
  });
  const initialCount = useOutputStore.getState().templates.length;

  const createdId = useOutputStore.getState().create("Site Weekly");
  assert.equal(useOutputStore.getState().templates.length, initialCount + 1);
  assert.equal(useOutputStore.getState().canUndo, true);

  useOutputStore.getState().update(createdId, { titleBlockPosition: "bottom" });
  assert.equal(
    useOutputStore.getState().templates.find((t) => t.id === createdId)?.titleBlockPosition,
    "bottom",
  );

  useOutputStore.getState().undo();
  assert.equal(
    useOutputStore.getState().templates.find((t) => t.id === createdId)?.titleBlockPosition,
    "top",
  );
  assert.equal(useOutputStore.getState().canRedo, true);

  useOutputStore.getState().redo();
  assert.equal(
    useOutputStore.getState().templates.find((t) => t.id === createdId)?.titleBlockPosition,
    "bottom",
  );

  const target = useOutputStore.getState().templates.find((t) => t.id === createdId)!;
  const amout = exportTemplateJson(target);
  const parsed = parseImportedTemplate(amout);
  assert.equal(parsed.ok, true);

  const importedRes = await conductor.dispatch("output.importTemplate", { json: amout });
  assert.equal(importedRes.ok, true);
  assert.equal(parseImportedTemplate("{bad json").ok, false);
  assert.equal(parseImportedTemplate(JSON.stringify({ wrong: shippedTemplates()[0] })).ok, false);
});
