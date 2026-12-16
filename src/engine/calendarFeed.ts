/**
 * Subscribable calendar feed helpers — wraps exported iCalendar text with
 * refresh directives (`METHOD:PUBLISH`, `REFRESH-INTERVAL`, `X-PUBLISHED-TTL`)
 * and derives `webcal://` URLs from published HTTPS/HTTP links.
 */

export function toWebcalUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith("https://")) return `webcal://${trimmed.slice("https://".length)}`;
  if (trimmed.startsWith("http://")) return `webcal://${trimmed.slice("http://".length)}`;
  return trimmed;
}

export function enhanceIcsAsFeed(
  icsText: string,
  opts: { calendarName?: string; refreshHours?: number } = {},
): string {
  const name = (opts.calendarName || "Amalgative Sequence").replace(/[\r\n,;]+/g, " ").replace(/\s+/g, " ").trim();
  const hours = Math.max(1, Math.min(168, Math.round(opts.refreshHours ?? 1)));
  const duration = `PT${hours}H`;
  const lines = icsText.split(/\r?\n/);
  const out: string[] = [];
  let injected = false;
  for (const line of lines) {
    out.push(line);
    if (!injected && line.startsWith("CALSCALE:")) {
      if (!lines.some((l) => l.startsWith("METHOD:"))) out.push("METHOD:PUBLISH");
      if (!lines.some((l) => l.startsWith("X-WR-CALNAME:"))) out.push(`X-WR-CALNAME:${name}`);
      if (!lines.some((l) => l.startsWith("REFRESH-INTERVAL"))) out.push(`REFRESH-INTERVAL;VALUE=DURATION:${duration}`);
      if (!lines.some((l) => l.startsWith("X-PUBLISHED-TTL:"))) out.push(`X-PUBLISHED-TTL:${duration}`);
      injected = true;
    }
  }
  if (!injected) {
    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Amalgative//Sequence//EN",
      "METHOD:PUBLISH",
      `X-WR-CALNAME:${name}`,
      `REFRESH-INTERVAL;VALUE=DURATION:${duration}`,
      `X-PUBLISHED-TTL:${duration}`,
      ...lines.filter((l) => l !== "BEGIN:VCALENDAR"),
    ].join("\r\n");
  }
  return out.join("\r\n");
}
