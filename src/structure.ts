/** Page organisation: reorder, delete, rotate, insert other PDFs, extract, and combine documents. */
import { PDFDocument, degrees } from 'pdf-lib';
import type { Markup, Pt, Scale } from './types';
import { state, docMeta, tabs, tabState, stashTab, uid } from './store';
import { readPdf, replaceBase, openDocument } from './viewer';

type Item = { old: number; rot?: number } | { ext: number; page: number };
interface Ext { bytes: Uint8Array; markups?: Markup[]; scales?: Record<number, Scale>; docScale?: Scale | null }

function rotatePts(pts: Pt[], rot: number, w: number, h: number): Pt[] {
  const r = ((rot % 360) + 360) % 360;
  return pts.map(([x, y]) => (r === 90 ? [h - y, x] : r === 180 ? [w - x, h - y] : r === 270 ? [y, w - x] : [x, y]) as Pt);
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** Rebuild the open document from a list of its own pages and pages of other PDFs, carrying markups and scales along. */
async function rebuild(items: Item[], exts: Ext[] = []) {
  if (!state.baseBytes) throw new Error('No document open');
  if (!items.length) throw new Error('A document needs at least one page');
  const src = await PDFDocument.load(state.baseBytes, { ignoreEncryption: true });
  const extDocs = await Promise.all(exts.map(e => PDFDocument.load(e.bytes, { ignoreEncryption: true })));
  const out = await PDFDocument.create();
  const markups: Markup[] = [], scales: Record<number, Scale> = {}, sheets: string[] = [], used = new Set<number>();
  for (const [n, it] of items.entries()) {
    if ('old' in it) {
      const [pg] = await out.copyPages(src, [it.old]);
      if (it.rot) pg.setRotation(degrees((pg.getRotation().angle + it.rot) % 360));
      out.addPage(pg);
      const first = !used.has(it.old); used.add(it.old); // a duplicated page keeps its markups on the first copy only
      const info = state.pages[it.old];
      if (first) for (const m of state.markups) if (m.page === it.old) markups.push({ ...m, page: n, pts: it.rot ? rotatePts(m.pts, it.rot, info.w, info.h) : m.pts });
      if (state.scales[it.old]) scales[n] = state.scales[it.old];
      sheets[n] = state.sheets[it.old] || '';
    } else {
      const e = exts[it.ext], [pg] = await out.copyPages(extDocs[it.ext], [it.page]);
      out.addPage(pg);
      for (const m of e.markups || []) if (m.page === it.page) markups.push({ ...clone(m), id: uid(), page: n });
      const sc = e.scales?.[it.page] || e.docScale; if (sc) scales[n] = sc;
      sheets[n] = '';
    }
  }
  const bytes = await out.save();
  state.markups = markups; state.scales = scales; state.sheets = sheets.some(Boolean) ? sheets : []; state.links = [];
  await replaceBase(bytes);
}
const own = () => state.pages.map((_, i): Item => ({ old: i }));

export async function movePage(from: number, to: number) {
  if (from === to) return; const items = own(), [it] = items.splice(from, 1); items.splice(to, 0, it); await rebuild(items);
}
export async function deletePages(idx: number[]) { await rebuild(own().filter((_, i) => !idx.includes(i))); }
export async function rotatePage(i: number, rot = 90) { await rebuild(own().map((it, n) => n === i ? { old: n, rot } : it)); }
export async function duplicatePage(i: number) { const items = own(); items.splice(i + 1, 0, { old: i }); await rebuild(items); }

async function asExt(bytes: Uint8Array): Promise<{ ext: Ext; count: number }> {
  const { pdf, base, saved } = await readPdf(bytes), count = pdf.numPages; await pdf.destroy();
  return { ext: { bytes: base, markups: saved?.markups, scales: saved?.scales, docScale: saved?.docScale }, count };
}
/** Insert every page of one or more PDFs at position `at` (default: the end). Bellbeam-saved PDFs bring their editable markups. */
export async function insertPdfs(files: Uint8Array[], at = state.pages.length): Promise<number> {
  const exts: Ext[] = [], added: Item[] = [];
  for (const f of files) { const { ext, count } = await asExt(f); exts.push(ext); for (let p = 0; p < count; p++) added.push({ ext: exts.length - 1, page: p }); }
  const items = own(); items.splice(at, 0, ...added); await rebuild(items, exts);
  return added.length;
}
/** Copy pages (with their markups) into a new document tab. */
export async function extractPages(idx: number[], name?: string) {
  const src = await PDFDocument.load(state.baseBytes!, { ignoreEncryption: true }), out = await PDFDocument.create();
  (await out.copyPages(src, idx)).forEach(p => out.addPage(p));
  const markups: Markup[] = [], scales: Record<number, Scale> = {};
  idx.forEach((old, n) => { for (const m of state.markups) if (m.page === old) markups.push({ ...clone(m), id: uid(), page: n }); if (state.scales[old]) scales[n] = state.scales[old]; });
  const base = state.fileName.replace(/\.pdf$/i, ''), label = idx.length === 1 ? `p${idx[0] + 1}` : `${idx.length} pages`;
  await openDocument(await out.save(), name || `${base} (${label}).pdf`, '', { markups, meta: { scales, docScale: state.docScale, costs: clone(state.costs) } });
}
/** Combine every open tab, in tab order, into one new document. The originals stay open. */
export async function combineTabs(name = 'Combined set.pdf') {
  stashTab();
  const out = await PDFDocument.create(), markups: Markup[] = [], scales: Record<number, Scale> = {}; let n = 0;
  const costs: Record<string, any> = {};
  for (const t of tabs) {
    const s = t.snap; if (!s.baseBytes) continue;
    const src = await PDFDocument.load(s.baseBytes, { ignoreEncryption: true });
    const pages = await out.copyPages(src, src.getPageIndices()); pages.forEach(p => out.addPage(p));
    for (const m of s.markups as Markup[]) markups.push({ ...clone(m), id: uid(), page: m.page + n });
    for (let p = 0; p < pages.length; p++) { const sc = s.scales?.[p] || s.docScale; if (sc) scales[n + p] = sc; }
    Object.assign(costs, clone(s.costs || {}));
    n += pages.length;
  }
  if (!n) throw new Error('No documents are open');
  await openDocument(await out.save(), name, '', { markups, meta: { scales, costs } });
  return n;
}
void docMeta; void tabState;
