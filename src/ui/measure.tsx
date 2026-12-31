/** Sizes of whatever is selected, in the model or in a sketch. */
import type { EdgeInfo, FaceInfo, V3 } from '../core/types';
import { arcSpan, dist, P, polyline } from '../core/geom';
import { toWorld, v3, STD } from '../core/space';
import { fmtAng, fmtLen, PER } from '../core/units';
import type { App } from './app';
import { Icon } from './bits';
import type { Sel } from './viewport';

type R = [label: string, value: string];
const angle = (a: V3, b: V3) => Math.acos(Math.min(1, Math.abs(v3.dot(v3.unit(a), v3.unit(b)))));
export function measureRows(app: App): { title: string; rows: R[] } | null {
  const u = app.doc.unit, L = (v: number) => fmtLen(v, u, true), k = PER[u], N = (v: number, p: number) => { const x = v / k ** p; return `${x >= 1e5 || (x && x < .01) ? x.toPrecision(5) : +x.toFixed(3)} ${u}${p === 2 ? '²' : '³'}`; }, xyz = (p: V3) => p.map(c => fmtLen(c, u)).join(', ');
  if (app.sk) {
    const s = app.sk.s, ids = app.sk.sel.filter(i => i === 'O' || s.pts[i] || s.ents.some(e => e.id === i)); if (!ids.length) return null; const es = ids.flatMap(i => s.ents.find(e => e.id === i) ?? []), pts = ids.filter(i => i === 'O' || s.pts[i]).map(i => P(s, i)), len = (e: typeof es[0]) => { if (e.type === 'circle') return 2 * Math.PI * e.r!; if (e.type === 'arc') return arcSpan(s, e)[1] * e.r!; const l = polyline(s, e, .01); return l.reduce((a, p, i) => i ? a + dist(p, l[i - 1]) : 0, 0); };
    if (ids.length === 1) { const e = es[0]; if (!e || e.type === 'point') { const p = pts[0] ?? P(s, e.p[0]); return { title: 'Point', rows: [['X', L(p[0])], ['Y', L(p[1])]] }; } const r: R[] = []; if (e.type === 'circle' || e.type === 'arc') r.push(['Diameter', L(e.r! * 2)], ['Radius', L(e.r!)]); r.push([e.type === 'circle' ? 'Circumference' : 'Length', L(len(e))]); if (e.type === 'line') { const a = P(s, e.p[0]), b = P(s, e.p[1]); r.push(['Across', L(Math.abs(b[0] - a[0]))], ['Up', L(Math.abs(b[1] - a[1]))], ['Angle', fmtAng(Math.atan2(Math.abs(b[1] - a[1]), Math.abs(b[0] - a[0])))]); } if (e.type === 'circle') r.push(['Area', N(Math.PI * e.r! ** 2, 2)]); return { title: e.type[0].toUpperCase() + e.type.slice(1), rows: r }; }
    const rows: R[] = [], q = [...pts, ...es.filter(e => e.type === 'circle' || e.type === 'arc' || e.type === 'point').map(e => P(s, e.p[0]))]; if (ids.length === 2 && q.length === 2) rows.push(['Distance', L(dist(q[0], q[1]))], ['Across', L(Math.abs(q[0][0] - q[1][0]))], ['Up', L(Math.abs(q[0][1] - q[1][1]))]);
    const ln = es.filter(e => e.type === 'line').map(e => [P(s, e.p[0]), P(s, e.p[1])]), off = (p: number[], l: number[][]) => { const d = [l[1][0] - l[0][0], l[1][1] - l[0][1]]; return Math.abs(d[0] * (p[1] - l[0][1]) - d[1] * (p[0] - l[0][0])) / Math.hypot(d[0], d[1]); };
    if (ids.length === 2 && ln.length === 2) { const a = angle([ln[0][1][0] - ln[0][0][0], ln[0][1][1] - ln[0][0][1], 0], [ln[1][1][0] - ln[1][0][0], ln[1][1][1] - ln[1][0][1], 0]); rows.push(a < 1e-6 ? ['Distance', L(off(ln[0][0], ln[1]))] : ['Angle', fmtAng(a)]); } if (ids.length === 2 && ln.length === 1 && q.length === 1) rows.push(['Distance', L(off(q[0], ln[0]))]); if (es.length > 1) rows.push(['Total length', L(es.filter(e => e.type !== 'point').reduce((a, e) => a + len(e), 0))]);
    return { title: `${ids.length} selected`, rows };
  }
  const s = app.sel; if (!s.length) return null; const bodies = app.result?.bodies ?? [], E = (x: Sel): EdgeInfo | undefined => x.t === 'edge' ? bodies.flatMap(b => b.edges).find(e => e.name === x.ref.name && v3.dist(e.at, x.ref.at) < 1e-3) : undefined, F = (x: Sel): FaceInfo | undefined => x.t === 'face' ? bodies.flatMap(b => b.faces).find(e => e.name === x.ref.name && v3.dist(e.at, x.ref.at) < 1e-3) : undefined, m = app.measured;
  const point = (x: Sel): V3 | null => { if (x.t === 'vertex') return x.ref.at; if (x.t === 'spot') { const k = app.result?.sketches.find(k => k.id === x.sketch), f = app.doc.features.find(f => f.id === x.sketch); return k && f?.type === 'sketch' ? toWorld(k.frame, P(f.data, x.pt)) : null; } return E(x)?.c ?? null; }, ent = (x: Sel) => { if (x.t !== 'sketchline') return null; const f = app.doc.features.find(f => f.id === x.sketch); return f?.type === 'sketch' ? { d: f.data, e: f.data.ents.find(e => e.id === x.ent)! } : null; };
  const line = (x: Sel): V3 | null => { const e = E(x); return e?.kind === 'line' ? v3.sub(e.b, e.a) : null; }, plane = (x: Sel) => x.t === 'plane' ? STD[x.id] ?? app.result?.planes.find(p => p.id === x.id)?.frame : F(x)?.frame, rows: R[] = [];
  if (s.length === 1) {
    const x = s[0], e = E(x), f = F(x), p = x.t === 'vertex' || x.t === 'spot' ? point(x) : null, k = ent(x), w = m?.parts[0];
    if (e) { if (e.kind === 'circle') { const full = v3.dist(e.a, e.b) < 1e-6; rows.push(['Diameter', L(e.r! * 2)], ['Radius', L(e.r!)], [full ? 'Circumference' : 'Arc length', L(e.len)], ['Centre', xyz(e.c!)]); } else rows.push(['Length', L(e.len)]); return { title: e.kind === 'circle' ? 'Round edge' : e.kind === 'line' ? 'Edge' : 'Curved edge', rows }; }
    if (f) { if (f.r) rows.push(['Diameter', L(f.r * 2)], ['Radius', L(f.r)]); rows.push(['Area', N(f.area, 2)]); const b = bodies.find(b => b.faces.includes(f)); if (b) { const es = b.edges.filter(e => e.name.split('|').includes(f.name)); if (es.length && f.planar && !f.name.startsWith('#')) rows.push(['Edge length', L(es.reduce((a, e) => a + e.len, 0))]); } return { title: f.planar ? 'Flat face' : f.r ? 'Round face' : 'Curved face', rows }; }
    if (p) return { title: 'Point', rows: [['X', L(p[0])], ['Y', L(p[1])], ['Z', L(p[2])]] }; if (k?.e) { const l = polyline(k.d, k.e, .01); if (k.e.r && k.e.type !== 'ellipse' && k.e.type !== 'conic') rows.push(['Diameter', L(k.e.r * 2)]); rows.push(['Length', L(k.e.type === 'circle' ? 2 * Math.PI * k.e.r! : k.e.type === 'arc' ? arcSpan(k.d, k.e)[1] * k.e.r! : l.reduce((a, p, i) => i ? a + dist(p, l[i - 1]) : 0, 0))]); return { title: 'Sketch curve', rows }; }
    if (x.t === 'region') { const g = app.result?.sketches.find(k => k.id === x.sketch)?.regions.find(r => r.ents.join() === x.ents.join()); return g ? { title: 'Sketch area', rows: [['Area', N(g.area, 2)]] } : null; }
    if (x.t === 'part') return { title: app.partName(x.id), rows: w ? [['Volume', N(w.volume, 3)], ['Surface area', N(w.area, 2)], ['Size X', L(w.size[0])], ['Size Y', L(w.size[1])], ['Size Z', L(w.size[2])], ['Centre of mass', xyz(w.c)]] : [] }; return null;
  }
  if (s.length === 2) {
    const [a, b] = s, p = point(a), q = point(b), n = plane(a), o = plane(b), l = line(a), g = line(b); if (m?.gap) rows.push([m.gap.d < 1e-7 ? 'Distance' : 'Shortest distance', L(m.gap.d)]);
    if (p && q) { const d = v3.sub(q, p); if (E(a)?.c || E(b)?.c) rows.push(['Between centres', L(v3.len(d))]); rows.push(['X', L(Math.abs(d[0]))], ['Y', L(Math.abs(d[1]))], ['Z', L(Math.abs(d[2]))]); } const fa = F(a)?.axis, fb = F(b)?.axis; if (fa && fb && angle(fa.d, fb.d) < 1e-6) { const d = v3.sub(fb.o, fa.o); rows.push(['Between axes', L(v3.len(v3.sub(d, v3.mul(fa.d, v3.dot(d, fa.d)))))]); }
    if (n && o) { const t = angle(n.n, o.n); rows.push(t < 1e-6 ? ['Between planes', L(Math.abs(v3.dot(v3.sub(n.o, o.o), n.n)))] : ['Angle', fmtAng(t)]); } else if (l && g) { const t = angle(l, g); rows.push(t < 1e-6 ? ['Angle', 'Parallel'] : ['Angle', fmtAng(t)]); } else if ((n || o) && (l || g)) rows.push(['Angle', fmtAng(Math.PI / 2 - angle((n ?? o)!.n, (l ?? g)!))]);
  }
  const es = s.map(E), fs = s.map(F); if (es.every(Boolean)) rows.push(['Total length', L(es.reduce((t, e) => t + e!.len, 0))]); if (fs.every(Boolean)) rows.push(['Total area', N(fs.reduce((t, f) => t + f!.area, 0), 2)]); if (m && m.parts.length === s.length) rows.push(['Total volume', N(m.parts.reduce((t, p) => t + p.volume, 0), 3)]);
  return { title: `${s.length} selected`, rows };
}
export function Measure({ app }: { app: App }) {
  const m = measureRows(app); return <section class="measure" aria-label="Measure"><header><Icon n="measure" s={18} /><b>{m?.title ?? 'Measure'}</b><button type="button" class="eye" aria-label="Close measure" onClick={() => app.toggleMeasure()}><Icon n="close" s={14} /></button></header>
    {m ? <dl>{m.rows.map(([k, v]) => <button type="button" key={k} title="Copy" onClick={() => { navigator.clipboard?.writeText(v).then(() => app.toast(`Copied ${v}`), () => app.toast('This browser did not allow copying.')); }}><dt>{k}</dt><dd>{v}</dd></button>)}</dl> : <p>{app.sk ? 'Click points or curves to measure them.' : 'Click edges, faces or corners. Pick a part in the list for its volume and size.'}</p>}</section>;
}
