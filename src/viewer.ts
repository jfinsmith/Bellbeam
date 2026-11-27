import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Markup, MarkupType, Pt } from './types';
import { state, on, emit, scaleFor, makeMarkup, addMarkups, updateMarkups, deleteMarkups, select, setTool, byId, mutate, resetDoc, uid, applyMeta, tabs, tabState, activeTab, stashTab, loadTab, newTab, clearHistory } from './store';
import { markupPrims, primsToSvg, legendSize } from './draw';
import { bbox, dist, snap45, parseDistance, convert } from './geometry';
import { askText, toast } from './dialogs';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const asset = (p: string) => new URL(p, document.baseURI).href;
/** Open PDF bytes with the bundled fonts and character maps, asking for a password when the file needs one. */
function loadPdf(bytes: Uint8Array): Promise<any> {
  const task = pdfjs.getDocument({ data: bytes.slice(), cMapUrl: asset('./pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: asset('./pdfjs/standard_fonts/') });
  task.onPassword = (update: (p: string) => void, reason: number) => {
    askText(reason === 2 ? 'Wrong password. Try again' : 'This PDF is password-protected', '', { password: true }).then(p => { if (p == null) task.destroy(); else update(p); });
  };
  return task.promise;
}

export const ui = {
  draft: null as Markup | null,
  marquee: null as { page: number; a: Pt; b: Pt } | null,
  cursors: {} as Record<string, { page: number; x: number; y: number; name: string; color: string }>,
  onCursor: null as ((page: number, x: number, y: number) => void) | null,
  diff: {} as Record<number, string>, // revision-compare overlay per page
  hideMarkups: false,
  wheelZoom: localStorage.getItem('bb.wheelZoom') === '1',
  snap: null as { page: number; p: Pt } | null,
  search: { hits: [] as { page: number; x: number; y: number; w: number; h: number }[], cur: -1 },
  onMenu: null as ((e: MouseEvent, id: string | undefined, page: number, p: Pt) => void) | null,
  showDiff: true,
  onRegion: null as ((page: number, r: [number, number, number, number]) => void) | null, // 'similar' tool result
};

const viewport = () => document.getElementById('viewport')!;
const pagesEl = () => document.getElementById('pages')!;
const pageEl = (i: number) => pagesEl().children[i] as HTMLElement | undefined;

/* ---------- document loading + tabs ---------- */
/** Open bytes with pdf.js. A PDF saved by Bellbeam carries its untouched original and editable markups; use those when present. */
export async function readPdf(bytes: Uint8Array): Promise<{ pdf: any; base: Uint8Array; saved: any }> {
  let pdf = await loadPdf(bytes);
  let base = bytes, saved: any = null;
  const att = await pdf.getAttachments().catch(() => null);
  if (att) {
    const find = (n: string) => Object.values(att as Record<string, any>).find(a => a.filename === n);
    const meta = find('bellbeam.json'), orig = find('bellbeam-original.pdf');
    if (meta) try { saved = JSON.parse(new TextDecoder().decode(meta.content)); } catch { /* ignore damaged sidecar */ }
    if (saved && orig) { base = new Uint8Array(orig.content); await pdf.destroy(); pdf = await loadPdf(base); }
  }
  return { pdf, base, saved };
}
async function measurePages(pdf: any) {
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) { const vp = (await pdf.getPage(i)).getViewport({ scale: 1 }); pages.push({ w: vp.width, h: vp.height, viewport: vp }); }
  return pages;
}
function leaveTab() {
  const t = activeTab(); if (!t) return;
  t.scroll = [viewport().scrollLeft, viewport().scrollTop]; t.diff = ui.diff; stashTab();
}
/** Open a document in a new tab. `init` supplies markups and settings for documents built in the app (extracts, combined sets, recovery). */
export async function openDocument(bytes: Uint8Array, name: string, path = '', init?: { markups?: Markup[]; meta?: any }) {
  const { pdf, base, saved } = await readPdf(bytes);
  const pages = await measurePages(pdf);
  leaveTab(); newTab();
  state.pdf = pdf; state.baseBytes = base; state.fileName = name; state.filePath = path; state.pages = pages;
  const src = init ? { markups: init.markups, ...(init.meta || {}) } : saved;
  if (src) { state.markups = src.markups || []; applyMeta(src); }
  if (init) state.dirty = true;
  ui.diff = {};
  buildPages();
  fit('width');
  emit('tabs'); emit('doc'); emit('markups'); emit('selection');
}
export function switchTab(i: number) {
  if (i === tabState.active || !tabs[i]) return;
  leaveTab(); loadTab(i);
  const t = tabs[i]; ui.diff = t.diff; ui.draft = null;
  buildPages(); viewport().scrollLeft = t.scroll[0]; viewport().scrollTop = t.scroll[1];
  emit('tabs'); emit('doc'); emit('markups'); emit('selection'); emit('zoom');
}
export async function closeTab(i: number) {
  const t = tabs[i]; if (!t) return;
  if (i === tabState.active) stashTab();
  await t.snap.pdf?.destroy().catch(() => {});
  const wasActive = i === tabState.active;
  tabs.splice(i, 1);
  if (!wasActive) { if (i < tabState.active) tabState.active--; emit('tabs'); return; }
  tabState.active = -1;
  if (tabs.length) { loadTab(Math.min(i, tabs.length - 1)); const n = activeTab(); ui.diff = n.diff; buildPages(); viewport().scrollLeft = n.scroll[0]; viewport().scrollTop = n.scroll[1]; }
  else { resetDoc(); state.pdf = null; state.baseBytes = null; state.pages = []; state.fileName = ''; state.filePath = ''; ui.diff = {}; buildPages(); }
  emit('tabs'); emit('doc'); emit('markups'); emit('selection'); emit('zoom');
}
export function moveTab(from: number, to: number) {
  if (from === to || !tabs[from] || to < 0 || to >= tabs.length) return;
  const act = activeTab(); const [t] = tabs.splice(from, 1); tabs.splice(to, 0, t); tabState.active = tabs.indexOf(act); emit('tabs');
}
/** Swap the open document's pages for a rebuilt PDF (after reordering, deleting, rotating or inserting pages). Markups must already be remapped. */
export async function replaceBase(bytes: Uint8Array) {
  const pdf = await loadPdf(bytes), pages = await measurePages(pdf);
  const old = state.pdf, sx = viewport().scrollLeft, sy = viewport().scrollTop;
  state.pdf = pdf; state.baseBytes = bytes; state.pages = pages; state.dirty = true; ui.diff = {}; ui.draft = null;
  state.selection.clear(); clearHistory();
  await old?.destroy().catch(() => {});
  buildPages(); viewport().scrollLeft = sx; viewport().scrollTop = sy;
  emit('tabs'); emit('doc'); emit('markups'); emit('selection');
}

export async function addReference(bytes: Uint8Array, name: string) {
  const pdf = await loadPdf(bytes), pages = [];
  for (let i = 1; i <= pdf.numPages; i++) { const vp = (await pdf.getPage(i)).getViewport({ scale: 1 }); pages.push({ w: vp.width, h: vp.height, viewport: vp }); }
  state.refs.push({ name, pdf, bytes, pages }); emit('doc');
}

let observer: IntersectionObserver | null = null;
const visible = new Set<number>();
const renderTasks = new Map<number, any>(), detailTasks = new Map<number, any>();
const MAX_PX = 12e6; // whole-page bitmap budget; beyond this a sharp tile of just the visible area is drawn on top

function buildPages() {
  const host = pagesEl(); host.innerHTML = ''; visible.clear();
  renderTasks.forEach(t => t.cancel()); renderTasks.clear(); detailTasks.forEach(t => t.cancel()); detailTasks.clear();
  observer?.disconnect();
  observer = new IntersectionObserver(es => {
    for (const e of es) {
      const el = e.target as HTMLElement, i = +el.dataset.i!;
      if (e.isIntersecting) { visible.add(i); renderCanvas(i); renderOverlay(i); queueDetail(); }
      else {
        // release bitmaps and overlay DOM for pages scrolled away, so large sets stay light
        visible.delete(i); renderTasks.get(i)?.cancel(); detailTasks.get(i)?.cancel();
        const c = el.querySelector('canvas')!; c.width = c.height = 0; delete c.dataset.s;
        const hi = el.querySelector<HTMLCanvasElement>('canvas.hi')!; hi.width = hi.height = 0; hi.style.display = 'none'; delete hi.dataset.r;
        el.querySelector('svg')!.innerHTML = '';
      }
    }
  }, { root: viewport(), rootMargin: '500px' });
  state.pages.forEach((p, i) => {
    const d = document.createElement('div'); d.className = 'page'; d.dataset.i = String(i);
    d.innerHTML = `<canvas></canvas><canvas class="hi" style="display:none"></canvas><svg class="ov" viewBox="0 0 ${p.w} ${p.h}" preserveAspectRatio="none"></svg><span class="pnum">${i + 1}</span>`;
    host.append(d); observer!.observe(d);
  });
  layout();
}
function layout() {
  const z = state.zoom;
  state.pages.forEach((p, i) => {
    const d = pageEl(i)!; d.style.width = p.w * z + 'px'; d.style.height = p.h * z + 'px';
    const hi = d.querySelector<HTMLCanvasElement>('canvas.hi')!;
    if (hi.dataset.r) { const [x, y, w, h] = hi.dataset.r.split(',').map(Number); Object.assign(hi.style, { left: x * z + 'px', top: y * z + 'px', width: w * z + 'px', height: h * z + 'px' }); }
  });
}
const baseScale = (i: number) => { const p = state.pages[i], s = state.zoom * (window.devicePixelRatio || 1); return p.w * p.h * s * s > MAX_PX ? Math.sqrt(MAX_PX / (p.w * p.h)) : s; };
async function renderCanvas(i: number) {
  const d = pageEl(i); if (!d || !state.pdf) return;
  const canvas = d.querySelector('canvas')!, s = baseScale(i);
  if (canvas.dataset.s === String(s)) return;
  renderTasks.get(i)?.cancel();
  const pdf = state.pdf, page = await pdf.getPage(i + 1);
  const vp = page.getViewport({ scale: s });
  const tmp = document.createElement('canvas'); tmp.width = Math.ceil(vp.width); tmp.height = Math.ceil(vp.height);
  const task = page.render({ canvasContext: tmp.getContext('2d')!, viewport: vp });
  renderTasks.set(i, task);
  try { await task.promise; } catch { return; }
  if (state.pdf !== pdf || !visible.has(i)) return;
  canvas.width = tmp.width; canvas.height = tmp.height; canvas.getContext('2d')!.drawImage(tmp, 0, 0); canvas.dataset.s = String(s);
}
/** When zoomed in past what a whole-page bitmap can hold, draw just the visible part of the page at full resolution. */
async function renderDetail(i: number) {
  const d = pageEl(i); if (!d || !state.pdf) return;
  const hi = d.querySelector<HTMLCanvasElement>('canvas.hi')!, z = state.zoom, s = z * (window.devicePixelRatio || 1), p = state.pages[i];
  if (s <= baseScale(i) * 1.02) { hi.style.display = 'none'; hi.width = hi.height = 0; delete hi.dataset.r; return; }
  const pr = d.getBoundingClientRect(), vr = viewport().getBoundingClientRect(), padX = vr.width * 0.25, padY = vr.height * 0.25;
  const x1 = Math.max(0, (vr.left - padX - pr.left) / z), y1 = Math.max(0, (vr.top - padY - pr.top) / z);
  const x2 = Math.min(p.w, (vr.right + padX - pr.left) / z), y2 = Math.min(p.h, (vr.bottom + padY - pr.top) / z);
  if (x2 - x1 < 1 || y2 - y1 < 1) return;
  const key = [x1, y1, x2 - x1, y2 - y1].map(n => n.toFixed(1)).join(',') + '@' + s.toFixed(3);
  if (hi.dataset.k === key) return;
  detailTasks.get(i)?.cancel();
  const pdf = state.pdf, page = await pdf.getPage(i + 1);
  const vp = page.getViewport({ scale: s, offsetX: -x1 * s, offsetY: -y1 * s });
  const tmp = document.createElement('canvas'); tmp.width = Math.ceil((x2 - x1) * s); tmp.height = Math.ceil((y2 - y1) * s);
  const ctx = tmp.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, tmp.width, tmp.height);
  const task = page.render({ canvasContext: ctx, viewport: vp }); detailTasks.set(i, task);
  try { await task.promise; } catch { return; }
  if (state.pdf !== pdf || !visible.has(i) || Math.abs(state.zoom - z) > 1e-6) return;
  hi.width = tmp.width; hi.height = tmp.height; hi.getContext('2d')!.drawImage(tmp, 0, 0);
  hi.dataset.k = key; hi.dataset.r = [x1, y1, x2 - x1, y2 - y1].join(',');
  Object.assign(hi.style, { display: 'block', left: x1 * z + 'px', top: y1 * z + 'px', width: (x2 - x1) * z + 'px', height: (y2 - y1) * z + 'px' });
}
let detailT = 0;
function queueDetail() { clearTimeout(detailT); detailT = window.setTimeout(() => visible.forEach(i => { const r = pageEl(i)?.getBoundingClientRect(), v = viewport().getBoundingClientRect(); if (r && r.bottom > v.top && r.top < v.bottom) renderDetail(i); }), 140); }

/* ---------- zoom / navigation ---------- */
let zoomT = 0;
export function setZoom(z: number, anchor?: { x: number; y: number }) {
  const vp = viewport(), old = state.zoom;
  z = Math.min(16, Math.max(0.05, z)); if (z === old) return;
  const r = vp.getBoundingClientRect();
  const ax = anchor ? anchor.x : r.left + r.width / 2, ay = anchor ? anchor.y : r.top + r.height / 2;
  // keep the point of the drawing under the anchor fixed: measure it on the nearest page, since gaps between pages do not scale
  let el: HTMLElement | undefined, best = Infinity;
  for (const i of visible.size ? visible : state.pages.map((_, k) => k)) {
    const pr = pageEl(i)?.getBoundingClientRect(); if (!pr) continue;
    const dd = ay < pr.top ? pr.top - ay : ay > pr.bottom ? ay - pr.bottom : 0; if (dd < best) { best = dd; el = pageEl(i); }
  }
  const before = el?.getBoundingClientRect(), px = before ? (ax - before.left) / old : 0, py = before ? (ay - before.top) / old : 0;
  state.zoom = z; layout();
  if (el && before) { const after = el.getBoundingClientRect(); vp.scrollLeft += after.left + px * z - ax; vp.scrollTop += after.top + py * z - ay; }
  emit('zoom');
  clearTimeout(zoomT); zoomT = window.setTimeout(() => { visible.forEach(renderCanvas); queueDetail(); }, 160);
}
export function fit(mode: 'width' | 'page') {
  const p = state.pages[currentPage()] || state.pages[0]; if (!p) return;
  const r = viewport().getBoundingClientRect();
  const z = mode === 'width' ? (r.width - 48) / p.w : Math.min((r.width - 48) / p.w, (r.height - 48) / p.h);
  setZoom(z);
}
export function currentPage(): number {
  const vp = viewport().getBoundingClientRect(), mid = vp.top + vp.height / 2;
  let best = 0, bd = Infinity;
  for (const i of visible.size ? visible : new Set(state.pages.map((_, k) => k))) {
    const r = pageEl(i)?.getBoundingClientRect(); if (!r) continue;
    const dd = mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0;
    if (dd < bd) { bd = dd; best = i; }
  }
  return best;
}
export function goToPage(i: number, at?: Pt) {
  const d = pageEl(i); if (!d) return;
  const vp = viewport();
  if (at) { vp.scrollTop = d.offsetTop + pagesEl().offsetTop + at[1] * state.zoom - vp.clientHeight / 2; vp.scrollLeft = d.offsetLeft + at[0] * state.zoom - vp.clientWidth / 2; }
  else vp.scrollTop = d.offsetTop + pagesEl().offsetTop - 12;
}

/* ---------- overlay rendering ---------- */
export function renderOverlay(i: number) {
  const d = pageEl(i); if (!d) return;
  const sc = scaleFor(i), z = state.zoom;
  let s = '';
  if (ui.diff[i] && ui.showDiff) s += `<image href="${ui.diff[i]}" x="0" y="0" width="${state.pages[i].w}" height="${state.pages[i].h}" preserveAspectRatio="none" pointer-events="none"/>`;
  state.links.forEach((l, k) => { if (l.page === i) s += `<rect data-link="${k}" x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" fill="#2563eb" fill-opacity=".12" stroke="#2563eb" stroke-width="${0.8 / z}" style="cursor:pointer"><title>Go to ${l.label}</title></rect>`; });
  for (const h of ui.search.hits) if (h.page === i) s += `<rect x="${h.x - 1}" y="${h.y - 1}" width="${h.w + 2}" height="${h.h + 2}" fill="${h === ui.search.hits[ui.search.cur] ? '#f97316' : '#fde047'}" fill-opacity=".45" stroke="#f97316" stroke-width="${(h === ui.search.hits[ui.search.cur] ? 2 : 0.5) / z}" pointer-events="none"/>`;
  if (!ui.hideMarkups) for (const m of state.markups) if (m.page === i) s += `<g data-id="${m.id}">${m.type === 'note' && m.text ? `<title>${m.text.replace(/</g, '&lt;')}</title>` : ''}${primsToSvg(markupPrims(m, sc), true)}</g>`;
  if (ui.draft && ui.draft.page === i) s += `<g opacity=".85" pointer-events="none">${primsToSvg(markupPrims(ui.draft, sc))}</g>`;
  for (const id of state.selection) {
    const m = byId(id); if (!m || m.page !== i) continue;
    const b = selBox(m);
    s += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="#2563eb" stroke-width="${1 / z}" stroke-dasharray="${4 / z} ${3 / z}" pointer-events="none"/>`;
    if (state.selection.size === 1 && m.pts.length <= 60 && m.type !== 'pen' && m.type !== 'highlight')
      m.pts.forEach((p, k) => { s += `<circle data-h="${k}" cx="${p[0]}" cy="${p[1]}" r="${4.5 / z}" fill="#fff" stroke="#2563eb" stroke-width="${1.5 / z}" style="cursor:crosshair"/>`; });
  }
  if (ui.snap && ui.snap.page === i) s += `<rect x="${ui.snap.p[0] - 5 / z}" y="${ui.snap.p[1] - 5 / z}" width="${10 / z}" height="${10 / z}" fill="none" stroke="#16a34a" stroke-width="${2 / z}" pointer-events="none"/>`;
  if (ui.marquee && ui.marquee.page === i) {
    const b = bbox([ui.marquee.a, ui.marquee.b]);
    s += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#2563eb" fill-opacity=".08" stroke="#2563eb" stroke-width="${1 / z}" pointer-events="none"/>`;
  }
  for (const c of Object.values(ui.cursors)) if (c.page === i)
    s += `<g pointer-events="none" transform="translate(${c.x} ${c.y}) scale(${1 / z})"><path d="M0 0L0 16L4.5 12L8 19L10.5 18L7 11L13 11Z" fill="${c.color}" stroke="#fff"/><text x="14" y="24" font-size="11" font-family="sans-serif" fill="${c.color}" font-weight="700">${c.name.replace(/</g, '')}</text></g>`;
  d.querySelector('svg')!.innerHTML = s;
}
function selBox(m: Markup) {
  if (m.type === 'circle' && m.pts.length > 1) { const r = dist(m.pts[0], m.pts[1]) + 3; return { x: m.pts[0][0] - r, y: m.pts[0][1] - r, w: r * 2, h: r * 2 }; }
  if (m.type === 'legend') { const sz = legendSize(m, scaleFor(m.page)); return { x: m.pts[0][0] - 2, y: m.pts[0][1] - 2, w: sz.w + 4, h: sz.h + 4 }; }
  const b = bbox(m.pts), pad = (m.type === 'symbol' ? (m.size || 24) / 2 : m.type === 'stamp' ? (m.image ? Math.max(m.size || 120, (m.size || 120) * (m.aspect || 0.5)) / 2 : (m.size || 18) * (2 + (m.text || '').length * 0.3)) : m.type === 'count' ? 7 : 3) + 2;
  if (m.type === 'text' || m.type === 'callout' || m.type === 'note') {
    const lines = (m.text || 'Text').split('\n'), fs = m.style.fontSize, p = m.pts[m.pts.length - 1];
    const w = m.type === 'note' ? 18 : Math.max(...lines.map(l => l.length)) * fs * 0.53 + fs * 0.8, h = m.type === 'note' ? 18 : lines.length * fs * 1.25 + fs * 0.5;
    const bb = bbox([...m.pts, [p[0] + w, p[1] + h]]);
    return { x: bb.x - 2, y: bb.y - 2, w: bb.w + 4, h: bb.h + 4 };
  }
  return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
}
/** Redraw overlays for the pages on screen; pages scrolled away are drawn when they come back into view. */
export function renderAll() { visible.forEach(i => renderOverlay(i)); }
on('markups', renderAll); on('selection', renderAll); on('zoom', renderAll); on('draft', (i?: number) => i == null ? renderAll() : renderOverlay(i));

/* ---------- tools ---------- */
const DRAG: MarkupType[] = ['line', 'arrow', 'rect', 'ellipse', 'circle', 'cloud', 'm-length', 'callout'];
const FREE: MarkupType[] = ['pen', 'highlight'];
const CLICK: MarkupType[] = ['polygon', 'polyline', 'm-polylength', 'm-area', 'm-volume', 'm-angle'];
const POINT: MarkupType[] = ['text', 'note', 'stamp', 'symbol', 'count', 'legend'];
const NOSNAP = new Set(['pen', 'highlight', 'text', 'note', 'stamp', 'symbol', 'count', 'legend', 'callout']);
/** Snap to the corners and ends of existing markups (and the start of the shape being drawn), so shapes close and chain exactly. Alt turns it off. */
function snapTo(page: number, p: Pt, e: MouseEvent): Pt {
  const had = ui.snap; ui.snap = null;
  if (e.altKey || NOSNAP.has(state.tool) || state.tool === 'select' && !drag) return p;
  const tol = 8 / state.zoom; let best = tol, hit: Pt | null = null;
  const test = (q: Pt) => { const d = dist(p, q); if (d < best) { best = d; hit = q; } };
  for (const m of state.markups) if (m.page === page && m.type !== 'pen' && m.type !== 'highlight' && !(drag?.k === 'handle' && drag.id === m.id)) m.pts.forEach(test);
  if (ui.draft && ui.draft.page === page) ui.draft.pts.slice(0, -1).forEach(test);
  if (hit) ui.snap = { page, p: hit };
  if (had && !hit) renderOverlay(had.page);
  return hit || p;
}
const STICKY = new Set(['pen', 'highlight', 'symbol', 'count', 'stamp', 'eraser', 'm-length', 'm-area', 'm-polylength']);

function evPoint(e: MouseEvent, page?: number): { page: number; p: Pt } | null {
  let el: HTMLElement | null = page != null ? pageEl(page)! : (e.target as HTMLElement).closest?.('.page') as HTMLElement | null;
  if (!el) return null;
  const r = el.getBoundingClientRect(), i = +el.dataset.i!;
  const cl = (v: number, mx: number) => page != null ? Math.max(0, Math.min(mx, v)) : v;
  return { page: i, p: [cl((e.clientX - r.left) / state.zoom, state.pages[i].w), cl((e.clientY - r.top) / state.zoom, state.pages[i].h)] };
}

type Drag =
  | { k: 'pan'; x: number; y: number; sl: number; st: number }
  | { k: 'move'; page: number; start: Pt; orig: Map<string, Pt[]>; moved: boolean }
  | { k: 'handle'; page: number; id: string; h: number; orig: Pt[] }
  | { k: 'draw'; page: number }
  | { k: 'marquee'; page: number };
let drag: Drag | null = null;
let clipboard: Markup[] = [];
let spaceDown = false;

async function finishDraft() {
  const d = ui.draft; if (!d) return;
  ui.draft = null; ui.snap = null;
  const min = d.type === 'm-angle' ? 3 : d.type === 'polygon' || d.type === 'm-area' || d.type === 'm-volume' ? 3 : 2;
  if (CLICK.includes(d.type)) { d.pts.pop(); while (d.pts.length > 1 && dist(d.pts[d.pts.length - 1], d.pts[d.pts.length - 2]) < 0.5) d.pts.pop(); }
  if (d.pts.length < min || (d.pts.length === 2 && dist(d.pts[0], d.pts[1]) < 3)) { emit('draft', d.page); return; }
  if (d.type === 'callout') { const t = await askText('Callout text', '', { multiline: true }); if (!t) { emit('draft', d.page); return; } d.text = t; }
  if (d.type === 'm-volume') {
    const u = scaleFor(d.page).unit;
    const t = await askText('Depth / thickness', u === 'ft' ? '4"' : '0.1', { hint: `e.g. 4", 6 in, 1'-0", 150mm` });
    const pd = t ? parseDistance(t, u) : null; d.depth = pd ? convert(pd.value, pd.unit, u) : 1;
  }
  addMarkups([d]);
  if (STICKY.has(state.tool)) select([]); else { setTool('select'); select([d.id]); }
}
function cancelDraft() { ui.snap = null; if (ui.draft) { const p = ui.draft.page; ui.draft = null; emit('draft', p); } calPts = []; }

let calPts: { page: number; p: Pt }[] = [];
async function calibrateClick(page: number, p: Pt) {
  calPts.push({ page, p });
  if (calPts.length === 1) { toast('Click the second point of a known distance'); ui.draft = makeMarkup('line', page, [p, p], { style: { ...state.style, stroke: '#2563eb', width: 1.5 } }); return; }
  const [a, b] = calPts; calPts = []; ui.draft = null; emit('draft', page);
  if (a.page !== b.page || dist(a.p, b.p) < 2) return;
  const t = await askText('Known distance between the two points', '', { hint: `Examples: 25'  ·  12'-6"  ·  7.5 m  ·  300 mm` });
  const d = t ? parseDistance(t, 'ft') : null; if (!d) { if (t) toast('Could not read that distance'); return; }
  const unit = d.unit === 'in' ? 'ft' : d.unit === 'mm' || d.unit === 'cm' ? 'm' : d.unit;
  const val = convert(d.value, d.unit, unit);
  setScale({ ppu: dist(a.p, b.p) / val, unit, label: `Calibrated (${t})` }, page);
  setTool('select');
}
export function setScale(sc: import('./types').Scale | null, page?: number) {
  if (page == null) { state.docScale = sc; state.scales = {}; } else if (sc) state.scales[page] = sc; else delete state.scales[page];
  state.dirty = true; emit('markups'); emit('doc');
}

async function placePoint(type: MarkupType, page: number, p: Pt) {
  const extra: Partial<Markup> = {};
  if (type === 'text') { const t = await askText('Text', '', { multiline: true, hint: '⌘↩ to confirm' }); if (!t) return; extra.text = t; }
  if (type === 'note') { const t = await askText('Note', '', { multiline: true }); if (!t) return; extra.text = t; }
  if (type === 'stamp') {
    const st = state.stamp, today = new Date().toLocaleDateString();
    if (st?.kind === 'image') { extra.image = st.image; extra.aspect = st.aspect; extra.size = 130; extra.subject = st.name; }
    else if (st) { extra.text = st.text; extra.size = 16; extra.subject = st.name; extra.style = { ...state.style, stroke: st.color || state.style.stroke }; extra.sub = st.sub === 'date' ? today : st.sub === 'name' ? state.author : st.sub === 'name-date' ? `${state.author} · ${today}` : undefined; }
    else { extra.text = state.stampText; extra.size = 16; }
  }
  if (type === 'symbol') {
    const { symbolById } = await import('./symbols'); const s = symbolById(state.symbolId); if (!s) { toast('Pick a symbol from the Symbols tab first'); return; }
    extra.symbolId = s.id; extra.size = state.symbolSize; extra.subject = state.defaultSubject || s.name;
  }
  const m = makeMarkup(type, page, [p], extra);
  addMarkups([m]);
  if (!STICKY.has(type)) { setTool('select'); select([m.id]); }
}

export function initInteractions() {
  const vp = viewport();
  vp.addEventListener('scroll', queueDetail, { passive: true });
  vp.addEventListener('contextmenu', e => { e.preventDefault(); const hit = evPoint(e); if (!hit) return; const id = ((e.target as HTMLElement).closest?.('[data-id]') as HTMLElement | null)?.dataset.id; ui.onMenu?.(e, id, hit.page, hit.p); });
  vp.addEventListener('wheel', e => {
    // pinch and ⌘-scroll always zoom; a plain mouse wheel zooms too when that preference is on (Shift keeps it scrolling)
    if (e.ctrlKey || e.metaKey || (ui.wheelZoom && !e.shiftKey && e.deltaX === 0 && Math.abs(e.deltaY) >= 4)) {
      e.preventDefault();
      const notch = Math.abs(e.deltaY) >= 50 && e.deltaMode === 0 || e.deltaMode === 1; // a wheel click, not a trackpad glide
      setZoom(state.zoom * (notch ? (e.deltaY < 0 ? 1.2 : 1 / 1.2) : Math.exp(-e.deltaY * 0.01)), { x: e.clientX, y: e.clientY });
    }
  }, { passive: false });

  const touches = new Map<number, { x: number; y: number }>(); let pinch = 0, pmx = 0, pmy = 0;
  vp.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); }, true);
  const endTouch = (e: PointerEvent) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = 0; };
  vp.addEventListener('pointerup', endTouch, true); vp.addEventListener('pointercancel', endTouch, true);
  vp.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size !== 2) return;
    e.stopPropagation();
    const [a, b] = [...touches.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (pinch) { vp.scrollLeft -= mx - pmx; vp.scrollTop -= my - pmy; setZoom(state.zoom * d / pinch, { x: mx, y: my }); } else { drag = null; cancelDraft(); ui.marquee = null; }
    pinch = d; pmx = mx; pmy = my;
  }, true);

  vp.addEventListener('pointerdown', async e => {
    if (e.button === 2 || touches.size > 1) return;
    const tool = state.tool, tgt = e.target as HTMLElement;
    const lk0 = (tgt as any).dataset?.link;
    if (lk0 != null && e.button === 0 && (tool === 'select' || tool === 'pan') && !spaceDown) { const l = state.links[+lk0]; if (l) { goToPage(l.target); return; } }
    if (e.button === 1 || tool === 'pan' || spaceDown) { drag = { k: 'pan', x: e.clientX, y: e.clientY, sl: vp.scrollLeft, st: vp.scrollTop }; vp.setPointerCapture(e.pointerId); return; }
    const hit = evPoint(e); if (!hit) { if (tool === 'select') select([]); return; }
    const page = hit.page, p = tool === 'select' || tool === 'eraser' || tool === 'similar' ? hit.p : snapTo(hit.page, hit.p, e);
    const id = (tgt.closest?.('[data-id]') as HTMLElement | null)?.dataset.id;
    vp.setPointerCapture(e.pointerId);
    const lk = (tgt as any).dataset?.link;
    if (lk != null && (tool === 'select') && !id) { const l = state.links[+lk]; if (l) { goToPage(l.target); return; } }
    if (tool === 'similar') { ui.marquee = { page, a: p, b: p }; drag = { k: 'marquee', page }; return; }
    if (tool === 'select') {
      const h = tgt.dataset?.h;
      if (h != null && state.selection.size === 1) { const sid = [...state.selection][0]; drag = { k: 'handle', page, id: sid, h: +h, orig: byId(sid)!.pts.map(q => [...q] as Pt) }; return; }
      if (id) {
        if (e.shiftKey) select([id], true); else if (!state.selection.has(id)) select([id]);
        const orig = new Map<string, Pt[]>(); for (const s of state.selection) { const m = byId(s); if (m && m.page === page) orig.set(s, m.pts.map(q => [...q] as Pt)); }
        drag = { k: 'move', page, start: p, orig, moved: false };
      } else { if (!e.shiftKey) select([]); ui.marquee = { page, a: p, b: p }; drag = { k: 'marquee', page }; }
      return;
    }
    if (tool === 'eraser') { if (id) deleteMarkups([id]); return; }
    if (tool === 'calibrate') { await calibrateClick(page, p); emit('draft', page); return; }
    const type = tool as MarkupType;
    if (POINT.includes(type)) { await placePoint(type, page, p); return; }
    if (DRAG.includes(type) || FREE.includes(type)) { ui.draft = makeMarkup(type, page, FREE.includes(type) ? [p] : [p, p]); drag = { k: 'draw', page }; return; }
    if (CLICK.includes(type)) {
      if (!ui.draft || ui.draft.page !== page) ui.draft = makeMarkup(type, page, [p, p]);
      else {
        ui.draft.pts[ui.draft.pts.length - 1] = p; ui.draft.pts.push(p);
        if (type === 'm-angle' && ui.draft.pts.length === 4) await finishDraft();
      }
      emit('draft', page);
    }
  });

  vp.addEventListener('pointermove', e => {
    if (drag?.k === 'pan') { vp.scrollLeft = drag.sl - (e.clientX - drag.x); vp.scrollTop = drag.st - (e.clientY - drag.y); return; }
    const page = drag && 'page' in drag ? drag.page : ui.draft ? ui.draft.page : undefined;
    const hit = evPoint(e, page); if (!hit) return;
    let p = hit.p;
    ui.onCursor?.(hit.page, p[0], p[1]);
    if (drag?.k === 'handle' || (ui.draft && !FREE.includes(ui.draft.type)) || (!drag && state.tool !== 'select' && state.tool !== 'pan' && !NOSNAP.has(state.tool) && state.tool !== 'eraser' && state.tool !== 'similar')) { p = snapTo(hit.page, p, e); if (ui.snap && !ui.draft && !drag) renderOverlay(hit.page); }
    if (drag?.k === 'move') {
      const dx = p[0] - drag.start[0], dy = p[1] - drag.start[1];
      if (!drag.moved && Math.hypot(dx, dy) * state.zoom < 3) return;
      drag.moved = true;
      for (const [id, o] of drag.orig) byId(id)!.pts = o.map(q => [q[0] + dx, q[1] + dy] as Pt);
      renderOverlay(drag.page);
    } else if (drag?.k === 'handle') {
      const m = byId(drag.id)!; m.pts = m.pts.map((q, k) => k === (drag as any).h ? p : q); renderOverlay(drag.page);
    } else if (drag?.k === 'marquee' && ui.marquee) { ui.marquee.b = p; renderOverlay(drag.page); }
    else if (ui.draft) {
      const d = ui.draft;
      if (FREE.includes(d.type)) { if (drag && dist(d.pts[d.pts.length - 1], p) * state.zoom > 2) d.pts.push(p); }
      else {
        if (e.shiftKey && d.pts.length >= 2 && (d.type === 'rect' || d.type === 'ellipse')) { // Shift: perfect square / circle
          const o = d.pts[0], sz = Math.max(Math.abs(p[0] - o[0]), Math.abs(p[1] - o[1])); p = [o[0] + sz * Math.sign(p[0] - o[0] || 1), o[1] + sz * Math.sign(p[1] - o[1] || 1)];
        } else if (e.shiftKey && d.pts.length >= 2 && d.type !== 'cloud' && d.type !== 'circle') p = snap45(d.pts[d.pts.length - 2], p);
        d.pts[d.pts.length - 1] = p;
      }
      renderOverlay(d.page);
    }
  });

  const up = async (e: PointerEvent) => {
    const d = drag; drag = null;
    try { vp.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (!d) return;
    if (d.k === 'move' && d.moved) {
      const moved = new Map<string, Pt[]>(); for (const id of d.orig.keys()) moved.set(id, byId(id)!.pts);
      for (const [id, o] of d.orig) byId(id)!.pts = o; // restore, then commit through the store so undo + sync see it
      updateMarkups([...moved.keys()], m => { m.pts = moved.get(m.id)!; });
    } else if (d.k === 'handle') {
      const m = byId(d.id)!, np = m.pts; m.pts = d.orig; updateMarkups([d.id], x => { x.pts = np; });
    } else if (d.k === 'marquee' && ui.marquee) {
      const b = bbox([ui.marquee.a, ui.marquee.b]); ui.marquee = null;
      if (state.tool === 'similar') { renderOverlay(d.page); if (b.w > 4 && b.h > 4) ui.onRegion?.(d.page, [b.x, b.y, b.w, b.h]); return; }
      const ids = b.w + b.h < 3 ? [] : state.markups.filter(m => { if (m.page !== d.page) return false; const mb = bbox(m.pts); return mb.x >= b.x && mb.y >= b.y && mb.x2 <= b.x2 && mb.y2 <= b.y2; }).map(m => m.id);
      select(ids, e.shiftKey); renderOverlay(d.page);
    } else if (d.k === 'draw') await finishDraft();
  };
  vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);
  vp.addEventListener('dblclick', async e => {
    if (ui.draft && CLICK.includes(ui.draft.type)) { ui.draft.pts.pop(); await finishDraft(); return; }
    const id = ((e.target as HTMLElement).closest?.('[data-id]') as HTMLElement | null)?.dataset.id; const m = id && byId(id);
    if (m && state.tool === 'select' && ['text', 'callout', 'note', 'stamp', 'symbol'].includes(m.type)) {
      const t = await askText(m.type === 'symbol' ? 'Symbol label' : 'Edit text', m.text || '', { multiline: m.type !== 'stamp' && m.type !== 'symbol' });
      if (t != null) updateMarkups([m.id], x => { x.text = t; });
    }
  });

  window.addEventListener('keydown', async e => {
    const el = e.target as HTMLElement; if (el.closest('input,textarea,select,[contenteditable]')) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (k === ' ') { spaceDown = true; e.preventDefault(); return; }
    if (mod && k === 'z') { e.preventDefault(); const s = await import('./store'); e.shiftKey ? s.redo() : s.undo(); return; }
    if (mod && k === 'c') { clipboard = state.markups.filter(m => state.selection.has(m.id)).map(m => JSON.parse(JSON.stringify(m))); return; }
    if (mod && k === 'v' && clipboard.length) {
      const pg = currentPage();
      clipboard = clipboard.map(m => ({ ...m, id: uid(), page: pg, pts: m.pts.map(q => [q[0] + 14, q[1] + 14] as Pt), created: new Date().toISOString() }));
      addMarkups(clipboard.map(m => JSON.parse(JSON.stringify(m)))); select(clipboard.map(m => m.id)); return;
    }
    if (mod && k === 'a') { e.preventDefault(); const pg = currentPage(); select(state.markups.filter(m => m.page === pg).map(m => m.id)); return; }
    if (mod && (k === '=' || k === '+')) { e.preventDefault(); setZoom(state.zoom * 1.25); return; }
    if (mod && k === '-') { e.preventDefault(); setZoom(state.zoom / 1.25); return; }
    if (mod && k === '0') { e.preventDefault(); fit('page'); return; }
    if (mod) return;
    if (k === 'escape') { if (ui.draft || calPts.length) cancelDraft(); else if (state.tool !== 'select') setTool('select'); else select([]); return; }
    if (k === 'enter' && ui.draft) { await finishDraft(); return; }
    if ((k === 'delete' || k === 'backspace') && state.selection.size) { e.preventDefault(); deleteMarkups([...state.selection]); return; }
    if (k.startsWith('arrow') && state.selection.size) {
      e.preventDefault(); const n = e.shiftKey ? 10 : 1, dx = k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, dy = k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0;
      updateMarkups([...state.selection], m => { m.pts = m.pts.map(q => [q[0] + dx, q[1] + dy] as Pt); }); return;
    }
    const keys: Record<string, string> = { v: 'select', h: 'pan', p: 'pen', i: 'highlight', l: 'line', a: 'arrow', r: 'rect', e: 'ellipse', o: 'circle', c: 'cloud', g: 'polygon', t: 'text', q: 'callout', n: 'note', s: 'stamp', d: 'legend', m: 'm-length', u: 'm-area', k: 'count', x: 'eraser', f: 'similar' };
    if (keys[k]) { cancelDraft(); setTool(keys[k]); }
  });
  window.addEventListener('keyup', e => { if (e.key === ' ') spaceDown = false; });
  on('tool', () => { cancelDraft(); vp.dataset.tool = state.tool; });
  void mutate;
}

/** Render a page to a JPEG data URL (used by Claude's view_page tool). Longest side = maxPx. */
export async function pageImage(i: number, maxPx = 1568, withMarkups = true, ref?: import('./types').RefDoc): Promise<{ data: string; k: number; w: number; h: number }> {
  const p = (ref ? ref.pages : state.pages)[i], k = maxPx / Math.max(p.w, p.h);
  const page = await (ref ? ref.pdf : state.pdf).getPage(i + 1), vp = page.getViewport({ scale: k });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  if (withMarkups && !ref) {
    const sc = scaleFor(i);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${c.width}" height="${c.height}" viewBox="0 0 ${p.w} ${p.h}">${state.markups.filter(m => m.page === i).map(m => primsToSvg(markupPrims(m, sc))).join('')}</svg>`;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode().catch(() => {}); try { ctx.drawImage(img, 0, 0); } catch { /* markup layer is optional */ }
  }
  return { data: c.toDataURL('image/jpeg', 0.82).split(',')[1], k, w: c.width, h: c.height };
}
