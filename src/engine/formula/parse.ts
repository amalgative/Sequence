/**
 * The formula language — `spec.md` §3.6, `plan.md` A10, ROADMAP 2.6.
 *
 * An interpreted expression language with an **explicit dependency graph**, not a
 * string evaluated in place. §3.6 requires cross-references, hierarchy functions
 * and cycle *reporting* — naming the cells in the loop, not just detecting one —
 * and all three need to know what a formula depends on before it runs.
 *
 * Deliberately small. §3.6 lists a function set and `plan.md` §9 calls the
 * formula language a scope trap: this is not a spreadsheet, and the moment it
 * grows lambdas or array formulas it has become one.
 *
 * Grammar:
 *   expr    := compare
 *   compare := sum ( ("=" | "<>" | "<" | ">" | "<=" | ">=") sum )*
 *   sum     := product ( ("+" | "-") product )*
 *   product := unary ( ("*" | "/") unary )*
 *   unary   := "-" unary | power
 *   power   := primary ( "^" unary )?
 *   primary := NUMBER | STRING | "true" | "false"
 *            | "[" name "]" "@row"          — this row's value
 *            | NAME "(" args ")"            — call, incl. the hierarchy functions
 *            | "(" expr ")"
 */

export type Node =
  | { kind: "number"; value: number }
  | { kind: "string"; value: string }
  | { kind: "boolean"; value: boolean }
  | { kind: "column"; name: string; atRow: boolean }
  | { kind: "sheetColumn"; sheet: string; name: string }
  | { kind: "call"; name: string; args: Node[] }
  | { kind: "unary"; op: "-"; operand: Node }
  | { kind: "binary"; op: BinaryOp; left: Node; right: Node };

export type BinaryOp = "+" | "-" | "*" | "/" | "^" | "=" | "<>" | "<" | ">" | "<=" | ">=";

export class FormulaError extends Error {}

interface Token {
  type: "number" | "string" | "name" | "column" | "sheetColumn" | "op" | "paren" | "comma";
  value: string;
  pos: number;
  /** Column tokens only: whether `@row` followed. */
  atRow?: boolean;
  /** Cross-sheet column tokens only: the referenced sheet name. */
  sheet?: string;
}

const OPS = ["<=", ">=", "<>", "+", "-", "*", "/", "^", "=", "<", ">"];

export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "[") {
      const end = src.indexOf("]", i);
      if (end < 0) throw new FormulaError(`Unclosed [ at position ${i}`);
      const name = src.slice(i + 1, end).trim();
      i = end + 1;
      // Whether `@row` follows is recorded, not enforced — the LEXER cannot know
      // whether this reference sits inside CHILDREN(), where a bare [Column] is
      // exactly right. That rule belongs to the parser (see `requireScope`).
      const at = /^\s*@row/i.test(src.slice(i));
      if (at) i = src.toLowerCase().indexOf("row", i) + 3;
      out.push({ type: "column", value: name, pos: i, atRow: at });
      continue;
    }
    if (c === '"' || c === "'") {
      const end = src.indexOf(c, i + 1);
      if (end < 0) throw new FormulaError(`Unclosed string at position ${i}`);
      if (c === "'" && src[end + 1] === "!" && src[end + 2] === "[") {
        const close = src.indexOf("]", end + 3);
        if (close < 0) throw new FormulaError(`Unclosed [ at position ${end + 2}`);
        const sheet = src.slice(i + 1, end).trim();
        const col = src.slice(end + 3, close).trim();
        if (!sheet) throw new FormulaError(`Empty sheet name before ! at position ${i}`);
        if (!col) throw new FormulaError(`Empty column name after ![ at position ${end + 2}`);
        out.push({ type: "sheetColumn", sheet, value: col, pos: i });
        i = close + 1;
        continue;
      }
      out.push({ type: "string", value: src.slice(i + 1, end), pos: i });
      i = end + 1;
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^[0-9]*\.?[0-9]+([eE][+-]?[0-9]+)?/.exec(src.slice(i))!;
      out.push({ type: "number", value: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i))!;
      if (src[i + m[0].length] === "!" && src[i + m[0].length + 1] === "[") {
        const bracketAt = i + m[0].length + 1;
        const close = src.indexOf("]", bracketAt + 1);
        if (close < 0) throw new FormulaError(`Unclosed [ at position ${bracketAt}`);
        const col = src.slice(bracketAt + 1, close).trim();
        if (!col) throw new FormulaError(`Empty column name after ![ at position ${bracketAt}`);
        out.push({ type: "sheetColumn", sheet: m[0], value: col, pos: i });
        i = close + 1;
        continue;
      }
      out.push({ type: "name", value: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (c === "(" || c === ")") {
      out.push({ type: "paren", value: c, pos: i });
      i++;
      continue;
    }
    if (c === ",") {
      out.push({ type: "comma", value: ",", pos: i });
      i++;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) {
      out.push({ type: "op", value: op, pos: i });
      i += op.length;
      continue;
    }
    throw new FormulaError(`Unexpected character "${c}" at position ${i}`);
  }
  return out;
}

const SCOPES: Record<string, "row" | "children" | "parent" | "ancestors" | "descendants"> = {
  CHILDREN: "children",
  PARENT: "parent",
  ANCESTORS: "ancestors",
  DESCENDANTS: "descendants",
};

export function parse(source: string): Node {
  const src = source.startsWith("=") ? source.slice(1) : source;
  const tokens = tokenize(src);
  let i = 0;

  const peek = () => tokens[i];
  const eat = (value?: string): Token => {
    const t = tokens[i];
    if (!t) throw new FormulaError("Formula ends unexpectedly");
    if (value && t.value.toLowerCase() !== value.toLowerCase()) {
      throw new FormulaError(`Expected "${value}" but found "${t.value}"`);
    }
    i++;
    return t;
  };

  const binary = (next: () => Node, ops: string[]) => (): Node => {
    let left = next();
    while (peek()?.type === "op" && ops.includes(peek().value)) {
      const op = eat().value as BinaryOp;
      left = { kind: "binary", op, left, right: next() };
    }
    return left;
  };

  const primary = (): Node => {
    const t = peek();
    if (!t) throw new FormulaError("Formula ends unexpectedly");
    if (t.type === "number") return { kind: "number", value: Number(eat().value) };
    if (t.type === "string") return { kind: "string", value: eat().value };
    if (t.type === "column") {
      const tok = eat();
      return { kind: "column", name: tok.value, atRow: tok.atRow === true };
    }
    if (t.type === "sheetColumn") {
      const tok = eat();
      return { kind: "sheetColumn", sheet: tok.sheet!, name: tok.value };
    }
    if (t.type === "paren" && t.value === "(") {
      eat("(");
      const inner = expr();
      eat(")");
      return inner;
    }
    if (t.type === "name") {
      const name = eat().value;
      const lower = name.toLowerCase();
      if (lower === "true" || lower === "false") {
        return { kind: "boolean", value: lower === "true" };
      }
      if (peek()?.value !== "(") {
        throw new FormulaError(`Unknown name "${name}" — did you mean [${name}]@row?`);
      }
      eat("(");
      const args: Node[] = [];
      if (peek()?.value !== ")") {
        args.push(expr());
        while (peek()?.type === "comma") {
          eat(",");
          args.push(expr());
        }
      }
      eat(")");
      return { kind: "call", name: name.toUpperCase(), args };
    }
    if (t.type === "op" && t.value === "-") {
      eat("-");
      return { kind: "unary", op: "-", operand: unary() };
    }
    throw new FormulaError(`Unexpected "${t.value}"`);
  };

  const power = (): Node => {
    const base = primary();
    if (peek()?.value === "^") {
      eat("^");
      return { kind: "binary", op: "^", left: base, right: unary() };
    }
    return base;
  };

  function unary(): Node {
    if (peek()?.type === "op" && peek().value === "-") {
      eat("-");
      return { kind: "unary", op: "-", operand: unary() };
    }
    return power();
  }

  const product = binary(unary, ["*", "/"]);
  const sum = binary(product, ["+", "-"]);
  const expr = binary(sum, ["=", "<>", "<", ">", "<=", ">="]);

  const node = expr();
  if (i < tokens.length) throw new FormulaError(`Unexpected "${tokens[i].value}" after the formula`);
  requireScope(node, false);
  return node;
}

/**
 * A column reference must say which rows it means.
 *
 * Outside a hierarchy function, `[Cost]` is ambiguous in the worst way: it would
 * mean "this row" here and "the whole column" in every spreadsheet the user
 * already knows, so `@row` is required. Inside `CHILDREN()` and friends the
 * scope is already stated by the function, and `@row` there would contradict it.
 */
function requireScope(node: Node, inHierarchy: boolean): void {
  switch (node.kind) {
    case "column":
      if (!inHierarchy && !node.atRow) {
        throw new FormulaError(`[${node.name}] must be written [${node.name}]@row`);
      }
      if (inHierarchy && node.atRow) {
        throw new FormulaError(
          `[${node.name}]@row contradicts the function around it — write [${node.name}]`,
        );
      }
      return;
    case "unary":
      return requireScope(node.operand, inHierarchy);
    case "binary":
      requireScope(node.left, inHierarchy);
      requireScope(node.right, inHierarchy);
      return;
    case "call": {
      const inner = SCOPES[node.name] !== undefined ? true : inHierarchy;
      for (const a of node.args) requireScope(a, inner);
      return;
    }
    default:
      return;
  }
}

export function isFormula(value: unknown): value is string {
  return typeof value === "string" && value.trimStart().startsWith("=");
}

/** Format a cross-sheet column reference using unquoted identifier syntax when safe, or single quotes otherwise. */
export function formatCrossSheetFormulaRef(sheetName: string, columnName: string): string {
  const s = sheetName.trim();
  const c = columnName.trim();
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(s) ? `${s}![${c}]` : `'${s}'![${c}]`;
}

/** Column names this formula reads, and through which scope. Drives the graph. */
export interface Dependency {
  column: string;
  scope: "row" | "children" | "parent" | "ancestors" | "descendants" | "sheet";
  /** Target sheet name when `scope === "sheet"`. */
  sheet?: string;
}

export function dependencies(node: Node, scope: Dependency["scope"] = "row"): Dependency[] {
  switch (node.kind) {
    case "column":
      return [{ column: node.name, scope }];
    case "sheetColumn":
      return [{ column: node.name, sheet: node.sheet, scope: "sheet" }];
    case "unary":
      return dependencies(node.operand, scope);
    case "binary":
      return [...dependencies(node.left, scope), ...dependencies(node.right, scope)];
    case "call": {
      const inner = SCOPES[node.name] ?? scope;
      return node.args.flatMap((a) => dependencies(a, inner));
    }
    default:
      return [];
  }
}

/**
 * Where a cell's formula comes from — the ONE statement of §3.6's precedence.
 *
 * ## ⛔⛔ WHY THIS IS A FUNCTION AND NOT A RULE WRITTEN TWICE
 *
 * Two things need the answer: the EVALUATOR (which formula do I run?) and the GRID (do I flag this
 * cell as overriding its column?). Written separately they would agree today and drift the first
 * time either changed — which is the defect this repo has paid for in four copies of one version
 * rule, a Stamp shortcut that did nothing, and an interchange table that under-reported the product.
 *
 * ▶ So precedence is stated once, here, and both callers read it.
 *
 * - `"cell"`   — the cell holds its own formula. It wins; that is what makes an override an override.
 * - `"value"`  — the cell holds a typed value. It wins too, and is NOT evaluated: somebody typed it,
 *                and a column formula that erased it would be data loss on every row at once.
 * - `"column"` — the cell is empty and the column has a formula. This is the ordinary case.
 * - `"empty"`  — nothing to compute.
 *
 * ⚠ An empty ARRAY is not empty: a multi-select someone deliberately cleared is a value.
 */
export type FormulaSource = "cell" | "value" | "column" | "empty";

export function formulaSource(columnFormula: string | undefined, cellRaw: unknown): FormulaSource {
  if (isFormula(cellRaw)) return "cell";
  const empty = cellRaw === undefined || cellRaw === null || (typeof cellRaw === "string" && cellRaw === "");
  if (!empty) return "value";
  return isFormula(columnFormula) ? "column" : "empty";
}

/**
 * Is this cell overriding a formula its column set — §3.6's *"permitted and flagged"*?
 *
 * ⚠ A typed VALUE overrides just as a cell formula does, and flagging only the formula case would
 * leave the more confusing one silent: a single row disagreeing with its whole column, for no
 * visible reason. **That is the case the flag exists for.**
 */
export function overridesColumnFormula(columnFormula: string | undefined, cellRaw: unknown): boolean {
  if (!isFormula(columnFormula)) return false;
  const source = formulaSource(columnFormula, cellRaw);
  return source === "cell" || source === "value";
}
