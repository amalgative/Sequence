/**
 * General row file attachments (`spec.md` §13.2).
 *
 * Distinct from `sheet.media` (§6.6 pictures rendered on Gantt/Milestone Map) and
 * `sheet.documentLinks` (§10.3 URL/Record register links): an attachment holds
 * arbitrary files (PDFs, drawings, spreadsheets, specs, photos) bound to a row,
 * embedded up to `MAX_ATTACHMENT_BYTES` inline or offloaded via `blobRef` on
 * cloud-capable servers.
 */

import { z } from "zod";
import { idSchema } from "./ids";
import type { Media } from "./milestoneMap";

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const BlobRefSchema = z
  .object({
    url: z.string().min(1),
    sha256: z.string().optional(),
    provider: z.string().optional(),
  })
  .strict();
export type BlobRef = z.infer<typeof BlobRefSchema>;

export const RowAttachmentSchema = z
  .object({
    id: idSchema("attachment"),
    rowId: z.string().min(1),
    name: z.string().min(1),
    mime: z.string().default("application/octet-stream"),
    bytes: z.number().int().nonnegative(),
    dataUrl: z.string().optional(),
    blobRef: BlobRefSchema.optional(),
    caption: z.string().default(""),
    addedAt: z.string().default(""),
    addedBy: z.string().default(""),
  })
  .strict();
export type RowAttachment = z.infer<typeof RowAttachmentSchema>;

export function attachmentsForRow(
  attachments: readonly RowAttachment[] | undefined,
  rowId: string,
): RowAttachment[] {
  return (attachments ?? []).filter((a) => a.rowId === rowId);
}

/** Total attachments on a row, counting general files plus §6.6 pictures. */
export function attachmentCountForRow(
  attachments: readonly RowAttachment[] | undefined,
  media: readonly Media[] | undefined,
  rowId: string,
): number {
  const fileCount = (attachments ?? []).filter((a) => a.rowId === rowId).length;
  const mediaCount = (media ?? []).filter((m) => m.rowId === rowId).length;
  return fileCount + mediaCount;
}

export function isImageAttachment(att: Pick<RowAttachment, "mime" | "name">): boolean {
  if (att.mime.toLowerCase().startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(att.name);
}

export function formatAttachmentBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Estimate raw payload byte length from a base64 or plain data URL. */
export function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return dataUrl.length;
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  if (/;base64$/i.test(header)) {
    const padding = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
    return Math.max(0, Math.floor((body.length * 3) / 4) - padding);
  }
  try {
    return new TextEncoder().encode(decodeURIComponent(body)).length;
  } catch {
    return body.length;
  }
}

/** Decode raw bytes from a `data:` URL (`;base64` or URL-encoded text), or null if malformed. */
export function decodeDataUrlBytes(dataUrl: string): Uint8Array | null {
  if (!dataUrl.startsWith("data:")) return null;
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return null;
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  if (/;base64$/i.test(header)) {
    try {
      if (typeof Buffer !== "undefined") {
        return new Uint8Array(Buffer.from(body, "base64"));
      }
      const bin = atob(body);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      return null;
    }
  }
  try {
    return new TextEncoder().encode(decodeURIComponent(body));
  } catch {
    return null;
  }
}

export function validateAttachmentSize(bytes: number): { ok: true } | { error: string } {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return { error: "Attachment byte count must be a non-negative number." };
  }
  if (bytes > MAX_ATTACHMENT_BYTES) {
    return {
      error: `Attachment is ${formatAttachmentBytes(bytes)}, above the ${formatAttachmentBytes(MAX_ATTACHMENT_BYTES)} limit.`,
    };
  }
  return { ok: true };
}
