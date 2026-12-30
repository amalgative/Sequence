/**
 * Cross-repo drift gate: Amalgative Draft (`src/net/sequenceClient.ts`) & Redline
 * (`src/ipc/sequenceClient.ts`) ↔ Amalgative Sequence MCP (`sheet.readSnapshot`,
 * `sheet.upsertGrid`) zero-drift parity.
 *
 * Ensures Draft's `SEQSYNC` / `DATALINK` / `TABLEUPDATE` client (`readOnlyColumns`,
 * `cellsWritten`, `extractParameterPairs`) and Redline's typed `cellMeta` + `summary`
 * consumer both parse the exact same live Sequence MCP payloads cleanly.
 */

import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlainSheet } from "./model/factory";
import { siblingPath } from "./model/siblingRepo";
import { useSheetStore } from "./store/sheetStore";
import { conductor } from "./conductor/actions";

const DRAFT_SEQ_CLIENT = siblingPath("Draft/src/net/sequenceClient.ts");
const REDLINE_SEQ_CLIENT = siblingPath("Redline/src/ipc/sequenceClient.ts");

function makeDispatchFetch(): typeof fetch {
  return async (_input, init) => {
    const rpc = JSON.parse(String(init?.body ?? "{}")) as {
      id: string | number;
      params?: { name?: string; arguments?: Record<string, unknown> };
    };
    const toolName = String(rpc.params?.name ?? "").replace(/_/g, ".");
    const res = await conductor.dispatch(toolName, rpc.params?.arguments ?? {});
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: rpc.id,
        result: {
          content: [{ type: "text", text: JSON.stringify(res.ok ? res.result : { error: res.error }) }],
          isError: !res.ok,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
}

test("Draft upsertSequenceGrid (readOnlyColumns/cellsWritten) and readSequenceSheet/extractParameterPairs stay in sync with Sequence", async (t) => {
  if (!existsSync(DRAFT_SEQ_CLIENT)) {
    t.skip(`Sibling Draft checkout not present at ${DRAFT_SEQ_CLIENT}`);
    return;
  }

  const draftMod = (await import(pathToFileURL(DRAFT_SEQ_CLIENT).href)) as {
    upsertSequenceGrid: (
      serverUrl: string,
      token: string,
      params: {
        roomId: string;
        sheetId: string;
        grid: readonly (readonly string[])[];
        keyColumn?: string;
        readOnlyColumns?: readonly string[];
      },
    ) => Promise<{ written: number; mode: "batch" | "cellFallback" }>;
    readSequenceSheet: (
      serverUrl: string,
      token: string,
      params: { roomId: string; sheetId: string },
    ) => Promise<{
      columns: { id: string; name: string }[];
      rows: { id: string }[];
      grid: string[][];
    }>;
    extractParameterPairs: (snap: {
      columns: { id: string; name: string }[];
      rows: { id: string }[];
      grid: string[][];
    }) => { name: string; value: number }[];
  };

  const base = createPlainSheet("Scratch");
  useSheetStore.getState().openProject([base], base.id);

  const prevFetch = globalThis.fetch;
  globalThis.fetch = makeDispatchFetch();
  try {
    // 1. Draft DATALINK push via upsertSequenceGrid (uses `readOnlyColumns` & reads `cellsWritten`)
    const push = await draftMod.upsertSequenceGrid("http://127.0.0.1:8787", "tok", {
      roomId: "room-draft-1",
      sheetId: "BIM Doors",
      keyColumn: "elementId",
      readOnlyColumns: ["elementId", "category", "typeName"],
      grid: [
        ["elementId", "category", "typeName", "widthMm"],
        ["el_d1", "door", "Flush HM 915", "915"],
        ["el_d2", "door", "Solid Core 860", "860"],
      ],
    });
    assert.equal(push.mode, "batch");
    assert.equal(push.written, 8);

    const doorSheet = useSheetStore.getState().sheets.find((s) => s.name === "BIM Doors")!;
    assert.ok(doorSheet);
    assert.equal(doorSheet.columns.find((c) => c.name === "elementId")?.locked, true);
    assert.equal(doorSheet.columns.find((c) => c.name === "category")?.locked, true);
    assert.equal(doorSheet.columns.find((c) => c.name === "typeName")?.locked, true);
    assert.equal(doorSheet.columns.find((c) => c.name === "widthMm")?.locked ?? false, false);

    // 2. Draft SEQSYNC parameter read via readSequenceSheet + extractParameterPairs (must NEVER see "[object Object]")
    const paramUp = await conductor.dispatch("sheet.upsertGrid", {
      sheetName: "Engineering Params",
      keyColumn: "Parameter",
      columns: [
        { name: "Parameter", type: "text" },
        { name: "Value", type: "number" },
      ],
      rows: [
        { Parameter: "BaySpanMm", Value: 7500 },
        { Parameter: "BeamDepthMm", Value: { formula: "=ROUND(INDEX(ALL([Value]), 1) / 15, 0)" } },
      ],
      summary: { "Safety Factor": 1.25 },
    });
    assert.equal(paramUp.ok, true);

    const draftSnap = await draftMod.readSequenceSheet("http://127.0.0.1:8787", "tok", {
      roomId: "room-draft-1",
      sheetId: "Engineering Params",
    });
    assert.ok(!draftSnap.grid.flat().some((c) => c.includes("[object Object]")), "Draft grid must never stringify objects");
    const pairs = draftMod.extractParameterPairs(draftSnap);
    assert.deepEqual(pairs, [
      { name: "BaySpanMm", value: 7500 },
      { name: "BeamDepthMm", value: 500 },
    ]);

    // 3. Simultaneously verify Redline's normalizeSequenceSnapshot extracts typed cellMeta + formula + summary
    if (existsSync(REDLINE_SEQ_CLIENT)) {
      const redlineMod = (await import(pathToFileURL(REDLINE_SEQ_CLIENT).href)) as {
        normalizeSequenceSnapshot: (
          raw: unknown,
          roomId: string,
          sheetId: string,
        ) => {
          rows: { id: string }[];
          columns: { id: string; name: string }[];
          cellMeta?: Record<string, { value: string; rawValue?: unknown; formula?: string }>;
          summary?: Record<string, unknown>;
        };
      };
      const rawSnap = await conductor.dispatch("sheet.readSnapshot", {
        roomId: "room-draft-1",
        sheetId: "Engineering Params",
      });
      assert.equal(rawSnap.ok, true);
      const norm = redlineMod.normalizeSequenceSnapshot(rawSnap.ok ? rawSnap.result : {}, "room-draft-1", "Engineering Params");
      const valCol = norm.columns.find((c) => c.name === "Value")!;
      const meta1 = norm.cellMeta?.[`${norm.rows[1]!.id}::${valCol.id}`];
      assert.equal(meta1?.rawValue, 500);
      assert.equal(meta1?.formula, "=ROUND(INDEX(ALL([Value]), 1) / 15, 0)");
      assert.equal(norm.summary?.["Safety Factor"], 1.25);
    }
  } finally {
    globalThis.fetch = prevFetch;
  }
});
