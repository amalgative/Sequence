import { test } from "node:test";
import assert from "node:assert/strict";
import { filterAndRankCommands, type CommandLike } from "./commandRank";

const TOOLS: CommandLike[] = [
  { name: "help.shortcuts", title: "Keyboard shortcuts", summary: "Show all shortcuts", description: "Keyboard help" },
  { name: "view.board", title: "Toggle Board", summary: "Open or focus the Kanban board", description: "Switch to board" },
  { name: "project.defaultScheduling", title: "Default scheduling mode", summary: "Set the default scheduling mode for new rows", description: "Add row default" },
  { name: "row.insert", title: "Add row", summary: "Insert a new row below the selection", description: "Add row" },
];

test("filterAndRankCommands ranks word-boundary and exact command titles ahead of substring matches", () => {
  const board = filterAndRankCommands(TOOLS, "Board");
  assert.equal(board[0]?.name, "view.board", "Board should rank view.board above Keyboard shortcuts");

  const addRow = filterAndRankCommands(TOOLS, "Add row");
  assert.equal(addRow[0]?.name, "row.insert", "Add row should rank exact/title match first");
});

test("filterAndRankCommands still supports fuzzy acronym matching like scq", () => {
  const tools: CommandLike[] = [
    { name: "schedule.checkQuality", title: "Run quality check", summary: "Grade schedule", description: "DCMA" },
  ];
  assert.equal(filterAndRankCommands(tools, "scq")[0]?.name, "schedule.checkQuality");
});
