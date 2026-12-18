/**
 * §13.1's comments.
 *
 * ⚠ The interesting assertions are about what a delete does NOT remove, what a
 * mention pattern must not swallow, and who may act on whose words.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CommentSchema,
  canDelete,
  canEdit,
  commentCount,
  deleteComment,
  editComment,
  isResolved,
  knownIdentities,
  mentionsIn,
  repliesTo,
  setResolved,
  threadRoots,
  toggleReaction,
  type Comment,
} from "./comment";
import {
  activeMentionQuery,
  applyMentionSuggestion,
  collectSheetContactTokens,
  filterMentionCandidates,
} from "./mentionAutocomplete";

const AT = 1_800_000_000_000;

/**
 * ⚠ **`id` is a plain string here, not a branded `Id<"comment">`** — `CommentSchema`
 * is what brands it, and this helper's whole job is to hand the schema raw fixture
 * data. Requiring the brand on the way IN would make every call site cast to get a
 * value the very next line derives properly.
 */
const comment = (
  over: Partial<Omit<Comment, "id" | "parentId">> & { id?: string; parentId?: string | null } = {},
): Comment =>
  CommentSchema.parse({
    id: "cmt_1",
    rowId: "row_1",
    author: "ann@x",
    at: AT,
    body: "Is this still on the critical path?",
    ...over,
  });

// ── Deletion: a tombstone, not a removal ───────────────────────────────────

test("⚠⚠ deleting clears the BODY and keeps the comment", () => {
  // §13.1: "deleted comments leave a tombstone in the activity log". A delete that
  // erased the row would let somebody remove their own words from an audit, which
  // is the one thing an audit is for.
  const c = comment();
  const gone = deleteComment(c, "ann@x", AT + 10);
  assert.equal(gone.deletedAt, AT + 10);
  assert.equal(gone.body, "");
  assert.equal(gone.id, c.id, "the comment itself was removed");
  assert.equal(gone.author, "ann@x", "the author is kept — the log needs to say whose it was");
});

test("⚠ a tombstone keeps the THREAD's shape — replies do not re-parent", () => {
  const root = comment({ id: "cmt_root" });
  const reply = comment({ id: "cmt_reply", parentId: "cmt_root", at: AT + 5 });
  const gone = deleteComment(root, "ann@x", AT + 10);
  assert.deepEqual(repliesTo([gone, reply], "cmt_root").map((c) => c.id), ["cmt_reply"]);
});

test("⚠ reactions go with the body — a thumbs-up on '(deleted)' reacts to nothing", () => {
  const c = toggleReaction(comment(), "bob@x", "👍");
  assert.deepEqual(c.reactions["👍"], ["bob@x"]);
  assert.deepEqual(deleteComment(c, "ann@x", AT + 1).reactions, {});
});

test("⚠ a tombstone is NOT counted — a count nobody can reconcile is worse than none", () => {
  const live = comment({ id: "cmt_a" });
  const gone = deleteComment(comment({ id: "cmt_b" }), "ann@x", AT + 1);
  assert.equal(commentCount([live, gone], "row_1"), 1);
});

// ── Own-only, and no admin override ────────────────────────────────────────

test("⚠ edit and delete are OWN-only", () => {
  const c = comment();
  assert.equal(canEdit(c, "ann@x"), true);
  assert.equal(canEdit(c, "bob@x"), false);
  assert.equal(canDelete(c, "bob@x"), false);
  // ⚠ And the mutators REFUSE rather than trusting the caller to have checked —
  // returning the same object, so nothing half-applies.
  assert.equal(editComment(c, "bob@x", "hacked", AT + 1), c);
  assert.equal(deleteComment(c, "bob@x", AT + 1), c);
});

test("⚠ a DELETED comment cannot be edited — that would put words under a deletion", () => {
  const gone = deleteComment(comment(), "ann@x", AT + 1);
  assert.equal(canEdit(gone, "ann@x"), false);
  assert.equal(editComment(gone, "ann@x", "back again", AT + 2).body, "");
});

test("an edit records WHEN, so '(edited)' needs no diffing", () => {
  const edited = editComment(comment(), "ann@x", "Revised question", AT + 60);
  assert.equal(edited.body, "Revised question");
  assert.equal(edited.editedAt, AT + 60);
});

// ── Mentions ───────────────────────────────────────────────────────────────

test("§13.1 — mentions are found, deduplicated, and stripped of the @", () => {
  assert.deepEqual(mentionsIn("@ann can you check with @bob@site.test"), ["ann", "bob@site.test"]);
  assert.deepEqual(mentionsIn("@ann and @ann again"), ["ann"]);
  assert.deepEqual(mentionsIn("no mentions here"), []);
});

test("⚠ a trailing stop is not part of a name", () => {
  // "@ann." at the end of a sentence is a mention of ann; treating the stop as part
  // of the address is how a grant lands on nobody.
  assert.deepEqual(mentionsIn("Ask @ann."), ["ann"]);
  assert.deepEqual(mentionsIn("@ann, @bob; @carol!"), ["ann", "bob", "carol"]);
});

test("⚠ an email address in prose is not swallowed whole", () => {
  // A mention starts at `@`. Text like "write to ann@x.test" has no leading @ on
  // the NAME, so what is matched is the domain part — deliberately conservative,
  // and the caller resolves it against real people.
  const out = mentionsIn("write to ann@x.test about it");
  assert.deepEqual(out, ["x.test"]);
});

// ── Mentions of an identity with a `#` in it (0.6.6, ruled 2026-10-21) ──────────

test("⚠⚠ '@ann#site2' is ann#site2 when ann#site2 is known — not ann, who is somebody else", () => {
  const known = new Set(["ann#site2", "bob"]);
  assert.deepEqual(mentionsIn("@ann#site2 can you check", known), ["ann#site2"]);
  // A stop after it is still not part of the name.
  assert.deepEqual(mentionsIn("Ask @ann#site2.", known), ["ann#site2"]);
});

test("⚠ '@ann#urgent' is still ann when ann#urgent is nobody known", () => {
  assert.deepEqual(mentionsIn("@ann#urgent the pour moved", new Set(["ann", "bob"])), ["ann"]);
  assert.deepEqual(mentionsIn("@ann#urgent the pour moved", new Set(["bob"])), ["ann"]);
});

test("⚠⚠ an identity that is a PREFIX of another: the longest known reading wins, and only that", () => {
  const known = new Set(["ann", "ann#site2"]);
  assert.deepEqual(mentionsIn("@ann#site2 and @ann#urgent and @ann", known), ["ann#site2", "ann"]);
  // Cut at each `#` from the right: "ann#site2#x" reads as the longest of its readings that is known.
  assert.deepEqual(mentionsIn("@ann#site2#x", known), ["ann#site2"]);
  assert.deepEqual(mentionsIn("@ann#site2#x", new Set(["ann#site2#x", "ann#site2"])), ["ann#site2#x"]);
});

test("⚠⚠ with NOBODY known — offline, no roster — it is the old rule: the name stops at the first #", () => {
  assert.deepEqual(mentionsIn("@ann#site2 hello"), ["ann"]);
  assert.deepEqual(mentionsIn("@ann#site2 hello", new Set()), ["ann"]);
  assert.deepEqual(mentionsIn("@ann.#site2"), ["ann"]);
  // An email with a `#` tag after it, and nothing known: the address, as before.
  assert.deepEqual(mentionsIn("@bob@site.test#urgent"), ["bob@site.test"]);
});

test("the people a room is known to hold — you, the people named, and everyone in the conversation", () => {
  const c = toggleReaction(
    setResolved(comment({ author: "ann#site2" }), "carol", true, AT + 1),
    "dave#2",
    "👍",
  );
  const known = knownIdentities({ self: "me#x", people: ["eve", ""], comments: [c] });
  assert.deepEqual([...known].sort(), ["ann#site2", "carol", "dave#2", "eve", "me#x"]);
  assert.equal(knownIdentities({ self: "" }).size, 0, "an empty name is nobody");
});

// ── Threads ────────────────────────────────────────────────────────────────

test("§13.1 — a row's roots and the SHEET-level conversation are separate", () => {
  // "threaded, per row, AND a sheet-level conversation" — `null` is a real value.
  const onRow = comment({ id: "cmt_a", rowId: "row_1" });
  const onSheet = comment({ id: "cmt_b", rowId: null });
  assert.deepEqual(threadRoots([onRow, onSheet], "row_1").map((c) => c.id), ["cmt_a"]);
  assert.deepEqual(threadRoots([onRow, onSheet], null).map((c) => c.id), ["cmt_b"]);
});

test("a conversation reads downwards — oldest first", () => {
  const later = comment({ id: "cmt_b", at: AT + 100 });
  const earlier = comment({ id: "cmt_a", at: AT });
  assert.deepEqual(threadRoots([later, earlier], "row_1").map((c) => c.id), ["cmt_a", "cmt_b"]);
});

test("⚠ a thread is resolved when its ROOT is, not when every reply is", () => {
  // Otherwise a thread flickers back open every time somebody adds a line.
  const root = setResolved(comment({ id: "cmt_r" }), "bob@x", true, AT + 5);
  assert.equal(isResolved(root), true);
  assert.equal(root.resolvedBy, "bob@x");
  assert.equal(isResolved(setResolved(root, "bob@x", false, AT + 9)), false);
  assert.equal(setResolved(root, "bob@x", false, AT + 9).resolvedBy, null);
});

test("⚠ a reaction toggles off, and an empty emoji is removed entirely", () => {
  // An emoji with nobody behind it renders as a zero-count chip nobody can clear.
  let c = toggleReaction(comment(), "ann@x", "🎯");
  assert.deepEqual(c.reactions["🎯"], ["ann@x"]);
  c = toggleReaction(c, "ann@x", "🎯");
  assert.equal("🎯" in c.reactions, false);
});

test("⚠ a deleted comment takes no reactions", () => {
  const gone = deleteComment(comment(), "ann@x", AT + 1);
  assert.deepEqual(toggleReaction(gone, "bob@x", "👍").reactions, {});
});

test("⚠⚠ a comment names a ROW, never a position — so it survives a row moving", () => {
  // §13.1's last line, free rather than engineered: invariant 7 makes row identity
  // stable through reorder, indent, sort and a move between sheets. This test
  // exists to catch a future change that starts caching a position.
  const c = comment();
  assert.equal("rowIndex" in c, false);
  assert.equal("sheetId" in c, false);
  const parsed = CommentSchema.safeParse({ ...comment(), rowIndex: 3 });
  assert.equal(parsed.success, false, "the schema accepted a position");
});

test("⚠⚠ nothing hand-rolls §13.1's resolved rule — the helper carries the REASON", async () => {
  /**
   * `isResolved` had ZERO non-test callers while `root.resolvedAt !== null` was
   * written out at two of them (`view`-side in `conductor/actions.ts` and in
   * `CommentsPanel.tsx`). Both were correct — but only by accident of the
   * variable being named `root`.
   *
   * ⚠⚠ **What duplication cost here was the REASON, not the result.** The helper
   * says why: "a thread is resolved when its ROOT is, not when every reply is —
   * asking whether each reply is individually resolved would make a thread
   * flicker back open every time somebody added a line to it." An inline
   * expression carries none of that to the next author, who has a `Comment` in
   * hand and no way to know the difference matters.
   *
   * ⚠ `comment.ts` is exempt: it is the one definition.
   */
  const { readFileSync, readdirSync, statSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  // ⚠ `fileURLToPath`, not `.pathname` — this repo's path contains a SPACE, and
  // `.pathname` percent-encodes it into a directory that does not exist.
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");

  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      const full = join(dir, e);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) files.push(full);
    }
  };
  walk(root);
  assert.ok(files.length > 100, `the walk found only ${files.length} files — it is not reading the tree`);

  const offenders = files.filter((f) => {
    if (f.endsWith(join("model", "comment.ts"))) return false;
    return /resolvedAt\s*!==\s*null/.test(readFileSync(f, "utf8"));
  });
  assert.deepEqual(
    offenders.map((f) => f.slice(root.length + 1)),
    [],
    "§13.1's resolved rule is hand-written again — call `isResolved` from model/comment.ts",
  );
});

test("mention autocomplete detects active @query, filters prefix-first, applies replacement, and collects sheet contacts", () => {
  assert.deepEqual(activeMentionQuery("@al", 3), { start: 0, end: 3, query: "al" });
  assert.deepEqual(activeMentionQuery("Ping @bob@ex about framing", 12), { start: 5, end: 12, query: "bob@ex" });
  assert.equal(activeMentionQuery("email@example.com", 10), null);
  assert.equal(activeMentionQuery("Hi @ann later", 12), null);

  assert.deepEqual(
    filterMentionCandidates(["@carol", "bob@x", "@alice", "ALICE", "malik"], "al"),
    ["@alice", "@malik"],
  );

  const applied = applyMentionSuggestion("Check @al for roof", { start: 6, end: 9 }, "@alice");
  assert.equal(applied.text, "Check @alice for roof");
  assert.equal(applied.caret, 12);

  const atEnd = applyMentionSuggestion("Ping @al", { start: 5, end: 8 }, "alice@x");
  assert.equal(atEnd.text, "Ping @alice@x ");
  assert.equal(atEnd.caret, 14);

  const collected = collectSheetContactTokens(
    {
      columns: [
        { id: "c1", type: "text", name: "Task Name" },
        { id: "c2", type: "contact", name: "Lead" },
        { id: "c3", type: "text", name: "Owner" },
      ],
      rows: [
        { cells: { c1: "Excavation", c2: "alice@example.com, @bob", c3: "me@x" } },
        { cells: { c1: "Footing", c2: "Bob, Dana <dana@example.org>", c3: "carol" } },
      ],
    },
    "me@x",
  );
  assert.deepEqual(collected, ["@alice@example.com", "@bob", "@dana@example.org", "@carol"]);
});
