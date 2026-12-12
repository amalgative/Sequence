/**
 * Last-writer-wins primitives — `plan.md` A6, `spec.md` §13.3. ROADMAP 4.3.
 *
 * ⚠ **DUPLICATED FROM the Server repo's `packages/sync-core/src/lww.ts`,
 * and it must stay byte-identical in behaviour.** This is the third rule the
 * family duplicates across that boundary rather than sharing, alongside
 * `entityKey` and `SheetPresence`'s shape, and it is duplicated for the same
 * reason: the client and the server must reach the same answer independently, and
 * a shared package would cost a fifth repo, a publish step and version pinning to
 * solve a drift three careful copies have so far avoided (`plan.md` A14).
 *
 * ⚠ **If these two orders ever disagree, the bug is silent and it is the worst
 * kind.** The client would show one value and the room hold another, with neither
 * side able to detect it — each is behaving correctly by its own rule. §13.3's
 * whole promise is that a loss is never silent, and that promise rests here.
 *
 * The order:
 *
 *   a beats b  ⇔  a.ts > b.ts  ∨  (a.ts == b.ts ∧ a.author > b.author)
 *
 * ⚠ **Lamport, never wall-clock.** A construction team is spread across a site
 * office, a laptop in a van and a phone on scaffolding, and their clocks disagree
 * by minutes. Wall-clock LWW would let the machine with the fast clock win every
 * race it entered, permanently. Lamport timestamps are causal instead, and the
 * author tie-break makes the order total — so two replicas replaying the same ops
 * reach the same state rather than agreeing only usually.
 */

import type { Stamp } from "../model/wire";

/** Total order on stamps: is `a` strictly newer than `b`? */
export function beats(a: Stamp, b: Stamp): boolean {
  if (a.ts !== b.ts) return a.ts > b.ts;
  return a.author > b.author;
}

/**
 * A monotonic Lamport clock.
 *
 * ⚠ **`observe` before `tick`, always.** A client that ticked without observing
 * the ops it received would stamp its next write BEHIND state it can already see,
 * and lose a race it should have won — the edit vanishes and nothing says why.
 * The server has the same rule and the same failure (`hydrate` observes the ops'
 * stamps for exactly this reason).
 */
export class Lamport {
  private t: number;

  constructor(start = 0) {
    this.t = start;
  }

  /** Advance past an observed timestamp. */
  observe(ts: number): void {
    if (ts > this.t) this.t = ts;
  }

  /** Tick and return the next value. */
  tick(): number {
    return ++this.t;
  }

  /** The current value, without advancing — for a cache's last-seen clock (A16). */
  peek(): number {
    return this.t;
  }
}
