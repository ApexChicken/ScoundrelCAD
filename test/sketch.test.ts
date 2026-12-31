import { describe, expect, it } from 'vitest';
import { Draft } from '../src/core/edit';
import { analyse, isRedundant, measure, solve } from '../src/core/solver';
import { evalExpr } from '../src/core/units';
import { emptySketch, type SketchData, type V2 } from '../src/core/types';
import { dist } from '../src/core/geom';
const ok = (s: SketchData) => { const r = solve(s); expect(r.ok).toBe(true); return r.data; };

describe('expressions', () => {
  it.each([['25', 25], ['1 in', 25.4], ['1/2 in', 12.7], ['(10+5)*2', 30], ['3mm + 1in', 28.4], ['10 + 1in', 35.4], ['-4', -4], ['2^3', 8], ['sqrt(9)', 3]])('%s', (s, v) => expect(evalExpr(s, 'length')).toBeCloseTo(v, 9));
  it('uses the document unit', () => expect(evalExpr('2', 'length', 'in')).toBeCloseTo(50.8));
  it('angles', () => expect(evalExpr('90', 'angle')).toBeCloseTo(Math.PI / 2));
  it('rejects nonsense', () => { for (const s of ['', '1+', 'abc', '1/0', '(2', 'constructor']) expect(evalExpr(s, 'length')).toBeNull(); });
});
describe('solver', () => {
  it('fully defines a dimensioned rectangle', () => {
    const d = new Draft(emptySketch()); const l = d.cornerRect([1, 2], [30, 17]);
    expect(analyse(d.s).dof).toBe(4);
    d.con('coincident', ['O', l[0].p[0]]); d.con('dist', l[0].p, { v: 40 }); d.con('dist', l[1].p, { v: 25 });
    const s = ok(d.s), a = analyse(s);
    expect(a.dof).toBe(0); expect(a.fixed.has(l[2].id)).toBe(true);
    expect(s.pts[l[2].p[0]][0]).toBeCloseTo(40); expect(s.pts[l[2].p[0]][1]).toBeCloseTo(25);
    expect(isRedundant(s, { id: 'x', type: 'dist', refs: l[2].p, v: 40 })).toBe(true);
    expect(solve({ ...s, cons: [...s.cons, { id: 'x', type: 'dist', refs: l[2].p, v: 50 }] }).ok).toBe(false);
  });
  it('reports per-entity freedom', () => {
    const d = new Draft(emptySketch()); const a = d.line([0, 0], [10, 0]); d.con('coincident', ['O', a.p[0]]); d.con('horizontal', [a.id]); d.con('dist', a.p, { v: 10 });
    const b = d.line([20, 0], [30, 5]); const r = analyse(d.s); expect(r.fixed.has(a.id)).toBe(true); expect(r.fixed.has(b.id)).toBe(false); expect(r.dof).toBe(4);
  });
  it('drags with constraints held', () => {
    const d = new Draft(emptySketch()); const l = d.centerRect([0, 0], [10, 5]); d.con('coincident', ['O', l.center]);
    const p = l.l[2].p[0]; const r = solve(d.s, { drag: { [p]: [20, 9] } });
    expect(r.ok).toBe(true); expect(dist(r.data.pts[p], [20, 9])).toBeLessThan(1e-3); expect(r.data.pts[l.l[0].p[0]][0]).toBeCloseTo(-20, 2);
  });
  it('slot, polygon', () => {
    const d = new Draft(emptySketch()); const s = d.slot([0, 0], [30, 0], 5); d.con('diameter', [s.e1.id], { v: 16 }); d.con('dist', s.mid.p, { v: 50 });
    let r = ok(d.s); expect(analyse(r).dof).toBe(3); expect(r.ents.find(e => e.id === s.e2.id)!.r).toBeCloseTo(8);
    for (const outer of [false, true]) {
      const q = new Draft(emptySketch()); const h = q.polygon([0, 0], [10, 0], 6, outer); q.con('diameter', [h.k.id], { v: 30 }); r = ok(q.s);
      expect(analyse(r).dof).toBe(3); expect(dist(r.pts[h.l[0].p[0]], r.pts[h.l[0].p[1]])).toBeCloseTo(outer ? 30 / Math.sqrt(3) : 15);
    }
  });
  it('tangency between circles and lines', () => {
    const d = new Draft(emptySketch()); const c = d.circle([0, 0], 5), k = d.circle([14, 1], 6), l = d.line([-10, 7], [20, 8]);
    d.con('tangent', [c.id, k.id]); d.con('tangent', [l.id, c.id]); d.con('tangent', [l.id, k.id]);
    const s = ok(d.s); const [a, b] = [s.ents[0], s.ents[1]]; expect(dist(s.pts[a.p[0]], s.pts[b.p[0]])).toBeCloseTo(a.r! + b.r!);
  });
  it('angles keep their side', () => {
    const d = new Draft(emptySketch()); const a = d.line([0, 0], [10, 0]), b = d.line([0, 0], [8, 6]); d.con('fix', [a.id]); d.con('coincident', [a.p[0], b.p[0]]);
    d.con('angle', [a.id, b.id], { v: Math.PI / 3, k: 0 }); const s = ok(d.s); const p = s.pts[b.p[1]]; expect(Math.atan2(p[1], p[0])).toBeCloseTo(Math.PI / 3); expect(measure(s, d.s.cons.at(-1)!)).toBeCloseTo(Math.PI / 3);
  });
  it('solves a big pattern quickly', () => {
    const d = new Draft(emptySketch()); const c = d.circle([0, 0], 2); d.con('coincident', ['O', c.p[0]]);
    const r = d.linear([c.id], [10, 0], 8, [0, 10], 6); d.con('hdist', r.a!, { v: 12 }); d.con('horizontal', r.a!); d.con('vertical', r.b!); d.con('vdist', r.b!, { v: 9 }); d.con('diameter', [c.id], { v: 5 });
    const t = performance.now(), s = ok(d.s), a = analyse(s); expect(performance.now() - t).toBeLessThan(600);
    expect(a.dof).toBe(0); const xs = s.ents.map(e => s.pts[e.p[0]]); expect(Math.max(...xs.map(x => x[0]))).toBeCloseTo(84); expect(Math.max(...xs.map(x => x[1]))).toBeCloseTo(45); expect(s.ents.every(e => Math.abs(e.r! - 2.5) < 1e-6)).toBe(true);
  });
});
describe('edits', () => {
  it('trims a line in the middle and at the end', () => {
    const d = new Draft(emptySketch()); const a = d.line([0, 0], [30, 0]); d.line([10, -5], [10, 5]); d.line([20, -5], [20, 5]);
    d.trim(a.id, [15, 0]); expect(d.s.ents.length).toBe(4); ok(d.s);
    d.trim(a.id, [5, 0]); expect(d.s.ents.length).toBe(3);
  });
  it('trims a circle to an arc on the right side', () => {
    const d = new Draft(emptySketch()); const c = d.circle([0, 0], 10); d.line([-20, 0], [20, 0]); d.trim(c.id, [0, 10]);
    const e = d.s.ents[0]; expect(e.type).toBe('arc'); expect(d.s.pts[e.p[1]][0]).toBeCloseTo(-10); expect(d.s.pts[e.p[2]][0]).toBeCloseTo(10); ok(d.s);
  });
  it('extends to the next curve', () => { const d = new Draft(emptySketch()); const a = d.line([0, 0], [5, 0]); d.line([10, -5], [10, 5]); expect(d.extend(a.id, [4, 0])).toBe(true); expect(d.s.pts[a.p[1]][0]).toBeCloseTo(10); });
  it('fillets a rectangle corner and stays solvable', () => {
    const d = new Draft(emptySketch()); const l = d.cornerRect([0, 0], [40, 20]); for (const e of l) expect(d.fillet(e.p[0], 3)).toBeTruthy();
    expect(d.s.ents.length).toBe(8); const s = ok(d.s); expect(s.ents.filter(e => e.type === 'arc').every(e => Math.abs(e.r! - 3) < 1e-6)).toBe(true);
  });
  it('keeps overall sizes when a corner is rounded', () => {
    const d = new Draft(emptySketch()); const l = d.cornerRect([0, 0], [40, 20]); d.con('coincident', ['O', l[0].p[0]]); d.con('dist', l[0].p, { v: 40 }); d.con('dist', l[1].p, { v: 20 }); for (const p of [l[0].p[0], l[1].p[0], l[2].p[0]]) d.fillet(p, 4);
    const w = d.s.cons.find(c => c.type === 'dist')!; w.v = 60; const s = ok(d.s); expect(analyse(s).dof).toBe(0); expect(Math.max(...Object.values(s.pts).map(p => p[0]))).toBeCloseTo(60);
  });
  it('mirrors, and the copy follows', () => {
    const d = new Draft(emptySketch()); const ax = d.line([0, -10], [0, 10], true); d.con('fix', [ax.id]); const a = d.arc([10, 0], [15, 0], [10, 5]), l = d.line([15, 0], [15, -5]); d.con('coincident', [a.p[1], l.p[0]]);
    const ids = d.mirror([a.id, l.id], ax.id); expect(ids.length).toBe(2);
    const r = solve(d.s, { drag: { [l.p[1]]: [18, -9] } }); expect(r.ok).toBe(true); const m = r.data.ents.find(e => e.id === ids[1])!; expect(r.data.pts[m.p[1]][0]).toBeCloseTo(-r.data.pts[l.p[1]][0], 5);
  });
  it('circular pattern follows the seed', () => {
    const d = new Draft(emptySketch()); const c = d.circle([20, 0], 3); d.circular([c.id], 'O', 6); d.con('dist', ['O', c.p[0]], { v: 30 }); const s = ok(d.s);
    expect(s.ents.length).toBe(6); expect(s.ents.every(e => Math.abs(dist(s.pts[e.p[0]], [0, 0]) - 30) < 1e-6)).toBe(true);
  });
  it.each([[3, [20, 25]], [3, [20, 15]]] as [number, V2][])('offsets a rounded rectangle', (dd, side) => {
    const d = new Draft(emptySketch()); const l = d.cornerRect([0, 0], [40, 20]); for (const e of l) d.fillet(e.p[0], 5);
    const c = d.offset(l[2].id, dd, side)!; expect(c).toBeTruthy(); expect(d.s.ents.length).toBe(16); c.v = 2;
    const s = ok(d.s); const arcs = s.ents.filter(e => e.type === 'arc').slice(4); expect(arcs.every(a => Math.abs(a.r! - (side[1] > 20 ? 7 : 3)) < 1e-5)).toBe(true);
  });
  it('deleting keeps neighbours joined', () => { const d = new Draft(emptySketch()); const l = d.cornerRect([0, 0], [4, 4]); d.remove([l[0].id]); expect(d.s.ents.length).toBe(3); expect(Object.keys(d.s.pts).length).toBe(6); });
});
