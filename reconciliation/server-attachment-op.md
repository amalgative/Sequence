# Handoff: Amalgative Server `1.5.0` Additive Row Attachment Sync Op

## Status
- Sequence client wire protocol remains pinned at `WIRE_SCHEMA_VERSION = "1.4.0"` (`src/model/wire.ts`) for compatibility with published `amalgative/Server` `v0.2.x` (`1.4.0`).
- Client-side pure sync types, Zod schemas, 256 KiB inline guard, diffing, and idempotent reducer are implemented in `src/model/attachmentSync.ts` (`ATTACHMENT_WIRE_SCHEMA_VERSION = "1.0.0"`).

## Proposed Server `1.5.0` Sheet Ops
Add these additive discriminated ops to the Server Sequence `SheetOp` union (`packages/protocol/src/sheet.ts`) when bumping `productSchemaVersion` to `"1.5.0"`:

### Row Attachments (`src/model/attachmentSync.ts`)
1. `attachment.add`: `{ kind: "attachment.add", rowId: string, attachment: WireAttachment, ts: number, actor?: string }`
2. `attachment.remove`: `{ kind: "attachment.remove", rowId: string, attachmentId: string, ts: number, actor?: string }`
3. `attachment.rename`: `{ kind: "attachment.rename", rowId: string, attachmentId: string, name: string, caption?: string, ts: number, actor?: string }`

### Checklists & Network Canvas (`src/model/canvasSync.ts`, `src/sync/extendedSyncBridge.ts`)
4. `checklist.set`: `{ kind: "checklist.set", rowId: string, items: ChecklistItem[], ts: number, actor?: string }` (empty `items` clears the checklist for `rowId`)
5. `network.patch`: `{ kind: "network.patch", mode?, routing?, snapToGrid?, positions?, removedPositions?, flowEdges?, nodeColors?, ts: number, actor?: string }`

### Payload & Blob Rules
- **Inline ceiling:** `MAX_WIRE_INLINE_ATTACHMENT_BYTES = 256 * 1024` (256 KiB decoded payload estimate via `estimateDataUrlBytes`). Server should reject inline `attachment.add` payloads above this threshold.
- **Blob offload:** Attachments larger than 256 KiB upload through the Cloud `BlobStore` / `/blobs` endpoint first and synchronize with `blobRef: { url, sha256?, provider? }` and **no** inline `dataUrl`.
- **Permissions:** Enforce the same row write / sheet editor gate as cell and comment mutations (`not-sharer`, `canEditRow`, row deleted/locked checks).
- **Backward compatibility:** Only broadcast `attachment.*` ops (or bump `WIRE_SCHEMA_VERSION` to `"1.5.0"`) when the negotiated server `productSchemaVersion` supports `1.5.0`; `1.4.0` rooms keep row attachments local to `.amsq` snapshots and Cloud blob URLs.
