/**
 * Drive the running Sequence app in headless Chromium.
 *
 *   node .claude/skills/run-sequence/scripts/drive.mjs <steps.mjs> [--port 1420] [--shots DIR]
 *
 * `steps.mjs` default-exports `async ({ page, shot, expect }) => { … }`. Everything
 * environment-shaped — finding Playwright, the CJS interop, a fresh context, console
 * capture, exit codes — is handled here so a caller writes only the interaction.
 *
 * ⚠ Playwright is GLOBAL here (`/opt/node22/lib/node_modules`), not a dependency of this
 * repo, and it is CommonJS — `import { chromium } from "playwright"` fails with "Named
 * export 'chromium' not found". The default-import dance below is why this file exists
 * rather than three lines inline.
 */

import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

/** ⚠ Probed rather than assumed: a local install wins if this repo ever gains one. */
function loadPlaywright() {
  for (const id of ["playwright", "/opt/node22/lib/node_modules/playwright"]) {
    try {
      const mod = require(id);
      return mod.chromium ?? mod.default?.chromium;
    } catch {
      /* try the next */
    }
  }
  throw new Error("Playwright not found — try `npm i -D playwright` or check /opt/node22/lib/node_modules");
}

const [, , stepsArg, ...rest] = process.argv;
if (!stepsArg) {
  console.error("usage: drive.mjs <steps.mjs> [--port N] [--shots DIR]");
  process.exit(2);
}
const arg = (name, fallback) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : fallback;
};
const port = arg("--port", process.env.PORT ?? "1420");
const shots = resolve(arg("--shots", "/tmp/sequence-shots"));
mkdirSync(shots, { recursive: true });

const stepsPath = resolve(stepsArg);
if (!existsSync(stepsPath)) throw new Error(`no steps file at ${stepsPath}`);
const steps = (await import(pathToFileURL(stepsPath).href)).default;
if (typeof steps !== "function") throw new Error(`${stepsArg} must default-export an async function`);

const chromium = loadPlaywright();
const browser = await chromium.launch({ args: ["--no-sandbox"] });

/**
 * ⚠⚠ A FRESH CONTEXT, never a reload. `HANDOFF.md` records this costing real time: the
 * console retains errors across a reload, so a probe reports the same list before and
 * after a fix and you "fix" it twice. A new context has an empty console by construction.
 */
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await context.newPage();

const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

let shotIndex = 0;
/** Screenshot to the shots dir, numbered in order taken. Returns the path. */
const shot = async (name = "step") => {
  const path = `${shots}/${String(++shotIndex).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path });
  console.log(`[shot] ${path}`);
  return path;
};

let failed = false;
/** A soft assertion — records and keeps going, so one run reports every problem. */
const expect = (ok, message) => {
  console.log(`${ok ? "  ok" : "NOT OK"}  ${message}`);
  if (!ok) failed = true;
};

try {
  await page.goto(`http://localhost:${port}`, { waitUntil: "domcontentloaded" });
  // ⚠ `wait-for`, never `sleep`: Vite compiles routes on demand and a cold first paint
  // can take 10s+, while a warm one takes 200ms. A fixed sleep is wrong in both directions.
  await page.waitForSelector("text=File", { timeout: 30000 });
  await steps({ page, shot, expect });
} catch (e) {
  console.error(`\nDRIVER THREW: ${e.message}`);
  await shot("threw").catch(() => {});
  failed = true;
} finally {
  console.log("\n--- console errors ---");
  console.log(errors.length ? errors.join("\n") : "(none)");
  // ⚠ A page can render its shell while everything behind it throws. A run with console
  // errors is not a pass, even when every assertion above it passed.
  if (errors.length) failed = true;
  await browser.close();
}

process.exit(failed ? 1 : 0);
