/**
 * PROBE — Copy Gantt as image, and the Gantt as a PNG at a chosen width (2026-10-06).
 *
 *   PORT=1483 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/gantt-image.steps.mjs --port 1483
 *
 * On the Worked example, through the menus a person uses:
 *   1. Edit ▸ Copy Gantt as image, with clipboard permission GRANTED: the notice says what was copied
 *      ("Copied N rows, … , W×H"); the clipboard is READ BACK and holds a real PNG (magic bytes) whose
 *      IHDR size is the W×H the notice claimed. Written beside the shots, to LOOK at.
 *   2. The fallback: the same copy with the clipboard REFUSING (`write` throws NotAllowedError, as a
 *      browser does outside a gesture). It must not fail silently — the result panel says why and
 *      offers the picture to save, and the saved bytes are a PNG.
 *   3. File ▸ Export ▸ Gantt as PNG… at the default 1920: the download is a PNG exactly 1920 wide.
 *   4. The same dialog at 1280, whole programme, every row, grid columns on, app colours: 1280 wide,
 *      and its ground is the app's own background colour, not paper white.
 *
 * ⚠ The IHDR is read straight from the bytes (width and height are the first two big-endian words
 * after the 8-byte signature and the chunk header), so "1920 wide" is the FILE's claim, not the app's.
 */
import { openWorkedExample, resultText, saveFromResult, tidy, collectErrors, menu } from "./sweep-lib.mjs";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = (b) => b.length > 24 && b.subarray(0, 8).equals(PNG_MAGIC) && b.subarray(12, 16).toString("latin1") === "IHDR";
const ihdr = (b) => ({ width: b.readUInt32BE(16), height: b.readUInt32BE(20) });

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  const shots = process.env.SHOTS_DIR ?? "/tmp/sequence-shots";
  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync(shots, { recursive: true });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(page.url()).origin });
  await openWorkedExample(page);
  await page.waitForSelector("canvas", { timeout: 10000 }).catch(() => {});
  const rowCount = await page.evaluate(() => globalThis.__sqStore.getState().sheet.rows.length);

  // ---- 1. Copy, clipboard granted -------------------------------------------------------------
  await menu(page, "Edit", "Copy Gantt as image");
  const notice = page.locator("[data-transient-notice]");
  await notice.waitFor({ state: "visible", timeout: 20000 }).catch(() => {});
  const said = (await notice.innerText().catch(() => "")) ?? "";
  const m = /^Copied (\d+) rows?, (.+?), (\d+)×(\d+)\./.exec(said);
  expect(!!m, `the notice says what was copied: ${JSON.stringify(said)}`);
  await shot("copy-notice");
  const clip = await page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    for (const it of items) {
      if (!it.types.includes("image/png")) continue;
      const b = new Uint8Array(await (await it.getType("image/png")).arrayBuffer());
      let s = "";
      for (const x of b) s += String.fromCharCode(x);
      return { types: it.types, b64: btoa(s) };
    }
    return { types: items.flatMap((i) => i.types), b64: null };
  });
  expect(clip.b64 !== null, `the clipboard holds an image/png (types: ${clip.types.join(", ")})`);
  if (clip.b64 && m) {
    const bytes = Buffer.from(clip.b64, "base64");
    expect(isPng(bytes), `the clipboard's bytes are a PNG (${bytes.length} bytes)`);
    const size = ihdr(bytes);
    expect(size.width === Number(m[3]) && size.height === Number(m[4]), `the PNG is the ${m[3]}×${m[4]} the notice claimed (file says ${size.width}×${size.height})`);
    expect(Number(m[1]) > 0 && Number(m[1]) <= rowCount, `${m[1]} rows of the view (sheet has ${rowCount})`);
    writeFileSync(`${shots}/gantt-copy.png`, bytes);
    console.log(`copied image written to ${shots}/gantt-copy.png`);

    // ---- 1b. A multi-bar selection is screen state: the picture must not carry its ring ---------
    await tidy(page);
    const picked = await page.evaluate(() => {
      const st = globalThis.__sqStore.getState();
      const ids = st.sheet.rows.slice(1, 4).map((r) => r.id);
      st.setSelection({ rowId: ids[0], columnId: st.sheet.columns[0].id, rows: ids });
      return ids.length;
    });
    await page.waitForTimeout(300);
    await shot("selection-before-copy");
    // ⚠ Clear the clipboard and the old notice first — otherwise step 1's picture and its "Copied …"
    // line would satisfy the checks below before the new copy had happened at all.
    await page.evaluate(async () => {
      await navigator.clipboard.writeText("cleared");
      globalThis.__sqNotice?.getState().dismiss();
    });
    await menu(page, "Edit", "Copy Gantt as image");
    await page.waitForFunction(() => /^Copied/.test(document.querySelector("[data-transient-notice]")?.textContent ?? ""), null, { timeout: 20000 }).catch(() => {});
    const again = await page.evaluate(async () => {
      const it = (await navigator.clipboard.read()).find((i) => i.types.includes("image/png"));
      if (!it) return null;
      const b = new Uint8Array(await (await it.getType("image/png")).arrayBuffer());
      let s = "";
      for (const x of b) s += String.fromCharCode(x);
      return btoa(s);
    });
    expect(again !== null && Buffer.from(again, "base64").equals(bytes), `with ${picked} bars selected, the copied picture is byte-identical to the unselected one — no selection ring`);
  }
  await tidy(page);

  // ---- 2. Copy, clipboard refusing -> the picture is offered to save ---------------------------
  await page.evaluate(() => {
    globalThis.__realWrite = navigator.clipboard.write.bind(navigator.clipboard);
    navigator.clipboard.write = async () => {
      throw new DOMException("Write permission denied.", "NotAllowedError");
    };
  });
  await menu(page, "Edit", "Copy Gantt as image");
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /^Save .+-gantt\.png…$/.test(b.textContent ?? "")), null, { timeout: 20000 }).catch(() => {});
  const fallbackText = (await resultText(page)) ?? "";
  expect(/refused clipboard access/.test(fallbackText) && /Save it instead/.test(fallbackText), `the refusal is SAID, with the way out: ${JSON.stringify(fallbackText.split("\n").slice(0, 3).join(" "))}`);
  const stale = (await page.locator("[data-transient-notice]").innerText().catch(() => "")) ?? "";
  expect(!/^Copied/.test(stale), `no earlier "Copied …" notice sits beside the refusal (${JSON.stringify(stale)})`);
  await shot("copy-refused-fallback");
  const saved = await saveFromResult(page);
  expect(saved !== null && isPng(saved.bytes), `the fallback's Save writes a PNG (${saved?.name}, ${saved?.bytes.length} bytes)`);
  await page.evaluate(() => {
    navigator.clipboard.write = globalThis.__realWrite;
  });
  await tidy(page);

  // ---- 3. Export at 1920 ----------------------------------------------------------------------
  const exportAt = async (label, setup) => {
    await menu(page, "File", "Export", "Gantt as PNG…");
    const dialog = page.locator("[data-gantt-image-dialog]");
    await dialog.waitFor({ state: "visible", timeout: 5000 });
    if (setup) await setup(dialog);
    await shot(`export-dialog-${label}`);
    const dl = page.waitForEvent("download", { timeout: 20000 }).catch(() => null);
    await page.getByRole("button", { name: "Save PNG…" }).click();
    const file = await dl;
    const path = file ? await file.path().catch(() => null) : null;
    const { readFileSync } = await import("node:fs");
    const bytes = path ? readFileSync(path) : null;
    if (bytes) writeFileSync(`${shots}/gantt-export-${label}.png`, bytes);
    await page.waitForTimeout(300);
    const note = (await notice.innerText().catch(() => "")) ?? "";
    return { name: file?.suggestedFilename() ?? null, bytes, note };
  };

  const hd = await exportAt("1920");
  expect(hd.bytes !== null && isPng(hd.bytes), `Export at 1920: a PNG downloaded (${hd.name})`);
  if (hd.bytes) expect(ihdr(hd.bytes).width === 1920, `Export at 1920: the file is 1920 wide (${ihdr(hd.bytes).width}×${ihdr(hd.bytes).height})`);
  expect(/downloaded .+-gantt\.png/.test(hd.note), `the notice says where it went: ${JSON.stringify(hd.note)}`);

  // ---- 4. 1280, whole programme, every row, grid, app colours ----------------------------------
  const wide = await exportAt("1280-all-grid-app", async (d) => {
    await d.getByLabel("1280").check();
    await d.getByLabel("Whole programme").check();
    await d.getByLabel("Every row").check();
    await d.getByLabel("Match the app").check();
    await d.getByLabel("Grid columns").check();
  });
  expect(wide.bytes !== null && isPng(wide.bytes), `Export 1280/all/grid/app: a PNG downloaded (${wide.name})`);
  if (wide.bytes && hd.bytes) {
    const w = ihdr(wide.bytes);
    expect(w.width === 1280, `1280 wide (${w.width}×${w.height})`);
  }
  if (wide.bytes) {
    // The ground: decode the top-left pixel through the page's own decoder.
    const corner = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const x = c.getContext("2d");
      x.drawImage(img, 0, 0);
      const app = getComputedStyle(document.documentElement).getPropertyValue("--bg-app").trim();
      return { px: [...x.getImageData(2, 2, 1, 1).data], app };
    }, wide.bytes.toString("base64"));
    const hex = "#" + corner.px.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("");
    expect(hex === corner.app.toLowerCase(), `app colours: the ground is the app's own ${corner.app}, read ${hex}`);
    expect(hex !== "#ffffff", "control: and not paper white");
  }

  const newErr = errors.filter((e) => !/Write permission denied/.test(e));
  expect(newErr.length === 0, `no console errors${newErr.length ? ` — ${newErr.join(" / ")}` : ""}`);
};
