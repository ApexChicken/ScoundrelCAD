import { describe, expect, it } from 'vitest';
import { Draft } from '../src/core/edit';
import { solve } from '../src/core/solver';
import { bare, checkDoc, trimmed } from '../src/core/share';
import { emptySketch, newDoc, type Doc } from '../src/core/types';
import { readFileSync } from 'node:fs';
import { MOTTO } from '../src/core/motto';
import { dist } from '../src/core/geom';
import { contrast, hardToRead, LOOKS, themeOf } from '../src/ui/theme';
describe('polygon sides', () => {
  for (const outer of [false, true]) for (const [a, b] of [[6, 8], [6, 3], [5, 12], [3, 4]]) it(`${a} to ${b}, ${outer ? 'around' : 'inside'} the circle`, () => {
    const d = new Draft(emptySketch()), g = d.polygon([5, 5], [15, 9], a, outer), side = d.at(g.l[0].p[0]); d.con('diameter', [g.k.id], { v: 30 }); d.s = solve(d.s).data; expect(d.polygonOf(g.l[1].id)!.l.length).toBe(a); expect(d.resides(g.l[1].id, b)).toBe(true);
    const r = solve(d.s); expect(r.ok).toBe(true); const e = new Draft(r.data).polygonOf(g.k.id)!; expect(e.l.length).toBe(b); expect(e.outer).toBe(outer); expect(e.l[0].id).toBe(g.l[0].id); const len = e.l.map(l => dist(r.data.pts[l.p[0]], r.data.pts[l.p[1]])), want = 30 * (outer ? Math.tan(Math.PI / b) : Math.sin(Math.PI / b));
    for (const x of len) expect(x).toBeCloseTo(want, 6); expect(r.data.ents.length).toBe(b + 1); if (!outer) expect(side).toBeTruthy(); for (let i = 0; i < b; i++) expect(dist(r.data.pts[e.l[i].p[1]], r.data.pts[e.l[(i + 1) % b].p[0]])).toBeLessThan(1e-9);
  });
  it('leaves other shapes alone', () => { const d = new Draft(emptySketch()), l = d.cornerRect([0, 0], [4, 4]); d.circular([l[0].id], 'O', 6, Math.PI * 2); for (const e of d.s.ents) expect(d.polygonOf(e.id)).toBeNull(); });
});
it('pictures: web addresses are refused, unused ones dropped, and the engine never sees them', () => {
  const png = 'data:image/png;base64,AAAA', im = (src: string) => ({ id: src, src, at: [0, 0] as [number, number], w: 5, h: 5 }), d: Doc = { ...newDoc(), images: { a: png, b: 'https://example.com/x.png', c: png }, features: [{ id: 's', name: 'S', type: 'sketch', plane: { kind: 'plane', id: 'top' }, data: emptySketch(), images: [im('a'), im('b'), { ...im('a'), w: -1 }] }] };
  const c = checkDoc(structuredClone(d)); expect(Object.keys(c.images!)).toEqual(['a', 'c']); expect((c.features[0] as any).images.length).toBe(2); expect(Object.keys(trimmed(c).images!)).toEqual(['a']); expect(JSON.stringify(bare(d))).not.toMatch(/image/);
});
it('every ready-made theme is readable', () => { for (const [n, l] of Object.entries(LOOKS)) { const t = themeOf(l); expect(hardToRead(l), n).toEqual([]); for (const [a, b] of [['--ink', '--paper'], ['--ink', '--pick'], ['--soft', '--frame'], ['--soft', '--paper'], ['--on', '--fill'], ['--blue', '--paper']]) expect(contrast(t.css[a], t.css[b]), `${n} ${a} on ${b}`).toBeGreaterThan(4.4); } });
it('the README carries the motto', () => expect(readFileSync('README.md', 'utf8')).toContain(MOTTO));
