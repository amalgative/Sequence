/**
 * §6.6's media, as the model keeps it — the per-row list the detail and the map's side panel read.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { MediaSchema, mediaForRow } from "./milestoneMap";

const pic = (id: string, rowId: string) => MediaSchema.parse({ id, rowId, src: "data:image/png;base64,AAAA", width: 4, height: 3, bytes: 3 });

test("⚠ mediaForRow: that row's pictures, in the order attached — and no other row's", () => {
  const media = [pic("med_1", "row_a"), pic("med_2", "row_b"), pic("med_3", "row_a")];
  assert.deepEqual(mediaForRow(media, "row_a").map((m) => m.id), ["med_1", "med_3"]);
  assert.deepEqual(mediaForRow(undefined, "row_a"), []);
});
