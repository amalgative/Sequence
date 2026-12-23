/**
 * Cross-platform LAN discovery for Amalgative Server (`_amalgative._tcp.local`).
 *
 * Merges desktop pure-Rust mDNS results (injected via `desktopScan`) with fast
 * loopback `:8788` `GET /info` probes so both Tauri desktop and local web sessions
 * discover running Amalgative Servers without crashing or hanging offline.
 */

type Fetcher = typeof fetch;

export interface DiscoveredServer {
  readonly url: string;
  readonly name: string;
  readonly version?: string;
  readonly source: "mdns" | "probe";
  readonly pki?: boolean;
}

const DEFAULT_LOOPBACK_CANDIDATES = [
  "http://127.0.0.1:8788",
  "http://localhost:8788",
] as const;

function canonicalOrigin(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const path = u.pathname === "/" ? "" : u.pathname.replace(/\/+$/, "");
    return `${u.protocol}//${u.host}${path}`;
  } catch {
    return null;
  }
}

async function probeServerInfo(
  candidateUrl: string,
  fetcher: Fetcher,
  timeoutMs: number,
): Promise<DiscoveredServer | null> {
  const origin = canonicalOrigin(candidateUrl);
  if (!origin) return null;
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetcher(`${origin}/info`, {
      method: "GET",
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return null;
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "";
    const version = typeof body.version === "string" && body.version.trim() ? body.version.trim() : undefined;
    // Verify it looks like an Amalgative Server response rather than an unrelated HTTP service.
    const looksAmalgative =
      /amalgative/i.test(name) ||
      typeof body.rooms === "number" ||
      typeof body.connectUri === "string" ||
      (body.schemas !== null && typeof body.schemas === "object");
    if (!looksAmalgative) return null;
    return {
      url: origin,
      name: name || "Amalgative Server",
      ...(version ? { version } : {}),
      source: "probe",
      pki: Boolean((body.pkiRelay as { enabled?: unknown } | undefined)?.enabled),
    };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface DiscoverLanOptions {
  readonly timeoutMs?: number;
  readonly fetcher?: Fetcher;
  readonly desktopScan?: (timeoutMs?: number) => Promise<ReadonlyArray<{
    url: string;
    name: string;
    version?: string | null;
    pki?: boolean;
  }>>;
  readonly probeUrls?: readonly string[];
}

export async function discoverLanServers(options: DiscoverLanOptions = {}): Promise<DiscoveredServer[]> {
  const timeoutMs = Math.max(200, Math.min(4000, options.timeoutMs ?? 800));
  const fetcher = options.fetcher ?? fetch;
  const probeUrls = options.probeUrls ?? DEFAULT_LOOPBACK_CANDIDATES;

  const [mdnsList, probedList] = await Promise.all([
    options.desktopScan
      ? options.desktopScan(timeoutMs).catch(() => [])
      : Promise.resolve([]),
    Promise.all(probeUrls.map((u) => probeServerInfo(u, fetcher, timeoutMs))),
  ]);

  const byUrl = new Map<string, DiscoveredServer>();
  for (const item of mdnsList) {
    const url = canonicalOrigin(item.url);
    if (!url) continue;
    byUrl.set(url, {
      url,
      name: item.name?.trim() || "Amalgative Server",
      ...(item.version ? { version: item.version } : {}),
      source: "mdns",
      ...(item.pki !== undefined ? { pki: item.pki } : {}),
    });
  }
  for (const item of probedList) {
    if (!item || byUrl.has(item.url)) continue;
    // Prefer loopback 127.0.0.1 over duplicate localhost if both respond with the same name & version.
    if (
      item.url.includes("://localhost:") &&
      [...byUrl.values()].some(
        (existing) => existing.source === "probe" && existing.name === item.name && existing.version === item.version,
      )
    ) {
      continue;
    }
    byUrl.set(item.url, item);
  }

  return [...byUrl.values()].sort((a, b) => a.url.localeCompare(b.url));
}
