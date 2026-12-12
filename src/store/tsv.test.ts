import { test } from "node:test";
import assert from "node:assert/strict";
import { detectIndent, parseTsv, toTsv } from "./tsv";

test("plain tab-separated text parses to a block", () => {
  assert.deepEqual(parseTsv("a\tb\nc\td"), [
    ["a", "b"],
    ["c", "d"],
  ]);
});

test("a quoted field keeps its tabs and newlines", () => {
  // A desktop spreadsheet quotes any field containing a tab, newline or quote. A naive split
  // shreds a multi-line task name, which is exactly the silent loss §3.2 bans.
  const block = parseTsv('Excavate\t"Line one\nLine two"\t5d');
  assert.deepEqual(block, [["Excavate", "Line one\nLine two", "5d"]]);
});

test("doubled quotes inside a quoted field survive", () => {
  assert.deepEqual(parseTsv('"He said ""go"""'), [['He said "go"']]);
});

test("a trailing newline does not produce a phantom row", () => {
  assert.equal(parseTsv("a\tb\n").length, 1);
});

test("CRLF from a spreadsheet on Windows is handled", () => {
  assert.deepEqual(parseTsv("a\tb\r\nc\td"), [
    ["a", "b"],
    ["c", "d"],
  ]);
});

test("a round trip through toTsv is lossless", () => {
  const block = [["Excavate", "Line one\nLine two"], ['q"uote', "5d"]];
  assert.deepEqual(parseTsv(toTsv(block)), block);
});

test("indentation is detected from leading spaces or tabs", () => {
  assert.deepEqual(detectIndent([["Parent"], ["  Child"], ["    Grandchild"]]), [0, 1, 2]);
  assert.deepEqual(detectIndent([["Parent"], ["\tChild"], ["\t\tGrandchild"]]), [0, 1, 2]);
});
