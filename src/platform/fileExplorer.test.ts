import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDesktopBreadcrumbs,
  buildVirtualTree,
  classifyExplorerFile,
  fileExt,
  filterExplorerEntries,
  inferMime,
  listVirtualNode,
} from "./fileExplorer";

test("fileExt, inferMime, and classifyExplorerFile categorize images, PDFs, CAD drawings, schedules, and docs", () => {
  assert.equal(fileExt("Plan_A101.REV2.PDF"), "pdf");
  assert.equal(inferMime("sketch.svg"), "image/svg+xml");
  assert.equal(inferMime("elevation.dwg"), "application/octet-stream");
  assert.equal(classifyExplorerFile("hero.PNG"), "image");
  assert.equal(classifyExplorerFile("spec-09.pdf"), "pdf");
  assert.equal(classifyExplorerFile("site-plan.dwg"), "drawing");
  assert.equal(classifyExplorerFile("floor.rvt"), "drawing");
  assert.equal(classifyExplorerFile("project.amsq"), "schedule");
  assert.equal(classifyExplorerFile("budget.xlsx"), "document");
  assert.equal(classifyExplorerFile("Submittals", true), "dir");
});

test("buildDesktopBreadcrumbs handles POSIX and Windows paths cleanly", () => {
  const posix = buildDesktopBreadcrumbs("/home/me/Projects/SiteA");
  assert.deepEqual(
    posix.map((b) => b.path),
    ["/", "/home", "/home/me", "/home/me/Projects", "/home/me/Projects/SiteA"],
  );
  const win = buildDesktopBreadcrumbs("C:\\Users\\me\\Moodboard");
  assert.equal(win[0]?.label, "C:");
  assert.equal(win[2]?.path, "C:\\Users\\me");
});

test("buildVirtualTree and listVirtualNode support hierarchical webkitdirectory browsing and filters", () => {
  const tree = buildVirtualTree([
    { name: "facade.png", size: 2048, type: "image/png", webkitRelativePath: "StudioRef/Concepts/facade.png" },
    { name: "plan.dwg", size: 8192, webkitRelativePath: "StudioRef/CAD/Level1/plan.dwg" },
    { name: "spec.pdf", size: 4096, type: "application/pdf", webkitRelativePath: "StudioRef/spec.pdf" },
    { name: ".DS_Store", size: 120, webkitRelativePath: "StudioRef/.DS_Store" },
  ]);

  const rootSess = listVirtualNode(tree, "");
  assert.equal(rootSess.rootLabel, "StudioRef");
  assert.deepEqual(rootSess.breadcrumbs.map((b) => b.label), ["StudioRef"]);
  // Directories sort before files
  assert.deepEqual(
    rootSess.entries.map((e) => e.name),
    ["CAD", "Concepts", ".DS_Store", "spec.pdf"],
  );

  const visibleNoHidden = filterExplorerEntries(rootSess.entries, { showHidden: false });
  assert.equal(visibleNoHidden.some((e) => e.name === ".DS_Store"), false);

  const onlyPdfs = filterExplorerEntries(rootSess.entries, { category: "pdf", showHidden: false });
  assert.deepEqual(
    onlyPdfs.map((e) => e.name),
    ["CAD", "Concepts", "spec.pdf"],
  );

  const cadSess = listVirtualNode(tree, "CAD/Level1");
  assert.deepEqual(cadSess.breadcrumbs.map((b) => b.label), ["StudioRef", "CAD", "Level1"]);
  assert.equal(cadSess.entries[0]?.name, "plan.dwg");
  assert.equal(cadSess.entries[0]?.category, "drawing");
});
