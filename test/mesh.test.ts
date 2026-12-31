import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import init from 'replicad-opencascadejs';
import { Kernel } from '../src/kernel/kernel';
import { fromKept, isMesh, keepText, read3mf, readObj, readStl, toParts, volume, write3mf, writeObj, type Shown } from '../src/core/mesh';
import { newDoc, type Doc, type Feature } from '../src/core/types';
let k: Kernel;
beforeAll(async () => { k = new Kernel(await (init as any)({ wasmBinary: fs.readFileSync(createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')), print: () => {} })); });
const V = (x: number, y: number, z: number, s: number) => [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].flatMap(p => [x + p[0] * s, y + p[1] * s, z + p[2] * s]);
const F = [[4, 3, 2, 1], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]];
const obj = (l: [string, number[], number[][]][]) => { let base = 0, s = ''; for (const [n, v, f] of l) { s += `o ${n}\n`; for (let i = 0; i < v.length; i += 3) s += `v ${v[i]} ${v[i + 1]} ${v[i + 2]}\n`; for (const q of f) s += 'f ' + q.map(i => `${i + base}/${i}/1`).join(' ') + '\n'; base += v.length / 3; } return s; };
const back = F.map(f => [...f].reverse()), vols = (p: ReturnType<typeof toParts>) => p.parts.map(p => p.skins.map(s => +volume(s).toFixed(3)));
const doc = (text: string, unit?: any): Doc => { const id = 'f' + Math.random(); return { ...newDoc(), features: [{ id: 'i', name: 'Import 1', type: 'import', file: id, from: 'x.obj', unit } as Feature], files: { [id]: text } }; };
const see = (text: string, unit?: any) => { const d = doc(text, unit); for (const [i, t] of Object.entries(d.files!)) k.file(i, t); const r = k.evaluate(d); expect(r.errors).toEqual({}); return { d, b: r.bodies }; };
const ball = (n: number, r = 10) => { const v: number[] = [], f: number[][] = [], at = (i: number, j: number) => i === 0 ? 1 : i === n ? 2 : 3 + (i - 1) * n * 2 + (j % (2 * n)); v.push(0, 0, r, 0, 0, -r); for (let i = 1; i < n; i++) for (let j = 0; j < 2 * n; j++) { const a = Math.PI * i / n, b = Math.PI * j / n; v.push(r * Math.sin(a) * Math.cos(b), r * Math.sin(a) * Math.sin(b), r * Math.cos(a)); } for (let i = 0; i < n; i++) for (let j = 0; j < 2 * n; j++) { if (i) f.push([at(i, j), at(i + 1, j), at(i, j + 1)]); if (i < n - 1) f.push([at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]); } return obj([['ball', v, f]]); };

describe('reading', () => {
  it('reads OBJ parts, turns inside-out ones, and leaves out skins with gaps', () => {
    const r = toParts(readObj(obj([['a', V(0, 0, 0, 10), F], ['b', V(50, 0, 0, 2), back], ['c', V(90, 0, 0, 2), F.slice(1)]]))); expect(vols(r)).toEqual([[1000], [8]]); expect(r.open).toBe(1); expect(r.parts.map(p => p.name)).toEqual(['a', 'b']);
  });
  it('fixes faces that point different ways', () => { const mixed = F.map((f, i) => i % 2 ? [...f].reverse() : f); expect(vols(toParts(readObj(obj([['a', V(0, 0, 0, 10), mixed]]))))).toEqual([[1000]]); });
  it('keeps a hollow with the part around it', () => { const r = toParts(readObj(obj([['a', [...V(0, 0, 0, 10), ...V(3, 3, 3, 4)], [...F, ...back.map(f => f.map(i => i + 8))]]]))); expect(vols(r)).toEqual([[1000, -64]]); expect(fromKept(keepText(r.parts))).toEqual(r.parts); });
  it('reads counting back from the end, bent polygons and split lines', () => { const l = 'v 0 0 0\nv 4 0 0\nv 4 1 0\nv 1 1 0\nv 1 4 0\nv 0 4 0\nv 0 0 1\nv 4 0 1\nv 4 1 1\nv 1 1 1\nv 1 4 1\nv 0 4 1\nf 6 5 4 \\\n3 2 1\nf -6 -5 -4 -3 -2 -1\n' + [0, 1, 2, 3, 4, 5].map(i => { const j = (i + 1) % 6; return `f ${i + 1} ${j + 1} ${j + 7} ${i + 7}\n`; }).join(''); expect(vols(toParts(readObj(l)))).toEqual([[7]]); });
  it('reads both kinds of STL', () => {
    const p = readObj(obj([['a', V(0, 0, 0, 10), F]]))[0]; const pts = p.idx.map(i => p.pos.slice(i * 3, i * 3 + 3)); let t = 'solid a\n'; for (let i = 0; i < pts.length; i += 3) t += `facet normal 0 0 0\nouter loop\n${pts.slice(i, i + 3).map(q => 'vertex ' + q.join(' ')).join('\n')}\nendloop\nendfacet\n`; expect(vols(toParts(readStl(new TextEncoder().encode(t + 'endsolid'))))).toEqual([[1000]]);
    const b = new Uint8Array(84 + pts.length / 3 * 50), dv = new DataView(b.buffer); dv.setUint32(80, pts.length / 3, true); pts.forEach((q, i) => q.forEach((c, j) => dv.setFloat32(84 + Math.floor(i / 3) * 50 + 12 + (i % 3) * 12 + j * 4, c, true))); expect(vols(toParts(readStl(b)))).toEqual([[1000]]);
  });
  it('says so when a file is not what its name says', async () => { expect(() => readStl(new Uint8Array(200))).toThrow('STL'); await expect(read3mf(new TextEncoder().encode('nope, not a zip at all, sorry'))).rejects.toThrow('3MF'); expect(() => readObj('v 0 0 0\nf 1 2 3')).toThrow('damaged'); expect(toParts(readObj('hello')).parts).toEqual([]); });
});
describe('solids from meshes', () => {
  it('makes flat faces whole again, and sizes follow the unit', () => { const t = keepText(toParts(readObj(obj([['lid', V(0, 0, 0, 10), F]]))).parts); expect(isMesh(t)).toBe(true); const { b } = see(t); expect(b[0].volume).toBeCloseTo(1000); expect(b[0].faces.length).toBe(6); expect(b[0].faces.every(f => f.planar)).toBe(true); expect(b[0].edges.length).toBe(12); expect(b[0].name).toBe('lid'); expect(see(t, 'in').b[0].volume).toBeCloseTo(1000 * 25.4 ** 3, -1); });
  it('keeps hollows', () => { const { b } = see(keepText(toParts(readObj(obj([['a', [...V(0, 0, 0, 10), ...V(3, 3, 3, 4)], [...F, ...back.map(f => f.map(i => i + 8))]]]))).parts)); expect(b[0].volume).toBeCloseTo(936); expect(b[0].faces.length).toBe(12); });
  it('takes other features on top', () => { const { d } = see(keepText(toParts(readObj(obj([['lid', V(0, 0, 0, 10), F]]))).parts)), e = k.evaluate(d).bodies[0].edges[0]; const r = k.evaluate({ ...d, features: [...d.features, { id: 'f', name: 'Fillet', type: 'fillet', edges: [{ kind: 'edge', name: e.name, at: e.at }], radius: '2' } as any] }); expect(r.errors).toEqual({}); expect(r.bodies[0].volume).toBeLessThan(1000); });
});
describe('writing', () => {
  const shown = (): Shown[] => { const { d } = see(keepText(toParts(readObj(obj([['Lid <1>', V(0, 0, 0, 10), F], ['Pin', V(20, 0, 0, 3), F]]))).parts)); return k.shown(d).map((m, i) => ({ ...m, color: i ? '#ff8800' : undefined })); };
  it('writes 3MF that reads back the same, with names', async () => { const b = await write3mf(shown(), 'Test'); fs.writeFileSync('/tmp/t.3mf', b); const r = toParts(await read3mf(b)); expect(vols(r)).toEqual([[1000], [27]]); expect(r.parts.map(p => p.name)).toEqual(['Lid <1>', 'Pin']); });
  it('writes OBJ that reads back the same', () => { const r = toParts(readObj(writeObj(shown(), 'Test'))); expect(vols(r)).toEqual([[1000], [27]]); expect(r.open).toBe(0); });
  it('writes round parts without gaps', () => { const { d } = see(keepText(toParts(readObj(ball(12))).parts)); const e: any = { ...d, features: [{ id: 's', name: 's', type: 'sketch', plane: { kind: 'plane', id: 'top' }, data: { pts: { c: [0, 0] }, ents: [{ id: 'o', type: 'circle', p: ['c'], r: 10 }], cons: [] } }, { id: 'e', name: 'e', type: 'extrude', profiles: [{ sketch: 's' }], op: 'new', end: 'blind', depth: '10' }] }; const r = toParts(readObj(writeObj(k.shown(e), 'Test'))); expect(r.open).toBe(0); expect(vols(r)[0][0]).toBeGreaterThan(3120); });
});
