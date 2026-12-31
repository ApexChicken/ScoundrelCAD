import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import init from 'replicad-opencascadejs';
import { Kernel } from '../src/kernel/kernel';
import { Draft } from '../src/core/edit';
import { emptySketch, newDoc, type Doc, type EvalResult, type Feature, type SketchData, type TopoRef } from '../src/core/types';
let k: Kernel;
beforeAll(async () => { k = new Kernel(await (init as any)({ wasmBinary: fs.readFileSync(createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')) , print: () => {} })); });
const sk = (id: string, f: (d: Draft) => void, plane: any = { kind: 'plane', id: 'top' }): Feature => { const d = new Draft(emptySketch()); f(d); return { id, name: id, type: 'sketch', plane, data: d.s as SketchData }; };
const ex = (id: string, sketch: string, depth: string, o: any = {}): Feature => ({ id, name: id, type: 'extrude', profiles: [{ sketch }], op: 'add', end: 'blind', depth, ...o });
const doc = (...features: Feature[]): Doc => ({ ...newDoc(), features });
const good = (r: EvalResult) => { expect(r.errors).toEqual({}); return r; };
const face = (r: EvalResult, name: string): TopoRef => { const f = r.bodies[0].faces.find(f => f.name === name)!; expect(f, name + ' in ' + r.bodies[0].faces.map(f => f.name)).toBeTruthy(); return { kind: 'face', name, at: f.at }; };
const top = (r: EvalResult): TopoRef => ({ kind: 'edge', ...(({ name, at }) => ({ name, at }))(r.bodies[0].edges.filter(e => e.kind === 'line').sort((a, b) => b.at[2] - a.at[2] || b.at[0] - a.at[0])[0]) });

describe('kernel', () => {
  it('finds regions among crossing curves and ignores loose ends', () => {
    const r = good(k.evaluate(doc(sk('s', d => { d.cornerRect([0, 0], [20, 10]); d.circle([20, 5], 3); d.line([-5, 5], [5, 5]); d.circle([5, 5], 1); d.line([40, 0], [50, 0]); }))));
    const a = r.sketches[0].regions.map(x => x.area).sort((a, b) => a - b); const half = Math.PI * 4.5;
    expect(a.length).toBe(4); expect(a[0]).toBeCloseTo(Math.PI, 3); expect(a[1]).toBeCloseTo(half, 3); expect(a[3]).toBeCloseTo(200 - half - Math.PI, 3);
  });
  it('extrudes on all standard planes in the right direction', () => {
    for (const [p, ax, s] of [['top', 2, 1], ['front', 1, -1], ['right', 0, 1]] as const) { const r = good(k.evaluate(doc(sk('s', d => d.cornerRect([0, 0], [20, 10]), { kind: 'plane', id: p }), ex('e', 's', '5')))); expect(r.bodies[0].volume).toBeCloseTo(1000); expect(Math.max(...r.bodies[0].verts.map(v => v.at[ax] * s))).toBeCloseTo(5); }
  });
  it('cuts, fillets, and keeps references when dimensions change', () => {
    const mk = (w: number, x: Feature[] = []) => doc(sk('s', d => { let i = 0; for (const e of d.cornerRect([0, 0], [w, 20])) e.id = 'L' + i++; }), ex('e', 's', '10'), ...x);
    const r0 = good(k.evaluate(mk(40))); const onTop: any = face(r0, 'e:end');
    const hole = [sk('s2', d => { d.circle([10, 10], 4).id = 'C'; }, onTop), ex('h', 's2', '1', { op: 'remove', end: 'all', flip: true })];
    const r1 = good(k.evaluate(mk(40, hole))); expect(r1.bodies[0].volume).toBeCloseTo(8000 - Math.PI * 160, 1);
    const fil: Feature = { id: 'f', name: 'f', type: 'fillet', edges: [top(r1), { kind: 'edge', ...(e => ({ name: e.name, at: e.at }))(r1.bodies[0].edges.find(e => e.kind === 'circle' && e.at[2] > 9)!) }], radius: '1' };
    good(k.evaluate(mk(40, [...hole, fil])));
    const r2 = good(k.evaluate(mk(90, [...hole, fil]))); const v = 90 * 200 - Math.PI * 160; expect(r2.bodies[0].volume).toBeLessThan(v); expect(r2.bodies[0].volume).toBeGreaterThan(v - 60);
    const bad = k.evaluate(mk(40, [...hole, { ...fil, radius: '30' } as Feature])); expect(bad.errors.f).toMatch(/smaller/); expect(bad.bodies.length).toBe(1);
  });
  it('merges coplanar faces when adding', () => {
    const r = good(k.evaluate(doc(sk('a', d => d.cornerRect([0, 0], [10, 10])), ex('e', 'a', '5'), sk('b', d => d.cornerRect([10, 0], [20, 10])), ex('g', 'b', '5')))); expect(r.bodies.length).toBe(1); expect(r.bodies[0].faces.length).toBe(6);
  });
  it('revolves, shells, chamfers', () => {
    let ln = ''; const s = sk('s', d => { d.cornerRect([5, 0], [10, 20]); ln = d.line([0, 0], [0, 10], true).id; }, { kind: 'plane', id: 'front' });
    const rv = (o = {}): Feature => ({ id: 'r', name: 'r', type: 'revolve', profiles: [{ sketch: 's' }], op: 'new', axis: { kind: 'sketchline', sketch: 's', ent: ln }, full: true, angle: '90', ...o });
    expect(good(k.evaluate(doc(s, rv()))).bodies[0].volume).toBeCloseTo(Math.PI * 75 * 20, 1); expect(good(k.evaluate(doc(s, rv({ full: false })))).bodies[0].volume).toBeCloseTo(Math.PI * 75 * 5, 1);
    const b = [sk('s', d => d.cornerRect([0, 0], [30, 20])), ex('e', 's', '10')], r = good(k.evaluate(doc(...b)));
    expect(good(k.evaluate(doc(...b, { id: 'h', name: '', type: 'shell', faces: [face(r, 'e:end')], thick: '1' }))).bodies[0].volume).toBeCloseTo(6000 - 28 * 18 * 9, 2);
    expect(good(k.evaluate(doc(...b, { id: 'c', name: '', type: 'chamfer', edges: [top(r)], dist: '2' }))).bodies[0].volume).toBeCloseTo(6000 - 2 * r.bodies[0].edges.find(e => e.name === top(r).name)!.len, 2);
  });
  it('patterns and mirrors features and parts', () => {
    const b = [sk('s', d => d.cornerRect([-50, -50], [50, 50])), ex('e', 's', '5'), sk('p', d => d.circle([30, 0], 4)), ex('h', 'p', '5', { op: 'remove' })];
    const V = (n: number) => 50000 - n * Math.PI * 80;
    const base = { name: '', what: 'feature' as const, features: ['h'], op: 'add' as const };
    expect(good(k.evaluate(doc(...b, { ...base, id: 'c', type: 'circular', axis: { kind: 'axis', id: 'z' }, angle: '360', count: '6', equal: true }))).bodies[0].volume).toBeCloseTo(V(6), 1);
    expect(good(k.evaluate(doc(...b, { ...base, id: 'c', type: 'mirror', plane: { kind: 'plane', id: 'right' } }))).bodies[0].volume).toBeCloseTo(V(2), 1);
    const lin: any = { ...base, id: 'l', type: 'linear', dir: { kind: 'axis', id: 'x' }, flip: true, dist: '15', count: '3', second: true, dir2: { kind: 'axis', id: 'y' }, dist2: '15', count2: '2' };
    expect(good(k.evaluate(doc(...b, lin))).bodies[0].volume).toBeCloseTo(V(6), 1);
    const r = good(k.evaluate(doc(...b, { ...lin, what: 'part', op: 'new', second: false, dist: '120', count: '3' }))); expect(r.bodies.length).toBe(3); expect(new Set(r.bodies.map(b => b.id)).size).toBe(3);
    const m = good(k.evaluate(doc(sk('s', d => d.cornerRect([0, 0], [10, 10])), ex('e', 's', '5'), { ...base, id: 'm', type: 'mirror', what: 'part', plane: { kind: 'plane', id: 'right' } } as Feature))); expect(m.bodies.length).toBe(1); expect(m.bodies[0].volume).toBeCloseTo(1000);
  });
  it('outward normals, exports, ellipse and spline', () => {
    const d = doc(sk('s', d => { d.ent('ellipse', [[0, 0], [10, 3]], 14); const a = d.ent('spline', [[40, 0], [50, 10], [60, 0]]); const l = d.line([60, 0], [40, 0]); d.con('coincident', [a.p[0], l.p[1]]); }), ex('e', 's', '6', { end: 'symmetric' }));
    const r = good(k.evaluate(d)); expect(r.bodies.length).toBe(2); expect(r.bodies[0].volume).toBeCloseTo(Math.PI * Math.hypot(10, 3) * 14 * 6, 1);
    for (const b of r.bodies) { let v = 0; for (let i = 0; i < b.idx.length; i += 3) { const [p, q, s] = [0, 1, 2].map(j => [...b.pos.slice(b.idx[i + j] * 3, b.idx[i + j] * 3 + 3)]); v += (p[0] * (q[1] * s[2] - q[2] * s[1]) - p[1] * (q[0] * s[2] - q[2] * s[0]) + p[2] * (q[0] * s[1] - q[1] * s[0])) / 6; } expect(Math.abs(v / b.volume - 1)).toBeLessThan(0.01); }
    expect(k.step3d(d)).toMatch(/^ISO-10303-21/); expect(k.stl(d).length).toBeGreaterThan(1000);
  });
});
describe('STEP files brought in', () => {
  const imp = (file = 'x1'): Feature => ({ id: 'i1', name: 'Import 1', type: 'import', file, from: 'a.step' }); let text = '';
  it('a saved file comes back the same size, and takes features', () => {
    const d = doc(sk('s', d => { d.cornerRect([0, 0], [40, 20]); }), ex('e', 's', '10'), sk('t', d => { d.circle([60, 0], 5); }), ex('g', 't', '5', { op: 'new' })); text = k.step3d(d); k.file('x1', text); const r = good(k.evaluate({ ...doc(imp()), id: 'imp' })); expect(r.bodies.map(b => Math.round(b.volume)).sort((a, b) => b - a)).toEqual([8000, 393]);
    const b = r.bodies.find(b => b.volume > 1000)!, e = b.edges.find(e => e.kind === 'line')!, f = good(k.evaluate({ ...doc(imp(), { id: 'f', name: 'f', type: 'fillet', edges: [{ kind: 'edge', name: e.name, at: e.at }], radius: '2' }), id: 'imp' })); expect(f.bodies.find(x => x.id === b.id)!.volume).toBeLessThan(8000); });
  it('sizes in other units come in at their real size', () => { const inch = text.replace(/SI_UNIT\(\.MILLI\.,\.METRE\.\)/, 'SI_UNIT(.CENTI.,.METRE.)'); expect(inch).not.toBe(text); k.file('x2', inch); expect(Math.round(Math.max(...good(k.evaluate({ ...doc(imp('x2')), id: 'cm' })).bodies.map(b => b.volume)))).toBe(8000000); });
  it('damaged, empty and missing files say so', () => { k.file('x3', 'ISO-10303-21;\nHEADER;\nnonsense'); expect(k.evaluate({ ...doc(imp('x3')), id: 'bad' }).errors.i1).toMatch(/STEP|solid parts/); expect(k.evaluate({ ...doc(imp('nope')), id: 'bad' }).errors.i1).toMatch(/missing/); });
});
