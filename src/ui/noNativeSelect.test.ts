import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function walkTsx(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkTsx(full, out);
    else if (name.endsWith(".tsx") && !name.endsWith(".test.tsx")) out.push(full);
  }
  return out;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

test("no raw native <select> elements remain under src/ui or src/render", () => {
  const roots = [join(process.cwd(), "src", "ui"), join(process.cwd(), "src", "render")];
  const offenders: string[] = [];
  for (const root of roots) {
    for (const file of walkTsx(root)) {
      const stripped = stripComments(readFileSync(file, "utf8"));
      const lines = stripped.split("\n");
      lines.forEach((line, idx) => {
        if (/<select\b/.test(line)) {
          offenders.push(`${file}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `Found raw native <select> elements — use src/common/Select.tsx instead:\n${offenders.join("\n")}`,
  );
});
