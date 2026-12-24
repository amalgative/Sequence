import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQrInviteCardSvg, validateQrInviteUrl } from "./qrInviteCard";
import { buildClientHandoutHtml } from "./clientHandoutHtml";

test("buildQrInviteCardSvg produces valid standalone vector SVG for safe links", () => {
  const res = buildQrInviteCardSvg({
    url: "https://collab.example.com/open/resource?kind=sequence_room&id=rm_123",
    title: "Canal Branch Library",
    subtitle: "Scan to join room",
  });
  assert.ok("ok" in res && res.ok);
  assert.match(res.svg, /^<\?xml version="1\.0" encoding="UTF-8"\?><svg /);
  assert.match(res.svg, /Canal Branch Library/);
  assert.match(res.svg, /<path d="M/);
});

test("validateQrInviteUrl refuses credentials, passwords, and auth tokens", () => {
  for (const bad of [
    "https://user:pass@example.com/room",
    "https://collab.example.com/room?password=123",
    "https://collab.example.com/room?token=abc",
    "https://collab.example.com/room?code=ams_secret123",
    "https://collab.example.com/room#token=xyz",
    "javascript:alert(1)",
  ]) {
    const res = validateQrInviteUrl(bad);
    assert.ok("error" in res, `expected refusal for ${bad}`);
  }
});

test("buildClientHandoutHtml embeds inline cover QR badge for safe URLs and omits unsafe ones", () => {
  const safe = buildClientHandoutHtml({
    title: "Canal Review",
    generatedDate: "2026-12-24",
    qrUrl: "https://example.com/open/resource?kind=sequence_room&id=rm_99",
  });
  assert.match(safe, /data-handout-qr/);
  assert.match(safe, /Scan to open live room/);

  const unsafe = buildClientHandoutHtml({
    title: "Canal Review",
    generatedDate: "2026-12-24",
    qrUrl: "https://example.com/room?password=secret",
  });
  assert.doesNotMatch(unsafe, /data-handout-qr/);
});
