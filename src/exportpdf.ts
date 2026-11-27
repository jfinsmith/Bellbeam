import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import type { Markup } from './types';
import { state, scaleFor } from './store';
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
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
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
          borderDashArray: p.dash, borderLineCap: 1,
        });
      } else {
        const f = p.bold ? bold : font, s = ansi(p.s);
        const w = f.widthOfTextAtSize(s, p.size) * (p.anchor || 0) / 2;
        const [X, Y] = toPdf(p.x, p.y);
        page.drawText(s, { x: X - w * Math.cos(rad), y: Y - w * Math.sin(rad), size: p.size, font: f, color: hex(p.color), rotate: degrees(rot) });
      }
    }
  }
  if (editable) {
    const data = JSON.stringify({ app: 'Bellbeam', version: 1, markups: state.markups, scales: state.scales, docScale: state.docScale });
    await doc.attach(new TextEncoder().encode(data), 'bellbeam.json', { mimeType: 'application/json', description: 'Bellbeam editable markups' });
    await doc.attach(state.baseBytes, 'bellbeam-original.pdf', { mimeType: 'application/pdf', description: 'Original document before markups' });
  }
  return doc.save();
}

export interface Row { id: string; subject: string; type: string; label: string; page: number; measurement: string; length: number; area: number; volume: number; count: number; author: string; date: string; status: string; color: string; unit: string }
export function markupRow(m: Markup): Row {
  const sc = scaleFor(m.page), ms = measure(m, sc);
  return {
    id: m.id, subject: m.subject, type: m.type.replace('m-', ''), label: (m.text || '').replace(/\n/g, ' '), page: m.page + 1,
    measurement: ms?.text || '', length: r2(ms?.length ?? ms?.perimeter ?? 0), area: r2(ms?.area ?? 0), volume: r2(ms?.volume ?? 0), count: ms?.count ?? 0,
    author: m.author, date: m.modified.slice(0, 10), status: m.status, color: m.style.stroke, unit: sc.unit,
  };
}
export function markupsCsv(): string {
  const cols = ['subject', 'type', 'label', 'page', 'measurement', 'length', 'area', 'volume', 'count', 'unit', 'status', 'author', 'date', 'id'] as const;
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [cols.join(','), ...state.markups.map(markupRow).map(r => cols.map(c => q(r[c])).join(','))].join('\n');
}
/** Takeoff totals grouped by subject. */
export function takeoff() {
  const g = new Map<string, { subject: string; items: number; count: number; length: number; area: number; volume: number; unit: string }>();
  for (const r of state.markups.map(markupRow)) {
    const k = r.subject + '|' + r.unit, t = g.get(k) || { subject: r.subject, items: 0, count: 0, length: 0, area: 0, volume: 0, unit: r.unit };
    t.items++; t.count += r.count; t.length += r.length; t.area += r.area; t.volume += r.volume; g.set(k, t);
  }
  return [...g.values()].map(t => ({ ...t, length: r2(t.length), area: r2(t.area), volume: r2(t.volume) })).sort((a, b) => a.subject.localeCompare(b.subject));
}
