/**
 * Client-side live row attachment sync bridge and offline coalescing outbox.
 *
 * Purely in `sync/` importing only from `model/` (`architecture.test.ts`).
 * `WIRE_SCHEMA_VERSION` in `src/model/wire.ts` stays at `"1.4.0"`; live attachment
 * sync activates automatically once the connected server advertises
 * `capabilities.cloud.attachmentSync === true` or `productSchemaVersion >= 1.5.0`.
 */

import type { RowAttachment } from "../model/attachment";
import {
  applyAttachmentChange,
  diffAttachments,
  type AttachmentOp,
} from "../model/attachmentSync";

export interface ServerCapabilitiesInfo {
  readonly productSchemaVersion?: string;
  readonly capabilities?: {
    readonly cloud?: {
      readonly attachmentSync?: boolean;
    };
  };
}

function parseSemverTuple(raw: string | undefined): [number, number, number] | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
}

/** True when the connected Amalgative Server supports live attachment ops. */
export function serverSupportsAttachmentSync(info: ServerCapabilitiesInfo | null | undefined): boolean {
  if (!info) return false;
  if (info.capabilities?.cloud?.attachmentSync === true) return true;
  const ver = parseSemverTuple(info.productSchemaVersion);
  if (!ver) return false;
  return ver[0] > 1 || (ver[0] === 1 && ver[1] >= 5);
}

function opTargetKey(op: AttachmentOp): string {
  const id = op.kind === "attachment.add" ? op.attachment.id : op.attachmentId;
  return `${op.rowId}::${id}`;
}

/**
 * FIFO coalescing outbox for `AttachmentOp` mutations while offline or waiting
 * for attachment sync capability negotiation.
 */
export class AttachmentOutbox {
  private readonly pending = new Map<string, AttachmentOp>();

  get size(): number {
    return this.pending.size;
  }

  peek(): AttachmentOp[] {
    return [...this.pending.values()];
  }

  clear(): void {
    this.pending.clear();
  }

  drain(): AttachmentOp[] {
    const out = this.peek();
    this.pending.clear();
    return out;
  }

  enqueue(ops: readonly AttachmentOp[]): void {
    for (const op of ops) {
      const key = opTargetKey(op);
      const prev = this.pending.get(key);
      if (!prev) {
        this.pending.set(key, op);
        continue;
      }
      if (prev.kind === "attachment.add" && op.kind === "attachment.rename") {
        this.pending.set(key, {
          ...prev,
          ts: op.ts,
          ...(op.actor !== undefined ? { actor: op.actor } : {}),
          attachment: {
            ...prev.attachment,
            name: op.name,
            ...(op.caption !== undefined ? { caption: op.caption } : {}),
          },
        });
      } else if (prev.kind === "attachment.add" && op.kind === "attachment.remove") {
        this.pending.delete(key);
      } else if (op.kind === "attachment.remove") {
        this.pending.set(key, op);
      } else if (prev.kind === "attachment.rename" && op.kind === "attachment.rename") {
        this.pending.set(key, op);
      } else if (op.kind === "attachment.add") {
        this.pending.set(key, op);
      }
    }
  }
}

export interface AttachmentSyncBridgeOptions {
  readonly clientId: string;
  readonly actor?: string;
  readonly now?: () => number;
  readonly isOnline?: () => boolean;
  readonly serverInfo?: ServerCapabilitiesInfo | null;
  readonly sendOps: (ops: readonly AttachmentOp[]) => Promise<void> | void;
}

export interface AttachmentSyncBridge {
  readonly outbox: AttachmentOutbox;
  setServerInfo(info: ServerCapabilitiesInfo | null): void;
  isSupported(): boolean;
  syncRowChange(
    rowId: string,
    prev: readonly RowAttachment[],
    next: readonly RowAttachment[],
  ): Promise<{ sent: number; queued: number; skipped: Array<{ id: string; reason: string }> }>;
  flush(): Promise<number>;
  applyRemoteOps(
    current: readonly RowAttachment[],
    ops: readonly AttachmentOp[],
    fromClientId?: string,
  ): RowAttachment[];
}

export function createAttachmentSyncBridge(opts: AttachmentSyncBridgeOptions): AttachmentSyncBridge {
  const outbox = new AttachmentOutbox();
  let serverInfo = opts.serverInfo ?? null;
  const now = opts.now ?? (() => Date.now());
  const isOnline = opts.isOnline ?? (() => true);

  const isSupported = () => serverSupportsAttachmentSync(serverInfo);

  const flush = async (): Promise<number> => {
    if (!isOnline() || !isSupported() || outbox.size === 0) return 0;
    const ops = outbox.peek();
    try {
      await opts.sendOps(ops);
      outbox.clear();
      return ops.length;
    } catch {
      return 0;
    }
  };

  return {
    outbox,
    setServerInfo(info) {
      serverInfo = info;
    },
    isSupported,
    async syncRowChange(rowId, prev, next) {
      const { ops, skipped } = diffAttachments(rowId, prev, next, {
        ts: now(),
        ...(opts.actor !== undefined ? { actor: opts.actor } : {}),
      });
      if (ops.length === 0) {
        return { sent: 0, queued: outbox.size, skipped };
      }
      if (!isOnline() || !isSupported()) {
        outbox.enqueue(ops);
        return { sent: 0, queued: outbox.size, skipped };
      }
      const combined = [...outbox.peek(), ...ops];
      const coalescer = new AttachmentOutbox();
      coalescer.enqueue(combined);
      const toSend = coalescer.drain();
      try {
        await opts.sendOps(toSend);
        outbox.clear();
        return { sent: toSend.length, queued: 0, skipped };
      } catch {
        outbox.enqueue(ops);
        return { sent: 0, queued: outbox.size, skipped };
      }
    },
    flush,
    applyRemoteOps(current, ops, fromClientId) {
      if (fromClientId && fromClientId === opts.clientId) return [...current];
      let next = [...current];
      for (const op of ops) {
        next = applyAttachmentChange(next, op);
      }
      return next;
    },
  };
}
