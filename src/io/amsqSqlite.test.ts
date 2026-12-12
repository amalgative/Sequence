import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import initSqlJs from "sql.js";
import { isSqlite, readAmsqSqlite, writeAmsqSqlite } from "./amsqSqlite";

/**
 * THE BROWSER'S `.amsq` AGAINST THE DESKTOP'S.
 *
 * ⛔⛔ The owner's ruling (2026-09-23) is that the web writes THE SAME FILE as the desktop. "Same"
 * is only true if each side reads what the other wrote, so the evidence here is two fixtures:
 *   - `written-by-desktop.amsq`, made by Rust's `amsq_write` — read HERE;
 *   - `written-by-web.amsq`, made by `writeAmsqSqlite` — read by Rust (`amsq_parity_fixtures`
 *     in `src-tauri/src/commands/mod.rs`, which runs under `cargo test`, NOT `npm test`).
 * Both must read back as `amsq-parity-read.json`. The document in `amsq-parity-doc.json` is small
 * and deliberately awkward: a row with no `order`, a row whose cells are `null`, a sheet-level
 * comment (NULL row), a history entry with no id, ties on `at`, and non-ASCII text.
 *
 * ▶ Regenerate the web fixture with `AMSQ_REGENERATE_FIXTURE=1` and the desktop one with the
 *   same variable under `cargo test amsq_parity_fixtures`.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const fixture = (f: string) => join(HERE, "fixtures", f);
const DOC = readFileSync(fixture("amsq-parity-doc.json"), "utf8");
const EXPECTED = JSON.parse(readFileSync(fixture("amsq-parity-read.json"), "utf8"));
const SQL = await initSqlJs();

test("⛔ the web writes a file that reads back as the desktop reads it", () => {
  const bytes = writeAmsqSqlite(SQL, DOC);
  assert.ok(isSqlite(bytes), "the web did not write sqlite");
  assert.deepStrictEqual(JSON.parse(readAmsqSqlite(SQL, bytes)), EXPECTED);
  if (process.env.AMSQ_REGENERATE_FIXTURE === "1") writeFileSync(fixture("written-by-web.amsq"), bytes);
});

test("⛔⛔ the web READS A FILE THE DESKTOP WROTE — in WAL mode, as the desktop leaves it", () => {
  const bytes = new Uint8Array(readFileSync(fixture("written-by-desktop.amsq")));
  // ⚠ The desktop's file IS in WAL mode — asserted, because "a WAL file opens in the browser" is
  //   the claim this test carries, and a fixture regenerated in rollback mode would carry nothing.
  assert.deepEqual([bytes[18], bytes[19]], [2, 2], "the desktop fixture is not WAL");
  assert.deepStrictEqual(JSON.parse(readAmsqSqlite(SQL, bytes)), EXPECTED);
});

test("⚠ the committed web fixture still reads — so the Rust side is testing a real file", () => {
  const bytes = new Uint8Array(readFileSync(fixture("written-by-web.amsq")));
  assert.deepStrictEqual(JSON.parse(readAmsqSqlite(SQL, bytes)), EXPECTED);
});

test("⛔⛔ saving OVER a file keeps the history and comments the app no longer holds", () => {
  /*
   * The data-loss case `base` exists for: the app holds a bounded slice, the file holds the rest.
   * A save with the new entry alone must ADD it, not replace the log; an edited comment must
   * REPLACE its old version; a comment the app does not hold must survive.
   */
  const first = writeAmsqSqlite(SQL, DOC);
  const doc = JSON.parse(DOC);
  doc.history = [{ id: "h4", at: 400, rowId: "r3" }];
  doc.comments = [{ id: "k1", at: 50, rowId: "r1", body: "row thread — edited" }];
  const second = JSON.parse(readAmsqSqlite(SQL, writeAmsqSqlite(SQL, JSON.stringify(doc), first)));
  assert.deepEqual(second.history.map((h: { id: string }) => h.id), ["h4", "h3", "h2", "h1"]);
  assert.equal(second.historyTotal, 4);
  assert.deepEqual(
    second.comments.map((c: { id: string; body: string }) => `${c.id}:${c.body}`),
    ["k0:tombstoned", "k1:row thread — edited", "k2:sheet-level thread"],
  );
  // ⚠ The control: with NO base the same save holds only what the app sent.
  const fresh = JSON.parse(readAmsqSqlite(SQL, writeAmsqSqlite(SQL, JSON.stringify(doc))));
  assert.deepEqual(fresh.history.map((h: { id: string }) => h.id), ["h4"]);
});

test("⚠ rows and columns are REWRITTEN on each save — a deleted row does not come back", () => {
  const first = writeAmsqSqlite(SQL, DOC);
  const doc = JSON.parse(DOC);
  doc.sheet.rows = doc.sheet.rows.slice(0, 1);
  const read = JSON.parse(readAmsqSqlite(SQL, writeAmsqSqlite(SQL, JSON.stringify(doc), first)));
  assert.deepEqual(read.sheet.rows.map((r: { id: string }) => r.id), ["r1"]);
});

test("⚠ a file that is not a schedule is refused in words, not with a sqlite error", () => {
  const other = new SQL.Database();
  other.run("CREATE TABLE t (x)");
  assert.throws(() => readAmsqSqlite(SQL, other.export()), /not an Amalgative Sequence document/);
  assert.throws(() => readAmsqSqlite(SQL, new TextEncoder().encode('{"sheet":{}}')), /not an Amalgative Sequence document/);
  assert.equal(isSqlite(new TextEncoder().encode("{}")), false);
});
