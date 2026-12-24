import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  bundleMentionsInDir,
  classifyAndCheckNotice,
  collectNpmDep,
  formatNoticesSummary,
  isNoticesInSync,
  licenseOf,
// @ts-expect-error — untyped tool module, imported so the REAL rule is tested
} from "../tools/noticesRules.mjs";

describe("tools/noticesRules extracted helpers", () => {
  it("licenseOf normalises string, object, array, and missing shapes", () => {
    assert.equal(licenseOf({ license: "MIT" }), "MIT");
    assert.equal(licenseOf({ license: { type: "Apache-2.0" } }), "Apache-2.0");
    assert.equal(licenseOf({ licenses: [{ type: "MIT" }, "BSD-3-Clause"] }), "MIT OR BSD-3-Clause");
    assert.equal(licenseOf({}), null);
    assert.equal(licenseOf(null), null);
  });

  it("bundleMentionsInDir only inspects text bundle files and skips binary assets", () => {
    const readPaths: string[] = [];
    const fsOps = {
      join,
      existsSync: (p: string) => p === "dist",
      readdirSync: () => [
        { name: "icon.png", isDirectory: () => false },
        { name: "app.js", isDirectory: () => false },
      ],
      readFileSync: (p: string) => {
        readPaths.push(p);
        if (p.endsWith(".png")) throw new Error("must not read binary asset");
        return "/* harmless bundle */";
      },
    };
    assert.equal(bundleMentionsInDir("dist", "@scope/sharp", fsOps), false);
    assert.deepEqual(readPaths, [join("dist", "app.js")]);

    assert.equal(
      bundleMentionsInDir("dist", "@scope/sharp", {
        ...fsOps,
        readFileSync: () => "contains sharp reference",
      }),
      true,
    );
    assert.equal(
      bundleMentionsInDir("missing", "sharp", {
        ...fsOps,
        existsSync: () => false,
      }),
      false,
    );
  });

  it("collectNpmDep deduplicates, skips missing versions, and falls back to package.json", () => {
    const entries = new Map<string, { name: string; version: string; license: string | null; source: string }>();
    const lock = {
      "node_modules/pkg-linux-x64": { optional: true, os: ["linux"] },
    };
    const deps = {
      join,
      existsSync: (p: string) => p.endsWith("package.json"),
      readFileSync: () => JSON.stringify({ license: "ISC" }),
      licenseText: () => [],
    };

    // Missing version must be ignored
    assert.equal(collectNpmDep(entries, "ghost", {}, undefined, lock, deps), false);
    assert.equal(entries.size, 0);

    // First insert reads license fallback from package.json
    assert.equal(
      collectNpmDep(entries, "pkg-linux-x64", { version: "1.2.3", path: "/fake/pkg" }, "pkg", lock, deps),
      true,
    );
    assert.equal(entries.size, 1);
    const saved = entries.get("pkg-<platform>@1.2.3");
    assert.ok(saved);
    assert.equal(saved.license, "ISC");
    assert.equal(saved.source, "npm");

    // Duplicate insert with same platform-neutral key is skipped
    assert.equal(
      collectNpmDep(entries, "pkg-linux-x64", { version: "1.2.3", license: "MIT" }, "pkg", lock, deps),
      false,
    );
    assert.equal(entries.get("pkg-<platform>@1.2.3")?.license, "ISC");

    // Entry without dep.path does not call existsSync on undefined path
    let touchedUndefined = false;
    collectNpmDep(entries, "no-path", { version: "2.0.0" }, undefined, lock, {
      ...deps,
      existsSync: (p: string) => {
        if (String(p).includes("undefined")) touchedUndefined = true;
        return false;
      },
    });
    assert.equal(touchedUndefined, false);
  });

  it("classifyAndCheckNotice distinguishes permissive, missing, copyleft, and unknown verdicts", () => {
    const classify = (expr: string) => (expr === "MIT" ? "ok" : expr === "GPL-3.0" ? "copyleft" : "unknown");
    assert.equal(classifyAndCheckNotice({ name: "a", version: "1", source: "npm", license: "MIT" }, classify), null);
    assert.match(
      classifyAndCheckNotice({ name: "b", version: "1", source: "npm", license: null }, classify) ?? "",
      /no licence declared/,
    );
    assert.match(
      classifyAndCheckNotice({ name: "c", version: "1", source: "cargo", license: "GPL-3.0" }, classify) ?? "",
      /COPYLEFT with no permissive alternative/,
    );
    assert.match(
      classifyAndCheckNotice({ name: "d", version: "1", source: "npm", license: "WEIRD-1" }, classify) ?? "",
      /unrecognised licence "WEIRD-1"/,
    );
  });

  it("isNoticesInSync requires file existence AND exact content equality", () => {
    assert.equal(
      isNoticesInSync("out.ts", "abc", { existsSync: () => false, readFileSync: () => "abc" }),
      false,
    );
    assert.equal(
      isNoticesInSync("out.ts", "abc", { existsSync: () => true, readFileSync: () => "xyz" }),
      false,
    );
    assert.equal(
      isNoticesInSync("out.ts", "abc", { existsSync: () => true, readFileSync: () => "abc" }),
      true,
    );
  });

  it("formatNoticesSummary counts npm, cargo, vendored, with-text, and supplied entries accurately", () => {
    const out = formatNoticesSummary(
      [
        { source: "npm", textIndex: 0, supplied: undefined },
        { source: "npm", textIndex: 1, supplied: "spdx" },
        { source: "cargo", textIndex: 2, supplied: undefined },
        { source: "vendored", textIndex: null, supplied: undefined },
      ],
      3,
      2,
    );
    assert.equal(
      out,
      "notices: 4 dependencies (2 npm, 1 cargo, 1 vendored), 3 with licence text (1 supplied), 3 distinct texts from 2 parts",
    );
  });
});
