import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { conductor } from "../conductor/actions";
import "../conductor/actions/moodboardActions";
import "../conductor/actions/projectActions";
import { parseMaterialLibraryImport } from "../model/materialLibrary";
import {
  collectFinishSchedule,
  finishScheduleToCsv,
  finishScheduleToXlsx,
  summarizeFinishScheduleBudget,
} from "../io/export/finishSchedule";
import { composeArchitecturalSheets, defaultComposedSheets } from "./sheetComposer";
import {
  decodePresentationSync,
  encodePresentationSync,
  PRESENTATION_SYNC_RESOURCE_ID,
  tallyCompareVotes,
} from "../sync/presentationSync";
import { diffResourceCalendars } from "../sync/diff";
import { usePresentationDeckStore } from "../state/presentationDeckStore";
import { useSheetComposerModalStore } from "../state/sheetComposerModalStore";
import { useMaterialLibraryStore } from "../state/materialLibraryStore";
import { useSheetStore } from "../store/sheetStore";
import {
  buildCompanionDeepLinkFromFrame,
  buildCompanionDeepLinkFromTransmittal,
} from "../model/suiteInterop";

describe("Wave A Studio suite", () => {
  beforeEach(async () => {
    await conductor.dispatch("project.newFromPreset", {
      preset: "preset-studio-interior",
      start: "2026-06-01",
      replaceUnsaved: true,
    });
    const lib = useMaterialLibraryStore.getState();
    for (const e of [...lib.entries]) lib.remove(e.id);
    usePresentationDeckStore.getState().stop();
    usePresentationDeckStore.getState().setFollowPresenter(true);
    usePresentationDeckStore.getState().applyRemotePresenter(null);
    useSheetComposerModalStore.getState().closeModal();
  });

  it("persists supplier, unitCost, unit, and leadTimeWeeks through Material Library, Finish Schedule, and Long-Lead flagging", async () => {
    const imported = parseMaterialLibraryImport(
      JSON.stringify([
        {
          name: "Perforated Aluminum Panel",
          hex: "#c49a6c",
          specKey: "M-10",
          spec: "Anodized 3mm custom screen",
          supplier: "Sonoran Metal Works",
          unitCost: 85.5,
          unit: "sf",
          leadTimeWeeks: 10,
        },
      ]),
    );
    assert.equal(imported.ok, true);
    if (!imported.ok) return;
    assert.equal(imported.entries[0]?.supplier, "Sonoran Metal Works");
    assert.equal(imported.entries[0]?.unitCost, 85.5);
    assert.equal(imported.entries[0]?.leadTimeWeeks, 10);

    const saved = await conductor.dispatch("materialLibrary.save", {
      name: "Acoustic Oak Slats",
      hex: "#8b6d46",
      specKey: "W-04",
      spec: "FSC White Oak",
      supplier: "Desert Millwork",
      unitCost: 42,
      unit: "sf",
      leadTimeWeeks: 12,
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    const matId = (saved.result as { saved: { id: string } }).saved.id;

    const dropped = await conductor.dispatch("materialLibrary.dropToBoard", {
      id: matId,
      x: 120,
      y: 120,
      layout: "tall",
    });
    assert.equal(dropped.ok, true);

    const sheet = useSheetStore.getState().sheet;
    const entries = collectFinishSchedule(sheet);
    const oak = entries.find((e) => e.specKey === "W-04");
    assert.ok(oak);
    assert.equal(oak.supplier, "Desert Millwork");
    assert.equal(oak.unitCost, 42);
    assert.equal(oak.leadTimeWeeks, 12);
    assert.equal(oak.longLead, true);

    const summary = summarizeFinishScheduleBudget(entries);
    assert.ok(summary.pricedCount >= 1);
    assert.ok(summary.longLeadCount >= 1);
    assert.ok(summary.totalUnitCost >= 42);

    const csv = finishScheduleToCsv(entries, sheet.name);
    assert.ok(csv.includes("Supplier,Unit Cost,Lead Time (wks),Procurement Flag"));
    assert.ok(csv.includes("Desert Millwork"));
    assert.ok(csv.includes("Long-Lead"));

    const xlsx = finishScheduleToXlsx(entries, sheet.name, 0);
    assert.ok(xlsx.byteLength > 200);

    const flagged = await conductor.dispatch("moodboard.flagLongLeadOnSchedule", { thresholdWeeks: 6 });
    assert.equal(flagged.ok, true);
    if (!flagged.ok) return;
    const fr = flagged.result as { created: number; updated: number };
    assert.ok(fr.created >= 1);

    // Re-running is idempotent and updates existing row rather than duplicating.
    const flagged2 = await conductor.dispatch("moodboard.flagLongLeadOnSchedule", { thresholdWeeks: 6 });
    assert.equal(flagged2.ok, true);
    if (!flagged2.ok) return;
    const fr2 = flagged2.result as { created: number; updated: number };
    assert.equal(fr2.created, 0);
    assert.equal(fr2.updated, fr.created);

    const target = useSheetStore.getState().sheets.find((sh) => sh.scheduleEnabled) ?? useSheetStore.getState().sheet;
    const durCol = target.columns.find((c) => c.type === "duration");
    const titleCol = target.columns[0]!;
    const procRow = target.rows.find((r) => String(r.cells[titleCol.id] ?? "").includes("Acoustic Oak Slats"));
    assert.ok(procRow);
    if (durCol && procRow) {
      assert.equal(String(procRow.cells[durCol.id]), "60d");
    }
  });

  it("composes multi-page architectural sheets and exports valid PDF bytes via conductor", async () => {
    const st = useSheetStore.getState();
    const specs = defaultComposedSheets();
    const pages = composeArchitecturalSheets(st.sheets, st.sheet, specs, {
      firmName: "Sonoran Studio",
      accent: "#2e7d32",
      date: "2026-12-19",
    });
    assert.equal(pages.length, 2);
    assert.ok(pages[0]!.ops.some((op) => op.from === "titleblock"));

    const opened = await conductor.dispatch("view.openSheetComposer", {});
    assert.equal(opened.ok, true);
    assert.equal(useSheetComposerModalStore.getState().open, true);

    const exported = await conductor.dispatch("sheetComposer.exportPdf", {
      specsJson: JSON.stringify(specs),
    });
    assert.equal(exported.ok, true);
    if (!exported.ok) return;
    const payload = exported.result as { pageCount: number; base64: string; filename: string };
    assert.equal(payload.pageCount, 2);
    assert.equal(payload.filename, "architectural-sheets.pdf");
    const head = atob(payload.base64).slice(0, 5);
    assert.equal(head, "%PDF-");
  });

  it("encodes/decodes presentation presence on reserved resource slot and builds companion deep links", () => {
    const encoded = encodePresentationSync({
      presenterId: "u1",
      presenterName: "Maya",
      slideIndex: 2,
      slideId: "board",
      updatedAt: 1700000000000,
      active: true,
      votes: { u1: "A", u2: "B", u3: "A" },
    });
    const decoded = decodePresentationSync(encoded);
    assert.equal(decoded?.presenterName, "Maya");
    assert.equal(decoded?.slideIndex, 2);
    assert.deepEqual(tallyCompareVotes(decoded?.votes ?? {}), { optionA: 2, optionB: 1, total: 3 });

    const diffs = diffResourceCalendars(
      { resourceCalendars: {} },
      { resourceCalendars: { [PRESENTATION_SYNC_RESOURCE_ID]: encoded as never } },
    );
    assert.deepEqual(diffs, []);

    const deck = usePresentationDeckStore.getState();
    deck.setFollowPresenter(true);
    deck.applyRemotePresenter(decoded);
    assert.equal(usePresentationDeckStore.getState().active, true);
    assert.equal(usePresentationDeckStore.getState().slideIndex, 2);

    deck.setFollowPresenter(false);
    deck.applyRemotePresenter({ ...decoded!, slideIndex: 0 });
    assert.equal(usePresentationDeckStore.getState().slideIndex, 2);

    const frameLink = buildCompanionDeepLinkFromFrame({
      frameTitle: "Facade Options",
      projectName: "Canal Branch Library",
      app: "draft",
    });
    assert.ok(frameLink.url.includes("draft.amalgative.com"));
    assert.ok(frameLink.url.includes("section=Facade+Options"));
    assert.ok(frameLink.desktopUrl?.includes("amalgative-draft://open"));

    const txLink = buildCompanionDeepLinkFromTransmittal({
      transmittalNo: "T-007",
      projectName: "Canal Branch Library",
      recipient: "City Review",
      app: "redline",
    });
    assert.ok(txLink.url.includes("redline.amalgative.com"));
    assert.ok(txLink.url.includes("transmittal=T-007"));
    assert.ok(txLink.desktopUrl?.includes("amalgative-redline://open"));
  });
});
