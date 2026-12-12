import { useRef, useState, type ReactNode } from "react";
import { conductor } from "../../conductor/actions";
import { Dialog, DialogField } from "../../common/Dialog";

/**
 * A picture chosen from disk, ready for `media.attach`, `map.setUnderlay` or `view.setUnderlay` —
 * with §6.6's PDF page picker in the middle when the file is a PDF of more than one page.
 *
 * ⚠ ONE chooser for the three places a picture comes in, so a PDF behaves the same whether it is
 * attached to a milestone or laid behind the Gantt. The page count comes from `media.pdfPages` —
 * the conductor, as an agent would ask (invariant 9) — and the page is RENDERED by the action it is
 * then handed to, never here: this only asks which one.
 */
export interface ChosenPicture {
  src: string;
  name: string;
  /** For a PDF, the page chosen (1-based). */
  page?: number;
}

export const PICTURE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,application/pdf";

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error ?? new Error("The file could not be read."));
    fr.readAsDataURL(file);
  });
}

export function usePictureChooser(say: (text: string, error?: boolean) => void): {
  choose: (file: File) => Promise<ChosenPicture | null>;
  dialog: ReactNode;
} {
  const [ask, setAsk] = useState<{ name: string; pages: number } | null>(null);
  const [page, setPage] = useState("1");
  const resolver = useRef<((page: number | null) => void) | null>(null);

  const choose = async (file: File): Promise<ChosenPicture | null> => {
    const src = await readFile(file);
    const isPdf = file.type === "application/pdf" || /^data:application\/pdf/i.test(src);
    if (!isPdf) return { src, name: file.name };
    say(`Reading ${file.name}…`);
    const r = await conductor.dispatch("media.pdfPages", { src });
    const res = (r.ok ? r.result : { error: r.error }) as { pages?: number; error?: string };
    if (!res.pages) {
      say(res.error ?? "That PDF could not be read.", true);
      return null;
    }
    if (res.pages === 1) return { src, name: file.name, page: 1 };
    // Several pages: ask which, and wait for the answer.
    setPage("1");
    setAsk({ name: file.name, pages: res.pages });
    const chosen = await new Promise<number | null>((resolve) => (resolver.current = resolve));
    setAsk(null);
    if (chosen === null) {
      say("Cancelled.");
      return null;
    }
    return { src, name: `${file.name} — page ${chosen}`, page: chosen };
  };

  const n = Number(page);
  const bad = ask && (!Number.isInteger(n) || n < 1 || n > ask.pages) ? `Choose a page from 1 to ${ask.pages}.` : null;
  const dialog = ask ? (
    <Dialog
      title={`Which page of ${ask.name}?`}
      confirmLabel="Use this page"
      error={bad}
      onConfirm={() => !bad && resolver.current?.(n)}
      onCancel={() => resolver.current?.(null)}
    >
      <DialogField label={`Page (1 to ${ask.pages})`} hint="The page is turned into a picture and stored in the schedule. The PDF itself is not kept.">
        <input type="number" aria-label="PDF page" min={1} max={ask.pages} value={page} onChange={(e) => setPage(e.target.value)} />
      </DialogField>
    </Dialog>
  ) : null;

  return { choose, dialog };
}
