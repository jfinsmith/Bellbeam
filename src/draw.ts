import type { Markup, Prim, Pt, Scale } from './types';
import { bbox, centroid, circlePath, cloudPath, dist, measure, polyPath, rectPath, r2, fmtLength, fmtArea, fmtVolume } from './geometry';
import { state } from './store';
import { symbolById, symbolPrims } from './symbols';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Rough Helvetica advance so label boxes match in SVG and in the flattened PDF. */
export const textWidth = (s: string, size: number, bold = false) => s.length * size * (bold ? 0.58 : 0.53);

function arrowHead(from: Pt, to: Pt, size: number): string {
  const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const p = (a: number): Pt => [to[0] - size * Math.cos(ang + a), to[1] - size * Math.sin(ang + a)];
  return polyPath([to, p(0.42), p(-0.42)], true);
}
function label(x: number, y: number, s: string, size: number, color: string): Prim[] {
  const w = textWidth(s, size, true) + size * 0.7, h = size * 1.45;
  return [
    { k: 'p', d: rectPath(x - w / 2, y - h / 2, w, h), fill: '#ffffff', fo: 0.92, stroke: color, w: 0.6 },
    { k: 't', x, y: y + size * 0.35, s, size, color, anchor: 1, bold: true },
  ];
}
function textBlock(x: number, y: number, text: string, size: number, color: string, boxed: string | null, fill?: string): { prims: Prim[]; w: number; h: number } {
  const lines = text.split('\n');
  const w = Math.max(...lines.map(s => textWidth(s, size))) + size * 0.8, h = lines.length * size * 1.25 + size * 0.5;
  const prims: Prim[] = [];
  if (boxed) prims.push({ k: 'p', d: rectPath(x, y, w, h), fill: fill || '#ffffff', fo: fill ? 0.35 : 0.95, stroke: boxed, w: 1 });
  lines.forEach((s, i) => prims.push({ k: 't', x: x + size * 0.4, y: y + size * 1.15 + i * size * 1.25, s, size, color }));
  return { prims, w, h };
}

/** A live legend of everything marked on the page: colour or symbol, subject, and its count or measured total. */
function legend(m: Markup, sc: Scale): { prims: Prim[]; w: number; h: number } {
  const fs = m.style.fontSize, row = fs * 1.7, [x, y] = m.pts[0];
  const g = new Map<string, { color: string; sym?: string; n: number; len: number; area: number; vol: number }>();
  for (const k of state.markups) {
    if (k.page !== m.page || k.type === 'legend' || k.type === 'text' || k.type === 'note' || k.type === 'callout' || k.type === 'stamp' || k.type === 'pen' || k.type === 'highlight') continue;
    const ms = measure(k, sc), e = g.get(k.subject) || { color: k.style.stroke, sym: k.symbolId, n: 0, len: 0, area: 0, vol: 0 };
    e.n++; e.len += ms?.length ?? 0; e.area += ms?.area ?? 0; e.vol += ms?.volume ?? 0; g.set(k.subject, e);
  }
  const rows = [...g.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([subject, e]) => ({ subject, e, qty: e.vol ? fmtVolume(e.vol, sc.unit).split(' (')[0] : e.area ? fmtArea(e.area, sc.unit) : e.len ? fmtLength(e.len, sc.unit) : `${e.n} ea` }));
  const title = m.text || 'LEGEND';
  const wName = Math.max(textWidth(title, fs, true), ...rows.map(r => textWidth(r.subject, fs))), wQty = Math.max(0, ...rows.map(r => textWidth(r.qty, fs, true)));
  const w = fs * 2.6 + wName + fs * 1.5 + wQty + fs * 0.8, h = row * (rows.length + 1) + fs * 0.9 + (rows.length ? 0 : row);
  const prims: Prim[] = [{ k: 'p', d: rectPath(x, y, w, h), fill: '#ffffff', fo: 0.96, stroke: '#111827', w: 1 }, { k: 't', x: x + fs * 0.7, y: y + fs * 1.35, s: title, size: fs, color: '#111827', bold: true },
    { k: 'p', d: `M${r2(x)} ${r2(y + row + fs * 0.2)}L${r2(x + w)} ${r2(y + row + fs * 0.2)}`, stroke: '#111827', w: 0.6 }];
  if (!rows.length) prims.push({ k: 't', x: x + fs * 0.7, y: y + row * 2, s: 'Nothing measured or counted on this page yet', size: fs * 0.85, color: '#6b7280' });
  rows.forEach((r, i) => {
    const cy = y + row * (i + 1.5) + fs * 0.45, sym = r.e.sym && symbolById(r.e.sym);
    if (sym) prims.push(...symbolPrims(sym, x + fs * 1.3, cy, fs * 1.4, 0, r.e.color));
    else prims.push({ k: 'p', d: rectPath(x + fs * 0.7, cy - fs * 0.5, fs * 1.2, fs), fill: r.e.color, fo: 0.85, stroke: r.e.color, w: 0.6 });
    prims.push({ k: 't', x: x + fs * 2.6, y: cy + fs * 0.35, s: r.subject, size: fs, color: '#111827' }, { k: 't', x: x + w - fs * 0.8, y: cy + fs * 0.35, s: r.qty, size: fs, color: '#111827', anchor: 2, bold: true });
  });
  return { prims, w, h };
}
export const legendSize = (m: Markup, sc: Scale) => { const l = legend(m, sc); return { w: l.w, h: l.h }; };

export function markupPrims(m: Markup, sc: Scale): Prim[] {
  const { stroke, fill, width: w, opacity: o, fontSize: fs } = m.style;
  const P = m.pts, a = P[0], b = P[P.length - 1];
  const base = { stroke, w, o };
  const fillP = fill ? { fill, fo: Math.min(o, 0.3) } : {};
  const ms = measure(m, sc);
  switch (m.type) {
    case 'pen': case 'polyline': return [{ k: 'p', d: polyPath(P), ...base }];
    case 'highlight': return [{ k: 'p', d: polyPath(P), stroke, w, o, mul: true }];
    case 'legend': return legend(m, sc).prims;
    case 'line': return [{ k: 'p', d: polyPath(P), ...base }];
    case 'arrow': return [{ k: 'p', d: polyPath(P), ...base }, { k: 'p', d: arrowHead(a, b, 6 + w * 3), fill: stroke, fo: o }];
    case 'rect': { const r = bbox(P); return [{ k: 'p', d: rectPath(r.x, r.y, r.w, r.h), ...base, ...fillP }]; }
    case 'ellipse': { const r = bbox(P); return [{ k: 'p', d: circlePath(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2), ...base, ...fillP }]; }
    case 'circle': return [{ k: 'p', d: circlePath(a[0], a[1], dist(a, b)), ...base, ...fillP }];
    case 'polygon': return [{ k: 'p', d: polyPath(P, true), ...base, ...fillP }];
    case 'cloud': {
      const r = bbox(P);
      const poly: Pt[] = P.length > 2 ? P : [[r.x, r.y], [r.x2, r.y], [r.x2, r.y2], [r.x, r.y2]];
      return [{ k: 'p', d: cloudPath(poly, Math.max(5, Math.min(12, Math.min(r.w, r.h) / 6))), ...base, ...fillP }];
    }
    case 'text': return textBlock(a[0], a[1], m.text || 'Text', fs, stroke, fill ? stroke : null, fill).prims;
    case 'callout': {
      const tb = textBlock(b[0], b[1], m.text || 'Callout', fs, stroke, stroke);
      const anchor: Pt = [a[0] < b[0] + tb.w / 2 ? b[0] : b[0] + tb.w, b[1] + tb.h / 2];
      return [{ k: 'p', d: polyPath([a, anchor]), ...base }, { k: 'p', d: arrowHead(anchor, a, 6 + w * 3), fill: stroke, fo: o }, ...tb.prims];
    }
    case 'note': {
      const [x, y] = a, s = 18;
      return [
        { k: 'p', d: polyPath([[x, y], [x + s, y], [x + s, y + s * 0.7], [x + s * 0.45, y + s * 0.7], [x + s * 0.2, y + s], [x + s * 0.2, y + s * 0.7], [x, y + s * 0.7]], true), fill: '#fde047', fo: 1, stroke: '#854d0e', w: 1 },
        { k: 'p', d: `M${x + 4} ${y + 4.5}L${x + s - 4} ${y + 4.5}M${x + 4} ${y + 8.5}L${x + s - 4} ${y + 8.5}`, stroke: '#854d0e', w: 0.9 },
      ];
    }
    case 'stamp': {
      if (m.image) { const wd = m.size || 120, ht = wd * (m.aspect || 0.5); return [{ k: 'i', x: a[0] - wd / 2, y: a[1] - ht / 2, w: wd, h: ht, href: m.image, o }]; }
      const size = m.size || 18, lines = (m.text || 'STAMP').toUpperCase().split('\n'), sub = m.sub || '', ss = size * 0.48;
      const tw = Math.max(...lines.map(l => textWidth(l, size, true)), sub ? textWidth(sub, ss) : 0) + size * 1.9;
      const h = size * 0.7 + lines.length * size * 1.2 + (sub ? ss * 1.5 : 0), top = a[1] - h / 2;
      const out: Prim[] = [
        { k: 'p', d: rectPath(a[0] - tw / 2, top, tw, h), stroke, w: size / 7, fill: '#ffffff', fo: 0.85 },
        { k: 'p', d: rectPath(a[0] - tw / 2 + size / 5, top + size / 5, tw - size / 2.5, h - size / 2.5), stroke, w: size / 22 },
      ];
      lines.forEach((l, i) => out.push({ k: 't', x: a[0], y: top + size * 0.35 + (i + 1) * size * 1.2 - size * 0.28, s: l, size, color: stroke, anchor: 1, bold: true }));
      if (sub) out.push({ k: 't', x: a[0], y: top + h - size * 0.35 - ss * 0.2, s: sub, size: ss, color: stroke, anchor: 1 });
      return out;
    }
    case 'symbol': {
      const sym = symbolById(m.symbolId || ''); const size = m.size || 24;
      const prims = sym ? symbolPrims(sym, a[0], a[1], size, m.rotation || 0, stroke, o) : [{ k: 'p', d: circlePath(a[0], a[1], size / 2), stroke, w: 1 } as Prim];
      if (m.text) prims.push({ k: 't', x: a[0], y: a[1] + size / 2 + fs * 1.05, s: m.text, size: fs * 0.85, color: stroke, anchor: 1 });
      return prims;
    }
    case 'count': return [{ k: 'p', d: circlePath(a[0], a[1], 6), fill: stroke, fo: 0.9, stroke: '#ffffff', w: 1.2 }, { k: 'p', d: `M${r2(a[0] - 3)} ${r2(a[1])}L${r2(a[0] - 0.8)} ${r2(a[1] + 2.4)}L${r2(a[0] + 3.2)} ${r2(a[1] - 2.4)}`, stroke: '#ffffff', w: 1.3 }];
    case 'm-length': {
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2, tk = 5;
      const tick = (p: Pt) => `M${r2(p[0] - tk * Math.cos(ang))} ${r2(p[1] - tk * Math.sin(ang))}L${r2(p[0] + tk * Math.cos(ang))} ${r2(p[1] + tk * Math.sin(ang))}`;
      return [{ k: 'p', d: polyPath(P) + tick(a) + tick(b), ...base }, ...label((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ms?.text || '', fs, stroke)];
    }
    case 'm-polylength': {
      let best = 0, mid: Pt = a;
      for (let i = 1; i < P.length; i++) { const d = dist(P[i - 1], P[i]); if (d > best) { best = d; mid = [(P[i - 1][0] + P[i][0]) / 2, (P[i - 1][1] + P[i][1]) / 2]; } }
      return [{ k: 'p', d: polyPath(P), ...base }, ...label(mid[0], mid[1], ms?.text || '', fs, stroke)];
    }
    case 'm-area': case 'm-volume': {
      const c = centroid(P);
      return [{ k: 'p', d: polyPath(P, true), ...base, fill: fill || stroke, fo: 0.22 }, ...(P.length > 2 ? label(c[0], c[1], ms?.text || '', fs, stroke) : [])];
    }
    case 'm-angle': {
      const prims: Prim[] = [{ k: 'p', d: polyPath(P), ...base }];
      if (P.length >= 3) prims.push(...label(P[1][0] + 14, P[1][1] - 14, ms?.text || '', fs, stroke));
      return prims;
    }
  }
  return [];
}

export function primsToSvg(prims: Prim[], hit = false): string {
  let s = '';
  for (const p of prims) {
    if (p.k === 'p') {
      s += `<path d="${p.d}" fill="${p.fill || 'none'}" fill-opacity="${p.fo ?? 1}" stroke="${p.stroke || 'none'}" stroke-width="${p.w ?? 1}" stroke-opacity="${p.o ?? 1}" stroke-linejoin="round" stroke-linecap="round"${p.mul ? ' style="mix-blend-mode:multiply"' : ''}${p.dash ? ` stroke-dasharray="${p.dash.join(' ')}"` : ''}/>`;
      if (hit) s += `<path d="${p.d}" fill="${p.fill ? 'transparent' : 'none'}" stroke="transparent" stroke-width="${Math.max(10, (p.w ?? 1) + 6)}" pointer-events="${p.fill ? 'all' : 'stroke'}"/>`;
    } else if (p.k === 'i') {
      s += `<image href="${p.href}" x="${r2(p.x)}" y="${r2(p.y)}" width="${r2(p.w)}" height="${r2(p.h)}" opacity="${p.o ?? 1}" preserveAspectRatio="none"${hit ? ' pointer-events="all"' : ''}/>`;
    } else {
      s += `<text x="${r2(p.x)}" y="${r2(p.y)}" font-size="${r2(p.size)}" fill="${p.color}" font-family="Helvetica, Arial, sans-serif"${p.bold ? ' font-weight="700"' : ''} text-anchor="${['start', 'middle', 'end'][p.anchor || 0]}"${hit ? ' pointer-events="all"' : ''}>${esc(p.s)}</text>`;
    }
  }
  return s;
}

/** Standalone SVG thumbnail for a symbol (tool chest grid). */
export function symbolSvg(id: string, color = 'currentColor', px = 34): string {
  const sym = symbolById(id); if (!sym) return '';
  return `<svg viewBox="-4 -4 108 108" width="${px}" height="${px}">${primsToSvg(symbolPrims(sym, 50, 50, 100, 0, color))}</svg>`;
}
