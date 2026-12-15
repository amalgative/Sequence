import { downloadBlob, hasTauri, writeFileBytes } from "../ipc/commands";
import {
  fileDialogAvailable,
  requestFilePath,
  type FileFormat,
} from "../common/fileDialogRequest";

/**
 * Write a plotted artifact — PDF, SVG, PNG — to wherever the user says.
 *
 * ## ⚠⚠ Why this exists: `<a download>` DOES NOTHING on the desktop build
 *
 * The Output panel's three export buttons each did the browser thing — make a
 * blob URL, click a detached `<a download>`, revoke — and on the desktop that
 * **silently produces no file at all**. Not an error, not an empty file:
 * nothing. §12.11's exports are the app's deliverable, and they were reachable
 * only from the web build, which is the surface with no filesystem.
 *
 * ⚠ Confirmed by instrumenting the running WebKitGTK webview on `:96` rather
 * than inferred. The path RUNS and the artifact is REAL —
 * `URL.createObjectURL` returned `blob:tauri://localhost/…` for an
 * `application/pdf` of **12,683 bytes**, and the anchor was clicked with
 * `download: "Report_monthly_pack.pdf"`. The webview then discarded it. ⚠ The
 * same click in Chromium against the same build produces the download, which is
 * exactly why no test and no browser check could ever have caught this.
 *
 * ⚠ **`inDoc: false`** — the anchor is never appended to the document. That is
 * a second, independent reason for a download to be dropped by some engines,
 * and it is why "it works in my browser" is not evidence about this one.
 *
 * ## What it does instead
 *
 * On the desktop, ask where to put it and write the bytes through the Rust
 * side, which is how `platform/file.ts` has always saved the programme itself.
 * ⚠ Through the IN-APP chooser, not the native GTK one, for the reason
 * `ui/FileDialog.tsx` gives: a toolkit-styled dialog can never look like the
 * app. The native `save` remains the fallback for a harness with no chooser
 * mounted, exactly as `saveAs` does it.
 *
 * ⚠ On the web the blob download stays — it is the only thing a browser can do,
 * and it genuinely works there.
 */
/**
 * The chooser rows for everything this app writes out.
 *
 * ⚠ Here rather than in each caller so two surfaces cannot offer the same
 * format under two different labels — the drift `model/derived.ts` exists to
 * prevent, in a smaller place.
 */
export const ARTIFACT_FORMATS = {
  pdf: { label: "PDF document", extensions: ["pdf"] },
  pptx: { label: "PPTX presentation", extensions: ["pptx"] },
  svg: { label: "SVG image", extensions: ["svg"] },
  png: { label: "PNG image", extensions: ["png"] },
  csv: { label: "CSV", extensions: ["csv"] },
  ics: { label: "iCalendar", extensions: ["ics"] },
  xlsx: { label: "XLSX workbook", extensions: ["xlsx"] },
  // \u26a0 `.xml` is not self-describing \u2014 the label is what tells somebody in a
  // file chooser which of the many XMLs this is.
  schedulexml: { label: "Schedule XML", extensions: ["xml"] },
  // ⚠⚠ Labelled by the FORMAT and not by the application, per the 2026-08-18
  // ruling that also renamed the Schedule XML rows — and enforced by
  // `bundle-audit`, whose trademark list carries the vendor name. The config's
  // own note records that an exemption for exactly this label existed once and
  // was removed when it stopped covering anything.
  xer: { label: "XER schedule", extensions: ["xer"] },
  // The schedule-status document Build reads to colour a view (§16.2).
  json: { label: "JSON document", extensions: ["json"] },
  // §12.10's "one file per component" — a produced pack as one PDF per section (owner's ruling: a ZIP).
  zip: { label: "ZIP archive", extensions: ["zip"] },
  // §19's "Back up now" — a whole schedule file, to keep wherever the person likes.
  amsq: { label: "Amalgative Sequence schedule", extensions: ["amsq"] },
  // A task template, exported to keep or to hand on — Insert ▸ From task template… imports it.
  amtask: { label: "Task template", extensions: ["amtask"] },
} as const satisfies Record<string, FileFormat>;

export interface ArtifactToSave {
  /** Leaf name with extension — what the chooser opens with. */
  defaultName: string;
  data: Uint8Array | string | Blob;
  mime: string;
  /** The chooser's format row, so its filter matches what is being written. */
  format: FileFormat;
  title: string;
}

export async function toBytes(data: Uint8Array | string | Blob): Promise<Uint8Array> {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof Uint8Array) return data;
  return new Uint8Array(await data.arrayBuffer());
}

/**
 * Returns the path written, the filename on the web, or null if the user
 * cancelled. ⚠ Null is "cancelled", never "failed" — a write that fails throws,
 * because a silent failure here is the whole defect this file exists for.
 */
export async function saveArtifact(artifact: ArtifactToSave): Promise<string | null> {
  const bytes = await toBytes(artifact.data);

  if (hasTauri()) {
    const path = fileDialogAvailable()
      ? await requestFilePath({
          mode: "save",
          title: artifact.title,
          formats: [artifact.format],
          /**
           * ⚠ The name arrives WITH its extension and is passed through
           * unchanged. `platform/file.ts` records the opposite trap — it appends
           * `.ammg` to a name that already carries it and offered
           * `…example.ammg.ammg` — so the rule here is that the caller owns the
           * whole leaf name and nothing adds to it.
           */
          defaultName: artifact.defaultName,
        })
      : await (async () => {
          const { save } = await import("@tauri-apps/plugin-dialog");
          const res = await save({
            defaultPath: artifact.defaultName,
            filters: [{ name: artifact.format.label, extensions: [...artifact.format.extensions] }],
          });
          return typeof res === "string" ? res : null;
        })();
    if (!path) return null;
    await writeFileBytes(path, bytes);
    return path;
  }

  // Web: the blob download, with the artifact's OWN mime type. ⚠ Not
  // `writeFileBytes`'s web branch, which hardcodes `application/pdf` and would
  // hand the browser a PNG labelled as a PDF.
  // ⚠ The anchor-in-the-document and delayed-revoke rules this branch was the first to get
  // right now live in `downloadBlob`, so the other four downloads share them.
  downloadBlob(artifact.defaultName, new Blob([bytes as BlobPart], { type: artifact.mime }));
  return artifact.defaultName;
}
