import { describe, expect, it } from 'vitest';
import { Draft } from '../src/core/edit';
import { bringTab } from '../src/core/bring';
import { analyse, isRedundant, measure, solve } from '../src/core/solver';
import { addTab, content, filled, tabsOf } from '../src/core/tabs';
import { emptySketch, newDoc, ORIGIN, type Con, type Doc, type Feature, type PartTab } from '../src/core/types';
import { evalVars } from '../src/core/vars';

describe('sizes to the edge of an arc or circle', () => {
  // a shallow arc from (-10,0) to (10,0) with its top at (0,4): the centre is far below the line
  const bow = (turn = false) => { const d = new Draft(emptySketch()), l = turn ? d.line([10, 0], [-10, 0]) : d.line([-10, 0], [10, 0]), a = d.arc3([-10, 0], [10, 0], [0, 4])!; d.con('fix', [l.id]); const j = d.at(a.p[1])[0] > 0; d.con('coincident', [a.p[1], l.p[turn === j ? 0 : 1]]); d.con('coincident', [a.p[2], l.p[turn === j ? 1 : 0]]); return { d, l, a }; };
  const top = (s: any, a: any) => { const e = s.ents.find((e: any) => e.id === a.id); return s.pts[e.p[0]][1] + e.r; };
  for (const turn of [false, true]) it(`the top of an arc above a line${turn ? ', drawn the other way' : ''}`, () => {
    const { d, l, a } = bow(turn), c: Con = { id: '', type: 'pl', refs: [a.p[0], l.id, a.id], rim: [turn ? -1 : 1, 0] }; expect(measure(d.s, c)).toBeCloseTo(4, 9); expect(measure(d.s, { ...c, rim: undefined })).toBeCloseTo(10.5, 9);
    expect(isRedundant(d.s, { ...c, v: 4 })).toBe(false); d.con('pl', c.refs, { rim: c.rim, v: 7 }); const r = solve(d.s); expect(r.ok).toBe(true); expect(top(r.data, a)).toBeCloseTo(7, 7); expect(analyse(r.data).dof).toBe(0); expect(r.data.ents.find(e => e.id === a.id)!.r).toBeCloseTo((100 + 49) / 14, 6); });
  it('near and far edges of a circle, across, up and straight', () => {
    const go = (type: Con['type'], rim: [number, number], v: number) => { const d = new Draft(emptySketch()), c = d.circle([30, 40], 5); d.con('radius', [c.id], { v: 5 }); d.con(type, [ORIGIN, c.p[0], c.id], { rim, v }); const r = solve(d.s); expect(r.ok).toBe(true); expect(measure(r.data, r.data.cons[1])).toBeCloseTo(v, 8); return r.data.pts[c.p[0]]; };
    expect(go('hdist', [0, 1], 50)[0]).toBeCloseTo(45); expect(go('hdist', [0, -1], 50)[0]).toBeCloseTo(55); expect(go('vdist', [0, 1], 60)[1]).toBeCloseTo(55); expect(Math.hypot(...go('dist', [0, -1], 20))).toBeCloseTo(25); expect(Math.hypot(...go('dist', [0, 1], 20))).toBeCloseTo(15); });
  it('between two circles, gap and overall', () => { for (const [rim, sum] of [[[-1, -1], 21], [[1, 1], 9]] as const) { const d = new Draft(emptySketch()), a = d.circle([0, 0], 2), b = d.circle([20, 0], 4); d.con('radius', [a.id], { v: 2 }); d.con('radius', [b.id], { v: 4 }); d.con('fix', [a.p[0]]); d.con('dist', [a.p[0], b.p[0], a.id, b.id], { rim: [...rim], v: 15 }); const r = solve(d.s); expect(r.ok).toBe(true); expect(r.data.pts[b.p[0]][0]).toBeCloseTo(sum, 7); } });
  it('removing the arc removes its size', () => { const { d, l, a } = bow(); d.con('pl', [a.p[0], l.id, a.id], { rim: [1, 0], v: 4 }); d.remove([a.id]); expect(d.s.cons.some(c => c.type === 'pl')).toBe(false); });
});

describe('parts from another project', () => {
  const ex = (depth: string): Feature => ({ id: 'e', name: 'Extrude 1', type: 'extrude', profiles: [{ sketch: 's' }], op: 'new', end: 'blind', depth }), v = (name: string, expr: string) => ({ id: 'v' + name, name, expr, kind: 'length' as const });
  const src = (): Doc => ({ ...newDoc('in', 'Bracket'), id: 'src', features: [ex('h + 1')], variables: [v('h', 'w / 2'), v('w', '4'), v('unused', '9')], parts: { 'e.0': { name: 'Plate' } }, files: { big: 'ISO-10303-21;' } });
  const into = (vars: any[] = []): Doc => addTab({ ...newDoc('mm', 'Rig'), id: 'rig', variables: vars }, 'assembly');
  const depth = (d: Doc, tab: string) => (content(d, tab)!.features[0] as any).depth as string;
  it('copies the tab, what it uses, and nothing else, at the same size', () => {
    const s = src(), was = JSON.stringify(s), r = bringTab(into(), s, 'main'), t = filled(r.doc).find(t => t.id === r.tab) as PartTab; expect(JSON.stringify(s)).toBe(was); expect(t.name).toBe('Bracket'); expect(t.parts).toEqual(s.parts); expect(r.doc.files).toBeUndefined(); expect(r.doc.variables!.map(v => v.name)).toEqual(['h', 'w']); expect(evalVars(r.doc).vars.h.v).toBeCloseTo(50.8); expect(depth(r.doc, r.tab)).toBe('#h + 1 in'); expect(tabsOf(r.doc).length).toBe(3); expect(r.doc.tab).toBe(into().tab ? r.doc.tab : ''); });
  it('a taken name is changed, everywhere it is used', () => { const r = bringTab(into([v('w', '7'), v('h', '3')]), src(), 'main'), { vars } = evalVars(r.doc); expect(r.doc.variables!.map(v => v.name)).toEqual(['w', 'h', 'h_2', 'w_2']); expect(vars.w.v).toBe(7); expect(vars.h.v).toBe(3); expect(vars.h_2.v).toBeCloseTo(50.8); expect(depth(r.doc, r.tab)).toBe('#h_2 + 1 in'); });
  it('uses the copy again until either side changes', () => {
    const a = bringTab(into(), src(), 'main'), b = bringTab(a.doc, src(), 'main'); expect(b.tab).toBe(a.tab); expect(b.doc).toBe(a.doc); const c = bringTab(a.doc, { ...src(), features: [ex('5')] }, 'main'); expect(c.tab).not.toBe(a.tab); expect(filled(c.doc).at(-1)!.name).toBe('Bracket 2');
    const edited = { ...a.doc, tabs: a.doc.tabs!.map(t => t.id === a.tab ? { ...t, features: [ex('9')] } as PartTab : t) }; expect(bringTab(edited, src(), 'main').tab).not.toBe(a.tab); });
  it('the same variable in both projects is shared', () => { const s = { ...src(), unit: 'mm' as const }, r = bringTab(into([v('w', '4'), v('h', '#w / 2')]), s, 'main'); expect(r.doc.variables!.length).toBe(2); expect(depth(r.doc, r.tab)).toBe('#h + 1'); });
});
