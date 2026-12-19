import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractDominantPaletteFromRgba } from "./paletteExtract";
import { looksLikeRichNote, parseRichNoteBlocks, toggleRichNoteChecklistLine } from "./richNote";

describe("Design Board palette extractor & rich note parser", () => {
  it("extracts distinct dominant hex colors ignoring transparent pixels", () => {
    const w = 10;
    const h = 4;
    const buf = new Uint8ClampedArray(w * h * 4);
    const setPx = (idx: number, r: number, g: number, b: number, a = 255) => {
      buf[idx * 4] = r;
      buf[idx * 4 + 1] = g;
      buf[idx * 4 + 2] = b;
      buf[idx * 4 + 3] = a;
    };
    for (let i = 0; i < 16; i++) setPx(i, 184, 107, 75); // terracotta
    for (let i = 16; i < 28; i++) setPx(i, 38, 70, 83); // deep slate
    for (let i = 28; i < 36; i++) setPx(i, 233, 196, 106); // sandstone
    for (let i = 36; i < 40; i++) setPx(i, 255, 0, 255, 0); // transparent

    const palette = extractDominantPaletteFromRgba(buf, w, h, 3);
    assert.equal(palette.length, 3);
    assert.equal(palette[0]?.hex, "#B86B4B");
    assert.equal(palette[1]?.hex, "#264653");
    assert.equal(palette[2]?.hex, "#E9C46A");
    assert.ok(palette.every((s) => s.label.length > 0));
  });

  it("parses headings, checklists, bullets, bold/code spans, and toggles checklist lines", () => {
    const sample = "# Glazing Notes\n- [ ] Confirm **SHGC** `0.24`\n- [x] Sample received\n* Check sill detail\nPlain line";
    assert.equal(looksLikeRichNote(sample), true);
    assert.equal(looksLikeRichNote("Simple plain text"), false);

    const blocks = parseRichNoteBlocks(sample);
    assert.equal(blocks.length, 5);
    assert.equal(blocks[0]?.kind, "heading");
    assert.equal(blocks[1]?.kind, "checklist");
    if (blocks[1]?.kind === "checklist") {
      assert.equal(blocks[1].checked, false);
      assert.deepEqual(
        blocks[1].spans.map((s) => s.kind),
        ["text", "bold", "text", "code"],
      );
    }
    assert.equal(blocks[2]?.kind, "checklist");
    if (blocks[2]?.kind === "checklist") assert.equal(blocks[2].checked, true);
    assert.equal(blocks[3]?.kind, "bullet");
    assert.equal(blocks[4]?.kind, "paragraph");

    const toggled = toggleRichNoteChecklistLine(sample, 1);
    assert.ok(toggled.includes("- [x] Confirm **SHGC** `0.24`"));
    const untoggled = toggleRichNoteChecklistLine(toggled, 1);
    assert.ok(untoggled.includes("- [ ] Confirm **SHGC** `0.24`"));
  });
});
