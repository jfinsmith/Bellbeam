import './style.css';
import type { Markup, Scale } from './types';
import { STATUSES } from './types';
import { state, on, emit, setTool, select, updateMarkups, deleteMarkups, addMarkups, byId, undo, redo, scaleFor, uid } from './store';
import { openDocument, initInteractions, setZoom, fit, currentPage, goToPage, setScale } from './viewer';
import { SCALE_PRESETS, DEFAULT_SCALE, measure, fmtLength, parseDistance, convert } from './geometry';
import { SYMBOLS, CATEGORIES, searchSymbols } from './symbols';
import { symbolSvg } from './draw';
import { buildPdf, markupsCsv, markupRow, takeoff } from './exportpdf';
import { bridge, isDesktop } from './platform';
import { askText, toast } from './dialogs';
import { ask, resetChat, MODEL } from './assistant';
import { session, joinSession, leaveSession } from './collab';
import { samplePdf } from './sample';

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
  'm-volume': 'M3 7l7-4 7 4v7l-7 4-7-4zM3 7l7 4 7-4M10 11v7', 'm-angle': 'M3 17h14M3 17L13 4M9 17a6 6 0 00-2-5', count: 'M10 2a8 8 0 100 16 8 8 0 000-16zM6 10l3 3 5-6', calibrate: 'M2 6h16v8H2zM6 6v3M10 6v4M14 6v3',
};
const GROUPS: [string, [string, string, string][]][] = [
  ['Navigate', [['select', 'Select', 'V'], ['pan', 'Pan', 'H'], ['eraser', 'Eraser', 'X']]],
  ['Markup', [['pen', 'Pen', 'P'], ['highlight', 'Highlight', 'I'], ['line', 'Line', 'L'], ['arrow', 'Arrow', 'A'], ['rect', 'Rectangle', 'R'], ['ellipse', 'Ellipse', 'E'], ['polygon', 'Polygon', 'G'], ['polyline', 'Polyline', ''],
    ['cloud', 'Cloud', 'C'], ['text', 'Text', 'T'], ['callout', 'Callout', 'Q'], ['note', 'Note', 'N'], ['stamp', 'Stamp', 'S'], ['symbol', 'Symbol', '']]],
  ['Measure', [['calibrate', 'Calibrate', ''], ['m-length', 'Length', 'M'], ['m-polylength', 'Polylength', ''], ['m-area', 'Area', 'U'], ['m-volume', 'Volume', ''], ['m-angle', 'Angle', ''], ['count', 'Count', 'K']]],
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
  if (view === 'takeoff') {
    const t = takeoff();
    $('#l-body').innerHTML = `<table><thead><tr><th>Subject</th><th>Items</th><th>Count</th><th>Length</th><th>Area</th><th>Volume</th><th>Unit</th></tr></thead><tbody>${t.filter(r => r.subject.toLowerCase().includes(q)).map(r => `<tr><td>${esc(r.subject)}</td><td>${r.items}</td><td>${r.count || ''}</td><td>${r.length || ''}</td><td>${r.area || ''}</td><td>${r.volume || ''}</td><td>${r.unit}</td></tr>`).join('')}</tbody></table>`;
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
  if (kind === 'csv') { await bridge.save(new TextEncoder().encode(markupsCsv()), base + ' markups.csv', undefined, [{ name: 'CSV', extensions: ['csv'] }]); toast('Exported markups CSV'); }
}
$('#b-open').onclick = doOpen; $('#b-open2').onclick = doOpen; $('#b-save').onclick = () => doSave();
$('#b-sample').onclick = async () => load(await samplePdf(), 'Bellbeam sample.pdf');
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
  $('#p-pages').innerHTML = state.pages.map((p, i) => `<button class="pgbtn" data-pg="${i}"><span>Page ${i + 1}</span><small>${(p.w / 72).toFixed(0)}×${(p.h / 72).toFixed(0)} in · ${state.markups.filter(m => m.page === i).length} markups</small></button>`).join('') || '<p class="muted">No document open.</p>';
}
$('#p-pages').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pg]'); if (b) goToPage(+b.dataset.pg!); });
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
window.addEventListener('beforeunload', e => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- Claude panel ---------- */
const chat = $('#chat');
const say = (cls: string, text: string) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = text; chat.append(d); chat.scrollTop = chat.scrollHeight; return d; };
const CHIPS = ['Summarise this sheet and list anything that looks like a coordination issue', 'Find every GFCI note and cloud it', 'Read the title block and set the scale', 'Count the receptacles on this page and place a symbol on each',
  'Draft an RFI for the selected markup', 'Build a punch list table from the markups'];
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
  const s = $('#p-session'), srv = localStorage.getItem('bb.relay') || 'ws://localhost:8787';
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

/* ---------- boot ---------- */
initInteractions(); renderTools(); renderSymbols(); renderProps(); renderList(); renderScale(); renderPages(); renderSession(); introChat();
$('#viewport').dataset.tool = 'select';
// test / automation hook
(window as any).__bb = { state, load, samplePdf, buildPdf, setTool, runTool: (n: string, i: unknown) => import('./assistant').then(a => a.runTool(n, i)) };
