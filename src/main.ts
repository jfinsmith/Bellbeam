import './style.css';
import type { Markup, Scale } from './types';
import { STATUSES } from './types';
import { state, on, emit, setTool, select, updateMarkups, deleteMarkups, addMarkups, byId, undo, redo, scaleFor, uid } from './store';
import { openDocument, initInteractions, setZoom, fit, currentPage, goToPage, setScale } from './viewer';
import { SCALE_PRESETS, DEFAULT_SCALE, measure, fmtLength, parseDistance, convert } from './geometry';
import { SYMBOLS, CATEGORIES, searchSymbols } from './symbols';
import { symbolSvg } from './draw';
import { buildPdf, markupsCsv, markupRow, takeoff, budgetSummary, estimateCsv } from './exportpdf';
import { metaChanged, makeMarkup, mutate } from './store';
import { ui, addReference, renderAll } from './viewer';
import { findSimilar, compareRevision, buildSheetLinks } from './analysis';
import { createDocument, DOC_KINDS } from './paperwork';
import { askForm } from './dialogs';
import { autosave, recoverable, recover, forget } from './autosave';
import { tabs, tabState } from './store';
import { switchTab, closeTab, moveTab } from './viewer';
import { movePage, deletePages, rotatePage, duplicatePage, insertPdfs, extractPages, combineTabs } from './structure';
import { BUILTIN, STAMP_COLORS, loadStamps, saveStamp, deleteStamp, imageToStamp } from './stamps';
import { markupPrims, primsToSvg } from './draw';
import type { SavedStamp } from './types';
import { buildReport } from './reports';
import { textItems } from './analysis';
import { applyMeta } from './store';
import type { CostBasis, ChangeOrder } from './types';
import { bridge, isDesktop } from './platform';
import { askText, toast } from './dialogs';
import { ask, resetChat, MODEL } from './assistant';
import { session, joinSession, leaveSession } from './collab';
import { samplePdf, sampleSpec } from './sample';
import { initUpdates } from './updates';
import { initWhatsNew, showWhatsNew } from './whatsnew';
import { initFeedback, openFeedback, flushFeedback } from './feedback';
import { initJobtread, renderJobtread, saveToJobtread, savesToJob, jobtreadShown, sendDocToJob, jobtreadLinked } from './jobtreadui';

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
  if (tab === 'jobtread') jobtreadShown();
}

/* ---------- tools ---------- */
const I: Record<string, string> = {
  select: 'M4 2l11 8-5 1 3 6-2 1-3-6-4 3z', pan: 'M10 2v16M2 10h16M10 2l-2 2m2-2l2 2M10 18l-2-2m2 2l2-2M2 10l2-2m-2 2l2 2M18 10l-2-2m2 2l-2 2', pen: 'M3 17l1-4 9-9 3 3-9 9zM12 5l3 3',
  highlight: 'M4 14l8-10 4 3-8 10zM3 18h8', line: 'M3 17L17 3', arrow: 'M3 17L17 3M9 3h8v8', rect: 'M3 5h14v10H3z', ellipse: 'M10 4c4 0 7 2.7 7 6s-3 6-7 6-7-2.700-7-6 3-6 7-6z',
  circle: 'M10 3a7 7 0 100 14 7 7 0 000-14zM10 10h7M9.500 10h1', polygon: 'M10 2l8 6-3 9H5L2 8z', polyline: 'M2 15l5-9 5 6 6-9', cloud: 'M5 15a3 3 0 010-6 4 4 0 017-2 3.500 3.500 0 015 3 2.500 2.500 0 01-1 5z', text: 'M4 5V3h12v2M10 3v14M7 17h6',
  callout: 'M8 3h10v7H8zM8 7L2 16', note: 'M3 3h14v10H9l-4 4v-4H3z', stamp: 'M7 3h6v5l3 3v3H4v-3l3-3zM4 17h12', symbol: 'M10 3a7 7 0 100 14 7 7 0 000-14zM10 6v8M6 10h8', eraser: 'M3 13l8-9 6 5-7 8H6zM9 17h9',
  'm-length': 'M2 13h16M2 10v6M18 10v6M6 13v-2M10 13v-3M14 13v-2', 'm-polylength': 'M2 16l5-10 6 6 5-8M2 13v6M18 1v6', 'm-area': 'M3 4h14v12H3zM3 9l5-5M3 14l10-10M8 16l9-9M13 16l4-4',
  'm-volume': 'M3 7l7-4 7 4v7l-7 4-7-4zM3 7l7 4 7-4M10 11v7', 'm-angle': 'M3 17h14M3 17L13 4M9 17a6 6 0 00-2-5', count: 'M10 2a8 8 0 100 16 8 8 0 000-16zM6 10l3 3 5-6', calibrate: 'M2 6h16v8H2zM6 6v3M10 6v4M14 6v3', legend: 'M3 3h14v14H3zM6 7h2M10 7h5M6 10h2M10 10h5M6 13h2M10 13h5', similar: 'M8 3a5 5 0 100 10A5 5 0 008 3zM12 12l6 6M3 16h3M3 13v3',
};
const GROUPS: [string, [string, string, string][]][] = [
  ['Navigate', [['select', 'Select', 'V'], ['pan', 'Pan', 'H'], ['eraser', 'Eraser', 'X']]],
  ['Markup', [['pen', 'Pen', 'P'], ['highlight', 'Highlight', 'I'], ['line', 'Line', 'L'], ['arrow', 'Arrow', 'A'], ['rect', 'Rectangle', 'R'], ['ellipse', 'Ellipse', 'E'], ['circle', 'Circle', 'O'], ['polygon', 'Polygon', 'G'], ['polyline', 'Polyline', ''],
    ['cloud', 'Cloud', 'C'], ['text', 'Text', 'T'], ['callout', 'Callout', 'Q'], ['note', 'Note', 'N'], ['stamp', 'Stamp', 'S'], ['symbol', 'Symbol', ''], ['legend', 'Legend', 'D']]],
  ['Measure', [['calibrate', 'Calibrate', ''], ['m-length', 'Length', 'M'], ['m-polylength', 'Polylength', ''], ['m-area', 'Area', 'U'], ['m-volume', 'Volume', ''], ['m-angle', 'Angle', ''], ['count', 'Count', 'K'], ['similar', 'Find similar', 'F']]],
];
function stampPreview(): string {
  const st = state.stamp;
  if (st?.kind === 'image') return `<img src="${st.image}" alt=""/>`;
  const today = new Date().toLocaleDateString();
  const m = { id: 'p', page: 0, type: 'stamp', pts: [[0, 0]], style: { ...state.style, stroke: st?.color || state.style.stroke, opacity: 1 }, text: st ? st.text : state.stampText, size: 16,
    sub: st?.sub === 'date' ? today : st?.sub === 'name' ? state.author : st?.sub === 'name-date' ? `${state.author} · ${today}` : undefined, subject: '', author: '', created: '', modified: '', status: '' } as any;
  const lines = String(m.text).split('\n'), w = Math.max(...lines.map(l => l.length), (m.sub || '').length * 0.5) * 9.6 + 34, h = 20 + lines.length * 19.2 + (m.sub ? 12 : 0);
  return `<svg viewBox="${-w / 2} ${-h / 2} ${w} ${h}" width="${Math.min(220, w * 1.1)}">${primsToSvg(markupPrims(m, { ppu: 72, unit: 'in', label: '' }))}</svg>`;
}
async function newTextStamp() {
  const v = await askForm('New text stamp', [{ key: 'text', label: 'Stamp wording (one or more lines)', multiline: true }, { key: 'sub', label: 'Second line', options: ['None', 'Date', 'My name', 'My name and date'] }, { key: 'color', label: 'Colour', options: Object.keys(STAMP_COLORS) }, { key: 'name', label: 'Name in the list (optional)' }], 'Save stamp');
  const text = v?.text.trim(); if (!v || !text) return;
  const st: SavedStamp = { id: uid(), kind: 'text', text, name: v.name.trim() || text.split('\n')[0].slice(0, 40), color: STAMP_COLORS[v.color], sub: ({ None: 'none', Date: 'date', 'My name': 'name', 'My name and date': 'name-date' } as const)[v.sub as 'None'] };
  if (!saveStamp(st)) { toast('Could not save the stamp (storage is full)'); return; }
  state.stamp = st; setTool('stamp'); toast(`Stamp "${st.name}" saved in Bellbeam`);
}
$<HTMLInputElement>('#stamp-img').addEventListener('change', async e => {
  const inp = e.target as HTMLInputElement, f = inp.files?.[0]; inp.value = ''; if (!f) return;
  try {
    const im = await imageToStamp(f), name = await askText('Name for this stamp', f.name.replace(/\.[^.]+$/, '')); if (!name) return;
    const st: SavedStamp = { id: uid(), kind: 'image', name, ...im };
    if (!saveStamp(st)) { toast('Could not save the stamp (storage is full)'); return; }
    state.stamp = st; setTool('stamp'); toast(`Stamp "${name}" saved in Bellbeam`);
  } catch { toast('That image could not be read'); }
});
function renderTools() {
  $('#p-tools').innerHTML = GROUPS.map(([g, ts]) => `<h4>${g}</h4><div class="tgrid">${ts.map(([id, n, k]) => `<button class="tool${state.tool === id ? ' on' : ''}" data-tool="${id}" title="${n}${k ? ` (${k})` : ''}"><svg viewBox="0 0 20 20"><path d="${I[id]}"/></svg>${n}</button>`).join('')}</div>`).join('')
    + `<h4>Stamp</h4><select id="stamp-sel" style="width:100%"><optgroup label="Standard">${BUILTIN.map(s => `<option${!state.stamp && s === state.stampText ? ' selected' : ''}>${s}</option>`).join('')}</optgroup>
        ${loadStamps().length ? `<optgroup label="My stamps">${loadStamps().map(s => `<option value="custom:${s.id}"${state.stamp?.id === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</optgroup>` : ''}</select>
       <div id="stamp-prev">${stampPreview()}</div>
       <div class="stamprow"><button data-stamp="new" title="Create a text stamp and save it in Bellbeam">+ Text stamp</button><button data-stamp="img" title="Use a logo, signature or seal image as a stamp">+ Image stamp</button>${state.stamp ? '<button data-stamp="del">Delete</button>' : ''}</div>
       <p class="muted">Click-to-place shapes: click each corner, double-click or press Enter to finish. Circle is drawn from its centre out and always stays round. Hold Shift to snap lines to 45°, or to make a Rectangle square and an Ellipse a circle. Points snap to the corners of existing markups (hold ⌥ to turn that off). Esc cancels.</p>`;
}
$('#p-tools').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]'); if (b) { setTool(b.dataset.tool!); if (b.dataset.tool === 'symbol') showTab('left', 'symbols'); } });
$('#p-tools').addEventListener('change', e => {
  const t = e.target as HTMLSelectElement; if (t.id !== 'stamp-sel') return;
  if (t.value.startsWith('custom:')) state.stamp = loadStamps().find(x => x.id === t.value.slice(7)) || null; else { state.stamp = null; state.stampText = t.value; }
  setTool('stamp'); renderTools();
});
$('#p-tools').addEventListener('click', async e => {
  const a = (e.target as HTMLElement).dataset.stamp;
  if (a === 'new') await newTextStamp();
  if (a === 'img') $<HTMLInputElement>('#stamp-img').click();
  if (a === 'del' && state.stamp && confirm(`Delete the saved stamp "${state.stamp.name}"? Stamps already placed on drawings stay.`)) { deleteStamp(state.stamp.id); state.stamp = null; renderTools(); }
});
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
  if (ms) h += `<div class="kv"><b>${esc(ms.text)}</b>${m.type === 'circle' && ms.perimeter != null ? `Diameter ${fmtLength(ms.perimeter / Math.PI, scaleFor(m.page).unit)} · Circumference ${fmtLength(ms.perimeter, scaleFor(m.page).unit)} · ` : ms.perimeter != null ? `Perimeter ${fmtLength(ms.perimeter, scaleFor(m.page).unit)} · ` : ''}Scale: ${esc(scaleFor(m.page).label)}</div>`;
  if (!m) h += f('Subject', `<input data-k="defsubject" value="${esc(state.defaultSubject)}" placeholder="e.g. Type A fixture" title="New markups are filed under this name in the takeoff. Leave blank to use the tool name."/>`);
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
  if (m && sel.length === 1) h += `<h4>Comments</h4><div class="thread">${(m.comments || []).map(c => `<div><b>${esc(c.author)} · ${new Date(c.at).toLocaleString()}</b>${esc(c.text)}</div>`).join('')}</div><div class="row"><input id="cmt" placeholder="Add a comment or reply…" style="flex:1;min-width:0"/><button data-act="cmt">Post</button></div>`;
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
  if (!ids.length) { styleEdit(state.style); if (k === 'size') state.symbolSize = num(6, 200); if (k === 'defsubject') state.defaultSubject = raw.trim(); return; }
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
  if (act === 'cmt') postComment(ids[0]);
  if (act === 'del') deleteMarkups(ids);
  if (act === 'dup') { const cp = ids.map(byId).map(m => ({ ...JSON.parse(JSON.stringify(m)), id: uid(), pts: m!.pts.map(p => [p[0] + 14, p[1] + 14]) })) as Markup[]; addMarkups(cp); select(cp.map(m => m.id)); }
  if (act === 'front') reorder(ids, true);
  if (act === 'author') { e.preventDefault(); const n = await askText('Your name on markups', state.author); if (n) { state.author = n; localStorage.setItem('bb.author', n); renderProps(); } }
});
function postComment(id: string) {
  const inp = $<HTMLInputElement>('#cmt'), text = inp?.value.trim(); if (!text) return;
  updateMarkups([id], m => { m.comments = [...(m.comments || []), { author: state.author, text, at: new Date().toISOString() }]; }); renderProps();
}
$('#p-props').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.target as HTMLElement).id === 'cmt') { e.preventDefault(); postComment([...state.selection][0]); } });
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
const locked = () => { if (session.ws) { toast('Leave the live session before switching or changing documents'); return true; } return false; };
async function doOpen() { if (locked()) return; const f = await bridge.open(); if (f) await load(f.bytes, f.name, f.path); }
async function load(bytes: Uint8Array, name: string, path = '', init?: { markups?: Markup[]; meta?: any }) {
  if (path) { stashNames(); const i = tabs.findIndex(t => t.snap.filePath === path); if (i >= 0) { switchTab(i); return; } }
  try { await openDocument(bytes, name, path, init); }
  catch (e) { toast(`Could not open ${name}: ${(e as Error).message}`, 5000); }
}
const stashNames = () => { const t = tabs[tabState.active]; if (t) { t.snap.filePath = state.filePath; t.snap.fileName = state.fileName; } };
async function doClose(i = tabState.active) {
  const t = tabs[i]; if (!t || locked()) return;
  const dirty = i === tabState.active ? state.dirty : t.snap.dirty, name = i === tabState.active ? state.fileName : t.snap.fileName;
  if (dirty && !confirm(`Close "${name}" without saving? Unsaved markups will be lost.`)) return;
  await closeTab(i); await forget(t.id);
}
async function doSave(as = false) {
  if (!state.pdf) return;
  // a drawing linked to a JobTread job saves into the job; Save As always makes a file on this computer
  if (!as && savesToJob()) { await saveToJobtread(false); return; }
  try {
    const out = await buildPdf(true);
    const p = await bridge.save(out, state.fileName.replace(/\.pdf$/i, '') + (state.filePath || isDesktop ? '.pdf' : ' (marked up).pdf'), as ? undefined : state.filePath || undefined);
    if (p) { if (isDesktop) { state.filePath = p; state.fileName = p.split('/').pop()!; } state.dirty = false; emit('doc'); emit('tabs'); toast('Saved'); }
  } catch (e) { toast(`Could not save: ${(e as Error).message}`, 7000); }
}
/** The markups currently shown in the list (respecting its filter), for reports. */
function listedMarkups(): Markup[] {
  const q = $<HTMLInputElement>('#l-q').value.toLowerCase(); if (!q) return state.markups.filter(m => m.type !== 'legend');
  return state.markups.filter(m => { const r = markupRow(m); return m.type !== 'legend' && `${r.subject} ${r.type} ${r.label} ${r.status} ${r.author} ${r.measurement}`.toLowerCase().includes(q); });
}
async function doExport(kind: string) {
  if (!state.pdf) return; const base = state.fileName.replace(/\.pdf$/i, '');
  try {
    if (kind === 'flat') { if (await bridge.save(await buildPdf(false), base + ' (flattened).pdf')) toast('Exported flattened PDF'); }
    if (kind === 'csv') { if (await bridge.save(new TextEncoder().encode(markupsCsv()), base + ' markups.csv', undefined, [{ name: 'CSV', extensions: ['csv'] }])) toast('Exported markups CSV (opens in Excel)'); }
    if (kind === 'est') { if (await bridge.save(new TextEncoder().encode(estimateCsv()), base + ' estimate.csv', undefined, [{ name: 'CSV', extensions: ['csv'] }])) toast('Exported estimate CSV'); }
    if (kind === 'report') {
      const ms = listedMarkups(); if (!ms.length) { toast('There are no markups to report'); return; }
      const q = $<HTMLInputElement>('#l-q').value.trim(), title = await askText('Report title', q ? `Markup report: ${q}` : 'Markup report', { hint: `${ms.length} markup(s)${q ? ' matching the list filter' : ''}. Filter the Markups list first to report on just punch items, one trade or one status.` });
      if (title == null) return;
      const bytes = await buildReport(ms, title || 'Markup report', (d, t) => toast(`Building report… ${d}/${t}`, 60000));
      if (await bridge.save(bytes, `${base} ${title || 'report'}.pdf`.replace(/[\\/:*?"<>|]/g, '-'))) toast('Report saved'); else toast('Report cancelled');
    }
    if (kind === 'print') { toast('Preparing to print…', 30000); await ((bridge as any).print ? (bridge as any).print(await buildPdf(false), base + '.pdf') : printInBrowser(await buildPdf(false))); toast(isDesktop ? 'Opened in Preview. Print from there with ⌘P.' : 'Opened in a new tab for printing'); }
  } catch (e) { toast(`Could not export: ${(e as Error).message}`, 7000); }
}
function printInBrowser(bytes: Uint8Array) { window.open(URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' })), '_blank'); }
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
  const all = state.pages.length === 1 || !Object.keys(state.scales).length && !state.docScale;
  if (all) setScale(sc); else setScale(sc, currentPage());
  toast(!sc ? 'Scale cleared' : state.pages.length === 1 ? `Scale set to ${sc.label}` : all ? `Scale set to ${sc.label} on all ${state.pages.length} pages. Change it on any page to override just that page.` : `Scale set to ${sc.label} on page ${currentPage() + 1} only`, 5000);
};
const thumbs = new WeakMap<Uint8Array, Map<number, string>>();
let thumbObs: IntersectionObserver | null = null;
async function makeThumb(i: number, img: HTMLImageElement) {
  const bytes = state.baseBytes, pdf = state.pdf; if (!bytes || !pdf) return;
  let cache = thumbs.get(bytes); if (!cache) thumbs.set(bytes, cache = new Map());
  if (!cache.has(i)) {
    const page = await pdf.getPage(i + 1), vp = page.getViewport({ scale: 220 / Math.max(state.pages[i].w, state.pages[i].h) });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    try { await page.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise; } catch { return; }
    cache.set(i, c.toDataURL('image/jpeg', 0.7));
  }
  if (state.baseBytes === bytes) img.src = cache.get(i)!;
}
function renderPages() {
  const host = $('#p-pages'), top = host.scrollTop;
  if (!state.pages.length) { host.innerHTML = '<p class="muted">No document open.</p>'; return; }
  const cache = thumbs.get(state.baseBytes!), cur = currentPage();
  host.innerHTML = `<h4>Pages</h4><div class="row" style="margin-bottom:8px;flex-wrap:wrap"><button data-pa="insert" title="Add the pages of another PDF to this document">+ Insert PDF</button><button data-pa="links" title="Read sheet numbers from title blocks and hyperlink every cross-reference">Link sheets</button><span class="muted">${state.links.length ? state.links.length + ' links' : ''}</span></div>
    <div id="pgrid">${state.pages.map((p, i) => `<div class="pcard${i === cur ? ' on' : ''}" data-pg="${i}" draggable="true" style="--ar:${(p.w / p.h).toFixed(3)}" title="Drag to reorder">
      <img class="th" data-th="${i}" alt="" ${cache?.has(i) ? `src="${cache.get(i)}"` : ''}/>
      <div class="acts"><button data-pa="rot" data-i="${i}" title="Rotate 90°">⟳</button><button data-pa="dup" data-i="${i}" title="Duplicate page">⧉</button><button data-pa="ext" data-i="${i}" title="Copy this page to a new document">↗</button><button data-pa="del" data-i="${i}" title="Delete page">✕</button></div>
      <div class="cap"><span>${state.sheets[i] ? `<b>${esc(state.sheets[i])}</b>` : `Page ${i + 1}`}</span><small>${state.markups.filter(m => m.page === i).length || ''}</small></div></div>`).join('')}</div>
    <p class="muted dropnote">Drop a PDF here to add its pages to this document. Drop it on the drawing to open it in a new tab.</p>`
    + `<h4>Reference documents</h4>${state.refs.map((r, i) => `<div class="refrow"><span title="${esc(r.name)}">${esc(r.name)}</span><button data-pa="cmp" data-i="${i}" title="Compare the open set against this older revision">Compare</button><button data-pa="rm" data-i="${i}">✕</button></div>`).join('') || '<p class="muted">Add an older revision to compare against, or a spec book for Claude to cross-check.</p>'}
      <div class="row"><button data-pa="addref">+ Add reference PDF</button>${Object.keys(ui.diff).length ? `<label class="row"><input type="checkbox" data-pa="diff" ${ui.showDiff ? 'checked' : ''} style="width:auto;min-height:0"/> Show changes</label>` : ''}</div>`;
  host.scrollTop = top;
  thumbObs?.disconnect();
  thumbObs = new IntersectionObserver(es => { for (const en of es) if (en.isIntersecting) { thumbObs!.unobserve(en.target); makeThumb(+(en.target as HTMLElement).dataset.th!, en.target as HTMLImageElement); } }, { root: host, rootMargin: '300px' });
  host.querySelectorAll<HTMLImageElement>('img.th:not([src])').forEach(im => thumbObs!.observe(im));
}
/** Run a page-structure change with a busy note and a plain error if it fails. */
async function pageOp(label: string, fn: () => Promise<unknown>) {
  if (locked()) return;
  toast(label, 120000);
  try { await fn(); toast('Done'); } catch (e) { toast(`${label.replace(/…$/, '')} failed: ${(e as Error).message}`, 5000); }
}
// drag a page card to reorder
let dragPage = -1;
$('#p-pages').addEventListener('dragstart', e => { const c = (e.target as HTMLElement).closest<HTMLElement>('.pcard'); if (!c) return; dragPage = +c.dataset.pg!; c.classList.add('dragging'); e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('application/x-bellbeam-page', String(dragPage)); });
$('#p-pages').addEventListener('dragend', () => { dragPage = -1; document.querySelectorAll('.pcard.dragging,.pcard.over').forEach(x => x.classList.remove('dragging', 'over')); });
$('#p-pages').addEventListener('dragover', e => {
  e.preventDefault(); e.stopPropagation();
  document.querySelectorAll('.pcard.over').forEach(x => x.classList.remove('over'));
  (e.target as HTMLElement).closest('.pcard')?.classList.add('over');
  if (dragPage < 0) $('#p-pages').classList.add('dropping');
});
$('#p-pages').addEventListener('dragleave', e => { if (!$('#p-pages').contains(e.relatedTarget as Node)) $('#p-pages').classList.remove('dropping'); });
$('#p-pages').addEventListener('drop', async e => {
  e.preventDefault(); e.stopPropagation(); $('#p-pages').classList.remove('dropping'); document.body.classList.remove('dropping');
  const card = (e.target as HTMLElement).closest<HTMLElement>('.pcard'), at = card ? +card.dataset.pg! : -1;
  if (dragPage >= 0) { const from = dragPage; dragPage = -1; if (at >= 0 && at !== from) await pageOp('Moving page…', () => movePage(from, at > from ? at - 1 : at)); return; }
  const files = [...(e.dataTransfer?.files || [])].filter(x => /\.pdf$/i.test(x.name)); if (!files.length) return;
  if (!state.pdf) { for (const f of files) await load(new Uint8Array(await f.arrayBuffer()), f.name); return; }
  await pageOp(`Adding ${files.map(f => f.name).join(', ')}…`, async () => { const n = await insertPdfs(await Promise.all(files.map(async f => new Uint8Array(await f.arrayBuffer()))), at >= 0 ? at : state.pages.length); toast(`${n} page(s) added`); });
});
async function runCompare(i: number) {
  const ref = state.refs[i]; toast('Comparing revisions…', 60000);
  const res = await compareRevision(ref); Object.assign(ui.diff, res.overlays); ui.showDiff = true;
  if (res.changes.length) addMarkups(res.changes.map(c => makeMarkup('cloud', c.page, [[c.x, c.y], [c.x + c.w, c.y + c.h]], { subject: 'Revision change', author: 'Compare', status: 'Open', style: { ...state.style, stroke: '#ea580c', fill: '', width: 1.5 } })));
  renderAll(); renderPages();
  toast(res.changes.length ? `${res.changes.length} changed area(s) clouded. Green = added, red = removed.` : 'No differences found.' + (res.skipped.length ? ` (${res.skipped.length} page(s) skipped: size differs)` : ''), 5000);
}
$('#p-pages').addEventListener('click', async e => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-pa]');
  if (!t) { const c = (e.target as HTMLElement).closest<HTMLElement>('.pcard'); if (c) { goToPage(+c.dataset.pg!); document.querySelectorAll('.pcard.on').forEach(x => x.classList.remove('on')); c.classList.add('on'); } return; }
  const a = t.dataset.pa, i = +(t.dataset.i || 0);
  if (a === 'insert') { const f = await bridge.open(); if (f) await pageOp(`Adding ${f.name}…`, () => insertPdfs([f.bytes])); }
  if (a === 'rot') await pageOp('Rotating page…', () => rotatePage(i));
  if (a === 'dup') await pageOp('Duplicating page…', () => duplicatePage(i));
  if (a === 'ext') await pageOp('Copying page to a new document…', () => extractPages([i]));
  if (a === 'del') {
    if (state.pages.length < 2) { toast('A document needs at least one page'); return; }
    const n = state.markups.filter(m => m.page === i).length;
    if (confirm(`Delete page ${i + 1}${n ? ` and its ${n} markup(s)` : ''}? This cannot be undone.`)) await pageOp('Deleting page…', () => deletePages([i]));
  }
  if (a === 'links') { toast('Reading title blocks…', 60000); const r = await buildSheetLinks(); toast(r.links ? `${r.sheets.filter(Boolean).length} sheets indexed, ${r.links} links created` : `${r.sheets.filter(Boolean).length} sheet numbers found; no cross-references to link`, 4000); }
  if (a === 'addref') { const f = await bridge.open(); if (f) { await addReference(f.bytes, f.name); toast(`Added reference ${f.name}`); } }
  if (a === 'rm') { state.refs.splice(i, 1); renderPages(); }
  if (a === 'cmp') await runCompare(i);
  if (a === 'diff') { ui.showDiff = (t as HTMLInputElement).checked; renderAll(); }
});
on('doc', () => { $('#pgn').textContent = `/ ${state.pages.length}`; document.title = state.fileName ? `${state.fileName} — Bellbeam` : 'Bellbeam'; renderScale(); renderPages(); document.body.classList.toggle('has-doc', !!state.pdf); });
let pagesT = 0; on('markups', () => { clearTimeout(pagesT); pagesT = window.setTimeout(renderPages, 150); });

/* ---------- drag & drop, menu, shortcuts ---------- */
window.addEventListener('dragover', e => { e.preventDefault(); if (dragPage < 0) document.body.classList.add('dropping'); });
window.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
window.addEventListener('drop', async e => {
  e.preventDefault(); document.body.classList.remove('dropping');
  if (locked()) return;
  // anywhere but the Pages sidebar: each dropped PDF opens in its own tab, leaving open documents alone
  for (const f of [...(e.dataTransfer?.files || [])].filter(x => /\.pdf$/i.test(x.name))) await load(new Uint8Array(await f.arrayBuffer()), f.name);
});

/* ---------- document tabs ---------- */
function renderTabs() {
  stashNames();
  $('#tabbar').innerHTML = tabs.map((t, i) => { const on = i === tabState.active, name = on ? state.fileName : t.snap.fileName, dirty = on ? state.dirty : t.snap.dirty;
    return `<div class="tab${on ? ' on' : ''}" data-tab-i="${i}" draggable="true" title="${esc(name)}">${dirty ? '<i title="Unsaved changes"></i>' : ''}<span>${esc(name)}</span><button data-tab-x="${i}" title="Close (⌘W)">✕</button></div>`; }).join('')
    + `<button data-tab-new title="Open another PDF (⌘O)">＋</button>${tabs.length > 1 ? '<button data-tab-combine title="Join every open document into one new document">Combine tabs</button>' : ''}`;
}
let dragTab = -1;
$('#tabbar').addEventListener('click', async e => {
  const t = e.target as HTMLElement;
  if (t.dataset.tabX != null) { await doClose(+t.dataset.tabX); return; }
  if (t.dataset.tabNew != null) { await doOpen(); return; }
  if (t.dataset.tabCombine != null) { if (locked()) return; toast('Combining documents…', 120000); try { const n = await combineTabs(); toast(`Combined ${tabs.length - 1} documents into one (${n} pages). The originals are still open.`, 5000); } catch (err) { toast((err as Error).message, 5000); } return; }
  const tab = t.closest<HTMLElement>('[data-tab-i]'); if (tab && !locked()) switchTab(+tab.dataset.tabI!);
});
$('#tabbar').addEventListener('auxclick', e => { const tab = (e.target as HTMLElement).closest<HTMLElement>('[data-tab-i]'); if (tab && e.button === 1) doClose(+tab.dataset.tabI!); });
$('#tabbar').addEventListener('dragstart', e => { const tab = (e.target as HTMLElement).closest<HTMLElement>('[data-tab-i]'); if (tab) { dragTab = +tab.dataset.tabI!; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('application/x-bellbeam-tab', String(dragTab)); } });
$('#tabbar').addEventListener('dragover', e => { if (dragTab < 0) return; e.preventDefault(); e.stopPropagation(); document.querySelectorAll('.tab.over').forEach(x => x.classList.remove('over')); (e.target as HTMLElement).closest('.tab')?.classList.add('over'); });
$('#tabbar').addEventListener('drop', e => { if (dragTab < 0) return; e.preventDefault(); e.stopPropagation(); const tab = (e.target as HTMLElement).closest<HTMLElement>('[data-tab-i]'); if (tab) moveTab(dragTab, +tab.dataset.tabI!); dragTab = -1; });
$('#tabbar').addEventListener('dragend', () => { dragTab = -1; document.querySelectorAll('.tab.over').forEach(x => x.classList.remove('over')); });
on('tabs', renderTabs); on('markups', () => { const el = document.querySelector('.tab.on'); if (el && state.dirty && !el.querySelector('i')) renderTabs(); });

const menu: Record<string, () => void> = { open: doOpen, save: () => doSave(), saveAs: () => doSave(true), exportFlat: () => doExport('flat'), exportCsv: () => doExport('csv'), report: () => doExport('report'), print: () => doExport('print'), find: () => { $<HTMLInputElement>('#find').focus(); $<HTMLInputElement>('#find').select(); }, toggleMarkups: () => toggleMarkups(), fieldMode: () => toggleField(), prefs: () => prefs(), help: () => help(), whatsNew: () => showWhatsNew(), feedback: () => { openFeedback(); }, undo, redo,
  closeTab: () => doClose(), nextTab: () => { if (tabs.length > 1 && !locked()) switchTab((tabState.active + 1) % tabs.length); }, prevTab: () => { if (tabs.length > 1 && !locked()) switchTab((tabState.active - 1 + tabs.length) % tabs.length); },
  zoomIn: () => setZoom(state.zoom * 1.25), zoomOut: () => setZoom(state.zoom / 1.25), fitPage: () => fit('page'), fitWidth: () => fit('width') };
bridge.onMenu(cmd => menu[cmd]?.());
bridge.onOpenFile(f => load(f.bytes, f.name, f.path));
if (!isDesktop) window.addEventListener('keydown', e => { if (e.altKey && e.key.toLowerCase() === 'w') { e.preventDefault(); doClose(); } if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); doSave(); } if ((e.metaKey || e.ctrlKey) && e.key === 'o') { e.preventDefault(); doOpen(); } });
// Desktop: a blocked unload would silently stop the window closing; unsaved work is covered by autosave + Resume instead.
if (!isDesktop) window.addEventListener('beforeunload', e => { if (state.dirty || tabs.some(t => t.snap.dirty)) { e.preventDefault(); e.returnValue = ''; } });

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
  try { await joinSession(srv, room, state.author); } catch (err) { toast((err as Error).message, 4000); leaveSession(); }
});
session.onChange = () => { renderSession(); };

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
  const m = markupId ? byId(markupId) : undefined, toJob = jobtreadLinked();
  const v = await askForm(`New ${DOC_KINDS[kind]}`, [{ key: 'title', label: 'Title', value: m?.text?.split('\n')[0] || m?.subject || '' }, { key: 'to', label: 'To' }, { key: 'body', label: kind === 'RFI' ? 'Question' : 'Description', multiline: true, value: m?.text || '' },
    ...(kind === 'COR' || kind === 'RFI' ? [{ key: 'cost', label: 'Cost impact' }, { key: 'sched', label: 'Schedule impact' }] : []),
    ...(toJob ? [{ key: 'dest', label: `Where to put it (this drawing is linked to ${state.jobtread!.jobName})`, options: ['The JobTread job\'s files', 'This computer', 'Both'] }] : [])], 'Create PDF');
  if (!v) return;
  const d = await createDocument({ kind, title: v.title, body: v.body, to: v.to, costImpact: v.cost, scheduleImpact: v.sched, markupId });
  const dest = v.dest || 'This computer';
  if (dest !== 'This computer' && !(await sendDocToJob(d.fileName, d.bytes)) && dest !== 'Both') await bridge.save(d.bytes, d.fileName); // could not reach JobTread: keep it locally instead
  if (dest !== 'The JobTread job\'s files') await bridge.save(d.bytes, d.fileName);
  toast(`${d.number} created`);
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
function setField(on: boolean) { document.body.classList.toggle('field', on); document.body.classList.remove('show-left', 'show-right', 'show-list'); localStorage.setItem('bb.field', on ? '1' : ''); $('#b-field span').textContent = on ? 'Desk mode' : 'Field mode'; $('#b-field2').textContent = on ? 'Back to desk mode' : 'Use field mode (tablet and phone layout)'; if (on && state.tool === 'select') setTool('pan'); renderField(); if (state.pdf) setTimeout(() => fit('width'), 50); }
const toggleField = () => { const on = !document.body.classList.contains('field'); setField(on); toast(on ? 'Field mode: big buttons along the bottom. Tap Desk mode to switch back.' : 'Desk mode', 3500); };
$('#b-field').onclick = toggleField; $('#b-field2').onclick = toggleField;
window.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); toggleField(); } });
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
recoverable().then(r => { const b = $('#b-recover'); if (r && (r.count || r.docs > 1)) { b.hidden = false; b.textContent = `Resume ${r.docs > 1 ? `${r.docs} documents` : r.names} (${r.count} markups, ${new Date(r.at).toLocaleString()})`; } });
$('#b-recover').onclick = async () => {
  let active = -1;
  for (const r of await recover()) { const { name, path, markups, ...meta } = r.data; await load(r.bytes, name, path || '', { markups, meta }); if (r.active) active = tabState.active; }
  if (active >= 0) switchTab(active);
  await autosave();
};
if (!isDesktop && 'serviceWorker' in navigator && window.isSecureContext && !location.port.match(/^(5173|4317)$/)) navigator.serviceWorker.register('./sw.js').catch(() => {});
(bridge as any).onMcp?.(async (req: { id: string; name: string; input: unknown }) => {
  const a = await import('./assistant');
  try { (bridge as any).mcpReply(req.id, { result: req.name === '__tools' ? a.toolDefs() : await a.runTool(req.name, req.input) }); }
  catch (err) { (bridge as any).mcpReply(req.id, { error: (err as Error).message }); }
});

/* ---------- find text in the document ---------- */
const textCache = new WeakMap<Uint8Array, Map<number, Awaited<ReturnType<typeof textItems>>>>();
let findRun = 0;
async function runFind(q: string) {
  const run = ++findRun, out = $('#find-n'); ui.search = { hits: [], cur: -1 };
  if (!q || !state.pdf) { out.textContent = ''; renderAll(); return; }
  const bytes = state.baseBytes!; let cache = textCache.get(bytes); if (!cache) textCache.set(bytes, cache = new Map());
  const needle = q.toLowerCase(), hits: typeof ui.search.hits = [];
  for (let i = 0; i < state.pages.length; i++) {
    if (run !== findRun || state.baseBytes !== bytes) return;
    if (!cache.has(i)) { cache.set(i, await textItems(i)); if (i % 5 === 0) out.textContent = `${Math.round(i / state.pages.length * 100)}%`; }
    for (const it of cache.get(i)!) {
      const low = it.str.toLowerCase(); let at = low.indexOf(needle);
      while (at >= 0) { const cw = it.w / Math.max(1, it.str.length); hits.push({ page: i, x: it.x + cw * at, y: it.y, w: Math.max(4, cw * needle.length), h: it.h }); at = low.indexOf(needle, at + needle.length); }
    }
  }
  ui.search = { hits, cur: hits.length ? 0 : -1 }; showHit();
}
function showHit() {
  const { hits, cur } = ui.search; $('#find-n').textContent = hits.length ? `${cur + 1}/${hits.length}` : 'none';
  renderAll(); const h = hits[cur]; if (h) { goToPage(h.page, [h.x + h.w / 2, h.y + h.h / 2]); setTimeout(renderAll, 60); }
}
$('#find').addEventListener('keydown', e => {
  const inp = e.target as HTMLInputElement;
  if (e.key === 'Escape') { inp.value = ''; runFind(''); inp.blur(); }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const n = ui.search.hits.length;
  if (inp.dataset.q === inp.value && n) { ui.search.cur = (ui.search.cur + (e.shiftKey ? n - 1 : 1)) % n; showHit(); } else { inp.dataset.q = inp.value; runFind(inp.value.trim()); }
});
$('#find').addEventListener('input', e => { if (!(e.target as HTMLInputElement).value) { (e.target as HTMLInputElement).dataset.q = ''; runFind(''); } });
window.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && !e.shiftKey) { e.preventDefault(); menu.find(); } });
on('tabs', () => { ui.search = { hits: [], cur: -1 }; $('#find-n').textContent = ''; $<HTMLInputElement>('#find').dataset.q = ''; });

/* ---------- show / hide markups ---------- */
function toggleMarkups() { ui.hideMarkups = !ui.hideMarkups; $('#b-eye').classList.toggle('off', ui.hideMarkups); $('#b-eye').title = ui.hideMarkups ? 'Markups are hidden. Click to show them (⇧⌘H)' : 'Hide all markups (⇧⌘H)'; if (ui.hideMarkups) select([]); renderAll(); }
$('#b-eye').onclick = toggleMarkups;

/* ---------- right-click menu ---------- */
function reorder(ids: string[], front: boolean) {
  mutate(() => { const ms = state.markups.filter(k => ids.includes(k.id)), rest = state.markups.filter(k => !ids.includes(k.id)); state.markups = front ? [...rest, ...ms] : [...ms, ...rest]; });
}
function closeMenu() { document.querySelector('.ctx')?.remove(); }
function showMenu(x: number, y: number, items: ([string, () => void] | '-' | string)[]) {
  closeMenu();
  const el = document.createElement('div'); el.className = 'ctx';
  items.forEach(it => { if (it === '-') el.append(document.createElement('hr')); else if (typeof it === 'string') el.append(Object.assign(document.createElement('small'), { textContent: it })); else { const b = document.createElement('button'); b.textContent = it[0]; b.onclick = () => { closeMenu(); it[1](); }; el.append(b); } });
  document.body.append(el);
  const r = el.getBoundingClientRect(); el.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px'; el.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
}
window.addEventListener('pointerdown', e => { if (!(e.target as HTMLElement).closest('.ctx')) closeMenu(); }, true);
window.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
function copyToAllPages(ids: string[]) {
  const src = ids.map(byId).filter(Boolean) as Markup[], out: Markup[] = []; let skipped = 0;
  for (const m of src) { const p0 = state.pages[m.page]; state.pages.forEach((p, i) => { if (i === m.page) return; if (Math.abs(p.w - p0.w) > 2 || Math.abs(p.h - p0.h) > 2) { skipped++; return; } out.push({ ...JSON.parse(JSON.stringify(m)), id: uid(), page: i }); }); }
  if (out.length) addMarkups(out);
  toast(`Copied to ${new Set(out.map(m => m.page)).size} other page(s)` + (skipped ? `; ${skipped} skipped (different sheet size)` : ''), 4000);
}
ui.onMenu = (e, id, page, p) => {
  if (id && !state.selection.has(id)) { setTool('select'); select([id]); }
  const ids = [...state.selection], m = id ? byId(id) : undefined;
  if (m) showMenu(e.clientX, e.clientY, [
    ...(['text', 'callout', 'note', 'stamp', 'symbol', 'legend'].includes(m.type) && ids.length === 1 ? [['Edit text…', async () => { const t = await askText('Edit text', m.text || '', { multiline: m.type !== 'symbol' }); if (t != null) updateMarkups([m.id], x => { x.text = t; }); }] as [string, () => void]] : []),
    ['Duplicate', () => { const cp = ids.map(byId).map(k => ({ ...JSON.parse(JSON.stringify(k)), id: uid(), pts: k!.pts.map(q => [q[0] + 14, q[1] + 14]) })) as Markup[]; addMarkups(cp); select(cp.map(k => k.id)); }],
    ...(state.pages.length > 1 ? [['Copy to all pages', () => copyToAllPages(ids)] as [string, () => void]] : []),
    ['Bring to front', () => reorder(ids, true)],
    ['Send to back', () => reorder(ids, false)],
    '-', 'Status', ...STATUSES.filter(Boolean).map(st => [(m.status === st ? '✓ ' : '') + st, () => updateMarkups(ids, x => { x.status = st; })] as [string, () => void]),
    '-', ...(ids.length === 1 ? [['Create RFI…', () => makeDoc('RFI', m.id)] as [string, () => void], ['Create punch item…', () => makeDoc('PUNCH', m.id)] as [string, () => void], '-' as const] : []),
    [ids.length > 1 ? `Delete ${ids.length} markups` : 'Delete', () => deleteMarkups(ids)],
  ]);
  else showMenu(e.clientX, e.clientY, [
    ['Add note here', async () => { const t = await askText('Note', '', { multiline: true }); if (t) addMarkups([makeMarkup('note', page, [p], { text: t })]); }],
    ['Add legend here', () => addMarkups([makeMarkup('legend', page, [p])])],
    ['Select all on this page', () => { setTool('select'); select(state.markups.filter(k => k.page === page).map(k => k.id)); }],
    '-', ['Fit page', () => fit('page')], ['Fit width', () => fit('width')], [ui.hideMarkups ? 'Show markups' : 'Hide markups', toggleMarkups],
  ]);
};

/* ---------- preferences + shortcuts help ---------- */
async function prefs() {
  const v = await askForm('Preferences', [{ key: 'name', label: 'Your name on markups', value: state.author }, { key: 'wheel', label: 'Mouse wheel', options: ui.wheelZoom ? ['Zooms (Shift + wheel scrolls)', 'Scrolls (⌘ + wheel zooms)'] : ['Scrolls (⌘ + wheel zooms)', 'Zooms (Shift + wheel scrolls)'] }], 'Save');
  if (!v) return;
  if (v.name.trim()) { state.author = v.name.trim(); localStorage.setItem('bb.author', state.author); }
  ui.wheelZoom = v.wheel.startsWith('Zooms'); localStorage.setItem('bb.wheelZoom', ui.wheelZoom ? '1' : '');
  renderProps(); toast('Preferences saved');
}
function help() {
  const K: [string, [string, string][]][] = [
    ['Files', [['⌘O', 'Open (in a new tab)'], ['⌘S', 'Save'], ['⌘W', 'Close tab'], ['⌘P', 'Print'], ['⌘F', 'Find text in the document'], ['⌘Z / ⇧⌘Z', 'Undo / redo']]],
    ['View', [['⌘ scroll or pinch', 'Zoom at the pointer'], ['Space + drag, or H', 'Pan'], ['⌘0', 'Fit page'], ['⌘[  ⌘]', 'Hide or show the sidebars'], ['⇧⌘M', 'Field mode on or off'], ['Right-click', 'Menu for a markup or the page']]],
    ['Tools', [['V', 'Select'], ['P / I', 'Pen / highlighter'], ['L / A', 'Line / arrow'], ['R / E / O / G', 'Rectangle / ellipse / circle / polygon'], ['C', 'Revision cloud'], ['T / Q / N', 'Text / callout / note'], ['S / D', 'Stamp / legend'], ['M / U / K', 'Length / area / count'], ['F', 'Find similar symbols'], ['X', 'Eraser']]],
    ['While drawing', [['Double-click or Enter', 'Finish a multi-point shape'], ['Shift', 'Lock lines to 45°; make a rectangle square or an ellipse round'], ['⌥', 'Turn off snapping to existing corners'], ['Esc', 'Cancel']]],
    ['Selection', [['Shift-click', 'Add to the selection'], ['⌘A', 'Select everything on the page'], ['Arrow keys', 'Nudge (Shift for 10×)'], ['⌘C / ⌘V', 'Copy / paste, including between tabs'], ['Delete', 'Delete']]],
  ];
  const back = document.createElement('div'); back.className = 'modal-back';
  back.innerHTML = `<div class="modal wide"><h3>Keyboard shortcuts</h3><div class="keys">${K.map(([g, rows]) => `<h4>${g}</h4>` + rows.map(([k, d]) => `<kbd>${k}</kbd><span>${d}</span>`).join('')).join('')}</div><div class="row"><button class="primary">Close</button></div></div>`;
  back.addEventListener('click', e => { if (e.target === back || (e.target as HTMLElement).tagName === 'BUTTON') back.remove(); });
  back.addEventListener('keydown', e => { if (e.key === 'Escape') back.remove(); }); document.body.append(back); (back.querySelector('button') as HTMLElement).focus();
}
$('#b-prefs').onclick = e => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); showMenu(r.right - 200, r.bottom + 4, [['Preferences…', prefs], ['Keyboard shortcuts', help], ["What's new in this version", showWhatsNew], ...(isDesktop ? [['Check for updates…', () => (bridge as any).update('check')] as [string, () => void]] : [])]); };

/* ---------- recent files, unsaved-changes tracking, version ---------- */
async function renderRecents() {
  const list: { name: string; path: string }[] = await (bridge as any).recents?.() || [];
  $('#recents').innerHTML = list.length ? '<h4>Recent</h4>' + list.map(r => `<button data-recent="${esc(r.path)}" title="${esc(r.path)}">${esc(r.name)} <span class="muted">— ${esc(r.path.split('/').slice(-3, -1).join('/'))}</span></button>`).join('') : '';
}
$('#recents').addEventListener('click', async e => {
  const p = (e.target as HTMLElement).closest<HTMLElement>('[data-recent]')?.dataset.recent; if (!p) return;
  const f = await (bridge as any).openPath(p); if (f) await load(f.bytes, f.name, f.path); else { toast('That file is no longer there'); renderRecents(); }
});
const reportDirty = () => (bridge as any).setDirty?.(tabs.filter((t, i) => i === tabState.active ? state.dirty : t.snap.dirty).length);
on('markups', reportDirty); on('tabs', () => { reportDirty(); if (!tabs.length) renderRecents(); }); on('doc', reportDirty);
(bridge as any).version?.().then((v: string) => { $('#ver').textContent = `Version ${v}`; });
renderRecents();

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
initFeedback();
initJobtread({ load, listed: listedMarkups, locked });
on('doc', renderJobtread); on('tabs', renderJobtread);

/* ---------- boot ---------- */
initInteractions(); renderTools(); renderSymbols(); renderProps(); renderList(); renderScale(); renderPages(); renderSession(); introChat(); renderField(); renderTabs(); initWhatsNew();
if (localStorage.getItem('bb.field') || (!isDesktop && matchMedia('(pointer: coarse)').matches && innerWidth < 1100)) setField(true);
$('#viewport').dataset.tool = 'select';
// test / automation hook
(window as any).__bb = { flushFeedback, bridge, ask, resetChat, SYMBOLS, state, load, samplePdf, buildPdf, setTool, addReference, ui, tabs, tabState, switchTab, insertPdfs, movePage, rotatePage, deletePages, extractPages, combineTabs, loadStamps, saveStamp, runTool: (n: string, i: unknown) => import('./assistant').then(a => a.runTool(n, i)) };
