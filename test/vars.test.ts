import { describe, expect, it } from 'vitest';
import { evalExpr, hashNames, pinUnits, whyBad, type Vars } from '../src/core/units';
import { evalVars, parseSheet, refreshAll, renameVar, staleDim, usersOf } from '../src/core/vars';
import { Draft } from '../src/core/edit';
import { emptySketch, newDoc, type Doc } from '../src/core/types';
import { solve } from '../src/core/solver';
const V: Vars = { w: { v: 40, kind: 'length' }, h: { v: 30, kind: 'length' }, n: { v: 3, kind: 'number' }, a: { v: Math.PI / 6, kind: 'angle' } };
const L = (s: string, u: any = 'mm') => evalExpr(s, 'length', u, V);
describe('equations', () => {
  it('takes variable names without the #', () => { expect(L('w')).toBe(40); expect(L('W/2 + h')).toBe(50); expect(L('=max(w, h)')).toBe(40); expect(L('5 m', 'mm')).toBe(5000);
    const X: Vars = { x: { v: 5, kind: 'length' }, m: { v: 7, kind: 'length' }, max: { v: 2, kind: 'length' }, wall_2: { v: 3, kind: 'length' } }, H = (s: string) => hashNames(s, X); expect(evalExpr('x', 'length', 'in', X)).toBe(5); expect(evalExpr('#x', 'length', 'mm', X)).toBe(5);
    expect(H('x*2 + 5 m - m')).toBe('#x*2 + 5 m - #m'); expect(H('max(x, max) + pi*wall_2')).toBe('max(#x, #max) + pi*#wall_2'); expect(H('#x + 3')).toBe('#x + 3'); expect(whyBad('q', 'length', 'mm', X)).toMatch(/no variable called q/);
    expect(evalVars({ unit: 'mm', variables: [{ id: '1', name: 'b', expr: 'a*2', kind: 'length' }, { id: '2', name: 'a', expr: '4', kind: 'length' }] }).vars.b.v).toBe(8); });
  it('uses variables with units', () => { expect(L('#w/2 + 5')).toBe(25); expect(L('#w - 1in')).toBeCloseTo(14.6); expect(L('#w/#n')).toBeCloseTo(13.3333, 3); expect(L('sqrt(#w^2 + #h^2)')).toBeCloseTo(50); expect(L('#w + 1', 'in')).toBeCloseTo(65.4); expect(L('5 * #n')).toBe(15); });
  it('handles angles', () => { expect(L('#w * sin(#a)')).toBeCloseTo(20); expect(evalExpr('atan(#h/#w)', 'angle', 'mm', V)).toBeCloseTo(Math.atan(.75)); expect(evalExpr('#a + 15', 'angle', 'mm', V)).toBeCloseTo(Math.PI / 4); expect(L('#w*sin(30)')).toBeCloseTo(20); });
  it('has functions', () => { expect(L('max(#w, #h, 10)')).toBe(40); expect(L('round(#w/#n)')).toBeCloseTo(13); expect(L('ceil(#w/#n)')).toBeCloseTo(14); expect(evalExpr('floor(#w/#h)', 'number', 'mm', V)).toBe(1); expect(L('mod(#w, 15)')).toBeCloseTo(10); expect(L('2^3')).toBe(8); expect(L('-2^2')).toBe(-4); });
  it('keeps older inputs working', () => { expect(L('1/2 in')).toBeCloseTo(12.7); expect(L('3mm + 1in')).toBeCloseTo(28.4); expect(L('(10+5)*2')).toBe(30); expect(L('2 * 3 in')).toBeCloseTo(152.4); expect(L('5"')).toBeCloseTo(127); expect(evalExpr('45 deg', 'angle')).toBeCloseTo(Math.PI / 4); });
  it('rejects mixed units and explains', () => { expect(L('#w*#h')).toBeNull(); expect(whyBad('#w*#h', 'length', 'mm', V)).toMatch(/length/); expect(whyBad('#zz', 'length', 'mm', V)).toMatch(/#zz/); expect(whyBad('zz+1', 'length', 'mm', V)).toMatch(/called zz/); expect(whyBad('(1+2', 'length', 'mm', V)).toMatch(/bracket/); expect(L('#w + #a')).toBeNull(); expect(L('1/0')).toBeNull(); expect(L('')).toBeNull(); });
  it('keeps formulas when the document unit changes', () => { for (const s of ['25', '5 + #w', '#w/2 + (3+4)', '2*5', 'max(#w, 5)', 'round(#w/3)', '1/2 in', '-5', '#w']) { const p = pinUnits(s, 'mm', 'in', V); expect(evalExpr(p, 'length', 'in', V), `${s} -> ${p}`).toBeCloseTo(L(s)!, 6); } expect(pinUnits('5 + #w', 'mm', 'in', V)).toBe('5 mm + #w'); });
});
const doc = (vs: [string, string, any?][]): Doc => ({ ...newDoc(), variables: vs.map(([name, expr, kind = 'length'], i) => ({ id: 'v' + i, name, expr, kind })) });
describe('variables', () => {
  it('resolves in any order and spots loops', () => { const r = evalVars(doc([['a', '#b*2'], ['b', '10']])); expect(r.vars.a.v).toBe(20); const l = evalVars(doc([['a', '#b'], ['b', '#a'], ['c', '#c+1'], ['d', '4']])); expect(Object.keys(l.errors).length).toBe(3); expect(l.vars.d.v).toBe(4); expect(Object.keys(evalVars(doc([['a', '1'], ['a', '2'], ['1x', '2']])).errors)).toEqual(['v1', 'v2']); });
  it('drives sketches, renames and finds uses', () => {
    const d = new Draft(emptySketch()), l = d.cornerRect([0, 0], [40, 20]); d.con('dist', [...l[0].p], { v: 40, expr: '#w' }); d.con('dist', [...l[1].p], { v: 20, expr: '#w/2' }); const s = solve(d.s).data;
    let D: Doc = { ...doc([['w', '40']]), features: [{ id: 's1', name: 'Sketch 1', type: 'sketch', plane: { kind: 'plane', id: 'top' }, data: s }] }; expect(refreshAll(D)).toBe(D);
    D = refreshAll({ ...D, variables: [{ ...D.variables![0], expr: '400' }] }); const xs = Object.values((D.features[0] as any).data.pts as Record<string, [number, number]>); expect(Math.max(...xs.map(p => p[0])) - Math.min(...xs.map(p => p[0]))).toBeCloseTo(400); expect(Math.max(...xs.map(p => p[1])) - Math.min(...xs.map(p => p[1]))).toBeCloseTo(200);
    const R = renameVar(D, 'v0', 'width'); expect((R.features[0] as any).data.cons.some((c: any) => c.expr === '#width/2')).toBe(true); expect(usersOf(R, 'width')).toEqual(['Sketch 1']); expect(staleDim((R.features[0] as any).data, {}, 'mm')).toMatch(/width/); expect(staleDim((R.features[0] as any).data, evalVars(R).vars, 'mm')).toBeNull();
  });
  it('reads spreadsheets', () => { expect(parseSheet('Name,Value,Note\nwall thickness,2.5,"thin, light"\nang,45 deg\n')).toEqual([{ name: 'wall_thickness', expr: '2.5', kind: 'length', note: 'thin, light' }, { name: 'ang', expr: '45 deg', kind: 'angle', note: undefined }]); expect(parseSheet('a\t=#b*2\tlength\tx')).toEqual([{ name: 'a', expr: '#b*2', kind: 'length', note: 'x' }]); });
});
