/**
 * The HANDSHAKE constants, against the repo that OWNS them — `protocol.ts`'s header.
 *
 * ⚠⚠ **Both constants were asserted only against THEMSELVES.** `transport.test.ts`
 * reads `assert.equal(hello.protocol, PROTOCOL_VERSION)`, which proves the transport
 * FORWARDS the constant and says nothing whatever about its VALUE. Edit
 * `PROTOCOL_VERSION = 1` to `2` and the whole suite stays green while every server
 * rejects the handshake. Found on 2026-09-02 while aiming sweep fifteen: `protocol.ts`
 * generates **zero** mutants — it is all Zod declarations, with no comparison,
 * arithmetic or boolean operator for the sweep's operators to change — so the
 * instrument reports the directory swept having never measured this file at all.
 *
 * ⚠⚠ **`HANDSHAKE_SCHEMA_VERSION` is the dangerous one, and `protocol.ts` says so in
 * bold.** The server's `schemaCompatible()` compares it against the EDITOR's markup
 * schema version — a schema Sequence does not use and cannot see — and a mismatch is a
 * fatal `schema_mismatch` at the handshake. So **bumping the editor's markup major
 * locks every Sequence client out of the server**, having changed nothing Sequence
 * reads. That is precisely the drift no test here could notice.
 *
 * ⚠ **Read as TEXT, not imported**, exactly as the two `.drift.test.ts` files in
 * `model/` are: importing the servers repo's modules would mean resolving its
 * dependency tree out of this repo's `node_modules`.
 *
 * ⛔⛔ **THE REPO WAS NOT REACHABLE UNDER THE NAME THIS REPO CALLED IT.** Measured
 * 2026-09-02 through `siblingPath`: the GitHub name was plural, the name every docblock
 * here used was an older one, and the checkout on the machine this product is built on
 * was `~/Dev/Amalgative Server`, SINGULAR. A fold cannot turn *server* into *servers* —
 * that is a different word, not a different spelling — so this file carried a list of
 * three candidate names.
 *
 * ▶ **Since 2026-10-13 the sibling is named by its PUBLIC repository, `amalgative/Server`**,
 * and `siblingRepo.ts` drops the family prefix when it folds, so `Server` (what a plain
 * clone makes) and `Amalgative Server` (that machine's checkout) are one key. The list is
 * gone; a checkout under any other name is mapped in `sibling-repos.local.json`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { siblingPath } from "../model/siblingRepo";
import {
  CLIENT_PRODUCT,
  HANDSHAKE_SCHEMA_VERSION,
  PRODUCT_SCHEMA_VERSION,
  PROTOCOL_VERSION,
} from "./protocol";

/** The sibling's key — its public repository's name. See the header for why it is one. */
const REPOS = ["Server"];

/** The first candidate that exists, with every path tried kept for the skip message. */
function readServers(relative: string): { text: string; from: string } | { tried: string[] } {
  const tried: string[] = [];
  for (const repo of REPOS) {
    const path = siblingPath(`${repo}/${relative}`);
    tried.push(path);
    try {
      return { text: readFileSync(path, "utf8"), from: path };
    } catch {
      /* try the next name this repo goes by */
    }
  }
  return { tried };
}

/**
 * The right-hand side of an `export const NAME = …;`, as written.
 *
 * ⚠⚠ **Returns `null` rather than `undefined` when it matches nothing, and every
 * caller asserts on that BEFORE comparing.** A extractor that silently found nothing
 * would compare `undefined` with `undefined` and pass — the "your own script will be
 * wrong" class, which cost five ad-hoc instruments on 2026-09-01. The control is below.
 */
function exportedLiteral(source: string, name: string): string | null {
  const m = new RegExp(`^export const ${name}\\s*=\\s*(.+?);`, "m").exec(source);
  return m ? m[1]!.trim() : null;
}

const MESSAGES = "packages/protocol/src/messages.ts";
const MARKUP = "packages/protocol/src/markup.ts";
const SHEET = "packages/protocol/src/sheet.ts";

test("⚠⚠ the extractor finds a value it should and refuses one it should not — the control", () => {
  // Without this, a regex that matched nothing would make every assertion below
  // compare null against null and pass while comparing NOTHING.
  const sample = 'export const PROTOCOL_VERSION = 1;\nexport const S = "1.0.0";\n';
  assert.equal(exportedLiteral(sample, "PROTOCOL_VERSION"), "1");
  assert.equal(exportedLiteral(sample, "S"), '"1.0.0"');
  assert.equal(exportedLiteral(sample, "NotDeclaredAnywhere"), null);
});

test("⚠⚠ PROTOCOL_VERSION is the servers repo's PROTOCOL_VERSION, not merely its own", (t) => {
  const read = readServers(MESSAGES);
  if ("tried" in read) return t.skip(`servers checkout not present; looked in ${read.tried.join(", ")}`);
  const theirs = exportedLiteral(read.text, "PROTOCOL_VERSION");
  assert.notEqual(theirs, null, `no 'export const PROTOCOL_VERSION' in ${read.from} — this gate has stopped comparing anything`);
  assert.equal(
    String(PROTOCOL_VERSION),
    theirs,
    "the envelope version this client sends is not the one the server speaks. This file MIRRORS the servers repo (see `protocol.ts`'s header): the change belongs there first and arrives here afterwards.",
  );
});

test("⚠⚠ HANDSHAKE_SCHEMA_VERSION tracks the EDITOR's markup schema — the version gate that locks clients out", (t) => {
  const read = readServers(MARKUP);
  if ("tried" in read) return t.skip(`servers checkout not present; looked in ${read.tried.join(", ")}`);
  const theirs = exportedLiteral(read.text, "SCHEMA_VERSION");
  assert.notEqual(theirs, null, `no 'export const SCHEMA_VERSION' in ${read.from} — this gate has stopped comparing anything`);
  assert.equal(
    JSON.stringify(HANDSHAKE_SCHEMA_VERSION),
    theirs,
    "the server compares this against `markup.ts`'s SCHEMA_VERSION and a mismatch is a FATAL `schema_mismatch` at the handshake — so every Sequence client is now locked out of every server, having changed nothing Sequence uses. ⚠ Sequence does not read a markup: this constant exists solely to pass that gate, and `protocol.ts` records the fix (a per-product schema version) as [OPEN] in the servers repo.",
  );
});

test("CLIENT_PRODUCT and PRODUCT_SCHEMA_VERSION match Server packages/protocol sheet schema", (t) => {
  const msgRead = readServers(MESSAGES);
  const sheetRead = readServers(SHEET);
  if ("tried" in msgRead) return t.skip(`servers checkout not present; looked in ${msgRead.tried.join(", ")}`);
  if ("tried" in sheetRead) return t.skip(`servers checkout not present; looked in ${sheetRead.tried.join(", ")}`);

  assert.match(msgRead.text, /"sequence"/, `expected ClientProductSchema in ${msgRead.from} to include "${CLIENT_PRODUCT}"`);
  const sheetSchema = exportedLiteral(sheetRead.text, "SHEET_SCHEMA_VERSION");
  assert.notEqual(sheetSchema, null, `no 'export const SHEET_SCHEMA_VERSION' in ${sheetRead.from}`);
  assert.equal(JSON.stringify(PRODUCT_SCHEMA_VERSION), sheetSchema);
});
