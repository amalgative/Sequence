import type { Sheet } from "../model/sheet";
import { collectMoodboardMaterialLegend, defaultMoodboardLayout } from "../model/moodboard";
import type { DashboardData } from "../engine/dashboard";
import { encodeQr } from "./qrEncode";
import { validateQrInviteUrl } from "./qrInviteCard";

export interface ClientHandoutInput {
  readonly title: string;
  readonly clientName?: string;
  readonly subtitle?: string;
  readonly logoDataUrl?: string | null;
  readonly generatedDate: string;
  readonly moodboardSheet?: Sheet | null;
  readonly scheduleSheet?: Sheet | null;
  readonly scheduleSvg?: string | null;
  readonly dashboard?: DashboardData | null;
  readonly composedSheetSvgs?: readonly string[];
  /** Optional safe review/room URL rendered as an inline vector QR badge on the cover. */
  readonly qrUrl?: string | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeImageSrc(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml|avif);/i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

function approvalBadgeHtml(approval?: "approved" | "revise" | "hold"): string {
  if (!approval) return "";
  const map = {
    approved: { label: "Approved", bg: "#dcfce7", fg: "#15803d", border: "#86efac" },
    revise: { label: "Revise", bg: "#fef3c7", fg: "#b45309", border: "#fcd34d" },
    hold: { label: "Hold", bg: "#fee2e2", fg: "#b91c1c", border: "#fca5a5" },
  }[approval];
  return `<span class="stamp" style="background:${map.bg};color:${map.fg};border-color:${map.border}">${escapeHtml(map.label)}</span>`;
}

/**
 * Compile a self-contained, zero-dependency interactive HTML client review package
 * combining branded cover metadata, tactile mood board cards & material swatches with
 * click-to-zoom lightbox, Executive KPIs, and vector schedule timeline SVG.
 */
export function buildClientHandoutHtml(input: ClientHandoutInput): string {
  const client = input.clientName?.trim() || "Amalgative Sequence";
  const subtitle = input.subtitle?.trim() || "Client Review Package";
  const logoSrc = safeImageSrc(input.logoDataUrl);
  const coverQrHtml = (() => {
    const raw = input.qrUrl?.trim();
    if (!raw) return "";
    const valid = validateQrInviteUrl(raw);
    if ("error" in valid) return "";
    const qr = encodeQr(valid.url);
    const cell = 3;
    const quiet = 6;
    const dim = qr.size * cell + quiet * 2;
    const parts: string[] = [];
    for (let r = 0; r < qr.size; r++) {
      const row = qr.modules[r]!;
      for (let c = 0; c < qr.size; c++) {
        if (row[c]) parts.push(`M${quiet + c * cell},${quiet + r * cell}h${cell}v${cell}h-${cell}z`);
      }
    }
    return `<div class="cover-qr" data-handout-qr title="${escapeHtml(valid.url)}">
      <svg viewBox="0 0 ${dim} ${dim}" width="72" height="72" role="img" aria-label="QR link to live room">
        <rect width="${dim}" height="${dim}" fill="#ffffff" rx="4"/>
        <path d="${parts.join("")}" fill="#111827"/>
      </svg>
      <span>Scan to open live room</span>
    </div>`;
  })();

  const sections: string[] = [];

  // 1. Executive KPIs & Breakdown
  if (input.dashboard && input.dashboard.widgets.length > 0) {
    const metrics = input.dashboard.widgets.filter((w) => w.data.kind === "metric");
    const charts = input.dashboard.widgets.filter(
      (w) => w.data.kind === "chart" && w.data.labels.length > 0 && (w.data.series[0]?.values.length ?? 0) > 0,
    );

    const kpiHtml = metrics
      .map((w) => {
        if (w.data.kind !== "metric") return "";
        return `<div class="kpi-card">
          <div class="kpi-title">${escapeHtml(w.title || w.data.label)}</div>
          <div class="kpi-val">${escapeHtml(w.data.value || "—")}</div>
          <div class="kpi-sub">${escapeHtml(w.data.label)}</div>
        </div>`;
      })
      .join("\n");

    const chartHtml = charts
      .slice(0, 2)
      .map((w) => {
        if (w.data.kind !== "chart") return "";
        const vals = w.data.series[0]?.values ?? [];
        const maxVal = Math.max(1, ...vals.filter((v) => Number.isFinite(v)));
        const bars = w.data.labels
          .map((lbl, idx) => {
            const v = vals[idx] ?? 0;
            const pct = Math.max(4, Math.min(100, Math.round((v / maxVal) * 100)));
            return `<div class="bar-row">
              <div class="bar-label">${escapeHtml(lbl)}</div>
              <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
              <div class="bar-num">${escapeHtml(String(v))}</div>
            </div>`;
          })
          .join("");
        return `<div class="panel"><h3>${escapeHtml(w.title || "Breakdown")}</h3>${bars}</div>`;
      })
      .join("\n");

    if (kpiHtml || chartHtml) {
      sections.push(`
      <section class="section" data-section-kind="overview">
        <div class="section-head">
          <h2>Executive Overview</h2>
          <span>${escapeHtml(input.dashboard.scope || "")}</span>
        </div>
        ${kpiHtml ? `<div class="kpi-grid">${kpiHtml}</div>` : ""}
        ${chartHtml ? `<div class="chart-grid">${chartHtml}</div>` : ""}
      </section>`);
    }
  }

  // 2. Mood Board Cards & Material Swatches
  if (input.moodboardSheet) {
    const mb = input.moodboardSheet.moodboard ?? defaultMoodboardLayout();
    const titleCol = input.moodboardSheet.columns[0];
    const notesCol = input.moodboardSheet.columns.find((c) => c !== titleCol && c.type === "text");
    const catCol = input.moodboardSheet.columns.find((c) => c !== titleCol && c.type === "dropdown");
    const mediaByRow = new Map<string, string>();
    for (const m of input.moodboardSheet.media ?? []) {
      if (!mediaByRow.has(m.rowId)) {
        const src = safeImageSrc(m.src || m.thumb);
        if (src) mediaByRow.set(m.rowId, src);
      }
    }

    const swatchesHtml = mb.swatches
      .map((sw) => {
        const tex = safeImageSrc(sw.textureUrl);
        const tallClass = sw.layout === "tall" ? " swatch-tall" : "";
        const sampleStyle = tex
          ? `background-color:${escapeHtml(sw.hex)};background-image:url('${escapeHtml(tex)}');background-size:cover;background-position:center;`
          : `background-color:${escapeHtml(sw.hex)};`;
        return `<div class="swatch-card${tallClass}">
          <div class="swatch-chip" style="${sampleStyle}"></div>
          <div class="swatch-meta">
            ${
              sw.specKey
                ? `<span class="spec-key-dark">${escapeHtml(sw.specKey)}</span>`
                : ""
            }
            <div class="swatch-name">${escapeHtml(sw.label)}</div>
            <div class="swatch-hex">${escapeHtml(sw.hex.toUpperCase())}</div>
            ${sw.spec ? `<div class="swatch-spec">${escapeHtml(sw.spec)}</div>` : ""}
          </div>
        </div>`;
      })
      .join("\n");

    const cardsHtml = input.moodboardSheet.rows
      .filter((r) => !mb.cards[String(r.id)]?.hidden)
      .map((r) => {
        const id = String(r.id);
        const box = mb.cards[id];
        const title = titleCol ? String(r.cells[titleCol.id] ?? "").trim() || "Untitled Card" : "Untitled Card";
        const notes = notesCol ? String(r.cells[notesCol.id] ?? "").trim() : "";
        const cat = catCol ? String(r.cells[catCol.id] ?? "").trim() : "";
        const imgSrc = mediaByRow.get(id);
        const curStamp = box?.approval ?? "";
        return `<article class="board-card" data-row-id="${escapeHtml(id)}" data-card-title="${escapeHtml(title)}">
          ${
            imgSrc
              ? `<button type="button" class="board-thumb" data-lightbox-src="${escapeHtml(imgSrc)}" data-lightbox-title="${escapeHtml(title)}" data-lightbox-caption="${escapeHtml(box?.caption || notes || "")}">
                   <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(title)}" loading="lazy" style="object-fit:${escapeHtml(box?.imageFit ?? "cover")};object-position:${escapeHtml(box?.imagePosition ?? "center")};" />
                 </button>`
              : ""
          }
          <div class="board-body">
            <div class="board-top">
              <h3>${box?.specKey ? `<span class="spec-key">${escapeHtml(box.specKey)}</span>` : ""}${escapeHtml(title)}</h3>
              <span class="card-stamp-slot">${approvalBadgeHtml(box?.approval)}</span>
            </div>
            ${box?.caption ? `<p class="card-caption">${escapeHtml(box.caption)}</p>` : ""}
            ${notes ? `<p>${escapeHtml(notes)}</p>` : ""}
            ${cat ? `<span class="tag">${escapeHtml(cat)}</span>` : ""}
            <div class="review-controls" data-review-card="${escapeHtml(id)}">
              <div class="review-pills">
                <button type="button" class="rv-btn${curStamp === "approved" ? " active" : ""}" data-rv="approved">Approved</button>
                <button type="button" class="rv-btn${curStamp === "revise" ? " active" : ""}" data-rv="revise">Revise</button>
                <button type="button" class="rv-btn${curStamp === "hold" ? " active" : ""}" data-rv="hold">Hold</button>
                <button type="button" class="rv-btn rv-vote" data-rv-vote="A" title="Prefer Option A">Pref A</button>
                <button type="button" class="rv-btn rv-vote" data-rv-vote="B" title="Prefer Option B">Pref B</button>
                <span class="pin-count-chip" data-pin-count="${escapeHtml(id)}" style="display:none">0 pins</span>
              </div>
              <input type="text" class="rv-note" data-rv-note placeholder="Add client note…" />
            </div>
          </div>
        </article>`;
      })
      .join("\n");

    const pinsList = mb.pins ?? [];
    const pinsHtml = pinsList.length
      ? `<div class="pin-strip" data-handout-pins>${pinsList
          .map((pin) => {
            const c = escapeHtml(pin.color || "#2e7d32");
            const code = escapeHtml(pin.code || "01");
            const label = pin.label ? `<span class="pin-text">${escapeHtml(pin.label)}</span>` : "";
            return `<span class="pin-badge"><span class="pin-pill" style="background:${c}">${code}</span>${label}</span>`;
          })
          .join("")}</div>`
      : "";

    const optionLabelA = mb.frames[0]?.title?.trim() || "Option A";
    const optionLabelB = mb.frames[1]?.title?.trim() || "Option B";
    const optionVoteHtml = mb.frames.length >= 2
      ? `<div class="option-vote-card" data-option-vote data-label-a="${escapeHtml(optionLabelA)}" data-label-b="${escapeHtml(optionLabelB)}">
          <div class="ov-title">Design Direction Vote</div>
          <div class="ov-buttons">
            <button type="button" class="ov-btn" data-ov-choice="A">Option A · ${escapeHtml(optionLabelA)}</button>
            <button type="button" class="ov-btn" data-ov-choice="B">Option B · ${escapeHtml(optionLabelB)}</button>
          </div>
          <input type="text" id="ov-note" class="rv-note" placeholder="Optional preference note…" />
        </div>`
      : "";

    if (swatchesHtml || cardsHtml || pinsHtml) {
      sections.push(`
      <section class="section" data-section-kind="moodboard">
        <div class="section-head">
          <h2>${escapeHtml(input.moodboardSheet.name || "Material & Concept Board")}</h2>
          <span>${mb.swatches.length} swatches · ${input.moodboardSheet.rows.length} cards${pinsList.length > 0 ? ` · ${pinsList.length} pin${pinsList.length === 1 ? "" : "s"}` : ""}</span>
        </div>
        ${optionVoteHtml}
        ${swatchesHtml ? `<div class="swatch-grid">${swatchesHtml}</div>` : ""}
        ${pinsHtml}
        ${cardsHtml ? `<div class="card-grid">${cardsHtml}</div>` : ""}
      </section>`);
    }

    const legendItems = collectMoodboardMaterialLegend(input.moodboardSheet);
    if (legendItems.length > 0) {
      const legendRows = legendItems
        .map(
          (item) => `<tr>
            <td><span class="spec-key${item.kind === "swatch" ? " dark" : ""}">${escapeHtml(item.code)}</span></td>
            <td><strong>${escapeHtml(item.name)}</strong></td>
            <td>${escapeHtml(item.spec || "—")}</td>
            <td>${item.hex ? `<span class="hex-dot" style="background:${escapeHtml(item.hex)}"></span>${escapeHtml(item.hex.toUpperCase())}` : "—"}</td>
            <td>${item.approval ? approvalBadgeHtml(item.approval) : "—"}</td>
          </tr>`,
        )
        .join("\n");
      sections.push(`
      <section class="section" data-section-kind="legend">
        <div class="section-head">
          <h2>Material & Finish Schedule Legend</h2>
          <span>${legendItems.length} keyed item${legendItems.length === 1 ? "" : "s"}</span>
        </div>
        <table class="legend-table">
          <thead><tr><th>Key</th><th>Item / Finish</th><th>Specification</th><th>Color</th><th>Status</th></tr></thead>
          <tbody>${legendRows}</tbody>
        </table>
      </section>`);
    }

    const costSwatches = mb.swatches.filter(
      (sw) => Boolean(sw.supplier?.trim()) || sw.unitCost !== undefined || sw.leadTimeWeeks !== undefined,
    );
    if (costSwatches.length > 0) {
      let totalUnitCost = 0;
      let maxLead = 0;
      let longLeadCount = 0;
      const suppliers = new Set<string>();
      for (const sw of costSwatches) {
        if (typeof sw.unitCost === "number" && Number.isFinite(sw.unitCost)) totalUnitCost += sw.unitCost;
        if (typeof sw.leadTimeWeeks === "number" && Number.isFinite(sw.leadTimeWeeks)) {
          if (sw.leadTimeWeeks > maxLead) maxLead = sw.leadTimeWeeks;
          if (sw.leadTimeWeeks >= 8) longLeadCount += 1;
        }
        if (sw.supplier?.trim()) suppliers.add(sw.supplier.trim().toLowerCase());
      }
      const rowsHtml = costSwatches
        .map((sw) => {
          const isLong = typeof sw.leadTimeWeeks === "number" && sw.leadTimeWeeks >= 8;
          const costCell =
            typeof sw.unitCost === "number" && Number.isFinite(sw.unitCost)
              ? `$${sw.unitCost.toFixed(2)}${sw.unit ? `/${escapeHtml(sw.unit)}` : ""}`
              : "—";
          const leadCell =
            typeof sw.leadTimeWeeks === "number" && Number.isFinite(sw.leadTimeWeeks)
              ? `${sw.leadTimeWeeks} wk${isLong ? ` <span class="stamp" style="background:#fef3c7;color:#b45309;border-color:#fcd34d">Long-Lead</span>` : ""}`
              : "—";
          return `<tr>
            <td><input type="checkbox" data-finish-approve="${escapeHtml(sw.specKey || sw.label || sw.hex)}" aria-label="Approve ${escapeHtml(sw.label || sw.hex)}" /></td>
            <td>${sw.specKey ? `<span class="spec-key dark">${escapeHtml(sw.specKey)}</span>` : "—"}</td>
            <td><strong>${escapeHtml(sw.label || sw.hex)}</strong></td>
            <td>${escapeHtml(sw.supplier || "—")}</td>
            <td>${costCell}</td>
            <td>${leadCell}</td>
          </tr>`;
        })
        .join("\n");
      sections.push(`
      <section class="section" data-section-kind="finish-cost">
        <div class="section-head">
          <h2>Finish / FF&amp;E Cost &amp; Lead Schedule</h2>
          <span>Subtotal $${totalUnitCost.toFixed(2)} · Max Lead ${maxLead}w · ${suppliers.size} supplier${suppliers.size === 1 ? "" : "s"}${longLeadCount > 0 ? ` · ${longLeadCount} long-lead` : ""}</span>
        </div>
        <table class="legend-table">
          <thead><tr><th>OK</th><th>Key</th><th>Material / Item</th><th>Supplier</th><th>Unit Cost</th><th>Lead Time</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </section>`);
    }
  }

  // 2b. Composed Architectural Sheets
  if (input.composedSheetSvgs && input.composedSheetSvgs.length > 0) {
    const sheetsHtml = input.composedSheetSvgs
      .map((svg, idx) => `<div class="timeline-frame" data-composed-sheet="${idx + 1}" title="Click to zoom sheet" style="margin-bottom:16px;cursor:zoom-in">${svg}</div>`)
      .join("\n");
    sections.push(`
    <section class="section" data-section-kind="composed-sheets">
      <div class="section-head">
        <h2>Architectural Sheets</h2>
        <span>${input.composedSheetSvgs.length} sheet${input.composedSheetSvgs.length === 1 ? "" : "s"}</span>
      </div>
      ${sheetsHtml}
    </section>`);
  }

  // 3. Vector Schedule SVG
  if (input.scheduleSvg) {
    sections.push(`
    <section class="section" data-section-kind="schedule">
      <div class="section-head">
        <h2>${escapeHtml(input.scheduleSheet?.name || "Project Schedule")}</h2>
        <span>${input.scheduleSheet ? `${input.scheduleSheet.rows.length} rows` : ""}</span>
      </div>
      <div class="timeline-frame">${input.scheduleSvg}</div>
    </section>`);
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(input.title)} — ${escapeHtml(client)}</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #f7f4ee;
    color: #1f1d1a;
    line-height: 1.5;
  }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 36px 24px 64px; }
  .cover {
    position: relative;
    background: #ffffff;
    border: 1px solid #e2dcd2;
    border-radius: 14px;
    padding: 32px 36px;
    box-shadow: 0 10px 28px rgba(28, 24, 20, 0.06);
    margin-bottom: 28px;
  }
  .cover-qr { position: absolute; top: 28px; right: 32px; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px; border: 1px solid #e2dcd2; border-radius: 8px; background: #faf8f4; font-size: 9px; color: #615b52; text-transform: uppercase; letter-spacing: 0.06em; }
  .cover-eyebrow { font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 700; color: #3d5245; margin-bottom: 8px; }
  .cover h1 { margin: 0 0 8px; font-size: 32px; letter-spacing: -0.02em; }
  .cover-sub { margin: 0; color: #615b52; font-size: 15px; }
  .cover-meta { margin-top: 16px; font-size: 12px; color: #615b52; display: flex; gap: 18px; flex-wrap: wrap; }
  .cover-logo { max-height: 44px; max-width: 180px; object-fit: contain; margin-bottom: 14px; display: block; }
  .section { margin-top: 28px; }
  .section-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 12px; border-bottom: 1px solid #e2dcd2; padding-bottom: 8px; }
  .section-head h2 { margin: 0; font-size: 18px; }
  .section-head span { font-size: 12px; color: #615b52; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-bottom: 14px; }
  .kpi-card, .panel { background: #ffffff; border: 1px solid #e2dcd2; border-radius: 10px; padding: 14px 16px; }
  .kpi-title { font-size: 12px; font-weight: 600; color: #615b52; }
  .kpi-val { font-size: 30px; font-weight: 700; letter-spacing: -0.02em; margin: 4px 0; }
  .kpi-sub { font-size: 11px; color: #615b52; }
  .chart-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
  .panel h3 { margin: 0 0 10px; font-size: 13px; }
  .bar-row { display: grid; grid-template-columns: 110px 1fr 34px; align-items: center; gap: 8px; margin: 6px 0; font-size: 12px; }
  .bar-label { color: #615b52; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar-track { height: 8px; border-radius: 999px; background: #ede8df; overflow: hidden; }
  .bar-fill { height: 100%; background: #3d5245; border-radius: 999px; }
  .bar-num { text-align: right; font-weight: 600; }
  .swatch-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; margin-bottom: 18px; }
  .swatch-card { background: #ffffff; border: 1px solid #e2dcd2; border-radius: 10px; padding: 10px; display: flex; gap: 10px; align-items: center; }
  .swatch-card.swatch-tall { flex-direction: column; align-items: stretch; padding: 0; overflow: hidden; }
  .swatch-chip { width: 46px; height: 46px; border-radius: 7px; border: 1px solid #e2dcd2; flex: 0 0 auto; }
  .swatch-tall .swatch-chip { width: 100%; height: 100px; border-radius: 0; border: 0; border-bottom: 1px solid #e2dcd2; }
  .swatch-tall .swatch-meta { padding: 4px 10px 10px; }
  .swatch-name { font-size: 12px; font-weight: 600; }
  .swatch-hex { font-size: 10px; font-family: ui-monospace, monospace; color: #615b52; }
  .swatch-spec { font-size: 10px; color: #615b52; margin-top: 2px; }
  .card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
  .board-card { background: #ffffff; border: 1px solid #e2dcd2; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 6px 18px rgba(28, 24, 20, 0.05); }
  .board-thumb { border: 0; padding: 0; background: #f3efe7; cursor: zoom-in; display: block; width: 100%; height: 158px; overflow: hidden; }
  .board-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .board-body { padding: 12px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
  .board-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; }
  .board-top h3 { margin: 0; font-size: 13px; }
  .board-body p { margin: 0; font-size: 12px; color: #615b52; }
  .card-caption { font-size: 11px; color: #3d5245; font-weight: 600; }
  .stamp { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; border: 1px solid; white-space: nowrap; }
  .tag { align-self: flex-start; font-size: 10px; padding: 1px 7px; border-radius: 999px; border: 1px solid #e2dcd2; color: #615b52; }
  .feedback-bar { margin-top: 14px; padding-top: 14px; border-top: 1px solid #e2dcd2; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .feedback-bar input { padding: 6px 10px; border-radius: 7px; border: 1px solid #d5cec2; font-size: 12px; background: #faf8f4; color: #1f1d1a; }
  .feedback-dl { border: 1px solid #3d5245; background: #3d5245; color: #ffffff; border-radius: 7px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .feedback-copy { border: 1px solid #d5cec2; background: #ffffff; color: #1f1d1a; border-radius: 7px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .rv-summary { font-size: 12px; font-weight: 600; color: #3d5245; margin-left: auto; }
  .filter-bar { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 18px; }
  .filter-pill { font-size: 12px; padding: 5px 12px; border-radius: 999px; border: 1px solid #d5cec2; background: #ffffff; color: #524d46; cursor: pointer; font-weight: 600; }
  .filter-pill.active { background: #3d5245; color: #ffffff; border-color: #3d5245; }
  .spec-key, .spec-key-dark { display: inline-block; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 999px; background: #3d5245; color: #ffffff; margin-right: 6px; vertical-align: middle; }
  .spec-key.dark, .spec-key-dark { background: #1f1d1a; }
  .pin-strip { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  .pin-badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: #ffffff; border: 1px solid #e2dcd2; font-size: 11px; color: #1f1d1a; }
  .pin-pill { display: inline-block; padding: 1px 7px; border-radius: 999px; color: #ffffff; font-weight: 700; font-size: 10px; }
  .pin-text { font-weight: 500; color: #433e37; }
  .legend-table { width: 100%; border-collapse: collapse; background: #ffffff; border: 1px solid #e2dcd2; border-radius: 10px; overflow: hidden; font-size: 12px; }
  .legend-table th, .legend-table td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #ede8df; }
  .legend-table th { background: #faf8f4; font-size: 11px; color: #615b52; text-transform: uppercase; letter-spacing: 0.05em; }
  .hex-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; border: 1px solid #d5cec2; margin-right: 6px; vertical-align: middle; }
  .review-controls { margin-top: auto; padding-top: 8px; border-top: 1px solid #f0ebe2; display: flex; flex-direction: column; gap: 6px; }
  .review-pills { display: flex; gap: 4px; flex-wrap: wrap; }
  .rv-btn { font-size: 10px; padding: 2px 7px; border-radius: 999px; border: 1px solid #dcd5c9; background: #faf8f4; color: #524d46; cursor: pointer; font-weight: 600; }
  .rv-btn.active { background: #3d5245; color: #ffffff; border-color: #3d5245; }
  .rv-note { width: 100%; padding: 5px 8px; border-radius: 6px; border: 1px solid #e2dcd2; font-size: 11px; background: #faf8f4; color: #1f1d1a; }
  .timeline-frame { background: #ffffff; border: 1px solid #e2dcd2; border-radius: 10px; padding: 12px; overflow: auto; }
  .timeline-frame svg { width: 100%; height: auto; display: block; }
  .lb { position: fixed; inset: 0; background: rgba(15, 14, 12, 0.78); display: none; align-items: center; justify-content: center; padding: 24px; z-index: 50; }
  .lb.open { display: flex; }
  .lb-inner { background: #ffffff; padding: 14px; border-radius: 12px; max-width: 92vw; max-height: 92vh; display: flex; flex-direction: column; gap: 8px; overflow: auto; }
  .lb-inner img { max-width: 84vw; max-height: 72vh; object-fit: contain; border-radius: 6px; transition: transform 0.15s ease; }
  .lb-inner img.zoomed { max-width: none; max-height: none; cursor: zoom-out; }
  .lb-stage { position: relative; display: inline-block; align-self: center; line-height: 0; }
  .lb-pin-layer { position: absolute; inset: 0; pointer-events: none; }
  .lb-stage.pin-mode img { cursor: crosshair; }
  .lb-pin-dot { position: absolute; transform: translate(-50%, -50%); width: 22px; height: 22px; border-radius: 999px; background: #c2410c; color: #fff; font-size: 10px; font-weight: 700; border: 2px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: center; cursor: pointer; pointer-events: auto; }
  .lb-pin-bar { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .lb-pin-note { flex: 1 1 200px; padding: 4px 8px; border-radius: 6px; border: 1px solid #d5cec2; font-size: 12px; background: #faf8f4; color: #1f1d1a; }
  .lb-close.active { background: #c2410c; color: #fff; border-color: #c2410c; }
  .option-vote-card { background: #ffffff; border: 1px solid #e2dcd2; border-radius: 10px; padding: 12px 14px; margin-bottom: 14px; display: flex; flex-direction: column; gap: 8px; }
  .ov-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #3d5245; }
  .ov-buttons { display: flex; gap: 8px; flex-wrap: wrap; }
  .ov-btn { border: 1px solid #d5cec2; background: #faf8f4; color: #1f1d1a; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .ov-btn.active { background: #3d5245; color: #ffffff; border-color: #3d5245; }
  .rv-btn.rv-vote.active { background: #1d4ed8; color: #ffffff; border-color: #1d4ed8; }
  .pin-count-chip { font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 999px; background: #fff7ed; color: #c2410c; border: 1px solid #fdba74; }
  .lb-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 13px; font-weight: 600; flex-wrap: wrap; }
  .lb-actions { display: inline-flex; align-items: center; gap: 6px; }
  .lb-cap { font-size: 12px; color: #615b52; margin: 0; }
  .lb-close { border: 1px solid #e2dcd2; background: #f7f4ee; border-radius: 6px; padding: 4px 10px; cursor: pointer; font-size: 12px; color: #1f1d1a; }
  @media print {
    body { background: #fff; }
    .cover { page-break-after: always; }
    .cover, .board-card, .kpi-card, .panel, .timeline-frame, .legend-table { box-shadow: none; break-inside: avoid; }
    .lb, .feedback-bar, .review-controls, .filter-bar { display: none !important; }
  }
</style>
</head>
<body>
  <main class="wrap">
    <header class="cover">
      ${coverQrHtml}
      ${logoSrc ? `<img class="cover-logo" src="${escapeHtml(logoSrc)}" alt="${escapeHtml(client)}" />` : ""}
      <div class="cover-eyebrow">${escapeHtml(client)}</div>
      <h1>${escapeHtml(input.title)}</h1>
      <p class="cover-sub">${escapeHtml(subtitle)}</p>
      <div class="cover-meta">
        <span>Issued ${escapeHtml(input.generatedDate)}</span>
        ${input.moodboardSheet ? `<span>${input.moodboardSheet.rows.length} deliverables</span>` : ""}
        ${input.scheduleSheet ? `<span>${input.scheduleSheet.rows.length} schedule items</span>` : ""}
        <span>Amalgative Sequence</span>
      </div>
      <div class="feedback-bar">
        <input type="text" id="rv-reviewer" placeholder="Your name (optional)" aria-label="Reviewer name" />
        <button type="button" id="rv-download" class="feedback-dl">Download Review Feedback (.json)</button>
        <button type="button" id="rv-copy-md" class="feedback-copy">Copy Review Summary</button>
        <span id="rv-summary" class="rv-summary">0 Approved · 0 Revise · 0 Hold</span>
      </div>
    </header>
    <nav class="filter-bar" aria-label="Section filter">
      <button type="button" class="filter-pill active" data-section-filter="all">All Sections</button>
      <button type="button" class="filter-pill" data-section-filter="overview">Overview</button>
      <button type="button" class="filter-pill" data-section-filter="moodboard">Design Board</button>
      <button type="button" class="filter-pill" data-section-filter="legend">Material Legend</button>
      <button type="button" class="filter-pill" data-section-filter="schedule">Schedule</button>
    </nav>
    ${sections.join("\n")}
  </main>
  <div id="lb" class="lb" role="dialog" aria-modal="true" aria-label="Image preview">
    <div class="lb-inner">
      <div class="lb-bar">
        <span id="lb-title"></span>
        <div class="lb-actions">
          <span id="lb-count" style="font-size:11px;color:#615b52;"></span>
          <button type="button" id="lb-prev" class="lb-close" aria-label="Previous image">← Prev</button>
          <button type="button" id="lb-next" class="lb-close" aria-label="Next image">Next →</button>
          <button type="button" id="lb-pin-mode" class="lb-close" aria-pressed="false">Drop Pin</button>
          <button type="button" id="lb-zoom" class="lb-close">Zoom 100%</button>
          <button type="button" id="lb-close" class="lb-close">Close</button>
        </div>
      </div>
      <div id="lb-pin-bar" class="lb-pin-bar" style="display:none">
        <input type="text" id="lb-pin-note" class="lb-pin-note" placeholder="Pin comment (optional) — click image to place, click pin to remove" />
      </div>
      <div id="lb-stage" class="lb-stage">
        <img id="lb-img" alt="" />
        <div id="lb-pin-layer" class="lb-pin-layer"></div>
      </div>
      <p id="lb-caption" class="lb-cap"></p>
    </div>
  </div>
  <script>
    (function(){
      var lb = document.getElementById("lb");
      var img = document.getElementById("lb-img");
      var ttl = document.getElementById("lb-title");
      var capEl = document.getElementById("lb-caption");
      var cntEl = document.getElementById("lb-count");
      var zoomBtn = document.getElementById("lb-zoom");
      var pinModeBtn = document.getElementById("lb-pin-mode");
      var pinBar = document.getElementById("lb-pin-bar");
      var pinNoteEl = document.getElementById("lb-pin-note");
      var lbStage = document.getElementById("lb-stage");
      var lbPinLayer = document.getElementById("lb-pin-layer");
      var lbItems = Array.prototype.slice.call(document.querySelectorAll("[data-lightbox-src]"));
      var lbIdx = -1;
      var zoomed = false;
      var pinMode = false;
      var state = {};
      var cardVotes = {};
      var cardPins = {};
      var optionVote = null;
      function currentRowId(){
        if (lbIdx < 0 || !lbItems[lbIdx]) return "";
        var card = lbItems[lbIdx].closest("[data-row-id]");
        return card ? (card.getAttribute("data-row-id") || "") : "";
      }
      function updatePinCountChip(rowId){
        var chip = document.querySelector('[data-pin-count="' + rowId + '"]');
        if (!chip) return;
        var count = (cardPins[rowId] || []).length;
        if (count > 0) {
          chip.style.display = "inline-block";
          chip.textContent = count + (count === 1 ? " pin" : " pins");
        } else {
          chip.style.display = "none";
        }
      }
      function renderLightboxPins(){
        if (!lbPinLayer) return;
        lbPinLayer.innerHTML = "";
        var rowId = currentRowId();
        var pins = cardPins[rowId] || [];
        pins.forEach(function(p, idx){
          var dot = document.createElement("button");
          dot.type = "button";
          dot.className = "lb-pin-dot";
          dot.textContent = String(idx + 1);
          dot.title = (p.label ? p.label + " — " : "") + "Click to remove pin";
          dot.style.left = (p.xPct * 100).toFixed(2) + "%";
          dot.style.top = (p.yPct * 100).toFixed(2) + "%";
          dot.setAttribute("data-remove-pin", String(idx));
          lbPinLayer.appendChild(dot);
        });
      }
      function setPinMode(on){
        pinMode = !!on;
        if (pinModeBtn) {
          pinModeBtn.classList.toggle("active", pinMode);
          pinModeBtn.setAttribute("aria-pressed", pinMode ? "true" : "false");
        }
        if (lbStage) lbStage.classList.toggle("pin-mode", pinMode);
        if (pinBar) pinBar.style.display = pinMode ? "flex" : "none";
      }
      function setZoom(on){
        zoomed = !!on;
        if (zoomed) img.classList.add("zoomed");
        else img.classList.remove("zoomed");
        if (zoomBtn) zoomBtn.textContent = zoomed ? "Fit Screen" : "Zoom 100%";
      }
      function openAt(idx){
        if (!lbItems.length) return;
        lbIdx = (idx + lbItems.length) % lbItems.length;
        var el = lbItems[lbIdx];
        img.src = el.getAttribute("data-lightbox-src") || "";
        ttl.textContent = el.getAttribute("data-lightbox-title") || "";
        if (capEl) capEl.textContent = el.getAttribute("data-lightbox-caption") || "";
        if (cntEl) cntEl.textContent = (lbIdx + 1) + " / " + lbItems.length;
        setZoom(false);
        renderLightboxPins();
        lb.classList.add("open");
      }
      function close(){ lb.classList.remove("open"); img.removeAttribute("src"); setZoom(false); setPinMode(false); }
      function collectFeedbackItems(){
        var items = [];
        document.querySelectorAll("[data-row-id]").forEach(function(card){
          var rowId = card.getAttribute("data-row-id");
          var title = card.getAttribute("data-card-title") || "";
          var noteEl = card.querySelector("[data-rv-note]");
          var note = noteEl ? noteEl.value.trim() : "";
          var activeBtn = card.querySelector("[data-rv].active");
          var approval = Object.prototype.hasOwnProperty.call(state, rowId)
            ? state[rowId]
            : (activeBtn ? activeBtn.getAttribute("data-rv") : undefined);
          var vote = Object.prototype.hasOwnProperty.call(cardVotes, rowId) ? cardVotes[rowId] : undefined;
          var pins = cardPins[rowId] && cardPins[rowId].length ? cardPins[rowId] : undefined;
          if (approval !== undefined || note || vote !== undefined || pins) {
            var entry = { rowId: rowId, title: title };
            if (approval !== undefined) entry.approval = approval;
            if (note) entry.note = note;
            if (vote !== undefined) entry.vote = vote;
            if (pins) entry.pins = pins.map(function(p){ return { xPct: p.xPct, yPct: p.yPct, label: p.label || "" }; });
            items.push(entry);
          }
        });
        return items;
      }
      function renderBadge(card, val) {
        var slot = card.querySelector(".card-stamp-slot");
        if (!slot) return;
        if (!val) { slot.innerHTML = ""; return; }
        var map = { approved: ["Approved", "#15803d", "#dcfce7"], revise: ["Revise", "#b45309", "#fef3c7"], hold: ["Hold", "#b91c1c", "#fee2e2"] };
        var m = map[val];
        slot.innerHTML = m ? '<span class="stamp" style="color:' + m[1] + ';background:' + m[2] + ';border-color:' + m[1] + ';">' + m[0] + '</span>' : "";
      }
      function updateSummary() {
        var app = 0, rev = 0, hold = 0;
        document.querySelectorAll("[data-row-id]").forEach(function(card){
          var activeBtn = card.querySelector("[data-rv].active");
          var v = activeBtn ? activeBtn.getAttribute("data-rv") : "";
          if (v === "approved") app++;
          else if (v === "revise") rev++;
          else if (v === "hold") hold++;
        });
        var sumEl = document.getElementById("rv-summary");
        var finishOk = document.querySelectorAll("[data-finish-approve]:checked").length;
        if (sumEl) {
          sumEl.textContent = app + " Approved · " + rev + " Revise · " + hold + " Hold" + (finishOk > 0 ? " · " + finishOk + " Finish OK" : "");
        }
      }
      updateSummary();
      document.addEventListener("change", function(e){
        if (e.target && e.target.hasAttribute && e.target.hasAttribute("data-finish-approve")) updateSummary();
      });
      document.addEventListener("click", function(e){
        var sheetEl = e.target.closest("[data-composed-sheet]");
        if (sheetEl) {
          var svgEl = sheetEl.querySelector("svg");
          if (svgEl) {
            var encoded = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgEl.outerHTML);
            img.src = encoded;
            ttl.textContent = "Architectural Sheet " + (sheetEl.getAttribute("data-composed-sheet") || "");
            if (capEl) capEl.textContent = "Click sheet to zoom · Esc to close";
            if (cntEl) cntEl.textContent = "";
            setZoom(false);
            lb.classList.add("open");
          }
          return;
        }
        var fp = e.target.closest("[data-section-filter]");
        if (fp) {
          var kind = fp.getAttribute("data-section-filter");
          document.querySelectorAll("[data-section-filter]").forEach(function(b){ b.classList.remove("active"); });
          fp.classList.add("active");
          document.querySelectorAll("[data-section-kind]").forEach(function(sec){
            sec.style.display = (kind === "all" || sec.getAttribute("data-section-kind") === kind) ? "" : "none";
          });
          return;
        }
        var rv = e.target.closest("[data-rv]");
        if (rv) {
          var card = rv.closest("[data-row-id]");
          if (!card) return;
          var rowId = card.getAttribute("data-row-id");
          var val = rv.getAttribute("data-rv");
          var same = rv.classList.contains("active");
          card.querySelectorAll("[data-rv]").forEach(function(b){ b.classList.remove("active"); });
          if (same) {
            state[rowId] = null;
            renderBadge(card, null);
          } else {
            rv.classList.add("active");
            state[rowId] = val;
            renderBadge(card, val);
          }
          updateSummary();
          return;
        }
        var ovBtn = e.target.closest("[data-ov-choice]");
        if (ovBtn) {
          var ovCard = ovBtn.closest("[data-option-vote]");
          var choice = ovBtn.getAttribute("data-ov-choice");
          var sameOv = ovBtn.classList.contains("active");
          if (ovCard) ovCard.querySelectorAll("[data-ov-choice]").forEach(function(b){ b.classList.remove("active"); });
          if (sameOv) {
            optionVote = null;
          } else {
            ovBtn.classList.add("active");
            optionVote = {
              choice: choice,
              labelA: ovCard ? (ovCard.getAttribute("data-label-a") || "Option A") : "Option A",
              labelB: ovCard ? (ovCard.getAttribute("data-label-b") || "Option B") : "Option B"
            };
          }
          return;
        }
        var rvVote = e.target.closest("[data-rv-vote]");
        if (rvVote) {
          var vCard = rvVote.closest("[data-row-id]");
          if (!vCard) return;
          var vRowId = vCard.getAttribute("data-row-id");
          var vVal = rvVote.getAttribute("data-rv-vote");
          var vSame = rvVote.classList.contains("active");
          vCard.querySelectorAll("[data-rv-vote]").forEach(function(b){ b.classList.remove("active"); });
          if (vSame) {
            cardVotes[vRowId] = null;
          } else {
            rvVote.classList.add("active");
            cardVotes[vRowId] = vVal;
          }
          return;
        }
        var rmPin = e.target.closest("[data-remove-pin]");
        if (rmPin) {
          var pRow = currentRowId();
          var rmIdx = parseInt(rmPin.getAttribute("data-remove-pin") || "-1", 10);
          if (pRow && rmIdx >= 0 && cardPins[pRow]) {
            cardPins[pRow].splice(rmIdx, 1);
            renderLightboxPins();
            updatePinCountChip(pRow);
          }
          return;
        }
        if (e.target && e.target.id === "rv-download") {
          var items = collectFeedbackItems();
          var reviewerEl = document.getElementById("rv-reviewer");
          var ovNoteEl = document.getElementById("ov-note");
          var payload = {
            format: "amalgative-client-feedback",
            version: 2,
            project: ${JSON.stringify(input.title)},
            reviewer: reviewerEl ? reviewerEl.value.trim() : "",
            exportedAt: new Date().toISOString(),
            items: items
          };
          if (optionVote) {
            payload.optionVote = {
              choice: optionVote.choice,
              labelA: optionVote.labelA,
              labelB: optionVote.labelB,
              note: ovNoteEl ? ovNoteEl.value.trim() : ""
            };
          }
          var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.setAttribute("download", ${JSON.stringify((input.title || "client-review").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-feedback.json")});
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
          return;
        }
        if (e.target && e.target.id === "rv-copy-md") {
          var cpBtn = e.target;
          var revEl = document.getElementById("rv-reviewer");
          var reviewer = revEl && revEl.value.trim() ? revEl.value.trim() : "Client Reviewer";
          var sumText = (document.getElementById("rv-summary") || {}).textContent || "";
          var lines = ["# " + ${JSON.stringify(input.title)} + " — Client Review", "Reviewer: " + reviewer, "Summary: " + sumText, ""];
          if (optionVote) {
            var ovNoteText = (document.getElementById("ov-note") || {}).value || "";
            lines.push("Design Direction Vote: Option " + optionVote.choice + " (" + (optionVote.choice === "A" ? optionVote.labelA : optionVote.labelB) + ")" + (ovNoteText.trim() ? " — " + ovNoteText.trim() : ""));
            lines.push("");
          }
          collectFeedbackItems().forEach(function(it){
            var badge = it.approval ? "[" + String(it.approval).toUpperCase() + "] " : "";
            var vTag = it.vote ? "[Pref " + it.vote + "] " : "";
            var note = it.note ? " — " + it.note : "";
            var pinCount = it.pins && it.pins.length ? " (" + it.pins.length + " pin" + (it.pins.length === 1 ? "" : "s") + ")" : "";
            lines.push("- " + badge + vTag + it.title + note + pinCount);
          });
          var mdText = lines.join("\n");
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(mdText).catch(function(){});
          } else {
            var ta = document.createElement("textarea");
            ta.value = mdText;
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand("copy"); } catch(_err) {}
            ta.remove();
          }
          var orig = cpBtn.textContent;
          cpBtn.textContent = "Copied!";
          setTimeout(function(){ cpBtn.textContent = orig; }, 1600);
          return;
        }
        var btn = e.target.closest("[data-lightbox-src]");
        if (btn) {
          openAt(lbItems.indexOf(btn));
          return;
        }
        if (e.target && e.target.id === "lb-prev") { openAt(lbIdx - 1); return; }
        if (e.target && e.target.id === "lb-next") { openAt(lbIdx + 1); return; }
        if (e.target && e.target.id === "lb-pin-mode") { setPinMode(!pinMode); return; }
        if (e.target && e.target.id === "lb-zoom") { setZoom(!zoomed); return; }
        if (e.target === img) {
          if (pinMode) {
            var rId = currentRowId();
            if (rId) {
              var rect = img.getBoundingClientRect();
              var xPct = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5;
              var yPct = rect.height > 0 ? Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) : 0.5;
              var lbl = pinNoteEl && pinNoteEl.value ? pinNoteEl.value.trim() : "";
              if (!cardPins[rId]) cardPins[rId] = [];
              cardPins[rId].push({ xPct: Number(xPct.toFixed(4)), yPct: Number(yPct.toFixed(4)), label: lbl });
              if (pinNoteEl) pinNoteEl.value = "";
              renderLightboxPins();
              updatePinCountChip(rId);
            }
            return;
          }
          setZoom(!zoomed);
          return;
        }
        if (e.target === lb || (e.target && e.target.id === "lb-close")) close();
      });
      document.addEventListener("keydown", function(e){
        if (!lb.classList.contains("open")) return;
        if (e.key === "Escape") close();
        else if (e.key === "ArrowLeft") openAt(lbIdx - 1);
        else if (e.key === "ArrowRight") openAt(lbIdx + 1);
      });
    })();
  </script>
</body>
</html>`;
}
