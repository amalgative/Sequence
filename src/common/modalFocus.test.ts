/**
 * Focus for a modal — `modalFocus.ts`. The three decisions are made without a DOM, so they are held
 * here with plain values; the last tests pin that every modal surface actually ASKS them, because a
 * right rule nobody calls is how ten modals came to let Tab walk out behind their backdrops.
 * (The DOM half — focus really moving — is driven by `tools/probes/a11y-keyboard.steps.mjs`.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isTabbable, isTopModal, isTopModalNow, pageModals, radioStops, returnTarget, stopsIn, trapTarget, type OpenModal, type ReturnScene } from "./modalFocus";

const items = ["first", "middle", "last"] as const;
const FRAME = "frame";
const go = (at: Parameters<typeof trapTarget>[1], shift = false) => trapTarget<string>([...items], at, shift, FRAME);

test("⛔ Tab on the LAST control wraps to the first; Shift+Tab on the FIRST wraps to the last", () => {
  assert.equal(go({ kind: "on", index: 2 }), "first");
  assert.equal(go({ kind: "on", index: 0 }, true), "last");
});

test("⚠ anywhere else on a control, the browser's own order is left alone", () => {
  assert.equal(go({ kind: "on", index: 0 }), null, "Tab from the first goes on to the second by itself");
  assert.equal(go({ kind: "on", index: 1 }), null);
  assert.equal(go({ kind: "on", index: 1 }, true), null);
  assert.equal(go({ kind: "on", index: 2 }, true), null, "Shift+Tab from the last goes back by itself");
});

test("⛔ focus that has got OUT of the modal is brought back in — first going forwards, last going back", () => {
  assert.equal(go({ kind: "outside" }), "first");
  assert.equal(go({ kind: "outside" }, true), "last");
});

test("⚠ focus inside but between stops (the frame, a list row) goes to the next stop each way, wrapping", () => {
  assert.equal(go({ kind: "between", before: 0 }), "first", "the frame itself, before every control");
  assert.equal(go({ kind: "between", before: 0 }, true), "last", "…and backwards from there wraps");
  assert.equal(go({ kind: "between", before: 1 }), "middle");
  assert.equal(go({ kind: "between", before: 1 }, true), "first");
  assert.equal(go({ kind: "between", before: 3 }), "first", "after the last control, Tab wraps instead of leaving");
  assert.equal(go({ kind: "between", before: 3 }, true), "last");
});

test("⚠ a modal with nothing to Tab to keeps focus on its own frame", () => {
  assert.equal(trapTarget<string>([], { kind: "outside" }, false, FRAME), FRAME);
  assert.equal(trapTarget<string>([], { kind: "between", before: 0 }, true, FRAME), FRAME);
});

type R = { id: string; radio?: { name: string; checked: boolean } };
const stops = (els: R[]) => radioStops(els, (e) => e.radio ?? null).map((e) => e.id);

test("⛔ a radio group is ONE stop — the checked radio — so a group that is not checked last cannot leak Tab", () => {
  const els: R[] = [
    { id: "field" },
    { id: "a", radio: { name: "scope", checked: false } },
    { id: "b", radio: { name: "scope", checked: true } },
    { id: "c", radio: { name: "scope", checked: false } },
  ];
  assert.deepEqual(stops(els), ["field", "b"]);
});

test("⚠ with nothing checked, the group's stop is its first radio; unnamed radios and other controls all stay", () => {
  const els: R[] = [
    { id: "a", radio: { name: "g", checked: false } },
    { id: "b", radio: { name: "g", checked: false } },
    { id: "loose", radio: { name: "", checked: false } },
    { id: "x", radio: { name: "h", checked: true } },
    { id: "loose2", radio: { name: "", checked: false } },
    { id: "ok" },
  ];
  assert.deepEqual(stops(els), ["a", "loose", "x", "loose2", "ok"], "radios with no name are not one group — each is its own stop");
});

type El = { name: string; gone?: boolean; inside?: boolean };
const body: El = { name: "body" };
const grid: El = { name: "grid" };
const opener: El = { name: "the button that opened it" };
const field: El = { name: "a field in the modal", inside: true };
const scene = (p: Partial<ReturnScene<El>>): ReturnScene<El> => ({
  active: body,
  isBody: (e) => e === body,
  // ⚠ Only `inside` — a detached opener must be refused by `isAttached` on its own, or a control
  // that drops that check proves nothing (it survived exactly that, 2026-10-06).
  inModal: (e) => !!e.inside,
  remembered: opener,
  isAttached: (e) => !e.gone,
  fallback: grid,
  ...p,
});
const back = (p: Partial<ReturnScene<El>>) => returnTarget(scene(p))?.name ?? "stay";

test("⛔ closing gives focus BACK to what opened the modal — from <body>, or from inside the modal", () => {
  assert.equal(back({ active: body }), opener.name, "the focused control unmounted with the modal");
  assert.equal(back({ active: field }), opener.name, "the modal's own control still has it");
  assert.equal(back({ active: null }), opener.name);
});

test("⚠ focus something else has taken meanwhile (a dialog the action opened) is left where it is", () => {
  assert.equal(back({ active: { name: "another dialog's field" } }), "stay");
});

test("⚠ an opener that has gone, or that was inside the modal, falls back to the grid; no grid, nowhere", () => {
  assert.equal(back({ remembered: { name: "a menu row", gone: true } }), "grid");
  assert.equal(back({ remembered: field }), "grid");
  assert.equal(back({ remembered: null }), "grid");
  assert.equal(back({ remembered: body }), "grid", "<body> is not somewhere to go back to");
  assert.equal(back({ remembered: null, fallback: null }), "stay");
  assert.equal(back({ remembered: null, active: grid }), "stay", "focus already on the grid is not moved");
});

// ── Every modal asks ──────────────────────────────────────────────────────────────────────────────

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return tsxFiles(p);
    return n.endsWith(".tsx") ? [p] : [];
  });
}

/** The JSX attribute — not the `'[aria-modal="true"]'` selector the shell's Esc ladder asks with. */
const JSX_MODAL = /(?<!\[)aria-modal="true"/;

/**
 * Modal surfaces that keep focus by other means, or are not this repository's to change, with why.
 * ⚠ Anything else that renders `aria-modal="true"` must call `useModalFocus`.
 */
const EXEMPT: Record<string, string> = {
  "ui/WelcomeTour.tsx": "its own key handler (`tour.ts`'s `tourKey`) cycles focus through the tour's controls",
  // ⚠ VENDORED, so they cannot import this file — the licensing module keeps focus with its OWN copy
  // of these rules (`licensing/ui/focusTrap.ts`, since 2026-10-07). Held below: they must call it.
  "licensing/ui/LicenseGate.tsx": "VENDORED — traps with the licensing module's own useFocusTrap",
  "licensing/ui/HelpDialogs.tsx": "VENDORED — traps with the licensing module's own useFocusTrap",
};

test("⛔ the vendored licensing modals call THEIR useFocusTrap on the aria-modal element, and are named", () => {
  for (const rel of ["licensing/ui/LicenseGate.tsx", "licensing/ui/HelpDialogs.tsx"]) {
    const text = readFileSync(join(SRC, rel), "utf8");
    const call = text.match(/useFocusTrap\((\w+)/);
    assert.ok(call, `${rel} never calls useFocusTrap — Tab walks out of it`);
    const tag = [...text.matchAll(/<div\b(?:[^>]|=>)*?aria-modal="true"(?:[^>]|=>)*>/gs)].map((m) => m[0]);
    assert.equal(tag.length, 1, `${rel}: one aria-modal element expected, read ${tag.length}`);
    assert.match(tag[0], new RegExp(`ref=\\{${call[1]}\\}`), `${rel}: the trap's ref is not on the aria-modal element`);
    assert.match(tag[0], /aria-labelledby=\{\w+\}/, `${rel}: the aria-modal element has no name`);
  }
});

test("⛔ every modal surface in src/ calls useModalFocus on the element that carries aria-modal", () => {
  const modals = tsxFiles(SRC).filter((f) => JSX_MODAL.test(readFileSync(f, "utf8")));
  assert.ok(modals.length >= 12, `only ${modals.length} modal sources found — the reader is broken, not the tree clean`);
  const missing: string[] = [];
  for (const f of modals) {
    const rel = relative(SRC, f).split("\\").join("/");
    if (EXEMPT[rel]) continue;
    const text = readFileSync(f, "utf8");
    const call = text.match(/useModalFocus\((\w+)/);
    if (!call) {
      missing.push(`${rel}: never calls useModalFocus`);
      continue;
    }
    // The ref handed to the hook is the one on the aria-modal element — not a wrapper around it.
    const tag = [...text.matchAll(/<div\b[^>]*?aria-modal="true"[^>]*>/gs)].map((m) => m[0]);
    if (!tag.some((t) => new RegExp(`ref=\\{${call[1]}\\}`).test(t))) missing.push(`${rel}: the ref given to useModalFocus (${call[1]}) is not on the aria-modal element`);
  }
  assert.deepEqual(missing, []);
});

test("⛔ the file chooser IS a modal — dropping its aria-modal would take it out of the sweep above unseen", () => {
  // It was `role="dialog"` alone until 2026-10-07: no aria-modal, so the sweep never asked it.
  const text = readFileSync(join(SRC, "common/FileChooser.tsx"), "utf8");
  assert.match(text, /<div\b(?:[^>]|=>)*?role="dialog"(?:[^>]|=>)*?aria-modal="true"/s);
});

test("⚠ the exemptions are still modal — an entry for a file that is no longer one is removed, not kept", () => {
  for (const rel of Object.keys(EXEMPT)) {
    assert.match(readFileSync(join(SRC, rel), "utf8"), JSX_MODAL, `${rel} is exempt but has no aria-modal`);
  }
});

// ── Mutation sweep 2026-10-06: the two DOM readings, held with the least DOM that answers them ───

test("⚠ isTabbable: tabindex 0 IS a tab stop — only a negative tabindex takes a control out", () => {
  const g = globalThis as { getComputedStyle?: unknown };
  const had = g.getComputedStyle;
  g.getComputedStyle = () => ({ visibility: "visible" });
  try {
    const el = (tabIndex: number, extra: Record<string, unknown> = {}) =>
      ({ tabIndex, disabled: false, closest: () => null, getClientRects: () => [{}], ...extra }) as unknown as HTMLElement;
    assert.equal(isTabbable(el(0)), true, "a button or a tabindex=0 element is where Tab stops");
    assert.equal(isTabbable(el(-1)), false, "tabindex=-1 is focusable by script only");
    assert.equal(isTabbable(el(0, { disabled: true })), false, "control: disabled is not a stop");
    assert.equal(isTabbable(el(0, { getClientRects: () => [] })), false, "control: not rendered is not a stop");
  } finally {
    g.getComputedStyle = had;
  }
});

test("⚠ isTopModal: the LAST aria-modal on the page is the top one — a modal under another is not", () => {
  const g = globalThis as { document?: unknown };
  const had = g.document;
  const under = { id: "under" } as unknown as Element;
  const over = { id: "over" } as unknown as Element;
  try {
    g.document = { querySelectorAll: () => [under, over] };
    assert.equal(isTopModal(over), true);
    assert.equal(isTopModal(under), false, "the save chooser over Print keeps Tab — Print does not take it back");
    g.document = { querySelectorAll: () => [] };
    assert.equal(isTopModal(under), true, "no aria-modal found: nothing above it");
  } finally {
    g.document = had;
  }
});

/** A modal `useModalFocus` opened, and the `aria-modal` elements already on the page when it did. */
const opened = (frame: Element, before: Element[] = []): OpenModal => ({ frame, before });
const modal = (id: string) => ({ id, isConnected: true }) as unknown as Element;

test("⛔ isTopModal: among modals useModalFocus opened, the one opened LAST is on top — whatever the document order", () => {
  const g = globalThis as { document?: unknown };
  const had = g.document;
  // Document order: the chooser FIRST (mounted near the top of App), the preview after it.
  const chooser = { id: "chooser", isConnected: true } as unknown as Element;
  const preview = { id: "preview", isConnected: true } as unknown as Element;
  const gone = { id: "closed", isConnected: false } as unknown as Element;
  try {
    g.document = { querySelectorAll: () => [chooser, preview] };
    // Opened in this order: the preview, then the chooser over it (Save from Print / plot).
    const order = [opened(preview), opened(chooser, [preview])];
    assert.equal(isTopModal(chooser, order), true, "the chooser opened over the preview keeps Tab");
    assert.equal(isTopModal(preview, order), false, "the preview under it leaves Tab alone");
    assert.equal(isTopModal(chooser, [...order, opened(gone, [preview, chooser])]), true, "a detached frame left in the order is not on top of it");
    // A frame never registered (the tour) is judged by document order.
    assert.equal(isTopModal(preview, [opened(gone)]), true, "unregistered: the LAST aria-modal in the document is top");
    assert.equal(isTopModal(chooser, []), false, "unregistered and earlier in the document: not top");
  } finally {
    g.document = had;
  }
  // Two modals mounted in ONE commit: each was already on the page when the other registered, so the
  // page cannot order them — the registry must, or both keep Tab and fight over it.
  const a = modal("a");
  const b = modal("b");
  const same = [opened(a, [b]), opened(b, [a])];
  assert.equal(isTopModal(b, same, [a, b]), true);
  assert.equal(isTopModal(a, same, [a, b]), false, "two modals cannot both keep Tab");
});

// ── A modal useModalFocus never registered, appearing over one it did ───────────────────────────

test("⛔ isTopModal: an UNREGISTERED modal that appeared after this one opened is above it — before it in the document or after", () => {
  // Settings open; Help ▸ About from the macOS system bar opens the licensing module's About box,
  // which traps with its own copy of these rules and is never registered here.
  const settings = modal("settings");
  const about = modal("the licensing module's About box");
  const order = [opened(settings)];
  assert.equal(isTopModal(settings, order, [about, settings]), false, "the About box sits earlier in the document (inside the menu bar's mount) and is still above Settings");
  assert.equal(isTopModal(settings, order, [settings, about]), false, "…and later in the document, the same");
  assert.equal(isTopModal(settings, order, [settings]), true, "the About box closed: Tab is Settings' again");
});

test("⚠ isTopModal: an unregistered modal ALREADY on the page when this one opened is under it, wherever it sits", () => {
  const tour = modal("the welcome tour");
  const dialog = modal("a dialog opened from the tour");
  assert.equal(isTopModal(dialog, [opened(dialog, [tour])], [dialog, tour]), true, "the tour sits after it in the document and is still under it");
  assert.equal(isTopModal(dialog, [opened(dialog, [tour])], [tour, dialog]), true);
});

test("⛔ isTopModal counts only aria-modal elements: a portalled Select list appearing over a dialog leaves the dialog its trap", () => {
  // A minimal document that answers attribute selectors honestly — so a reader that widened the
  // query (to `[role="listbox"]`, or every child of <body>) would see the list and fail here.
  type Fake = { id: string; isConnected: true; attrs: Record<string, string> };
  const el = (id: string, attrs: Record<string, string>): Fake => ({ id, isConnected: true, attrs });
  const dialog = el("Settings", { role: "dialog", "aria-modal": "true" });
  const listbox = el("a Select's list, portalled to <body> at 10000", { role: "listbox" });
  const later = el("a modal opened over Settings", { role: "dialog", "aria-modal": "true" });
  const matches = (e: Fake, sel: string) =>
    sel.split(",").some((one) => {
      const m = one.trim().match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
      if (!m) throw new Error(`the fake document cannot answer ${one}`);
      return m[2] === undefined ? m[1] in e.attrs : e.attrs[m[1]] === m[2];
    });
  const g = globalThis as { document?: unknown };
  const had = g.document;
  try {
    const page = (...els: Fake[]) => {
      g.document = { querySelectorAll: (sel: string) => els.filter((e) => matches(e, sel)) };
    };
    page(dialog);
    const order = [opened(dialog as unknown as Element, pageModals().filter((e) => e !== (dialog as unknown)))];
    page(dialog, listbox);
    assert.deepEqual(pageModals(), [dialog], "the list is not a modal");
    assert.equal(isTopModal(dialog as unknown as Element, order), true, "Settings keeps Tab with its own Select list open over it");
    page(dialog, listbox, later);
    assert.equal(isTopModal(dialog as unknown as Element, order), false, "CONTROL: a real modal appearing after it IS above it");
  } finally {
    g.document = had;
  }
});

test("⛔ useModalFocus REGISTERS what was on the page when it opened, and asks isTopModal of the live registry and page", () => {
  const src = readFileSync(join(SRC, "common/modalFocus.ts"), "utf8");
  const hook = src.slice(src.indexOf("export function useModalFocus("));
  assert.ok(hook.length > 200, "useModalFocus not found — the reader is broken");
  assert.match(hook, /const entry: OpenModal = \{ frame, before: pageModals\(\)\.filter\(\(el\) => el !== frame\) \};/, "the open snapshot is no longer the page's modals");
  assert.match(hook, /openOrder\.push\(entry\)/, "useModalFocus no longer registers what it opens");
  assert.match(hook, /!isTopModal\(frame\)\) return;/, "useModalFocus no longer asks isTopModal (with the live registry and page) before keeping Tab");
  assert.match(hook, /openOrder\.indexOf\(entry\)/, "a closing modal no longer takes ITS entry out of the registry");
});

test("⚠ stopsIn: a modal's RADIO group is one stop, read off real inputs — a text field and a button stay", () => {
  const g = globalThis as { getComputedStyle?: unknown; HTMLInputElement?: unknown };
  const had = { gcs: g.getComputedStyle, input: g.HTMLInputElement };
  class FakeInput {
    tabIndex = 0;
    disabled = false;
    constructor(readonly type: string, readonly name = "", readonly checked = false) {}
    closest() { return null; }
    getClientRects() { return [{}]; }
  }
  g.getComputedStyle = () => ({ visibility: "visible" });
  g.HTMLInputElement = FakeInput;
  try {
    const button = { tabIndex: 0, disabled: false, closest: () => null, getClientRects: () => [{}] };
    const text = new FakeInput("text", "title");
    const a = new FakeInput("radio", "size", false);
    const b = new FakeInput("radio", "size", true);
    const frame = { querySelectorAll: () => [button, text, a, b] } as unknown as Element;
    assert.deepEqual(stopsIn(frame), [button, text, b], "the group's stop is its CHECKED radio; the text field is its own stop");
  } finally {
    g.getComputedStyle = had.gcs;
    g.HTMLInputElement = had.input;
  }
});

// ── Escape, and every key a modal swallows, goes to the modal on TOP ────────────────────────────

/**
 * Every `window`/`document` keydown listener in a file that renders a modal, read off the source:
 * where it is registered, and whether it must ask `isTopModalNow` — it must if it handles Escape or
 * stops keys (`stopPropagation`). A listener passed inline cannot be read, and is reported as such.
 */
function keyListeners(source: string): { name: string; governed: boolean; asks: boolean }[] {
  const out: { name: string; governed: boolean; asks: boolean }[] = [];
  for (const m of source.matchAll(/\b(?:window|document)\.addEventListener\(\s*["']keydown["']\s*,\s*([^,)]+)/g)) {
    const name = m[1].trim();
    if (!/^\w+$/.test(name)) {
      out.push({ name: `inline listener ${name.slice(0, 30)}`, governed: true, asks: false });
      continue;
    }
    const def = source.lastIndexOf(`const ${name} =`, m.index);
    const body = def >= 0 ? source.slice(def, m.index) : "";
    out.push({ name, governed: !body || /Escape|stopPropagation/.test(body), asks: /\bisTopModalNow\(/.test(body) });
  }
  return out;
}

test("⛔ every modal's window-level Escape listener asks isTopModalNow — a modal under another leaves the key to it", () => {
  // CONTROL: the reader must see the defect as it shipped, and the fix as written.
  const shipped = `const onKey = (e: KeyboardEvent) => { if (e.key !== "Escape") return; e.stopPropagation(); onClose(); };
    window.addEventListener("keydown", onKey, true);`;
  const fixed = `const onKey = (e: KeyboardEvent) => { if (e.key !== "Escape") return; if (!isTopModalNow(dialogRef.current)) return; e.stopPropagation(); onClose(); };
    window.addEventListener("keydown", onKey, true);`;
  const chordOnly = `const onKey = (e: KeyboardEvent) => { if (commandFor(e) === "search.open") e.preventDefault(); };
    window.addEventListener("keydown", onKey);`;
  assert.deepEqual(keyListeners(shipped), [{ name: "onKey", governed: true, asks: false }], "CONTROL FAILED — the reader cannot see a listener that does not ask");
  assert.deepEqual(keyListeners(fixed), [{ name: "onKey", governed: true, asks: true }], "CONTROL FAILED — the reader cannot see the question asked");
  assert.deepEqual(keyListeners(chordOnly), [{ name: "onKey", governed: false, asks: false }], "CONTROL FAILED — a chord-only listener is not an Escape listener");
  assert.equal(keyListeners(`window.addEventListener("keydown", (e) => e.key === "Escape" && close());`)[0]?.asks, false, "CONTROL FAILED — an inline listener must be reported, not passed");

  const governed: string[] = [];
  const missing: string[] = [];
  for (const f of tsxFiles(SRC)) {
    const rel = relative(SRC, f).split("\\").join("/");
    if (rel.startsWith("licensing/")) continue; // VENDORED — fixed upstream, not here
    const text = readFileSync(f, "utf8");
    if (!JSX_MODAL.test(text)) continue;
    for (const l of keyListeners(text)) {
      if (!l.governed) continue;
      governed.push(rel);
      if (!l.asks) missing.push(`${rel}: ${l.name} acts on Escape (or stops keys) without asking isTopModalNow`);
    }
  }
  // Settings, the command palette, the report/dashboard/snapshot views, Print / plot, the dialogs and the tour.
  assert.ok(governed.length >= 10, `only ${governed.length} Escape listeners found (${governed.join(", ")}) — the reader is broken, not the tree clean`);
  for (const must of ["ui/SettingsPanel.tsx", "ui/WelcomeTour.tsx", "ui/OutputPreview.tsx", "ui/UnsavedCloseDialog.tsx", "render/milestoneMap/MediaModal.tsx"]) {
    assert.ok(governed.includes(must), `${must}'s Escape listener is no longer read — the reader missed it`);
  }
  assert.deepEqual(missing, []);
});

test("⚠ isTopModalNow: a closed modal (null) or one that has left the page owns no key; otherwise isTopModal decides", () => {
  const g = globalThis as { document?: unknown };
  const had = g.document;
  try {
    const frame = { id: "settings", isConnected: true } as unknown as Element;
    const about = { id: "about", isConnected: true } as unknown as Element;
    g.document = { querySelectorAll: () => [frame] };
    assert.equal(isTopModalNow(null), false);
    g.document = { querySelectorAll: () => [] };
    // ⚠ With NO modal on the page `isTopModal` answers true for anything ("nothing above it") — so a
    // closed modal's stale frame would claim a key unless this asks whether it is still on the page.
    assert.equal(isTopModalNow({ isConnected: false } as unknown as Element), false, "detached, nothing open: owns no key");
    g.document = { querySelectorAll: () => [frame] };
    assert.equal(isTopModalNow(frame), true, "unregistered and the only modal: on top");
    g.document = { querySelectorAll: () => [frame, about] };
    assert.equal(isTopModalNow(frame), false, "unregistered, with a modal after it in the document: not on top");
  } finally {
    g.document = had;
  }
});
