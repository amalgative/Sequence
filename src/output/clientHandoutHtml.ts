import type { Sheet } from "../model/sheet";
import { defaultMoodboardLayout } from "../model/moodboard";
import type { DashboardData } from "../engine/dashboard";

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
      <section class="section">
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
        return `<article class="board-card">
          ${
            imgSrc
              ? `<button type="button" class="board-thumb" data-lightbox-src="${escapeHtml(imgSrc)}" data-lightbox-title="${escapeHtml(title)}">
                   <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(title)}" loading="lazy" style="object-fit:${escapeHtml(box?.imageFit ?? "cover")};object-position:${escapeHtml(box?.imagePosition ?? "center")};" />
                 </button>`
              : ""
          }
          <div class="board-body">
            <div class="board-top">
              <h3>${escapeHtml(title)}</h3>
              ${approvalBadgeHtml(box?.approval)}
            </div>
            ${notes ? `<p>${escapeHtml(notes)}</p>` : ""}
            ${cat ? `<span class="tag">${escapeHtml(cat)}</span>` : ""}
          </div>
        </article>`;
      })
      .join("\n");

    if (swatchesHtml || cardsHtml) {
      sections.push(`
      <section class="section">
        <div class="section-head">
          <h2>${escapeHtml(input.moodboardSheet.name || "Material & Concept Board")}</h2>
          <span>${mb.swatches.length} swatches · ${input.moodboardSheet.rows.length} cards</span>
        </div>
        ${swatchesHtml ? `<div class="swatch-grid">${swatchesHtml}</div>` : ""}
        ${cardsHtml ? `<div class="card-grid">${cardsHtml}</div>` : ""}
      </section>`);
    }
  }

  // 3. Vector Schedule SVG
  if (input.scheduleSvg) {
    sections.push(`
    <section class="section">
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
    background: #ffffff;
    border: 1px solid #e2dcd2;
    border-radius: 14px;
    padding: 32px 36px;
    box-shadow: 0 10px 28px rgba(28, 24, 20, 0.06);
    margin-bottom: 28px;
  }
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
  .stamp { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; border: 1px solid; white-space: nowrap; }
  .tag { align-self: flex-start; font-size: 10px; padding: 1px 7px; border-radius: 999px; border: 1px solid #e2dcd2; color: #615b52; }
  .timeline-frame { background: #ffffff; border: 1px solid #e2dcd2; border-radius: 10px; padding: 12px; overflow: auto; }
  .timeline-frame svg { width: 100%; height: auto; display: block; }
  .lb { position: fixed; inset: 0; background: rgba(15, 14, 12, 0.78); display: none; align-items: center; justify-content: center; padding: 24px; z-index: 50; }
  .lb.open { display: flex; }
  .lb-inner { background: #ffffff; padding: 14px; border-radius: 12px; max-width: 90vw; max-height: 90vh; display: flex; flex-direction: column; gap: 8px; }
  .lb-inner img { max-width: 84vw; max-height: 76vh; object-fit: contain; border-radius: 6px; }
  .lb-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 13px; font-weight: 600; }
  .lb-close { border: 1px solid #e2dcd2; background: #f7f4ee; border-radius: 6px; padding: 4px 10px; cursor: pointer; }
  @media print {
    body { background: #fff; }
    .cover, .board-card, .kpi-card, .panel, .timeline-frame { box-shadow: none; break-inside: avoid; }
    .lb { display: none !important; }
  }
</style>
</head>
<body>
  <main class="wrap">
    <header class="cover">
      ${logoSrc ? `<img class="cover-logo" src="${escapeHtml(logoSrc)}" alt="${escapeHtml(client)}" />` : ""}
      <div class="cover-eyebrow">${escapeHtml(client)}</div>
      <h1>${escapeHtml(input.title)}</h1>
      <p class="cover-sub">${escapeHtml(subtitle)}</p>
      <div class="cover-meta">
        <span>Generated ${escapeHtml(input.generatedDate)}</span>
        <span>Amalgative Sequence</span>
      </div>
    </header>
    ${sections.join("\n")}
  </main>
  <div id="lb" class="lb" role="dialog" aria-modal="true" aria-label="Image preview">
    <div class="lb-inner">
      <div class="lb-bar"><span id="lb-title"></span><button type="button" id="lb-close" class="lb-close">Close</button></div>
      <img id="lb-img" alt="" />
    </div>
  </div>
  <script>
    (function(){
      var lb = document.getElementById("lb");
      var img = document.getElementById("lb-img");
      var ttl = document.getElementById("lb-title");
      function close(){ lb.classList.remove("open"); img.removeAttribute("src"); }
      document.addEventListener("click", function(e){
        var btn = e.target.closest("[data-lightbox-src]");
        if (btn) {
          img.src = btn.getAttribute("data-lightbox-src") || "";
          ttl.textContent = btn.getAttribute("data-lightbox-title") || "";
          lb.classList.add("open");
          return;
        }
        if (e.target === lb || e.target.id === "lb-close") close();
      });
      document.addEventListener("keydown", function(e){ if (e.key === "Escape") close(); });
    })();
  </script>
</body>
</html>`;
}
