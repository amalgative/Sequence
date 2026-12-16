/**
 * SECRETS, and the one thing that must be true about them — `spec.md` §18.2, §18.3.
 *
 * ⚠⚠ **The claim is asserted in THREE docblocks and was tested by nothing.**
 * `secretsStore.ts` — *"Deliberately SEPARATE from the settings template so they are
 * never written into an exported/shared template file"*; `engine/settings/schema.ts`
 * — *"API keys are SECRETS and live separately, so they never travel in an exported
 * settings template or a profile"*; `model/shareDefaults.ts` — *"settings are
 * exported as a template and travel inside §18.3's shareable profiles, which is
 * exactly why join codes and API keys live in `state/secretsStore` instead"*.
 *
 * ⚠⚠ **Settings TRAVEL and that is the whole danger.** §18.2 exports a template and
 * §18.3's profiles are shareable, so a credential that reached either is a
 * credential in a file people pass around. The two this product actually holds are
 * **`collab.joinCode`** (a seat ticket for a room) and **`collab.adminToken`** (which
 * on a self-hosted server is the ONLY authentication there is — see
 * `sync/serverAdmin.ts`: *"the admin token is the only authentication there is"*).
 *
 * ⚠ **Found 2026-09-02 by the zero-mutant audit.** `secretsStore.ts` generates no
 * mutants — it is a store declaration with no comparison, arithmetic or `&&` — so no
 * mutation sweep can ever reach it, and it had no test file. Three prose assertions
 * of a security property, and nothing that would notice when one stopped being true.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSecretsStore } from "./secretsStore";
import { DEFAULT_SETTINGS, parseSettings } from "../engine/settings/schema";
import { WorkspaceSchema } from "../model/workspace";

/** The credential ids this product actually stores. */
const SECRET_IDS = ["collab.joinCode", "collab.adminToken", "collab.sessionToken"];

/** Field names that would be a credential if one ever appeared in a travelling object. */
const SECRET_SHAPED = /token|secret|password|passphrase|apikey|api_key|joincode|credential|private_?key/i;

/** Every dotted field path in a parsed object. */
function paths(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const p = prefix ? `${prefix}.${k}` : k;
    out.push(p);
    out.push(...paths(v, p));
  }
  return out;
}

test("⚠⚠ the scanner finds a planted credential and passes a clean object — the control", () => {
  // Without this, a scanner that matched nothing would report every object below as
  // clean and assert precisely nothing. Five ad-hoc instruments failed this way in
  // one session on 2026-09-01.
  const planted = paths({ collab: { serverUrl: "ws://x", adminToken: "leaked" } });
  assert.ok(planted.some((p) => SECRET_SHAPED.test(p)), `the scanner missed a planted token: ${planted.join(", ")}`);
  assert.equal(paths({ collab: { serverUrl: "ws://x", displayName: "Sam" } }).some((p) => SECRET_SHAPED.test(p)), false);
});

test("⚠⚠ the shipped settings carry NO field that could hold a credential", () => {
  // §18.2 exports these as a template. A credential-shaped field here is one a firm
  // would hand out with the template and never know it had.
  const found = paths(DEFAULT_SETTINGS).filter((p) => SECRET_SHAPED.test(p));
  assert.deepEqual(found, [], `settings gained a credential-shaped field: ${found.join(", ")}`);
});

test("⚠⚠ a settings file carrying the real credentials has them STRIPPED, not loaded", () => {
  // The file on disk is not trusted: an older build, a hand edit, or a template from
  // somebody else could carry these. Nothing in the schema is `.strict()`, so zod
  // strips unknown keys — which is what makes the guarantee hold on real data rather
  // than only on data we wrote.
  const loaded = parseSettings({
    collab: { serverUrl: "ws://host:1234", displayName: "Sam", joinCode: "SEAT-1234", adminToken: "adm-secret" },
    ai: { apiKey: "sk-leaked" },
  });
  const found = paths(loaded).filter((p) => SECRET_SHAPED.test(p));
  assert.deepEqual(found, [], `a credential survived into loaded settings: ${found.join(", ")}`);
  // …and the legitimate neighbours in the same section still loaded — the control,
  // without which a schema that dropped `collab` entirely would pass the line above.
  assert.equal(loaded.collab.serverUrl, "ws://host:1234");
  assert.equal(loaded.collab.displayName, "Sam");
});

test("⚠⚠ a §18.3 profile REFUSES a credential outright — it is `.strict()`", () => {
  // A profile is the other thing that travels. `WorkspaceSchema` is strict, so an
  // unknown key is rejected rather than stripped: a profile carrying a token does not
  // load at all instead of loading quietly without it. Dropping `.strict()` would
  // turn that refusal into a silent strip, which is a weaker guarantee for a file
  // that is explicitly meant to be shared.
  assert.throws(
    () => WorkspaceSchema.parse({ dock: {}, adminToken: "adm-secret" }),
    "a workspace profile accepted a credential-shaped key",
  );
  // The control: an ordinary profile still parses.
  assert.ok(WorkspaceSchema.parse({ dock: {} }));
});

test("⚠ setting one provider's key does not discard the others", () => {
  // `setKey` merges. Replacing instead would drop the admin token the moment somebody
  // set a join code — and on self-hosted the admin token is the only authentication
  // there is, so the failure is a person silently losing the ability to write while
  // the panel still shows them connected.
  const store = useSecretsStore.getState();
  store.setAll({});
  store.setKey(SECRET_IDS[0]!, "SEAT-1234");
  store.setKey(SECRET_IDS[1]!, "adm-secret");
  const keys = useSecretsStore.getState().apiKeys;
  assert.equal(keys[SECRET_IDS[0]!], "SEAT-1234", "the first credential was discarded by the second");
  assert.equal(keys[SECRET_IDS[1]!], "adm-secret");
  useSecretsStore.getState().setAll({});
});

test("⚠ `setAll` REPLACES, so signing out clears what was there", () => {
  // The counterpart to the merge above, and the reason both exist. If `setAll` merged
  // too, nothing could ever clear a credential.
  const store = useSecretsStore.getState();
  store.setAll({ "collab.adminToken": "adm-secret" });
  useSecretsStore.getState().setAll({});
  assert.deepEqual(useSecretsStore.getState().apiKeys, {}, "a credential survived being cleared");
});
