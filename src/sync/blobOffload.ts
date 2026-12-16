/**
 * Optional additive attachment blob offload client (Amalgative Cloud v0.2.5+
 * `capabilities.cloud.blobOffload`).
 *
 * Self-hosted Apache-2.0 servers omit `capabilities.cloud`, in which case every
 * attachment stays inline (`RowAttachment.dataUrl`). When `blobOffload` is
 * advertised, files above `maxInlineBytes` can be uploaded to the server's
 * `/blobs` endpoint and stored by `BlobRef` rather than bloating sheet JSON.
 */

import { BlobRefSchema, type BlobRef } from "../model/attachment";
import { httpOriginFrom, type Fetcher } from "./serverAdmin";
import type { ServerInfo } from "./serverInfo";

export const DEFAULT_INLINE_ATTACHMENT_BYTES = 512 * 1024;
const DEFAULT_BLOB_ENDPOINT = "/blobs";

export interface BlobOffloadConfig {
  readonly enabled: boolean;
  readonly maxInlineBytes: number;
  readonly endpoint: string;
  readonly provider?: string;
}

/**
 * Parse additive `capabilities.cloud.blobOffload` metadata from `GET /info`.
 * Returns `null` when absent or disabled so self-hosted servers always inline.
 */
export function parseBlobOffloadCapability(
  capabilities?: ServerInfo["capabilities"],
): BlobOffloadConfig | null {
  const cloud = capabilities?.cloud;
  if (!cloud || typeof cloud !== "object") return null;
  const raw = (cloud as Record<string, unknown>).blobOffload;
  if (raw === true) {
    return {
      enabled: true,
      maxInlineBytes: DEFAULT_INLINE_ATTACHMENT_BYTES,
      endpoint: DEFAULT_BLOB_ENDPOINT,
    };
  }
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.enabled !== true) return null;
  const maxInlineBytes =
    typeof obj.maxInlineBytes === "number" && Number.isFinite(obj.maxInlineBytes) && obj.maxInlineBytes >= 0
      ? obj.maxInlineBytes
      : DEFAULT_INLINE_ATTACHMENT_BYTES;
  const rawEndpoint = typeof obj.endpoint === "string" ? obj.endpoint.trim() : "";
  const endpoint =
    rawEndpoint.startsWith("/") && !rawEndpoint.startsWith("//") && !rawEndpoint.includes("..")
      ? rawEndpoint
      : DEFAULT_BLOB_ENDPOINT;
  const provider = typeof obj.provider === "string" && obj.provider.trim() ? obj.provider.trim() : undefined;
  return {
    enabled: true,
    maxInlineBytes,
    endpoint,
    ...(provider ? { provider } : {}),
  };
}

export function shouldOffloadAttachment(
  bytes: number,
  capabilities?: ServerInfo["capabilities"],
): boolean {
  const cfg = parseBlobOffloadCapability(capabilities);
  if (!cfg || !cfg.enabled) return false;
  return bytes > cfg.maxInlineBytes;
}

export async function uploadAttachmentBlob(opts: {
  serverUrl: string;
  token: string;
  bytes: Uint8Array;
  mime: string;
  filename: string;
  endpoint?: string;
  fetcher?: Fetcher;
}): Promise<{ ok: true; blobRef: BlobRef } | { error: string }> {
  const originRes = httpOriginFrom(opts.serverUrl);
  if ("error" in originRes) return originRes;
  if (!opts.token || !opts.token.trim()) {
    return { error: "Sign in before uploading attachment blobs." };
  }
  const endpoint = opts.endpoint ?? DEFAULT_BLOB_ENDPOINT;
  if (!endpoint.startsWith("/") || endpoint.startsWith("//") || endpoint.includes("..")) {
    return { error: `Invalid blob upload endpoint "${endpoint}".` };
  }
  const fetcher: Fetcher = opts.fetcher ?? ((url, init) => fetch(url, init));
  const url = `${originRes.origin}${endpoint}`;
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${opts.token}`,
        "content-type": opts.mime.trim() || "application/octet-stream",
        "x-filename": encodeURIComponent(opts.filename),
      },
      body: opts.bytes as unknown as BodyInit,
    });
  } catch (err) {
    return { error: `Blob upload failed: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (!response.ok) {
    return { error: `Blob upload failed with status ${response.status}.` };
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { error: "Blob upload returned invalid JSON." };
  }
  const rawBlob =
    payload && typeof payload === "object" && "blob" in payload
      ? (payload as { blob: unknown }).blob
      : payload;
  const parsed = BlobRefSchema.safeParse(rawBlob);
  if (!parsed.success) {
    return { error: "Blob upload response did not match expected blob reference format." };
  }
  return { ok: true, blobRef: parsed.data };
}
