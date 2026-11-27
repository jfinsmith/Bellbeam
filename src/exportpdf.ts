import { PDFDocument, StandardFonts, rgb, degrees, BlendMode } from 'pdf-lib';
import type { Markup } from './types';
import { state, scaleFor, docMeta } from './store';
import type { CostBasis } from './types';
import { markupPrims } from './draw';
import { mapPath, measure, r2 } from './geometry';

const hex = (h: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h) || /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(h);
  if (!m) return rgb(0, 0, 0);
  const s = m.length === 2 ? m[1] : m[1] + m[1] + m[2] + m[2] + m[3] + m[3];
  return rgb(parseInt(s.slice(0, 2), 16) / 255, parseInt(s.slice(2, 4), 16) / 255, parseInt(s.slice(4, 6), 16) / 255);
};
// Standard PDF fonts only cover WinAnsi; anything else is replaced so a stray emoji cannot fail a save.
const ansi = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff–—‘’“”•…]/g, '?');

/**
 * Build the saved PDF. Markups are drawn into the pages so every PDF viewer shows them, and (unless
 * `editable` is false) the untouched original plus the markup data ride along as attachments so
 * Bellbeam can reopen the file with every markup still editable.
 */
export async function buildPdf(editable = true): Promise<Uint8Array> {
  if (!state.baseBytes) throw new Error('No document open');
  const doc = await PDFDocument.load(state.baseBytes, { ignoreEncryption: true });
  if (doc.isEncrypted) throw new Error('This PDF is password-protected. Bellbeam can open and mark it up, but cannot write changes into a protected file. Ask the sender for an unprotected copy.');
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages(), images = new Map<string, any>();
  for (const m of state.markups) {
    const page = pages[m.page], info = state.pages[m.page]; if (!page || !info) continue;
    const toPdf = (x: number, y: number) => info.viewport.convertToPdfPoint(x, y) as [number, number];
    const rot = ((info.viewport.rotation % 360) + 360) % 360, rad = rot * Math.PI / 180;
    for (const p of markupPrims(m, scaleFor(m.page))) {
      if (p.k === 'p') {
        if (!p.d) continue;
        const d = mapPath(p.d, (x, y) => { const [X, Y] = toPdf(x, y); return [X, -Y]; });
        page.drawSvgPath(d, {
          x: 0, y: 0,
          color: p.fill ? hex(p.fill) : undefined, opacity: p.fill ? p.fo ?? 1 : undefined,
          borderColor: p.stroke ? hex(p.stroke) : undefined, borderWidth: p.stroke ? p.w ?? 1 : 0, borderOpacity: p.stroke ? p.o ?? 1 : undefined,
          borderDashArray: p.dash, borderLineCap: 1, ...(p.mul ? { blendMode: BlendMode.Multiply } : {}),
        });
      } else if (p.k === 'i') {
        let img = images.get(p.href);
        if (!img) { const raw = Uint8Array.from(atob(p.href.split(',')[1]), ch => ch.charCodeAt(0)); img = p.href.startsWith('data:image/png') ? await doc.embedPng(raw) : await doc.embedJpg(raw); images.set(p.href, img); }
        const [X, Y] = toPdf(p.x, p.y + p.h); // bottom-left corner as displayed
        page.drawImage(img, { x: X, y: Y, width: p.w, height: p.h, rotate: degrees(rot), opacity: p.o ?? 1 });
      } else {
        const f = p.bold ? bold : font, s = ansi(p.s);
        const w = f.widthOfTextAtSize(s, p.size) * (p.anchor || 0) / 2;
        const [X, Y] = toPdf(p.x, p.y);
        page.drawText(s, { x: X - w * Math.cos(rad), y: Y - w * Math.sin(rad), size: p.size, font: f, color: hex(p.color), rotate: degrees(rot) });
      }
    }
  }
  // sheet hyperlinks become real PDF link annotations, so they work in any viewer
  for (const l of state.links) {
    const page = pages[l.page], target = pages[l.target], info = state.pages[l.page]; if (!page || !target || !info) continue;
    const [x1, y1] = info.viewport.convertToPdfPoint(l.x, l.y), [x2, y2] = info.viewport.convertToPdfPoint(l.x + l.w, l.y + l.h);
    const annot = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)], Border: [0, 0, 0], Dest: [target.ref, 'Fit'] });
    page.node.addAnnot(doc.context.register(annot));
  }
  if (editable) {
    const data = JSON.stringify({ app: 'Bellbeam', version: 2, markups: state.markups, ...docMeta() });
    await doc.attach(new TextEncoder().encode(data), 'bellbeam.json', { mimeType: 'application/json', description: 'Bellbeam editable markups' });
    await doc.attach(state.baseBytes, 'bellbeam-original.pdf', { mimeType: 'application/pdf', description: 'Original document before markups' });
  }
  return doc.save();
}

export interface Row { id: string; subject: string; type: string; label: string; page: number; measurement: string; length: number; area: number; volume: number; count: number; author: string; date: string; status: string; color: string; unit: string }
export function markupRow(m: Markup): Row {
  const sc = scaleFor(m.page), ms = measure(m, sc);
  return {
    id: m.id, subject: m.subject, type: m.type.replace('m-', ''), label: [m.ref, (m.text || '').replace(/\n/g, ' '), m.photos?.length ? `[${m.photos.length} photo${m.photos.length > 1 ? 's' : ''}]` : '', m.comments?.length ? `[${m.comments.length} comment${m.comments.length > 1 ? 's' : ''}]` : ''].filter(Boolean).join(' '), page: m.page + 1,
    measurement: ms?.text || '', length: r2(ms?.length ?? ms?.perimeter ?? 0), area: r2(ms?.area ?? 0), volume: r2(ms?.volume ?? 0), count: ms?.count ?? 0,
    author: m.author, date: m.modified.slice(0, 10), status: m.status, color: m.style.stroke, unit: sc.unit,
  };
}
export function markupsCsv(): string {
  const cols = ['subject', 'type', 'label', 'page', 'measurement', 'length', 'area', 'volume', 'count', 'unit', 'status', 'author', 'date', 'id'] as const;
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return '\ufeff' + [cols.join(','), ...state.markups.map(markupRow).map(r => cols.map(c => q(r[c])).join(','))].join('\n');
}
export interface TakeoffRow { subject: string; items: number; count: number; length: number; area: number; volume: number; unit: string; basis: CostBasis; qty: number; qtyUnit: string; price: number; cost: number }
/** Takeoff totals grouped by subject, priced with the unit costs set for each subject. */
export function takeoff(): TakeoffRow[] {
  const g = new Map<string, TakeoffRow>();
  for (const r of state.markups.filter(m => m.type !== 'legend').map(markupRow)) {
    const k = r.subject + '|' + r.unit, t = g.get(k) || { subject: r.subject, items: 0, count: 0, length: 0, area: 0, volume: 0, unit: r.unit, basis: 'count' as CostBasis, qty: 0, qtyUnit: 'ea', price: 0, cost: 0 };
    t.items++; t.count += r.count; t.length += r.length; t.area += r.area; t.volume += r.volume; g.set(k, t);
  }
  return [...g.values()].map(t => {
    const uc = state.costs[t.subject], ft = t.unit === 'ft';
    const basis: CostBasis = uc?.basis || (t.volume ? 'volume' : t.area ? 'area' : t.length ? 'length' : 'count');
    const qty = basis === 'volume' ? (ft ? t.volume / 27 : t.volume) : basis === 'area' ? t.area : basis === 'length' ? t.length : t.count || t.items;
    const qtyUnit = basis === 'volume' ? (ft ? 'cy' : t.unit + '³') : basis === 'area' ? (ft ? 'sf' : t.unit + '²') : basis === 'length' ? (ft ? 'lf' : t.unit) : 'ea';
    const price = uc?.price || 0;
    return { ...t, length: r2(t.length), area: r2(t.area), volume: r2(t.volume), basis, qty: r2(qty), qtyUnit, price, cost: r2(qty * price) };
  }).sort((a, b) => a.subject.localeCompare(b.subject));
}
export function budgetSummary() {
  const estimate = r2(takeoff().reduce((t, r) => t + r.cost, 0));
  const sum = (st: string) => r2(state.changeOrders.filter(c => c.status === st).reduce((t, c) => t + c.amount, 0));
  const base = state.budget || estimate;
  return { estimate, budget: base, approved: sum('Approved'), pending: sum('Pending'), revised: r2(base + sum('Approved')), exposure: r2(base + sum('Approved') + sum('Pending')) };
}
export function estimateCsv(): string {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`, rows = takeoff(), b = budgetSummary();
  return '\ufeff' + [['Subject', 'Quantity', 'Unit', 'Unit cost', 'Extended'].join(','), ...rows.map(r => [q(r.subject), r.qty, r.qtyUnit, r.price, r.cost].join(',')), `"Estimate total",,,,${b.estimate}`, '',
    ['CO #', 'Title', 'Status', 'Amount'].join(','), ...state.changeOrders.map(c => [q(c.no), q(c.title), c.status, c.amount].join(',')), `"Budget",,,${b.budget}`, `"Approved changes",,,${b.approved}`, `"Revised budget",,,${b.revised}`, `"Pending exposure",,,${b.exposure}`].join('\n');
}
