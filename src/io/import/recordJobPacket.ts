/**
 * Lazy-loaded parser for Amalgative Record 1-click Job Packet `.zip` archives
 * (`renderJobPacket()` in Record's `src/app/templateLibrary.ts`).
 */

import { readZip, partText } from "./zipRead";

export interface RecordJobPacketDocument {
  readonly fileName: string;
  readonly code: string;
  readonly title: string;
  readonly slotsSummary: string;
  readonly mime: string;
  readonly bytes: Uint8Array;
}

export interface RecordJobPacketSkipped {
  readonly code: string;
  readonly reason: string;
}

export interface ParsedRecordJobPacket {
  readonly jobId: string;
  readonly jobLabel: string;
  readonly generatedAt: string;
  readonly issuedDate: string | null;
  readonly documents: readonly RecordJobPacketDocument[];
  readonly skipped: readonly RecordJobPacketSkipped[];
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function mimeForName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".docx")) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  return "application/octet-stream";
}

function cleanDocumentTitle(fileName: string, code: string): string {
  const base = fileName.replace(/^.*[\\/]/, "").replace(/\.(docx|pdf)$/i, "");
  const withoutFilled = base.replace(/\s*[—–-]\s*filled$/i, "").trim();
  if (!withoutFilled) return code || fileName;
  return withoutFilled;
}

export async function parseRecordJobPacketZip(
  base64: string,
): Promise<{ ok: true; packet: ParsedRecordJobPacket } | { ok: false; error: string }> {
  const trimmed = base64.trim();
  if (!trimmed) return { ok: false, error: "Record job packet ZIP input is empty." };

  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(trimmed);
  } catch {
    return { ok: false, error: "Record job packet ZIP payload is not valid base64." };
  }

  let zip;
  try {
    zip = await readZip(bytes);
  } catch (err) {
    return {
      ok: false,
      error: `Could not read Record job packet ZIP: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const manifest = partText(zip, "MANIFEST.txt");
  if (!manifest || !/Amalgative Record\s*[—–-]\s*Job Packet/i.test(manifest)) {
    return {
      ok: false,
      error: "ZIP archive is not an Amalgative Record Job Packet (missing expected MANIFEST.txt header).",
    };
  }

  let jobLabel = "Record Job";
  let jobId = "job";
  let generatedAt = "";
  const renderedSlotsByCode = new Map<string, string>();
  const skipped: RecordJobPacketSkipped[] = [];
  let section: "none" | "rendered" | "skipped" = "none";

  for (const rawLine of manifest.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^Job:\s*/i.test(line)) {
      const rest = line.replace(/^Job:\s*/i, "").trim();
      const jm = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(rest);
      if (jm) {
        jobLabel = jm[1]!.trim() || jobLabel;
        jobId = jm[2]!.trim() || jobId;
      } else if (rest) {
        jobLabel = rest;
        jobId = rest.toLowerCase().replace(/[^a-z0-9]+/g, "-") || jobId;
      }
      continue;
    }
    if (/^Generated:\s*/i.test(line)) {
      generatedAt = line.replace(/^Generated:\s*/i, "").trim();
      continue;
    }
    if (/^==\s*Rendered\s*==/i.test(line)) {
      section = "rendered";
      continue;
    }
    if (/^==\s*Skipped/i.test(line)) {
      section = "skipped";
      continue;
    }
    if (section === "rendered" && line.startsWith("+")) {
      const body = line.slice(1).trim();
      const rm = /^([A-Z]{2,6}-\d+[A-Z0-9-]*)\s*\(([^)]+)\)/i.exec(body);
      if (rm) {
        renderedSlotsByCode.set(rm[1]!.toUpperCase(), rm[2]!.trim());
      }
      continue;
    }
    if (section === "skipped" && line.startsWith("-")) {
      const body = line.slice(1).trim();
      const idx = body.indexOf(":");
      if (idx > 0) {
        skipped.push({
          code: body.slice(0, idx).trim(),
          reason: body.slice(idx + 1).trim(),
        });
      }
    }
  }

  const issuedDate = /^\d{4}-\d{2}-\d{2}/.test(generatedAt) ? generatedAt.slice(0, 10) : null;
  const documents: RecordJobPacketDocument[] = [];

  for (const [entryName, entryBytes] of zip.files) {
    const base = entryName.replace(/^.*[\\/]/, "");
    if (!base || /^manifest\.txt$/i.test(base)) continue;
    if (!/\.(docx|pdf)$/i.test(base)) continue;
    const codeMatch = /\b([A-Z]{2,6}-\d+[A-Z0-9-]*)\b/i.exec(base);
    const code = codeMatch ? codeMatch[1]!.toUpperCase() : base.replace(/\.(docx|pdf)$/i, "");
    const slotsSummary = renderedSlotsByCode.get(code) ?? "";
    documents.push({
      fileName: base,
      code,
      title: cleanDocumentTitle(base, code),
      slotsSummary,
      mime: mimeForName(base),
      bytes: entryBytes,
    });
  }

  if (documents.length === 0) {
    return { ok: false, error: "Record job packet ZIP contains no rendered .docx or .pdf documents." };
  }

  documents.sort((a, b) => a.fileName.localeCompare(b.fileName));
  return {
    ok: true,
    packet: {
      jobId,
      jobLabel,
      generatedAt,
      issuedDate,
      documents,
      skipped,
    },
  };
}
