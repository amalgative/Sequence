# Hosting Sequence — design for the Server repo

> **What this is.** The server-side work required to host Sequence, written from
> the client's side. `spec.md` §16.4 fixes what a *user* is promised;
> `plan.md` A4/A5/A6/A8 fix how the client behaves. This file is the bridge.
>
> **Why it lives here.** The changes belong in the Server repo, which
> is currently mid-branch on `docs/integrations-design` with uncommitted work.
> Per the workspace rule, cross-repo work never lands in one commit — this is the
> design; the implementation gets its own commits in that repo, with its own
> build gate (`npm test` + `npm run typecheck`). Move or copy this file there
> when that branch lands.

---

## 1. What already exists

Accurate as of this writing, from that repo's README:

```
packages/
  protocol     versioned wire schema + vendored markup model
  sync-core    transport-agnostic LWW room engine (presence, op-log, reconnect delta)
  ws-host      the WebSocket binding shared by both server products
  licensing    ed25519 signed keys, entitlement gates, seat meter, tickets, Stripe stub
  storage      RoomStore: memory | sqlite (mirrors .amed) | cloud (Postgres+Redis+S3)
apps/
  self-hosted           ws(+wss) + sqlite + licence gate + room codes + members/roles + admin GUI
  cloud-control-plane   tenants/seats, tickets, quotas, billing, autoscale, operator console
  cloud-session-server  stateless room host: cloud storage + ticket auth + seat metering
```

**The important find:** `sync-core` is last-writer-wins keyed by entity id, with
Lamport timestamps (causal, clock-skew-proof) and author tie-break, and
tombstoned deletes. That is *exactly* the semantics `spec.md` §13.3 specifies for
Sequence — cell-level LWW, the loser told who overwrote them, deletes that a late
write cannot resurrect. The room engine does not need replacing. It needs
generalizing.

Equally important: `storage` already has both a sqlite adapter and a cloud
adapter behind one interface, and `apps/self-hosted` and `cloud-session-server`
are described as "the same room engine with different storage + auth adapters."
The two-deployment promise of `spec.md` §16.4 is therefore already architectural
rather than aspirational.

---

## 2. What Sequence needs

### 2.1 Generalize the room entity — S/M — ✅ **DONE 2026-07-29**

`sync-core` is keyed by markup `id`. A Sequence sheet is a room whose entities are
**rows**, and whose sub-entities are **cells**. The change is to make the entity
key and payload polymorphic rather than markup-shaped; the op-log, presence,
reconnect delta and tombstone logic are untouched.

Open: whether a cell is its own LWW entity or a field within a row entity.
Per-cell is what §13.3 promises (two people editing different columns of one row
must not conflict), so **per-cell**, with the row as the tombstone unit.

**Landed in the Server repo as an ADDITIVE surface** (`plan.md` D6):
`applySheetOps` / `sheetOpsSince` / `sheetSnapshot` / `setSheetGrant` sit beside
the markup methods rather than replacing them, and every existing signature is
unchanged — the editor's shipping collaboration was not on the diff, and its 67
tests stayed green untouched. The storage was already generalised
(`LwwCollection`), so this added two instances of it rather than an engine.

⚠ **Every method on that surface takes a `Grant`.** Invariant 6 is enforced by
the type system rather than by discipline: there is no way to read or write sheet
state without having answered "as whom?", and a member with no grant resolves to
`DENY_ALL`. §2.6's pure core is now wired.

⚠ **Rows and cells are two collections, not one.** `entityKey` gives a row its
bare id and a cell `rowId:columnId`, so a row id containing a colon would collide
with another row's cell — and `entityKey` may not change, because `CLAUDE.md`
requires it to stay byte-identical with Sequence's copy.

**The sheet presence now exists — 2026-07-29.** `spec.md` §13.3 states the
behaviour and `model/wire.ts` owns the shape (`SheetPresenceSchema`), so the
blocker on this repo is cleared. What the server vendors is
`{ sheetId, rowId | null, columnId | null, editing }` — an anchor, never a range,
sitting **beside** the wire's existing `Presence` rather than replacing its
`cursor` (D6's additive discipline; the editor's clients are on that field).

⚠ **Name and colour are NOT on it.** `Presence` already carries both for every
product. A member with two names is a member whose names can disagree.

**The narrowing itself landed the same day** — see §2.6, which turned out to have
**two** axes rather than one.

### 2.1a The HOST — ✅ **DONE 2026-07-29**, and it found a data-loss bug

Until this landed the sheet room was reachable only by calling `Room` directly:
`ws-host` routed `op` / `presence` / `ping` and had **no `sheetOp` client frame**.
Three additions, each its own wire frame:

- **`sheetOp`** (client → server). ⚠ **No grant on the wire** — the room evaluates
  the sender's grant from what the host issued at join, never from what the client
  says about itself.
- **`sheetRefused`** (server → **author only**). Invariant 8, and ⚠ never
  broadcast: "somebody was refused a cell" is information about a row the other
  members may not know exists.
- **`AuthResult.grant`** — the seam. ⚠ Resolving a grant means reading rows,
  columns and dynamic views, which is storage work each app does and `ws-host`
  cannot. Omitting it is `DENY_ALL`, not "no restrictions".

The `welcome` carries the **narrowed** sheet, the reconnect delta carries sheet
ops narrowed the same way (without it a client replays its markup gap, misses its
sheet gap, and believes itself caught up), and `sheetOp` shares the markup path's
token bucket so one client cannot spend twice the budget by alternating frames.

⚠ **A SHEET ROOM THAT WENT IDLE LOST EVERY ROW AND CELL**, found while wiring
this and fixed with it. Two faults compounding, with 116 tests green over both:
`applySheetOps` fired no dirty hook, so eviction skipped the save entirely; and
both save sites called `room.snapshot()` — the socket-safe **markup-only** one —
rather than `persistedSnapshot()`, whose entire reason for existing is storage.
The warning on that method guarded the socket direction; the direction it was FOR
went unwired. ⚠ **`RoomManager` had no test file at all**, which is most of why it
shipped. This is A16 read from the server's end: "the room is authoritative" is
worth nothing if the room's own store drops the programme.

~~⚠ **Still owed: neither shipping app issues a grant yet.**~~ **BOTH DO, as of
2026-07-30** (Server `1e32501`). Self-hosted resolves against the
one workspace it is (`AMED_WORKSPACE_ID` — a self-hosted server IS a firm); cloud
resolves against the tenant, from the identity the control plane authenticated and
signed into the ticket.

⚠ **The "column ids at join time" question dissolved rather than being answered.**
The server has never known a sheet's columns — a column is structure, the wire
carries only cell and row ops, and `Room` holds rows, cells and a host-declared
derived-column set. `Grant.editableColumns` became an `Allow`, so a member's grant
says `all` instead of enumerating a list nobody has.

⚠ **What a grant is WORTH still differs by deployment**, and the difference is not
subtle: on cloud the identity is signed by the control plane, and on self-hosted
`hello.identity` is a string the client declares, with only the room code and the
allowlist behind it. Self-hosted has no authentication to fix this with. Run
`AMED_ALLOWLIST_ONLY=1` to at least confine the choice to identities an admin listed.

~~⚠ **Cloud has no `PermissionStore` on a real node yet**~~ **DONE 2026-07-30**
(Server `cd71b92`): `CloudStore` implements `PermissionStore` over
the same Postgres, and the session server uses its own store rather than waiting to
be handed one. ⚠ **The workspace IS the tenant** on cloud. ~~⚠ **Still owed: the CONTROL PLANE's store is injected only**~~ **DONE**
(`@60e2f77`): the CP builds a `PgPermissionStore` from `DATABASE_URL`, so §2.8's fix
RUNS on a real deployment rather than merely existing. ⚠ **Set `DATABASE_URL` on the
control plane, to the same database as the session servers'** — unset, it falls back
to the role its (authenticated) caller asked for, which is documented behaviour but
leaves §2.8 only half-closed. ⚠ A missing `pg` driver is loud and not fatal: a
control plane that refused to boot over it would take the cloud down.

### 2.2 A second vendored schema — M

`packages/protocol` vendors the editor's `Markup` schema. Sequence adds a
`Sheet` / `Row` / `Cell` schema on identical discipline: validate only the shared
invariants, `.passthrough()` the type-specific parts, own `SCHEMA_VERSION`.

**This creates a second instance of the coupling documented in the workspace
`CLAUDE.md`.** The rule generalizes rather than duplicating: a change to
Sequence's invariant fields requires bumping its `SCHEMA_VERSION`. Add it to
`CLAUDE.md` when the schema lands.

### 2.3 Enforce "sync the inputs, never the outputs" — S — ✅ **DONE 2026-07-29**

`plan.md` A5: computed dates, float, criticality, rollups and formula results are
never transmitted as edits. **The protocol should have no field for them.** If
the wire cannot express a derived value, no client can accidentally replicate one
and no LWW fight over recalculated dates is possible. Enforce in the schema, not
in a code review.

**Landed 2026-07-29.** The room holds, per sheet, the set of column ids the
engine owns (`setDerivedColumns` / `derivedColumnsOf`), `applySheetOps` gates
every cell op on it, and `SheetState` carries the list so a client learns it from
the snapshot. An id list, not a type system — nothing about cell VALUES leaks
server-side (A15).

⚠ **The HOST declares it; no client sends it.** A wire op carrying the list would
have moved the check without moving the trust — a client that lied about which
columns are derived would be believed. Same seam as `setSheetGrant`: the host
knows the sheet, `sync-core` does not.

⚠ **"Not declared" and "declared none" are different states.** Absent refuses
every cell op (`columns-undeclared`); an empty set accepts them all. One
permissive default would make a host that forgot the call indistinguishable from
a sheet with no formulas, which is this section's original bug with a server-side
spelling. ⚠ **Consequence for the host:** it must declare before any cell op for
a sheet is accepted, including for a sheet created mid-session.

⚠ **Permission is answered before A5** — every `mayWrite` gate is about what this
reader may know, A5 is about what anybody may write, and answering "that column
is the engine's" about a row the reader cannot see would confirm the row exists.

⚠ **The declared ids in a snapshot are narrowed to the reader's columns.** The
field looks like configuration rather than data, which is what makes it easy to
serve whole — and a six-column dynamic view whose snapshot names twelve ids has
told its recipient that twelve columns exist.

⚠ **What this does NOT buy.** A5 is a convergence invariant, not a permission.
This closes the failure that happens — a client with a bug, an old version or a
forgotten check — for every client at once, and makes the refusal reportable
(invariant 8) so the bug is discoverable. It is **not** protection against a
client that lies: enforcing "only an Admin may change which columns are derived"
is a question the wire cannot ask, because Sequence's six roles arrive down-mapped
to four with `admin` and `editor` both as `editor`. Closing that needs a fifth
role or a structure capability on the wire and would touch `serverRole` on both
sides — a bigger decision than this gate, and **open**.


⚠⚠ **AMENDED 2026-07-30: the declaration comes from a WRITER CLIENT, not the host**
(Server `97ceabb`, decided 2026-07-30). The clause above gave it to the
host precisely so a client could not lie about it — and then **no host could make
it**: the server has never known a sheet's columns. A column is structure, the wire
carries cell and row ops, and `Room` holds neither. So the gate was refusing **every
cell op in production** while row ops went through, which is a worse failure than the
one the strictness bought.

The room now accepts a `sheetColumns` frame from a connection whose grant can WRITE
— the grant the HOST issued at join — and ignores it otherwise, silently, because a
refusal would tell a reader something about a sheet they may not be able to write and
there is nothing for them to act on.

⚠ **What this costs, stated rather than glossed:** A5 becomes "the server enforces
what an editor told it" rather than "the server enforces". A buggy or hostile editor
client can declare nothing and then write engine-owned cells. Sequence refuses those
client-side (`validateCellOp`) and its diff skips them, so this thins
defence-in-depth rather than removing the defence.

⚠ **It is not permission**, and that is what makes the reduction tolerable: nothing
here decides what a reader may SEE — that is the `Grant`, which no client can
influence. The worst a lie achieves is writing a value the recipient's own engine
recomputes away.

⚠⚠ **Fixing it exposed an older bug: a frame sent immediately after `hello` killed
the connection.** The hello branch is async and `joined` is only set at the end, so a
second frame in the same tick fell through to the bottom guard and got a FATAL "send
hello first". **The transport flushes queued ops the instant hello goes out, so every
reconnect carrying offline edits (A16's whole point) was racing this.** Messages are
handled one at a time now.
### 2.4 Server-side schedule validation — M

`plan.md` A4: clients run the engine for immediacy; the server re-runs it on
commit as the authority. Determinism (A3) means they agree by construction, so a
disagreement is a bug or a tampered client, and either way the server's answer
wins.

This requires the engine package to be consumable server-side. It is pure
isomorphic TS with no DOM and no clock, and the servers repo runs `.ts` directly
with no build step on Node ≥22 ESM — so this is a dependency, not a port.

### 2.5 `DocStore` — L

`plan.md` A8: document revisions and attachments are blobs, never room state.
A 40 MB drawing revision in a sync room is a category error.

- **Self-hosted:** filesystem, sqlite index. The firm's disk, the firm's backups.
- **Cloud:** S3 + Postgres index.
- **Revisions are immutable and append-only.** Superseding never deletes
  (`spec.md` §10.6); retention (§19) is the only thing that ever removes bytes.
- Content-addressed storage dedupes the very common case of the same drawing
  attached in several places.

This is the concrete shape of "self-host your documents."

### 2.6 Per-reader, per-row, per-column permission filtering — L, and the hard one

`plan.md` invariant 6 and `spec.md` §14.2. The editor's model is room membership
plus a role. Sequence needs **the server to evaluate, per reader, which rows and
which columns of a room they may see**, and to filter both the initial state and
every subsequent op.

This is the single largest new capability, and the most security-sensitive:
dynamic views are how a subcontractor sees their twelve rows and six columns of a
four-hundred-row programme. A client-side filter would be a UI convenience
wearing a permission's clothes.

Design consequence: presence must also be filtered — a reader must not learn that
rows exist by watching someone else's cursor move through them.

**Status 2026-07-28 — the PURE CORE landed** in the Server repo
(merged to `main`, `packages/protocol/src/sheetPermissions.ts`,
14 tests). It resolves a grant to allow-lists and filters cells, ops, presence
and writes, failing closed throughout: an op for an invisible cell is withheld
whole rather than blanked, ops and the snapshot go through one rule with a test
comparing them, and the row gate is checked before the column gate so a refusal
cannot confirm a row exists.

⚠ It is **vendored** from `src/model/permissions.ts` and carries its own
`PERMISSION_SCHEMA_VERSION` — Sequence's six roles arrive down-mapped to the
wire's four, and the server does not re-derive them.

**Status 2026-07-29 — WIRED into the room** (§2.1). The snapshot and the op
stream are narrowed by one function, with a test comparing the two, because a
snapshot and the ops after it filtered differently would let a reader assemble
from ops alone a row they were never sent. Fan-out is per member: `sheetOp` is
its own frame and each recipient's payload is narrowed by their own grant, so a
member whose narrowed list is empty is sent nothing at all.

⚠ **`persistedSnapshot()` is unfiltered and must never reach a socket** — it
exists for storage, under a name nobody would use for a `welcome` frame.
`snapshot()` remains the safe markup-only one. This is `plan.md` A16 read from
the server's end: a client's `.ammg` is a cache and may hold twelve of four
hundred rows, so the server hydrates only from its own store.

**Status 2026-07-29 — PRESENCE FILTERING LANDED, and specifying it found a
SECOND axis that had never been built.** §2.6 is now complete.

1. **The position axis.** `filterPresence` became `narrowSheetPresence` and now
   honours all three of §13.3's clauses rather than one: an invisible **row**
   takes the whole position including the column, an invisible **column** goes
   while the row stays, and ⚠ **whatever is withheld takes the `editing` mark with
   it** — "somebody is typing on this row, in no cell you can see" is the same
   disclosure by another route, and over a working day it maps the hidden columns
   as reliably as showing them.

2. ⚠ **The roster axis — it did not exist, and it is a promise the spec had
   already made.** §14.2: a dynamic-view recipient "never sees the sheet, the
   other rows, the hidden columns, **or each other**." Narrow every cursor
   perfectly and a subcontractor is still handed the name of every rival on the
   job. No cell filter can catch it — there is nothing in a name to narrow — and
   nobody has to decide to leak it, because the roster is the one payload that is
   about people rather than rows. `Grant` gains `seesRoster`, ⚠ **defaulting to
   false** like every other allow in that module, and `filterRoster` returns a
   lone entry rather than an empty one: a reader missing from their own roster
   reads as "disconnected", so `DENY_ALL` must degrade to "alone", which is true,
   rather than to "gone", which is not. ⚠ **Not derivable from `role`** — a
   `viewer` who is a *member* sees the team and a `viewer` holding a dynamic view
   must not, so the answer is how the grant was issued and only the issuer knows.

⚠ **One chokepoint, not a second method** (§5's first risk). A roster is emitted
three times — the joiner's own `welcome`, every later join, every move — so
`rosterFor()` narrows and both `join()` and `broadcastPresence()` go through it. A
`broadcastSheetPresence()` beside the existing one would have left the third site
to be remembered.

⚠ **A doc room is byte-for-byte unaffected, and the discriminator is why.** An
empty `sheetGrants` map means "not a sheet room" and the full roster is returned.
Keyed on anything else, `DENY_ALL` would have collapsed the editor's shipping
presence to one member — and the editor's own tests would not have caught it,
because they never set a grant, so they would have been the collapsed case rather
than the control. There is now an explicit control test for it.

⚠ **Two consequences for the host, which does not exist yet.** `setSheetGrant`
must be called **before** `join`, or the joiner's welcome carries a `DENY_ALL`
roster; and a membership-derived grant must pass `seesRoster: true` explicitly,
because the default is closed.

### 2.7 Unauthenticated, scoped surfaces — M, and the largest new attack surface

Three features in `spec.md` deliberately serve people with **no account**:

| Feature | § |
|---|---|
| Public forms | §10.2 |
| Update requests | §11.4 |
| Published read-only links | §14.3 |

The servers today assume a licensed user or a ticketed cloud session. These need
a scoped, expiring, single-purpose token that grants exactly one capability
against exactly one target and **never** grants room access. Rate-limited,
revocable, and listed with access counts (§14.3).

**The TOKEN landed 2026-07-30** — Server `d1b86a7`
(`packages/protocol/src/publishedLink.ts`, `packages/storage/src/publishedLinks.ts`,
18 tests). ⚠ **STORED, where the connect ticket is signed**: §14.3 wants access
counts and individual revocation, both of which are state, so a signed token would
need a revocation list and a counter beside it — the database read HMAC was meant to
avoid, plus a second source of truth. ⚠ **The token is never stored, only a SHA-256
of it**, compared in constant time. ⚠ **Revocation and expiry are answered BEFORE
the password**, so a dead link is never a password oracle, and "expired" and
"revoked" are one message to the reader and two reasons in the log. ⚠ **The rate
limit counts the TOKEN HASH**, not the resolved link, or an unknown token would have
nothing to count against.

~~⚠ **What is NOT built: anything that SERVES a link.**~~ **BUILT 2026-07-31** —
Server `971f389` + `c8f992b`, Sequence `c75f472`.

**The user decided both open questions: a published sheet is a STATIC EXPORT frozen
at mint, and the ROOM HOST serves it.**

⚠ **What that buys is the reason it was the right call: the server never sends sheet
DATA to an anonymous reader.** There is no row, no cell and no narrowing decision on
this path — only opaque bytes and the verdict that releases them. This is the largest
available reduction of the surface this section is named for, and it is what let the
conservative token afford a serving half at all. ⚠ It also needs neither the CPM
engine nor §12's plotter server-side: A5 means derived values are never transmitted,
so "the server renders it" would have meant porting both into that repo and keeping
them in step with Sequence forever.

⚠ **Whose authority a link carries.** The bytes are rendered by a CLIENT and the
server cannot see inside them, so a published link carries the **publisher's**
authority — what that person could already see, frozen and handed on, the same act as
emailing a PDF. It is **not** §14.2 evaluated per reader; `viewId` records what it was
rendered from and the server does not check it. Anything needing per-reader evaluation
belongs on the room path, where the chokepoint of §2.6 is.

⚠⚠ **SVG is refused, precisely because §12 emits it.** An `image/svg+xml` response is
a document, not an image: served from the host's origin its `<script>` runs *as* the
server. The content type is an allow-list — `application/pdf`, `image/png` — enforced
at mint. This is the most tempting mistake here, because SVG is the pipeline's native
output and the sharpest.

⚠ **CORS is on `/admin/*` and nowhere else**, and `/p/<token>` deliberately has none:
a reader NAVIGATES to a link and navigation needs no CORS, while a permissive
`access-control-allow-origin` there would let any page fetch a published artifact's
bytes cross-origin and read them. ⚠ Never `allow-credentials`. **The missing preflight
was found by driving the real app at a real server** — both suites were green, because
one calls `fetch` from Node and the other injects a fake fetcher.

⚠ **Still true and still owed:** the rate limiter is a **per-process backstop** and
wants a shared one before this is exposed publicly at scale. §10.2's forms and §11.4's
update requests have their capability values reserved and nothing behind them.

⚠ **And minting is ADMIN-gated, so today only an admin can publish** — self-hosted has
no other authentication. §14.3 reads as though any editor may publish a view, and that
becomes true only when the server can authenticate a person: it is the same gap as
§4a's missing admin API, below.

### 2.8 Metering counts editors only — S — ✅ **DONE 2026-07-30**

`spec.md` §14.3 promises free viewers, commenters, form submitters and
update-request recipients. `spec.md` §16.4 makes it explicit: **metering counts
members holding Editor rights or above.**

Today `licensing` meters *concurrent seats per tenant*. Left as-is, opening a
dashboard would consume a seat, which would quietly delete §14.2 and §14.3 from
the product — the two features that make the schedule get updated by anyone but
the scheduler.

Change: meter on entitlement, not on connection. This is cheap now and expensive
after anyone is billed.

**Landed 2026-07-30** (Server `172ceef`). The connect ticket
carries the holder's role and `metersASeat` decides: editors and owners cost a
seat, viewers and commenters do not, and ⚠ **a free connection is admitted at the
cap** — the point of the exercise, since a subcontractor refused because the firm's
editors filled the plan is §14.2 deleted in practice.

⚠ **Absent means METERED.** A control plane predating the claim minted tickets for
connections that were all metered, so reading absent as free would silently stop
charging existing tenants on upgrade. The promise arrives when the CP starts saying
who is a viewer.

~~⚠ **Still owed, and it is the part that must land before billing does: the role is
taken from the REQUEST.**~~ **CLOSED 2026-07-30** (Server `1e32501`)
— and closing it turned out to be a bigger fix than the clause described.

⚠ **The role was never the whole of it.** `POST /rooms/:room/route` had **no
authentication at all**: an unauthenticated caller supplied `tenantId`, `seatKey`
and `role`, and the control plane signed whatever it was told. Resolving the role
from a permission store keyed by an `identity` in that same body would only have
moved the lie one field over — from "I am an editor" to "I am Ann".

**So the CALLER is what changed.** Ticket issuance is now **server-to-server**: the
endpoint requires the same shared secret `/usage/report` uses, and the product's own
backend — which has authenticated the user — mints the ticket. ⚠ **A deployment-
contract change on purpose**; anything calling `/route` from a browser stops working,
and that is the hole closing rather than a regression.

With a trusted caller the role is then **resolved, not believed**: the workspace is
the tenant, and `effectiveRole` over the stored model decides. ⚠ A model that exists
and does not name the identity is a **refusal** (403), never a fallback to what was
asked for. ⚠ A tenant with **no** model keeps the requested role — defensible only
because the caller is authenticated, and it is what keeps every tenant predating a
permission model working.

The reasoning that made the old state survivable is kept in the code, because it
still governs that fallback path: the role that decides the price is the role that
decides the RIGHTS, so under-declaring costs you the access.

⚠⚠ **A seat-counting bug was found and fixed alongside it:** two connections from
one person freed the seat on the first close, because `acquire` was idempotent
while `release` deleted outright. A laptop and a phone took one seat and closing
either gave it back while the other was still connected, so a tenant could exceed
its paid cap by one connection per person. Seats are reference-counted now, and the
old test had *pinned* the bug — it acquired twice, released once, and asserted
capacity had re-opened.

### 2.9 A scheduler — M

Nothing in the servers runs work on a cadence today. Sequence needs it for
recurring automation rules (§11.2), scheduled report delivery (§12.4), recurring
baselines (§11.4), and alert evaluation (§5.3). Must be leader-elected in the
cloud so a rule does not fire once per session-server.

### 2.10 Server-side output rendering — L

`plan.md` §5.1's adapter says browser printing is server-rendered, and
`spec.md` §15.2 lets web users export PDF. So the server needs to run the
`output/` pipeline headlessly. Sizeable, isolatable, and a natural worker rather
than something inside the room host.

Defer to Sequence phase 5; do not let it block phase 4.

### 2.11 Remote MCP endpoint — M

`spec.md` §15.5 makes the agent surface a first-class part of the product, and
`plan.md` A13 makes every capability a schema-validated action. The desktop path
is the editor's existing local WebSocket bridge; the server path is new.

The server should expose the conductor manifest and dispatch remotely, so an
agent can drive a project without the desktop app running. Three requirements,
none optional:

- **Dispatch runs as a user** — the same session identity, the same per-row and
  per-column filtering as §2.6. Never a service account.
- **§3.1's guards are enforced server-side.** A client that ignores a
  `proposal` or `confirm` guard must be refused, not trusted.
- **Self-hosted gets it too.** That is the whole point: a firm's agent reads
  and drives its programme with nothing leaving the building.

Transport and auth are **[OPEN]** (`plan.md` D8) — most likely the existing
ticket mechanism rather than a second auth system.

---

## 3. Sequencing

| Sequence phase | Server work |
|---|---|
| **4 — collaboration** | §2.1 entity generalization · §2.2 schema · §2.3 protocol enforcement · §2.4 validation · §2.6 permission filtering · §2.8 metering |
| **5 — output** | §2.10 render worker · §2.11 remote MCP |
| **6 — platform** | §2.5 `DocStore` · §2.7 anonymous tokens · §2.9 scheduler |

§2.8 is listed in phase 4 but should land **first** — it is a small change that
becomes unmakeable once billing is live.

`DocStore` sits in phase 6 because document control is `spec.md` §20 phase 3;
attachments (§13.2) arrive in Sequence phase 4 and can use a minimal blob path that
`DocStore` later subsumes.

---

## 4. Naming

The repo was named for the Editor alone. After this work it hosts the Editor and
Sequence, and plausibly Draft, so a name for the servers rather than for one
product is the honest one — it is now `amalgative/Server`. Cheap to
rename now, progressively less so.

**Storage is its own product — Amalgative Storage** (`plan.md` D13, 2026-07-28).
That is not new architecture: A8 already put documents behind a `DocStore`,
§10.5 already gave the bytes to the server, and the `storage` package already
spans sqlite / Postgres+Redis+S3. Naming it makes the seam a product that Editor
and Draft can use too — all three need blobs with versions and durability.

---

## 4a. The permissions control panel lives in Sequence

`plan.md` D12, decided 2026-07-28: the whole administrative surface — roles,
groups, dynamic views, and tenant/seat administration — is built **in Sequence**
rather than split with `apps/self-hosted`'s existing admin GUI.

⚠ **This changes nothing about enforcement.** Invariant 6 stands: every
permission is evaluated server-side, per reader, per row, per column, at the one
chokepoint of §2.6. Sequence authors the rules; the server is the only thing that
believes them. A client that filtered its own rows would be exactly the
"UI convenience wearing a permission's clothes" this document warns about.

Two consequences for this repo:

1. **The server needs an API for the model, not just an enforcement point.**
   Reading and writing roles, groups and dynamic-view definitions has to be
   available to an authenticated admin client, with the same evaluation applied
   to the admin surface itself — an Admin who cannot see a row must not be able
   to enumerate it through the permissions editor.

   ⚠ **The STORE half landed 2026-07-30** — `plan.md` D15(i), answered by the user:
   a per-workspace store in the Server repo (`@6922243`, `packages/storage`'s
   `PermissionStore`, sqlite + memory) with the model itself vendored into
   `packages/protocol/src/permissionModel.ts` and resolved to a `Grant` there.
   ⚠ **Per workspace rather than per room, and that is mechanical**: a grant must
   resolve *before* `join`, and room state is not loaded per workspace.
   ⚠ **Both authorizers read it as of 2026-07-30** (`@1e32501`) — see §2 above for
   what a grant is worth in each deployment.
   ~~⚠ **What is still NOT done:** there is no server-side evaluator for a dynamic
   view's ROW FILTER~~ **BUILT 2026-07-30** (`@a1707e8`) — and by deciding to
   evaluate LESS rather than to trust more. A filter used as a PERMISSION is
   restricted to equality and emptiness on `text` and `dropdown` columns, which is
   exactly where Sequence's `formatCell` is the identity, so both sides agree by
   construction instead of by two implementations being kept in step. ⚠ **The check
   is SPLIT**: the server enforces the OPS, Sequence enforces the column TYPES,
   because only Sequence knows Finish is a date. ⚠ One unshareable condition poisons
   the whole view, `or` included — half a filter must never grant rows.

   ~~And the API in the sentence above (an authenticated admin reading and writing
   the model over the wire) is unwritten; today the store is reachable only
   in-process.~~ **BUILT 2026-07-31** — `GET` and `PUT /admin/permissions`
   (Server `6734d78`), with Sequence's half in
   Sequence `ed371e3`: `permission.push` / `permission.pull` and a panel
   section. **Driven end to end** — an assignment and a dynamic view authored in the
   panel, stored on a real server, read back with the filter and the principal
   intact.

   ⚠⚠ **What crosses is the RULES; the answer never does.** There is deliberately no
   route that resolves a named reader's grant, and its absence is ASSERTED rather
   than assumed, because it is the shape somebody adds for a convincing reason — it
   would be an enumeration oracle over exactly the rows §14.2 exists to withhold.
   ⚠ **The client does not name the workspace**: the id on the body is overwritten
   with the server's own, on §2.8's discipline — a client naming its own role was a
   client naming its own price. ⚠ The model is replaced WHOLE (the store's documented
   contract), so two admins pushing at once means last write wins and the loser is
   not told; nothing on the stored model makes that detectable, and adding a version
   is its own decision. ⚠ An unauthored workspace reads as `null`, never as an empty
   model.

   ⚠ **Still ADMIN-token-gated**, so on self-hosted only an admin can push a model —
   the same limit `hello.identity` carries, and the reason this clause's "the same
   evaluation applied to the admin surface itself" is not yet meaningful: the admin
   token is total authority, so there is no per-reader filtering of the model to do.
   That becomes real when a server can authenticate a person.
2. **`apps/self-hosted`'s admin GUI and Sequence's panel must not drift.** They now
   describe the same model from two places. Prefer making the server GUI the thin
   one, or retiring it in favour of Sequence once Sequence can reach a self-hosted
   instance.

---

## 5. Risks

| Risk | Note |
|---|---|
| **Per-row/column filtering (§2.6)** is security-critical and touches every code path that emits state | Design it as one chokepoint every op passes through, not as filters sprinkled at emission sites |
| **Anonymous tokens (§2.7)** are the largest new attack surface in the family | Single-capability, single-target, expiring, revocable, rate-limited. No token ever grants room access |
| **Metering (§2.8) becomes unchangeable** once a customer is billed against it | Land it before cloud billing leaves the Stripe stub |
| **The room engine growing a second personality** | Generalize the entity key; resist branching on product inside `sync-core` |

---

## 6. The download and web hosts — where the tools find their settings

`dl.amalgative.com` (the downloads, written by `tools/publish.mjs`) and
`sequence.amalgative.com` (the web version, written by `tools/deploy-web.mjs`) are
uploaded to over SSH, as two **different** hosting accounts on the **same** server.

**None of those settings is in this repository** (owner's ruling, 2026-10-13): not the
server's name, not the accounts, not their home folders. They are one deployment's
settings, not source. Each tool reads them, value by value:

1. from the **environment**, when the variable is set and non-empty — the same names are
   the repository **secrets** `.github/workflows/web-deploy.yml` reads;
2. otherwise from **`tools/hosting.local.json`** — untracked, listed in `.gitignore`, and
   never in a public snapshot (the snapshot is taken from git's object store at `HEAD`).
   Copy `tools/hosting.example.json`, which holds placeholders only.
   `AMALGATIVE_HOSTING_CONFIG` names a different file instead.

| Variable | In `hosting.local.json` | Read by |
|---|---|---|
| `DREAMHOST_SSH_HOST` | `host` | both tools, `web-deploy.yml` |
| `DREAMHOST_SSH_USER` | `web.user` | `deploy-web.mjs`, `web-deploy.yml` |
| `DREAMHOST_WEB_PATH` | `web.path` (default `/home/<web.user>/sequence.amalgative.com`) | `deploy-web.mjs`, `web-deploy.yml` |
| `DREAMHOST_SSH_KEY_FILE` | `web.keyFile` (default `~/.ssh/dreamhost_deploy_<web.user>`) | `deploy-web.mjs` |
| `DREAMHOST_DL_SSH_USER` | `downloads.user` | `publish.mjs` |
| `DREAMHOST_DL_PATH` | `downloads.path` — setting it selects the SSH route | `publish.mjs` |
| `DREAMHOST_SSH_KEY_FILE` | `downloads.keyFile` | `publish.mjs` |
| — | `hostFingerprint` | `tools/setup-dreamhost.sh`, shown for comparison |
| `DREAMHOST_SSH_KEY`, `DREAMHOST_KNOWN_HOSTS` | — (secrets only: a private key, and the server's host key) | `web-deploy.yml` |

There are **no built-in defaults** for the server or the accounts. A setting found in
neither place is a refusal that names the variable and the file key; nothing is uploaded.
The file is split by target because `DREAMHOST_SSH_KEY_FILE` is one variable for two keys,
and the two accounts share a server. `tools/hostingConfig.mjs` is the loader;
`src/hostingConfig.test.ts` holds it, and also fails if any tracked file names a hosting
account or server.

### Where releases are built, and why GitHub is not on the update path

From the open release on (decided 2026-10-10), releases are built **from the public
repository, <https://github.com/amalgative/Sequence>**: `.github/workflows/release.yml`, run
by hand there for a `v*` tag (Actions ▸ release ▸ Run workflow, with the tag — since
2026-10-20 pushing the tag starts nothing), builds both platforms and uploads them to
`dl.amalgative.com` with `tools/publish.mjs`. Nothing is published to GitHub Releases. The
workflows name no repository — each acts on the repository it runs in — so the secrets
above (and `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, the **same**
key installed builds already trust) must be set on the repository that builds.
`tools/release.mjs` prints a push line only when this checkout's `origin` is the public
repository and the release commit is authored `Amalgative <support@amalgative.com>`
(`releasePushAdvice` in `tools/releasePlan.mjs`).

An installed desktop build asks
`https://dl.amalgative.com/sequence/<channel>/<target>-<arch>.json`
(`plugins.updater.endpoints` in `src-tauri/tauri.conf.json`, baked in at build time), and
the manifest there points at installers on `dl.amalgative.com`. The web version reloads
from its own origin. None of it reads GitHub, so where a release is built does not change
where any installed copy looks.
