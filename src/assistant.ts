import type Anthropic from '@anthropic-ai/sdk';
import type { Markup, MarkupType, Pt } from './types';
import { state, scaleFor, makeMarkup, addMarkups, updateMarkups, deleteMarkups, byId, select } from './store';
import { pageImage, setScale, goToPage, currentPage } from './viewer';
import { SCALE_PRESETS } from './geometry';
import { searchSymbols, symbolById, CATEGORIES } from './symbols';
import { markupRow, takeoff } from './exportpdf';
import { bridge } from './platform';
import type { RefDoc, CostBasis } from './types';
import { textItems, findSimilar, compareRevision, buildSheetLinks } from './analysis';
import { createDocument, DOC_KINDS } from './paperwork';
import { ui, renderAll } from './viewer';
import { metaChanged, uid } from './store';
import { budgetSummary } from './exportpdf';
import * as jt from './jobtread';
import { openDocument } from './viewer';

export const toolDefs = () => TOOLS;
export const MODEL = localStorage.getItem('bb.model') || 'claude-opus-5-5';

const SYSTEM = `You are Claude, built into Bellbeam, a PDF markup and takeoff application used by general contractors, superintendents, project engineers and estimators. You operate the app through tools on the user's behalf: reading drawings and specs, placing markups, measuring, and summarising.

How the document works
- Pages are numbered from 1. Coordinates are PDF points (1/72 inch), origin at the top-left corner of the page as displayed, x to the right, y down. get_document_info gives each page's size.
- view_page returns an image of a page. The result tells you the factor to convert image pixels to page points; convert before placing anything.
- find_text returns exact page-point boxes for text on the sheet. Prefer it over estimating positions from the image whenever the thing you are marking has a label, tag or note.
- Real-world measurements depend on the page scale. If get_document_info shows a page as not calibrated, say so and ask for the scale (or read it from the title block and set it with set_scale) before reporting lengths or areas.

Working style
- Look before you mark: check the document info and view or search the relevant page first.
- Give every markup a clear subject (for example "RFI", "Punch – Paint", "Duplex Receptacle") so the markups list and takeoff group sensibly. Use search_symbols to find the right catalog symbol for counts and trade items.
- Counting or locating items from an image is an estimate. Say when a count comes from visual inspection, and place a markup on each item you counted so the user can verify.
- You cannot see the page unless you call view_page; never describe drawing content you have not looked at.
- Takeoff counts: use find_similar on one clear example rather than counting by eye, then mark every hit.
- Reference documents (older revisions, spec books) are read with the reference parameter. For a spec cross-check, read the relevant spec sections and the drawing notes, then report each conflict with both locations and cloud it on the drawing. Say when a requirement appears in only one of the two.
- For revision narratives, run compare_revisions, then look at each changed region in both versions before describing it; group the changes by trade.
- Never invent prices, quantities or contract terms. Ask for unit costs you were not given.
- Keep replies short and practical. After making changes, say what you added and where. Do not delete or overwrite the user's existing markups unless asked.`;

const MARKUP_TYPES: MarkupType[] = ['legend', 'circle', 'line', 'arrow', 'rect', 'ellipse', 'polygon', 'polyline', 'cloud', 'text', 'callout', 'note', 'stamp', 'symbol', 'count', 'highlight', 'm-length', 'm-polylength', 'm-area', 'm-volume', 'm-angle'];

const TOOLS: Anthropic.Tool[] = [
  { name: 'get_document_info', description: 'File name, page count, each page\'s size in points and scale, the page the user is looking at, their current selection, and markup counts.', input_schema: { type: 'object', properties: {} } },
  { name: 'view_page', description: 'Render a page (with existing markups) as an image so you can read the drawing. Optionally crop to a region in page points for more detail on large sheets.', input_schema: { type: 'object', properties: { page: { type: 'integer' }, region: { type: 'array', items: { type: 'number' }, description: '[x, y, width, height] in page points' }, reference: { type: 'string', description: 'Name of a loaded reference document (older revision, spec book) to read instead of the open set' } }, required: ['page'] } },
  { name: 'get_page_text', description: 'Extract the text of a page (notes, schedules, title block, specs).', input_schema: { type: 'object', properties: { page: { type: 'integer' }, reference: { type: 'string', description: 'Name of a loaded reference document (older revision, spec book) to read instead of the open set' } }, required: ['page'] } },
  { name: 'find_text', description: 'Search the document text. Returns each hit with its page and bounding box in page points, so markups can be placed exactly on it.', input_schema: { type: 'object', properties: { query: { type: 'string' }, page: { type: 'integer', description: 'Limit to one page' }, reference: { type: 'string', description: 'Name of a loaded reference document (older revision, spec book) to read instead of the open set' } }, required: ['query'] } },
  { name: 'list_markups', description: 'List markups with id, type, subject, page, text, measurement, status and position. Filter by page, subject or status.', input_schema: { type: 'object', properties: { page: { type: 'integer' }, subject: { type: 'string' }, status: { type: 'string' } } } },
  { name: 'add_markups', description: 'Add one or more markups. Points are [x, y] pairs in page points. rect / ellipse / cloud take two opposite corners; circle takes its centre then any point on its edge; line, arrow and m-length take two points; polygon, polyline, m-polylength, m-area and m-volume take three or more; m-angle takes three (vertex in the middle); text, note, stamp, symbol, count and legend (a live key of everything marked on that page, placed by its top-left corner) take one point; callout takes the arrow tip then the text position.', input_schema: { type: 'object', properties: { markups: { type: 'array', items: { type: 'object', properties: {
    type: { type: 'string', enum: MARKUP_TYPES }, page: { type: 'integer' }, points: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
    text: { type: 'string', description: 'Text, note body, stamp wording, or symbol label' }, subject: { type: 'string' }, color: { type: 'string', description: 'Hex colour such as #e11d48' }, fill: { type: 'string' },
    width: { type: 'number' }, font_size: { type: 'number' }, symbol_id: { type: 'string', description: 'From search_symbols; required for type symbol' }, size: { type: 'number', description: 'Symbol or stamp size in points' },
    status: { type: 'string' }, depth: { type: 'number', description: 'm-volume depth, in the page scale unit' } }, required: ['type', 'page', 'points'] } } }, required: ['markups'] } },
  { name: 'update_markups', description: 'Change fields on existing markups by id.', input_schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, text: { type: 'string' }, subject: { type: 'string' }, status: { type: 'string' }, color: { type: 'string' } }, required: ['ids'] } },
  { name: 'delete_markups', description: 'Delete markups by id. Only when the user asked for it.', input_schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] } },
  { name: 'search_symbols', description: `Search the symbol catalog (categories: ${CATEGORIES.join('; ')}). Returns ids to use with add_markups.`, input_schema: { type: 'object', properties: { query: { type: 'string' }, category: { type: 'string' } }, required: ['query'] } },
  { name: 'set_scale', description: 'Set the drawing scale. Use a preset label exactly as listed, or give points_per_unit with a unit. Omit page to apply to the whole document.', input_schema: { type: 'object', properties: { page: { type: 'integer' }, preset: { type: 'string', description: SCALE_PRESETS.map(s => s.label).join(' | ') }, points_per_unit: { type: 'number' }, unit: { type: 'string', enum: ['ft', 'in', 'yd', 'm', 'cm', 'mm'] } } } },
  { name: 'get_takeoff', description: 'Takeoff grouped by subject (count, length, area, volume, priced quantity and extended cost) plus the budget summary with change orders.', input_schema: { type: 'object', properties: {} } },
  { name: 'find_similar', description: 'Visual search: given a box around ONE example of a drawn symbol, find every place on the sheets that looks the same (any 90° rotation). Returns boxes with a 0–1 score. Use this for takeoff counts instead of counting by eye; then place a symbol or count markup on each hit, and tell the user to spot-check low scores.', input_schema: { type: 'object', properties: { page: { type: 'integer' }, region: { type: 'array', items: { type: 'number' }, description: 'Tight [x, y, width, height] box around the example, in page points' }, pages: { type: 'array', items: { type: 'integer' }, description: 'Pages to search; default all' }, threshold: { type: 'number', description: '0.5–0.95, default 0.72. Lower finds more, with more false hits' } }, required: ['page', 'region'] } },
  { name: 'list_references', description: 'Reference documents the user has loaded next to the open set (older revisions, specifications), with page counts.', input_schema: { type: 'object', properties: {} } },
  { name: 'compare_revisions', description: 'Compare the open set with an older revision loaded as a reference. Returns the changed regions per page (pixel counts added and removed) and, by default, clouds each one. View the regions in both versions before describing what changed.', input_schema: { type: 'object', properties: { reference: { type: 'string' }, pages: { type: 'array', items: { type: 'integer' } }, place_clouds: { type: 'boolean' } }, required: ['reference'] } },
  { name: 'create_document', description: `Create a numbered one-page PDF (${Object.entries(DOC_KINDS).map(([k, v]) => `${k} = ${v}`).join(', ')}) with a snapshot of the marked-up area and any field photos, and save it. Link it to a markup with markup_id.`, input_schema: { type: 'object', properties: { kind: { type: 'string', enum: Object.keys(DOC_KINDS) }, title: { type: 'string' }, body: { type: 'string', description: 'Plain text; blank lines between paragraphs' }, markup_id: { type: 'string' }, to: { type: 'string' }, cost_impact: { type: 'string' }, schedule_impact: { type: 'string' } }, required: ['kind', 'title', 'body'] } },
  { name: 'set_unit_costs', description: 'Set unit prices for takeoff subjects so get_takeoff returns extended costs. basis picks which quantity is priced (count = each, length = lf, area = sf, volume = cy when the scale is in feet). Only use prices the user gave you or confirmed.', input_schema: { type: 'object', properties: { costs: { type: 'array', items: { type: 'object', properties: { subject: { type: 'string' }, price: { type: 'number' }, basis: { type: 'string', enum: ['count', 'length', 'area', 'volume'] } }, required: ['subject', 'price'] } } }, required: ['costs'] } },
  { name: 'add_change_order', description: 'Log a change order against the budget.', input_schema: { type: 'object', properties: { title: { type: 'string' }, amount: { type: 'number' }, status: { type: 'string', enum: ['Pending', 'Approved', 'Rejected'] } }, required: ['title', 'amount'] } },
  { name: 'build_sheet_links', description: 'Read each page\'s sheet number from its title block and hyperlink every reference to another sheet (detail and section callouts, "SEE A-501"). Returns the sheet index.', input_schema: { type: 'object', properties: {} } },
  { name: 'jobtread_search_jobs', description: 'Search the user\'s JobTread jobs by name, number or customer (only works when they have connected JobTread in the JobTread tab). Read-only.', input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Leave empty for the most recent jobs' } } } },
  { name: 'jobtread_list_files', description: 'List the PDF files on a JobTread job. Read-only.', input_schema: { type: 'object', properties: { job_id: { type: 'string' } }, required: ['job_id'] } },
  { name: 'jobtread_open_file', description: 'Download a PDF from a JobTread job and open it in a new tab, linked to that job. Sending anything back to JobTread is done by the user from the JobTread tab, not by you.', input_schema: { type: 'object', properties: { job_id: { type: 'string' }, file_id: { type: 'string' } }, required: ['job_id', 'file_id'] } },
  { name: 'go_to', description: 'Scroll the user\'s view to a page, optionally selecting a markup.', input_schema: { type: 'object', properties: { page: { type: 'integer' }, markup_id: { type: 'string' } }, required: ['page'] } },
];

type ToolOut = string | Anthropic.ToolResultBlockParam['content'];
const pageIdx = (n: unknown) => { const i = Number(n) - 1; if (!Number.isInteger(i) || i < 0 || i >= state.pages.length) throw new Error(`page must be 1–${state.pages.length}`); return i; };
const needDoc = () => { if (!state.pdf) throw new Error('No document is open. Ask the user to open a PDF.'); };
const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

const jtOrg = () => { const o = localStorage.getItem('bb.jt.org'); if (!o) throw new Error('JobTread is not connected. Ask the user to connect it in the JobTread tab.'); return o; };
const refOf = (r: unknown): RefDoc | undefined => {
  if (r == null || r === '') return undefined;
  const ref = typeof r === 'number' ? state.refs[r - 1] : state.refs.find(x => x.name.toLowerCase().includes(String(r).toLowerCase()));
  if (!ref) throw new Error(`No reference document matches "${r}". Loaded: ${state.refs.map(x => x.name).join(', ') || 'none (ask the user to add one in the Pages tab)'}`);
  return ref;
};
const pageOf = (n: unknown, ref?: RefDoc) => { if (!ref) return pageIdx(n); const i = Number(n) - 1; if (!Number.isInteger(i) || i < 0 || i >= ref.pages.length) throw new Error(`page must be 1–${ref.pages.length} for ${ref.name}`); return i; };

/** Execute one tool call against the live document. Exported so it can be tested without the API. */
export async function runTool(name: string, input: any): Promise<ToolOut> {
  input = input && typeof input === 'object' ? input : {};
  switch (name) {
    case 'get_document_info': {
      if (!state.pdf) return JSON.stringify({ open: false });
      return JSON.stringify({ open: true, file: state.fileName, page_count: state.pages.length, viewing_page: currentPage() + 1, selected_markup_ids: [...state.selection],
        markup_count: state.markups.length, pages: state.pages.slice(0, 200).map((p, i) => { const sc = scaleFor(i); return { page: i + 1, width_pt: Math.round(p.w), height_pt: Math.round(p.h), scale: sc.label, calibrated: sc !== undefined && !sc.label.startsWith('Not calibrated'), unit: sc.unit, points_per_unit: +sc.ppu.toFixed(4), markups: state.markups.filter(m => m.page === i).length }; }) });
    }
    case 'view_page': {
      const ref = refOf(input.reference); if (!ref) needDoc();
      const i = pageOf(input.page, ref), p = (ref ? ref.pages : state.pages)[i];
      const full = await pageImage(i, 1568, true, ref);
      const rg = Array.isArray(input.region) && input.region.length === 4 && input.region.every((n: unknown) => typeof n === 'number') ? input.region as number[] : null;
      if (!rg) return [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: full.data } },
        { type: 'text', text: `Page ${i + 1}, ${full.w}×${full.h} px image of a ${Math.round(p.w)}×${Math.round(p.h)} pt page. page_pt = image_px × ${(1 / full.k).toFixed(4)}.` }];
      const [rx, ry, rw, rh] = [Math.max(0, rg[0]), Math.max(0, rg[1]), Math.min(p.w, rg[2]), Math.min(p.h, rg[3])];
      const k = Math.min(4, 1568 / Math.max(rw, rh)), big = await pageImage(i, Math.min(6000, Math.max(p.w, p.h) * k), true, ref);
      const c = document.createElement('canvas'); c.width = Math.round(rw * big.k); c.height = Math.round(rh * big.k);
      const img = new Image(); img.src = 'data:image/jpeg;base64,' + big.data; await img.decode();
      c.getContext('2d')!.drawImage(img, -rx * big.k, -ry * big.k);
      return [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] } },
        { type: 'text', text: `Crop of page ${i + 1} starting at (${Math.round(rx)}, ${Math.round(ry)}) pt. page_pt = (${Math.round(rx)}, ${Math.round(ry)}) + image_px × ${(1 / big.k).toFixed(4)}.` }];
    }
    case 'get_page_text': {
      const ref = refOf(input.reference); if (!ref) needDoc();
      const items = await textItems(pageOf(input.page, ref), ref);
      let out = '', lastY = -1e9;
      for (const it of items.sort((a, b) => a.y - b.y || a.x - b.x)) { out += (Math.abs(it.y - lastY) > 3 ? '\n' : ' ') + it.str; lastY = it.y; }
      out = out.trim();
      return out ? (out.length > 30000 ? out.slice(0, 30000) + `\n[truncated: ${out.length - 30000} more characters; use find_text for specifics]` : out) : 'No extractable text on this page (it may be a scanned image; use view_page).';
    }
    case 'find_text': {
      const ref = refOf(input.reference); if (!ref) needDoc();
      const q = String(input.query || '').toLowerCase().trim(); if (!q) throw new Error('query is required');
      const pagesToScan = input.page != null ? [pageOf(input.page, ref)] : (ref ? ref.pages : state.pages).map((_, i) => i);
      const hits: any[] = []; let total = 0;
      for (const i of pagesToScan) for (const it of await textItems(i, ref)) if (it.str.toLowerCase().includes(q)) { total++; if (hits.length < 150) hits.push({ page: i + 1, text: it.str.slice(0, 120), x: it.x, y: it.y, w: it.w, h: it.h }); }
      return JSON.stringify({ total, returned: hits.length, hits });
    }
    case 'list_markups': {
      let ms = state.markups;
      if (input.page != null) { const i = pageIdx(input.page); ms = ms.filter(m => m.page === i); }
      if (input.subject) ms = ms.filter(m => m.subject.toLowerCase().includes(String(input.subject).toLowerCase()));
      if (input.status) ms = ms.filter(m => m.status.toLowerCase() === String(input.status).toLowerCase());
      return JSON.stringify({ total: ms.length, returned: Math.min(ms.length, 400), markups: ms.slice(0, 400).map(m => { const r = markupRow(m); return { id: m.id, type: m.type, subject: m.subject, page: r.page, text: m.text, measurement: r.measurement, status: m.status, author: m.author, at: m.pts[0].map(Math.round) }; }) });
    }
    case 'add_markups': {
      needDoc(); if (!Array.isArray(input.markups) || !input.markups.length) throw new Error('markups must be a non-empty array');
      const made: Markup[] = [], errors: string[] = [];
      input.markups.forEach((it: any, n: number) => {
        try {
          if (!MARKUP_TYPES.includes(it.type)) throw new Error(`unknown type ${it.type}`);
          const i = pageIdx(it.page), pg = state.pages[i];
          const pts: Pt[] = (Array.isArray(it.points) ? it.points : []).map((p: any) => { if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number') throw new Error('points must be [x, y] number pairs'); return [p[0], p[1]] as Pt; });
          const need = ['text', 'note', 'stamp', 'symbol', 'count', 'legend'].includes(it.type) ? 1 : ['polygon', 'm-area', 'm-volume', 'm-angle'].includes(it.type) ? 3 : 2;
          if (pts.length < need) throw new Error(`${it.type} needs at least ${need} point(s)`);
          if (pts.some(p => p[0] < -50 || p[1] < -50 || p[0] > pg.w + 50 || p[1] > pg.h + 50)) throw new Error(`points fall outside the ${Math.round(pg.w)}×${Math.round(pg.h)} pt page`);
          const extra: Partial<Markup> = { author: 'Claude' };
          if (typeof it.text === 'string') extra.text = it.text;
          if (typeof it.subject === 'string' && it.subject) extra.subject = it.subject;
          if (typeof it.status === 'string') extra.status = it.status;
          if (typeof it.depth === 'number') extra.depth = it.depth;
          if (typeof it.size === 'number') extra.size = Math.max(6, Math.min(200, it.size));
          if (it.type === 'symbol') { const s = symbolById(it.symbol_id); if (!s) throw new Error(`unknown symbol_id ${it.symbol_id}; use search_symbols`); extra.symbolId = s.id; extra.subject ||= s.name; extra.size ||= 24; }
          if (it.type === 'stamp') extra.size ||= 16;
          extra.style = { ...state.style, ...(isHex(it.color) ? { stroke: it.color } : {}), ...(isHex(it.fill) ? { fill: it.fill } : {}), ...(typeof it.width === 'number' ? { width: Math.max(0.25, Math.min(40, it.width)) } : {}), ...(typeof it.font_size === 'number' ? { fontSize: Math.max(4, Math.min(96, it.font_size)) } : {}) };
          if (it.type === 'highlight' && !isHex(it.color)) Object.assign(extra.style, { stroke: '#facc15', width: 12, opacity: 0.4 });
          made.push(makeMarkup(it.type, i, pts, extra));
        } catch (e) { errors.push(`item ${n}: ${(e as Error).message}`); }
      });
      if (made.length) addMarkups(made);
      return JSON.stringify({ added: made.map(m => ({ id: m.id, type: m.type, page: m.page + 1, measurement: markupRow(m).measurement })), errors });
    }
    case 'update_markups': {
      const ids = (Array.isArray(input.ids) ? input.ids : []).filter((id: string) => byId(id)); if (!ids.length) throw new Error('no matching markup ids');
      updateMarkups(ids, m => { if (typeof input.text === 'string') m.text = input.text; if (typeof input.subject === 'string') m.subject = input.subject; if (typeof input.status === 'string') m.status = input.status; if (isHex(input.color)) m.style.stroke = input.color; });
      return JSON.stringify({ updated: ids.length });
    }
    case 'delete_markups': {
      const ids = (Array.isArray(input.ids) ? input.ids : []).filter((id: string) => byId(id)); deleteMarkups(ids);
      return JSON.stringify({ deleted: ids.length });
    }
    case 'search_symbols': return JSON.stringify(searchSymbols(String(input.query || ''), typeof input.category === 'string' ? input.category : '').slice(0, 25).map(s => ({ id: s.id, name: s.name, category: s.cat })));
    case 'set_scale': {
      needDoc(); const page = input.page != null ? pageIdx(input.page) : undefined;
      const sc = input.preset ? SCALE_PRESETS.find(s => s.label === input.preset) : typeof input.points_per_unit === 'number' && input.points_per_unit > 0 && input.unit ? { ppu: input.points_per_unit, unit: input.unit, label: `Custom (${(+input.points_per_unit).toFixed(3)} pt/${input.unit})` } : null;
      if (!sc) throw new Error('Give a preset label exactly as listed, or points_per_unit with unit');
      setScale(sc, page); return JSON.stringify({ ok: true, scale: sc.label, applies_to: page == null ? 'all pages' : `page ${page + 1}` });
    }
    case 'get_takeoff': return JSON.stringify({ takeoff: takeoff(), budget: budgetSummary(), change_orders: state.changeOrders });
    case 'find_similar': {
      needDoc(); const i = pageIdx(input.page), rg = input.region;
      if (!Array.isArray(rg) || rg.length !== 4 || rg.some((n: unknown) => typeof n !== 'number') || rg[2] < 3 || rg[3] < 3) throw new Error('region must be [x, y, width, height] in page points');
      const pages = Array.isArray(input.pages) && input.pages.length ? input.pages.map(pageIdx) : undefined;
      const thr = typeof input.threshold === 'number' ? Math.max(0.5, Math.min(0.95, input.threshold)) : 0.72;
      const hits = await findSimilar(i, rg as [number, number, number, number], pages, thr);
      return JSON.stringify({ total: hits.length, returned: Math.min(hits.length, 500), note: 'Includes the example itself. Centre of each box = [x + w/2, y + h/2].', hits: hits.slice(0, 500).map(h => ({ page: h.page + 1, x: Math.round(h.x), y: Math.round(h.y), w: Math.round(h.w), h: Math.round(h.h), score: h.score })) });
    }
    case 'list_references': return JSON.stringify(state.refs.map((r, n) => ({ index: n + 1, name: r.name, page_count: r.pages.length })));
    case 'compare_revisions': {
      needDoc(); const ref = refOf(input.reference); if (!ref) throw new Error('reference is required');
      const res = await compareRevision(ref, Array.isArray(input.pages) && input.pages.length ? input.pages.map(pageIdx) : undefined);
      Object.assign(ui.diff, res.overlays); ui.showDiff = true;
      if (input.place_clouds !== false && res.changes.length) addMarkups(res.changes.map(c => makeMarkup('cloud', c.page, [[c.x, c.y], [c.x + c.w, c.y + c.h]], { subject: 'Revision change', author: 'Compare', status: 'Open', style: { ...state.style, stroke: '#ea580c', fill: '', width: 1.5 } })));
      renderAll();
      return JSON.stringify({ compared_against: ref.name, changed_regions: res.changes.length, pages_skipped_size_mismatch: res.skipped, regions: res.changes.slice(0, 200).map(c => ({ page: c.page + 1, x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w), h: Math.round(c.h), added_px: c.added, removed_px: c.removed })) });
    }
    case 'create_document': {
      needDoc(); if (input.markup_id && !byId(input.markup_id)) throw new Error('unknown markup_id');
      const d = await createDocument({ kind: String(input.kind), title: String(input.title || ''), body: String(input.body || ''), markupId: input.markup_id, to: input.to, costImpact: input.cost_impact, scheduleImpact: input.schedule_impact });
      const saved = await bridge.save(d.bytes, d.fileName);
      return JSON.stringify({ number: d.number, saved: !!saved, file: saved || 'user cancelled the save dialog' });
    }
    case 'set_unit_costs': {
      if (!Array.isArray(input.costs)) throw new Error('costs must be an array');
      for (const c of input.costs) if (c && typeof c.subject === 'string' && typeof c.price === 'number' && c.price >= 0) state.costs[c.subject] = { price: c.price, ...(['count', 'length', 'area', 'volume'].includes(c.basis) ? { basis: c.basis as CostBasis } : {}) };
      metaChanged(); return JSON.stringify({ takeoff: takeoff(), budget: budgetSummary() });
    }
    case 'add_change_order': {
      if (typeof input.amount !== 'number' || !input.title) throw new Error('title and amount are required');
      const n = (state.counters.CO || 0) + 1; state.counters.CO = n;
      state.changeOrders.push({ id: uid(), no: `CO-${String(n).padStart(3, '0')}`, title: String(input.title), amount: input.amount, status: ['Approved', 'Rejected'].includes(input.status) ? input.status : 'Pending' });
      metaChanged(); return JSON.stringify(budgetSummary());
    }
    case 'jobtread_search_jobs': { const org = jtOrg(); const r = await jt.findJobs(org, String(input.query || '')); return JSON.stringify({ jobs: r.jobs, more_available: !!r.nextPage }); }
    case 'jobtread_list_files': { jtOrg(); const r = await jt.jobFiles(String(input.job_id)); return JSON.stringify({ files: r.files.map(f => ({ id: f.id, name: f.name, folder: f.folder, size_mb: +(f.size / 1048576).toFixed(1), created: f.createdAt })), more_available: r.more }); }
    case 'jobtread_open_file': {
      const org = jtOrg(), d = await jt.call(jt.Q.jobFiles(String(input.job_id))); if (!d.job) throw new Error('That job is not available.');
      const f = (d.job.files.nodes as jt.JtFile[]).find(x => x.id === input.file_id); if (!f) throw new Error('No PDF with that file_id on the job; use jobtread_list_files.');
      if (!f.url) throw new Error('JobTread did not provide a download link for that file.');
      await openDocument(await jt.download(f.url), f.name);
      if (!state.jobtread) state.jobtread = { orgId: org, jobId: d.job.id, jobName: d.job.name, jobNumber: d.job.number, fileName: f.name };
      return JSON.stringify({ opened: f.name, pages: state.pages.length, linked_job: d.job.name });
    }
    case 'build_sheet_links': { needDoc(); const r = await buildSheetLinks(); return JSON.stringify({ links_created: r.links, sheets: r.sheets.map((s, i) => ({ page: i + 1, sheet: s || null })) }); }
    case 'go_to': { needDoc(); const i = pageIdx(input.page), m = input.markup_id && byId(input.markup_id); if (m) { select([m.id]); goToPage(m.page, m.pts[0]); } else goToPage(i); return 'ok'; }
  }
  throw new Error(`Unknown tool ${name}`);
}

export interface ChatEvents { text(s: string): void; tool(name: string, summary: string): void; error(s: string): void }
const history: Anthropic.MessageParam[] = [];
export const resetChat = () => { history.length = 0; };

/** One user turn: loops request → tool calls → results until Claude finishes. */
export async function ask(prompt: string, ev: ChatEvents, signal: { cancelled: boolean }) {
  const start = history.length; // if the turn cannot finish cleanly, drop it so the next request is not left with half a tool exchange
  const rollback = () => { history.length = start; };
  history.push({ role: 'user', content: prompt });
  for (let turn = 0; turn < 40; turn++) {
    if (signal.cancelled) return;
    const res = await bridge.claude({ model: MODEL, max_tokens: 16000, system: SYSTEM, tools: TOOLS, messages: history, thinking: { type: 'adaptive' }, output_config: { effort: 'medium' }, cache_control: { type: 'ephemeral' } }) as Anthropic.Message & { error?: string };
    if (res.error) { rollback(); ev.error(res.error); return; }
    history.push({ role: 'assistant', content: res.content as Anthropic.ContentBlockParam[] });
    for (const b of res.content) if (b.type === 'text' && b.text.trim()) ev.text(b.text);
    if (res.stop_reason === 'refusal') { rollback(); ev.error('Claude declined this request.'); return; }
    if (res.stop_reason === 'pause_turn') continue;
    if (res.stop_reason === 'max_tokens') { rollback(); ev.error('The reply was cut off at the length limit. Try a narrower request.'); return; }
    const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (!calls.length) return;
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const c of calls) {
      try {
        const out = await runTool(c.name, c.input);
        ev.tool(c.name, c.name === 'add_markups' ? `${(c.input as any)?.markups?.length ?? 0} markup(s)` : (c.input as any)?.page ? `page ${(c.input as any).page}` : (c.input as any)?.query || '');
        results.push({ type: 'tool_result', tool_use_id: c.id, content: out });
      } catch (e) { results.push({ type: 'tool_result', tool_use_id: c.id, is_error: true, content: (e as Error).message }); }
    }
    history.push({ role: 'user', content: results });
  }
  ev.error('Stopped after 40 steps. Ask Claude to continue if the task is not finished.');
}
