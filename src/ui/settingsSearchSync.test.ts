import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

test("SettingsPanel consumes settingsQuery in useEffect rather than during useState initialization", () => {
  const src = readFileSync(new URL("./SettingsPanel.tsx", import.meta.url), "utf8");
  assert.ok(
    !src.includes("useState(() => useSearchStore.getState().takeSettingsQuery()"),
    "calling takeSettingsQuery() inside useState triggers setState-during-render in SearchPanel",
  );
  const stateIdx = src.indexOf("useSearchStore.getState().settingsQuery ??");
  const takeIdx = src.indexOf("takeSettingsQuery();");
  assert.ok(stateIdx > 0 && takeIdx > stateIdx);
  assert.ok(src.slice(stateIdx, takeIdx).includes("useEffect("), "takeSettingsQuery must run inside an effect");
});
