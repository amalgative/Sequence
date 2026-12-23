/**
 * Pure-TS vector SVG QR Invite Card generator using `encodeQr`.
 *
 * Security invariant: invite cards NEVER embed credentials, passwords, or auth tokens.
 */

import { encodeQr } from "./qrEncode";

const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "amalgative:", "amalgative-sequence:"]);
const SENSITIVE_PARAM_NAMES = new Set(["password", "pass", "pwd", "token", "secret", "key", "auth", "apikey", "api_key"]);
const SENSITIVE_PREFIXES = ["ams_", "amw_", "adm_"];

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function validateQrInviteUrl(url: string): { ok: true; url: string } | { error: string } {
  const trimmed = url.trim();
  if (!trimmed) return { error: "Invite URL is empty." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { error: "Invite URL is invalid." };
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return { error: `Unsupported protocol for QR invite: ${parsed.protocol}` };
  }
  if (parsed.username || parsed.password) {
    return { error: "QR invite URLs must not contain embedded credentials." };
  }
  for (const [k, v] of parsed.searchParams.entries()) {
    const lk = k.trim().toLowerCase();
    if (SENSITIVE_PARAM_NAMES.has(lk)) {
      return { error: `QR invite URL must not include sensitive parameter "${k}".` };
    }
    const lv = v.trim();
    if (SENSITIVE_PREFIXES.some((p) => lv.startsWith(p))) {
      return { error: "QR invite URL must not embed authentication tokens." };
    }
  }
  const hashLower = parsed.hash.toLowerCase();
  if (hashLower.includes("token=") || hashLower.includes("password=") || SENSITIVE_PREFIXES.some((p) => hashLower.includes(p))) {
    return { error: "QR invite URL must not embed tokens or passwords in fragment." };
  }
  return { ok: true, url: trimmed };
}

export interface QrInviteCardInput {
  readonly url: string;
  readonly title: string;
  readonly subtitle?: string;
}

export function buildQrInviteCardSvg(input: QrInviteCardInput): { ok: true; svg: string } | { error: string } {
  const check = validateQrInviteUrl(input.url);
  if ("error" in check) return check;

  const encoded = encodeQr(check.url);
  if (!encoded) {
    return { error: "Invite URL is too long to encode into a compact QR code." };
  }

  const n = encoded.size;
  const quiet = 4;
  const modulePx = 6;
  const qrSize = (n + quiet * 2) * modulePx;
  const padX = 28;
  const headerH = 54;
  const footerH = 44;
  const width = Math.max(280, qrSize + padX * 2);
  const height = headerH + qrSize + footerH;
  const qrX = Math.round((width - qrSize) / 2);
  const qrY = headerH;

  let path = "";
  for (let r = 0; r < n; r++) {
    const row = encoded.modules[r]!;
    for (let c = 0; c < n; c++) {
      if (row[c]) {
        const x = qrX + (c + quiet) * modulePx;
        const y = qrY + (r + quiet) * modulePx;
        path += `M${x},${y}h${modulePx}v${modulePx}h-${modulePx}z`;
      }
    }
  }

  const title = escapeXml((input.title || "Amalgative Sequence Room").slice(0, 60));
  const subtitle = escapeXml((input.subtitle || "Scan to open in Amalgative Sequence").slice(0, 80));
  const caption = check.url.length > 52 ? `${check.url.slice(0, 49)}...` : check.url;
  const captionEsc = escapeXml(caption);

  const svg = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title} QR Invite">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="14" fill="#ffffff" stroke="#d4d8dc" stroke-width="2"/>`,
    `<text x="${width / 2}" y="26" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="700" fill="#15191d">${title}</text>`,
    `<text x="${width / 2}" y="44" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="10.5" fill="#52606d">${subtitle}</text>`,
    `<rect x="${qrX}" y="${qrY}" width="${qrSize}" height="${qrSize}" rx="6" fill="#ffffff"/>`,
    `<path d="${path}" fill="#111519"/>`,
    `<text x="${width / 2}" y="${height - 20}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, monospace" font-size="9.5" fill="#52606d">${captionEsc}</text>`,
    `</svg>`,
  ].join("");

  return { ok: true, svg };
}
