import type Anthropic from '@anthropic-ai/sdk';
import type { Markup, MarkupType, Pt } from './types';
import { state, scaleFor, makeMarkup, addMarkups, updateMarkups, deleteMarkups, byId, select } from './store';
import { pageImage, setScale, goToPage, currentPage } from './viewer';
import { SCALE_PRESETS } from './geometry';
import { searchSymbols, symbolById, CATEGORIES } from './symbols';
import { markupRow, takeoff } from './exportpdf';
import { bridge } from './platform';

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
- Keep replies short and practical. After making changes, say what you added and where. Do not delete or overwrite the user's existing markups unless asked.`;

const MARKUP_TYPES: MarkupType[] = ['line', 'arrow', 'rect', 'ellipse', 'polygon', 'polyline', 'cloud', 'text', 'callout', 'note', 'stamp', 'symbol', 'count', 'highlight', 'm-length', 'm-polylength', 'm-area', 'm-volume', 'm-angle'];

const TOOLS: Anthropic.Tool[] = [
  { name: 'get_document_info', description: 'File name, page count, each page\'s size in points and scale, the page the user is looking at, their current selection, and markup counts.', input_schema: { type: 'object', properties: {} } },
  { name: 'view_page', description: 'Render a page (with existing markups) as an image so you can read the drawing. Optionally crop to a region in page points for more detail on large sheets.', input_schema: { type: 'object', properties: { page: { type: 'integer' }, region: { type: 'array', items: { type: 'number' }, description: '[x, y, width, height] in page points' } }, required: ['page'] } },
  { name: 'get_page_text', description: 'Extract the text of a page (notes, schedules, title block, specs).', input_schema: { type: 'object', properties: { page: { type: 'integer' } }, required: ['page'] } },
  { name: 'find_text', description: 'Search the document text. Returns each hit with its page and bounding box in page points, so markups can be placed exactly on it.', input_schema: { type: 'object', properties: { query: { type: 'string' }, page: { type: 'integer', description: 'Limit to one page' } }, required: ['query'] } },
  { name: 'list_markups', description: 'List markups with id, type, subject, page, text, measurement, status and position. Filter by page, subject or status.', input_schema: { type: 'object', properties: { page: { type: 'integer' }, subject: { type: 'string' }, status: { type: 'string' } } } },
  { name: 'add_markups', description: 'Add one or more markups. Points are [x, y] pairs in page points. rect / ellipse / cloud take two opposite corners; line, arrow and m-length take two points; polygon, polyline, m-polylength, m-area and m-volume take three or more; m-angle takes three (vertex in the middle); text, note, stamp, symbol and count take one point; callout takes the arrow tip then the text position.', input_schema: { type: 'object', properties: { markups: { type: 'array', items: { type: 'object', properties: {
    type: { type: 'string', enum: MARKUP_TYPES }, page: { type: 'integer' }, points: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
    text: { type: 'string', description: 'Text, note body, stamp wording, or symbol label' }, subject: { type: 'string' }, color: { type: 'string', description: 'Hex colour such as #e11d48' }, fill: { type: 'string' },
    width: { type: 'number' }, font_size: { type: 'number' }, symbol_id: { type: 'string', description: 'From search_symbols; required for type symbol' }, size: { type: 'number', description: 'Symbol or stamp size in points' },
    status: { type: 'string' }, depth: { type: 'number', description: 'm-volume depth, in the page scale unit' } }, required: ['type', 'page', 'points'] } } }, required: ['markups'] } },
  { name: 'update_markups', description: 'Change fields on existing markups by id.', input_schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, text: { type: 'string' }, subject: { type: 'string' }, status: { type: 'string' }, color: { type: 'string' } }, required: ['ids'] } },
  { name: 'delete_markups', description: 'Delete markups by id. Only when the user asked for it.', input_schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] } },
  { name: 'search_symbols', description: `Search the symbol catalog (categories: ${CATEGORIES.join('; ')}). Returns ids to use with add_markups.`, input_schema: { type: 'object', properties: { query: { type: 'string' }, category: { type: 'string' } }, required: ['query'] } },
  { name: 'set_scale', description: 'Set the drawing scale. Use a preset label exactly as listed, or give points_per_unit with a unit. Omit page to apply to the whole document.', input_schema: { type: 'object', properties: { page: { type: 'integer' }, preset: { type: 'string', description: SCALE_PRESETS.map(s => s.label).join(' | ') }, points_per_unit: { type: 'number' }, unit: { type: 'string', enum: ['ft', 'in', 'yd', 'm', 'cm', 'mm'] } } } },
  { name: 'get_takeoff', description: 'Totals grouped by subject: item count, total length, area and volume in each page\'s scale unit.', input_schema: { type: 'object', properties: {} } },
  { name: 'go_to', description: 'Scroll the user\'s view to a page, optionally selecting a markup.', input_schema: { type: 'object', properties: { page: { type: 'integer' }, markup_id: { type: 'string' } }, required: ['page'] } },
];

type ToolOut = string | Anthropic.ToolResultBlockParam['content'];
const pageIdx = (n: unknown) => { const i = Number(n) - 1; if (!Number.isInteger(i) || i < 0 || i >= state.pages.length) throw new Error(`page must be 1–${state.pages.length}`); return i; };
const needDoc = () => { if (!state.pdf) throw new Error('No document is open. Ask the user to open a PDF.'); };
const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

async function textItems(i: number) {
  const page = await state.pdf.getPage(i + 1), vp = state.pages[i].viewport, tc = await page.getTextContent();
  return (tc.items as any[]).filter(it => it.str?.trim()).map(it => {
    const [x1, y1] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
    const [x2, y2] = vp.convertToViewportPoint(it.transform[4] + it.width, it.transform[5] + (it.height || 8));
    return { str: it.str as string, x: Math.round(Math.min(x1, x2)), y: Math.round(Math.min(y1, y2)), w: Math.round(Math.abs(x2 - x1)), h: Math.round(Math.abs(y2 - y1)) };
  });
}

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
      needDoc(); const i = pageIdx(input.page), p = state.pages[i];
      const full = await pageImage(i, 1568);
      const rg = Array.isArray(input.region) && input.region.length === 4 && input.region.every((n: unknown) => typeof n === 'number') ? input.region as number[] : null;
      if (!rg) return [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: full.data } },
        { type: 'text', text: `Page ${i + 1}, ${full.w}×${full.h} px image of a ${Math.round(p.w)}×${Math.round(p.h)} pt page. page_pt = image_px × ${(1 / full.k).toFixed(4)}.` }];
      const [rx, ry, rw, rh] = [Math.max(0, rg[0]), Math.max(0, rg[1]), Math.min(p.w, rg[2]), Math.min(p.h, rg[3])];
      const k = Math.min(4, 1568 / Math.max(rw, rh)), big = await pageImage(i, Math.min(6000, Math.max(p.w, p.h) * k));
      const c = document.createElement('canvas'); c.width = Math.round(rw * big.k); c.height = Math.round(rh * big.k);
      const img = new Image(); img.src = 'data:image/jpeg;base64,' + big.data; await img.decode();
      c.getContext('2d')!.drawImage(img, -rx * big.k, -ry * big.k);
      return [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] } },
        { type: 'text', text: `Crop of page ${i + 1} starting at (${Math.round(rx)}, ${Math.round(ry)}) pt. page_pt = (${Math.round(rx)}, ${Math.round(ry)}) + image_px × ${(1 / big.k).toFixed(4)}.` }];
    }
    case 'get_page_text': {
      needDoc(); const items = await textItems(pageIdx(input.page));
      let out = '', lastY = -1e9;
      for (const it of items.sort((a, b) => a.y - b.y || a.x - b.x)) { out += (Math.abs(it.y - lastY) > 3 ? '\n' : ' ') + it.str; lastY = it.y; }
      out = out.trim();
      return out ? (out.length > 30000 ? out.slice(0, 30000) + `\n[truncated: ${out.length - 30000} more characters; use find_text for specifics]` : out) : 'No extractable text on this page (it may be a scanned image; use view_page).';
    }
    case 'find_text': {
      needDoc(); const q = String(input.query || '').toLowerCase().trim(); if (!q) throw new Error('query is required');
      const pagesToScan = input.page != null ? [pageIdx(input.page)] : state.pages.map((_, i) => i);
      const hits: any[] = []; let total = 0;
      for (const i of pagesToScan) for (const it of await textItems(i)) if (it.str.toLowerCase().includes(q)) { total++; if (hits.length < 150) hits.push({ page: i + 1, text: it.str.slice(0, 120), x: it.x, y: it.y, w: it.w, h: it.h }); }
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
          const need = ['text', 'note', 'stamp', 'symbol', 'count'].includes(it.type) ? 1 : ['polygon', 'm-area', 'm-volume', 'm-angle'].includes(it.type) ? 3 : 2;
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
    case 'get_takeoff': return JSON.stringify(takeoff());
    case 'go_to': { needDoc(); const i = pageIdx(input.page), m = input.markup_id && byId(input.markup_id); if (m) { select([m.id]); goToPage(m.page, m.pts[0]); } else goToPage(i); return 'ok'; }
  }
  throw new Error(`Unknown tool ${name}`);
}

export interface ChatEvents { text(s: string): void; tool(name: string, summary: string): void; error(s: string): void }
const history: Anthropic.MessageParam[] = [];
export const resetChat = () => { history.length = 0; };

/** One user turn: loops request → tool calls → results until Claude finishes. */
export async function ask(prompt: string, ev: ChatEvents, signal: { cancelled: boolean }) {
  history.push({ role: 'user', content: prompt });
  for (let turn = 0; turn < 40; turn++) {
    if (signal.cancelled) return;
    const res = await bridge.claude({ model: MODEL, max_tokens: 16000, system: SYSTEM, tools: TOOLS, messages: history, thinking: { type: 'adaptive' }, output_config: { effort: 'medium' }, cache_control: { type: 'ephemeral' } }) as Anthropic.Message & { error?: string };
    if (res.error) { history.pop(); ev.error(res.error); return; }
    history.push({ role: 'assistant', content: res.content as Anthropic.ContentBlockParam[] });
    for (const b of res.content) if (b.type === 'text' && b.text.trim()) ev.text(b.text);
    if (res.stop_reason === 'refusal') { ev.error('Claude declined this request.'); return; }
    if (res.stop_reason === 'pause_turn') continue;
    if (res.stop_reason === 'max_tokens') { ev.error('The reply was cut off at the length limit. Ask Claude to continue.'); return; }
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
