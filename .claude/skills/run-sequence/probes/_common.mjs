/**
 * Shared steps for the probes in this directory — each one is a `drive.mjs` steps file:
 *
 *   node .claude/skills/run-sequence/scripts/drive.mjs .claude/skills/run-sequence/probes/<probe>.mjs --port <N>
 *
 * Written 2026-09-28 for the five defects the amalgative.com Sequence hero found.
 */
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import zlib from "node:zlib";

/** The licence gate, passed the way a person passes it. A no-op once accepted. */
export async function passGate(page) {
  await page.waitForTimeout(800);
  const gate = page.locator(".eula-scroll");
  if (!(await gate.count())) return;
  await gate.first().evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await page.locator("input[type=checkbox]").first().check();
  await page.getByRole("button", { name: /agree and continue/i }).click();
  await page.waitForTimeout(800);
}

/**
 * A two-phase programme as Schedule XML — the shape the hero imported: summaries carry NO
 * `<Duration>`, so the importer leaves whatever it leaves in their cells, and every date is the
 * engine's. On the default Mon–Fri calendar from Mon 5 Jan 2026:
 *   Groundworks  = Dig 5d (Mon 5 – Fri 9) + Pour 3d FS (Mon 12 – Wed 14)  → 8 working days
 *   Frame        = Erect 10d FS from Pour (Thu 15 – Wed 28)               → 10 working days
 */
export function twoPhaseXml({ lastName = "Erect", lastDays = 10 } = {}) {
  const task = (uid, name, level, hours, pred) =>
    `<Task><UID>${uid}</UID><ID>${uid}</ID><Name>${name}</Name><OutlineLevel>${level}</OutlineLevel>` +
    `<Summary>${level === 1 ? 1 : 0}</Summary><Milestone>0</Milestone>` +
    (hours === null ? "" : `<Duration>PT${hours}H0M0S</Duration>`) +
    (pred ? `<PredecessorLink><PredecessorUID>${pred}</PredecessorUID><Type>1</Type><LinkLag>0</LinkLag><LagFormat>7</LagFormat></PredecessorLink>` : "") +
    `</Task>`;
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Project xmlns="http://schemas.microsoft.com/project"><Name>Probe programme</Name>',
    "<StartDate>2026-01-05T08:00:00</StartDate><HoursPerDay>8</HoursPerDay><Tasks>",
    task(1, "Groundworks", 1, null),
    task(2, "Dig", 2, 40),
    task(3, "Pour", 2, 24, 2),
    task(4, "Frame", 1, null),
    task(5, lastName, 2, lastDays * 8, 3),
    "</Tasks></Project>",
  ].join("\n");
}

/** Write text to a fresh temp file and return its path — for a real file chooser. */
export function tempFile(name, text) {
  const dir = mkdtempSync(join(tmpdir(), "sq-probe-"));
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
}

/** File ▸ Import ▸ <label>, answered with `path` through the real file chooser. */
export async function importThroughMenu(page, label, path) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByText("Import", { exact: false }).first().hover(); // submenus open on HOVER
  await page.waitForTimeout(350);
  const chooser = page.waitForEvent("filechooser", { timeout: 5000 });
  await page.getByText(label).first().click();
  await (await chooser).setFiles(path);
  await page.waitForTimeout(1200);
}

/** The text of the grid cell at the row whose first cell is `rowName`, in the column headed `header`. */
export async function gridCell(page, rowName, header) {
  return page.evaluate(
    ([rowName, header]) => {
      const heads = [...document.querySelectorAll('[role="columnheader"]')];
      const h = heads.find((e) => (e.textContent ?? "").trim().startsWith(header));
      if (!h) return { error: `no column headed ${header}` };
      const col = h.getAttribute("aria-colindex");
      for (const row of document.querySelectorAll('[role="row"]')) {
        const cells = [...row.querySelectorAll('[role="gridcell"]')];
        const name = cells.find((c) => c.getAttribute("aria-colindex") === "2");
        // ⚠ A summary's name cell carries its fold glyph (▾/▸) before the name.
        if (!name || (name.textContent ?? "").replace(/^[\s▾▸]+/, "").trim() !== rowName) continue;
        const cell = cells.find((c) => c.getAttribute("aria-colindex") === col);
        return { text: (cell?.textContent ?? "").trim(), readonly: cell?.getAttribute("aria-readonly") === "true" };
      }
      return { error: `no row named ${rowName}` };
    },
    [rowName, header],
  );
}

/**
 * A chain of milestones a fortnight apart after a long first task, the spacing of the hero's
 * key dates: Start (Mon 5 Jan 2026) → 140d → Frame topped out → 10d → Building watertight → 10d →
 * Permanent power on → 120d → Practical completion. No summaries, so the map shows milestones only.
 */
export function milestoneChainXml() {
  const rows = [
    ["Start", 0], ["Structure", 140], ["Frame topped out", 0], ["Roof and walls", 10], ["Building watertight", 0],
    ["Power works", 10], ["Permanent power on", 0], ["Fit-out", 120], ["Practical completion", 0],
  ];
  const tasks = rows.map(([name, d], i) =>
    `<Task><UID>${i + 1}</UID><ID>${i + 1}</ID><Name>${name}</Name><OutlineLevel>1</OutlineLevel><Summary>0</Summary>` +
    `<Milestone>${d === 0 ? 1 : 0}</Milestone><Duration>PT${d * 8}H0M0S</Duration>` +
    (i ? `<PredecessorLink><PredecessorUID>${i}</PredecessorUID><Type>1</Type><LinkLag>0</LinkLag><LagFormat>7</LagFormat></PredecessorLink>` : "") +
    `</Task>`,
  );
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Project xmlns="http://schemas.microsoft.com/project"><Name>Key dates probe</Name>',
    "<StartDate>2026-01-05T08:00:00</StartDate><HoursPerDay>8</HoursPerDay><Tasks>",
    ...tasks,
    "</Tasks></Project>",
  ].join("\n");
}

/** A solid-colour PNG, `w` × `h` — a real picture for a real file chooser, with no fixture file. */
export function solidPng(w, h, [r, g, b] = [70, 110, 160]) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([r, g, b], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
