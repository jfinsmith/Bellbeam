/** Local crash / offline recovery: the open PDF and its markups are kept in IndexedDB on this device. */
import { state, docMeta } from './store';

const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('bellbeam', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  return new Promise<T>((res, rej) => { const q = fn(db.transaction('kv', mode).objectStore('kv')); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
};
let savedBytesFor: Uint8Array | null = null;
export async function autosave() {
  if (!state.baseBytes) return;
  try {
    if (savedBytesFor !== state.baseBytes) { await tx('readwrite', s => s.put(state.baseBytes, 'pdf')); savedBytesFor = state.baseBytes; }
    await tx('readwrite', s => s.put({ name: state.fileName, path: state.filePath, at: Date.now(), markups: state.markups, ...docMeta() }, 'doc'));
  } catch { /* storage full or unavailable: recovery is best-effort */ }
}
export async function recoverable(): Promise<{ name: string; at: number; count: number } | null> {
  try { const d: any = await tx('readonly', s => s.get('doc')); return d && d.markups ? { name: d.name, at: d.at, count: d.markups.length } : null; } catch { return null; }
}
export async function recover(): Promise<{ bytes: Uint8Array; data: any } | null> {
  try { const [bytes, data] = [await tx<any>('readonly', s => s.get('pdf')), await tx<any>('readonly', s => s.get('doc'))]; return bytes && data ? { bytes, data } : null; } catch { return null; }
}
export async function clearAutosave() { try { await tx('readwrite', s => s.delete('doc')); } catch { /* nothing stored */ } }
