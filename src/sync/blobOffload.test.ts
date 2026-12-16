import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_INLINE_ATTACHMENT_BYTES,
  parseBlobOffloadCapability,
  shouldOffloadAttachment,
  uploadAttachmentBlob,
} from "./blobOffload";

describe("blobOffload", () => {
  it("returns null and keeps attachments inline when cloud capabilities are absent or disabled", () => {
    assert.equal(parseBlobOffloadCapability(undefined), null);
    assert.equal(parseBlobOffloadCapability({}), null);
    assert.equal(parseBlobOffloadCapability({ cloud: { blobOffload: { enabled: false } } }), null);
    assert.equal(shouldOffloadAttachment(2 * 1024 * 1024, undefined), false);
    assert.equal(shouldOffloadAttachment(2 * 1024 * 1024, { cloud: { blobOffload: { enabled: false } } }), false);
  });

  it("reads boolean true or explicit cloud blobOffload thresholds", () => {
    const boolCfg = parseBlobOffloadCapability({ cloud: { blobOffload: true } });
    assert.deepEqual(boolCfg, {
      enabled: true,
      maxInlineBytes: DEFAULT_INLINE_ATTACHMENT_BYTES,
      endpoint: "/blobs",
    });
    assert.equal(shouldOffloadAttachment(DEFAULT_INLINE_ATTACHMENT_BYTES, { cloud: { blobOffload: true } }), false);
    assert.equal(shouldOffloadAttachment(DEFAULT_INLINE_ATTACHMENT_BYTES + 1, { cloud: { blobOffload: true } }), true);

    const customCfg = parseBlobOffloadCapability({
      cloud: {
        blobOffload: { enabled: true, maxInlineBytes: 1024, endpoint: "/api/blobs", provider: "r2" },
      },
    });
    assert.deepEqual(customCfg, {
      enabled: true,
      maxInlineBytes: 1024,
      endpoint: "/api/blobs",
      provider: "r2",
    });
    assert.equal(
      shouldOffloadAttachment(2048, { cloud: { blobOffload: { enabled: true, maxInlineBytes: 1024 } } }),
      true,
    );
  });

  it("posts binary attachment with Bearer token and validates returned BlobRef", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;
    const res = await uploadAttachmentBlob({
      serverUrl: "wss://sync.example.com/room/r1",
      token: "ams_test_secret",
      bytes: new Uint8Array([1, 2, 3, 4]),
      mime: "application/pdf",
      filename: "site plan.pdf",
      fetcher: async (url, init) => {
        capturedUrl = url;
        capturedInit = init;
        return new Response(
          JSON.stringify({ url: "https://cdn.example.com/blobs/abc", sha256: "deadbeef", provider: "s3" }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      },
    });
    assert.equal(capturedUrl, "https://sync.example.com/blobs");
    const headers = capturedInit?.headers as Record<string, string>;
    assert.equal(headers.authorization, "Bearer ams_test_secret");
    assert.equal(headers["content-type"], "application/pdf");
    assert.equal(headers["x-filename"], "site%20plan.pdf");
    assert.equal("ok" in res && res.ok, true);
    if ("blobRef" in res) {
      assert.deepEqual(res.blobRef, {
        url: "https://cdn.example.com/blobs/abc",
        sha256: "deadbeef",
        provider: "s3",
      });
    }
  });

  it("refuses missing token, invalid server URL, and non-2xx responses without throwing", async () => {
    const badUrl = await uploadAttachmentBlob({
      serverUrl: "not-a-url",
      token: "ams_tok",
      bytes: new Uint8Array([1]),
      mime: "text/plain",
      filename: "a.txt",
    });
    assert.equal("error" in badUrl, true);

    const noToken = await uploadAttachmentBlob({
      serverUrl: "https://sync.example.com",
      token: "",
      bytes: new Uint8Array([1]),
      mime: "text/plain",
      filename: "a.txt",
    });
    assert.equal("error" in noToken, true);

    const badStatus = await uploadAttachmentBlob({
      serverUrl: "https://sync.example.com",
      token: "ams_tok",
      bytes: new Uint8Array([1]),
      mime: "text/plain",
      filename: "a.txt",
      fetcher: async () => new Response("nope", { status: 413 }),
    });
    assert.equal("error" in badStatus, true);
    if ("error" in badStatus) {
      assert.match(badStatus.error, /413/);
    }
  });
});
