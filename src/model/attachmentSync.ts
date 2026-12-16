/**
 * Row attachment wire sync model (pure, prepared for Server protocol `1.5.0`).
 *
 * `WIRE_SCHEMA_VERSION` in `src/model/wire.ts` stays at `"1.4.0"` until
 * `Amalgative Server` ships `1.5.0` attachment ops (`reconciliation/server-attachment-op.md`).
 *
 * Inline `dataUrl` payloads over the wire are bounded by
 * `MAX_WIRE_INLINE_ATTACHMENT_BYTES` (256 KiB); larger attachments must carry
 * a `blobRef` uploaded via the server's blob store.
 */

import { z } from "zod";
import {
  BlobRefSchema,
  estimateDataUrlBytes,
  RowAttachmentSchema,
  type RowAttachment,
} from "./attachment";

export const ATTACHMENT_WIRE_SCHEMA_VERSION = "1.0.0" as const;
export const MAX_WIRE_INLINE_ATTACHMENT_BYTES = 256 * 1024;

export const WireAttachmentSchema = RowAttachmentSchema.superRefine((att, ctx) => {
  if (!att.blobRef && !att.dataUrl) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Wire attachment must include either blobRef or inline dataUrl.",
    });
    return;
  }
  if (att.blobRef && att.dataUrl) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Blob-backed wire attachment must omit inline dataUrl.",
    });
    return;
  }
  if (att.dataUrl && estimateDataUrlBytes(att.dataUrl) > MAX_WIRE_INLINE_ATTACHMENT_BYTES) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Inline wire dataUrl exceeds ${MAX_WIRE_INLINE_ATTACHMENT_BYTES} bytes; upload via blobRef instead.`,
    });
  }
});
export type WireAttachment = z.infer<typeof WireAttachmentSchema>;

export const AttachmentOpSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("attachment.add"),
      rowId: z.string().min(1),
      attachment: WireAttachmentSchema,
      ts: z.number().int().nonnegative(),
      actor: z.string().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("attachment.remove"),
      rowId: z.string().min(1),
      attachmentId: z.string().min(1),
      ts: z.number().int().nonnegative(),
      actor: z.string().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("attachment.rename"),
      rowId: z.string().min(1),
      attachmentId: z.string().min(1),
      name: z.string().min(1),
      caption: z.string().optional(),
      ts: z.number().int().nonnegative(),
      actor: z.string().optional(),
    })
    .strict(),
]);
export type AttachmentOp = z.infer<typeof AttachmentOpSchema>;

/** Convert a local `RowAttachment` to a validated wire payload (stripping redundant `dataUrl` when `blobRef` is set). */
export function toWireAttachment(
  att: RowAttachment,
): { ok: true; wire: WireAttachment } | { ok: false; reason: string } {
  const candidate: RowAttachment = att.blobRef
    ? {
        id: att.id,
        rowId: att.rowId,
        name: att.name,
        mime: att.mime,
        bytes: att.bytes,
        blobRef: BlobRefSchema.parse(att.blobRef),
        caption: att.caption ?? "",
        addedAt: att.addedAt ?? "",
        addedBy: att.addedBy ?? "",
      }
    : {
        ...att,
        caption: att.caption ?? "",
        addedAt: att.addedAt ?? "",
        addedBy: att.addedBy ?? "",
      };

  const parsed = WireAttachmentSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, reason: parsed.error.issues[0]?.message ?? "Invalid wire attachment." };
  }
  return { ok: true, wire: parsed.data };
}

/** Convert a validated `WireAttachment` back to a local `RowAttachment`. */
export function fromWireAttachment(wire: WireAttachment): RowAttachment {
  return RowAttachmentSchema.parse(wire);
}

/** Diff a single row's attachments into `attachment.add`, `attachment.remove`, and `attachment.rename` ops. */
export function diffAttachments(
  rowId: string,
  prev: readonly RowAttachment[],
  next: readonly RowAttachment[],
  meta: { ts: number; actor?: string },
): { ops: AttachmentOp[]; skipped: Array<{ id: string; reason: string }> } {
  const prevRow = prev.filter((a) => a.rowId === rowId);
  const nextRow = next.filter((a) => a.rowId === rowId);
  const prevMap = new Map(prevRow.map((a) => [a.id, a]));
  const nextMap = new Map(nextRow.map((a) => [a.id, a]));

  const ops: AttachmentOp[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];

  for (const oldAtt of prevRow) {
    if (!nextMap.has(oldAtt.id)) {
      ops.push({
        kind: "attachment.remove",
        rowId,
        attachmentId: oldAtt.id,
        ts: meta.ts,
        ...(meta.actor !== undefined ? { actor: meta.actor } : {}),
      });
    }
  }

  for (const newAtt of nextRow) {
    const oldAtt = prevMap.get(newAtt.id);
    if (!oldAtt) {
      const wire = toWireAttachment(newAtt);
      if (!wire.ok) {
        skipped.push({ id: newAtt.id, reason: wire.reason });
        continue;
      }
      ops.push({
        kind: "attachment.add",
        rowId,
        attachment: wire.wire,
        ts: meta.ts,
        ...(meta.actor !== undefined ? { actor: meta.actor } : {}),
      });
      continue;
    }

    const blobChanged = JSON.stringify(oldAtt.blobRef ?? null) !== JSON.stringify(newAtt.blobRef ?? null);
    const contentChanged = oldAtt.bytes !== newAtt.bytes || oldAtt.mime !== newAtt.mime || oldAtt.dataUrl !== newAtt.dataUrl;
    if (blobChanged || contentChanged) {
      const wire = toWireAttachment(newAtt);
      if (!wire.ok) {
        skipped.push({ id: newAtt.id, reason: wire.reason });
        continue;
      }
      ops.push({
        kind: "attachment.add",
        rowId,
        attachment: wire.wire,
        ts: meta.ts,
        ...(meta.actor !== undefined ? { actor: meta.actor } : {}),
      });
    } else if (oldAtt.name !== newAtt.name || (oldAtt.caption ?? "") !== (newAtt.caption ?? "")) {
      ops.push({
        kind: "attachment.rename",
        rowId,
        attachmentId: newAtt.id,
        name: newAtt.name,
        caption: newAtt.caption ?? "",
        ts: meta.ts,
        ...(meta.actor !== undefined ? { actor: meta.actor } : {}),
      });
    }
  }

  return { ops, skipped };
}

/** Apply an `AttachmentOp` idempotently onto the full sheet attachments array. */
export function applyAttachmentChange(
  current: readonly RowAttachment[],
  op: AttachmentOp,
): RowAttachment[] {
  switch (op.kind) {
    case "attachment.add": {
      const incoming = fromWireAttachment(op.attachment);
      const idx = current.findIndex((a) => a.id === incoming.id);
      if (idx >= 0) {
        const copy = [...current];
        copy[idx] = incoming;
        return copy;
      }
      return [...current, incoming];
    }
    case "attachment.remove": {
      const next = current.filter((a) => !(a.id === op.attachmentId && a.rowId === op.rowId));
      return next.length === current.length ? [...current] : next;
    }
    case "attachment.rename": {
      let changed = false;
      const next = current.map((a) => {
        if (a.id !== op.attachmentId || a.rowId !== op.rowId) return a;
        if (a.name === op.name && (op.caption === undefined || a.caption === op.caption)) return a;
        changed = true;
        return {
          ...a,
          name: op.name,
          ...(op.caption !== undefined ? { caption: op.caption } : {}),
        };
      });
      return changed ? next : [...current];
    }
  }
}
