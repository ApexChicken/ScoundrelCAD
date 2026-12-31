/** Plane geometry on sketch curves. */
import { ORIGIN, type Ent, type SketchData, type V2 } from './types';
export const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: V2, k: number): V2 => [a[0] * k, a[1] * k];
export const dot = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: V2, b: V2) => a[0] * b[1] - a[1] * b[0];
export const len = (a: V2) => Math.hypot(a[0], a[1]);
export const dist = (a: V2, b: V2) => len(sub(a, b));
export const unit = (a: V2): V2 => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
export const perp = (a: V2): V2 => [-a[1], a[0]];
export const mid = (a: V2, b: V2): V2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const ang = (a: V2) => Math.atan2(a[1], a[0]);
export const polar = (c: V2, r: number, t: number): V2 => [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)];
export const TAU = Math.PI * 2;
export const wrap = (t: number) => ((t % TAU) + TAU) % TAU;
export const rot = (p: V2, c: V2, t: number): V2 => { const [x, y] = sub(p, c), s = Math.sin(t), k = Math.cos(t); return [c[0] + x * k - y * s, c[1] + x * s + y * k]; };
export const reflect = (p: V2, a: V2, b: V2): V2 => { const u = unit(sub(b, a)), d = sub(p, a), n = perp(u); return sub(p, mul(n, 2 * dot(d, n))); };

export const P = (s: SketchData, id: string): V2 => id === ORIGIN ? [0, 0] : s.pts[id];
export const ent = (s: SketchData, id: string) => s.ents.find(e => e.id === id);

/** start angle and counter-clockwise sweep of an arc */
export function arcSpan(s: SketchData, e: Ent): [number, number] {
  const c = P(s, e.p[0]), a = ang(sub(P(s, e.p[1]), c)), b = ang(sub(P(s, e.p[2]), c));
  return [a, wrap(b - a) || TAU];
}
/** Natural-looking interpolating spline (Catmull-Rom); the kernel receives the same Bezier pieces, so screen and solid agree. */
export function splineBeziers(q: V2[]): V2[][] {
  const closed = q.length > 3 && dist(q[0], q[q.length - 1]) < 1e-9;
  const n = q.length, at = (i: number) => closed ? q[(i + n - 1) % (n - 1)] : q[Math.max(0, Math.min(n - 1, i))];
  const out: V2[][] = [];
  const tan = (i: number): V2 => {
    const a = at(i - 1), b = q[i], c = at(i + 1), d0 = dist(a, b), d1 = dist(b, c);
    if (d0 < 1e-12) return mul(sub(c, b), 1); if (d1 < 1e-12) return mul(sub(b, a), 1);
    // direction weighted by neighbouring chord lengths
    const u = sub(b, a), v = sub(c, b); return unit(add(mul(u, d1 / d0), mul(v, d0 / d1)));
  };
  for (let i = 0; i < n - 1; i++) {
    const a = q[i], b = q[i + 1], h = dist(a, b) / 3;
    const ta = unit(tan(i)), tb = unit(tan(i + 1));
    out.push([a, add(a, mul(ta, h)), sub(b, mul(tb, h)), b]);
  }
  return out;
}
const bez = (b: V2[], t: number): V2 => { const u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return [0, 1].map(i => b.reduce((s, p, j) => s + p[i] * k[j], 0)) as V2; };

// ---------- conics: a rational quadratic from p[0] to p[1], pulled toward p[2] ----------
export const conicWeight = (rho: number) => rho / (1 - rho);
export function conicAt(p: V2[], rho: number, t: number): V2 { const u = 1 - t, b = 2 * u * t * conicWeight(rho), d = u * u + b + t * t; return add(mul(p[0], u * u / d), add(mul(p[2], b / d), mul(p[1], t * t / d))); }
/** Shares of the start, corner and end that make up a point. */
const shares = (p: V2[], q: V2) => { const A = cross(sub(p[2], p[0]), sub(p[1], p[0])), c = cross(sub(p[2], p[0]), sub(q, p[0])) / A, b = cross(sub(q, p[0]), sub(p[1], p[0])) / A; return [1 - b - c, b, c]; };
export const conicParam = (p: V2[], q: V2) => { const [a, , c] = shares(p, q), x = Math.sqrt(Math.max(0, c)), y = Math.sqrt(Math.max(0, a)); return x / ((x + y) || 1); };
/** The rho that takes the curve through a point; null when no rho does. */
export function conicRho(p: V2[], q: V2): number | null { const [a, b, c] = shares(p, q); if (!(a > 1e-9 && b > 1e-9 && c > 1e-9)) return null; const w = b / (2 * Math.sqrt(a * c)); return Math.max(.02, Math.min(.98, w / (1 + w))); }
/** The part of a conic between two parameters, which is a conic too. */
export function conicPart(p: V2[], rho: number, t0: number, t1: number): { p: V2[]; rho: number } {
  const w = conicWeight(rho), blend = (a: number, b: number) => { const k = [(1 - a) * (1 - b), ((1 - a) * b + a * (1 - b)) * w, a * b], d = k[0] + k[1] + k[2]; return { at: mul(add(mul(p[0], k[0]), add(mul(p[2], k[1]), mul(p[1], k[2]))), 1 / d), d }; };
  const a = blend(t0, t0), m = blend(t0, t1), b = blend(t1, t1), v = m.d / Math.sqrt(a.d * b.d); return { p: [a.at, b.at, m.at], rho: v / (1 + v) };
}

/** Points along a curve, dense enough to draw. */
export function polyline(s: SketchData, e: Ent, tol = 0.02): V2[] {
  const p = e.p.map(i => P(s, i));
  const steps = (r: number, span: number) => Math.max(8, Math.min(256, Math.ceil(span / Math.acos(Math.max(-1, Math.min(.999, 1 - tol / Math.max(r, tol)))) / 2 + 24 * span / TAU)));
  switch (e.type) {
    case 'line': return [p[0], p[1]];
    case 'point': return [p[0]];
    case 'circle': { const n = steps(e.r!, TAU); return Array.from({ length: n + 1 }, (_, i) => polar(p[0], e.r!, i / n * TAU)); }
    case 'arc': { const [a, w] = arcSpan(s, e), n = steps(e.r!, w); return Array.from({ length: n + 1 }, (_, i) => polar(p[0], e.r!, a + i / n * w)); }
    case 'ellipse': {
      const u = sub(p[1], p[0]), v = mul(unit(perp(u)), e.r!), n = steps(len(u), TAU);
      return Array.from({ length: n + 1 }, (_, i) => { const t = i / n * TAU; return add(p[0], add(mul(u, Math.cos(t)), mul(v, Math.sin(t)))); });
    }
    case 'conic': { const n = steps(dist(p[0], p[1]) + dist(p[0], p[2]) + dist(p[1], p[2]), TAU); return Array.from({ length: n + 1 }, (_, i) => conicAt(p, e.r!, i / n)); }
    case 'spline': { const out: V2[] = [p[0]]; for (const b of splineBeziers(p)) for (let i = 1; i <= 16; i++) out.push(bez(b, i / 16)); return out; }
  }
}
export function closest(s: SketchData, e: Ent, q: V2): { d: number; at: V2 } {
  const seg = (a: V2, b: V2): V2 => { const u = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(q, a), u) / (dot(u, u) || 1))); return add(a, mul(u, t)); };
  let at: V2;
  if (e.type === 'line') at = seg(P(s, e.p[0]), P(s, e.p[1]));
  else if (e.type === 'point') at = P(s, e.p[0]);
  else if (e.type === 'circle' || e.type === 'arc') {
    const c = P(s, e.p[0]), t = ang(sub(q, c)); at = polar(c, e.r!, t);
    if (e.type === 'arc') { const [a, w] = arcSpan(s, e); if (wrap(t - a) > w) { const A = P(s, e.p[1]), B = P(s, e.p[2]); at = dist(q, A) < dist(q, B) ? A : B; } }
  } else {
    const l = polyline(s, e); at = l[0]; let best = Infinity;
    for (let i = 0; i + 1 < l.length; i++) { const c = seg(l[i], l[i + 1]), d = dist(c, q); if (d < best) { best = d; at = c; } }
  }
  return { d: dist(at, q), at };
}

type Prim = { t: 'l'; a: V2; b: V2 } | { t: 'c'; c: V2; r: number; a0: number; w: number };
function prims(s: SketchData, e: Ent): Prim[] {
  if (e.type === 'line') return [{ t: 'l', a: P(s, e.p[0]), b: P(s, e.p[1]) }];
  if (e.type === 'circle') return [{ t: 'c', c: P(s, e.p[0]), r: e.r!, a0: 0, w: TAU }];
  if (e.type === 'arc') { const [a0, w] = arcSpan(s, e); return [{ t: 'c', c: P(s, e.p[0]), r: e.r!, a0, w }]; }
  if (e.type === 'point') return [];
  const l = polyline(s, e); return l.slice(1).map((b, i) => ({ t: 'l', a: l[i], b }));
}
const EPS = 1e-7;
const onSeg = (p: Prim, q: V2) => {
  if (p.t === 'l') { const u = sub(p.b, p.a), t = dot(sub(q, p.a), u) / dot(u, u), e = EPS / len(u); return t > -e && t < 1 + e; }
  return p.w >= TAU || (() => { const d = wrap(ang(sub(q, p.c)) - p.a0); return d < p.w + 1e-7 || d > TAU - 1e-7; })();
};
function hit(p: Prim, q: Prim): V2[] {
  if (p.t === 'l' && q.t === 'l') {
    const u = sub(p.b, p.a), v = sub(q.b, q.a), d = cross(u, v);
    if (Math.abs(d) < 1e-12 * len(u) * len(v)) return [];
    return [add(p.a, mul(u, cross(sub(q.a, p.a), v) / d))];
  }
  if (p.t === 'c' && q.t === 'c') {
    const d = dist(p.c, q.c); if (d < 1e-12 || d > p.r + q.r + EPS || d < Math.abs(p.r - q.r) - EPS) return [];
    const a = (p.r ** 2 - q.r ** 2 + d * d) / (2 * d), h2 = p.r ** 2 - a * a, u = unit(sub(q.c, p.c)), m = add(p.c, mul(u, a));
    if (h2 < 1e-10) return [m];
    const n = mul(perp(u), Math.sqrt(h2)); return [add(m, n), sub(m, n)];
  }
  const L = (p.t === 'l' ? p : q) as Extract<Prim, { t: 'l' }>, C = (p.t === 'c' ? p : q) as Extract<Prim, { t: 'c' }>;
  const u = unit(sub(L.b, L.a)), k = dot(sub(C.c, L.a), u), m = add(L.a, mul(u, k)), d = dist(m, C.c);
  if (d > C.r + EPS) return [];
  const h = Math.sqrt(Math.max(0, C.r ** 2 - d * d)); return h < 1e-5 ? [m] : [add(m, mul(u, h)), sub(m, mul(u, h))];
}
/** Where two curves meet. `extend` treats the first curve as unbounded. */
export function intersect(s: SketchData, a: Ent, b: Ent, extend = false): V2[] {
  const out: V2[] = [];
  for (const p of prims(s, a)) for (const q of prims(s, b)) for (const h of hit(p, q))
    if ((extend || onSeg(p, h)) && onSeg(q, h) && !out.some(o => dist(o, h) < 1e-6)) out.push(h);
  return out;
}
export function circleThrough(a: V2, b: V2, c: V2): { c: V2; r: number } | null {
  const d = 2 * cross(sub(b, a), sub(c, a)); if (Math.abs(d) < 1e-9 * Math.max(1, dist(a, b) * dist(a, c))) return null;
  const B = sub(b, a), C = sub(c, a), b2 = dot(B, B), c2 = dot(C, C);
  const o: V2 = [(C[1] * b2 - B[1] * c2) / d, (B[0] * c2 - C[0] * b2) / d];
  return { c: add(a, o), r: len(o) };
}
