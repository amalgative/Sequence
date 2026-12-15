import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldHandleGlobalUndoRedo } from "./globalUndo";

test("shouldHandleGlobalUndoRedo allows timeline, grid, board, and null targets when not editing", () => {
  assert.equal(shouldHandleGlobalUndoRedo({ tagName: "DIV" }, false), true);
  assert.equal(shouldHandleGlobalUndoRedo(null, false), true);
  assert.equal(shouldHandleGlobalUndoRedo({ tagName: "CANVAS" }, false), true);
});

test("shouldHandleGlobalUndoRedo defers when inline cell editing is active or target is a text control", () => {
  assert.equal(shouldHandleGlobalUndoRedo({ tagName: "DIV" }, true), false);
  assert.equal(shouldHandleGlobalUndoRedo({ tagName: "INPUT" }, false), false);
  assert.equal(shouldHandleGlobalUndoRedo({ tagName: "textarea" }, false), false);
  assert.equal(shouldHandleGlobalUndoRedo({ tagName: "SELECT" }, false), false);
  assert.equal(shouldHandleGlobalUndoRedo({ tagName: "DIV", isContentEditable: true }, false), false);
  assert.equal(
    shouldHandleGlobalUndoRedo({ tagName: "SPAN", closest: (s) => (s.includes("input") ? {} : null) }, false),
    false,
  );
});
