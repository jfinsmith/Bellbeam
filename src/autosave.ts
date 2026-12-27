/** Local crash / offline recovery: every open document and its markups are kept in IndexedDB on this device. */
import { tabs, stashTab, docMeta, activeTab } from './store';

const META_KEYS = Object.keys(docMeta());

const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('bellbeam', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  return new Promise<T>((res, rej) => { const q = fn(db.transaction('kv', mode).objectStore('kv')); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
};
/** Small general-purpose storage in the same database (used by the feedback outbox). */
export const kvGet = (key: string) => tx<any>('readonly', s => s.get(key));
export const kvSet = (key: string, value: unknown) => tx('readwrite', s => s.put(value, key));
const savedBytes = new Map<string, Uint8Array>();
interface Entry { id: string; name: string; at: number; count: number; active?: boolean }

/** Save every open document. PDF bytes are only rewritten when they change; markups and settings are small and rewritten each time. */
export async function autosave() {
  if (!tabs.length) return;
  stashTab();
  try {
    const list: Entry[] = [];
    for (const t of tabs) {
      const d = t.snap; if (!d.baseBytes) continue;
      if (savedBytes.get(t.id) !== d.baseBytes) { await tx('readwrite', s => s.put(d.baseBytes, 'pdf:' + t.id)); savedBytes.set(t.id, d.baseBytes); }
      const meta: any = {}; for (const k of META_KEYS) meta[k] = d[k];
      await tx('readwrite', s => s.put({ name: d.fileName, path: d.filePath, markups: d.markups, ...meta }, 'doc:' + t.id));
      list.push({ id: t.id, name: d.fileName, at: Date.now(), count: (d.markups || []).length, active: t === activeTab() });
    }
    await tx('readwrite', s => s.put(list, 'tabs'));
  } catch { /* storage full or unavailable: recovery is best-effort */ }
}
export async function forget(id: string) {
  try {
    savedBytes.delete(id); await tx('readwrite', s => s.delete('pdf:' + id)); await tx('readwrite', s => s.delete('doc:' + id));
    const list = ((await tx<any>('readonly', s => s.get('tabs'))) as Entry[] || []).filter(e => e.id !== id); await tx('readwrite', s => s.put(list, 'tabs'));
  } catch { /* nothing stored */ }
}
export async function recoverable(): Promise<{ docs: number; names: string; at: number; count: number } | null> {
  try {
    const list = (await tx<any>('readonly', s => s.get('tabs'))) as Entry[] | undefined;
    if (list?.length) return { docs: list.length, names: list.map(e => e.name).join(', '), at: Math.max(...list.map(e => e.at)), count: list.reduce((n, e) => n + e.count, 0) };
    const d: any = await tx('readonly', s => s.get('doc')); // saved by 0.3.x
    return d && d.markups ? { docs: 1, names: d.name, at: d.at, count: d.markups.length } : null;
  } catch { return null; }
}
/** Everything saved, oldest tab first. Clears the store: the documents are re-saved under their new tabs once reopened. */
export async function recover(): Promise<{ bytes: Uint8Array; data: any; active?: boolean }[]> {
  const out: { bytes: Uint8Array; data: any; active?: boolean }[] = [];
  try {
    const list = (await tx<any>('readonly', s => s.get('tabs'))) as Entry[] | undefined;
    for (const e of list || []) {
      const bytes = await tx<any>('readonly', s => s.get('pdf:' + e.id)), data = await tx<any>('readonly', s => s.get('doc:' + e.id));
      if (bytes && data) out.push({ bytes, data, active: e.active });
      await tx('readwrite', s => s.delete('pdf:' + e.id)); await tx('readwrite', s => s.delete('doc:' + e.id));
    }
    if (!list?.length) { const bytes = await tx<any>('readonly', s => s.get('pdf')), data = await tx<any>('readonly', s => s.get('doc')); if (bytes && data) out.push({ bytes, data }); }
    await tx('readwrite', s => s.delete('tabs')); await tx('readwrite', s => s.delete('pdf')); await tx('readwrite', s => s.delete('doc'));
  } catch { /* best-effort */ }
  return out;
}
