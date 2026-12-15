# Amalgative Sequence — MCP server

<!-- FORKED from Redline (mcp-server/README.md) on 2026-07-28. -->

Exposes Sequence's **conductor** (see `../src/conductor/`) as MCP tools, so an AI
client can inspect and drive a running Amalgative Sequence through the same
schema-validated actions the GUI uses — `plan.md` A13, and invariant 9's reason
for existing: *nothing is reachable only by clicking*.

## Architecture

```
AI client  ──stdio(MCP)──►  mcp-server (this)  ◄──WebSocket──  Amalgative Sequence
                             tools/list ← manifest published by the app
                             tools/call → dispatched to the app's conductor
```

Sequence's webview can't host a server, so it **connects out** to this process as a
WebSocket client, publishes its tool manifest, and answers dispatch requests.
This process is both a WebSocket server (for the app) and an MCP stdio server
(for the AI client).

## Run

```sh
cd mcp-server
npm install
node server.mjs        # stdio MCP + ws://127.0.0.1:8787 (AMSQ_MCP_PORT to change)
```

For Streamable HTTP clients (`POST /mcp`, `GET /health`):

```sh
AMSQ_MCP_HTTP_PORT=8788 AMSQ_MCP_TOKEN="replace-with-random-secret" AMSQ_MCP_NO_STDIO=1 node server.mjs
```

Environment variables:

- `AMSQ_MCP_PORT`: WebSocket bridge port (default `8787`) — must match **Settings ▸ AI ▸ MCP bridge**.
- `AMSQ_MCP_HTTP_PORT`: optional HTTP port enabling Streamable HTTP (`POST /mcp`, `GET /health`).
- `AMSQ_MCP_HTTP_HOST`: bind address for HTTP (default `127.0.0.1`). Binding a non-loopback host **without `AMSQ_MCP_TOKEN` is refused**.
- `AMSQ_MCP_TOKEN`: shared secret required as `Authorization: Bearer <token>` on `POST /mcp` when set.
- `AMSQ_MCP_NO_STDIO`: set to `"1"` to disable the stdio transport (for HTTP-only runs).

Then in Sequence: **Settings ▸ AI ▸ MCP bridge** → enable, URL
`ws://127.0.0.1:8787`. The server logs `Sequence connected — N tools` once it is up.

Point your MCP client at this server as a stdio MCP server:

```json
{
  "mcpServers": {
    "amalgative-sequence": {
      "command": "node",
      "args": ["/abs/path/to/Sequence/mcp-server/server.mjs"]
    }
  }
}
```

## Tools

Tool names are the conductor action ids with dots → underscores — `schedule_run`,
`view_linkMode`, `file_save`. Their input schemas come straight from the
conductor's Zod schemas, so the AI client sees exactly what the command palette
and the keymap see.

## ⚠ The guards are not advisory

`plan.md` §3.1 gives the registry three guard levels, and they are the whole
reason an agent surface is safe to have:

| Guard | Behaviour over MCP |
|---|---|
| **none** | Runs. Reads and single-row edits |
| **proposal** | Returns an accept/reject **diff and applies nothing** — levelling, scenario merge, progress-from-actuals (invariant 4) |
| **confirm** | Refuses without explicit human approval — transmittals, scheduled delivery, published links |

An agent may propose; only a person accepts. **An agent must never be able to
email forty subcontractors.**

⚠ And the one thing this local bridge does *not* do: `plan.md` invariant 6 says
permission is evaluated **server-side, per reader, per row, per column**. There
is no server yet (Phase 4), so this bridge runs with whatever rights the person
at the keyboard has. It is local-only and opt-in for exactly that reason. The
remote, permission-checked endpoint is ROADMAP 4.11 and `plan.md` D8, and it is
not this.

## Status

The **app-side bridge** (`../src/conductor/mcpBridge.ts`) connects, publishes the
manifest and answers dispatch — verified against this server on 2026-07-28: the
handshake and a real `tools/list` round trip.

⚠ The **stdio ↔ MCP client** half is standard `@modelcontextprotocol/sdk`
boilerplate and has **not** been exercised by a real MCP client here, and is not
in CI. Forked from a donor whose README says the same of itself.
