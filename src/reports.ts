/** Markup summary report: a printable PDF listing markups (punch lists, RFI logs, review comments) with a snapshot of each location. */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { Markup } from './types';
import { state } from './store';
import { pageImage } from './viewer';
import { bbox } from './geometry';
import { markupRow, takeoff } from './exportpdf';

const ansi = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff–—‘’“”•…]/g, '?');

export async function buildReport(markups: Markup[], title: string, onProgress?: (done: number, total: number) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), f = await doc.embedFont(StandardFonts.Helvetica), b = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 792, H = 612, L = 36, R = W - 36, ink = rgb(0.07, 0.09, 0.15), mute = rgb(0.42, 0.45, 0.5), line = rgb(0.8, 0.82, 0.86);
  const snaps = markups.length <= 150; // snapshots are slow on very long lists
  const cols = snaps ? [['#', 22], ['Location', 104], ['Sheet', 52], ['Subject', 92], ['Details', 196], ['Measure', 70], ['Status', 62], ['By', 62], ['Date', 60]] as const
    : [['#', 26], ['Sheet', 60], ['Subject', 120], ['Details', 270], ['Measure', 80], ['Status', 64], ['By', 50], ['Date', 50]] as const;
  let pg = doc.addPage([W, H]), y = 0, pageNo = 0;
  const wrap = (s: string, w: number, size = 8.5, font = f) => {
    const out: string[] = [];
    for (const para of s.split('\n').map(ansi)) { let ln = ''; for (const word of para.split(/\s+/)) { const t = ln ? ln + ' ' + word : word; if (font.widthOfTextAtSize(t, size) > w && ln) { out.push(ln); ln = word; } else ln = t; } if (ln) out.push(ln); }
    return out.length ? out : [''];
  };
  const header = () => {
    pageNo++;
    pg.drawRectangle({ x: 0, y: H - 30, width: W, height: 30, color: rgb(0.08, 0.19, 0.42) });
    pg.drawText(ansi(title).slice(0, 90), { x: L, y: H - 20, size: 12, font: b, color: rgb(1, 1, 1) });
    const right = `${ansi(state.fileName).slice(0, 50)}  ·  ${new Date().toLocaleDateString()}  ·  Page ${pageNo}`;
    pg.drawText(right, { x: R - f.widthOfTextAtSize(right, 8.5), y: H - 19, size: 8.5, font: f, color: rgb(0.85, 0.9, 1) });
    y = H - 46; let x = L;
    for (const [name, w] of cols) { pg.drawText(name, { x, y, size: 8, font: b, color: mute }); x += w; }
    y -= 6; pg.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 0.8, color: ink }); y -= 4;
  };
  header();
  const imgCache = new Map<number, { img: HTMLImageElement; k: number }>();
  const snapshot = async (m: Markup) => {
    let c = imgCache.get(m.page);
    if (!c) { const full = await pageImage(m.page, 3200); const img = new Image(); img.src = 'data:image/jpeg;base64,' + full.data; await img.decode(); c = { img, k: full.k }; imgCache.clear(); imgCache.set(m.page, c); }
    const p = state.pages[m.page], bb = bbox(m.pts), pad = Math.max(60, Math.max(bb.w, bb.h) * 0.6), ar = 96 / 62;
    let rw = bb.w + pad * 2, rh = bb.h + pad * 2; if (rw / rh > ar) rh = rw / ar; else rw = rh * ar;
    const rx = Math.max(0, Math.min(p.w - rw, bb.x + bb.w / 2 - rw / 2)), ry = Math.max(0, Math.min(p.h - rh, bb.y + bb.h / 2 - rh / 2));
    const cv = document.createElement('canvas'); cv.width = 288; cv.height = 186;
    const ctx = cv.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 288, 186);
    ctx.drawImage(c.img, rx * c.k, ry * c.k, rw * c.k, rh * c.k, 0, 0, 288, 186);
    return doc.embedJpg(Uint8Array.from(atob(cv.toDataURL('image/jpeg', 0.8).split(',')[1]), ch => ch.charCodeAt(0)));
  };
  const sorted = [...markups].sort((a, z) => a.page - z.page || a.subject.localeCompare(z.subject));
  for (const [n, m] of sorted.entries()) {
    onProgress?.(n, sorted.length);
    const r = markupRow(m), sheet = state.sheets[m.page] || `p${m.page + 1}`;
    const details = [m.ref, m.text, ...(m.comments || []).map(c => `${c.author}: ${c.text}`)].filter(Boolean).join('\n');
    const cells: Record<string, string> = { '#': String(n + 1), Sheet: sheet, Subject: m.subject, Details: details, Measure: r.measurement, Status: m.status, By: m.author, Date: r.date };
    const lines = Object.fromEntries(cols.filter(c => c[0] !== 'Location').map(([name, w]) => [name, wrap(cells[name] || '', w - 6)]));
    const rowH = Math.max(snaps ? 68 : 0, Math.max(...Object.values(lines).map(l => l.length)) * 10.5 + 8);
    if (y - rowH < 30) { pg = doc.addPage([W, H]); header(); }
    let x = L;
    for (const [name, w] of cols) {
      if (name === 'Location') { try { pg.drawImage(await snapshot(m), { x, y: y - 64, width: 96, height: 62 }); pg.drawRectangle({ x, y: y - 64, width: 96, height: 62, borderWidth: 0.5, borderColor: line }); } catch { /* snapshot is optional */ } }
      else lines[name].forEach((ln, i) => pg.drawText(ln, { x, y: y - 10 - i * 10.5, size: 8.5, font: name === 'Subject' || name === '#' ? b : f, color: ink }));
      x += w;
    }
    y -= rowH; pg.drawLine({ start: { x: L, y: y + 2 }, end: { x: R, y: y + 2 }, thickness: 0.4, color: line }); y -= 2;
  }
  // totals
  const ids = new Set(markups.map(m => m.id)), totals = takeoff().filter(t => markups.some(m => m.subject === t.subject)), all = ids.size === state.markups.length;
  if (totals.length) {
    if (y < 60 + totals.length * 12) { pg = doc.addPage([W, H]); header(); }
    y -= 14; pg.drawText(all ? 'Totals by subject' : 'Totals by subject (whole document)', { x: L, y, size: 10, font: b, color: ink }); y -= 14;
    for (const t of totals) { if (y < 30) { pg = doc.addPage([W, H]); header(); } pg.drawText(ansi(`${t.subject}`).slice(0, 60), { x: L, y, size: 8.5, font: f, color: ink }); pg.drawText(`${t.items} item(s)   ${t.qty.toLocaleString()} ${t.qtyUnit}${t.cost ? `   $${t.cost.toLocaleString()}` : ''}`, { x: L + 260, y, size: 8.5, font: f, color: ink }); y -= 12; }
  }
  onProgress?.(sorted.length, sorted.length);
  return doc.save();
}
