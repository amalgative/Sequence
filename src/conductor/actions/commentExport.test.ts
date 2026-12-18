import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { useCommentsStore } from "../../state/commentsStore";
import type { Comment } from "../../model/comment";
import { conductor } from "../actions";

describe("comment.exportCsv", () => {
  it("exports filtered comments as RFC-4180 CSV", async () => {
    const prevComments = useCommentsStore.getState().comments;
    try {
      useCommentsStore.setState({
        comments: [
          {
            id: "c1" as Comment["id"],
            rowId: null,
            parentId: null,
            author: "Alice",
            body: "Check concrete curing schedule",
            at: 1_700_000_000_000,
            editedAt: null,
            deletedAt: null,
            resolvedAt: null,
            resolvedBy: null,
            reactions: {},
          },
          {
            id: "c2" as Comment["id"],
            rowId: null,
            parentId: null,
            author: "Bob",
            body: "Resolved inspection note",
            at: 1_700_000_010_000,
            editedAt: null,
            deletedAt: null,
            resolvedAt: 1_700_000_020_000,
            resolvedBy: "Bob",
            reactions: {},
          },
        ],
      });

      const allRes = await conductor.dispatch("comment.exportCsv", { includeResolved: true });
      assert.equal(allRes.ok, true);
      const allData = allRes.result as { count: number; csv: string };
      assert.equal(allData.count, 2);
      assert.ok(allData.csv.includes("ID,Scope,Row,Author,Created At,Status,Parent ID,Body"));
      assert.ok(allData.csv.includes("Alice"));
      assert.ok(allData.csv.includes("Bob"));

      const openAlice = await conductor.dispatch("comment.exportCsv", {
        includeResolved: false,
        author: "Alice",
        search: "concrete",
      });
      assert.equal(openAlice.ok, true);
      const openData = openAlice.result as { count: number; csv: string };
      assert.equal(openData.count, 1);
      assert.ok(openData.csv.includes("Alice"));
      assert.ok(!openData.csv.includes("Bob"));
    } finally {
      useCommentsStore.setState({ comments: prevComments });
    }
  });
});
