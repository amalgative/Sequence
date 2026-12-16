import { test } from "node:test";
import assert from "node:assert/strict";
import { enhanceIcsAsFeed, toWebcalUrl } from "./calendarFeed";

test("toWebcalUrl converts https:// and http:// URLs to webcal://", () => {
  assert.equal(toWebcalUrl("https://host.example/p/tok"), "webcal://host.example/p/tok");
  assert.equal(toWebcalUrl("http://localhost:3100/p/tok"), "webcal://localhost:3100/p/tok");
  assert.equal(toWebcalUrl("webcal://already.example/p/tok"), "webcal://already.example/p/tok");
});

test("enhanceIcsAsFeed injects METHOD:PUBLISH, X-WR-CALNAME, REFRESH-INTERVAL and X-PUBLISHED-TTL", () => {
  const sample = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Amalgative//Sequence//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    "UID:e1",
    "SUMMARY:Topping Out",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const out = enhanceIcsAsFeed(sample, { calendarName: "Tower A; Master, Plan", refreshHours: 4 });
  assert.match(out, /METHOD:PUBLISH/);
  assert.match(out, /X-WR-CALNAME:Tower A Master Plan/);
  assert.match(out, /REFRESH-INTERVAL;VALUE=DURATION:PT4H/);
  assert.match(out, /X-PUBLISHED-TTL:PT4H/);
});
