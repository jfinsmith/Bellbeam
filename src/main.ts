import './style.css';
import type { Markup, Scale } from './types';
import { STATUSES } from './types';
import { state, on, emit, setTool, select, updateMarkups, deleteMarkups, addMarkups, byId, undo, redo, scaleFor, uid } from './store';
import { openDocument, initInteractions, setZoom, fit, currentPage, goToPage, setScale } from './viewer';
import { SCALE_PRESETS, DEFAULT_SCALE, measure, fmtLength, parseDistance, convert } from './geometry';
import { SYMBOLS, CATEGORIES, searchSymbols } from './symbols';
import { symbolSvg } from './draw';
import { buildPdf, markupsCsv, markupRow, takeoff, budgetSummary, estimateCsv } from './exportpdf';
import { metaChanged, makeMarkup } from './store';
import { ui, addReference, renderAll } from './viewer';
import { findSimilar, compareRevision, buildSheetLinks } from './analysis';
import { createDocument, DOC_KINDS } from './paperwork';
import { askForm } from './dialogs';
import { autosave, recoverable, recover, clearAutosave } from './autosave';
import { applyMeta } from './store';
import type { CostBasis, ChangeOrder } from './types';
import { bridge, isDesktop } from './platform';
import { askText, toast } from './dialogs';
import { ask, resetChat, MODEL } from './assistant';
import { session, joinSession, leaveSession } from './collab';
import { samplePdf, sampleSpec } from './sample';
import { initUpdates } from './updates';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
if (isDesktop) document.body.classList.add('desktop');

/* ---------- tabs ---------- */
document.querySelectorAll<HTMLElement>('.tabs').forEach(nav => nav.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button'); if (!b) return;
  showTab(nav.dataset.for!, b.dataset.tab!);
}));
function showTab(side: string, tab: string) {
  const aside = $('#' + side);
  aside.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', (x as HTMLElement).dataset.tab === tab));
  aside.querySelectorAll<HTMLElement>('section').forEach(s => { s.hidden = s.dataset.pane !== tab; });
}

/* ---------- tools ---------- */
const I: Record<string, string> = {
  select: 'M4 2l11 8-5 1 3 6-2 1-3-6-4 3z', pan: 'M10 2v16M2 10h16M10 2l-2 2m2-2l2 2M10 18l-2-2m2 2l2-2M2 10l2-2m-2 2l2 2M18 10l-2-2m2 2l-2 2', pen: 'M3 17l1-4 9-9 3 3-9 9zM12 5l3 3',
  highlight: 'M4 14l8-10 4 3-8 10zM3 18h8', line: 'M3 17L17 3', arrow: 'M3 17L17 3M9 3h8v8', rect: 'M3 5h14v10H3z', ellipse: 'M10 4c4 0 7 2.7 7 6s-3 6-7 6-7-2.700-7-6 3-6 7-6z',
  polygon: 'M10 2l8 6-3 9H5L2 8z', polyline: 'M2 15l5-9 5 6 6-9', cloud: 'M5 15a3 3 0 010-6 4 4 0 017-2 3.500 3.500 0 015 3 2.500 2.500 0 01-1 5z', text: 'M4 5V3h12v2M10 3v14M7 17h6',
  callout: 'M8 3h10v7H8zM8 7L2 16', note: 'M3 3h14v10H9l-4 4v-4H3z', stamp: 'M7 3h6v5l3 3v3H4v-3l3-3zM4 17h12', symbol: 'M10 3a7 7 0 100 14 7 7 0 000-14zM10 6v8M6 10h8', eraser: 'M3 13l8-9 6 5-7 8H6zM9 17h9',
  'm-length': 'M2 13h16M2 10v6M18 10v6M6 13v-2M10 13v-3M14 13v-2', 'm-polylength': 'M2 16l5-10 6 6 5-8M2 13v6M18 1v6', 'm-area': 'M3 4h14v12H3zM3 9l5-5M3 14l10-10M8 16l9-9M13 16l4-4',
  'm-volume': 'M3 7l7-4 7 4v7l-7 4-7-4zM3 7l7 4 7-4M10 11v7', 'm-angle': 'M3 17h14M3 17L13 4M9 17a6 6 0 00-2-5', count: 'M10 2a8 8 0 100 16 8 8 0 000-16zM6 10l3 3 5-6', calibrate: 'M2 6h16v8H2zM6 6v3M10 6v4M14 6v3', similar: 'M8 3a5 5 0 100 10A5 5 0 008 3zM12 12l6 6M3 16h3M3 13v3',
};
const GROUPS: [string, [string, string, string][]][] = [
  ['Navigate', [['select', 'Select', 'V'], ['pan', 'Pan', 'H'], ['eraser', 'Eraser', 'X']]],
  ['Markup', [['pen', 'Pen', 'P'], ['highlight', 'Highlight', 'I'], ['line', 'Line', 'L'], ['arrow', 'Arrow', 'A'], ['rect', 'Rectangle', 'R'], ['ellipse', 'Ellipse', 'E'], ['polygon', 'Polygon', 'G'], ['polyline', 'Polyline', ''],
    ['cloud', 'Cloud', 'C'], ['text', 'Text', 'T'], ['callout', 'Callout', 'Q'], ['note', 'Note', 'N'], ['stamp', 'Stamp', 'S'], ['symbol', 'Symbol', '']]],
  ['Measure', [['calibrate', 'Calibrate', ''], ['m-length', 'Length', 'M'], ['m-polylength', 'Polylength', ''], ['m-area', 'Area', 'U'], ['m-volume', 'Volume', ''], ['m-angle', 'Angle', ''], ['count', 'Count', 'K'], ['similar', 'Find similar', 'F']]],
];
const STAMPS = ['APPROVED', 'APPROVED AS NOTED', 'REVISE & RESUBMIT', 'REJECTED', 'REVIEWED', 'FOR CONSTRUCTION', 'NOT FOR CONSTRUCTION', 'PRELIMINARY', 'AS-BUILT', 'VOID', 'RECEIVED', 'FIELD VERIFY', 'HOLD', 'COMPLETE'];
function renderTools() {
  $('#p-tools').innerHTML = GROUPS.map(([g, ts]) => `<h4>${g}</h4><div class="tgrid">${ts.map(([id, n, k]) => `<button class="tool${state.tool === id ? ' on' : ''}" data-tool="${id}" title="${n}${k ? ` (${k})` : ''}"><svg viewBox="0 0 20 20"><path d="${I[id]}"/></svg>${n}</button>`).join('')}</div>`).join('')
    + `<h4>Stamp</h4><select id="stamp-sel" style="width:100%">${STAMPS.map(s => `<option${s === state.stampText ? ' selected' : ''}>${s}</option>`).join('')}</select>
       <p class="muted">Click-to-place shapes: click each corner, double-click or press Enter to finish. Hold Shift to snap to 45°. Esc cancels.</p>`;
}
$('#p-tools').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]'); if (b) { setTool(b.dataset.tool!); if (b.dataset.tool === 'symbol') showTab('left', 'symbols'); } });
$('#p-tools').addEventListener('change', e => { const t = e.target as HTMLSelectElement; if (t.id === 'stamp-sel') { state.stampText = t.value; setTool('stamp'); } });
on('tool', () => { renderTools(); renderProps(); });

/* ---------- symbols ---------- */
function renderSymbols() {
  const q = $<HTMLInputElement>('#sym-q').value, cat = $<HTMLSelectElement>('#sym-cat').value;
  const list = searchSymbols(q, cat);
  $('#sym-count').textContent = `${list.length} of ${SYMBOLS.length} symbols`;
  let html = '', last = '';
  for (const s of list) {
    if (!q && s.cat !== last) { html += `<div class="symcat">${esc(s.cat)}</div>`; last = s.cat; }
    html += `<button class="sym${state.symbolId === s.id ? ' on' : ''}" data-sym="${s.id}" title="${esc(s.name)} — ${esc(s.cat)}">${symbolSvg(s.id, '#101828')}<span>${esc(s.name)}</span></button>`;
  }
  $('#sym-grid').innerHTML = html || '<p class="muted" style="grid-column:1/-1">No symbols match. Try a trade, an abbreviation or a device name.</p>';
}
$('#sym-cat').innerHTML = `<option value="">All categories</option>` + CATEGORIES.map(c => `<option>${esc(c)}</option>`).join('');
$('#sym-q').addEventListener('input', renderSymbols); $('#sym-cat').addEventListener('change', renderSymbols);
$('#sym-grid').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-sym]'); if (!b) return;
  state.symbolId = b.dataset.sym!; setTool('symbol');
  document.querySelectorAll('.sym.on').forEach(x => x.classList.remove('on')); b.classList.add('on');
});

/* ---------- properties ---------- */
const SW = ['#e11d48', '#ea580c', '#f59e0b', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#db2777', '#111827', '#6b7280'];
function renderProps() {
  const sel = [...state.selection].map(byId).filter(Boolean) as Markup[], m = sel[0], st = m ? m.style : state.style;
  const ms = m && sel.length === 1 ? measure(m, scaleFor(m.page)) : null;
  const f = (label: string, html: string) => `<div class="f"><label>${label}</label>${html}</div>`;
  let h = `<h4>${sel.length ? (sel.length === 1 ? esc(m.subject) : `${sel.length} markups selected`) : 'Defaults for new markups'}</h4>`;
  if (ms) h += `<div class="kv"><b>${esc(ms.text)}</b>${ms.perimeter != null ? `Perimeter ${fmtLength(ms.perimeter, scaleFor(m.page).unit)} · ` : ''}Scale: ${esc(scaleFor(m.page).label)}</div>`;
  if (m) {
    h += f('Subject', `<input data-k="subject" value="${esc(m.subject)}"/>`);
    if (sel.length === 1 && ['text', 'callout', 'note', 'stamp', 'symbol'].includes(m.type)) h += f(m.type === 'symbol' ? 'Label' : 'Text', `<textarea data-k="text" rows="2">${esc(m.text || '')}</textarea>`);
    h += f('Status', `<select data-k="status">${STATUSES.map(s => `<option${s === m.status ? ' selected' : ''}>${s}</option>`).join('')}</select>`);
  }
  h += f('Colour', `<input type="color" data-k="stroke" value="${st.stroke}"/>`) + `<div class="f"><label></label><div class="sw">${SW.map(c => `<button data-sw="${c}" style="background:${c}"></button>`).join('')}</div></div>`;
  h += f('Fill', `<div class="row"><input type="checkbox" data-k="fillOn" ${st.fill ? 'checked' : ''} style="width:auto"/><input type="color" data-k="fill" value="${st.fill || '#fde047'}"/></div>`);
  h += f('Line width', `<input type="number" data-k="width" min="0.25" max="40" step="0.25" value="${st.width}"/>`);
  h += f('Opacity', `<input type="range" data-k="opacity" min="0.1" max="1" step="0.05" value="${st.opacity}"/>`);
  h += f('Font size', `<input type="number" data-k="fontSize" min="4" max="96" value="${st.fontSize}"/>`);
  if (!m || m.type === 'symbol' || m.type === 'stamp') h += f(m?.type === 'stamp' ? 'Stamp size' : 'Symbol size', `<input type="number" data-k="size" min="6" max="200" value="${m ? m.size || 24 : state.symbolSize}"/>`);
  if (m?.type === 'symbol') h += f('Rotation', `<input type="number" data-k="rotation" step="15" value="${m.rotation || 0}"/>`);
  if (m?.type === 'm-volume') h += f('Depth', `<input data-k="depth" value="${m.depth ?? 1}"/>`);
  if (m && sel.length === 1) h += `<h4>Photos</h4><div class="photos">${(m.photos || []).map((ph, i) => `<img src="${ph}" data-photo="${i}" title="Click to remove"/>`).join('')}<button data-act="photo">+ Photo</button></div>
    <h4>Create document${m.ref ? ` · ${esc(m.ref)}` : ''}</h4><div class="docbtns">${Object.keys(DOC_KINDS).map(k => `<button data-doc="${k}" title="${DOC_KINDS[k]}">${k}</button>`).join('')}</div>`;
  if (m) h += `<div class="row" style="margin-top:10px"><button data-act="dup">Duplicate</button><button data-act="front">Bring to front</button><span class="fill"></span><button data-act="del">Delete</button></div>
    <p class="muted">${esc(m.author)} · ${new Date(m.modified).toLocaleString()}</p>`;
  else h += `<p class="muted">Signed as <a href="#" data-act="author" style="color:var(--accent)">${esc(state.author)}</a>. Select a markup to edit it.</p>`;
  $('#p-props').innerHTML = h;
}
function applyProp(k: string, raw: string, checked: boolean) {
  const ids = [...state.selection];
  const num = (min: number, max: number) => Math.max(min, Math.min(max, +raw || min));
  const styleEdit = (s: Markup['style']) => {
    if (k === 'stroke') s.stroke = raw; else if (k === 'fill') s.fill = raw; else if (k === 'fillOn') s.fill = checked ? ($<HTMLInputElement>('#p-props [data-k=fill]').value) : '';
    else if (k === 'width') s.width = num(0.25, 40); else if (k === 'opacity') s.opacity = num(0.1, 1); else if (k === 'fontSize') s.fontSize = num(4, 96);
  };
  if (!ids.length) { styleEdit(state.style); if (k === 'size') state.symbolSize = num(6, 200); return; }
  updateMarkups(ids, m => {
    styleEdit(m.style);
    if (k === 'subject') m.subject = raw; else if (k === 'text') m.text = raw; else if (k === 'status') m.status = raw; else if (k === 'size') m.size = num(6, 200); else if (k === 'rotation') m.rotation = +raw || 0;
    else if (k === 'depth') { const u = scaleFor(m.page).unit, d = parseDistance(raw, u); if (d) m.depth = convert(d.value, d.unit, u); }
  });
}
$('#p-props').addEventListener('change', e => { const t = e.target as HTMLInputElement; if (t.dataset.k) { applyProp(t.dataset.k, t.value, t.checked); if (t.dataset.k !== 'opacity') renderProps(); } });
$('#p-props').addEventListener('click', async e => {
  const t = e.target as HTMLElement;
  if (t.dataset.sw) { applyProp('stroke', t.dataset.sw, false); renderProps(); }
  const act = t.dataset.act, ids = [...state.selection];
  if (t.dataset.doc) await makeDoc(t.dataset.doc, ids[0]);
  if (act === 'photo') { photoTarget = ids[0]; $<HTMLInputElement>('#photo-in').click(); }
  if (t.dataset.photo != null) updateMarkups([ids[0]], m => { m.photos = (m.photos || []).filter((_, i) => i !== +t.dataset.photo!); });
  if (act === 'del') deleteMarkups(ids);
  if (act === 'dup') { const cp = ids.map(byId).map(m => ({ ...JSON.parse(JSON.stringify(m)), id: uid(), pts: m!.pts.map(p => [p[0] + 14, p[1] + 14]) })) as Markup[]; addMarkups(cp); select(cp.map(m => m.id)); }
  if (act === 'front') { const ms = ids.map(byId) as Markup[]; deleteMarkups(ids); addMarkups(ms); select(ids); }
  if (act === 'author') { e.preventDefault(); const n = await askText('Your name on markups', state.author); if (n) { state.author = n; localStorage.setItem('bb.author', n); renderProps(); } }
});
on('selection', () => { renderProps(); if (state.selection.size) showTab('right', 'props'); markSelectedRows(); });

/* ---------- markups list ---------- */
let sortKey = 'page', sortDir = 1;
function renderList() {
  const q = $<HTMLInputElement>('#l-q').value.toLowerCase(), view = $<HTMLSelectElement>('#l-view').value;
  $('#l-count').textContent = `${state.markups.length}`;
  const money = (n: number) => n.toLocaleString(undefined, { style: 'currency', currency: 'USD' });
  if (view === 'takeoff') {
    const t = takeoff().filter(r => r.subject.toLowerCase().includes(q)), b = budgetSummary();
    $('#l-body').innerHTML = `<table><thead><tr><th>Subject</th><th class="num">Items</th><th class="num">Quantity</th><th>Unit</th><th>Priced by</th><th>Unit cost</th><th class="num">Extended</th></tr></thead><tbody>${t.map(r => `<tr><td>${esc(r.subject)}</td><td class="num">${r.items}</td><td class="num">${r.qty.toLocaleString()}</td><td>${r.qtyUnit}</td>
      <td><select data-basis="${esc(r.subject)}">${(['count', 'length', 'area', 'volume'] as CostBasis[]).map(x => `<option${x === r.basis ? ' selected' : ''}>${x}</option>`).join('')}</select></td>
      <td><input type="number" min="0" step="0.01" data-price="${esc(r.subject)}" value="${r.price || ''}" placeholder="0.00"/></td><td class="num">${r.cost ? money(r.cost) : ''}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="6">Estimate total</td><td class="num">${money(b.estimate)}</td></tr></tfoot></table>`;
    return;
  }
  if (view === 'budget') {
    const b = budgetSummary();
    $('#l-body').innerHTML = `<table><thead><tr><th>CO #</th><th>Title</th><th>Status</th><th>Amount</th><th></th></tr></thead><tbody>
      <tr><td>—</td><td>Original budget <span class="muted">(blank = takeoff estimate, ${money(b.estimate)})</span></td><td></td><td><input type="number" step="0.01" data-budget value="${state.budget || ''}" placeholder="${b.estimate}"/></td><td></td></tr>
      ${state.changeOrders.map(c => `<tr><td>${esc(c.no)}</td><td><input style="width:260px" data-co="${c.id}" data-k="title" value="${esc(c.title)}"/></td><td><select data-co="${c.id}" data-k="status">${['Pending', 'Approved', 'Rejected'].map(x => `<option${x === c.status ? ' selected' : ''}>${x}</option>`).join('')}</select></td>
        <td><input type="number" step="0.01" data-co="${c.id}" data-k="amount" value="${c.amount}"/></td><td><button data-codel="${c.id}">Remove</button></td></tr>`).join('')}
      <tr><td colspan="5"><button data-coadd>+ Add change order</button></td></tr></tbody>
      <tfoot><tr><td colspan="3">Approved changes</td><td class="num">${money(b.approved)}</td><td></td></tr><tr><td colspan="3">Revised budget</td><td class="num">${money(b.revised)}</td><td></td></tr><tr><td colspan="3">With pending (exposure)</td><td class="num">${money(b.exposure)}</td><td></td></tr></tfoot></table>`;
    return;
  }
  const cols: [string, string][] = [['subject', 'Subject'], ['type', 'Type'], ['label', 'Label / text'], ['measurement', 'Measurement'], ['page', 'Page'], ['status', 'Status'], ['author', 'Author'], ['date', 'Date']];
  let rows = state.markups.map(markupRow);
  if (q) rows = rows.filter(r => `${r.subject} ${r.type} ${r.label} ${r.status} ${r.author} ${r.measurement}`.toLowerCase().includes(q));
  rows.sort((a: any, b: any) => (a[sortKey] > b[sortKey] ? 1 : a[sortKey] < b[sortKey] ? -1 : 0) * sortDir);
  $('#l-body').innerHTML = `<table><thead><tr>${cols.map(([k, n]) => `<th data-sort="${k}">${n}${sortKey === k ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>${rows.map(r =>
    `<tr data-row="${r.id}"${state.selection.has(r.id) ? ' class="sel"' : ''}><td><span class="chip" style="background:${r.color}"></span>${esc(r.subject)}</td><td>${r.type}</td><td>${esc(r.label)}</td><td>${esc(r.measurement)}</td><td>${r.page}</td><td>${esc(r.status)}</td><td>${esc(r.author)}</td><td>${r.date}</td></tr>`).join('')}</tbody></table>`
    + (rows.length ? '' : `<p class="muted" style="padding:10px">${state.markups.length ? 'Nothing matches the filter.' : 'No markups yet. Pick a tool on the left, or ask Claude.'}</p>`);
}
function markSelectedRows() { document.querySelectorAll<HTMLElement>('#l-body tr[data-row]').forEach(r => r.classList.toggle('sel', state.selection.has(r.dataset.row!))); }
$('#l-body').addEventListener('click', e => {
  const th = (e.target as HTMLElement).closest<HTMLElement>('th[data-sort]');
  if (th) { if (sortKey === th.dataset.sort) sortDir = -sortDir; else { sortKey = th.dataset.sort!; sortDir = 1; } renderList(); return; }
  const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-row]'); const m = tr && byId(tr.dataset.row!);
  if (m) { setTool('select'); select([m.id], e.shiftKey || e.metaKey); goToPage(m.page, m.pts[0]); }
});
$('#l-body').addEventListener('change', e => {
  const t = e.target as HTMLInputElement, d = t.dataset;
  if (d.price != null) { state.costs[d.price] = { ...state.costs[d.price], price: Math.max(0, +t.value || 0) }; metaChanged(); }
  else if (d.basis != null) { state.costs[d.basis] = { price: state.costs[d.basis]?.price || 0, basis: t.value as CostBasis }; metaChanged(); }
  else if (d.budget != null) { state.budget = +t.value || 0; metaChanged(); }
  else if (d.co) { const c = state.changeOrders.find(x => x.id === d.co) as any; if (c) { c[d.k!] = d.k === 'amount' ? +t.value || 0 : t.value; metaChanged(); } }
});
$('#l-body').addEventListener('click', e => {
  const t = e.target as HTMLElement;
  if (t.dataset.coadd != null) { const n = (state.counters.CO || 0) + 1; state.counters.CO = n; state.changeOrders.push({ id: uid(), no: `CO-${String(n).padStart(3, '0')}`, title: 'New change order', amount: 0, status: 'Pending' } as ChangeOrder); metaChanged(); }
  if (t.dataset.codel) { state.changeOrders = state.changeOrders.filter(c => c.id !== t.dataset.codel); metaChanged(); }
});
$('#l-q').addEventListener('input', renderList); $('#l-view').addEventListener('change', renderList);
$('#l-toggle').addEventListener('click', () => { const l = $('#list'); l.classList.toggle('min'); $('#l-toggle').textContent = l.classList.contains('min') ? '▴' : '▾'; });
let listT = 0; on('markups', () => { clearTimeout(listT); listT = window.setTimeout(() => { renderList(); if (state.selection.size) renderProps(); }, 60); });

/* ---------- toolbar: file / zoom / pages / scale ---------- */
async function doOpen() { const f = await bridge.open(); if (f) await load(f.bytes, f.name, f.path); }
async function load(bytes: Uint8Array, name: string, path = '') {
  try { await openDocument(bytes, name, path); document.body.classList.add('has-doc'); }
  catch (e) { toast(`Could not open ${name}: ${(e as Error).message}`, 5000); }
}
async function doSave(as = false) {
  if (!state.pdf) return;
  const out = await buildPdf(true);
  const p = await bridge.save(out, state.fileName.replace(/\.pdf$/i, '') + (state.filePath || isDesktop ? '.pdf' : ' (marked up).pdf'), as ? undefined : state.filePath || undefined);
  if (p) { if (isDesktop) { state.filePath = p; state.fileName = p.split('/').pop()!; emit('doc'); } state.dirty = false; toast('Saved'); }
}
async function doExport(kind: string) {
  if (!state.pdf) return; const base = state.fileName.replace(/\.pdf$/i, '');
  if (kind === 'flat') { await bridge.save(await buildPdf(false), base + ' (flattened).pdf'); toast('Exported flattened PDF'); }
  if (kind === 'est') { await bridge.save(new TextEncoder().encode(estimateCsv()), base + ' estimate.csv', undefined, [{ name: 'CSV', extensions: ['csv'] }]); toast('Exported estimate CSV'); }
  if (kind === 'csv') { await bridge.save(new TextEncoder().encode(markupsCsv()), base + ' markups.csv', undefined, [{ name: 'CSV', extensions: ['csv'] }]); toast('Exported markups CSV'); }
}
$('#b-open').onclick = doOpen; $('#b-open2').onclick = doOpen; $('#b-save').onclick = () => doSave();
$('#b-sample').onclick = async () => { await load(await samplePdf(), 'Bellbeam sample.pdf'); await addReference(await samplePdf(true), 'Sample – previous revision.pdf'); await addReference(await sampleSpec(), 'Sample – specifications.pdf'); };
$<HTMLSelectElement>('#b-export').onchange = e => { const s = e.target as HTMLSelectElement; doExport(s.value); s.value = ''; };
$('#b-undo').onclick = undo; $('#b-redo').onclick = redo;
$('#b-zin').onclick = () => setZoom(state.zoom * 1.25); $('#b-zout').onclick = () => setZoom(state.zoom / 1.25);
$('#b-fitw').onclick = () => fit('width'); $('#b-fitp').onclick = () => fit('page');
$('#b-cal').onclick = () => { if (state.pdf) { setTool('calibrate'); toast('Click the first point of a known distance'); } };
$<HTMLInputElement>('#pg').onchange = e => goToPage(Math.max(0, Math.min(state.pages.length - 1, +(e.target as HTMLInputElement).value - 1)));
on('zoom', () => { $('#zoom').textContent = Math.round(state.zoom * 100) + '%'; });
$('#viewport').addEventListener('scroll', () => { if (state.pdf) { const p = currentPage(); const i = $<HTMLInputElement>('#pg'); if (document.activeElement !== i && +i.value !== p + 1) { i.value = String(p + 1); renderScale(); } } }, { passive: true });

function renderScale() {
  const cur = scaleFor(currentPage()), sel = $<HTMLSelectElement>('#scale');
  const opts: Scale[] = [DEFAULT_SCALE, ...SCALE_PRESETS]; if (!opts.some(o => o.label === cur.label)) opts.push(cur);
  sel.innerHTML = opts.map(o => `<option${o.label === cur.label ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
}
$<HTMLSelectElement>('#scale').onchange = e => {
  const label = (e.target as HTMLSelectElement).value, sc = SCALE_PRESETS.find(s => s.label === label) || null;
  if (!state.pdf) return;
  // one sheet size → whole set; otherwise just this page
  if (state.pages.length === 1 || !Object.keys(state.scales).length && !state.docScale) setScale(sc); else setScale(sc, currentPage());
  toast(sc ? `Scale set to ${sc.label}` : 'Scale cleared');
};
function renderPages() {
  if (!state.pages.length) { $('#p-pages').innerHTML = '<p class="muted">No document open.</p>'; return; }
  $('#p-pages').innerHTML = `<h4>Sheet set</h4><div class="row" style="margin-bottom:8px"><button data-pa="links" title="Read sheet numbers from title blocks and hyperlink every cross-reference">Link sheets</button><span class="muted">${state.links.length ? state.links.length + ' links' : ''}</span></div>`
    + state.pages.map((p, i) => `<button class="pgbtn" data-pg="${i}"><span>${state.sheets[i] ? `<b>${esc(state.sheets[i])}</b> · p${i + 1}` : `Page ${i + 1}`}</span><small>${(p.w / 72).toFixed(0)}×${(p.h / 72).toFixed(0)} in · ${state.markups.filter(m => m.page === i).length} markups</small></button>`).join('')
    + `<h4>Reference documents</h4>${state.refs.map((r, i) => `<div class="refrow"><span title="${esc(r.name)}">${esc(r.name)}</span><button data-pa="cmp" data-i="${i}" title="Compare the open set against this older revision">Compare</button><button data-pa="rm" data-i="${i}">✕</button></div>`).join('') || '<p class="muted">Add an older revision to compare against, or a spec book for Claude to cross-check.</p>'}
      <div class="row"><button data-pa="addref">+ Add reference PDF</button>${Object.keys(ui.diff).length ? `<label class="row"><input type="checkbox" data-pa="diff" ${ui.showDiff ? 'checked' : ''} style="width:auto;min-height:0"/> Show changes</label>` : ''}</div>`;
}
async function runCompare(i: number) {
  const ref = state.refs[i]; toast('Comparing revisions…', 60000);
  const res = await compareRevision(ref); Object.assign(ui.diff, res.overlays); ui.showDiff = true;
  if (res.changes.length) addMarkups(res.changes.map(c => makeMarkup('cloud', c.page, [[c.x, c.y], [c.x + c.w, c.y + c.h]], { subject: 'Revision change', author: 'Compare', status: 'Open', style: { ...state.style, stroke: '#ea580c', fill: '', width: 1.5 } })));
  renderAll(); renderPages();
  toast(res.changes.length ? `${res.changes.length} changed area(s) clouded. Green = added, red = removed.` : 'No differences found.' + (res.skipped.length ? ` (${res.skipped.length} page(s) skipped: size differs)` : ''), 5000);
}
$('#p-pages').addEventListener('click', async e => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-pa]'); if (!t) return;
  const a = t.dataset.pa, i = +(t.dataset.i || 0);
  if (a === 'links') { toast('Reading title blocks…', 60000); const r = await buildSheetLinks(); toast(r.links ? `${r.sheets.filter(Boolean).length} sheets indexed, ${r.links} links created` : `${r.sheets.filter(Boolean).length} sheet numbers found; no cross-references to link`, 4000); }
  if (a === 'addref') { const f = await bridge.open(); if (f) { await addReference(f.bytes, f.name); toast(`Added reference ${f.name}`); } }
  if (a === 'rm') { state.refs.splice(i, 1); renderPages(); }
  if (a === 'cmp') await runCompare(i);
  if (a === 'diff') { ui.showDiff = (t as HTMLInputElement).checked; renderAll(); }
});
on('doc', () => { $('#pgn').textContent = `/ ${state.pages.length}`; $('#fname').textContent = state.fileName; document.title = state.fileName ? `${state.fileName} — Bellbeam` : 'Bellbeam'; renderScale(); renderPages(); });
on('markups', renderPages);

/* ---------- drag & drop, menu, shortcuts ---------- */
window.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('dropping'); });
window.addEventListener('dragleave', () => document.body.classList.remove('dropping'));
window.addEventListener('drop', async e => {
  e.preventDefault(); document.body.classList.remove('dropping');
  const f = [...(e.dataTransfer?.files || [])].find(x => /\.pdf$/i.test(x.name)); if (f) await load(new Uint8Array(await f.arrayBuffer()), f.name);
});
const menu: Record<string, () => void> = { open: doOpen, save: () => doSave(), saveAs: () => doSave(true), exportFlat: () => doExport('flat'), exportCsv: () => doExport('csv'), undo, redo,
  zoomIn: () => setZoom(state.zoom * 1.25), zoomOut: () => setZoom(state.zoom / 1.25), fitPage: () => fit('page'), fitWidth: () => fit('width') };
bridge.onMenu(cmd => menu[cmd]?.());
bridge.onOpenFile(f => load(f.bytes, f.name, f.path));
if (!isDesktop) window.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); doSave(); } if ((e.metaKey || e.ctrlKey) && e.key === 'o') { e.preventDefault(); doOpen(); } });
// Desktop: a blocked unload would silently stop the window closing; unsaved work is covered by autosave + Resume instead.
if (!isDesktop) window.addEventListener('beforeunload', e => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- Claude panel ---------- */
const chat = $('#chat');
const say = (cls: string, text: string) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = text; chat.append(d); chat.scrollTop = chat.scrollHeight; return d; };
const CHIPS = ['Summarise this sheet and list anything that looks like a coordination issue', 'Read the title block and set the scale', 'Auto-takeoff: count every receptacle across the set and mark each one',
  'Compare against the older revision and tell me what changed, by trade', 'Cross-check the spec reference against the drawing notes and cloud conflicts', 'Draft an RFI for the selected markup and save it', 'Price the takeoff with the unit costs I give you', 'Link all the sheet references'];
function introChat() { chat.innerHTML = ''; say('intro', `Claude (${MODEL}) can read the open drawing, search its text, place markups and symbols, set scales and total up takeoffs. Your API key stays on this computer.`); }
$('#chips').innerHTML = CHIPS.map(c => `<button>${esc(c)}</button>`).join('');
$('#chips').addEventListener('click', e => { const b = (e.target as HTMLElement).closest('button'); if (b) { $<HTMLTextAreaElement>('#chat-in').value = b.textContent!; $<HTMLTextAreaElement>('#chat-in').focus(); } });
let busy: { cancelled: boolean } | null = null;
async function send() {
  const inp = $<HTMLTextAreaElement>('#chat-in'), text = inp.value.trim();
  if (busy) { busy.cancelled = true; return; }
  if (!text) return;
  if (!(await bridge.hasKey())) { await setKey(); if (!(await bridge.hasKey())) return; }
  inp.value = ''; say('user', text);
  const wait = say('tool', 'Claude is working…'); busy = { cancelled: false }; $('#b-send').textContent = 'Stop';
  try { await ask(text, { text: s => chat.insertBefore(Object.assign(document.createElement('div'), { className: 'msg bot', textContent: s }), wait), tool: (n, s) => chat.insertBefore(Object.assign(document.createElement('div'), { className: 'msg tool', textContent: `▸ ${n.replace(/_/g, ' ')}${s ? ' — ' + s : ''}` }), wait), error: s => say('err', s) }, busy); }
  catch (e) { say('err', String((e as Error).message || e)); }
  wait.remove(); busy = null; $('#b-send').textContent = 'Send'; chat.scrollTop = chat.scrollHeight;
}
async function setKey() {
  const k = await askText('Anthropic API key', '', { password: true, hint: isDesktop ? 'Stored encrypted in your macOS keychain-backed app storage. Get one at console.anthropic.com.' : 'Kept for this browser session only.' });
  if (k != null) { const ok = await bridge.setKey(k.trim()); toast(ok ? (k ? 'API key saved' : 'API key removed') : 'Could not store the key securely on this system'); }
}
$('#chat-form').addEventListener('submit', e => { e.preventDefault(); send(); });
$('#chat-in').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
$('#b-key').onclick = setKey; $('#b-newchat').onclick = () => { resetChat(); introChat(); };

/* ---------- session panel ---------- */
function renderSession() {
  const s = $('#p-session'), srv = localStorage.getItem('bb.relay') || (isDesktop || /^(5173|4317)$/.test(location.port) ? 'ws://localhost:8787' : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  if (session.ws) s.innerHTML = `<h4>Live session</h4><div class="kv"><b>${esc(session.room)}</b>Share this code with your team.</div>
    <div class="peer"><span class="dot"></span>${esc(state.author)} (you)</div>${[...session.peers.values()].map(n => `<div class="peer"><span class="dot"></span>${esc(n)}</div>`).join('')}
    <div class="row" style="margin-top:10px"><button data-s="leave">Leave session</button></div><p class="muted">Markups, scales and cursors sync live. The first person in with a PDF open shares it with everyone who joins.</p>`;
  else s.innerHTML = `<h4>Real-time session</h4><div class="f"><label>Server</label><input id="s-srv" value="${esc(srv)}"/></div><div class="f"><label>Session code</label><input id="s-room" placeholder="e.g. tower-a-mep"/></div>
    <div class="row"><button class="primary" data-s="start">Start new</button><button data-s="join">Join</button></div>
    <p class="muted">Sessions run through a small relay you host (<code>npm run relay</code>) on any machine your team can reach — your drawings never touch a third-party cloud.</p>`;
}
$('#p-session').addEventListener('click', async e => {
  const a = (e.target as HTMLElement).dataset.s; if (!a) return;
  if (a === 'leave') { leaveSession(); return; }
  const srv = $<HTMLInputElement>('#s-srv').value.trim(); let room = $<HTMLInputElement>('#s-room').value.trim().replace(/[^\w-]/g, '-');
  if (a === 'start' && !room) room = 'bb-' + Math.random().toString(36).slice(2, 8);
  if (room.length < 3) { toast('Enter a session code (3+ characters)'); return; }
  localStorage.setItem('bb.relay', srv);
  try { await joinSession(srv, room, state.author); document.body.classList.toggle('has-doc', !!state.pdf); } catch (err) { toast((err as Error).message, 4000); leaveSession(); }
});
session.onChange = () => { renderSession(); document.body.classList.toggle('has-doc', !!state.pdf); };

/* ---------- visual search tool ---------- */
ui.onRegion = async (page, region) => {
  const v = await askForm('Find similar', [{ key: 'name', label: 'What is this item?', value: state.symbolId ? SYMBOLS.find(x => x.id === state.symbolId)!.name : 'Item' }, { key: 'scope', label: 'Search', options: ['All pages', 'This page only'] }, { key: 'match', label: 'Match', options: ['Normal', 'Strict (fewer false hits)', 'Loose (find more)'] }], 'Search');
  if (!v) return;
  toast('Searching the drawings…', 120000);
  await new Promise(r => setTimeout(r, 30));
  const hits = await findSimilar(page, region, v.scope.startsWith('This') ? [page] : undefined, v.match.startsWith('Strict') ? 0.82 : v.match.startsWith('Loose') ? 0.62 : 0.72);
  const sym = state.symbolId && SYMBOLS.find(x => x.id === state.symbolId)?.name === v.name ? state.symbolId : '';
  addMarkups(hits.map(h => makeMarkup(sym ? 'symbol' : 'count', h.page, [[h.x + h.w / 2, h.y + h.h / 2]], { subject: v.name || 'Item', ...(sym ? { symbolId: sym, size: Math.max(h.w, h.h) * 1.5 } : {}) })));
  setTool('select'); $<HTMLSelectElement>('#l-view').value = 'takeoff'; renderList();
  toast(`${hits.length} found and marked as "${v.name}". Delete any that are wrong.`, 5000);
};

/* ---------- documents from markups ---------- */
async function makeDoc(kind: string, markupId?: string) {
  const m = markupId ? byId(markupId) : undefined;
  const v = await askForm(`New ${DOC_KINDS[kind]}`, [{ key: 'title', label: 'Title', value: m?.text?.split('\n')[0] || m?.subject || '' }, { key: 'to', label: 'To' }, { key: 'body', label: kind === 'RFI' ? 'Question' : 'Description', multiline: true, value: m?.text || '' },
    ...(kind === 'COR' || kind === 'RFI' ? [{ key: 'cost', label: 'Cost impact' }, { key: 'sched', label: 'Schedule impact' }] : [])], 'Create PDF');
  if (!v) return;
  const d = await createDocument({ kind, title: v.title, body: v.body, to: v.to, costImpact: v.cost, scheduleImpact: v.sched, markupId });
  await bridge.save(d.bytes, d.fileName); toast(`${d.number} created`);
}

/* ---------- photos ---------- */
let photoTarget = '';
$<HTMLInputElement>('#photo-in').addEventListener('change', async e => {
  const inp = e.target as HTMLInputElement, f = inp.files?.[0]; inp.value = ''; if (!f || !byId(photoTarget)) return;
  const img = new Image(); img.src = URL.createObjectURL(f); await img.decode();
  const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
  const data = c.toDataURL('image/jpeg', 0.8);
  updateMarkups([photoTarget], m => { m.photos = [...(m.photos || []), data]; }); renderProps(); toast('Photo attached');
});

/* ---------- field mode ---------- */
const FIELD: [string, string, string][] = [['pan', '✋', 'Pan'], ['punch', '📍', 'Punch'], ['note', '🗒', 'Note'], ['cloud', '☁', 'Cloud'], ['pen', '✎', 'Draw'], ['m-length', '📏', 'Measure'], ['left', '🧰', 'Tools'], ['list', '☰', 'List'], ['right', '✦', 'Claude']];
function renderField() { $('#fieldbar').innerHTML = FIELD.map(([id, ic, n]) => `<button data-fb="${id}" class="${state.tool === id || (id === 'punch' && state.tool === 'symbol') ? 'on' : ''}"><b>${ic}</b>${n}</button>`).join(''); }
$('#fieldbar').addEventListener('click', e => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-fb]')?.dataset.fb; if (!id) return;
  if (id === 'left' || id === 'right' || id === 'list') { for (const x of ['left', 'right', 'list']) document.body.classList.toggle('show-' + x, x === id && !document.body.classList.contains('show-' + id)); if (id === 'right') showTab('right', 'claude'); return; }
  document.body.classList.remove('show-left', 'show-right', 'show-list');
  if (id === 'punch') { state.symbolId = 'pq-punch-general'; setTool('symbol'); toast('Tap the drawing to drop a punch pin'); } else setTool(id);
});
function setField(on: boolean) { document.body.classList.toggle('field', on); document.body.classList.remove('show-left', 'show-right', 'show-list'); localStorage.setItem('bb.field', on ? '1' : ''); $('#b-field').textContent = on ? 'Desk mode' : 'Field mode'; if (on && state.tool === 'select') setTool('pan'); renderField(); if (state.pdf) setTimeout(() => fit('width'), 50); }
$('#b-field').onclick = () => setField(!document.body.classList.contains('field'));
on('tool', renderField);
// in the field, a freshly dropped punch pin opens straight into description + photo
on('markups', () => {
  if (!document.body.classList.contains('field')) return;
  const m = state.markups[state.markups.length - 1];
  if (m && m.symbolId?.startsWith('pq-punch') && !m.text && !m.status && Date.now() - +new Date(m.created) < 800 && m.author === state.author) {
    updateMarkups([m.id], x => { x.status = 'Open'; });
    askForm('Punch item', [{ key: 'text', label: 'What needs fixing?', multiline: true }, { key: 'trade', label: 'Trade', options: SYMBOLS.filter(s => s.id.startsWith('pq-punch')).map(s => s.name.replace('Punch – ', '')) }], 'Save').then(v => {
      if (!v) return; const sym = SYMBOLS.find(s => s.name === 'Punch – ' + v.trade);
      updateMarkups([m.id], x => { x.text = v.text; if (sym) { x.symbolId = sym.id; x.subject = sym.name; } });
      select([m.id]); photoTarget = m.id; if (confirm('Add a photo?')) $<HTMLInputElement>('#photo-in').click();
    });
  }
});

/* ---------- autosave + recovery, offline shell, Claude Desktop bridge ---------- */
let saveT = 0; const queueSave = () => { clearTimeout(saveT); saveT = window.setTimeout(autosave, 1200); };
on('markups', queueSave); on('doc', queueSave);
recoverable().then(r => { const b = $('#b-recover'); if (r && r.count) { b.hidden = false; b.textContent = `Resume ${r.name} (${r.count} markups, ${new Date(r.at).toLocaleString()})`; } });
$('#b-recover').onclick = async () => {
  const r = await recover(); if (!r) return;
  await load(r.bytes, r.data.name, r.data.path || ''); state.markups = r.data.markups || []; applyMeta(r.data); state.dirty = true; emit('markups'); emit('doc');
};
if (!isDesktop && 'serviceWorker' in navigator && window.isSecureContext && !location.port.match(/^(5173|4317)$/)) navigator.serviceWorker.register('./sw.js').catch(() => {});
(bridge as any).onMcp?.(async (req: { id: string; name: string; input: unknown }) => {
  const a = await import('./assistant');
  try { (bridge as any).mcpReply(req.id, { result: req.name === '__tools' ? a.toolDefs() : await a.runTool(req.name, req.input) }); }
  catch (err) { (bridge as any).mcpReply(req.id, { error: (err as Error).message }); }
});
void clearAutosave;

/* ---------- resizable / collapsible panels ---------- */
const LIM = { left: [170, 560], right: [220, 640] } as const;
function setPanel(side: 'left' | 'right', w: number | null, off?: boolean) {
  const root = document.documentElement, key = side === 'left' ? '--lw' : '--rw';
  if (w != null) { const [mn, mx] = LIM[side]; w = Math.round(Math.max(mn, Math.min(mx, Math.min(w, innerWidth * 0.45)))); root.style.setProperty(key, w + 'px'); localStorage.setItem('bb.w.' + side, String(w)); }
  if (off != null) { document.body.classList.toggle(side + '-off', off); localStorage.setItem('bb.off.' + side, off ? '1' : ''); }
}
const togglePanel = (side: 'left' | 'right') => setPanel(side, null, !document.body.classList.contains(side + '-off'));
document.querySelectorAll<HTMLElement>('.split').forEach(sp => {
  const side = sp.dataset.split as 'left' | 'right'; let moved = false;
  sp.addEventListener('pointerdown', e => {
    e.preventDefault(); sp.setPointerCapture(e.pointerId); sp.classList.add('drag'); document.body.classList.add('resizing'); moved = false;
    const x0 = e.clientX;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return; moved = true;
      const w = side === 'left' ? ev.clientX : innerWidth - ev.clientX;
      // dragging well past the minimum collapses the panel; dragging back out reopens it
      if (w < LIM[side][0] - 70) setPanel(side, null, true); else setPanel(side, w, false);
    };
    const up = () => { sp.removeEventListener('pointermove', move); sp.classList.remove('drag'); document.body.classList.remove('resizing'); if (!moved) togglePanel(side); };
    sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', up, { once: true }); sp.addEventListener('pointercancel', up, { once: true });
  });
  if (localStorage.getItem('bb.w.' + side)) setPanel(side, +localStorage.getItem('bb.w.' + side)!);
  if (localStorage.getItem('bb.off.' + side)) setPanel(side, null, true);
});
{
  const hs = $('.hsplit'), setH = (h: number) => { h = Math.round(Math.max(90, Math.min(innerHeight * 0.7, h))); document.documentElement.style.setProperty('--lh', h + 'px'); localStorage.setItem('bb.h.list', String(h)); };
  hs.addEventListener('pointerdown', e => {
    e.preventDefault(); hs.setPointerCapture(e.pointerId); hs.classList.add('drag'); $('#list').classList.remove('min');
    const move = (ev: PointerEvent) => setH(innerHeight - ev.clientY - 3);
    hs.addEventListener('pointermove', move); hs.addEventListener('pointerup', () => { hs.removeEventListener('pointermove', move); hs.classList.remove('drag'); }, { once: true });
  });
  if (localStorage.getItem('bb.h.list')) setH(+localStorage.getItem('bb.h.list')!);
}
window.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && (e.key === '[' || e.key === ']')) { e.preventDefault(); togglePanel(e.key === '[' ? 'left' : 'right'); } });
Object.assign(menu, { toggleLeft: () => togglePanel('left'), toggleRight: () => togglePanel('right') });

initUpdates(autosave);

/* ---------- boot ---------- */
initInteractions(); renderTools(); renderSymbols(); renderProps(); renderList(); renderScale(); renderPages(); renderSession(); introChat(); renderField();
if (localStorage.getItem('bb.field') || (!isDesktop && matchMedia('(pointer: coarse)').matches && innerWidth < 1100)) setField(true);
$('#viewport').dataset.tool = 'select';
// test / automation hook
(window as any).__bb = { state, load, samplePdf, buildPdf, setTool, addReference, ui, runTool: (n: string, i: unknown) => import('./assistant').then(a => a.runTool(n, i)) };
