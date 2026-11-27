/** Custom stamps live in the application's own storage, so they are available in every document. */
import type { SavedStamp } from './types';

const KEY = 'bb.stamps';
export const BUILTIN = ['APPROVED', 'APPROVED AS NOTED', 'REVISE & RESUBMIT', 'REJECTED', 'REVIEWED', 'FOR CONSTRUCTION', 'NOT FOR CONSTRUCTION', 'PRELIMINARY', 'AS-BUILT', 'VOID', 'RECEIVED', 'FIELD VERIFY', 'HOLD', 'COMPLETE'];
export const STAMP_COLORS: Record<string, string> = { Red: '#dc2626', Green: '#16a34a', Blue: '#2563eb', Orange: '#ea580c', Purple: '#7c3aed', Black: '#111827' };

export function loadStamps(): SavedStamp[] { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function store(list: SavedStamp[]) { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } }
export function saveStamp(s: SavedStamp): boolean { const list = loadStamps().filter(x => x.id !== s.id); list.push(s); return store(list); }
export function deleteStamp(id: string) { store(loadStamps().filter(x => x.id !== id)); }

/** Read an image file, shrink it to a sensible stamp size and return it as a PNG data URL (keeps transparency). */
export async function imageToStamp(file: Blob): Promise<{ image: string; aspect: number }> {
  const img = new Image(), url = URL.createObjectURL(file); img.src = url;
  try { await img.decode(); } finally { URL.revokeObjectURL(url); }
  const k = Math.min(1, 700 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return { image: c.toDataURL('image/png'), aspect: c.height / c.width };
}
