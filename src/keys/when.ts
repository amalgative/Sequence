/**
 * `when` clauses — `keymap.md`'s "VS Code-style cascade… `when` clauses,
 * deterministic conflict resolution".
 *
 * A binding without a context is a binding that fires while you are typing in a
 * text box. `Delete` clearing a cell is right on the grid and catastrophic in
 * the middle of a filter box, so context is not an optional refinement — it is
 * what makes most of `keymap.md` safe to wire at all.
 *
 * ## The supported grammar, and why it stops where it does
 *
 * `a`, `!a`, `a && b`, `a || b`, and parentheses. That is the whole language.
 *
 * VS Code also has `==`, `=~`, `in` and key-value contexts. Those exist because
 * its context has hundreds of keys contributed by extensions. Sequence's context
 * is a fixed handful of booleans owned by this repo, and a comparison operator
 * would mean inventing a value space nothing needs. Adding it later is easy;
 * removing it once a user's `keybindings.json` depends on it is not.
 *
 * ⚠ **An unknown key is `false`, never an error.** A user's file may name a
 * context from a newer version, and a binding that cannot be evaluated must
 * simply not fire — throwing would take the whole keymap down with it.
 */

export type WhenContext = Record<string, boolean>;

type Node =
  | { t: "key"; name: string }
  | { t: "not"; of: Node }
  | { t: "and"; a: Node; b: Node }
  | { t: "or"; a: Node; b: Node };

/** Split into words, operators and brackets. Anything else is a name character. */
function tokenize(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t") {
      i++;
    } else if (c === "(" || c === ")") {
      out.push(c);
      i++;
    } else if (src.startsWith("&&", i)) {
      out.push("&&");
      i += 2;
    } else if (src.startsWith("||", i)) {
      out.push("||");
      i += 2;
    } else if (c === "!") {
      out.push("!");
      i++;
    } else {
      let j = i;
      while (j < src.length && !" \t()!".includes(src[j]) && !src.startsWith("&&", j) && !src.startsWith("||", j)) {
        j++;
      }
      out.push(src.slice(i, j));
      i = j;
    }
  }
  return out;
}

/**
 * Parse a clause. Returns `null` if it is malformed — the caller reports that
 * as a bad binding rather than guessing at what was meant.
 *
 * Precedence is `!` then `&&` then `||`, which is every C-family language and
 * therefore the only precedence a reader will assume.
 */
export function parseWhen(src: string): ((ctx: WhenContext) => boolean) | null {
  const tokens = tokenize(src);
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = () => tokens[pos];

  const primary = (): Node | null => {
    const t = peek();
    if (t === undefined) return null;
    if (t === "!") {
      pos++;
      const of = primary();
      return of && { t: "not", of };
    }
    if (t === "(") {
      pos++;
      const inner = orExpr();
      if (peek() !== ")") return null;
      pos++;
      return inner;
    }
    if (t === ")" || t === "&&" || t === "||") return null;
    pos++;
    return { t: "key", name: t };
  };

  const andExpr = (): Node | null => {
    let left = primary();
    while (left && peek() === "&&") {
      pos++;
      const right = primary();
      if (!right) return null;
      left = { t: "and", a: left, b: right };
    }
    return left;
  };

  function orExpr(): Node | null {
    let left = andExpr();
    while (left && peek() === "||") {
      pos++;
      const right = andExpr();
      if (!right) return null;
      left = { t: "or", a: left, b: right };
    }
    return left;
  }

  const root = orExpr();
  // Trailing junk means the clause was not understood in full. Evaluating the
  // part that parsed would fire a binding under conditions nobody wrote.
  if (!root || pos !== tokens.length) return null;
  return (ctx) => evaluate(root, ctx);
}

function evaluate(n: Node, ctx: WhenContext): boolean {
  switch (n.t) {
    case "key":
      return ctx[n.name] === true;
    case "not":
      return !evaluate(n.of, ctx);
    case "and":
      return evaluate(n.a, ctx) && evaluate(n.b, ctx);
    case "or":
      return evaluate(n.a, ctx) || evaluate(n.b, ctx);
  }
}

/**
 * How specific a clause is, for conflict resolution.
 *
 * ⚠ **Specificity does NOT decide which binding wins** — order does, and the
 * later entry wins (`keymap.md`: "deterministic conflict resolution"). This
 * count exists only so `describeConflicts` can report a shadowed binding in a
 * useful order. Making specificity win would mean the effect of adding a line
 * to your `keybindings.json` depends on the shape of every other line, which is
 * the thing the VS Code model exists to avoid.
 */
export function clauseTerms(src: string): number {
  return tokenize(src).filter((t) => !"()!&&||".includes(t) && t !== "&&" && t !== "||").length;
}

/** Where each context key holds — said for a person. */
const PLACE: Record<string, string> = { app: "anywhere", grid: "in the grid", timeline: "in the Gantt chart", calendar: "in the Calendar view", board: "on the Board" };
/** A condition on top of the place, and its negation. */
const CONDITION: Record<string, [string, string]> = {
  editing: ["while typing in a cell", "except while typing in a cell"],
  desktop: ["in the desktop app", "not in the desktop app"],
};

/**
 * A `when` clause in plain words — for Help ▸ Keyboard shortcuts, whose reader is a person.
 *
 * ⚠ Found driving the app before 0.6.4: the Help table printed the clause itself ("app && !editing",
 * "grid && !editing"). The clause stays as it is for a keybindings file and for an agent reading
 * `help.shortcuts`; this is only how it is SAID.
 *
 * The shipped keymap is a place and up to two conditions joined by `&&`, and reads as
 * "In the grid, except while typing in a cell". Anything else — an `||` or brackets from a person's
 * own keybindings file — is spelled out term by term with "and" / "or" / "not", so no operator ever
 * reaches the reader. An unknown context is named as written rather than dropped: dropping it would
 * claim the key works in more places than it does.
 */
export function describeWhen(src: string): string {
  const tokens = tokenize(src.trim());
  if (!tokens.length || (tokens.length === 1 && tokens[0] === "always")) return "Anywhere";
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const term = (name: string, negated: boolean): string =>
    CONDITION[name] ? CONDITION[name][negated ? 1 : 0] : PLACE[name] ? `${negated ? "not " : ""}${PLACE[name]}` : `${negated ? "not " : ""}${name}`;

  // The common shape: name (&& name)*, each optionally negated — no `||`, no brackets.
  if (!tokens.some((t) => t === "||" || t === "(" || t === ")")) {
    // `!` arrives as its own token in front of a name (see `tokenize`); fold it into that name.
    const folded: { name: string; negated: boolean }[] = [];
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i] === "&&") continue;
      if (tokens[i] === "!") {
        folded.push({ name: tokens[i + 1] ?? "", negated: true });
        i++;
      } else folded.push({ name: tokens[i], negated: false });
    }
    const place = folded.find((t) => !t.negated && PLACE[t.name]);
    const rest = folded.filter((t) => t !== place).map((t) => term(t.name, t.negated));
    if (place) return cap([PLACE[place.name], ...rest].join(", "));
    return cap(rest.join(", "));
  }

  // Anything else: word for word.
  const words: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "&&") words.push("and");
    else if (t === "||") words.push("or");
    // ⚠ Brackets are KEPT: "not (anywhere and while typing in a cell)" means something different
    // without them, and saying the wrong thing in words is worse than saying it in brackets.
    else if (t === "(") words.push("(");
    else if (t === ")") words.push(")");
    else if (t === "!") {
      const next = tokens[i + 1];
      if (next && next !== "(") {
        // "not while typing in a cell" — the simple shape's "except…" reads wrongly after "and"/"or".
        words.push(CONDITION[next] ? `not ${CONDITION[next][0]}` : term(next, true));
        i++;
      } else words.push("not");
    } else words.push(term(t, false));
  }
  const said = words.join(" ").replace(/\( /g, "(").replace(/ \)/g, ")");
  return said.startsWith("(") ? `(${cap(said.slice(1))}` : cap(said);
}
