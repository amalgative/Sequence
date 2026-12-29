import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { conductor } from "./conductor/actions";
import { parseBcf3JsonInput } from "./model/suiteInterop";
import { demoSheet } from "./model/factory";
import { siblingPath } from "./model/siblingRepo";
import { useSheetStore } from "./store/sheetStore";

const store = () => useSheetStore.getState();

const call = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed: ${!r.ok && r.error}`);
  return r.result as Record<string, unknown> & { error?: string };
};

const REDLINE_BCF_PATH = siblingPath("Redline/src/engine/model3d/bcf.ts");

describe("BCF 3.0 JSON interop (Draft & Redline -> Sequence)", () => {
  beforeEach(() => {
    store().setSheet(demoSheet());
  });

  it("rejects malformed, empty, or non-BCF-3.0 JSON cleanly", () => {
    assert.equal(parseBcf3JsonInput("").ok, false);
    assert.equal(parseBcf3JsonInput("{not-json").ok, false);
    assert.equal(
      parseBcf3JsonInput(JSON.stringify({ format: "bcf", version: "2.1", project: "X", topics: [] })).ok,
      false,
    );
    assert.equal(
      parseBcf3JsonInput(JSON.stringify({ format: "other", version: "3.0", project: "X", topics: [] })).ok,
      false,
    );
  });

  it("imports BCF 3.0 topics idempotently into rows and attaches companion DocumentLinks", async () => {
    const pkg = {
      format: "bcf",
      version: "3.0",
      project: "Canal Library",
      topics: [
        {
          guid: "bcf-topic-1",
          topic_type: "Clash",
          topic_status: "Open",
          title: "Duct clashes with beam B-12",
          description: "Mechanical trunk hits steel flange at Level 2",
          priority: "Critical",
          creation_date: "2026-12-20T10:00:00.000Z",
          viewpoints: [
            {
              guid: "vp-1",
              components: { selection: [{ ifc_guid: "2O2Fr$t4X7Zf8NOew3FLOH" }] },
            },
          ],
        },
        {
          guid: "bcf-topic-2",
          topic_type: "Issue",
          topic_status: "Resolved",
          title: "Confirm louver clearance",
          description: "Cleared with architectural team",
          priority: "Normal",
          creation_date: "2026-12-21T10:00:00.000Z",
          viewpoints: [],
        },
      ],
    };

    const json = JSON.stringify(pkg);
    const first = await call("interop.importBcf3Json", { json, target: "rows" });
    assert.equal(first.imported, 2);
    assert.equal(first.updated, 0);
    const ids = first.rowIds as string[];
    assert.equal(ids.length, 2);

    const row1Links = store().sheet.documentLinks?.[ids[0]!] ?? [];
    assert.ok(row1Links.some((l) => l.recordDocumentId === "bcf:bcf-topic-1" && l.title.includes("Duct clashes")));

    // Re-importing the exact same package updates in place with zero duplicate rows.
    const countBefore = store().sheet.rows.length;
    const second = await call("interop.importBcf3Json", { json, target: "rows" });
    assert.equal(second.imported, 0);
    assert.equal(second.updated, 2);
    assert.equal(store().sheet.rows.length, countBefore);
  });

  it("pins BCF 3.0 topics onto the Design Board with approval status mapping", async () => {
    const json = JSON.stringify({
      format: "bcf",
      version: "3.0",
      project: "Canal Coordination",
      topics: [
        { guid: "g-crit", topic_type: "Clash", topic_status: "Open", title: "Critical clash", priority: "Critical" },
        { guid: "g-norm", topic_type: "Issue", topic_status: "Open", title: "Normal issue", priority: "Normal" },
        { guid: "g-done", topic_type: "Issue", topic_status: "Closed", title: "Closed issue", priority: "High" },
      ],
    });
    const res = await call("interop.importBcf3Json", { json, target: "moodboard" });
    const ids = res.rowIds as string[];
    const cards = store().sheet.moodboard?.cards ?? {};
    assert.equal(cards[ids[0]!]?.approval, "revise");
    assert.equal(cards[ids[0]!]?.frame, "blueprint");
    assert.equal(cards[ids[1]!]?.approval, "hold");
    assert.equal(cards[ids[1]!]?.frame, "sticky");
    assert.equal(cards[ids[2]!]?.approval, "approved");
  });

  it("round-trips live exportPinsToBcf3Json output from sibling Amalgative Redline", async (t) => {
    if (!existsSync(REDLINE_BCF_PATH)) {
      t.skip(`Sibling Redline checkout not present at ${REDLINE_BCF_PATH}`);
      return;
    }
    const mod = (await import(pathToFileURL(REDLINE_BCF_PATH).href)) as {
      exportPinsToBcf3Json: (pins: unknown[], opts?: { projectName?: string }) => string;
    };
    const json = mod.exportPinsToBcf3Json(
      [
        {
          id: "pin-101",
          title: "Clash: pipe vs truss",
          notes: "Shift riser 200mm east",
          status: "open",
          pos: [1, 2, 3],
          priority: "Critical",
          elementId: "IFC-PIPE-101",
          createdAt: Date.parse("2026-12-28T12:00:00.000Z"),
        },
        {
          id: "pin-102",
          title: "Skylight curb check",
          notes: "Approved in pin-up",
          status: "resolved",
          pos: [4, 5, 6],
          priority: "Normal",
          createdAt: Date.parse("2026-12-28T13:00:00.000Z"),
        },
      ],
      { projectName: "Canal Redline Export" },
    );

    const parsed = parseBcf3JsonInput(json);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.project, "Canal Redline Export");
    assert.equal(parsed.topics.length, 2);
    assert.equal(parsed.topics[0]?.guid, "pin-101");
    assert.equal(parsed.topics[0]?.topicType, "Clash");
    assert.equal(parsed.topics[0]?.highPriority, true);
    assert.deepEqual(parsed.topics[0]?.ifcGuids, ["IFC-PIPE-101"]);
    assert.equal(parsed.topics[1]?.status, "Resolved");

    const imported = await call("interop.importBcf3Json", { json, target: "moodboard" });
    assert.equal(imported.imported, 2);
    const ids = imported.rowIds as string[];
    assert.equal(store().sheet.moodboard?.cards?.[ids[0]!]?.approval, "revise");
    assert.equal(store().sheet.moodboard?.cards?.[ids[1]!]?.approval, "approved");
  });
});
