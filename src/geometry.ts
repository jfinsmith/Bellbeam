import type { Pt, Scale, Unit, Markup } from './types';

export const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const r2 = (n: number) => Math.round(n * 100) / 100;

export function pathLength(pts: Pt[], closed = false) {
  let t = 0;
  for (let i = 1; i < pts.length; i++) t += dist(pts[i - 1], pts[i]);
  if (closed && pts.length > 2) t += dist(pts[pts.length - 1], pts[0]);
  return t;
}
export function polyArea(pts: Pt[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}
export function centroid(pts: Pt[]): Pt {
  let x = 0, y = 0;
  for (const p of pts) { x += p[0]; y += p[1]; }
  return [x / pts.length, y / pts.length];
}
export function bbox(pts: Pt[]) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [x, y] of pts) { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, x2, y2 };
}
export function angleDeg(a: Pt, v: Pt, b: Pt) {
  const a1 = Math.atan2(a[1] - v[1], a[0] - v[0]), a2 = Math.atan2(b[1] - v[1], b[0] - v[0]);
  let d = Math.abs(a1 - a2) * 180 / Math.PI;
  if (d > 180) d = 360 - d;
  return d;
}
export function snap45(a: Pt, b: Pt): Pt {
  const ang = Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) / (Math.PI / 4)) * (Math.PI / 4);
  const d = dist(a, b);
  return [a[0] + Math.cos(ang) * d, a[1] + Math.sin(ang) * d];
}

/* ---------- path helpers (absolute M/L/C/Q/Z only, so paths can be transformed point by point) ---------- */
const K = 0.5522847498;
export function circlePath(cx: number, cy: number, r: number, ry = r) {
  const k = K * r, ky = K * ry;
  return `M${cx - r} ${cy}C${cx - r} ${cy - ky} ${cx - k} ${cy - ry} ${cx} ${cy - ry}C${cx + k} ${cy - ry} ${cx + r} ${cy - ky} ${cx + r} ${cy}` +
    `C${cx + r} ${cy + ky} ${cx + k} ${cy + ry} ${cx} ${cy + ry}C${cx - k} ${cy + ry} ${cx - r} ${cy + ky} ${cx - r} ${cy}Z`;
}
export function polyPath(pts: Pt[], closed = false) {
  if (!pts.length) return '';
  return 'M' + pts.map(p => `${r2(p[0])} ${r2(p[1])}`).join('L') + (closed ? 'Z' : '');
}
export function rectPath(x: number, y: number, w: number, h: number) {
  return polyPath([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true);
}
/** Circular arc from angle a0 to a1 (degrees, clockwise on screen) as cubic segments. */
export function arcPath(cx: number, cy: number, r: number, a0: number, a1: number, move = true) {
  const segs = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 90));
  const step = (a1 - a0) / segs * Math.PI / 180;
  const k = 4 / 3 * Math.tan(step / 4);
  let t = a0 * Math.PI / 180;
  let d = move ? `M${r2(cx + r * Math.cos(t))} ${r2(cy + r * Math.sin(t))}` : '';
  for (let i = 0; i < segs; i++) {
    const t2 = t + step;
    const x1 = cx + r * Math.cos(t), y1 = cy + r * Math.sin(t), x2 = cx + r * Math.cos(t2), y2 = cy + r * Math.sin(t2);
    d += `C${r2(x1 - k * r * Math.sin(t))} ${r2(y1 + k * r * Math.cos(t))} ${r2(x2 + k * r * Math.sin(t2))} ${r2(y2 - k * r * Math.cos(t2))} ${r2(x2)} ${r2(y2)}`;
    t = t2;
  }
  return d;
}
/** Revision-cloud outline around a closed polygon. */
export function cloudPath(pts: Pt[], bump = 9) {
  const a = polyArea(pts);
  let signed = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; signed += p[0] * q[1] - q[0] * p[1]; }
  const dir = signed >= 0 ? 1 : -1;
  if (a < 4) return polyPath(pts, true);
  let d = `M${r2(pts[0][0])} ${r2(pts[0][1])}`;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const len = dist(p, q); if (len < 0.5) continue;
    const n = Math.max(1, Math.round(len / (bump * 2)));
    const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
    const nx = uy * dir, ny = -ux * dir; // outward normal
    const s = len / n;
    for (let j = 0; j < n; j++) {
      const mx = p[0] + ux * s * (j + 0.5) + nx * s * 0.75, my = p[1] + uy * s * (j + 0.5) + ny * s * 0.75;
      d += `Q${r2(mx)} ${r2(my)} ${r2(p[0] + ux * s * (j + 1))} ${r2(p[1] + uy * s * (j + 1))}`;
    }
  }
  return d + 'Z';
}
/** Apply fn to every coordinate pair of an absolute M/L/C/Q/Z path. */
export function mapPath(d: string, fn: (x: number, y: number) => Pt) {
  return d.replace(/(-?\d*\.?\d+(?:e-?\d+)?)[\s,]+(-?\d*\.?\d+(?:e-?\d+)?)/g, (_, a, b) => {
    const [x, y] = fn(+a, +b);
    return `${r2(x)} ${r2(y)}`;
  });
}

/* ---------- scale + units ---------- */
export const DEFAULT_SCALE: Scale = { ppu: 72, unit: 'in', label: 'Not calibrated (paper inches)' };
const arch = ['1/16', '3/32', '1/8', '3/16', '1/4', '3/8', '1/2', '3/4', '1', '1 1/2', '3'];
const frac = (s: string) => s.split(' ').reduce((t, p) => t + (p.includes('/') ? +p.split('/')[0] / +p.split('/')[1] : +p), 0);
export const SCALE_PRESETS: Scale[] = [
  ...arch.map(a => ({ ppu: frac(a) * 72, unit: 'ft' as Unit, label: `${a}" = 1'-0"` })),
  ...[10, 20, 30, 40, 50, 60, 100].map(n => ({ ppu: 72 / n, unit: 'ft' as Unit, label: `1" = ${n}'` })),
  ...[10, 20, 50, 100, 200, 500, 1000].map(n => ({ ppu: 72 / 0.0254 / n, unit: 'm' as Unit, label: `1:${n}` })),
];
const UNIT_M: Record<Unit, number> = { ft: 0.3048, in: 0.0254, yd: 0.9144, m: 1, cm: 0.01, mm: 0.001 };

/** Parse "25'-6 1/2\"", "25ft", "7.5 m", "300mm", "12" → value + unit. */
export function parseDistance(input: string, fallback: Unit = 'ft'): { value: number; unit: Unit } | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  const num = (t: string) => { const v = frac(t.trim().replace(/-/g, ' ').replace(/\s+/g, ' ')); return isFinite(v) ? v : NaN; };
  const fi = s.match(/^([\d.]+)\s*(?:'|ft|feet|foot)\s*-?\s*(?:([\d.\s/]+?)\s*(?:"|in|inch|inches)?)?$/);
  if (fi) { const v = +fi[1] + (fi[2] ? num(fi[2]) / 12 : 0); return isFinite(v) && v > 0 ? { value: v, unit: 'ft' } : null; }
  const m = s.match(/^([\d.\s/]+?)\s*("|in|inch|inches|yd|yards?|m|meters?|metres?|cm|mm)?$/);
  if (!m) return null;
  const v = num(m[1]); if (!isFinite(v) || v <= 0) return null;
  const u = m[2];
  const unit: Unit = !u ? fallback : u === '"' || u.startsWith('in') ? 'in' : u.startsWith('y') ? 'yd' : u === 'cm' ? 'cm' : u === 'mm' ? 'mm' : 'm';
  return { value: v, unit };
}
export function convert(v: number, from: Unit, to: Unit) { return v * UNIT_M[from] / UNIT_M[to]; }

export function fmtLength(v: number, unit: Unit) {
  if (unit === 'ft') {
    let ft = Math.floor(v + 1e-9), inch = Math.round((v - ft) * 12 * 16) / 16;
    if (inch >= 12) { ft++; inch = 0; }
    const whole = Math.floor(inch), sx = Math.round((inch - whole) * 16);
    let f = '';
    if (sx) { let n = sx, dn = 16; while (n % 2 === 0) { n /= 2; dn /= 2; } f = ` ${n}/${dn}`; }
    return `${ft}'-${whole}${f}"`;
  }
  return `${r2(v)} ${unit === 'in' ? 'in' : unit}`;
}
export const fmtArea = (v: number, unit: Unit) => `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${unit === 'ft' ? 'sf' : unit + '²'}`;
export function fmtVolume(v: number, unit: Unit) {
  if (unit === 'ft') return `${r2(v / 27)} cy (${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} cf)`;
  return `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${unit}³`;
}

export interface Measure { length?: number; area?: number; perimeter?: number; volume?: number; angle?: number; count?: number; text: string }
export function measure(m: Markup, sc: Scale): Measure | null {
  const u = sc.unit, k = sc.ppu;
  switch (m.type) {
    case 'm-length': case 'm-polylength': { const l = pathLength(m.pts) / k; return { length: l, text: fmtLength(l, u) }; }
    case 'm-area': { const a = polyArea(m.pts) / (k * k), p = pathLength(m.pts, true) / k; return { area: a, perimeter: p, text: fmtArea(a, u) }; }
    case 'm-volume': {
      const a = polyArea(m.pts) / (k * k), v = a * (m.depth ?? 1);
      return { area: a, volume: v, perimeter: pathLength(m.pts, true) / k, text: fmtVolume(v, u) };
    }
    case 'm-angle': { if (m.pts.length < 3) return null; const g = angleDeg(m.pts[0], m.pts[1], m.pts[2]); return { angle: g, text: `${r2(g)}°` }; }
    case 'count': case 'symbol': return { count: 1, text: '1 ea' };
    // plain shapes still report their real-world size so any markup can feed a takeoff
    case 'line': case 'arrow': case 'polyline': { const l = pathLength(m.pts) / k; return { length: l, text: fmtLength(l, u) }; }
    case 'polygon': { const a = polyArea(m.pts) / (k * k); return { area: a, perimeter: pathLength(m.pts, true) / k, text: fmtArea(a, u) }; }
    case 'rect': case 'cloud': {
      const b = bbox(m.pts), a = b.w * b.h / (k * k);
      return { area: a, perimeter: 2 * (b.w + b.h) / k, text: fmtArea(a, u) };
    }
    case 'circle': { // pts = [centre, a point on the edge]
      if (m.pts.length < 2) return null; const r = dist(m.pts[0], m.pts[1]) / k;
      return { area: Math.PI * r * r, perimeter: 2 * Math.PI * r, text: fmtArea(Math.PI * r * r, u) };
    }
    case 'ellipse': { const b = bbox(m.pts), a = Math.PI * b.w * b.h / 4 / (k * k); return { area: a, text: fmtArea(a, u) }; }
  }
  return null;
}
