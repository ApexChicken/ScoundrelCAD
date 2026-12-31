import { describe, expect, it } from 'vitest';
import { Draft } from '../src/core/edit';
import { emptySketch, type V2 } from '../src/core/types';
import { analyse, solve } from '../src/core/solver';
import { closest, conicAt, conicPart, conicRho, conicParam, cross, dist, P, sub } from '../src/core/geom';
const T: V2[] = [[0, 0], [20, 0], [10, 10]], start = () => { const d = new Draft(emptySketch()); return { d, e: d.ent('conic', T, .5) }; };
describe('conics', () => {
  it('measures and splits', () => {
    expect(conicAt(T, .5, .5)).toEqual([10, 5]); expect(conicRho(T, [10, 5])).toBeCloseTo(.5); expect(conicRho(T, conicAt(T, .7, .3))).toBeCloseTo(.7); expect(conicParam(T, conicAt(T, .7, .3))).toBeCloseTo(.3); expect(conicRho(T, [10, -3])).toBeNull();
    const n = conicPart(T, .7, .2, .8); for (const t of [.1, .5, .9]) { const q = conicAt(n.p, n.rho, t); expect(conicRho(T, q)).toBeCloseTo(.7, 8); }
  });
  it('has seven freedoms and takes a rho', () => { const { d, e } = start(); expect(analyse(d.s).dof).toBe(7); d.con('rho', [e.id], { v: .7 }); const r = solve(d.s); expect(r.ok).toBe(true); expect(r.data.ents[0].r).toBeCloseTo(.7); expect(analyse(r.data).dof).toBe(6); d.s.cons[0].v = 1.2; expect(solve(d.s).ok).toBe(false); });
  it('keeps points on the curve, and its ends tangent', () => {
    const { d, e } = start(), p = d.ent('point', [[7, 8]]); d.con('on', [p.p[0], e.id]); d.con('fix', [e.p[0]]); const r = solve(d.s); expect(r.ok).toBe(true); expect(closest(r.data, r.data.ents[0], P(r.data, p.p[0])).d).toBeLessThan(.02);
    const { d: g, e: c } = start(), l = g.line([-10, -2], [0, 0]); g.con('coincident', [l.p[1], c.p[0]]); g.con('tangent', [c.id, l.id]); const s = solve(g.s); expect(s.ok).toBe(true); const Q = (i: string) => P(s.data, i), u = sub(Q(l.p[1]), Q(l.p[0])), v = sub(Q(c.p[2]), Q(c.p[0])); expect(cross(u, v) / dist([0, 0], v)).toBeCloseTo(0);
    const { d: h, e: k } = start(), a = h.arc([-5, 1], [-5, -4], [0, 0]); h.con('coincident', [a.p[2], k.p[0]]); h.con('tangent', [a.id, k.id]); expect(solve(h.s).ok).toBe(true);
  });
  it('trims to pieces that follow the same curve', () => {
    const { d, e } = start(), a = d.line([6, -5], [6, 15]), b = d.line([14, -5], [14, 15]); const before = [.1, .9].map(t => conicAt(T, .5, t)); expect(d.trim(e.id, [10, 5])).toBe(true); const r = solve(d.s); expect(r.ok).toBe(true); const c = r.data.ents.filter(e => e.type === 'conic'); expect(c.length).toBe(2);
    for (const q of before) expect(Math.min(...c.map(e => closest(r.data, e, q).d))).toBeLessThan(.02); expect(P(r.data, c[0].p[1])[0]).toBeCloseTo(6); expect(P(r.data, c[1].p[0])[0]).toBeCloseTo(14); expect(a && b).toBeTruthy(); const m = new Draft(r.data); expect(m.mirror(c.map(e => e.id), a.id).length).toBe(2); expect(solve(m.s).ok).toBe(true);
    const o = start(); o.d.line([6, -5], [6, 15]); o.d.trim(o.e.id, [3, 3]); const s = solve(o.d.s); expect(s.ok).toBe(true); expect(P(s.data, s.data.ents[0].p[1])).toEqual([20, 0]); expect(Object.keys(s.data.pts).length).toBe(5);
  });
});
