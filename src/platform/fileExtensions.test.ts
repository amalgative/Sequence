import { test } from "node:test";
import assert from "node:assert/strict";
import { OPEN_EXTENSIONS, SAVE_EXTENSION, isJsonContainerPath } from "./file.ts";
import { deserialize, suggestedFilename } from "../io/amsq.ts";
import { createScheduleSheet } from "../model/factory.ts";

/**
 * The product was renamed from Amalgative Manage to Amalgative Sequence on
 * 2026-08-26 and `.ammg` was vacated for `.amsq` (`plan.md` §10.6 step 4).
 *
 * ⚠⚠ **The danger here is SILENCE.** Nothing throws if `ammg` is dropped from
 * the open filter — the dialog simply stops offering files that already exist
 * on disk, which reads as "the user has no documents" rather than as a fault.
 * These tests are the only thing standing between that and a release.
 */

test("⚠⚠ the OLD extension is still offered — dropping it silently hides every pre-rename file", () => {
  assert.ok(
    (OPEN_EXTENSIONS as readonly string[]).includes("ammg"),
    "`.ammg` was dropped from the open filter — every file written before the " +
      "2026-08-26 rename would stop appearing in the dialog, with no error anywhere",
  );
});

test("new documents are saved as the NEW extension, and only one is ever written", () => {
  assert.equal(SAVE_EXTENSION, "amsq");
  assert.equal(suggestedFilename(createScheduleSheet("Ground floor")), "Ground-floor.amsq");
  assert.ok(
    !(suggestedFilename(createScheduleSheet("x")).endsWith(".ammg")),
    "a new document was named with the vacated extension",
  );
});

test("the new extension leads the list — the dialog must default to it, not to the legacy one", () => {
  assert.equal(OPEN_EXTENSIONS[0], SAVE_EXTENSION);
});

/**
 * ⚠ This is the fact that makes the whole change cheap, and it is asserted
 * rather than assumed: the READER never looks at the filename. A document
 * carrying the old extension — or no extension, or a wrong one — parses on its
 * `schemaVersion` alone, so vacating `.ammg` was a change to the FILTER only.
 */
test("⚠ the reader ignores the filename entirely — that is why vacating the extension was cheap", () => {
  const doc = JSON.stringify({
    schemaVersion: 1,
    writtenBy: "amalgative-manage 0.0.9",
    sheet: {
      id: "sht_0000000000000000000001",
      name: "Written before the rename",
      columns: [{ id: "col_0000000000000000000001", name: "Task name", type: "text" }],
      rows: [],
    },
  });
  const sheet = deserialize(doc);
  assert.equal(sheet.name, "Written before the rename");
});

test("⛔ the desktop recognises what the web SAVES — WEB_PARITY.md #2", () => {
  /**
   * ⚠⚠ The web names its download `suggestedFilename(sheet) + ".json"`. The desktop reads a path
   * as the JSON container by NAME, so if either side's naming drifts the desktop hands a web file
   * to `amsq_read`, which opens it as sqlite and fails — exactly the state this closed.
   */
  const webName = `${suggestedFilename(createScheduleSheet("Ground floor"))}.json`;
  assert.equal(isJsonContainerPath(webName), true, `the desktop would open ${webName} as sqlite`);
  assert.equal(isJsonContainerPath(`/home/x/Downloads/${webName.toUpperCase()}`), true, "case matters to nobody on disk");
  // ⚠ The control: a real desktop file must still go to sqlite.
  for (const ext of OPEN_EXTENSIONS) assert.equal(isJsonContainerPath(`/p/plan.${ext}`), false, `.${ext} was read as JSON`);
});
