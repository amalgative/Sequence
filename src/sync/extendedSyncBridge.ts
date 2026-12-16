/**
 * Unified 1.5.0+ extended live sync bridge (attachments + checklists + Network Canvas).
 *
 * Strictly lives in `sync/`, importing only from `../model/*` and `./attachmentBridge`.
 * When connected to a 1.4.0 server or offline, edits coalesce cleanly in in-memory
 * outboxes without altering `WIRE_SCHEMA_VERSION` (`"1.4.0"`).
 */

import type { RowAttachment } from "../model/attachment";
import type { AttachmentOp } from "../model/attachmentSync";
import {
  applyChecklistOp,
  applyNetworkOp,
  diffChecklists,
  diffNetworkLayout,
  type CanvasExtendedOp,
  type ChecklistOp,
  type NetworkOp,
} from "../model/canvasSync";
import type { ChecklistItem } from "../model/checklist";
import type { NetworkCanvas } from "../model/networkCanvas";
import {
  AttachmentOutbox,
  serverSupportsAttachmentSync,
  type ServerCapabilitiesInfo,
} from "./attachmentBridge";
import { diffAttachments, applyAttachmentChange } from "../model/attachmentSync";

export type ExtendedWireOp = AttachmentOp | CanvasExtendedOp;

export interface ExtendedSheetSlice {
  readonly attachments?: readonly RowAttachment[];
  readonly checklists?: Readonly<Record<string, readonly ChecklistItem[]>>;
  readonly networkLayout?: NetworkCanvas;
}

/** Coalesces `NetworkOp` patches into a single merged delta while offline. */
function mergeNetworkOps(prev: NetworkOp | null, next: NetworkOp): NetworkOp {
  if (!prev) return next;
  const positions = { ...(prev.positions ?? {}), ...(next.positions ?? {}) };
  const removed = new Set(prev.removedPositions ?? []);
  for (const r of next.removedPositions ?? []) {
    removed.add(r);
    delete positions[r];
  }
  for (const p of Object.keys(next.positions ?? {})) {
    removed.delete(p);
  }
  const nodeColors = { ...(prev.nodeColors ?? {}), ...(next.nodeColors ?? {}) };
  return {
    kind: "network.patch",
    ...(next.mode !== undefined ? { mode: next.mode } : prev.mode !== undefined ? { mode: prev.mode } : {}),
    ...(next.routing !== undefined ? { routing: next.routing } : prev.routing !== undefined ? { routing: prev.routing } : {}),
    ...(next.snapToGrid !== undefined ? { snapToGrid: next.snapToGrid } : prev.snapToGrid !== undefined ? { snapToGrid: prev.snapToGrid } : {}),
    ...(Object.keys(positions).length > 0 ? { positions } : {}),
    ...(removed.size > 0 ? { removedPositions: [...removed] } : {}),
    ...(next.flowEdges !== undefined ? { flowEdges: next.flowEdges } : prev.flowEdges !== undefined ? { flowEdges: prev.flowEdges } : {}),
    ...(Object.keys(nodeColors).length > 0 ? { nodeColors } : {}),
    ts: next.ts,
    ...(next.actor !== undefined ? { actor: next.actor } : {}),
  };
}

export interface ExtendedSyncBridgeOptions {
  readonly clientId: string;
  readonly actor?: string;
  readonly now?: () => number;
  readonly isOnline?: () => boolean;
  readonly serverInfo?: ServerCapabilitiesInfo | null;
  readonly sendOps: (ops: readonly ExtendedWireOp[]) => Promise<void> | void;
}

export interface ExtendedSyncBridge {
  setServerInfo(info: ServerCapabilitiesInfo | null): void;
  isSupported(): boolean;
  pendingCount(): number;
  syncSliceDelta(prev: ExtendedSheetSlice, next: ExtendedSheetSlice): Promise<{ sent: number; queued: number }>;
  flush(): Promise<number>;
  applyRemoteOps(current: ExtendedSheetSlice, ops: readonly ExtendedWireOp[], fromClientId?: string): ExtendedSheetSlice;
}

export function createExtendedSyncBridge(opts: ExtendedSyncBridgeOptions): ExtendedSyncBridge {
  const attOutbox = new AttachmentOutbox();
  const checklistOutbox = new Map<string, ChecklistOp>();
  let networkOutbox: NetworkOp | null = null;
  let serverInfo = opts.serverInfo ?? null;
  const now = opts.now ?? (() => Date.now());
  const isOnline = opts.isOnline ?? (() => true);

  const isSupported = () => serverSupportsAttachmentSync(serverInfo);

  const pendingCount = () =>
    attOutbox.size + checklistOutbox.size + (networkOutbox ? 1 : 0);

  const snapshotQueuedOps = (): ExtendedWireOp[] => [
    ...attOutbox.peek(),
    ...checklistOutbox.values(),
    ...(networkOutbox ? [networkOutbox] : []),
  ];

  const clearOutboxes = () => {
    attOutbox.clear();
    checklistOutbox.clear();
    networkOutbox = null;
  };

  const enqueueOps = (attOps: AttachmentOp[], chkOps: ChecklistOp[], netOp: NetworkOp | null) => {
    attOutbox.enqueue(attOps);
    for (const op of chkOps) checklistOutbox.set(op.rowId, op);
    if (netOp) networkOutbox = mergeNetworkOps(networkOutbox, netOp);
  };

  const flush = async (): Promise<number> => {
    if (!isOnline() || !isSupported() || pendingCount() === 0) return 0;
    const ops = snapshotQueuedOps();
    try {
      await opts.sendOps(ops);
      clearOutboxes();
      return ops.length;
    } catch {
      return 0;
    }
  };

  return {
    setServerInfo(info) {
      serverInfo = info;
    },
    isSupported,
    pendingCount,
    async syncSliceDelta(prev, next) {
      const ts = now();
      const meta = { ts, ...(opts.actor !== undefined ? { actor: opts.actor } : {}) };

      const prevAtt = prev.attachments ?? [];
      const nextAtt = next.attachments ?? [];
      const rowIds = new Set<string>([
        ...prevAtt.map((a) => a.rowId),
        ...nextAtt.map((a) => a.rowId),
      ]);
      const attOps: AttachmentOp[] = [];
      for (const rowId of rowIds) {
        attOps.push(...diffAttachments(rowId, prevAtt, nextAtt, meta).ops);
      }

      const chkOps = diffChecklists(prev.checklists, next.checklists, meta);
      const netOp = diffNetworkLayout(prev.networkLayout, next.networkLayout, meta);

      if (attOps.length === 0 && chkOps.length === 0 && !netOp) {
        return { sent: 0, queued: pendingCount() };
      }

      enqueueOps(attOps, chkOps, netOp);
      if (!isOnline() || !isSupported()) {
        return { sent: 0, queued: pendingCount() };
      }
      const sent = await flush();
      return { sent, queued: pendingCount() };
    },
    flush,
    applyRemoteOps(current, ops, fromClientId) {
      if (fromClientId && fromClientId === opts.clientId) return current;
      let attachments = current.attachments ? [...current.attachments] : [];
      let checklists: Record<string, ChecklistItem[]> | undefined = current.checklists
        ? Object.fromEntries(
            Object.entries(current.checklists).map(([k, v]) => [k, v.map((i) => ({ ...i }))]),
          )
        : undefined;
      let networkLayout = current.networkLayout;

      for (const op of ops) {
        if (op.kind === "attachment.add" || op.kind === "attachment.remove" || op.kind === "attachment.rename") {
          attachments = applyAttachmentChange(attachments, op);
        } else if (op.kind === "checklist.set") {
          checklists = applyChecklistOp(checklists, op);
        } else if (op.kind === "network.patch") {
          networkLayout = applyNetworkOp(networkLayout, op);
        }
      }

      return {
        ...(attachments.length > 0 ? { attachments } : {}),
        ...(checklists ? { checklists } : {}),
        ...(networkLayout ? { networkLayout } : {}),
      };
    },
  };
}
