/**
 * Streamable HTTP transport for the Amalgative Sequence MCP server (`spec.md` §15.5).
 *
 * Exposes `POST /mcp` (stateless JSON-RPC responses via `StreamableHTTPServerTransport`) and
 * `GET /health` so remote or sandboxed MCP clients can invoke the same conductor tool surface that
 * stdio clients use, with the exact same `proposal` and `confirm` consent guards.
 *
 * Security: binding any non-loopback address without `AMSQ_MCP_TOKEN` is refused outright so an
 * unauthenticated MCP endpoint cannot be exposed on a LAN or public interface.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

/** Whether `host` refers solely to the local loopback interface. */
export function isLoopbackHost(host) {
  const normalized = String(host || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  return LOOPBACK_HOSTS.has(normalized);
}

/** Constant-time Bearer token check via SHA-256 digests (immune to length timing leaks). */
export function verifyBearerToken(authHeader, expectedToken) {
  if (!expectedToken) return true;
  if (typeof authHeader !== "string") return false;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return false;
  const a = createHash("sha256").update(match[1].trim()).digest();
  const b = createHash("sha256").update(expectedToken).digest();
  return timingSafeEqual(a, b);
}

function writeJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request body too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) {
        reject(Object.assign(new Error("Empty JSON request body."), { status: 400 }));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON request body."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

/** Start the HTTP MCP endpoint and return a close helper. */
export async function startMcpHttpServer({ host = "127.0.0.1", port, token = "", createMcpServer, status }) {
  if (!isLoopbackHost(host) && !token) {
    throw new Error(
      `Refusing to bind MCP HTTP server on non-loopback host "${host}" without AMSQ_MCP_TOKEN set.`,
    );
  }
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid AMSQ_MCP_HTTP_PORT: ${port}`);
  }

  const server = createServer(async (req, res) => {
    const path = (req.url || "/").split("?")[0];

    if (path === "/health") {
      if (req.method !== "GET") {
        writeJson(res, 405, { error: "Method not allowed." });
        return;
      }
      writeJson(res, 200, { ok: true, ...status() });
      return;
    }

    if (path === "/mcp") {
      if (req.method !== "POST") {
        writeJson(res, 405, { error: "Method not allowed. Use POST /mcp." });
        return;
      }
      if (!verifyBearerToken(req.headers.authorization, token)) {
        writeJson(res, 401, { error: "Unauthorized: valid Bearer token required." });
        return;
      }
      let parsedBody;
      try {
        parsedBody = await readJsonBody(req);
      } catch (err) {
        writeJson(res, err?.status || 400, { error: err instanceof Error ? err.message : String(err) });
        return;
      }
      // Accept plain `Content-Type: application/json` clients (e.g. Redline/Draft/Remote MCP)
      // alongside Streamable HTTP clients so `enableJsonResponse: true` never returns HTTP 406.
      const acceptHdr = String(req.headers.accept || "");
      if (!acceptHdr.includes("application/json") || !acceptHdr.includes("text/event-stream")) {
        req.headers.accept = "application/json, text/event-stream";
      }
      const mcp = createMcpServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => {
        void transport.close();
        void mcp.close();
      });
      try {
        await mcp.connect(transport);
        await transport.handleRequest(req, res, parsedBody);
      } catch (err) {
        if (!res.headersSent) {
          writeJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
      }
      return;
    }

    writeJson(res, 404, { error: "Not found." });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return {
    port: actualPort,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}
