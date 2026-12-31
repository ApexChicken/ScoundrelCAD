/**
 * Sketch constraint solver.
 *
 * Every constraint is a set of residuals that must be zero. Newton steps take the smallest weighted
 * movement that satisfies the linearised system, so geometry changes no more than it has to.
 * Dragged points are expensive to move, so everything else follows them. The row space of the
 * Jacobian tells which points can still move (blue) and which are fully defined (black).
 */
import { DIMS, ORIGIN, type Con, type Ent, type SketchData, type V2 } from './types';

/** A value with its derivatives over the few variables one constraint touches. */
class D {
  constructor(public v: number, public g: Float64Array) {}
  private map(v: number, f: (i: number) => number) { const g = new Float64Array(this.g.length); for (let i = 0; i < g.length; i++) g[i] = f(i); return new D(v, g); }
  add(o: D) { return this.map(this.v + o.v, i => this.g[i] + o.g[i]); }
  sub(o: D) { return this.map(this.v - o.v, i => this.g[i] - o.g[i]); }
  mul(o: D) { return this.map(this.v * o.v, i => this.g[i] * o.v + this.v * o.g[i]); }
  div(o: D) { const q = this.v / o.v; return this.map(q, i => (this.g[i] - q * o.g[i]) / o.v); }
  s(k: number) { return this.map(this.v * k, i => this.g[i] * k); }
  c(k: number) { return new D(this.v + k, this.g); }
  sqrt() { const r = Math.sqrt(Math.max(this.v, 1e-24)); return this.map(r, i => this.g[i] / (2 * r)); }
}
type DV = { x: D; y: D };
const sub = (a: DV, b: DV): DV => ({ x: a.x.sub(b.x), y: a.y.sub(b.y) });
const dot = (a: DV, b: DV) => a.x.mul(b.x).add(a.y.mul(b.y));
const cross = (a: DV, b: DV) => a.x.mul(b.y).sub(a.y.mul(b.x));
const len = (a: DV) => dot(a, a).sqrt();

interface Row { idx: number[]; f: (x: Float64Array) => D; con: string }

export interface SolveOptions {
  /** points the pointer is holding, with where it wants them */ drag?: Record<string, V2>;
  dragR?: Record<string, number>;
}
export interface SolveResult { ok: boolean; data: SketchData }
export interface Analysis { dof: number; /** point ids and entity ids that cannot move */ fixed: Set<string>; rank: number; rows: number }

class System {
  x: Float64Array; w: Float64Array; free: boolean[] = [];
  vals: number[] = [];
  rep: Record<string, string> = {};
  pv: Record<string, number> = {};
  rv: Record<string, number> = {};
  rows: Row[] = [];
  ents = new Map<string, Ent>();

  constructor(public s: SketchData, opt: SolveOptions = {}) {
    for (const e of s.ents) this.ents.set(e.id, e);
    const find = (a: string): string => { let r = a; while (this.rep[r] !== undefined && this.rep[r] !== r) r = this.rep[r]; return (this.rep[a] = r); };
    const has = (p: string) => p === ORIGIN || s.pts[p] !== undefined;
    const drag = opt.drag ?? {};
    const join = (a: string, b: string) => {
      if (!has(a) || !has(b)) return;
      let ra = find(a), rb = find(b);
      if (ra === rb) return;
      if (rb === ORIGIN) [ra, rb] = [rb, ra];
      this.rep[rb] = ra;
    };
    // coincident points become one variable, which keeps the system small and never redundant
    for (const c of s.cons) {
      if (c.type === 'coincident') join(c.refs[0], c.refs[1]);
      if (c.type === 'concentric') { const a = this.ents.get(c.refs[0]), b = this.ents.get(c.refs[1]); if (a && b) join(a.p[0], b.p[0]); }
    }
    const pinned = new Set<string>([ORIGIN]); const pinnedR = new Set<string>();
    for (const c of s.cons) if (c.type === 'fix') {
      const e = this.ents.get(c.refs[0]);
      if (e) { e.p.forEach(p => pinned.add(find(p))); pinnedR.add(e.id); } else pinned.add(find(c.refs[0]));
    }
    const w: number[] = [];
    const push = (v: number, free: boolean, wt = 1) => { this.vals.push(v); this.free.push(free); w.push(free ? wt : 0); return this.vals.length - 1; };
    const dragged: Record<string, V2> = {};
    for (const p in drag) dragged[find(p)] = drag[p];
    const add = (p: string) => {
      const r = find(p);
      if (this.pv[r] === undefined) {
        const at = r === ORIGIN ? [0, 0] : pinned.has(r) ? s.pts[r] : dragged[r] ?? s.pts[r];
        const fr = !pinned.has(r), wt = dragged[r] ? 1e-5 : 1;
        this.pv[r] = push(at[0], fr, wt); push(at[1], fr, wt);
      }
      this.pv[p] = this.pv[r];
    };
    add(ORIGIN);
    for (const p in s.pts) add(p);
    for (const e of s.ents) if (e.r !== undefined) {
      const d = opt.dragR?.[e.id];
      this.rv[e.id] = push(d ?? e.r, !pinnedR.has(e.id), (d !== undefined ? 1e-5 : 1) * (e.type === 'conic' ? .05 / Math.max(1e-6, dist(s.pts[e.p[0]], s.pts[e.p[1]]) ** 2) : 1)); // rho is a ratio, so it gives way less than lengths do
    }
    this.x = Float64Array.from(this.vals); this.w = Float64Array.from(w);
    this.build();
  }

  private build() {
    for (const e of this.s.ents) if (e.type === 'arc') for (const q of [1, 2]) {
      this.row('arc:' + e.id, [e.p[0], e.p[q]], [e.id], (p, r) => [len(sub(p[1], p[0])).sub(r[0])]);
    }
    for (const c of this.s.cons) if (!c.driven) this.con(c);
  }

  /** Adds residuals over some points and radii. `f` is called twice during setup, then once per iteration. */
  private row(id: string, pts: string[], radii: string[], f: (p: DV[], r: D[]) => D[]) {
    const idx: number[] = [];
    const slot = (i: number) => { let k = idx.indexOf(i); if (k < 0) { k = idx.length; idx.push(i); } return k; };
    for (const p of pts) if (this.pv[p] === undefined) return;
    for (const r of radii) if (this.rv[r] === undefined) return;
    const ps = pts.map(p => [slot(this.pv[p]), slot(this.pv[p] + 1)]), rs = radii.map(r => slot(this.rv[r]));
    const run = (x: Float64Array) => {
      const vars = idx.map((vi, k) => { const g = new Float64Array(idx.length); if (this.free[vi]) g[k] = 1; return new D(x[vi], g); });
      return f(ps.map(([a, b]) => ({ x: vars[a], y: vars[b] })), rs.map(k => vars[k]));
    };
    const n = run(this.x).length;
    let lastX: Float64Array | null = null, stamp = -1, out: D[] = [];
    for (let j = 0; j < n; j++) this.rows.push({
      idx, con: id,
      f: x => { if (lastX !== x || stamp !== this.stamp) { out = run(x); lastX = x; stamp = this.stamp; } return out[j]; },
    });
  }
  stamp = 0;
  private P(p: string): V2 { const i = this.pv[p]; return [this.x[i], this.x[i + 1]]; }
  /** points of an entity that sit on the same variable as a point of another */
  private shared(a: Ent, b: Ent) {
    const ends = (e: Ent) => e.type === 'line' ? e.p : e.type === 'arc' ? [e.p[1], e.p[2]] : [];
    for (const p of ends(a)) for (const q of ends(b)) if (this.pv[p] === this.pv[q]) return p;
    // an endpoint that lies on the other curve is a tangent point too
    for (const c of this.s.cons) if (c.type === 'on') {
      if (c.refs[1] === b.id && ends(a).some(p => this.pv[p] === this.pv[c.refs[0]])) return c.refs[0];
      if (c.refs[1] === a.id && ends(b).some(p => this.pv[p] === this.pv[c.refs[0]])) return c.refs[0];
    }
    return null;
  }

  private con(c: Con) {
    const E = (i: number) => this.ents.get(c.refs[i]);
    const sgn = (v: number) => (v < 0 ? -1 : 1);
    const lineDist = (p: DV, a: DV, b: DV) => cross(sub(b, a), sub(p, a)).div(len(sub(b, a)));
    const { type: t, refs: R, id } = c;
    const ld0 = (p: string, l: Ent) => { const a = this.P(l.p[0]), b = this.P(l.p[1]), q = this.P(p); return (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]); };
    switch (t) {
      case 'on': {
        const e = E(1); if (!e) return;
        if (e.type === 'line') this.row(id, [R[0], ...e.p], [], p => [lineDist(p[0], p[1], p[2])]);
        else if (e.type === 'circle' || e.type === 'arc') { if (e.type === 'arc' && (this.pv[R[0]] === this.pv[e.p[1]] || this.pv[R[0]] === this.pv[e.p[2]])) return; this.row(id, [R[0], e.p[0]], [e.id], (p, r) => [len(sub(p[0], p[1])).sub(r[0])]); }
        else if (e.type === 'conic') { // with shares a, b, c of the three points: b² = 4w²ac
          const [A, B] = [this.P(e.p[0]), this.P(e.p[1])], L = Math.hypot(A[0] - B[0], A[1] - B[1]);
          this.row(id, [R[0], ...e.p], [e.id], (p, r) => { const u = sub(p[3], p[1]), v = sub(p[2], p[1]), q = sub(p[0], p[1]), A = cross(u, v), c = cross(u, q).div(A), b = cross(q, v).div(A), a = b.add(c).s(-1).c(1), k = r[0].s(-1).c(1), w = r[0].div(k); return [b.mul(b).sub(w.mul(w).mul(a).mul(c).s(4)).s(L)]; });
        }
        else if (e.type === 'ellipse') this.row(id, [R[0], ...e.p], [e.id], (p, r) => {
          const u = sub(p[2], p[1]), q = sub(p[0], p[1]), a = len(u);
          const s = dot(q, u).div(a).div(a), t = cross(u, q).div(a).div(r[0]);
          return [s.mul(s).add(t.mul(t)).sqrt().c(-1).mul(r[0])];
        });
        return;
      }
      case 'midpoint': {
        const e = E(1); if (!e) return;
        const [a, b] = e.type === 'arc' ? [e.p[1], e.p[2]] : e.p;
        if (e.type === 'arc') this.row(id, [R[0], a, b, e.p[0]], [e.id], (p, r) => [len(sub(p[0], p[3])).sub(r[0]), dot(sub(p[0], p[1]), sub(p[0], p[1])).sub(dot(sub(p[0], p[2]), sub(p[0], p[2]))).div(len(sub(p[1], p[2])))]);
        else this.row(id, [R[0], a, b], [], p => [p[0].x.s(2).sub(p[1].x).sub(p[2].x), p[0].y.s(2).sub(p[1].y).sub(p[2].y)]);
        return;
      }
      case 'horizontal': case 'vertical': {
        const e = E(0); const [a, b] = e ? e.p : R; const k = t === 'horizontal' ? 'y' : 'x';
        this.row(id, [a, b], [], p => [p[0][k].sub(p[1][k])]);
        return;
      }
      case 'parallel': case 'perpendicular': {
        const a = E(0), b = E(1); if (!a || !b) return;
        const f = t === 'parallel' ? cross : dot;
        this.row(id, [...a.p, ...b.p], [], p => { const u = sub(p[1], p[0]), v = sub(p[3], p[2]); return [f(u, v).div(len(u)).div(len(v))]; });
        return;
      }
      case 'tangent': {
        let a = E(0), b = E(1); if (!a || !b) return;
        if (b.type === 'line') [a, b] = [b, a];
        if (a.type === 'conic') [a, b] = [b, a];
        if (b.type === 'conic') { // at a shared end the curve heads for its corner point
          const ends = a.type === 'line' ? a.p : a.type === 'arc' ? a.p.slice(1) : a.p.slice(0, 2); let hit: [string, string] | null = null; for (const p of ends) for (const q of b.p.slice(0, 2)) if (this.pv[p] === this.pv[q]) hit = [p, q]; if (!hit) return; const k = b.p[2];
          const dir = a.type === 'line' ? [a.p[0], a.p[1]] : a.type === 'arc' ? [a.p[0], hit[0]] : [hit[0], a.p[2]], f = a.type === 'arc' ? dot : cross;
          this.row(id, [...dir, hit[1], k], [], p => { const u = sub(p[1], p[0]), v = sub(p[3], p[2]); return [f(u, v).div(len(u)).div(len(v))]; }); return;
        }
        const at = this.shared(a, b);
        if (a.type === 'line') {
          if (at) this.row(id, [...a.p, at, b.p[0]], [], p => { const u = sub(p[1], p[0]), v = sub(p[2], p[3]); return [dot(u, v).div(len(u)).div(len(v))]; });
          else { const s = sgn(ld0(b.p[0], a)); this.row(id, [b.p[0], ...a.p], [b.id], (p, r) => [lineDist(p[0], p[1], p[2]).s(s).sub(r[0])]); }
        } else if (at) this.row(id, [at, a.p[0], b.p[0]], [], p => { const u = sub(p[0], p[1]), v = sub(p[0], p[2]); return [cross(u, v).div(len(u)).div(len(v))]; });
        else {
          const A = this.P(a.p[0]), B = this.P(b.p[0]), d = Math.hypot(A[0] - B[0], A[1] - B[1]);
          const ra = this.x[this.rv[a.id]], rb = this.x[this.rv[b.id]];
          const inner = Math.abs(d - Math.abs(ra - rb)) < Math.abs(d - ra - rb), s = sgn(ra - rb);
          this.row(id, [a.p[0], b.p[0]], [a.id, b.id], (p, r) => [len(sub(p[0], p[1])).sub(inner ? r[0].sub(r[1]).s(s) : r[0].add(r[1]))]);
        }
        return;
      }
      case 'equal': {
        const a = E(0), b = E(1); if (!a || !b) return;
        if (a.type === 'line' && b.type === 'line') this.row(id, [...a.p, ...b.p], [], p => [len(sub(p[1], p[0])).sub(len(sub(p[3], p[2])))]);
        else if (a.r !== undefined && b.r !== undefined) this.row(id, [], [a.id, b.id], (_, r) => [r[0].sub(r[1])]);
        return;
      }
      case 'symmetric': {
        const l = E(2); if (!l) return;
        this.row(id, [R[0], R[1], ...l.p], [], p => {
          const u = sub(p[3], p[2]), m = { x: p[0].x.add(p[1].x).s(.5), y: p[0].y.add(p[1].y).s(.5) };
          return [dot(sub(p[1], p[0]), u).div(len(u)), cross(u, sub(m, p[2])).div(len(u))];
        });
        return;
      }
      case 'vec': // a − b = k (c − d)
        this.row(id, R, [], p => { const u = sub(p[0], p[1]), v = sub(p[2], p[3]); return [u.x.sub(v.x.s(c.k!)), u.y.sub(v.y.s(c.k!))]; });
        return;
      case 'rot': { // p is q turned around the centre by v
        const cs = Math.cos(c.v!), sn = Math.sin(c.v!);
        this.row(id, R, [], p => { const u = sub(p[0], p[2]), v = sub(p[1], p[2]); return [u.x.sub(v.x.s(cs)).add(v.y.s(sn)), u.y.sub(v.x.s(sn)).sub(v.y.s(cs))]; });
        return;
      }
      case 'sameoff': { // offset between pair 0-1 equals offset between pair 2-3
        const es = [0, 1, 2, 3].map(E); if (es.some(e => !e)) return;
        const pts: string[] = [], rad: string[] = [];
        const parts = [0, 2].map(i => {
          const a = es[i]!, b = es[i + 1]!;
          if (a.type === 'line') { const o = pts.length; pts.push(b.p[0], ...a.p); const s = sgn(ld0(b.p[0], a)); return (p: DV[]) => lineDist(p[o], p[o + 1], p[o + 2]).s(s); }
          const o = rad.length; rad.push(a.id, b.id); const s = sgn(b.r! - a.r!); return (_: DV[], r: D[]) => r[o + 1].sub(r[o]).s(s);
        });
        this.row(id, pts, rad, (p, r) => [parts[0](p, r).sub(parts[1](p, r))]);
        return;
      }
      case 'dist': {
        if (this.pv[R[0]] === undefined || this.pv[R[1]] === undefined) return;
        const l = rims(c), s = sgn(measureSigned(this.write(), c)); this.row(id, R.slice(0, 2), l.map(k => k.e), (p, r) => [l.reduce((d, k, i) => d.add(r[i].s(k.m)), len(sub(p[0], p[1]))).s(s).c(-c.v!)]); return;
      }
      case 'hdist': case 'vdist': {
        const i = t === 'hdist' ? 0 : 1, k = i ? 'y' : 'x';
        if (this.pv[R[0]] === undefined || this.pv[R[1]] === undefined) return;
        const l = rims(c), s = sgn(l.length ? measureSigned(this.write(), c) : this.P(R[1])[i] - this.P(R[0])[i]);
        this.row(id, R.slice(0, 2), l.map(k => k.e), (p, r) => [l.reduce((d, q, j) => d.add(r[j].s(q.i ? q.m : -q.m)), p[1][k].sub(p[0][k])).s(s).c(-c.v!)]); return;
      }
      case 'pl': case 'll': {
        const l = E(1); if (!l) return;
        const p0 = t === 'll' ? E(0)?.p[0] : R[0]; if (!p0 || this.pv[p0] === undefined) return;
        const rim = rims(c)[0]; if (rim) { const s = sgn(measureSigned(this.write(), c)); this.row(id, [p0, ...l.p], [rim.e], (p, r) => [lineDist(p[0], p[1], p[2]).add(r[0].s(rim.m)).s(s).c(-c.v!)]); return; }
        const s = sgn(ld0(p0, l));
        this.row(id, [p0, ...l.p], [], p => [lineDist(p[0], p[1], p[2]).s(s).c(-c.v! / (c.k === 2 ? 2 : 1))]); return;
      }
      case 'radius': case 'rho': this.row(id, [], [R[0]], (_, r) => [r[0].c(-c.v!)]); return;
      case 'diameter': this.row(id, [], [R[0]], (_, r) => [r[0].c(-c.v! / 2)]); return;
      case 'angle': {
        const a = E(0), b = E(1); if (!a || !b) return;
        // k bit 0 / 1: measure from the reversed direction of the first / second line
        const pa = c.k! & 1 ? [a.p[1], a.p[0]] : a.p, pb = c.k! & 2 ? [b.p[1], b.p[0]] : b.p;
        const v = (q: string[]) => { const A = this.P(q[0]), B = this.P(q[1]); return [B[0] - A[0], B[1] - A[1]]; };
        const u0 = v(pa), v0 = v(pb), s = sgn(u0[0] * v0[1] - u0[1] * v0[0]);
        const cs = Math.cos(c.v!), sn = Math.sin(c.v!) * s;
        this.row(id, [...pa, ...pb], [], p => { const u = sub(p[1], p[0]), v = sub(p[3], p[2]); return [cross(u, v).s(cs).sub(dot(u, v).s(sn)).div(len(u)).div(len(v))]; });
      }
    }
  }

  /** Groups rows that share variables, so far-apart parts of a sketch are solved separately. */
  private groups(): Row[][] {
    const own = new Int32Array(this.x.length).fill(-1), par: number[] = this.rows.map((_, i) => i);
    const find = (a: number): number => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    this.rows.forEach((r, i) => { for (const v of r.idx) if (this.free[v]) { if (own[v] < 0) own[v] = i; else par[find(i)] = find(own[v]); } });
    const g = new Map<number, Row[]>();
    this.rows.forEach((r, i) => { const k = find(i); (g.get(k) ?? g.set(k, []).get(k)!).push(r); });
    return [...g.values()];
  }

  solve(): boolean {
    let ok = true;
    for (const g of this.groups()) ok = this.newton(g) && ok;
    return ok;
  }

  private newton(rows: Row[]): boolean {
    const m = rows.length, vars = [...new Set(rows.flatMap(r => r.idx))].filter(v => this.free[v]);
    const norm = (ds: D[]) => { let s = 0; for (const d of ds) s += d.v * d.v; return s; };
    this.stamp++;
    let cur = rows.map(r => r.f(this.x));
    let best = norm(cur);
    for (let it = 0; it < 80; it++) {
      if (cur.every(d => Math.abs(d.v) < 1e-11)) return true;
      if (!Number.isFinite(best)) return false;
      const byVar = new Map<number, [number, number][]>();
      cur.forEach((d, i) => rows[i].idx.forEach((v, k) => { const g = d.g[k]; if (g) (byVar.get(v) ?? byVar.set(v, []).get(v)!).push([i, g]); }));
      const A = new Float64Array(m * m);
      for (const [v, l] of byVar) { const w = this.w[v]; for (const [i, a] of l) for (const [j, b] of l) A[i * m + j] += w * a * b; }
      let tr = 0; for (let i = 0; i < m; i++) tr = Math.max(tr, A[i * m + i]);
      for (let i = 0; i < m; i++) A[i * m + i] += Math.max(tr * 1e-11, 1e-14);
      const y = Float64Array.from(cur, d => d.v);
      if (!cholesky(A, y, m)) return false;
      const step = new Map<number, number>();
      for (const v of vars) { let s = 0; for (const [i, a] of byVar.get(v) ?? []) s += a * y[i]; step.set(v, -this.w[v] * s); }
      const x0 = vars.map(v => this.x[v]);
      let t = 1, done = false;
      for (let k = 0; k < 12; k++, t /= 2) {
        vars.forEach((v, i) => { this.x[v] = x0[i] + t * step.get(v)!; });
        this.stamp++;
        const next = rows.map(r => r.f(this.x)), n = norm(next);
        if (n < best * (1 - 1e-4 * t) || n < 1e-20) { cur = next; best = n; done = true; break; }
      }
      if (!done) { vars.forEach((v, i) => { this.x[v] = x0[i]; }); this.stamp++; return cur.every(d => Math.abs(d.v) < 1e-7); }
    }
    return cur.every(d => Math.abs(d.v) < 1e-7);
  }

  /** Orthonormal basis of the Jacobian's rows. */
  basis(rows = this.rows) {
    this.stamp++;
    const fv: number[] = []; const pos = new Int32Array(this.x.length).fill(-1);
    this.free.forEach((f, i) => { if (f) { pos[i] = fv.length; fv.push(i); } });
    const Q: Float64Array[] = [];
    for (const r of rows) {
      const d = r.f(this.x), q = new Float64Array(fv.length);
      r.idx.forEach((v, k) => { if (pos[v] >= 0) q[pos[v]] += d.g[k]; });
      let n0 = Math.hypot(...q); if (n0 < 1e-12) continue;
      for (let i = 0; i < q.length; i++) q[i] /= n0;
      for (let pass = 0; pass < 2; pass++) for (const b of Q) { let s = 0; for (let i = 0; i < q.length; i++) s += b[i] * q[i]; if (s) for (let i = 0; i < q.length; i++) q[i] -= s * b[i]; }
      n0 = Math.hypot(...q); if (n0 < 1e-6) continue;
      for (let i = 0; i < q.length; i++) q[i] /= n0;
      Q.push(q);
    }
    return { Q, pos, n: fv.length };
  }

  write(): SketchData {
    const pts: Record<string, V2> = {};
    for (const p in this.s.pts) pts[p] = this.P(p);
    return { pts, ents: this.s.ents.map(e => e.r === undefined ? e : { ...e, r: Math.abs(this.x[this.rv[e.id]]) }), cons: this.s.cons };
  }
}

function cholesky(A: Float64Array, b: Float64Array, n: number): boolean {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j]; for (let k = 0; k < j; k++) d -= A[j * n + k] ** 2;
    if (!(d > 0)) d = 1e-14;
    const l = A[j * n + j] = Math.sqrt(d);
    for (let i = j + 1; i < n; i++) { let s = A[i * n + j]; for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k]; A[i * n + j] = s / l; }
  }
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= A[i * n + k] * b[k]; b[i] = s / A[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]; b[i] = s / A[i * n + i]; }
  return b.every(Number.isFinite);
}

export function solve(s: SketchData, opt?: SolveOptions): SolveResult {
  const sys = new System(s, opt);
  const ok = sys.solve();
  if (!ok) return { ok, data: s };
  const data = sys.write();
  // a line or circle squashed to nothing is not a useful answer
  for (const e of data.ents) {
    if (e.type === 'line' && dist(data.pts[e.p[0]], data.pts[e.p[1]]) < 1e-6 && dist(s.pts[e.p[0]], s.pts[e.p[1]]) > 1e-6) return { ok: false, data: s };
    if (e.type === 'conic' && !(e.r! > .01 && e.r! < .99)) return { ok: false, data: s };
    if (e.r !== undefined && e.r < 1e-6) return { ok: false, data: s };
  }
  return { ok, data };
}
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function analyse(s: SketchData): Analysis {
  const sys = new System(s), { Q, pos, n } = sys.basis();
  const still = (v: number) => { if (pos[v] < 0) return true; let t = 0; for (const q of Q) t += q[pos[v]] ** 2; return t > 1 - 1e-6; };
  const fixed = new Set<string>();
  for (const p in s.pts) if (still(sys.pv[p]) && still(sys.pv[p] + 1)) fixed.add(p);
  for (const e of s.ents) if (e.p.every(p => fixed.has(p)) && (e.r === undefined || still(sys.rv[e.id]))) fixed.add(e.id);
  return { dof: n - Q.length, fixed, rank: Q.length, rows: sys.rows.length };
}

/** Would adding this constraint take away any freedom? If not, it is redundant or in conflict. */
export function isRedundant(s: SketchData, c: Con): boolean {
  if (c.type === 'coincident' || c.type === 'concentric' || c.type === 'fix') return false;
  const a = new System({ ...s, cons: [...s.cons, { ...c, driven: false }] });
  const before = a.basis(a.rows.filter(r => r.con !== c.id)).Q.length;
  return a.basis().Q.length === before;
}

/** The circles and arcs a dimension is measured to the edge of. i is which end of the dimension, m the side. */
export const rims = (c: Con) => { let n = 2; return (c.rim ?? []).flatMap((m, i) => m ? [{ e: c.refs[n++], i, m }] : []); };
/** A distance to an edge, negative once the edge has passed the other side. */
function measureSigned(s: SketchData, c: Con): number {
  const P = (id: string): V2 => id === ORIGIN ? [0, 0] : s.pts[id], l = rims(c).map(k => ({ ...k, r: s.ents.find(e => e.id === k.e)?.r ?? 0 })), a = P(c.refs[0]);
  if (c.type === 'pl') { const e = s.ents.find(e => e.id === c.refs[1])!, o = P(e.p[0]), q = P(e.p[1]); return ((q[0] - o[0]) * (a[1] - o[1]) - (q[1] - o[1]) * (a[0] - o[0])) / dist(o, q) + (l[0] ? l[0].m * l[0].r : 0); }
  const b = P(c.refs[1]); if (c.type === 'dist') return l.reduce((d, k) => d + k.m * k.r, dist(a, b)); const i = c.type === 'hdist' ? 0 : 1; return l.reduce((d, k) => d + (k.i ? 1 : -1) * k.m * k.r, b[i] - a[i]);
}

/** Current value of a dimension, measured from the geometry. */
export function measure(s: SketchData, c: Con): number {
  const P = (id: string): V2 => id === ORIGIN ? [0, 0] : s.pts[id];
  const E = (i: number) => s.ents.find(e => e.id === c.refs[i])!;
  if (c.rim) return Math.abs(measureSigned(s, c));
  const ld = (q: V2, l: Ent) => { const a = P(l.p[0]), b = P(l.p[1]); return Math.abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / dist(a, b); };
  switch (c.type) {
    case 'dist': return dist(P(c.refs[0]), P(c.refs[1]));
    case 'hdist': return Math.abs(P(c.refs[0])[0] - P(c.refs[1])[0]);
    case 'vdist': return Math.abs(P(c.refs[0])[1] - P(c.refs[1])[1]);
    case 'pl': return ld(P(c.refs[0]), E(1)) * (c.k === 2 ? 2 : 1);
    case 'll': return ld(P(E(0).p[0]), E(1)) * (c.k === 2 ? 2 : 1);
    case 'radius': case 'rho': return E(0).r!;
    case 'diameter': return E(0).r! * 2;
    case 'angle': {
      const d = (e: Ent, f: boolean) => { const a = P(e.p[f ? 1 : 0]), b = P(e.p[f ? 0 : 1]); return [b[0] - a[0], b[1] - a[1]]; };
      const u = d(E(0), !!(c.k! & 1)), v = d(E(1), !!(c.k! & 2));
      return Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]));
    }
  }
  return 0;
}
export const isDim = (c: Con) => DIMS.includes(c.type);
