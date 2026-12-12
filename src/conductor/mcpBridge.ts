// FORKED from Redline (src/engine/conductor/mcpBridge.ts) on 2026-07-27.
// Domain-free by construction — plan.md A12's test finds no product noun in it.
// Sequence extends rather than rewrites; divergence is listed in ../../../SHARED_UI.md.

import { conductor } from "./conductor";

/**
 * MCP bridge (app side). Connects OUT to the standalone MCP server process (see
 * `mcp-server/`) as a WebSocket client — a webview can't host a server, but it
 * can dial one. On connect it publishes the conductor's tool manifest; then it
 * answers `dispatch` requests by running the SAME schema-validated actions the
 * GUI uses. The MCP server relays those tools to any AI client over stdio.
 *
 * Wire protocol (JSON per message):
 *   app → server (on open):  { t: "manifest", tools: ActionTool[] }
 *   server → app:            { t: "dispatch", id: string, name: string, params?: unknown }
 *   app → server:            { t: "result", id, ...DispatchResult }
 *
 * Opt-in (settings.ai.mcpBridge) and local-only. Reconnects with backoff while
 * enabled; a single active socket at a time.
 */

let socket: WebSocket | null = null;
let currentUrl: string | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let backoffMs = 1000;

function scheduleReconnect(url: string): void {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => connect(url), backoffMs);
  backoffMs = Math.min(backoffMs * 2, 15000); // cap at 15s
}

function connect(url: string): void {
  if (currentUrl !== url) return; // stopped or retargeted while waiting
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    scheduleReconnect(url);
    return;
  }
  socket = ws;

  ws.onopen = () => {
    backoffMs = 1000;
    ws.send(JSON.stringify({ t: "manifest", tools: conductor.manifest() }));
  };

  ws.onmessage = async (ev) => {
    let msg: { t?: string; id?: string; name?: string; params?: unknown };
    try {
      msg = JSON.parse(typeof ev.data === "string" ? ev.data : "");
    } catch {
      return;
    }
    if (msg.t !== "dispatch" || typeof msg.id !== "string" || typeof msg.name !== "string") return;
    const result = await conductor.dispatch(msg.name, msg.params);
    if (socket === ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ t: "result", id: msg.id, ...result }));
    }
  };

  ws.onclose = () => {
    if (socket === ws) socket = null;
    if (currentUrl === url) scheduleReconnect(url); // still enabled → retry
  };

  ws.onerror = () => ws.close();
}

/** Start (or retarget) the bridge to `url`. Idempotent for the same url. */
export function startMcpBridge(url: string): void {
  if (currentUrl === url && socket) return;
  stopMcpBridge();
  currentUrl = url;
  backoffMs = 1000;
  connect(url);
}

/** Stop the bridge and cancel any pending reconnect. */
export function stopMcpBridge(): void {
  currentUrl = null;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = undefined;
  if (socket) {
    socket.onclose = null;
    socket.close();
    socket = null;
  }
}

/** Whether the bridge currently has an open socket (for status UI). */
export function isMcpBridgeConnected(): boolean {
  return socket != null && socket.readyState === WebSocket.OPEN;
}
