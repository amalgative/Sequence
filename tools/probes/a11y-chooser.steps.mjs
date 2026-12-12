/**
 * PROBE — the in-app file chooser is a MODAL for the keyboard (2026-10-07): `aria-modal`, focus in on
 * open, Tab and Shift+Tab kept inside, Esc closes, focus back to where it came from. Before, it was
 * `role="dialog"` alone: in Open mode focus stayed on the grid BEHIND it, and Tab walked out of it.
 *
 *   PORT=1497 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/a11y-chooser.steps.mjs --port 1497
 *
 * ⚠ The chooser is the DESKTOP Open/Save surface, so this drives the real mounted component with a
 * FAKE host, exactly as `chooser-typed-name.steps.mjs` does: a `__TAURI_INTERNALS__.invoke` answering
 * the chooser's commands from a small in-memory disk, and requests made through the app's own
 * `requestFilePaths`.
 *
 * Also: the chooser opened OVER Print / plot (the save chooser a plot asks for). The preview is a
 * modal too and sits LATER in the document; Tab in the chooser must stay in the chooser, not be pulled
 * into the preview underneath it.
 */
import { openWorkedExample, collectErrors, menu } from "./sweep-lib.mjs";

const DISK = {
  dirs: ["/", "/work", "/work/sub"],
  files: ["/work/plan.amsq", "/work/other.amsq", "/work/sub/inner.amsq"],
};

const settle = (page, ms = 200) => page.waitForTimeout(ms);

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await openWorkedExample(page);
  await page.mouse.move(800, 995);

  // ⚠ Installed only while the chooser is being asked: with a Tauri global present the app takes
  // its desktop paths, and Print / plot below is opened as the web build opens it.
  const installFake = () => page.evaluate((disk) => {
    const dirs = new Set(disk.dirs);
    const files = new Set(disk.files);
    const parentOf = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
    const entry = (path, isDir) => ({ name: path.split("/").pop(), path, isDir, size: 10, modified: 0, hidden: false });
    globalThis.__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      unregisterCallback: () => {},
      invoke: async (cmd, args = {}) => {
        (globalThis.__invoked ??= []).push(cmd);
        switch (cmd) {
          // The SYSTEM's save window (`@tauri-apps/plugin-dialog`), answered as a cancel.
          case "plugin:dialog|save":
            return null;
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
  const removeFake = () => page.evaluate(() => { delete globalThis.__TAURI_INTERNALS__; });
  await installFake();

  const ask = async (req) => {
    await page.evaluate(async (r) => {
      const mod = await import("/src/common/fileDialogRequest.ts");
      globalThis.__chooserAnswer = "pending";
      void mod.requestFilePaths(r).then((v) => {
        globalThis.__chooserAnswer = v;
      });
    }, req);
    await page.waitForSelector(".filedlg .filedlg-row", { timeout: 10000 });
    await settle(page, 300);
  };

  const here = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return { key: "body", name: "body", tag: "body", chooser: false, grid: false, preview: false };
      const path = [];
      for (let n = a; n && n !== document.body; n = n.parentElement) path.unshift([...(n.parentElement?.children ?? [])].indexOf(n));
      return {
        key: path.join("."),
        name: (a.getAttribute("aria-label") || a.getAttribute("title") || a.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40),
        tag: a.tagName.toLowerCase() + (a.getAttribute("role") ? `[${a.getAttribute("role")}]` : ""),
        chooser: !!a.closest(".filedlg"),
        grid: !!a.closest(".grid-root"),
        preview: !!a.closest('[aria-label="Output preview"]'),
      };
    });

  /** The chooser's Tab stops, as a browser visits them (one per radio group). */
  const stops = () =>
    page.evaluate(() => {
      const root = document.querySelector(".filedlg");
      if (!root) return -1;
      return [...root.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]')].filter((el) => {
        if (el.disabled || el.tabIndex < 0 || el.closest("[inert]") || el.getClientRects().length === 0) return false;
        return getComputedStyle(el).visibility !== "hidden";
      }).length;
    });

  /** Tab then Shift+Tab, n+2 presses each: never out of the chooser, every stop reached. */
  const walk = async (label) => {
    const n = await stops();
    expect(n > 3, `[${label}] the chooser has controls to Tab to (${n})`);
    const seen = new Set();
    let escaped = null;
    for (const shift of [false, true]) {
      for (let i = 0; i < n + 2; i++) {
        await page.keyboard.press(shift ? "Shift+Tab" : "Tab");
        const h = await here();
        if (!h.chooser && !escaped) escaped = `${shift ? "Shift+Tab" : "Tab"} ${i + 1} → ${h.tag} "${h.name}"${h.preview ? " (in the preview underneath)" : ""}`;
        if (h.chooser) seen.add(h.key);
      }
    }
    expect(!escaped, `[${label}] ⛔ Tab and Shift+Tab never leave the chooser${escaped ? ` (left: ${escaped})` : ""}`);
    expect(seen.size >= n, `[${label}] every control is reached by Tab (${seen.size} of ${n})`);
  };

  // ── 1. The chooser is announced as a modal, named by its title ───────────────────────────────
  const OPEN = { mode: "open", title: "Open schedule", formats: [{ label: "Sequence", extensions: ["amsq"] }], startDir: "/work" };
  await page.evaluate(() => document.querySelector(".grid-root")?.focus());
  expect((await here()).grid, "focus starts on the grid");
  await ask(OPEN);
  const role = await page.evaluate(() => {
    const d = document.querySelector(".filedlg");
    return { role: d?.getAttribute("role"), modal: d?.getAttribute("aria-modal"), name: d?.getAttribute("aria-label") };
  });
  console.log(`chooser: ${JSON.stringify(role)}`);
  expect(role.role === "dialog" && role.modal === "true" && role.name === "Open schedule", "⛔ the chooser is role=dialog, aria-modal=true, named by its title");

  // ── 2. Open: focus goes IN (to the file list), stays in, Esc closes, focus comes back ────────
  const at0 = await here();
  expect(at0.chooser && at0.tag === "div[listbox]", `⛔ Open: focus lands INSIDE, on the file list (on ${at0.tag} "${at0.name}")`);
  await walk("Open");
  await shot("a11y-chooser-open");
  await page.keyboard.press("Escape");
  await settle(page, 250);
  expect((await page.locator(".filedlg").count()) === 0, "[Open] Esc closes it");
  expect((await page.evaluate(() => globalThis.__chooserAnswer)) === null, "[Open] …as a cancel");
  const back = await here();
  expect(back.grid, `[Open] ⛔ focus comes BACK to the grid it was opened from (on ${back.tag} "${back.name}")`);

  // ── 3. Save: focus goes to the NAME field, with its text selected ────────────────────────────
  await ask({ mode: "save", title: "Save schedule", formats: [{ label: "Sequence", extensions: ["amsq"] }], startDir: "/work", defaultName: "plan copy.amsq" });
  const s0 = await here();
  const selected = await page.evaluate(() => {
    const el = document.activeElement;
    return el instanceof HTMLInputElement ? el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0) : null;
  });
  expect(s0.chooser && s0.name === "File name", `Save: focus lands on the name field (on ${s0.tag} "${s0.name}")`);
  expect(selected === "plan copy.amsq", `…with the name selected, ready to type over (${JSON.stringify(selected)})`);
  await walk("Save");
  await page.keyboard.press("Escape");
  await settle(page, 250);
  expect((await here()).grid, "[Save] focus comes back to the grid");

  // ── 4. OVER Print / plot: the chooser keeps Tab; the preview underneath does not take it ─────
  await removeFake();
  await page.evaluate(() => document.querySelector(".grid-root")?.focus());
  await menu(page, "File", "Print / plot…");
  const preview = await page.locator('[aria-label="Output preview"]').waitFor({ state: "visible", timeout: 5000 }).then(() => true, () => false);
  expect(preview, "Print / plot opens (File ▸ Print / plot…)");
  if (preview) {
    await settle(page, 400);
    await installFake();
    await ask({ mode: "save", title: "Save plot", formats: [{ label: "PDF", extensions: ["pdf"] }], startDir: "/work", defaultName: "plot.pdf" });
    const p0 = await here();
    expect(p0.chooser, `over the preview: focus lands in the chooser (on ${p0.tag} "${p0.name}")`);
    await walk("Save over Print / plot");
    await shot("a11y-chooser-over-preview");
    await page.keyboard.press("Escape");
    await settle(page, 250);
    expect((await page.locator(".filedlg").count()) === 0, "[over the preview] Esc closes the chooser…");
    expect((await page.locator('[aria-label="Output preview"]').count()) === 1, "…and only the chooser");
    const p1 = await here();
    expect(p1.preview, `…and focus goes back into the preview it was opened over (on ${p1.tag} "${p1.name}")`);
    await page.keyboard.press("Escape");
    await settle(page, 250);
  }

  // ── 5. Help ▸ Licence ▸ Save a copy: the SYSTEM's save window, not this chooser ─────────────────
  // ⚠ Draft's in-app chooser opened BEHIND its Help dialog (2026-10-07), so the licensing module
  // gave hosts `--lic-help-z`. Sequence leaves it unset ON THIS PREMISE: its "Save a copy" asks the
  // system's save window — its own window, above every layer of the page — and mounts no chooser
  // here at all. `theme/popupStacking.test.ts` holds the decision; this drives it.
  await removeFake();
  await page.evaluate(() => document.querySelector(".grid-root")?.focus());
  await menu(page, "Help", "License…");
  const help = await page.locator('.lic-overlay.lic-help[aria-modal="true"]').waitFor({ state: "visible", timeout: 5000 }).then(() => true, () => false);
  expect(help, "Help ▸ License… opens, carrying the module's lic-help layer");
  if (help) {
    await settle(page, 300);
    await installFake();
    await page.evaluate(() => { globalThis.__invoked = []; });
    await page.locator(".lic-overlay.lic-help").getByRole("button", { name: /^Save a copy/ }).click();
    await settle(page, 600);
    const after = await page.evaluate(() => ({
      invoked: globalThis.__invoked,
      choosers: document.querySelectorAll(".filedlg").length,
      helpOpen: document.querySelectorAll(".lic-overlay.lic-help").length,
      focusInHelp: !!document.activeElement?.closest(".lic-overlay.lic-help"),
    }));
    console.log(`Save a copy: ${JSON.stringify(after)}`);
    expect(after.invoked.includes("plugin:dialog|save"), `[Help ▸ Save a copy] ⛔ asks the SYSTEM's save window (asked: ${after.invoked.join(", ") || "nothing"})`);
    expect(after.choosers === 0, `[Help ▸ Save a copy] ⛔ and mounts no in-app chooser for the Help dialog to cover (${after.choosers})`);
    expect(after.helpOpen === 1 && after.focusInHelp, "[Help ▸ Save a copy] cancelled: the licence is still open, with focus in it");
    await removeFake();
    await page.keyboard.press("Escape");
    await settle(page, 250);
    expect((await page.locator(".lic-overlay.lic-help").count()) === 0, "[Help] Esc closes the licence");
  }

  await removeFake();
  expect(errors.length === 0, `no console errors (${errors.slice(0, 3).join(" | ")})`);
};
