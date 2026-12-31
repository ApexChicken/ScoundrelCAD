/** Arrows in the view for the sizes of the feature being edited: pull one and the number in the panel follows. */
import { boxOf } from '../core/place';
import { STD, toWorld, v3 } from '../core/space';
import { evalExpr, fmtLen, isFormula } from '../core/units';
import { P } from '../core/geom';
import type { AxisRef, EvalResult, Feature, Frame, PlaneRef, TopoRef, V2, V3 } from '../core/types';
import type { App } from './app';
import { roundStep } from './mover';
import { C } from './viewport';

/** o is where the size is measured from, d which way it grows. gain is how much the size changes per mm of arrow. */
interface Pull { key: string; o: V3; d: V3; v: number; gain: number; /** the field that turns the direction round when pulled past zero */ flip?: string; /** can be negative */ signed?: boolean }
export class Puller {
  private now: { p: Pull; from: V2; v: number; flipped: boolean; on: boolean } | null = null; private over: string | null = null;
  private mids = new WeakMap<EvalResult, Map<string, V3 | null>>();
  constructor(private app: App) {}
  private get list(): Pull[] {
    const a = this.app, m = a.mode; if (m.k !== 'feature') return []; const d = m.draft as any as Feature, res = a.result, before = a.pre ?? res; if (!before || !res) return []; const out: Pull[] = [];
    const add = (key: string, o: V3 | undefined | null, dir: V3 | undefined | null, more: Partial<Pull> = {}) => { const t = (d as any)[key]; if (!o || !dir || typeof t !== 'string' || isFormula(t)) return; const v = evalExpr(t, 'length', a.doc.unit, a.vars); if (v !== null && (v >= 0 || more.signed)) out.push({ key, o, d: dir, v, gain: 1, ...more }); };
    const face = (r: TopoRef) => before.bodies.flatMap(b => b.faces).filter(f => f.name === r.name).sort((x, y) => v3.dist(x.at, r.at) - v3.dist(y.at, r.at))[0], edge = (r: TopoRef) => { for (const b of before.bodies) { const e = b.edges.filter(e => e.name === r.name).sort((x, y) => v3.dist(x.at, r.at) - v3.dist(y.at, r.at))[0]; if (e) return { e, b }; } return null; };
    const frame = (r: PlaneRef): { o: V3; n: V3 } | undefined => { if (r.kind === 'plane') { const f: Frame | undefined = STD[r.id] ?? before.planes.find(p => p.id === r.id)?.frame; return f && { o: f.o, n: f.n }; } const f = face(r); return f?.frame && { o: f.at, n: f.frame.n }; };
    const sketch = (id: string) => (before.sketches.find(s => s.id === id) ?? res.sketches.find(s => s.id === id)), middle = (ids: string[], src: EvalResult) => { const memo = this.mids.get(src) ?? new Map<string, V3 | null>(), key = ids.join(); this.mids.set(src, memo); if (memo.has(key)) return memo.get(key)!; const b = boxOf(src.bodies.filter(b => !ids.length || ids.includes(b.id))); const c = b && v3.mul(v3.add(b.lo, b.hi), .5); memo.set(key, c); return c; };
    const way = (r: AxisRef | null): V3 | undefined => { if (!r) return; if (r.kind === 'axis') return r.id === 'x' ? [1, 0, 0] : r.id === 'y' ? [0, 1, 0] : [0, 0, 1]; if (r.kind === 'sketchline') { const s = sketch(r.sketch), f = a.doc.features.find(f => f.id === r.sketch), e = f?.type === 'sketch' ? f.data.ents.find(e => e.id === r.ent) : undefined; return s && f?.type === 'sketch' && e ? v3.unit(v3.sub(toWorld(s.frame, P(f.data, e.p[1])), toWorld(s.frame, P(f.data, e.p[0])))) : undefined; } if (r.kind === 'edge') { const e = edge(r)?.e; return e?.kind === 'line' ? v3.unit(v3.sub(e.b, e.a)) : e?.n; } const f = face(r); return f?.axis?.d ?? f?.frame?.n; };
    switch (d.type) {
      case 'extrude': {
        const r = d.profiles[0]; if (!r || (d.end !== 'blind' && d.end !== 'symmetric' && !d.second)) break; const f = r.face ? frame(r.face) : undefined, s = r.face ? undefined : sketch(r.sketch), g = r.ents ? s?.regions.find(g => g.ents.join() === r.ents!.join()) : s?.regions[0], o = f?.o ?? (s && g && toWorld(s.frame, g.at)), n = f?.n ?? s?.frame.n; if (!n) break; const k = v3.mul(n, d.flip ? -1 : 1);
        if (d.end === 'blind') add('depth', o, k, { flip: 'flip' }); if (d.end === 'symmetric') add('depth', o, k, { gain: 2 }); else if (d.second && d.end !== 'all') add('depth2', o, v3.mul(k, -1)); break;
      }
      case 'plane': if ((!d.how || d.how === 'offset') && d.base) { const f = frame(d.base); const c = middle([], before), o = f && c && d.base.kind === 'plane' ? v3.sub(c, v3.mul(f.n, v3.dot(v3.sub(c, f.o), f.n))) : f?.o; if (f) add('dist', o, v3.mul(f.n, d.flip ? -1 : 1), { flip: 'flip' }); } break;
      case 'linear': { const c = d.what === 'part' ? middle(d.parts ?? [], before) : middle([], before), one = way(d.dir), two = d.second ? way(d.dir2) : undefined; if (one) add('dist', c, v3.mul(one, d.flip ? -1 : 1), { flip: 'flip' }); if (two) add('dist2', c, v3.mul(two, d.flip2 ? -1 : 1), { flip: 'flip2' }); break; }
      case 'move': if (d.how === 'shift' && d.parts.length) { const c = middle(d.parts, before), n = (t: string) => evalExpr(t, 'length', a.doc.unit, a.vars) ?? 0, at: V3 = [n(d.dx), n(d.dy), n(d.dz)]; if (c) (['dx', 'dy', 'dz'] as const).forEach((k, i) => { const e: V3 = [0, 0, 0]; e[i] = 1; add(k, v3.add(c, at.map((x, j) => j === i ? 0 : x) as V3), e, { signed: true }); }); } break;
      case 'fillet': case 'chamfer': { const r = d.edges[0], h = r?.kind === 'edge' ? edge(r) : null; if (!h) break; const c = middle([h.b.id], before)!, t = v3.unit(v3.sub(h.e.b, h.e.a)), w = v3.sub(h.e.at, c), out = h.e.kind === 'line' ? v3.sub(w, v3.mul(t, v3.dot(w, t))) : w; if (v3.len(out) > 1e-6) add(d.type === 'fillet' ? 'radius' : 'dist', h.e.at, v3.unit(out)); break; }
      case 'shell': { const f = d.faces[0] && face(d.faces[0]); if (f?.frame) { const e = before.bodies.flatMap(b => b.edges).find(e => e.name.split('|').includes(f.name) && v3.dist(e.at, f.at) > 1e-6), w = e && v3.sub(f.at, e.at); add('thick', e?.at, w && v3.unit(w)); } break; }
    }
    return out;
  }
  private flat(a: V3): V2 { const vp = this.app.vp; return [v3.dot(a, vp.right.toArray() as V3) / vp.scale, -v3.dot(a, vp.up.toArray() as V3) / vp.scale]; }
  private arrow(p: Pull): { from: V2; tip: V2; end: V2 } | null { const vp = this.app.vp, f = this.flat(p.d), l = Math.hypot(...f); if (l * vp.scale < .2) return null; const from = vp.project(p.o), u: V2 = [f[0] / l, f[1] / l]; let k = p.v / p.gain * l;
    // an arrow that would end up outside the view waits at its edge
    if (from[0] > 0 && from[1] > 0 && from[0] < vp.w && from[1] < vp.h) { const room = Math.min(...[0, 1].map(i => Math.abs(u[i]) < 1e-6 ? Infinity : ((u[i] > 0 ? [vp.w, vp.h][i] : 0) - from[i]) / u[i])) - 72; if (k > room) k = Math.max(0, room); }
    const tip: V2 = [from[0] + u[0] * k, from[1] + u[1] * k]; return { from, tip, end: [tip[0] + u[0] * 46, tip[1] + u[1] * 46] }; }
  private find(x: number, y: number): Pull | null { let best: Pull | null = null, bd = 10; for (const p of this.list) { const a = this.arrow(p); if (!a) continue; const dx = a.end[0] - a.tip[0], dy = a.end[1] - a.tip[1], t = Math.max(0, Math.min(1.2, ((x - a.tip[0]) * dx + (y - a.tip[1]) * dy) / (dx * dx + dy * dy))), d = Math.hypot(a.tip[0] + dx * t - x, a.tip[1] + dy * t - y); if (d < bd) { bd = d; best = p; } } return best; }
  hover(x: number, y: number) { const k = this.find(x, y)?.key ?? null; if (k !== this.over) { this.over = k; this.app.vp.invalidate(); } return !!k; }
  press(x: number, y: number) { const p = this.find(x, y); this.now = p && { p, from: [x, y], v: p.v, flipped: false, on: false }; return !!p; }
  move(x: number, y: number, free: boolean) {
    const n = this.now, a = this.app; if (!n) return false; const { p } = n, f = this.flat(p.d), dx = x - n.from[0], dy = y - n.from[1]; if (!n.on && Math.hypot(dx, dy) < 3) return true; n.on = true;
    const s = roundStep(a); let v = p.v + (dx * f[0] + dy * f[1]) / (f[0] ** 2 + f[1] ** 2) * p.gain; if (!free) v = Math.round(v / s) * s; if (!p.signed) { if (v < 0 && p.flip) n.flipped = true; else { n.flipped = false; } if (Math.abs(v) < s || (v < 0 && !p.flip)) v = s * (v < 0 && p.flip ? -1 : 1); }
    v ||= 0; if (v === n.v) return true; n.v = v; const m = a.mode; if (m.k !== 'feature') return true; const was = this.was ??= p.flip ? !!(m.draft as any)[p.flip] : false; a.edit({ [p.key]: fmtLen(p.signed ? v : Math.abs(v), a.doc.unit), ...(p.flip && { [p.flip]: n.flipped !== was }) } as any); return true;
  }
  /** which way it pointed when the pull began */ private was: boolean | undefined;
  release() { const n = this.now; this.now = null; this.was = undefined; if (n) this.app.vp.invalidate(); return !!n; }
  draw(g: CanvasRenderingContext2D) {
    g.lineCap = 'round'; g.lineJoin = 'round'; for (const p of this.list) {
      const a = this.arrow(p); if (!a) continue; const on = this.now?.p.key === p.key, w = on || this.over === p.key ? 1.3 : 1, l = Math.hypot(a.end[0] - a.tip[0], a.end[1] - a.tip[1]), x = (a.end[0] - a.tip[0]) / l, y = (a.end[1] - a.tip[1]) / l, q = a.end;
      g.strokeStyle = C.blue; g.lineWidth = 1.3; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(...a.from); g.lineTo(...a.tip); g.stroke(); g.setLineDash([]);
      for (const [c, o] of [[C.ground, 4], [C.blue, 0]] as const) { g.strokeStyle = g.fillStyle = c; g.lineWidth = 3 * w + o; g.beginPath(); g.moveTo(a.tip[0] + x * 9, a.tip[1] + y * 9); g.lineTo(...q); g.stroke(); g.lineWidth = o || 1; g.beginPath(); g.moveTo(q[0] + x * 12 * w, q[1] + y * 12 * w); g.lineTo(q[0] - y * 6 * w, q[1] + x * 6 * w); g.lineTo(q[0] + y * 6 * w, q[1] - x * 6 * w); g.closePath(); g.fill(); g.stroke(); }
      if (on && this.now!.on) { const t = fmtLen(p.v, this.app.doc.unit, true); g.font = '500 14px "Barlow Semi Condensed", sans-serif'; const W = g.measureText(t).width + 14, X = q[0] + x * 34, Y = q[1] + y * 28; g.fillStyle = C.tip; g.beginPath(); g.roundRect(X - W / 2, Y - 11, W, 22, 3); g.fill(); g.fillStyle = C.tipText; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, X, Y + 1); }
    }
  }
}
