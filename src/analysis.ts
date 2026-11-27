import type { Link, RefDoc } from './types';
import { state, metaChanged } from './store';

/* ---------- text ---------- */
export interface TextItem { str: string; x: number; y: number; w: number; h: number }
export async function textItems(i: number, ref?: RefDoc): Promise<TextItem[]> {
  const page = await (ref ? ref.pdf : state.pdf).getPage(i + 1), vp = (ref ? ref.pages : state.pages)[i].viewport, tc = await page.getTextContent();
  return (tc.items as any[]).filter(it => it.str?.trim()).map(it => {
    const [x1, y1] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
    const [x2, y2] = vp.convertToViewportPoint(it.transform[4] + it.width, it.transform[5] + (it.height || 8));
    return { str: it.str as string, x: Math.round(Math.min(x1, x2)), y: Math.round(Math.min(y1, y2)), w: Math.round(Math.abs(x2 - x1)), h: Math.round(Math.abs(y2 - y1)) };
  });
}

/* ---------- sheet index + automatic hyperlinks ---------- */
const SHEET = /^[A-Z]{1,3}[-. ]?\d{1,3}(?:[.-]\d{1,3})?[A-Z]?$/;
const SHEET_TOKEN = /[A-Z]{1,3}[-.]?\d{1,3}(?:[.-]\d{1,3})?[A-Z]?/g;
/** Sheet number per page: the largest sheet-number-shaped text, preferring the bottom-right (title block). */
export async function detectSheets(): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < state.pages.length; i++) {
    const pg = state.pages[i]; let best = '', score = 0;
    for (const it of await textItems(i)) {
      const s = it.str.trim(); if (!SHEET.test(s)) continue;
      const sc = it.h * (1 + (it.x / pg.w + it.y / pg.h) / 2);
      if (sc > score) { score = sc; best = s; }
    }
    out.push(best);
  }
  return out;
}
/** Find every reference to another sheet's number in the set and turn it into a link. */
export async function buildSheetLinks(): Promise<{ sheets: string[]; links: number }> {
  const sheets = await detectSheets();
  const byNum = new Map<string, number>(); sheets.forEach((s, i) => { if (s && !byNum.has(s)) byNum.set(s, i); });
  const links: Link[] = [];
  if (byNum.size > 1) for (let i = 0; i < state.pages.length; i++) for (const it of await textItems(i)) {
    for (const m of it.str.matchAll(SHEET_TOKEN)) {
      const target = byNum.get(m[0]); if (target == null || target === i) continue;
      const cw = it.w / Math.max(1, it.str.length);
      links.push({ page: i, x: it.x + cw * m.index! - 1, y: it.y - 1, w: cw * m[0].length + 2, h: it.h + 2, target, label: m[0] });
    }
  }
  state.sheets = sheets; state.links = links; metaChanged();
  return { sheets, links: links.length };
}

/* ---------- raster helpers ---------- */
interface Gray { w: number; h: number; d: Uint8Array; k: number }
async function renderGray(i: number, k: number, ref?: RefDoc): Promise<Gray> {
  const page = await (ref ? ref.pdf : state.pdf).getPage(i + 1), vp = page.getViewport({ scale: k });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const px = ctx.getImageData(0, 0, c.width, c.height).data, d = new Uint8Array(c.width * c.height);
  for (let j = 0, n = 0; j < px.length; j += 4, n++) d[n] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
  return { w: c.width, h: c.height, d, k };
}

/* ---------- visual search (find more of the same symbol) ---------- */
export interface Hit { page: number; x: number; y: number; w: number; h: number; score: number }
function rot90(t: Gray): Gray { const d = new Uint8Array(t.w * t.h); for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) d[x * t.h + (t.h - 1 - y)] = t.d[y * t.w + x]; return { w: t.h, h: t.w, d, k: t.k }; }
function crop(g: Gray, x: number, y: number, w: number, h: number): Gray {
  x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y)); w = Math.min(g.w - x, Math.round(w)); h = Math.min(g.h - y, Math.round(h));
  const d = new Uint8Array(w * h); for (let r = 0; r < h; r++) d.set(g.d.subarray((y + r) * g.w + x, (y + r) * g.w + x + w), r * w);
  return { w, h, d, k: g.k };
}
/** Normalised cross-correlation of template t against image g, using integral images to skip blank or mismatched windows. */
function match(g: Gray, t: Gray, thr: number): { x: number; y: number; s: number }[] {
  const W = g.w, H = g.h, tw = t.w, th = t.h, n = tw * th; if (tw > W || th > H || n < 9) return [];
  const I = new Float64Array((W + 1) * (H + 1)), I2 = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let r = 0, r2 = 0; for (let x = 0; x < W; x++) { const v = g.d[y * W + x]; r += v; r2 += v * v; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + r; I2[(y + 1) * (W + 1) + x + 1] = I2[y * (W + 1) + x + 1] + r2; } }
  let tm = 0; for (let j = 0; j < n; j++) tm += t.d[j]; tm /= n;
  const tz = new Float32Array(n); let tv = 0; for (let j = 0; j < n; j++) { tz[j] = t.d[j] - tm; tv += tz[j] * tz[j]; }
  if (tv < n * 4) return []; // template is essentially blank
  const out: { x: number; y: number; s: number }[] = [], S = W + 1;
  for (let y = 0; y <= H - th; y++) for (let x = 0; x <= W - tw; x++) {
    const a = y * S + x, b = (y + th) * S + x;
    const sum = I[b + tw] - I[b] - I[a + tw] + I[a], mean = sum / n;
    if (Math.abs(mean - tm) > 22) continue;
    const v = I2[b + tw] - I2[b] - I2[a + tw] + I2[a] - sum * mean;
    if (v < tv * 0.35 || v > tv * 2.8) continue;
    let dot = 0; for (let r = 0; r < th; r++) { const o = (y + r) * W + x, q = r * tw; for (let c = 0; c < tw; c++) dot += g.d[o + c] * tz[q + c]; }
    const s = dot / Math.sqrt(v * tv);
    if (s >= thr) out.push({ x, y, s });
  }
  return out;
}
/**
 * Find regions that look like the given one. Runs a coarse pass on a small render, then confirms each
 * candidate at higher resolution. Tries the four 90° rotations, since devices rotate with their wall.
 */
export async function findSimilar(page: number, region: [number, number, number, number], pages?: number[], threshold = 0.72, rotations = true): Promise<Hit[]> {
  const [rx, ry, rw, rh] = region, big = Math.max(rw, rh);
  const k1 = Math.min(2, Math.max(0.35, 13 / big)), k2 = Math.min(4, k1 * 2.5);
  const src1 = await renderGray(page, k1), src2 = await renderGray(page, k2);
  let t1 = [crop(src1, rx * k1, ry * k1, rw * k1, rh * k1)], t2 = [crop(src2, rx * k2, ry * k2, rw * k2, rh * k2)];
  if (rotations) for (let r = 0; r < 3; r++) { t1.push(rot90(t1[r])); t2.push(rot90(t2[r])); }
  const hits: Hit[] = [];
  for (const pg of pages ?? state.pages.map((_, i) => i)) {
    const g1 = pg === page ? src1 : await renderGray(pg, k1); let g2: Gray | null = pg === page ? src2 : null;
    const found: Hit[] = [];
    for (let r = 0; r < t1.length; r++) {
      const cands = match(g1, t1[r], threshold - 0.22).sort((a, b) => b.s - a.s).slice(0, 4000);
      if (!cands.length) continue;
      g2 ||= await renderGray(pg, k2);
      const T = t2[r], seen = new Set<string>();
      for (const c of cands) {
        const cx = Math.round(c.x / k1 * k2), cy = Math.round(c.y / k1 * k2), key = `${cx >> 2},${cy >> 2}`; if (seen.has(key)) continue; seen.add(key);
        const pad = Math.ceil(k2 / k1) + 1, x0 = Math.max(0, cx - pad), y0 = Math.max(0, cy - pad);
        const win = crop(g2, x0, y0, T.w + pad * 2, T.h + pad * 2);
        const best = match(win, T, threshold).sort((a, b) => b.s - a.s)[0];
        if (best) found.push({ page: pg, x: (x0 + best.x) / k2, y: (y0 + best.y) / k2, w: T.w / k2, h: T.h / k2, score: +best.s.toFixed(3) });
      }
    }
    found.sort((a, b) => b.score - a.score); // non-maximum suppression
    const keep: Hit[] = [];
    for (const f of found) if (!keep.some(q => Math.abs(q.x + q.w / 2 - f.x - f.w / 2) < big * 0.6 && Math.abs(q.y + q.h / 2 - f.y - f.h / 2) < big * 0.6)) keep.push(f);
    hits.push(...keep);
  }
  return hits;
}

/* ---------- revision compare ---------- */
export interface Change { page: number; x: number; y: number; w: number; h: number; added: number; removed: number }
/** Compare the open set against an older revision, page by page. Returns changed regions and a colour overlay per page (green = added, red = removed). */
export async function compareRevision(ref: RefDoc, pages?: number[]): Promise<{ changes: Change[]; overlays: Record<number, string>; skipped: number[] }> {
  const changes: Change[] = [], overlays: Record<number, string> = {}, skipped: number[] = [];
  for (const i of pages ?? state.pages.map((_, n) => n)) {
    const p = state.pages[i], q = ref.pages[i];
    if (!q || Math.abs(q.w - p.w) > 2 || Math.abs(q.h - p.h) > 2) { skipped.push(i + 1); continue; }
    const k = Math.min(1.5, 2200 / Math.max(p.w, p.h));
    const a = await renderGray(i, k), b = await renderGray(i, k, ref), W = Math.min(a.w, b.w), H = Math.min(a.h, b.h);
    const ink = (g: Gray, x: number, y: number) => g.d[y * g.w + x] < 170;
    const near = (g: Gray, x: number, y: number) => { for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && g.d[yy * g.w + xx] < 200) return true; } return false; };
    const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d')!, img = ctx.createImageData(W, H);
    const CELL = 14, gw = Math.ceil(W / CELL), gh = Math.ceil(H / CELL), add = new Uint16Array(gw * gh), rem = new Uint16Array(gw * gh);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const ia = ink(a, x, y), ib = ink(b, x, y); if (ia === ib) continue;
      const o = (y * W + x) * 4, cell = Math.floor(y / CELL) * gw + Math.floor(x / CELL);
      if (ia && !near(b, x, y)) { img.data[o] = 22; img.data[o + 1] = 163; img.data[o + 2] = 74; img.data[o + 3] = 230; add[cell]++; }
      else if (ib && !near(a, x, y)) { img.data[o] = 220; img.data[o + 1] = 38; img.data[o + 2] = 38; img.data[o + 3] = 230; rem[cell]++; }
    }
    const hot = (n: number) => add[n] + rem[n] >= 4, seen = new Uint8Array(gw * gh);
    let any = false;
    for (let n = 0; n < gw * gh; n++) {
      if (!hot(n) || seen[n]) continue;
      let x1 = gw, y1 = gh, x2 = 0, y2 = 0, A = 0, R = 0; const stack = [n]; seen[n] = 1;
      while (stack.length) {
        const m = stack.pop()!, cx = m % gw, cy = Math.floor(m / gw); x1 = Math.min(x1, cx); y1 = Math.min(y1, cy); x2 = Math.max(x2, cx); y2 = Math.max(y2, cy); A += add[m]; R += rem[m];
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const nx = cx + dx, ny = cy + dy, nn = ny * gw + nx; if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && !seen[nn] && hot(nn)) { seen[nn] = 1; stack.push(nn); } }
      }
      any = true;
      changes.push({ page: i, x: Math.max(0, x1 * CELL / k - 6), y: Math.max(0, y1 * CELL / k - 6), w: (x2 - x1 + 1) * CELL / k + 12, h: (y2 - y1 + 1) * CELL / k + 12, added: A, removed: R });
    }
    if (any) { ctx.putImageData(img, 0, 0); overlays[i] = c.toDataURL('image/png'); }
  }
  return { changes, overlays, skipped };
}
