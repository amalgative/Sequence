import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDraftPublishList,
  buildSubmittalPackageIndex,
  companionAppFor,
  normalizeMarkupStatusToLane,
  parseCsvRows,
  parseDraftPublishList,
  parseDrawingRevisionBadge,
  parseRedlineMarkupsInput,
  parseRedlineTakeoffInput,
  submittalPackageIndexToCsv,
} from "./suiteInterop";

test("parseCsvRows handles quoted commas, escaped quotes, and CRLF", () => {
  const rows = parseCsvRows('#,Subject,Comments\r\n1,"Door, Type A","Check ""fire"" rating"\r\n2,Window,Clear\n');
  assert.equal(rows.length, 3);
  assert.deepStrictEqual(rows[1], ["1", "Door, Type A", 'Check "fire" rating']);
});

test("parseRedlineMarkupsInput parses JSON MarkupsPayload v2 and CSV markups", () => {
  const json = JSON.stringify({
    formatVersion: 2,
    document: "A-101.pdf",
    markups: [
      {
        id: "m1",
        type: "Cloud",
        subject: "Verify header depth",
        author: "A. Morgan",
        page: 2,
        strokeColor: "#dc2626",
        status: "Open",
        comments: ["Align with S-201"],
      },
      {
        id: "m2",
        type: "Callout",
        subject: "Update door swing",
        author: "J. Lee",
        page: 3,
        status: "Resolved",
        comments: "Fixed in rev 2",
      },
    ],
  });
  const pj = parseRedlineMarkupsInput(json);
  assert.equal(pj.ok, true);
  if (pj.ok) {
    assert.equal(pj.format, "json");
    assert.equal(pj.sourceDoc, "A-101.pdf");
    assert.equal(pj.items.length, 2);
    assert.equal(pj.items[0]!.status, "To Do");
    assert.equal(pj.items[1]!.status, "Done");
    assert.equal(pj.items[0]!.comments, "Align with S-201");
  }

  const csv = [
    "#,Type,Subject,Author,Date,Page,Color,Status,Comments",
    '1,Arrow,"Stair tread width",S. Chen,2026-10-12,4,#2563eb,In Review,"Check code 11 inches"',
  ].join("\n");
  const pc = parseRedlineMarkupsInput(csv, "Stairs.pdf");
  assert.equal(pc.ok, true);
  if (pc.ok) {
    assert.equal(pc.format, "csv");
    assert.equal(pc.sourceDoc, "Stairs.pdf");
    assert.equal(pc.items[0]!.subject, "Stair tread width");
    assert.equal(pc.items[0]!.status, "Review");
    assert.equal(pc.items[0]!.page, 4);
  }
});

test("parseRedlineTakeoffInput parses JSON and CSV takeoff quantities", () => {
  const json = JSON.stringify({
    items: [
      { subject: "Concrete Slab", space: "Level 1", metric: "area", value: 1450.5, unit: "sqft", document: "S-101.pdf" },
      { subject: "Duplex Outlets", space: "Level 2", metric: "count", value: 24, unit: "ea", document: "E-102.pdf" },
    ],
  });
  const pj = parseRedlineTakeoffInput(json);
  assert.equal(pj.ok, true);
  if (pj.ok) {
    assert.equal(pj.items.length, 2);
    assert.equal(pj.items[0]!.value, 1450.5);
    assert.equal(pj.items[1]!.space, "Level 2");
  }

  const csv = "Subject,Space,Metric,Value,Unit,Document\nPartition Wall,Corridor A,length,\"125.5\",ft,A-102.pdf";
  const pc = parseRedlineTakeoffInput(csv);
  assert.equal(pc.ok, true);
  if (pc.ok) {
    assert.equal(pc.format, "csv");
    assert.equal(pc.items[0]!.value, 125.5);
    assert.equal(pc.items[0]!.unit, "ft");
  }
});

test("parseDraftPublishList and buildDraftPublishList round-trip .amdpub v1", () => {
  const built = buildDraftPublishList({
    name: "Permit Submittal",
    entries: [
      { drawing: "plans/A-101.amdr", sheetId: "A-101", sheet: "Floor Plan Level 1", enabled: true },
      { drawing: "plans/A-102.amdr", sheetId: "A-102", sheet: "Roof Plan", enabled: false },
    ],
    pdfPath: "permit-submittal.pdf",
  });
  const parsed = parseDraftPublishList(built);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.data.format, "amalgative-draft-publish-list");
    assert.equal(parsed.data.version, 1);
    assert.equal(parsed.data.entries.length, 2);
    assert.equal(parsed.data.entries[0]!.drawing, "plans/A-101.amdr");
    assert.equal(parsed.data.entries[1]!.enabled, false);
  }

  const bad = parseDraftPublishList('{"format":"wrong"}');
  assert.equal(bad.ok, false);
});

test("companionAppFor matches Redline PDFs and Draft drawings safely", () => {
  const redline = companionAppFor({ name: "S-101.pdf", mime: "application/pdf" });
  assert.equal(redline?.app, "redline");
  assert.equal(redline?.desktopUrl, "amalgative-redline://open?doc=S-101.pdf");

  const draft = companionAppFor({ name: "details.amdr" });
  assert.equal(draft?.app, "draft");
  assert.equal(draft?.desktopUrl, "amalgative-draft://open?doc=details.amdr");

  assert.equal(companionAppFor({ name: "submittal.amdpub" })?.app, "draft");
  const webDraft = companionAppFor({ url: "https://draft.amalgative.com/open/123" });
  assert.equal(webDraft?.app, "draft");
  assert.ok(webDraft?.desktopUrl?.startsWith("amalgative-draft://open?doc="));
  assert.equal(companionAppFor({ name: "photo.png", mime: "image/png" }), null);
  assert.equal(normalizeMarkupStatusToLane("Accepted"), "Done");

  const redlineDeep = companionAppFor({
    name: "A-101.pdf",
    mime: "application/pdf",
    page: 4,
    anchor: "detail-A",
  });
  assert.equal(redlineDeep?.desktopUrl, "amalgative-redline://open?doc=A-101.pdf&page=4&anchor=detail-A");
  assert.equal(redlineDeep?.url, "https://redline.amalgative.com/?doc=A-101.pdf&page=4&anchor=detail-A");

  const webRedline = companionAppFor({
    url: "https://redline.amalgative.com/?doc=S-201.pdf#page=5",
    anchor: "call-3",
  });
  assert.equal(webRedline?.app, "redline");
  assert.ok(webRedline?.url.includes("page=5") && webRedline?.url.includes("anchor=call-3"));
  assert.ok(webRedline?.desktopUrl?.includes("page=5") && webRedline?.desktopUrl?.includes("anchor=call-3"));

  const recordById = companionAppFor({ name: "Submittal Log", recordDocumentId: "rec_doc_42" });
  assert.equal(recordById?.app, "record");
  assert.equal(recordById?.label, "Open in Record");
  assert.equal(recordById?.url, "amalgative-record://open?kind=record_job&id=rec_doc_42");

  const recordScheme = companionAppFor({ url: "amalgative-record://open?kind=record_job&id=j-9" });
  assert.equal(recordScheme?.app, "record");
  assert.equal(recordScheme?.desktopUrl, "amalgative-record://open?kind=record_job&id=j-9");

  const recordWeb = companionAppFor({ url: "https://record.amalgative.com/jobs/j-9" });
  assert.equal(recordWeb?.app, "record");
  assert.ok(recordWeb?.desktopUrl?.startsWith("amalgative-record://open?doc="));
});

test("parseDrawingRevisionBadge extracts sheet numbers and revisions without false-matching words like Room", () => {
  assert.deepEqual(parseDrawingRevisionBadge("Canal Reading Room.png"), { sheetNo: null, rev: null });
  assert.deepEqual(parseDrawingRevisionBadge("Roof Plan.pdf"), { sheetNo: null, rev: null });
  assert.deepEqual(parseDrawingRevisionBadge("West View.jpg"), { sheetNo: null, rev: null });
  assert.deepEqual(parseDrawingRevisionBadge("A101_MainLobby_RevC.amdr"), { sheetNo: "A101", rev: "Rev C" });
  assert.deepEqual(parseDrawingRevisionBadge("ID-204 Lighting Plan R2.pdf"), { sheetNo: "ID-204", rev: "Rev 2" });
  assert.deepEqual(parseDrawingRevisionBadge("S-301_Section_v12A.pdf"), { sheetNo: "S-301", rev: "Rev 12A" });
  assert.deepEqual(parseDrawingRevisionBadge("plans/A-201.amdr"), { sheetNo: "A-201", rev: null });
  assert.deepEqual(parseDrawingRevisionBadge("plans/A-101_RevB.amdr"), { sheetNo: "A-101", rev: "Rev B" });
});

test("buildSubmittalPackageIndex aggregates Draft/Redline docs and approvals across sheets", () => {
  const entries = buildSubmittalPackageIndex([
    {
      name: "DD Drawings",
      columns: [
        { id: "c1", name: "Item", type: "text" },
        { id: "c2", name: "Status", type: "dropdown" },
      ],
      rows: [{ id: "r1", cells: { c1: "North Canopy Detail", c2: "Approved" } }],
      attachments: [{ rowId: "r1", name: "A-301_Canopy_Rev3.amdr" }],
      documentLinks: {
        r1: [{ url: "https://redline.amalgative.com/?doc=ID-102.pdf", title: "ID-102 Finish Package", requiredByDate: "2026-09-01" }],
      },
      moodboard: { cards: { r1: { approval: "approved" } } },
    },
  ]);
  assert.equal(entries.length, 2);
  assert.equal(entries[0]?.sheetNo, "A-301");
  assert.equal(entries[0]?.companionApp, "draft");
  assert.equal(entries[0]?.revision, "Rev 3");
  assert.equal(entries[0]?.approval, "Approved");
  const csv = submittalPackageIndexToCsv(entries, "Canal Branch Library");
  assert.ok(csv.includes("A-301"));
  assert.ok(csv.includes("ID-102 Finish Package"));
});

test("suiteInterop boundary coverage: status lanes, empty CSV headers, and takeoff wrapper", () => {
  assert.equal(normalizeMarkupStatusToLane("closed"), "Done");
  assert.equal(normalizeMarkupStatusToLane("accepted"), "Done");
  assert.equal(normalizeMarkupStatusToLane("resolved"), "Done");
  assert.equal(normalizeMarkupStatusToLane("pending"), "Review");
  assert.equal(normalizeMarkupStatusToLane("working"), "In Progress");
  assert.equal(normalizeMarkupStatusToLane(""), "To Do");

  assert.equal(parseRedlineMarkupsInput("foo,bar\n1,2").ok, false);
  const takeoff = parseRedlineTakeoffInput(
    JSON.stringify({ takeoff: [{ subject: "Slab", space: "L1", metric: "area", value: 120, unit: "m2", document: "A-101.pdf" }] }),
  );
  assert.equal(takeoff.ok, true);
  if (takeoff.ok) assert.equal(takeoff.items[0]?.document, "A-101.pdf");

  const withTrailing = parseCsvRows("A,B\n1,2");
  assert.equal(withTrailing.length, 2);
  assert.equal(parseDrawingRevisionBadge("notes.txt").sheetNo, null);
});
