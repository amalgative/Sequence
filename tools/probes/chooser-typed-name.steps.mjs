/**
 * PROBE — the in-app file chooser takes a TYPED name (ported from Draft, 2026-10-03). In OPEN mode a
 * name typed in the name field used to go nowhere and say nothing: Open stayed disabled with no row
 * selected, Enter reached an accept that answered "none", and only a double-click opened a file.
 * Enter in that field also accepted twice, and a relative location-bar path went to the host as
 * typed (resolved against the app's working directory, not the folder on screen).
 *
 *   PORT=1494 npx vite --config <a config whose root is this checkout and fs.allow reaches the real node_modules> &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/chooser-typed-name.steps.mjs --port 1494
 *   lsof -ti:1494 -sTCP:LISTEN | xargs -r kill
 *
 * ⚠ The chooser is the DESKTOP Open/Save surface — `<FileDialog/>` is mounted on the web too, but
 * `platform/file.ts` only asks it when Tauri is present, and its filesystem is Tauri commands
 * (`ipc/chooserFs.ts`). So this probe drives the REAL mounted component with a FAKE host: it installs
 * a `__TAURI_INTERNALS__.invoke` that answers the chooser's nine commands from a small in-memory disk
 * (and records every call), asks through the app's own `requestFilePaths`, and removes the fake at
 * the end. Nothing else in the app is touched.
 *
 * ⚠ `is_dir` calls are the accept counter: one typed-name accept stats the name once. Two calls for
 * one Enter is the double accept.
 */
import { openWorkedExample } from "./sweep-lib.mjs";

const DISK = {
  dirs: ["/", "/work", "/work/sub", "/other"],
  files: ["/work/doors.dxf", "/work/windows.dxf", "/work/notes.txt", "/work/sub/inner.dxf", "/other/far.dxf"],
};

export default async ({ page, shot, expect }) => {
  await openWorkedExample(page);

  await page.evaluate((disk) => {
    const dirs = new Set(disk.dirs);
    const files = new Set(disk.files);
    const parentOf = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
    const entry = (path, isDir) => ({ name: path.split("/").pop(), path, isDir, size: 10, modified: 0, hidden: false });
    globalThis.__chooserCalls = [];
    globalThis.__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      unregisterCallback: () => {},
      invoke: async (cmd, args = {}) => {
        globalThis.__chooserCalls.push([cmd, args.path ?? null]);
        switch (cmd) {
          case "list_dir":
            if (!dirs.has(args.path)) throw `${args.path}: No such file or directory (os error 2)`;
            return [
              ...[...dirs].filter((d) => d !== "/" && d !== args.path && parentOf(d) === args.path).map((d) => entry(d, true)),
              ...[...files].filter((f) => parentOf(f) === args.path).map((f) => entry(f, false)),
            ];
          case "user_places":
            return [["Home", "/work"]];
          case "path_exists":
            return files.has(args.path) || dirs.has(args.path);
          case "is_dir":
            return dirs.has(args.path);
          case "parent_dir":
            return args.path === "/" ? null : parentOf(args.path);
          default:
            throw `the probe's fake host does not answer ${cmd}`;
        }
      },
    };
  }, DISK);

  /** Ask through the app's own request module — the instance the mounted chooser serves. */
  const ask = async (req) => {
    await page.evaluate(async (r) => {
      const mod = await import("/src/common/fileDialogRequest.ts");
      globalThis.__chooserAnswer = "pending";
      void mod.requestFilePaths(r).then((v) => {
        globalThis.__chooserAnswer = v;
      });
    }, req);
    await page.waitForSelector(".filedlg .filedlg-row", { timeout: 10000 });
  };
  const answer = () => page.evaluate(() => globalThis.__chooserAnswer);
  const settle = () => page.waitForTimeout(150);
  const calls = (cmd) => page.evaluate((c) => globalThis.__chooserCalls.filter(([k]) => k === c).map(([, p]) => p), cmd);
  const clearCalls = () => page.evaluate(() => { globalThis.__chooserCalls.length = 0; });
  const nameField = page.locator('.filedlg input[aria-label="File name"]');
  const pathField = page.locator('.filedlg input[aria-label="Path"]');
  const openButton = page.locator(".filedlg .filedlg-foot-actions button").first();
  const cancel = page.locator(".filedlg .filedlg-foot-actions button", { hasText: "Cancel" });
  const rowNames = () => page.locator(".filedlg .filedlg-row .filedlg-name").evaluateAll((els) => els.map((e) => e.textContent.replace(/^\S+\s/, "")));
  const errorText = async () => ((await page.locator(".filedlg .filedlg-error").count()) ? (await page.locator(".filedlg .filedlg-error").innerText()).trim() : null);
  const row = (name) => page.locator(".filedlg .filedlg-row").filter({ has: page.locator(".filedlg-name", { hasText: new RegExp(` ${name.replace(".", "\\.")}$`) }) });
  const OPEN = { mode: "open", title: "Open schedule", formats: [{ label: "DXF", extensions: ["dxf"] }], startDir: "/work" };

  // ── 1. A typed NAME + Enter opens, and one Enter is ONE accept ────────────────────────────────
  await ask(OPEN);
  expect((await rowNames()).includes("doors.dxf"), `the folder on screen lists doors.dxf (${(await rowNames()).join(", ")})`);
  expect(await openButton.isDisabled(), "nothing selected, nothing typed: Open is disabled");
  await nameField.fill("doors.dxf");
  expect(!(await openButton.isDisabled()), "⛔ with doors.dxf TYPED, Open is live (it stayed disabled before)");
  await shot("typed-name");
  await clearCalls();
  await nameField.press("Enter");
  await settle();
  expect(JSON.stringify(await answer()) === JSON.stringify(["/work/doors.dxf"]), `Enter opened /work/doors.dxf (answer ${JSON.stringify(await answer())})`);
  const stats = await calls("is_dir");
  expect(stats.length === 1, `⛔ one Enter stat the name ONCE — is_dir calls: ${JSON.stringify(stats)}`);
  expect((await page.locator(".filedlg").count()) === 0, "the chooser closed on the answer");

  // ── 2. A typed FOLDER navigates, stays open, and spends the name ──────────────────────────────
  await ask(OPEN);
  await nameField.fill("sub");
  await nameField.press("Enter");
  await settle();
  expect((await pathField.inputValue()) === "/work/sub", `typed "sub" went to /work/sub (location bar: ${await pathField.inputValue()})`);
  expect(JSON.stringify(await rowNames()) === JSON.stringify(["inner.dxf"]), `…and lists its contents (${(await rowNames()).join(", ")})`);
  expect((await nameField.inputValue()) === "", "…and the name field is empty again");
  expect((await answer()) === "pending", "a folder is not the answer in open mode");
  await shot("typed-folder");

  // ── 3. A missing NAME says so, in the dialog; correcting it withdraws the refusal ─────────────
  await nameField.fill("nothing.dxf");
  await nameField.press("Enter");
  await settle();
  expect((await errorText()) === "No file called nothing.dxf here", `⛔ a missing name SAYS so: ${JSON.stringify(await errorText())}`);
  expect((await answer()) === "pending" && (await page.locator(".filedlg").count()) === 1, "…and the dialog stays");
  await shot("missing-name");
  await nameField.fill("inner.dxf");
  expect((await errorText()) === null, "correcting the name withdraws a refusal about the old one");
  await openButton.click();
  await settle();
  expect(JSON.stringify(await answer()) === JSON.stringify(["/work/sub/inner.dxf"]), `…and the corrected name opens by the button (${JSON.stringify(await answer())})`);

  // ── 4. A relative LOCATION-BAR path resolves against the folder on screen ─────────────────────
  await ask(OPEN);
  await pathField.fill("sub");
  await pathField.press("Enter");
  await settle();
  expect((await pathField.inputValue()) === "/work/sub", `location bar "sub" in /work went to /work/sub (${await pathField.inputValue()})`);
  await clearCalls();
  await pathField.fill("../../other");
  await pathField.press("Enter");
  await settle();
  expect((await pathField.inputValue()) === "/other", `location bar "../../other" in /work/sub went to /other (${await pathField.inputValue()})`);
  expect(JSON.stringify(await calls("is_dir")) === JSON.stringify(["/other"]), `…asking the host about the RESOLVED path only: ${JSON.stringify(await calls("is_dir"))}`);
  await pathField.fill("../work/nope");
  await pathField.press("Enter");
  await settle();
  expect((await errorText()) === "No such file or folder: /work/nope", `a relative path that is not there quotes WHERE it was looked for: ${JSON.stringify(await errorText())}`);
  await pathField.fill("../work/sub/inner.dxf");
  await pathField.press("Enter");
  await settle();
  expect(JSON.stringify(await answer()) === JSON.stringify(["/work/sub/inner.dxf"]), `a relative FILE in the location bar opens, from here (${JSON.stringify(await answer())})`);
  await ask(OPEN);
  await cancel.click();
  await settle();
  expect((await answer()) === null, "Cancel answers null");

  // ── 5. The type filter is a view: a typed file it hides still opens ───────────────────────────
  await ask(OPEN);
  expect(!(await rowNames()).includes("notes.txt"), "precondition: the DXF filter hides notes.txt");
  await nameField.fill("notes.txt");
  await nameField.press("Enter");
  await settle();
  expect(JSON.stringify(await answer()) === JSON.stringify(["/work/notes.txt"]), `a typed out-of-filter file opens (${JSON.stringify(await answer())})`);

  // ── 6. Multi-select still works, a typed name outranks the ticks, a row click un-outranks it ─
  const MULTI = { ...OPEN, multiple: true };
  await ask(MULTI);
  await row("doors.dxf").click();
  await row("windows.dxf").click({ modifiers: ["Control"] });
  await shot("two-ticked");
  await openButton.click();
  await settle();
  expect(JSON.stringify(await answer()) === JSON.stringify(["/work/doors.dxf", "/work/windows.dxf"]), `two ticked files still answer as two (${JSON.stringify(await answer())})`);

  await ask(MULTI);
  await row("doors.dxf").click();
  await row("windows.dxf").click({ modifiers: ["Control"] });
  await nameField.fill("/other/far.dxf");
  await openButton.click();
  await settle();
  expect(JSON.stringify(await answer()) === JSON.stringify(["/other/far.dxf"]), `a typed path outranks the ticks (${JSON.stringify(await answer())})`);

  await ask(MULTI);
  await nameField.fill("doors.dxf");
  await row("sub").click();
  expect((await nameField.inputValue()) === "doors.dxf", "precondition: a folder click leaves the typed text in the field");
  await openButton.click();
  await settle();
  // ⚠ Read the location bar only if the dialog survived: the defect this catches CLOSES it.
  const at = (await page.locator(".filedlg").count()) ? await pathField.inputValue() : "(dialog closed)";
  expect(at === "/work/sub" && (await answer()) === "pending", `…but the CLICKED folder is what Open acts on: entered ${at}, answer ${JSON.stringify(await answer())}`);
  if (await page.locator(".filedlg").count()) await cancel.click();
  await settle();

  // ── 7. Save is unchanged, and its Enter asks the overwrite question once ──────────────────────
  const SAVE = { mode: "save", title: "Save as", formats: [{ label: "DXF", extensions: ["dxf"] }], startDir: "/work" };
  await ask(SAVE);
  await clearCalls();
  await nameField.fill("doors");
  await nameField.press("Enter");
  await settle();
  expect((await page.locator(".filedlg .filedlg-confirm").count()) === 1, "an existing name asks before replacing");
  const exists = await calls("path_exists");
  expect(exists.length === 1, `⛔ …once per Enter — path_exists calls: ${JSON.stringify(exists)}`);
  expect((await calls("is_dir")).length === 0, "the open-mode lookup never runs for a save");
  await shot("save-confirm");
  await page.locator(".filedlg .filedlg-confirm button", { hasText: "Keep it" }).click();
  await nameField.fill("plan");
  await nameField.press("Enter");
  await settle();
  expect(JSON.stringify(await answer()) === JSON.stringify(["/work/plan.dxf"]), `a new save name gains the extension (${JSON.stringify(await answer())})`);

  await page.evaluate(() => {
    delete globalThis.__TAURI_INTERNALS__;
  });
};
