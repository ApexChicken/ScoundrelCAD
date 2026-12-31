import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import init from 'replicad-opencascadejs';
import { Kernel } from '../src/kernel/kernel';
import { Draft } from '../src/core/edit';
import { emptySketch, newDoc, type Doc, type EvalResult, type Feature, type TopoRef } from '../src/core/types';
let k: Kernel;
beforeAll(async () => { k = new Kernel(await (init as any)({ wasmBinary: fs.readFileSync(createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')), print: () => {} })); });
const P = (id: string) => ({ kind: 'plane' as const, id });
const sk = (id: string, f: (d: Draft) => void, plane: any = P('top')): Feature => { const d = new Draft(emptySketch()); f(d); return { id, name: id, type: 'sketch', plane, data: d.s }; };
const box = (id: string, w: number, d: number, h: string, at: [number, number] = [0, 0], o: any = {}): Feature[] => [sk('s' + id, q => { q.cornerRect(at, [at[0] + w, at[1] + d]).forEach((e, i) => { e.id = 'L' + i; }); }), { id, name: id, type: 'extrude', profiles: [{ sketch: 's' + id }], op: 'add', end: 'blind', depth: h, ...o }];
const F = (o: any): Feature => ({ name: o.id, op: 'add', ...o });
const doc = (...features: Feature[]): Doc => ({ ...newDoc(), features });
const good = (r: EvalResult) => { expect(r.errors).toEqual({}); return r; }, run = (...f: Feature[]) => good(k.evaluate(doc(...f)));
const vol = (r: EvalResult) => r.bodies.reduce((s, b) => s + b.volume, 0);
const face = (r: EvalResult, name: string): TopoRef => { const f = r.bodies.flatMap(b => b.faces).find(f => f.name === name)!; expect(f, name + ' in ' + r.bodies.flatMap(b => b.faces.map(f => f.name))).toBeTruthy(); return { kind: 'face', name, at: f.at }; };
const zmax = (r: EvalResult) => Math.max(...r.bodies.flatMap(b => b.verts.map(v => v.at[2])));

describe('new features', () => {
  it('uses variables in sketches and features', () => {
    const d = { ...doc(...box('e', 20, 10, '#t*2')), variables: [{ id: 'v', name: 't', expr: '4', kind: 'length' as const }] }; expect(vol(good(k.evaluate(d)))).toBeCloseTo(1600); d.variables = [{ ...d.variables[0], expr: '5' }]; expect(vol(good(k.evaluate(d)))).toBeCloseTo(2000); d.variables = []; expect(k.evaluate(d).errors.e).toMatch(/#t/);
  });
  it('cuts holes of each kind', () => {
    const b = box('e', 60, 40, '20'), r = run(...b), pts = sk('p', d => { d.ent('point', [[15, 20]]); d.ent('point', [[45, 20]]); }, face(r, 'e:end'));
    const H = (o: any) => F({ id: 'h', type: 'hole', spots: [{ sketch: 'p' }], style: 'simple', end: 'all', size: '', dia: '6', depth: '10', cbDia: '11', cbDepth: '6', csDia: '12', csAngle: '90', ...o }), hole = Math.PI * 9 * 20;
    expect(vol(run(...b, pts, H({})))).toBeCloseTo(48000 - 2 * hole, 1);
    expect(vol(run(...b, pts, H({ end: 'blind', tip: false })))).toBeCloseTo(48000 - hole, 1); expect(vol(run(...b, pts, H({ end: 'blind' })))).toBeLessThan(48000 - hole - 20);
    expect(vol(run(...b, pts, H({ style: 'cbore' })))).toBeCloseTo(48000 - 2 * (Math.PI * 30.25 * 6 + Math.PI * 9 * 14), 1);
    expect(vol(run(...b, pts, H({ style: 'csink' })))).toBeCloseTo(48000 - 2 * (Math.PI / 3 * 3 * (36 + 18 + 9) + Math.PI * 9 * 17), 1);
    expect(k.evaluate(doc(...b, pts, H({ flip: true }))).errors.h).toMatch(/flipping/); expect(k.evaluate(doc(...b, pts, H({ style: 'cbore', cbDia: '5' }))).errors.h).toMatch(/wider/);
    const one = run(...b, pts, H({ spots: [{ sketch: 'p', pt: Object.keys((pts as any).data.pts)[0] }] })); expect(vol(one)).toBeCloseTo(48000 - hole, 1);
    const names = run(...b, pts, H({ style: 'cbore' })).bodies[0].faces.map(f => f.name); expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]); expect(names.some(n => /:n\d/.test(n))).toBe(false);
    const pat = run(...b, pts, H({ spots: [{ sketch: 'p', pt: Object.keys((pts as any).data.pts)[0] }] }), F({ id: 'l', type: 'linear', what: 'feature', features: ['h'], dir: { kind: 'axis', id: 'x' }, dist: '10', count: '3', dir2: null, dist2: '1', count2: '2' })); expect(vol(pat)).toBeCloseTo(48000 - 3 * hole, 1);
  });
  it('sweeps along straight, bent and curved paths', () => {
    const prof = sk('a', d => { d.circle([0, 0], 3); d.circle([0, 0], 2); }, P('front')), ring = { sketch: 'a', ents: undefined as any };
    const path = (f: (d: Draft) => void) => sk('b', f), S = (o: any = {}) => F({ id: 'w', type: 'sweep', profiles: [ring], path: [{ sketch: 'b' }], ...o });
    const area = Math.PI * 9;
    expect(vol(run(prof, path(d => d.line([0, 0], [0, 30])), S()))).toBeCloseTo(area * 30, 1);
    expect(vol(run(prof, path(d => d.line([0, 30], [0, 0])), S()))).toBeCloseTo(area * 30, 1);
    const L = run(prof, path(d => { const a = d.line([0, 0], [0, 30]); d.line([0, 30], [20, 30]); void a; }), S()); expect(vol(L)).toBeCloseTo(area * 50, 0);
    const c = run(prof, path(d => { d.arc3([0, 0], [20, 20], [20 - 20 * Math.SQRT1_2, 20 * Math.SQRT1_2]); }), S()); expect(vol(c) / (area * Math.PI * 10)).toBeCloseTo(1, 2);
    const only = k.evaluate(doc(prof)).sketches[0].regions.find(r => r.ents.length === 2)!; const t = run(prof, path(d => d.line([0, 0], [0, 30])), S({ profiles: [{ sketch: 'a', ents: only.ents, at: only.at }] })); expect(vol(t)).toBeCloseTo(Math.PI * 5 * 30, 1); expect(t.bodies[0].faces.length).toBe(4);
    expect(k.evaluate(doc(prof, path(d => { d.line([0, 0], [0, 10]); d.line([0, 20], [0, 30]); }), S())).errors.w).toMatch(/gap/);
  });
  it('lofts between areas', () => {
    const hi: Feature = { id: 'q', name: 'q', type: 'plane', base: P('top'), dist: '30' };
    const r = run(sk('a', d => d.cornerRect([-10, -10], [10, 10])), hi, sk('b', d => d.cornerRect([-5, -5], [5, 5]), P('q')), F({ id: 'l', type: 'loft', profiles: [{ sketch: 'a' }, { sketch: 'b' }], ruled: true })); expect(vol(r)).toBeCloseTo(30 / 3 * (400 + 100 + 200), 0); expect(r.bodies[0].faces.some(f => f.name === 'l:end')).toBe(true);
    const c = run(sk('a', d => d.cornerRect([-10, -10], [10, 10])), hi, sk('b', d => d.circle([0, 0], 5), P('q')), F({ id: 'l', type: 'loft', profiles: [{ sketch: 'a' }, { sketch: 'b' }] })); expect(vol(c)).toBeGreaterThan(5000); expect(vol(c)).toBeLessThan(8000);
  });
  it('extrudes up to a face, up to the next part, with draft, and from a face', () => {
    const a = box('e', 20, 20, '10'), wall = box('g', 10, 20, '40', [50, 0], { op: 'new' }), r = run(...a, ...wall); const side = face(r, 'e:s:L1'), far = face(r, 'g:s:L3');
    const from = (o: any) => F({ id: 'x', type: 'extrude', profiles: [{ sketch: '', face: side }], end: 'blind', depth: '5', ...o });
    expect(vol(run(...a, ...wall, from({})))).toBeCloseTo(12000 + 5 * 200); expect(vol(run(...a, ...wall, from({ end: 'next' })))).toBeCloseTo(12000 + 30 * 200); expect(vol(run(...a, ...wall, from({ end: 'face', to: far })))).toBeCloseTo(12000 + 30 * 200);
    expect(vol(run(...a, ...wall, from({ op: 'remove', flip: true })))).toBeCloseTo(12000 - 5 * 200); expect(k.evaluate(doc(...a, from({ end: 'next' }))).errors.x).toMatch(/nothing/);
    const pin = sk('c', d => { d.circle([10, 10], 3).id = 'C'; }, P('top')), cyl = F({ id: 'y', type: 'extrude', profiles: [{ sketch: 'c' }], end: 'blind', depth: '30', draft: true, draftAngle: '5' }); const t = 30 * Math.tan(5 * Math.PI / 180), r2 = 3 - t; expect(r2).toBeGreaterThan(0); expect(vol(run(pin, cyl))).toBeCloseTo(Math.PI * 10 * (9 + 3 * r2 + r2 * r2), 0);
    const w = 20 * Math.tan(5 * Math.PI / 180) * 2, up = vol(run(...box('e', 20, 20, '20', [0, 0], { draft: true, draftAngle: '5', draftOut: true }))); expect(up).toBeCloseTo(20 / 3 * (400 + (20 + w) ** 2 + 20 * (20 + w)), 0);
    expect(vol(run(...box('e', 20, 20, '20', [0, 0], { draft: true, draftAngle: '5', end: 'symmetric' })))).toBeLessThan(8000);
    const slope: Feature = { id: 'pl', name: 'pl', type: 'plane', how: 'angle', base: P('top'), dist: '', axis: { kind: 'axis', id: 'x' }, angle: '20' }; const up2: Feature = { id: 'hi', name: 'hi', type: 'plane', base: P('pl'), dist: '30' };
    const s = run(slope, up2, sk('c', d => d.cornerRect([0, 0], [10, 10])), F({ id: 'y', type: 'extrude', profiles: [{ sketch: 'c' }], end: 'face', to: P('hi'), depth: '' })); expect(vol(s)).toBeCloseTo(100 * (30 / Math.cos(20 * Math.PI / 180) + 5 * Math.tan(20 * Math.PI / 180)), 1);
  });
  it('chamfers with two sizes or an angle', () => {
    const b = box('e', 20, 20, '20'), r = run(...b), e = r.bodies[0].edges[0], ch = (o: any) => F({ id: 'c', type: 'chamfer', edges: [{ kind: 'edge', name: e.name, at: e.at }], dist: '4', ...o });
    expect(vol(run(...b, ch({})))).toBeCloseTo(8000 - 160); expect(vol(run(...b, ch({ how: 'two', dist2: '2' })))).toBeCloseTo(8000 - 80); expect(vol(run(...b, ch({ how: 'angle', angle: '30' })))).toBeCloseTo(8000 - 160 * Math.tan(Math.PI / 6), 1);
    const x = (o: any) => run(...b, ch({ how: 'two', dist2: '2', ...o })).bodies[0].verts.map(v => v.at.map(c => c.toFixed(3)).join()).sort().join(';'); expect(x({})).not.toBe(x({ flip: true }));
  });
  it('drafts faces, splits, combines, moves and deletes parts', () => {
    const b = box('e', 20, 20, '20'), r = run(...b); const t = 20 * Math.tan(5 * Math.PI / 180);
    expect(vol(run(...b, F({ id: 'd', type: 'draft', plane: P('top'), faces: [face(r, 'e:s:L0')], angle: '5' })))).toBeCloseTo(8000 - 20 * 20 * t / 2, 1); expect(vol(run(...b, F({ id: 'd', type: 'draft', plane: P('top'), faces: [face(r, 'e:s:L0')], angle: '5', flip: true })))).toBeCloseTo(8000 + 20 * 20 * t / 2, 1);
    const pl: Feature = { id: 'q', name: 'q', type: 'plane', base: P('right'), dist: '5' }, sp = run(...b, pl, F({ id: 'z', type: 'split', parts: [], plane: P('q') })); expect(sp.bodies.map(b => Math.round(b.volume)).sort()).toEqual([2000, 6000]); expect(sp.bodies.every(b => b.faces.some(f => f.name === 'z:cut'))).toBe(true); const ids = sp.bodies.map(b => b.id); expect(new Set(ids).size).toBe(2);
    const two = [...b, pl, F({ id: 'z', type: 'split', parts: [], plane: P('q') })]; expect(run(...two, F({ id: 'j', type: 'combine', how: 'add', parts: ids, tools: [] })).bodies.map(b => Math.round(b.volume))).toEqual([8000]); expect(run(...two, F({ id: 'j', type: 'drop', parts: [ids[0]] })).bodies.length).toBe(1);
    const c = [...box('e', 20, 20, '20'), ...box('g', 10, 10, '40', [5, 5], { op: 'new' })]; const cb = (o: any) => run(...c, F({ id: 'j', type: 'combine', parts: ['e.0'], tools: ['g.0'], how: 'remove', ...o })); expect(vol(cb({}))).toBeCloseTo(6000); expect(vol(cb({ how: 'intersect' }))).toBeCloseTo(2000); expect(cb({ keep: true }).bodies.length).toBe(2);
    const mv = (o: any) => run(...b, F({ id: 'm', type: 'move', parts: ['e.0'], how: 'shift', dx: '0', dy: '0', dz: '7', axis: null, angle: '90', ...o })); expect(zmax(mv({}))).toBeCloseTo(27); expect(mv({ copy: true }).bodies.length).toBe(2); expect(zmax(mv({ how: 'turn', axis: { kind: 'axis', id: 'x' }, angle: '180' }))).toBeCloseTo(0); good(k.evaluate(doc(...b, F({ id: 'm', type: 'move', parts: ['e.0'], how: 'shift', dx: '0', dy: '0', dz: '7', axis: null, angle: '90' }), F({ id: 'f', type: 'fillet', edges: [{ kind: 'edge', name: r.bodies[0].edges[0].name, at: r.bodies[0].edges[0].at }], radius: '2' }))));
  });
  it('places middle, angled and curve planes', () => {
    const f = (o: any) => run({ id: 'p', name: 'p', type: 'plane', base: P('top'), dist: '10' }, F({ id: 'q', type: 'plane', dist: '0', ...o }), sk('s', d => { d.arc3([10, 0], [0, 10], [10 * Math.SQRT1_2, 10 * Math.SQRT1_2]); })).planes[1].frame;
    expect(f({ how: 'mid', base: P('top'), base2: P('p') }).o[2]).toBeCloseTo(5); const m = f({ how: 'mid', base: P('top'), base2: P('right') }).n; expect(m[0]).toBeCloseTo(Math.SQRT1_2); expect(m[2]).toBeCloseTo(Math.SQRT1_2); const a = f({ how: 'angle', base: P('top'), axis: { kind: 'axis', id: 'x' }, angle: '30' }).n; expect(Math.abs(a[1])).toBeCloseTo(.5);
    const s = sk('c', d => { d.line([0, 0], [10, 0]).id = 'L'; }), c = run(s, F({ id: 'q', type: 'plane', how: 'curve', base: null, dist: '', curve: { sketch: 'c', ent: 'L' }, along: '50' })).planes[0].frame; expect(c.o[0]).toBeCloseTo(5); expect(Math.abs(c.n[0])).toBeCloseTo(1);
  });
  it('revolves both ways and measures', () => {
    const s = sk('s', d => { d.cornerRect([5, 0], [10, 10]); }, P('front')), r = run(s, F({ id: 'v', type: 'revolve', profiles: [{ sketch: 's' }], axis: { kind: 'axis', id: 'z' }, full: false, angle: '90', mid: true })); const y = r.bodies[0].verts.map(v => v.at[1]); expect(Math.max(...y)).toBeCloseTo(-Math.min(...y));
    const d = doc(...box('e', 20, 20, '10'), ...box('g', 10, 10, '10', [50, 0], { op: 'new' })), q = good(k.evaluate(d)), m = k.measure(d, [{ body: 'e.0' }, { body: 'g.0' }]); expect(m.gap!.d).toBeCloseTo(30); expect(m.parts[0].volume).toBeCloseTo(4000); expect(m.parts[0].c.map(c => +c.toFixed(6))).toEqual([10, 10, 5]); expect(m.parts[0].area).toBeCloseTo(1600); expect(k.measure(d, [face(q, 'e:s:L1'), { kind: 'vertex', name: 'v', at: [50, 0, 10] }]).gap!.d).toBeCloseTo(30);
  });
  it('transforms parts every way', () => {
    const b = [...box('e', 20, 20, '20'), sk('ln', d => { const l = d.line([0, 0], [30, 40]); l.id = 'G'; l.p.forEach((p, i) => { d.s.pts['g' + i] = d.s.pts[p]; delete d.s.pts[p]; }); l.p = ['g0', 'g1']; })], r = run(...b), M = (o: any) => F({ id: 'm', type: 'move', parts: ['e.0'], dx: '0', dy: '0', dz: '0', axis: null, angle: '90', ...o }), at = (r: EvalResult, i: number, k: number) => Math[k ? 'max' : 'min'](...r.bodies[r.bodies.length - 1].verts.map(v => v.at[i])), G = { kind: 'sketchline', sketch: 'ln', ent: 'G' };
    const l = run(...b, M({ how: 'line', dir: G })); expect(at(l, 0, 0)).toBeCloseTo(30); expect(at(l, 1, 0)).toBeCloseTo(40); const h = run(...b, M({ how: 'line', dir: G, own: false, dist: '10', flip: true })); expect(at(h, 0, 0)).toBeCloseTo(-6); expect(at(h, 1, 0)).toBeCloseTo(-8);
    const c = r.bodies[0].verts.find(v => v.at.every(x => Math.abs(x - 20) < 1e-6))!, V = { kind: 'vertex', name: c.name, at: c.at }, p = run(...b, M({ how: 'points', from: V, onto: { sketch: 'ln', pt: 'O' } })); expect(at(p, 2, 1)).toBeCloseTo(0); expect(at(p, 0, 0)).toBeCloseTo(-20);
    // the picked corner is still found after the part changes size
    const big = box('e', 25, 25, '25'), q = run(...big, b[2], M({ how: 'points', from: V, onto: { sketch: 'ln', pt: 'g1' } })); expect(at(q, 0, 1)).toBeCloseTo(30); expect(at(q, 2, 1)).toBeCloseTo(0);
    const s = run(...b, M({ how: 'scale', factor: '1/2' })); expect(vol(s)).toBeCloseTo(1000); const t = run(...b, M({ how: 'scale', factor: '2', about: V, copy: true })); expect(t.bodies.length).toBe(2); expect(vol(t)).toBeCloseTo(8000 * 9); expect(at(t, 0, 0)).toBeCloseTo(-20);
    const cp = run(...b, M({ how: 'copy' })); expect(cp.bodies.map(b => Math.round(b.volume))).toEqual([8000, 8000]); const e = s.bodies[0].edges[0]; run(...b, M({ how: 'scale', factor: '1/2' }), F({ id: 'f', type: 'fillet', edges: [{ kind: 'edge', name: e.name, at: e.at }], radius: '1' }));
    expect(k.evaluate(doc(...b, M({ how: 'line', dir: { kind: 'axis', id: 'x' } }))).errors.m).toMatch(/no length/); expect(k.evaluate(doc(...b, M({ how: 'points' }))).errors.m).toMatch(/Pick the point/);
  });
  it('makes solids from conics', () => {
    // rho 0.5 is a parabola: the area under it is two thirds of its triangle. At sqrt(2) - 1 it is a quarter circle
    const C = (rho: number, pts: any) => run(sk('c', d => { const e = d.ent('conic', pts, rho), l = d.line(pts[1], pts[0]); d.con('coincident', [e.p[1], l.p[0]]); d.con('coincident', [e.p[0], l.p[1]]); }), F({ id: 'x', type: 'extrude', op: 'new', profiles: [{ sketch: 'c' }], end: 'blind', depth: '1' }));
    expect(vol(C(.5, [[0, 0], [20, 0], [10, 10]]))).toBeCloseTo(100 * 2 / 3, 4); expect(vol(C(Math.SQRT2 - 1, [[10, 0], [0, 10], [10, 10]]))).toBeCloseTo(100 * (Math.PI / 4 - .5), 4);
  });
});
