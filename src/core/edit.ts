/** Operations that change a sketch. Each works on a private copy, so a failed one leaves nothing behind. */
import { ORIGIN, uid, type Con, type ConType, type Ent, type SketchData, type V2 } from './types';
import { P, conicAt, conicParam, conicPart, add, ang, arcSpan, circleThrough, closest, cross, dist, dot, ent, intersect, len, mid, mul, perp, polar, reflect, rot, sub, unit, wrap, TAU } from './geom';
import { isDim } from './solver';

export class Draft {
  s: SketchData;
  constructor(src: SketchData, public construction = false) { this.s = { pts: { ...src.pts }, ents: src.ents.map(e => ({ ...e, p: [...e.p] })), cons: src.cons.map(c => ({ ...c, refs: [...c.refs] })) }; }
  at = (id: string) => P(this.s, id);
  pt(v: V2) { const id = uid('p'); this.s.pts[id] = [v[0], v[1]]; return id; }
  ent(type: Ent['type'], p: V2[], r?: number, cons = this.construction): Ent {
    const e: Ent = { id: uid('e'), type, p: p.map(v => this.pt(v)) }; if (r !== undefined) e.r = r; if (cons) e.cons = true;
    this.s.ents.push(e); return e;
  }
  line = (a: V2, b: V2, cons?: boolean) => this.ent('line', [a, b], undefined, cons ?? this.construction);
  circle = (c: V2, r: number, cons?: boolean) => this.ent('circle', [c], r, cons ?? this.construction);
  arc = (c: V2, a: V2, b: V2) => this.ent('arc', [c, a, b], dist(c, a));
  con(type: ConType, refs: string[], x: Partial<Con> = {}): Con { const c: Con = { id: uid('c'), type, refs, ...x }; this.s.cons.push(c); return c; }

  /** Removes entities and constraints, along with everything that depended on them. */
  remove(ids: Iterable<string>) {
    const gone = new Set(ids);
    // deleting a lone point means deleting its point entity
    for (const e of this.s.ents) if (gone.has(e.id) || (e.type === 'point' && gone.has(e.p[0]))) { gone.add(e.id); e.p.forEach(p => gone.add(p)); }
    this.bridge(gone);
    this.s.ents = this.s.ents.filter(e => !gone.has(e.id));
    this.s.cons = this.s.cons.filter(c => !gone.has(c.id) && !c.refs.some(r => gone.has(r)));
    const used = new Set(this.s.ents.flatMap(e => e.p));
    for (const p in this.s.pts) if (!used.has(p)) delete this.s.pts[p];
  }
  /** Points joined only through a deleted point stay joined to each other. */
  private bridge(gone: Set<string>) {
    for (const p of gone) {
      if (!this.s.pts[p]) continue;
      const n = this.s.cons.filter(c => c.type === 'coincident' && c.refs.includes(p)).map(c => c.refs[0] === p ? c.refs[1] : c.refs[0]).filter(q => !gone.has(q));
      for (let i = 1; i < n.length; i++) this.con('coincident', [n[0], n[i]]);
    }
  }
  /** All point ids joined to this one, itself included. */
  joined(p: string): string[] {
    const out = [p];
    for (let i = 0; i < out.length; i++) for (const c of this.s.cons) if (c.type === 'coincident' && c.refs.includes(out[i])) for (const q of c.refs) if (!out.includes(q)) out.push(q);
    return out;
  }
  private swapPt(e: Ent, i: number, v: V2) { const old = e.p[i]; const id = this.pt(v); e.p[i] = id; this.bridge(new Set([old])); this.s.cons = this.s.cons.filter(c => !c.refs.includes(old)); delete this.s.pts[old]; return id; }

  // ---------- shapes ----------
  private loop(q: V2[]) { const l = q.map((a, i) => this.line(a, q[(i + 1) % q.length])); l.forEach((e, i) => this.con('coincident', [e.p[1], l[(i + 1) % l.length].p[0]])); return l; }
  cornerRect(a: V2, b: V2) {
    const l = this.loop([a, [b[0], a[1]], b, [a[0], b[1]]]);
    this.con('horizontal', [l[0].id]); this.con('vertical', [l[1].id]); this.con('horizontal', [l[2].id]); this.con('vertical', [l[3].id]);
    return l;
  }
  centerRect(c: V2, b: V2) {
    const l = this.cornerRect(sub(mul(c, 2), b), b);
    const d = this.line(this.at(l[0].p[0]), this.at(l[2].p[0]), true);
    this.con('coincident', [d.p[0], l[0].p[0]]); this.con('coincident', [d.p[1], l[2].p[0]]);
    const o = this.ent('point', [c], undefined, true); this.con('midpoint', [o.p[0], d.id]);
    return { l, center: o.p[0] };
  }
  /** Rectangle from one side and a height, at any angle. */
  alignedRect(a: V2, b: V2, h: V2) {
    const n = perp(unit(sub(b, a))), k = mul(n, dot(sub(h, a), n)); const l = this.loop([a, b, add(b, k), add(a, k)]);
    this.con('perpendicular', [l[0].id, l[1].id]); this.con('parallel', [l[0].id, l[2].id]); this.con('parallel', [l[1].id, l[3].id]);
    return l;
  }
  polygon(c: V2, v: V2, n: number, outer: boolean) {
    // inscribed: v is a corner. circumscribed: v is the middle of a side.
    const r = dist(c, v), t = ang(sub(v, c)) + (outer ? Math.PI / n : 0), R = outer ? r / Math.cos(Math.PI / n) : r;
    const l = this.loop(Array.from({ length: n }, (_, i) => polar(c, R, t + i * TAU / n)));
    const k = this.circle(c, r, true);
    for (let i = 1; i < n; i++) this.con('rot', [l[i].p[0], l[0].p[0], k.p[0]], { v: i * TAU / n });
    if (outer) this.con('tangent', [l[0].id, k.id]); else this.con('on', [l[0].p[0], k.id]);
    return { l, k };
  }
  /** The polygon a curve or corner belongs to, sides in order. */
  polygonOf(id: string): { k: Ent; l: Ent[]; outer: boolean } | null {
    for (const k of this.s.ents) {
      if (k.type !== 'circle') continue; const rots = this.s.cons.filter(c => c.type === 'rot' && c.refs[2] === k.p[0]), p0 = rots[0]?.refs[1]; if (!p0 || rots.some(c => c.refs[1] !== p0)) continue;
      const by = (p: string) => this.s.ents.find(e => e.type === 'line' && e.p[0] === p), l = [p0, ...rots.sort((a, b) => a.v! - b.v!).map(c => c.refs[0])].map(by); if (l.length < 3 || l.some(e => !e)) continue; const s = l as Ent[];
      const outer = this.s.cons.some(c => c.type === 'tangent' && c.refs.includes(s[0].id) && c.refs.includes(k.id)); if (!outer && !this.s.cons.some(c => c.type === 'on' && c.refs[0] === p0 && c.refs[1] === k.id)) continue;
      if (k.id === id || s.some(e => e.id === id || e.p.includes(id))) return { k, l: s, outer };
    } return null;
  }
  /** Gives a polygon a different number of sides. Its size, place and first sides stay, with whatever is attached to them. */
  resides(id: string, n: number): boolean {
    const g = this.polygonOf(id); if (!g || n < 3) return false; const { k, l, outer } = g, m = l.length, c = this.at(k.p[0]), r = k.r!; if (n === m) return true;
    const t = ang(sub(this.at(l[0].p[0]), c)) + (outer ? Math.PI / n - Math.PI / m : 0), R = outer ? r / Math.cos(Math.PI / n) : r, q = Array.from({ length: n }, (_, i) => polar(c, R, t + i * TAU / n));
    if (n < m) this.remove(l.splice(n).map(e => e.id)); else { const a = l[m - 1].p[1], b = l[0].p[0]; this.s.cons = this.s.cons.filter(x => !(x.type === 'coincident' && x.refs.includes(a) && x.refs.includes(b))); while (l.length < n) l.push(this.line([0, 0], [0, 0], !!l[0].cons)); }
    l.forEach((e, i) => { const j = (i + 1) % n, p = e.p[0]; this.s.pts[p] = [...q[i]]; this.s.pts[e.p[1]] = [...q[j]]; if (i >= m - 1 || j === 0) if (!this.joined(e.p[1]).includes(l[j].p[0])) this.con('coincident', [e.p[1], l[j].p[0]]); if (i) { const x = this.s.cons.find(x => x.type === 'rot' && x.refs[0] === p && x.refs[2] === k.p[0]); if (x) x.v = i * TAU / n; else this.con('rot', [p, l[0].p[0], k.p[0]], { v: i * TAU / n }); } });
    return true;
  }
  slot(a: V2, b: V2, r: number) {
    const n = mul(perp(unit(sub(b, a))), r);
    const mid = this.line(a, b, true), l1 = this.line(sub(a, n), sub(b, n)), l2 = this.line(add(b, n), add(a, n));
    const e1 = this.arc(b, sub(b, n), add(b, n)), e2 = this.arc(a, add(a, n), sub(a, n));
    this.con('coincident', [e1.p[0], mid.p[1]]); this.con('coincident', [e2.p[0], mid.p[0]]);
    this.con('coincident', [l1.p[1], e1.p[1]]); this.con('coincident', [e1.p[2], l2.p[0]]); this.con('coincident', [l2.p[1], e2.p[1]]); this.con('coincident', [e2.p[2], l1.p[0]]);
    this.con('tangent', [l1.id, e1.id]); this.con('tangent', [l2.id, e1.id]); this.con('tangent', [l2.id, e2.id]); this.con('tangent', [l1.id, e2.id]);
    this.con('equal', [e1.id, e2.id]);
    return { mid, l1, l2, e1, e2 };
  }
  arc3(a: V2, b: V2, via: V2) {
    const k = circleThrough(a, b, via); if (!k) return null;
    const ccw = wrap(ang(sub(via, k.c)) - ang(sub(a, k.c))) < wrap(ang(sub(b, k.c)) - ang(sub(a, k.c)));
    return this.arc(k.c, ccw ? a : b, ccw ? b : a);
  }
  /** Arc leaving point a in direction d and ending at b. */
  tangentArc(a: V2, d: V2, b: V2) {
    const n = perp(unit(d)), v = sub(b, a), k = 2 * dot(v, n); if (Math.abs(k) < 1e-9 * Math.max(1, len(v))) return null;
    const r = dot(v, v) / k, c = add(a, mul(n, r)); return r > 0 ? this.arc(c, a, b) : this.arc(c, b, a);
  }

  // ---------- modify ----------
  trim(id: string, near: V2): boolean {
    const e = ent(this.s, id); if (!e || e.type === 'point') return false;
    if (e.type === 'ellipse' || e.type === 'spline') { this.remove([id]); return true; }
    if (e.type === 'conic') {
      const p = e.p.map(this.at), tn = conicParam(p, closest(this.s, e, near).at), cs = this.s.ents.filter(o => o.id !== id).flatMap(o => intersect(this.s, e, o).map(at => ({ t: conicParam(p, at), by: o }))).filter(c => c.t > 1e-6 && c.t < 1 - 1e-6).sort((a, b) => a.t - b.t), lo = cs.filter(c => c.t <= tn).pop(), hi = cs.find(c => c.t > tn), r = e.r!; if (!lo && !hi) { this.remove([id]); return true; }
      const pin = (q: string, by: Ent) => { const j = by.p.find(k => (by.type !== 'arc' || k !== by.p[0]) && by.type !== 'circle' && dist(this.at(k), this.at(q)) < 1e-6); if (j) this.con('coincident', [q, j]); else if (by.type !== 'spline') this.con('on', [q, by.id]); };
      // each piece that stays is a conic of its own, with a new corner and rho
      this.s.cons = this.s.cons.filter(c => !c.refs.includes(id) && !c.refs.includes(e.p[2])); const [A, B] = e.p; delete this.s.pts[e.p[2]]; let used = false;
      const piece = (t0: number, t1: number, a: string | null, b: string | null, by: Ent) => { const n = conicPart(p, r, t0, t1), ids = [a ?? this.pt(conicAt(p, r, t0)), b ?? this.pt(conicAt(p, r, t1)), this.pt(n.p[2])]; if (used) this.s.ents.push({ ...e, id: uid('e'), p: ids, r: n.rho }); else { e.p = ids; e.r = n.rho; used = true; } pin(a ? ids[1] : ids[0], by); };
      if (lo) piece(0, lo.t, A, null, lo.by); if (hi) piece(hi.t, 1, null, B, hi.by); const drop = !lo ? A : !hi ? B : null; if (drop) { this.bridge(new Set([drop])); this.s.cons = this.s.cons.filter(c => !c.refs.includes(drop)); delete this.s.pts[drop]; } return true;
    }
    const cuts: { at: V2; by: Ent }[] = [];
    for (const o of this.s.ents) if (o.id !== id) for (const at of intersect(this.s, e, o)) cuts.push({ at, by: o });
    const dropShape = () => { this.s.cons = this.s.cons.filter(c => !(c.refs.includes(id) && ['equal', 'midpoint'].includes(c.type) && e.type === 'line')); };
    const pin = (p: string, by: Ent) => {
      for (const q of by.p) if (by.type !== 'circle' && !(by.type === 'arc' && q === by.p[0]) && dist(this.at(q), this.at(p)) < 1e-6) { this.con('coincident', [p, q]); return; }
      if (by.type !== 'spline') this.con('on', [p, by.id]);
    };
    if (e.type === 'circle') {
      const c = this.at(e.p[0]), t0 = ang(sub(near, c));
      const l = cuts.map(k => ({ ...k, t: wrap(ang(sub(k.at, c)) - t0) })).sort((a, b) => a.t - b.t);
      if (l.length < 2 || l[l.length - 1].t - l[0].t < 1e-6) { this.remove([id]); return true; }
      const s = l[0], f = l[l.length - 1]; // the kept arc runs from the first cut after the click round to the last
      e.type = 'arc'; e.p = [e.p[0], this.pt(s.at), this.pt(f.at)];
      this.s.cons = this.s.cons.filter(k => !(k.type === 'on' && k.refs[1] === id && (dist(this.at(k.refs[0]), s.at) < 1e-6 || dist(this.at(k.refs[0]), f.at) < 1e-6)));
      pin(e.p[1], s.by); pin(e.p[2], f.by); return true;
    }
    const isArc = e.type === 'arc', [i0, i1] = isArc ? [1, 2] : [0, 1];
    const A = this.at(e.p[i0]), B = this.at(e.p[i1]);
    const c = isArc ? this.at(e.p[0]) : A, [a0, w] = isArc ? arcSpan(this.s, e) : [0, dist(A, B)];
    const par = (q: V2) => { if (!isArc) return dot(sub(q, A), unit(sub(B, A))); const t = wrap(ang(sub(q, c)) - a0); return t > w && TAU - t < t - w ? t - TAU : t; };
    const tol = isArc ? 1e-6 / e.r! : 1e-6;
    const tn = par(near), inner = cuts.map(k => ({ ...k, t: par(k.at) })).filter(k => k.t > tol && k.t < w - tol).sort((a, b) => a.t - b.t);
    const lo = inner.filter(k => k.t <= tn).pop(), hi = inner.find(k => k.t > tn);
    if (!lo && !hi) { this.remove([id]); return true; }
    dropShape();
    if (lo && hi) {
      const end = e.p[i1], q = this.pt(lo.at); e.p[i1] = q; pin(q, lo.by);
      const n: Ent = { ...e, id: uid('e'), p: isArc ? [this.pt(c), this.pt(hi.at), end] : [this.pt(hi.at), end] };
      this.s.ents.push(n); pin(n.p[isArc ? 1 : 0], hi.by);
      if (isArc) { this.con('coincident', [n.p[0], e.p[0]]); this.con('equal', [e.id, n.id]); }
      else this.con('on', [n.p[0], e.id]), this.con('parallel', [e.id, n.id]);
    } else if (lo) pin(this.swapPt(e, i1, lo.at), lo.by);
    else pin(this.swapPt(e, i0, hi!.at), hi!.by);
    return true;
  }
  /** Lengthens the end nearest the click to the next curve in its way. */
  extend(id: string, near: V2): boolean {
    const e = ent(this.s, id); if (!e || (e.type !== 'line' && e.type !== 'arc')) return false;
    const isArc = e.type === 'arc', [i0, i1] = isArc ? [1, 2] : [0, 1], A = this.at(e.p[i0]), B = this.at(e.p[i1]);
    const last = dist(near, B) <= dist(near, A), c = this.at(e.p[0]);
    let best: { at: V2; by: Ent; t: number } | null = null;
    for (const o of this.s.ents) if (o.id !== id) for (const at of intersect(this.s, e, o, true)) {
      let t: number;
      if (isArc) { const [a0, w] = arcSpan(this.s, e), x = ang(sub(at, c)); t = last ? wrap(x - a0 - w) : wrap(a0 - x); if (t > TAU - w - 1e-7) continue; }
      else t = last ? dot(sub(at, B), unit(sub(B, A))) : dot(sub(at, A), unit(sub(A, B)));
      if (t > 1e-6 && (!best || t < best.t)) best = { at, by: o, t };
    }
    if (!best) return false;
    const p = this.swapPt(e, last ? i1 : i0, best.at);
    const q = best.by.p.find(q => !(best!.by.type === 'circle' || best!.by.type === 'arc' && q === best!.by.p[0]) && dist(this.at(q), best!.at) < 1e-6);
    this.con(q ? 'coincident' : 'on', [p, q ?? best.by.id]); return true;
  }
  /** Rounds the corner where two lines share a point. */
  fillet(corner: string, r: number): Con | null {
    const js = this.joined(corner), ls = this.s.ents.filter(e => e.type === 'line' && e.p.some(p => js.includes(p)));
    return ls.length === 2 ? this.filletLines(ls[0], ls[1], r) : null;
  }
  filletLines(a: Ent, b: Ent, r: number): Con | null {
    const A = this.at(a.p[0]), B = this.at(b.p[0]), u = sub(this.at(a.p[1]), A), v = sub(this.at(b.p[1]), B), d = cross(u, v);
    if (Math.abs(d) < 1e-9 * len(u) * len(v)) return null;
    const X = add(A, mul(u, cross(sub(B, A), v) / d));
    const near = (l: Ent) => dist(this.at(l.p[0]), X) < dist(this.at(l.p[1]), X) ? 0 : 1;
    const ia = near(a), ib = near(b), da = unit(sub(this.at(a.p[1 - ia]), X)), db = unit(sub(this.at(b.p[1 - ib]), X));
    const half = Math.acos(Math.max(-1, Math.min(1, dot(da, db)))) / 2, t = r / Math.tan(half);
    if (t > dist(this.at(a.p[1 - ia]), X) - 1e-6 || t > dist(this.at(b.p[1 - ib]), X) - 1e-6) return null;
    const ta = add(X, mul(da, t)), tb = add(X, mul(db, t)), c = add(X, mul(unit(add(da, db)), r / Math.sin(half)));
    this.s.cons = this.s.cons.filter(k => !(k.type === 'equal' && (k.refs.includes(a.id) || k.refs.includes(b.id)) && k.refs.length === 2));
    // sizes measured to the old corner keep working: a construction point stays where the lines would meet
    const old = new Set([...this.joined(a.p[ia]), ...this.joined(b.p[ib])]), ends = new Set([a.p[ia], b.p[ib]]);
    const tied = this.s.cons.filter(k => k.refs.some(q => ends.has(q)) && !(k.type === 'coincident' && k.refs.every(q => ends.has(q))) && !(k.type === 'on' && (k.refs[1] === a.id || k.refs[1] === b.id)) || (k.type === 'coincident' && k.refs.some(q => ends.has(q)) && k.refs.some(q => old.has(q) && !ends.has(q))));
    if (tied.length) { const v = this.ent('point', [X], undefined, true); for (const k of tied) k.refs = k.refs.map(q => ends.has(q) ? v.p[0] : q); this.con('on', [v.p[0], a.id]); this.con('on', [v.p[0], b.id]); }
    const pa = this.swapPt(a, ia, ta), pb = this.swapPt(b, ib, tb);
    const ccw = cross(sub(ta, c), sub(tb, c)) > 0, arc = this.arc(c, ccw ? ta : tb, ccw ? tb : ta); arc.cons = a.cons && b.cons;
    this.con('coincident', [pa, arc.p[ccw ? 1 : 2]]); this.con('coincident', [pb, arc.p[ccw ? 2 : 1]]);
    this.con('tangent', [a.id, arc.id]); this.con('tangent', [b.id, arc.id]);
    return this.con('radius', [arc.id], { v: r, at: add(c, mul(unit(sub(X, c)), r * 1.6)) });
  }
  /** Copies a set of entities, mapping every point; keeps their joins. */
  private copy(ids: string[], f: (p: V2) => V2, flip = false) {
    const pm: Record<string, string> = {}, em: Record<string, string> = {};
    const src = ids.map(i => ent(this.s, i)).filter((e): e is Ent => !!e);
    for (const e of src) {
      const p = e.p.map(i => pm[i] = this.pt(f(this.at(i))));
      const n: Ent = { ...e, id: uid('e'), p: flip && e.type === 'arc' ? [p[0], p[2], p[1]] : p };
      em[e.id] = n.id; this.s.ents.push(n);
    }
    // joined points only need one relation, so note one representative per joined group
    const reps: string[] = [], seen = new Set<string>();
    for (const e of src) for (const p of e.p) if (!seen.has(p)) { reps.push(p); for (const q of this.joined(p)) seen.add(q); }
    for (const c of [...this.s.cons]) if (c.type === 'coincident' && pm[c.refs[0]] && pm[c.refs[1]]) this.con('coincident', [pm[c.refs[0]], pm[c.refs[1]]]);
    for (const e of src) if (e.r !== undefined && (e.type !== 'arc')) this.con('equal', [e.id, em[e.id]]);
    // points joined through something outside the copied set still belong together
    for (const r of reps) for (const q of this.joined(r)) if (q !== r && pm[q] && !this.joined(pm[r]).includes(pm[q])) this.con('coincident', [pm[r], pm[q]]);
    return { pm, em, reps };
  }
  mirror(ids: string[], line: string) {
    const l = ent(this.s, line); if (l?.type !== 'line') return [];
    const a = this.at(l.p[0]), b = this.at(l.p[1]);
    const { pm, em, reps } = this.copy(ids.filter(i => i !== line), p => reflect(p, a, b), true);
    for (const r of reps) {
      if (dist(this.at(r), this.at(pm[r])) < 1e-7) this.con('coincident', [r, pm[r]]); else this.con('symmetric', [r, pm[r], line]);
    }
    return Object.values(em);
  }
  /** Copies along one or two directions. The first copy sets the spacing for the rest. */
  linear(ids: string[], d1: V2, n1: number, d2: V2 = [0, 0], n2 = 1) {
    type Seed = { pm: Record<string, string>; reps: string[] }; const out: string[] = []; let first = null as Seed | null, second = null as Seed | null;
    for (let j = 0; j < n2; j++) for (let i = 0; i < n1; i++) {
      if (!i && !j) continue;
      const c = this.copy(ids, p => add(p, add(mul(d1, i), mul(d2, j)))); out.push(...Object.values(c.em));
      const o = c.reps[0];
      for (const r of c.reps) {
        if (i && j) { // corner of the parallelogram: copy(i,j) − copy(i,0) = copy(0,j) − source, expressed through the seeds
          this.con('vec', [c.pm[r], this.grid.get(`${i},0`)![r], this.grid.get(`0,${j}`)![r], r], { k: 1 });
        } else {
          const base = i ? first : second, k = i || j;
          if (!base) { if (r !== o) this.con('vec', [c.pm[r], r, c.pm[o], o], { k: 1 }); }
          else this.con('vec', [c.pm[r], r, base.pm[r], r], { k });
        }
      }
      if (i === 1 && !j) first = c; if (!i && j === 1) second = c;
      this.grid.set(`${i},${j}`, c.pm);
    }
    this.grid.clear();
    const o = (first ?? second)?.reps[0];
    return { ids: out, a: o && first ? [o, first.pm[o]] : null, b: o && second ? [o, second.pm[o]] : null };
  }
  private grid = new Map<string, Record<string, string>>();
  circular(ids: string[], center: string, n: number, total = TAU) {
    const out: string[] = [], c0 = this.at(center), step = Math.abs(total - TAU) < 1e-9 ? TAU / n : total / (n - 1);
    for (let i = 1; i < n; i++) {
      const c = this.copy(ids, p => rot(p, c0, step * i)); out.push(...Object.values(c.em));
      for (const r of c.reps) if (dist(this.at(r), c0) < 1e-7) this.con('coincident', [c.pm[r], r]); else this.con('rot', [c.pm[r], r, center], { v: step * i });
    }
    return out;
  }
  /** Offsets a connected run of lines and arcs, or a circle. `side` is a point on the wanted side. */
  offset(id: string, d: number, side: V2): Con | null {
    const e0 = ent(this.s, id); if (!e0) return null;
    if (e0.type === 'circle') {
      const c = this.at(e0.p[0]), r = dist(side, c) > e0.r! ? e0.r! + d : e0.r! - d; if (r <= 0) return null;
      const n = this.circle(c, r); this.con('concentric', [e0.id, n.id]);
      return this.con('radius', [n.id], { v: r, at: polar(c, r * 1.2, .7) });
    }
    if (e0.type !== 'line' && e0.type !== 'arc') return null;
    // walk the chain both ways from the picked curve
    type Seg = { e: Ent; rev: boolean };
    const ends = (g: Seg) => { const q = g.e.type === 'line' ? g.e.p : [g.e.p[1], g.e.p[2]]; return g.rev ? [q[1], q[0]] : q; };
    const used = new Set([id]); const chain: Seg[] = [{ e: e0, rev: false }]; let closed = false;
    const next = (p: string): Seg | null => {
      const js = this.joined(p), c = this.s.ents.filter(e => !used.has(e.id) && (e.type === 'line' || e.type === 'arc') && !!e.cons === !!e0.cons && (e.type === 'line' ? e.p : e.p.slice(1)).some(q => js.includes(q)));
      if (c.length !== 1) return null; used.add(c[0].id);
      const q = c[0].type === 'line' ? c[0].p : c[0].p.slice(1); return { e: c[0], rev: !js.includes(q[0]) };
    };
    for (;;) { const g = next(ends(chain[chain.length - 1])[1]); if (!g) break; chain.push(g); }
    if (chain.length > 1 && this.joined(ends(chain[chain.length - 1])[1]).includes(ends(chain[0])[0])) closed = true;
    else for (;;) { const js = ends(chain[0])[0]; const g = next(js); if (!g) break; chain.unshift({ e: g.e, rev: !g.rev }); }
    // positive offset is to the left of travel
    const at0 = closest(this.s, e0, side).at;
    const i0 = chain.findIndex(g => g.e.id === id), rev0 = chain[i0].rev;
    const dir0 = e0.type === 'line' ? unit(sub(this.at(e0.p[1]), this.at(e0.p[0]))) : unit(perp(sub(at0, this.at(e0.p[0]))));
    const sgn = (dot(perp(dir0), sub(side, at0)) > 0 ? 1 : -1) * (rev0 ? -1 : 1), k = d * sgn;
    type Off = { g: Seg; t: 'l'; a: V2; b: V2 } | { g: Seg; t: 'c'; c: V2; r: number; a: V2; b: V2 };
    const offs: Off[] = [];
    for (const g of chain) {
      const [A, B] = ends(g).map(this.at);
      if (g.e.type === 'line') { const n = mul(perp(unit(sub(B, A))), k); offs.push({ g, t: 'l', a: add(A, n), b: add(B, n) }); }
      else { const c = this.at(g.e.p[0]), r = g.e.r! + (g.rev ? k : -k); if (r <= 1e-6) return null; offs.push({ g, t: 'c', c, r, a: add(c, mul(unit(sub(A, c)), r)), b: add(c, mul(unit(sub(B, c)), r)) }); }
    }
    const tmp = new Draft({ pts: {}, ents: [], cons: [] });
    const full = (o: Off) => o.t === 'l' ? tmp.line(o.a, o.b) : tmp.circle(o.c, o.r);
    for (let i = 0; i < offs.length - (closed ? 0 : 1); i++) {
      const p = offs[i], q = offs[(i + 1) % offs.length]; if (dist(p.b, q.a) < 1e-7) continue;
      const m = mid(p.b, q.a); let hits: V2[];
      const a = full(p), b = full(q);
      hits = b.type === 'line' && a.type !== 'line' ? intersect(tmp.s, b, a, true) : a.type === 'line' && b.type === 'line'
        ? (() => { const u = sub(p.b, p.a), v = sub(q.b, q.a), x = cross(u, v); return Math.abs(x) < 1e-9 ? [] : [add(p.a, mul(u, cross(sub(q.a, p.a), v) / x))]; })()
        : intersect(tmp.s, a, b, true);
      if (!hits.length) return null;
      const h = hits.sort((x, y) => dist(x, m) - dist(y, m))[0]; p.b = h; q.a = h;
    }
    for (const o of offs) if (o.t === 'l' && dot(sub(o.b, o.a), sub(this.at(ends(o.g)[1]), this.at(ends(o.g)[0]))) <= 0) return null;
    const made = offs.map(o => {
      const [s, f] = o.g.rev ? [o.b, o.a] : [o.a, o.b];
      const n = o.t === 'l' ? this.line(s, f, !!o.g.e.cons) : this.arc(o.c, s, f); if (o.t === 'c' && o.g.e.cons) n.cons = true;
      if (o.t === 'l') this.con('parallel', [o.g.e.id, n.id]); else this.con('coincident', [o.g.e.p[0], n.p[0]]);
      return { n, g: { e: n, rev: o.g.rev } as Seg };
    });
    for (let i = 0; i < made.length - (closed ? 0 : 1); i++) this.con('coincident', [ends(made[i].g)[1], ends(made[(i + 1) % made.length].g)[0]]);
    const ml = made[i0].n;
    for (let i = 0; i < made.length; i++) if (i !== i0) this.con('sameoff', [chain[i].e.id, made[i].n.id, e0.id, ml.id]);
    if (ml.type === 'line') return this.con('ll', [ml.id, e0.id], { v: d, at: add(mid(this.at(ml.p[0]), this.at(ml.p[1])), mul(unit(sub(side, at0)), d)) });
    return this.con('radius', [ml.id], { v: ml.r!, at: side });
  }
  toggleConstruction(ids: string[]) {
    const es = this.s.ents.filter(e => ids.includes(e.id)), on = !es.every(e => e.cons);
    for (const e of es) if (on) e.cons = true; else delete e.cons;
  }
}
export const allPts = (s: SketchData) => [ORIGIN, ...Object.keys(s.pts)];
export { isDim };
