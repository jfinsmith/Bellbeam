import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { Markup } from './types';
import { state, updateMarkups, metaChanged } from './store';
import { pageImage } from './viewer';
import { bbox } from './geometry';

export const DOC_KINDS: Record<string, string> = { RFI: 'Request for Information', COR: 'Change Order Request', PUNCH: 'Punch List Item', FWO: 'Field Work Order', NCR: 'Non-Conformance Report' };
const ansi = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff–—‘’“”•…\n]/g, '?');
const b64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export interface DocInput { kind: string; title: string; body: string; markupId?: string; to?: string; from?: string; costImpact?: string; scheduleImpact?: string }
/** Build a one-page RFI / change request / punch item with a snapshot of the marked-up area, and number it. */
export async function createDocument(inp: DocInput): Promise<{ bytes: Uint8Array; number: string; fileName: string }> {
  const kind = DOC_KINDS[inp.kind] ? inp.kind : 'RFI';
  const n = (state.counters[kind] || 0) + 1, number = `${kind}-${String(n).padStart(3, '0')}`;
  const m: Markup | undefined = inp.markupId ? state.markups.find(x => x.id === inp.markupId) : undefined;
  const doc = await PDFDocument.create(), f = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let pg = doc.addPage([612, 792]), y = 742;
  const ink = rgb(0.07, 0.09, 0.15), mute = rgb(0.4, 0.44, 0.5), L = 54, R = 558;
  const wrap = (s: string, font = f, size = 10.5, w = R - L) => {
    const out: string[] = [];
    for (const para of ansi(s).split('\n')) { let line = ''; for (const word of para.split(/\s+/)) { const t = line ? line + ' ' + word : word; if (font.widthOfTextAtSize(t, size) > w && line) { out.push(line); line = word; } else line = t; } out.push(line); }
    return out;
  };
  const text = (s: string, font = f, size = 10.5, color = ink) => { for (const ln of wrap(s, font, size)) { if (y < 70) { pg = doc.addPage([612, 792]); y = 742; } pg.drawText(ln, { x: L, y, size, font, color }); y -= size * 1.4; } };
  pg.drawRectangle({ x: 0, y: 762, width: 612, height: 30, color: rgb(0.08, 0.19, 0.42) });
  pg.drawText(ansi(DOC_KINDS[kind].toUpperCase()), { x: L, y: 772, size: 12, font: bold, color: rgb(1, 1, 1) });
  pg.drawText(number, { x: R - bold.widthOfTextAtSize(number, 12), y: 772, size: 12, font: bold, color: rgb(1, 0.84, 0.4) });
  text(inp.title || number, bold, 15); y -= 4;
  const sheet = m ? (state.sheets[m.page] ? `${state.sheets[m.page]} (page ${m.page + 1})` : `Page ${m.page + 1}`) : '';
  const fields: [string, string][] = [['Project / file', state.fileName], ['Date', new Date().toLocaleDateString()], ['From', inp.from || state.author], ['To', inp.to || ''], ['Sheet', sheet], ['Cost impact', inp.costImpact || ''], ['Schedule impact', inp.scheduleImpact || '']];
  for (const [k, v] of fields) if (v) { pg.drawText(k, { x: L, y, size: 9, font: bold, color: mute }); pg.drawText(ansi(v).slice(0, 80), { x: L + 96, y, size: 10, font: f, color: ink }); y -= 15; }
  y -= 6; pg.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 0.7, color: mute }); y -= 18;
  text(inp.body || ''); y -= 8;
  const place = async (img: any, cap: string) => {
    const k = Math.min((R - L) / img.width, 250 / img.height, 1.5), w = img.width * k, h = img.height * k;
    if (y - h < 80) { pg = doc.addPage([612, 792]); y = 742; }
    pg.drawImage(img, { x: L, y: y - h, width: w, height: h }); pg.drawRectangle({ x: L, y: y - h, width: w, height: h, borderWidth: 0.7, borderColor: mute });
    y -= h + 12; pg.drawText(ansi(cap), { x: L, y, size: 8.5, font: f, color: mute }); y -= 18;
  };
  if (m && state.pdf) {
    const p = state.pages[m.page], bb = bbox(m.pts), pad = Math.max(90, Math.max(bb.w, bb.h) * 0.8);
    const rx = Math.max(0, bb.x - pad), ry = Math.max(0, bb.y - pad), rw = Math.min(p.w - rx, bb.w + pad * 2), rh = Math.min(p.h - ry, bb.h + pad * 2);
    const k = Math.min(4, 1100 / Math.max(rw, rh)), full = await pageImage(m.page, Math.min(7000, Math.max(p.w, p.h) * k));
    const c = document.createElement('canvas'); c.width = Math.round(rw * full.k); c.height = Math.round(rh * full.k);
    const im = new Image(); im.src = 'data:image/jpeg;base64,' + full.data; await im.decode(); c.getContext('2d')!.drawImage(im, -rx * full.k, -ry * full.k);
    await place(await doc.embedJpg(b64(c.toDataURL('image/jpeg', 0.85).split(',')[1])), `Location on ${sheet}`);
    for (const [i, ph] of (m.photos || []).slice(0, 3).entries()) await place(await doc.embedJpg(b64(ph.split(',')[1])), `Field photo ${i + 1}`);
  }
  if (y < 110) { pg = doc.addPage([612, 792]); y = 742; }
  y = Math.min(y, 150);
  for (const [i, s] of ['Submitted by', 'Response / approved by'].entries()) { const x = L + i * 262; pg.drawLine({ start: { x, y: 96 }, end: { x: x + 230, y: 96 }, thickness: 0.7, color: ink }); pg.drawText(s, { x, y: 84, size: 8.5, font: f, color: mute }); }
  state.counters[kind] = n;
  if (m) updateMarkups([m.id], x => { x.ref = number; if (!x.status) x.status = 'Open'; if (['Cloud', 'Rectangle', 'Callout', 'Symbol', 'Note', 'Text', 'Polygon', 'Ellipse'].includes(x.subject)) x.subject = kind === 'PUNCH' ? 'Punch' : kind; });
  metaChanged();
  return { bytes: await doc.save(), number, fileName: `${number} ${inp.title || ''}`.trim().replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) + '.pdf' };
}
