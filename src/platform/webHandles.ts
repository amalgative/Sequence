/**
 * The web's recent files — File System Access handles, kept in IndexedDB.
 *
 * ⛔ Owner's ruling, 2026-09-23 (WEB_PARITY.md #5, #6): the web gets recent files and reopen-last,
 * in Chromium, where a handle to a file can be kept across visits. A browser has no paths, so a
 * recent entry's `path` is a KEY here (`web-file:<n>`) and the file's name is shown instead.
 *
 * ⚠ A kept handle is NOT a kept permission. Chromium asks again on a later visit unless the person
 * chose to allow it every time, and it may only ask from a click — so reopening from File ▸ Open
 * Recent can ask, and reopening at launch cannot (`openPath` says which it is).
 * ⚠ Handles are structured-cloneable, which is the whole reason this is IndexedDB and not the
 * localStorage the rest of the web's small state lives in.
 */

export const WEB_KEY_PREFIX = "web-file:";

export function isWebFileKey(path: string): boolean {
  return path.startsWith(WEB_KEY_PREFIX);
}

/** The shape `platform/file.ts` needs; `isSameEntry` is what stops one file taking two entries. */
export interface KeptHandle {
  readonly name: string;
  isSameEntry?(other: KeptHandle): Promise<boolean>;
}

const DB = "amalgative-sequence-files";
const STORE = "handles";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(d.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    d.close();
  }
}

/**
 * Keep a handle and return its key — the SAME key for a file already kept, so opening one schedule
 * twice leaves one entry in Open Recent, not two.
 */
export async function keepHandle<H extends KeptHandle>(handle: H): Promise<string> {
  const keys = (await tx("readonly", (s) => s.getAllKeys())) as string[];
  for (const key of keys) {
    const kept = (await tx("readonly", (s) => s.get(key))) as H | undefined;
    if (kept && (await kept.isSameEntry?.(handle))) return key;
  }
  const key = `${WEB_KEY_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await tx("readwrite", (s) => s.put(handle, key));
  return key;
}

export async function handleFor<H extends KeptHandle>(key: string): Promise<H | undefined> {
  return (await tx("readonly", (s) => s.get(key))) as H | undefined;
}

export async function forgetHandle(key: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(key));
}
