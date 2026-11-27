import type { Markup, Scale, Style, MarkupType, Pt, Link, UnitCost, ChangeOrder, RefDoc } from './types';
import { DEFAULT_SCALE } from './geometry';

type Ev = 'doc' | 'markups' | 'selection' | 'tool' | 'zoom' | 'draft' | 'tabs';
const listeners: Record<string, ((a?: any) => void)[]> = {};
export const on = (e: Ev, fn: (a?: any) => void) => { (listeners[e] ||= []).push(fn); };
export const emit = (e: Ev, a?: any) => { (listeners[e] || []).forEach(f => f(a)); };

export interface PageInfo { w: number; h: number; viewport: any }

export const state = {
  fileName: '',
  filePath: '' as string,
  baseBytes: null as Uint8Array | null,
  pdf: null as any,
  pages: [] as PageInfo[],
  markups: [] as Markup[],
  selection: new Set<string>(),
  tool: 'select',
  symbolId: '',
  stampText: 'APPROVED',
  defaultSubject: '', // when set, new markups are filed under this subject (e.g. "Type A fixture") for takeoff
  stamp: null as import('./types').SavedStamp | null, // custom stamp armed for placement; null = built-in stampText
  style: { stroke: '#e11d48', fill: '', width: 2, opacity: 1, fontSize: 12 } as Style,
  symbolSize: 24,
  scales: {} as Record<number, Scale>,
  docScale: null as Scale | null,
  zoom: 1,
  costs: {} as Record<string, UnitCost>,
  changeOrders: [] as ChangeOrder[],
  budget: 0,
  counters: {} as Record<string, number>,
  jobtread: null as import('./types').JtLink | null,
  links: [] as Link[],
  sheets: [] as string[], // sheet number per page ('' when none found)
  refs: [] as RefDoc[], // reference documents (older revisions, specs); not saved with the file
  author: localStorage.getItem('bb.author') || 'Me',
  dirty: false,
};

export const scaleFor = (page: number): Scale => state.scales[page] || state.docScale || DEFAULT_SCALE;
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const byId = (id: string) => state.markups.find(m => m.id === id);

const DEFAULT_SUBJECT: Record<MarkupType, string> = {
  pen: 'Pen', highlight: 'Highlight', line: 'Line', arrow: 'Arrow', rect: 'Rectangle', ellipse: 'Ellipse', circle: 'Circle', polygon: 'Polygon', polyline: 'Polyline',
  cloud: 'Cloud', text: 'Text', callout: 'Callout', note: 'Note', stamp: 'Stamp', symbol: 'Symbol', count: 'Count', legend: 'Legend',
  'm-length': 'Length', 'm-polylength': 'Polylength', 'm-area': 'Area', 'm-volume': 'Volume', 'm-angle': 'Angle',
};

export function makeMarkup(type: MarkupType, page: number, pts: Pt[], extra: Partial<Markup> = {}): Markup {
  const now = new Date().toISOString();
  const style = { ...state.style, ...(extra.style || {}) };
  if (type === 'highlight' && !extra.style) Object.assign(style, { stroke: '#facc15', width: 12, opacity: 0.55 });
  if ((type === 'm-area' || type === 'm-volume') && !style.fill) style.fill = style.stroke;
  return { id: uid(), page, type, pts, subject: (type !== 'legend' && state.defaultSubject) || DEFAULT_SUBJECT[type], author: state.author, created: now, modified: now, status: '', ...extra, style };
}

/* ---------- undo / redo + change broadcast ---------- */
const undoStack: string[] = [], redoStack: string[] = [];
let changeHook: ((puts: Markup[], dels: string[]) => void) | null = null;
export const onLocalChange = (fn: typeof changeHook) => { changeHook = fn; };

function diffAndNotify(before: string) {
  if (!changeHook) return;
  const old = new Map<string, string>((JSON.parse(before) as Markup[]).map(m => [m.id, JSON.stringify(m)]));
  const puts: Markup[] = [], seen = new Set<string>();
  for (const m of state.markups) { seen.add(m.id); if (old.get(m.id) !== JSON.stringify(m)) puts.push(m); }
  const dels = [...old.keys()].filter(id => !seen.has(id));
  if (puts.length || dels.length) changeHook(puts, dels);
}

/** All local edits go through here: snapshots for undo, marks dirty, re-renders, and syncs to collaborators. */
export function mutate(fn: () => void) {
  const before = JSON.stringify(state.markups);
  fn();
  const after = JSON.stringify(state.markups);
  if (before === after) return;
  undoStack.push(before); if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
  state.dirty = true;
  diffAndNotify(before);
  emit('markups');
}
function restore(from: string[], to: string[]) {
  const snap = from.pop(); if (!snap) return;
  const before = JSON.stringify(state.markups);
  to.push(before);
  state.markups = JSON.parse(snap);
  state.selection = new Set([...state.selection].filter(id => byId(id)));
  diffAndNotify(before);
  emit('markups'); emit('selection');
}
export const undo = () => restore(undoStack, redoStack);
export const redo = () => restore(redoStack, undoStack);

/** Remote edits skip undo and are not re-broadcast. */
export function applyRemote(puts: Markup[], dels: string[]) {
  for (const m of puts) { const i = state.markups.findIndex(x => x.id === m.id); if (i >= 0) state.markups[i] = m; else state.markups.push(m); }
  if (dels.length) { state.markups = state.markups.filter(m => !dels.includes(m.id)); dels.forEach(d => state.selection.delete(d)); }
  emit('markups');
}

export function addMarkups(ms: Markup[]) { mutate(() => { state.markups.push(...ms); }); }
export function updateMarkups(ids: string[], patch: (m: Markup) => void) {
  mutate(() => { for (const m of state.markups) if (ids.includes(m.id)) { patch(m); m.modified = new Date().toISOString(); } });
}
export function deleteMarkups(ids: string[]) {
  mutate(() => { state.markups = state.markups.filter(m => !ids.includes(m.id)); });
  ids.forEach(i => state.selection.delete(i)); emit('selection');
}
export function select(ids: string[], additive = false) {
  if (!additive) state.selection.clear();
  ids.forEach(i => state.selection.has(i) && additive ? state.selection.delete(i) : state.selection.add(i));
  emit('selection');
}
export function setTool(t: string) { state.tool = t; emit('tool'); }
export function resetDoc() {
  state.markups = []; state.selection.clear(); state.scales = {}; state.docScale = null; state.dirty = false;
  state.costs = {}; state.changeOrders = []; state.budget = 0; state.counters = {}; state.links = []; state.sheets = []; state.jobtread = null;
  undoStack.length = 0; redoStack.length = 0;
}

/** Everything besides markups that is saved with the file and shared in a session. */
const META = ['scales', 'docScale', 'costs', 'changeOrders', 'budget', 'counters', 'links', 'sheets', 'jobtread'] as const;
export function docMeta() { const o: any = {}; for (const k of META) o[k] = (state as any)[k]; return o; }
export function applyMeta(o: any) { if (!o) return; for (const k of META) if (o[k] !== undefined) (state as any)[k] = o[k]; }
/** Call after changing any meta field so it is saved, re-rendered and synced. */
export function metaChanged() { state.dirty = true; emit('doc'); emit('markups'); }

/* ---------- document tabs ----------
 * `state` always holds the active document. Other open documents are parked in `tabs` and swapped in on demand. */
const DOC_KEYS = ['fileName', 'filePath', 'baseBytes', 'pdf', 'pages', 'markups', 'dirty', 'zoom', ...META] as const;
export interface Tab { id: string; snap: Record<string, any>; undo: string[]; redo: string[]; scroll: [number, number]; diff: Record<number, string> }
export const tabs: Tab[] = [];
export const tabState = { active: -1 };
export const activeTab = () => tabs[tabState.active];
/** Park the active document's current state in its tab. */
export function stashTab() {
  const t = activeTab(); if (!t) return;
  for (const k of DOC_KEYS) t.snap[k] = (state as any)[k];
  t.undo = [...undoStack]; t.redo = [...redoStack];
}
export function loadTab(i: number) {
  tabState.active = i; const t = tabs[i];
  for (const k of DOC_KEYS) (state as any)[k] = t.snap[k];
  undoStack.splice(0, undoStack.length, ...t.undo); redoStack.splice(0, redoStack.length, ...t.redo);
  state.selection.clear();
}
/** Park the current document and start an empty one. Returns the new tab. */
export function newTab(): Tab {
  stashTab(); resetDoc();
  state.pdf = null; state.baseBytes = null; state.pages = []; state.fileName = ''; state.filePath = '';
  const t: Tab = { id: uid(), snap: {}, undo: [], redo: [], scroll: [0, 0], diff: {} };
  tabs.push(t); tabState.active = tabs.length - 1; return t;
}
export function clearHistory() { undoStack.length = 0; redoStack.length = 0; }
