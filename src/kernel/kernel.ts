/**
 * Turns a document into solids with Open CASCADE.
 *
 * Every face carries a name made from the feature and sketch curve that created it ("e3:s:line1").
 * Names are carried through booleans and fillets using the kernel's own history, so a fillet or a
 * sketch placed on a face still finds it after earlier dimensions change.
 */
import { qrot, type Place } from '../core/place';
import type { AxisRef, BodyMesh, BoolOp, Doc, EdgeInfo, Ent, EvalResult, ExtrudeF, FaceInfo, Feature, Frame, LinearF, CircularF, MirrorF, PlaneRef, PointRef, RegionMesh, RegionRef, RevolveF, SketchF, TopoRef, V2, V3, SweepF, LoftF, HoleF, DraftF, CombineF, SplitF, MoveF, PlaneF, PathRef } from '../core/types';
import { P as skP, arcSpan, splineBeziers, conicWeight, dist as d2, sub as s2, len as l2, polyline } from '../core/geom';
import { evalExpr, PER, whyBad, type Vars } from '../core/units';
import { evalVars, staleDim } from '../core/vars';
import { fromKept, isMesh, type Skin } from '../core/mesh';
import { STD, frameFor, toWorld, v3 } from '../core/space';

type Oc = any; type Shape = any;
interface NF { shape: Shape; name: string }
interface Body { id: string; name: string; shape: Shape; faces: NF[]; mesh?: BodyMesh }
interface Solid { shape: Shape; faces: NF[] }
interface Region { ents: string[]; at: V2; area: number; face: Shape; edges: { shape: Shape; ent: string }[]; mesh: RegionMesh }
interface SkState { id: string; frame: Frame; data: SketchF['data']; regions: Region[] }
interface State { bodies: Body[]; sketches: SkState[]; planes: { id: string; frame: Frame }[]; tools: Record<string, { solids: Solid[]; op: BoolOp }>; made: number }
interface Topo { faces: NF[]; edges: { shape: Shape; name: string; mid: V3; nf: number }[] }

class Fail extends Error {}
const fail = (m: string): never => { throw new Fail(m); };

const short = (s: string) => {
  if (s.length <= 72) return s;
  let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return '#' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
};

const cornerName = (n: string[]) => short([...new Set(n)].sort().join('&'));
/** What to build: a part tab, or parts of several placed together. */
export interface Job extends Doc { assembly?: { docs: Record<string, Doc>; items: (Place & { id: string; name: string; tab: string; part: string })[] } }
export class Kernel {
  private cache: { key: string; state: State; error?: string }[] = []; /** the steps of the last few tabs, so going back to one is quick */ private kept = new Map<string, Kernel['cache']>();
  private vars: Vars = {}; private varKey = ''; private warn: string | null = null;
  constructor(private oc: Oc) {}

  // ---------- small wrappers ----------
  private pnt = (p: V3) => new this.oc.gp_Pnt(...p);
  private dir = (p: V3) => new this.oc.gp_Dir(...p);
  private vec = (p: V3) => new this.oc.gp_Vec(...p);
  private xyz = (p: any): V3 => { const r: V3 = [p.X(), p.Y(), p.Z()]; p.delete(); return r; };
  private list(a: Shape[]) { const l = new this.oc.NCollection_List_TopoDS_Shape(); a.forEach(s => l.Append(s)); return l; }
  private unlist(l: any): Shape[] { const out: Shape[] = []; const c = new this.oc.NCollection_List_TopoDS_Shape(l); while (c.Size() > 0) { out.push(c.First()); c.RemoveFirst(); } c.delete(); return out; }
  private explore(s: Shape, kind: 'SOLID' | 'SHELL' | 'FACE' | 'EDGE' | 'VERTEX' | 'WIRE'): Shape[] {
    const out: Shape[] = [], x = new this.oc.TopExp_Explorer(s, this.oc.TopAbs_ShapeEnum['TopAbs_' + kind]);
    const cast = kind[0] + kind.slice(1).toLowerCase();
    for (; x.More(); x.Next()) out.push(this.oc.TopoDS[cast](x.Current()));
    x.delete(); return out;
  }
  private range = () => new this.oc.Message_ProgressRange();
  private edgeKey(e: Shape): { key: string; mid: V3 } {
    const a = new this.oc.BRepAdaptor_Curve(e), f = a.FirstParameter(), l = a.LastParameter();
    const mid = this.xyz(a.EvalD0((f + l) / 2)); a.delete();
    return { key: mid.map(c => Math.round(c * 1e4)).join(), mid };
  }
  private bbox(shapes: Shape[]) {
    const b = new this.oc.Bnd_Box(); for (const s of shapes) this.oc.BRepBndLib.Add(s, b, false);
    if (b.IsVoid()) return null;
    const r = { lo: this.xyz(b.CornerMin()), hi: this.xyz(b.CornerMax()) }; b.delete(); return r;
  }
  private volume(s: Shape) { const g = new this.oc.GProp_GProps(); this.oc.BRepGProp.VolumeProperties(s, g, false, false, false); const v = g.Mass(); g.delete(); return v; }
  private area(s: Shape) { const g = new this.oc.GProp_GProps(); this.oc.BRepGProp.SurfaceProperties(s, g, false, false); const v = g.Mass(); g.delete(); return v; }

  /** Names result faces from the faces that went in. */
  private carry(op: any, src: NF[], result: Shape, fid: string, extra: NF[] = []): NF[] {
    const named: NF[] = [];
    for (const f of src) {
      const m = this.unlist(op.Modified(f.shape));
      if (m.length) m.forEach(shape => named.push({ shape, name: f.name })); else if (!op.IsDeleted(f.shape)) named.push(f);
    }
    named.push(...extra); let k = 0;
    return this.explore(result, 'FACE').map(shape => ({ shape, name: named.find(n => n.shape.IsSame(shape))?.name ?? `${fid}:n${k++}` }));
  }
  private split(result: Shape, faces: NF[]): Solid[] {
    const solids = this.explore(result, 'SOLID');
    return solids.map(shape => { const own = this.explore(shape, 'FACE'); return { shape, faces: own.map(f => ({ shape: f, name: faces.find(n => n.shape.IsSame(f))?.name ?? '?' })) }; });
  }
  private bool(kind: 'Fuse' | 'Cut' | 'Common', a: Solid[], b: Solid[], fid: string): Solid[] {
    const op = new this.oc['BRepAlgoAPI_' + kind]();
    op.SetArguments(this.list(a.map(s => s.shape))); op.SetTools(this.list(b.map(s => s.shape)));
    op.SetRunParallel?.(false); op.Build(this.range());
    if (op.HasErrors()) fail('These shapes could not be combined. Try a slightly different size or position.');
    op.SimplifyResult(true, true, 1e-6);
    const r = op.Shape(); return this.split(r, this.carry(op, [...a, ...b].flatMap(s => s.faces), r, fid));
  }
  private touches(a: Shape, b: Shape) {
    const p = this.bbox([a]), q = this.bbox([b]); if (!p || !q) return false;
    for (let i = 0; i < 3; i++) if (p.lo[i] > q.hi[i] + 1e-4 || q.lo[i] > p.hi[i] + 1e-4) return false;
    const d = new this.oc.BRepExtrema_DistShapeShape(a, b, undefined, undefined, this.range()); const r = d.IsDone() && (d.InnerSolution() || d.Value() < 1e-6); d.delete(); return r;
  }
  private moved(s: Solid, t: any, tag: string): Solid {
    if (t.IsNegative() || Math.abs(t.ScaleFactor() - 1) > 1e-12) {
      const op = new this.oc.BRepBuilderAPI_Transform(s.shape, t, true, false), shape = op.Shape();
      const im = s.faces.map(f => ({ shape: op.ModifiedShape(f.shape), name: f.name }));
      return { shape, faces: this.explore(shape, 'FACE').map(f => ({ shape: f, name: short(tag + (im.find(n => n.shape.IsSame(f))?.name ?? '?')) })) };
    }
    const loc = new this.oc.TopLoc_Location(t), shape = this.oc.TopoDS.Solid(s.shape.Moved(loc, false));
    return { shape, faces: s.faces.map(f => ({ shape: this.oc.TopoDS.Face(f.shape.Moved(loc, false)), name: short(tag + f.name) })) };
  }

  // ---------- topology lookups ----------
  private topo(b: Body): Topo {
    const map = new Map<string, { shape: Shape; names: string[]; mid: V3 }[]>();
    for (const f of b.faces) for (const e of this.explore(f.shape, 'EDGE')) {
      if (this.oc.BRep_Tool.Degenerated(e)) continue;
      const { key, mid } = this.edgeKey(e), l = map.get(key) ?? map.set(key, []).get(key)!;
      const hit = l.find(x => x.shape.IsSame(e)); if (hit) hit.names.push(f.name + '\u0001' + b.faces.indexOf(f)); else l.push({ shape: e, names: [f.name + '\u0001' + b.faces.indexOf(f)], mid });
    }
    const edges: Topo['edges'] = [];
    for (const l of map.values()) for (const e of l) {
      const u = [...new Set(e.names)]; if (u.length < 2) continue; // a seam, not a real edge
      edges.push({ shape: e.shape, mid: e.mid, nf: u.length, name: short(u.map(n => n.split('\u0001')[0]).sort().join('|')) });
    }
    return { faces: b.faces, edges };
  }
  private topos = new WeakMap<Body, Topo>();
  private topoOf(b: Body) { let t = this.topos.get(b); if (!t) this.topos.set(b, t = this.topo(b)); return t; }
  private faceAt(f: Shape): V3 { const g = new this.oc.GProp_GProps(); this.oc.BRepGProp.SurfaceProperties(f, g, false, false); const p = this.xyz(g.CentreOfMass()); g.delete(); return p; }
  private find(st: State, r: TopoRef): { body: Body; shape: Shape } {
    let best: { body: Body; shape: Shape } | null = null, bd = Infinity;
    for (const body of st.bodies) {
      const t = this.topoOf(body);
      const c = r.kind === 'face' ? t.faces.filter(f => f.name === r.name).map(f => ({ shape: f.shape, mid: this.faceAt(f.shape) })) : t.edges.filter(e => e.name === r.name);
      for (const x of c) { const d = v3.dist(x.mid, r.at); if (d < bd) { bd = d; best = { body, shape: x.shape }; } }
    }
    return best ?? fail(`The ${r.kind} this feature used no longer exists. Edit the feature and pick it again.`);
  }
  private faceFrame(face: Shape): Frame | null {
    const s = new this.oc.BRepAdaptor_Surface(face, true); if (s.GetType() !== 'GeomAbs_Plane') return null;
    const p = s.Plane(), ax = p.Axis(); let n = this.xyz(ax.Direction()); if (!p.Direct()) n = v3.mul(n, -1);
    if (face.Orientation() === 'TopAbs_REVERSED') n = v3.mul(n, -1);
    return frameFor(this.xyz(p.Location()), n);
  }
  private plane(st: State, r: PlaneRef | null): Frame {
    if (!r) return fail('Pick a plane or a flat face.');
    if (r.kind === 'plane') return STD[r.id] ?? st.planes.find(p => p.id === r.id)?.frame ?? fail('The plane this feature used no longer exists. Pick another one.');
    return this.faceFrame(this.find(st, r as TopoRef).shape) ?? fail('That face is curved. Pick a flat face.');
  }
  private ends(e: Shape): V3[] { const c = new this.oc.BRepAdaptor_Curve(e); return [this.xyz(c.EvalD0(c.FirstParameter())), this.xyz(c.EvalD0(c.LastParameter()))]; }
  /** Where a picked corner or sketch point is now. Corners are known by the edges that meet there. */
  private point(st: State, r: PointRef | null | undefined, what: string): V3 {
    if (!r) return fail(`Pick ${what}.`);
    if (!('kind' in r)) { const s = st.sketches.find(s => s.id === r.sketch); if (!s || !r.pt || (r.pt !== 'O' && !s.data.pts[r.pt])) return fail(`The sketch point used as ${what} no longer exists. Pick another one.`); return toWorld(s.frame, skP(s.data, r.pt)); }
    let best: V3 | null = null, bd = Infinity; for (const b of st.bodies) { const l: { p: V3; n: string[] }[] = []; for (const e of this.topoOf(b).edges) for (const p of this.ends(e.shape)) { const h = l.find(x => v3.dist(x.p, p) < 1e-5); if (h) h.n.push(e.name); else l.push({ p, n: [e.name] }); } for (const c of l) if (cornerName(c.n) === r.name) { const d = v3.dist(c.p, r.at); if (d < bd) { bd = d; best = c.p; } } }
    return best ?? fail(`The corner used as ${what} no longer exists. Pick another one.`);
  }
  private axis(st: State, r: AxisRef | null, what = 'axis'): { o: V3; d: V3; len?: number } {
    if (!r) return fail(`Pick an edge, sketch line or cylinder for the ${what}.`);
    if (r.kind === 'axis') return { o: [0, 0, 0], d: r.id === 'x' ? [1, 0, 0] : r.id === 'y' ? [0, 1, 0] : [0, 0, 1] };
    if (r.kind === 'sketchline') {
      const s = st.sketches.find(s => s.id === r.sketch), e = s?.data.ents.find(e => e.id === r.ent);
      if (!s || e?.type !== 'line') return fail(`The sketch line used as the ${what} no longer exists. Pick another one.`);
      const a = toWorld(s.frame, skP(s.data, e.p[0])), b = toWorld(s.frame, skP(s.data, e.p[1])); return { o: a, d: v3.unit(v3.sub(b, a)), len: v3.dist(a, b) };
    }
    const { shape } = this.find(st, r);
    if (r.kind === 'face') return this.faceAxis(shape) ?? fail(`Pick a cylinder, a straight edge or a sketch line for the ${what}.`);
    const c = new this.oc.BRepAdaptor_Curve(shape), t = c.GetType();
    if (t === 'GeomAbs_Line') { const a = this.xyz(c.EvalD0(c.FirstParameter())), b = this.xyz(c.EvalD0(c.LastParameter())); return { o: a, d: v3.unit(v3.sub(b, a)), len: v3.dist(a, b) }; }
    if (t === 'GeomAbs_Circle') { const k = c.Circle(), ax = k.Axis(); return { o: this.xyz(ax.Location()), d: this.xyz(ax.Direction()) }; }
    return fail(`Pick a straight or circular edge for the ${what}.`);
  }
  private faceAxis(face: Shape): { o: V3; d: V3; r?: number } | null {
    const s = new this.oc.BRepAdaptor_Surface(face, true), t = s.GetType();
    if (t === 'GeomAbs_Plane') { const f = this.faceFrame(face)!; return { o: f.o, d: f.n }; }
    if (t !== 'GeomAbs_Cylinder') return null;
    const c = s.Cylinder(), ax = c.Axis(); return { o: this.xyz(ax.Location()), d: this.xyz(ax.Direction()), r: c.Radius() };
  }

  // ---------- sketches ----------
  private skEdges(d: SketchF['data'], e: Ent, f: Frame): Shape[] {
    const oc = this.oc, W = (p: V2) => this.pnt(toWorld(f, p)), p = e.p.map(i => skP(d, i));
    const mk = (...a: any[]) => { const m = new oc.BRepBuilderAPI_MakeEdge(...a); return m.IsDone() ? m.Edge() : null; };
    const ax = (c: V2, x: V2 = [1, 0]) => new oc.gp_Ax2(W(c), this.dir(f.n), this.dir(v3.add(v3.mul(f.x, x[0]), v3.mul(f.y, x[1]))));
    let r: Shape[] = [];
    if (e.type === 'line') { if (d2(p[0], p[1]) > 1e-6) r = [mk(W(p[0]), W(p[1]))]; }
    else if (e.type === 'circle') r = [mk(new oc.gp_Circ(ax(p[0]), e.r!))];
    else if (e.type === 'arc') { const [a, w] = arcSpan(d, e); r = [mk(new oc.gp_Circ(ax(p[0]), e.r!), a, a + w)]; }
    else if (e.type === 'ellipse') {
      const u = s2(p[1], p[0]), a = l2(u), b = e.r!;
      r = [mk(new oc.gp_Elips(a >= b ? ax(p[0], u) : ax(p[0], [-u[1], u[0]]), Math.max(a, b), Math.min(a, b)))];
    } else if (e.type === 'conic') {
      const a = new oc.NCollection_Array1_gp_Pnt(1, 3), w = new oc.NCollection_Array1_double(1, 3); [p[0], p[2], p[1]].forEach((q, i) => a.SetValue(i + 1, W(q))); [1, conicWeight(e.r!), 1].forEach((v, i) => w.SetValue(i + 1, v)); r = [mk(new oc.Geom_BezierCurve(a, w))];
    } else if (e.type === 'spline') r = splineBeziers(p).map(q => {
      const arr = new oc.NCollection_Array1_gp_Pnt(1, 4); q.forEach((v, i) => arr.SetValue(i + 1, W(v))); return mk(new oc.Geom_BezierCurve(arr));
    });
    return r.filter(Boolean);
  }
  /** A point well inside a meshed area. */
  private inside(m: { pos: Float32Array; idx: Uint32Array }, frame: Frame): V2 {
    let at: V2 = [0, 0], big = -1;
    for (let i = 0; i < m.idx.length; i += 3) {
      const q = [0, 1, 2].map(k => { const j = m.idx[i + k] * 3; const w = v3.sub([m.pos[j], m.pos[j + 1], m.pos[j + 2]], frame.o); return [v3.dot(w, frame.x), v3.dot(w, frame.y)] as V2; });
      const a = Math.abs((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]));
      if (a > big) { big = a; at = [(q[0][0] + q[1][0] + q[2][0]) / 3, (q[0][1] + q[1][1] + q[2][1]) / 3]; }
    } return at;
  }
  regions(d: SketchF['data'], frame: Frame): Region[] {
    const oc = this.oc; let frag: { shape: Shape; ent: string }[] = [];
    for (const e of d.ents) if (!e.cons && e.type !== 'point') for (const shape of this.skEdges(d, e, frame)) frag.push({ shape, ent: e.id });
    if (!frag.length) return [];
    if (frag.length > 1) { // cut curves where they cross
      const gf = new oc.BRepAlgoAPI_BuilderAlgo(); gf.SetArguments(this.list(frag.map(f => f.shape))); gf.SetFuzzyValue(1e-6); gf.Build(this.range());
      if (gf.HasErrors()) return [];
      const out: typeof frag = [];
      for (const f of frag) { const m = this.unlist(gf.Modified(f.shape)); for (const s of m.length ? m : gf.IsDeleted(f.shape) ? [] : [f.shape]) if (!out.some(o => o.shape.IsSame(s))) out.push({ shape: oc.TopoDS.Edge(s), ent: f.ent }); }
      frag = out;
    }
    // drop curves that cannot bound an area: loose ends and links between loops
    const vs: V3[] = []; const vid = (p: V3) => { let i = vs.findIndex(q => v3.dist(p, q) < 1e-5); if (i < 0) i = vs.push(p) - 1; return i; };
    const g = frag.map(f => { const c = new oc.BRepAdaptor_Curve(f.shape); const r = [vid(this.xyz(c.EvalD0(c.FirstParameter()))), vid(this.xyz(c.EvalD0(c.LastParameter())))]; c.delete(); return r; });
    const adj: [number, number][][] = vs.map(() => []); g.forEach(([a, b], i) => { adj[a].push([b, i]); if (a !== b) adj[b].push([a, i]); });
    const tin = vs.map(() => -1), low = [...tin], bridge = new Set<number>(); let t = 0;
    for (let s = 0; s < vs.length; s++) if (tin[s] < 0) {
      const st: { v: number; pe: number; i: number }[] = [{ v: s, pe: -1, i: 0 }]; tin[s] = low[s] = t++;
      while (st.length) {
        const c = st[st.length - 1];
        if (c.i < adj[c.v].length) { const [u, e] = adj[c.v][c.i++]; if (e === c.pe || u === c.v) continue; if (tin[u] < 0) { tin[u] = low[u] = t++; st.push({ v: u, pe: e, i: 0 }); } else low[c.v] = Math.min(low[c.v], tin[u]); }
        else { st.pop(); const p = st[st.length - 1]; if (p) { low[p.v] = Math.min(low[p.v], low[c.v]); if (low[c.v] > tin[p.v]) bridge.add(c.pe); } }
      }
    }
    frag = frag.filter((_, i) => !bridge.has(i)); if (!frag.length) return [];
    // lay the rest over one big face and keep the pieces that do not reach its rim
    let R = 1; for (const e of d.ents) for (const q of polyline(d, e)) R = Math.max(R, Math.abs(q[0]), Math.abs(q[1])); R = R * 1.5 + 10;
    const pln = new oc.gp_Pln(new oc.gp_Ax3(this.pnt(frame.o), this.dir(frame.n), this.dir(frame.x)));
    const base = new oc.BRepBuilderAPI_MakeFace(pln, -R, R, -R, R).Face();
    const sp = new oc.BRepAlgoAPI_Splitter(); sp.SetArguments(this.list([base])); sp.SetTools(this.list(frag.map(f => f.shape))); sp.SetFuzzyValue(1e-6); sp.Build(this.range());
    if (sp.HasErrors()) return [];
    const im = frag.flatMap(f => { const m = this.unlist(sp.Modified(f.shape)); return (m.length ? m : [f.shape]).map(shape => ({ shape, ent: f.ent })); });
    const out: Region[] = [];
    for (const face of this.explore(sp.Shape(), 'FACE')) {
      const edges = this.explore(face, 'EDGE').map(shape => ({ shape, ent: im.find(i => i.shape.IsSame(shape))?.ent }));
      if (edges.some(e => !e.ent)) continue;
      const m = this.tessellate([face], 0.05), ents = [...new Set(edges.map(e => e.ent!))].sort();
      const at = this.inside(m, frame), area = this.area(face);
      out.push({ ents, at, area, face, edges: edges as Region['edges'], mesh: { ents, at, area, pos: m.pos, idx: m.idx } });
    }
    return out;
  }
  private pick(st: State, refs: RegionRef[]): { sk: SkState; r: Region }[] {
    if (!refs.length) fail('Pick a closed sketch area to use.');
    const out: { sk: SkState; r: Region }[] = [];
    for (const ref of refs) {
      if (ref.face) {
        const { body, shape } = this.find(st, ref.face), frame = this.faceFrame(shape) ?? fail('Only flat faces can be used as an area.'), te = this.topoOf(body).edges, m = this.tessellate([shape], 0.05);
        const edges = this.explore(shape, 'EDGE').map((e, i) => ({ shape: e, ent: te.find(x => x.shape.IsSame(e))?.name ?? 'e' + i })); const at = this.inside(m, frame), area = this.area(shape);
        out.push({ sk: { id: '', frame, data: { pts: {}, ents: [], cons: [] }, regions: [] }, r: { ents: [], at, area, face: shape, edges, mesh: { ents: [], at, area, pos: m.pos, idx: m.idx } } }); continue;
      }
      const sk = st.sketches.find(s => s.id === ref.sketch) ?? fail('The sketch this feature used no longer exists.');
      if (!sk.regions.length) fail('The sketch has no closed area. Check for gaps or loose ends.');
      if (!ref.ents) { sk.regions.forEach(r => out.push({ sk, r })); continue; }
      // best overlap of boundary curves, then nearest inside point
      let best: Region | null = null, bs = 0;
      for (const r of sk.regions) {
        const both = r.ents.filter(e => ref.ents!.includes(e)).length; if (!both) continue;
        const s = both / new Set([...r.ents, ...ref.ents]).size - (ref.at ? 1e-6 * Math.min(1e5, d2(ref.at, r.at)) : 0);
        if (!best || s > bs) { bs = s; best = r; }
      }
      out.push({ sk, r: best ?? fail('The sketch area this feature used no longer exists. Edit the feature and pick it again.') });
    }
    return out.filter((o, i) => out.findIndex(q => q.r === o.r) === i);
  }

  // ---------- features ----------
  private num(expr: string, doc: Doc, what: string, kind: 'length' | 'angle' | 'number' = 'length', min = 1e-6): number {
    const v = evalExpr(expr ?? '', kind, doc.unit, this.vars); if (v === null) return fail(`${what}: ${whyBad(expr ?? '', kind, doc.unit, this.vars)}`);
    if (v < min) return fail(`${what} must be greater than zero.`); return v;
  }
  private apply(st: State, tools: Solid[], op: BoolOp, fid: string): State {
    let bodies = [...st.bodies]; let made = st.made;
    const put = (s: Solid[], from?: Body) => {
      const l = [...s].sort((a, b) => this.volume(b.shape) - this.volume(a.shape));
      return l.map((x, i): Body => from && !i ? { ...from, ...x, mesh: undefined } : { id: `${fid}.${from ? from.id + '.' : ''}${i}`, name: `Part ${++made}`, ...x });
    };
    if (op === 'new') return { ...st, bodies: [...bodies, ...put(tools)], made: made };
    const hit = bodies.filter(b => tools.some(t => this.touches(b.shape, t.shape)));
    if (op === 'add') {
      if (!hit.length) { const b = put(tools); return { ...st, bodies: [...bodies, ...b], made }; }
      const r = put(this.bool('Fuse', hit, tools, fid), hit[0]);
      bodies = bodies.flatMap(b => b === hit[0] ? r : hit.includes(b) ? [] : [b]);
    } else {
      if (!hit.length) fail(op === 'remove' ? "Nothing to remove: this doesn't touch a part. Try flipping the direction." : "This doesn't touch a part.");
      const map = new Map(hit.map(b => [b, put(this.bool(op === 'remove' ? 'Cut' : 'Common', [b], tools, fid), b)]));
      if (op === 'remove' && hit.every(b => { const v = this.volume(b.shape), w = map.get(b)!.reduce((s, x) => s + this.volume(x.shape), 0); return Math.abs(v - w) < 1e-9 * Math.abs(v); })) fail("Nothing to remove: this doesn't reach into a part. Try flipping the direction.");
      bodies = bodies.flatMap(b => map.get(b) ?? [b]);
    }
    return { ...st, bodies, made };
  }
  private sweepTools(items: { sk: SkState; r: Region }[], fid: string, make: (face: Shape, sk: SkState) => any): Solid[] {
    let solids: Solid[] = [];
    for (const { sk, r } of items) {
      const op = make(r.face, sk), shape = op.Shape(), named: NF[] = [];
      for (const e of r.edges) for (const s of this.unlist(op.Generated(e.shape))) named.push({ shape: s, name: `${fid}:s:${e.ent}` });
      named.push({ shape: op.FirstShape(), name: `${fid}:start` }, { shape: op.LastShape(), name: `${fid}:end` });
      let k = 0; const faces = this.explore(shape, 'FACE').map(f => ({ shape: f, name: named.find(n => n.shape.IsSame(f))?.name ?? `${fid}:n${k++}` }));
      solids.push(...this.split(shape, faces));
    }
    return this.join(solids, fid);
  }
  private join(solids: Solid[], fid: string): Solid[] {
    if (solids.length > 1) solids = this.bool('Fuse', solids.slice(0, 1), solids.slice(1), fid);
    if (!solids.length || solids.some(s => Math.abs(this.volume(s.shape)) < 1e-9)) fail('This makes a shape with no volume.');
    return solids;
  }
  private pln = (f: Frame) => new this.oc.gp_Pln(new this.oc.gp_Ax3(this.pnt(f.o), this.dir(f.n), this.dir(f.x)));
  private far(st: State, more: Shape[] = []) { const b = this.bbox([...st.bodies.map(b => b.shape), ...more]); return b ? v3.dist(b.lo, b.hi) * 1.1 + 1 : 100; }
  /** Cuts solids where a face passes through them. */
  private slice(a: Solid[], by: Shape, fid: string, tag: string): Solid[] {
    const op = new this.oc.BRepAlgoAPI_Splitter(); op.SetArguments(this.list(a.map(s => s.shape))); op.SetTools(this.list([by])); op.Build(this.range()); if (op.HasErrors()) fail('These shapes could not be divided.');
    const r = op.Shape(), made = this.unlist(op.Modified(by)); return this.split(r, this.carry(op, a.flatMap(s => s.faces), r, fid, (made.length ? made : [by]).map(shape => ({ shape, name: `${fid}:${tag}` }))));
  }
  private holds(s: Shape, p: V3) { const v = new this.oc.BRepBuilderAPI_MakeVertex(this.pnt(p)).Vertex(), d = new this.oc.BRepExtrema_DistShapeShape(v, s, undefined, undefined, this.range()), r = d.IsDone() && (d.InnerSolution() || d.Value() < 1e-7); d.delete(); return r; }
  /** Tilts the side walls, keeping their outline on the sketch plane. */
  private taper(solids: Solid[], fr: Frame, dir: V3, angle: number, fid: string): Solid[] {
    return solids.map(s => {
      try {
        const op = new this.oc.BRepOffsetAPI_DraftAngle(s.shape); for (const f of s.faces) if (f.name.startsWith(`${fid}:s:`)) { op.Add(this.oc.TopoDS.Face(f.shape), this.dir(dir), angle, this.pln(fr), true); if (!op.AddDone()) fail('This draft angle does not fit. Try a smaller one.'); }
        op.Build(this.range()); if (!op.IsDone()) fail('This draft angle does not fit. Try a smaller one.'); const r = op.Shape(); if (!new this.oc.BRepCheck_Analyzer(r, true, false).IsValid()) fail('This draft angle does not fit. Try a smaller one.'); return this.split(r, this.carry(op, s.faces, r, fid))[0];
      } catch (e) { if (e instanceof Fail) throw e; return fail('This draft angle does not fit. Try a smaller one.'); }
    });
  }
  private extrude(st: State, f: ExtrudeF, doc: Doc): State {
    const items = this.pick(st, f.profiles), fr = items[0].sk.frame, n = fr.n; let s = f.flip ? -1 : 1, back = 0, len: number; const open = f.end === 'next' || f.end === 'face'; let stop: { face: Shape; at: V3 } | null = null;
    if (f.end === 'face') {
      if (!f.to) return fail('Pick the face or plane to stop at.');
      if (f.to.kind === 'plane') { const p = this.plane(st, f.to); stop = { face: p, at: p.o }; } else { const { shape } = this.find(st, f.to as TopoRef), p = this.faceFrame(shape); stop = { face: p ?? shape, at: this.faceAt(shape) }; }
      if (stop.face.n) { const p = stop.face as Frame, k = v3.dot(p.n, n), at = toWorld(fr, items[0].r.at); if (Math.abs(k) > 1e-6) s = v3.dot(v3.sub(p.o, at), p.n) / k < 0 ? -1 : 1; } else s = v3.dot(v3.sub(stop.at, toWorld(fr, items[0].r.at)), n) < 0 ? -1 : 1;
    }
    if (f.end === 'all' || open) { len = this.far(st, items.map(i => i.r.face)) + (stop ? v3.dist(stop.at, toWorld(fr, items[0].r.at)) * 2 : 0); if (f.end === 'all' && f.second) back = len; else if (f.second) back = this.num(f.depth2 ?? '', doc, 'Second depth'); }
    else { len = this.num(f.depth, doc, 'Depth'); if (f.end === 'symmetric') back = len /= 2; else if (f.second) back = this.num(f.depth2 ?? '', doc, 'Second depth'); }
    if (stop?.face.n) { const R = len * 4; stop.face = new this.oc.BRepBuilderAPI_MakeFace(this.pln({ ...(stop.face as Frame), o: stop.at }), -R, R, -R, R).Face(); }
    const prism = (its: typeof items, l: number, d: number) => this.sweepTools(its, f.id, face => new this.oc.BRepPrimAPI_MakePrism(face, this.vec(v3.mul(n, d * l)), false, true));
    const angle = f.draft ? this.num(f.draftAngle ?? '', doc, 'Draft angle', 'angle') * (f.draftOut ? -1 : 1) : 0; if (Math.abs(angle) > 1.5) fail('Keep the draft angle under 85°.');
    const limit = (it: typeof items[0], tool: Solid[]): Solid[] => {
      const p = v3.add(toWorld(it.sk.frame, it.r.at), v3.mul(n, s * 1e-3)), miss = f.end === 'face' ? 'This shape does not fully meet that face. Pick a larger face or a plane.' : 'There is nothing in that direction to stop at. Try flipping it.'; if (!st.bodies.length && f.end === 'next') fail(miss);
      const all = st.bodies.map((b): Solid => b), cut = f.end === 'face' ? this.slice(tool, stop!.face, f.id, 'stop') : this.bool(f.op === 'remove' ? 'Common' : 'Cut', tool, all, f.id), r = cut.filter(x => x.faces.some(q => q.name === `${f.id}:start`) || this.holds(x.shape, p)); if (!r.length || (f.op !== 'remove' || f.end === 'face') && r.some(x => x.faces.some(q => q.name === `${f.id}:end`))) fail(miss); return r;
    };
    // just past the far side of the parts, so a taper is not made longer than it has to be
    const past = (d: number) => { const b = this.bbox(st.bodies.map(b => b.shape)); if (!b) return len; let m = 0; for (let i = 0; i < 8; i++) m = Math.max(m, d * v3.dot(v3.sub([i & 1 ? b.hi[0] : b.lo[0], i & 2 ? b.hi[1] : b.lo[1], i & 4 ? b.hi[2] : b.lo[2]], fr.o), n)); return m + 0.01; };
    let tools: Solid[];
    if (angle || open) {
      const one = (d: number, l: number) => this.join(items.flatMap(it => { let t = prism([it], f.end === 'all' ? past(d) : l, d); if (open && d === s) t = limit(it, t); return angle ? this.taper(t, fr, v3.mul(n, d), angle, f.id) : t; }), f.id);
      tools = one(s, len); if (back) tools = this.join([...tools, ...one(-s, back)], f.id);
    } else {
      tools = prism(items, len + back, s);
      if (back) { const t = new this.oc.gp_Trsf(); t.SetTranslation(this.vec(v3.mul(n, -s * back))); tools = tools.map(x => this.moved(x, t, '')); }
    }
    return this.use(st, tools, f);
  }
  /** Applies new solids to the parts and remembers them, so a pattern can repeat them. */
  private use(st: State, tools: Solid[], f: { id: string; op: BoolOp }): State { return { ...this.apply(st, tools, f.op, f.id), tools: { ...st.tools, [f.id]: { solids: tools, op: f.op } } }; }
  private revolve(st: State, f: RevolveF, doc: Doc): State {
    const items = this.pick(st, f.profiles), ax = this.axis(st, f.axis, 'revolve axis'), fr = items[0].sk.frame;
    if (Math.abs(v3.dot(ax.d, fr.n)) > 1e-6 || Math.abs(v3.dot(v3.sub(ax.o, fr.o), fr.n)) > 1e-5) fail('The axis must lie in the plane of the sketch.');
    const side = v3.cross(fr.n, ax.d);
    let lo = 0, hi = 0; for (const { r } of items) for (let i = 0; i < r.mesh.pos.length; i += 3) { const d = v3.dot(v3.sub([r.mesh.pos[i], r.mesh.pos[i + 1], r.mesh.pos[i + 2]], ax.o), side); lo = Math.min(lo, d); hi = Math.max(hi, d); }
    if (lo < -1e-4 && hi > 1e-4) fail('The profile crosses the axis. Keep it on one side.');
    const angle = f.full ? 2 * Math.PI : Math.min(this.num(f.angle, doc, 'Angle', 'angle'), 2 * Math.PI), full = angle > 2 * Math.PI - 1e-9;
    const a1 = new this.oc.gp_Ax1(this.pnt(ax.o), this.dir(v3.mul(ax.d, f.flip ? -1 : 1)));
    let tools = this.sweepTools(items, f.id, face => full ? new this.oc.BRepPrimAPI_MakeRevol(face, a1, false) : new this.oc.BRepPrimAPI_MakeRevol(face, a1, angle, false));
    if (f.mid && !full) { const t = new this.oc.gp_Trsf(); t.SetRotation(a1, -angle / 2); tools = tools.map(x => this.moved(x, t, '')); }
    return this.use(st, tools, f);
  }
  private path(st: State, refs: PathRef[]): Shape[] {
    return refs.flatMap(r => {
      if ('kind' in r) return [this.find(st, r).shape]; const s = st.sketches.find(s => s.id === r.sketch) ?? fail('The sketch used as the path no longer exists.');
      const es = r.ent ? s.data.ents.filter(e => e.id === r.ent) : s.data.ents.filter(e => !e.cons && e.type !== 'point'); if (!es.length) fail('The curve used as the path no longer exists.'); return es.flatMap(e => this.skEdges(s.data, e, s.frame));
    });
  }
  private sweep(st: State, f: SweepF): State {
    const items = this.pick(st, f.profiles); if (!f.path.length) fail('Pick the path to follow.'); const mw = new this.oc.BRepBuilderAPI_MakeWire(); mw.Add(this.list(this.path(st, f.path))); if (!mw.IsDone()) fail('The path has a gap or splits in two. It needs to be one unbroken line.');
    const spine = mw.Wire(), T = this.oc.BRepBuilderAPI_TransitionMode; if (this.explore(spine, 'EDGE').length < this.path(st, f.path).length) fail('The path has a gap or splits in two. It needs to be one unbroken line.');
    const tube = (wire: Shape, r: Region): Solid[] => {
      const msg = 'This profile cannot follow that path. The path may bend too tightly, or start too far from the profile.';
      try {
        const op = new this.oc.BRepOffsetAPI_MakePipeShell(spine); op.SetMode(false); op.SetTransitionMode(T.BRepBuilderAPI_RightCorner); op.Add(wire, false, false); op.Build(this.range()); if (!op.IsDone() || !op.MakeSolid()) fail(msg);
        const shape = op.Shape(), named: NF[] = r.edges.flatMap(e => this.unlist(op.Generated(e.shape)).map(s => ({ shape: s, name: `${f.id}:s:${e.ent}` }))); named.push({ shape: op.FirstShape(), name: `${f.id}:start` }, { shape: op.LastShape(), name: `${f.id}:end` }); return this.solid(shape, named, f.id, msg);
      } catch (e) { if (e instanceof Fail) throw e; return fail(msg); }
    };
    return this.use(st, this.join(items.flatMap(({ r }) => { const o = this.oc.BRepTools.OuterWire(r.face), inn = this.explore(r.face, 'WIRE').filter(w => !w.IsSame(o)); const a = tube(o, r); return inn.length ? this.bool('Cut', a, inn.flatMap(w => tube(w, r)), f.id) : a; }), f.id), f);
  }
  /** Wraps a freshly built shape as solids with named faces, turned right side out. */
  private solid(shape: Shape, named: NF[], fid: string, msg: string): Solid[] {
    let k = 0; const l = this.split(shape, this.explore(shape, 'FACE').map(f => ({ shape: f, name: named.find(n => n.shape.IsSame(f))?.name ?? `${fid}:n${k++}` })));
    if (!l.length || !new this.oc.BRepCheck_Analyzer(shape, true, false).IsValid()) fail(msg); return l.map(s => { if (this.volume(s.shape) >= 0) return s; const shape = this.oc.TopoDS.Solid(s.shape.Reversed()); return { shape, faces: this.explore(shape, 'FACE').map(f => ({ shape: f, name: s.faces.find(n => n.shape.IsSame(f))?.name ?? '?' })) }; });
  }
  private loft(st: State, f: LoftF): State {
    const items = this.pick(st, f.profiles), msg = 'These areas cannot be joined smoothly. Check their order and that they do not touch.'; if (items.length < 2) fail('Pick two or more areas, in order.'); if (items.some(({ r }) => this.explore(r.face, 'WIRE').length > 1)) fail('Areas with holes in them cannot be lofted. Loft the outside, then remove a second loft for the hole.');
    try {
      const op = new this.oc.BRepOffsetAPI_ThruSections(true, !!f.ruled, 1e-6); for (const { r } of items) op.AddWire(this.oc.BRepTools.OuterWire(r.face)); op.CheckCompatibility(true); op.Build(this.range()); if (!op.IsDone()) fail(msg);
      const named: NF[] = items[0].r.edges.flatMap(e => this.unlist(op.Generated(e.shape)).map(s => ({ shape: s, name: `${f.id}:s:${e.ent}` }))); named.push({ shape: op.FirstShape(), name: `${f.id}:start` }, { shape: op.LastShape(), name: `${f.id}:end` }); return this.use(st, this.solid(op.Shape(), named, f.id, msg), f);
    } catch (e) { if (e instanceof Fail) throw e; return fail(msg); }
  }
  private hole(st: State, f: HoleF, doc: Doc): State {
    const at: { p: V3; fr: Frame; id: string }[] = []; if (!f.spots.length) fail('Pick a sketch with points where the holes go.');
    for (const r of f.spots) {
      const s = st.sketches.find(s => s.id === r.sketch) ?? fail('The sketch that places these holes no longer exists.'), d = s.data; if (r.pt && !d.pts[r.pt] && r.pt !== 'O') fail('A point that places a hole no longer exists. Edit the feature and pick it again.');
      let ids = r.pt ? [r.pt] : d.ents.filter(e => e.type === 'point').map(e => e.p[0]); if (!ids.length) ids = d.ents.filter(e => !e.cons && (e.type === 'circle' || e.type === 'arc')).map(e => e.p[0]); if (!ids.length) fail('That sketch has no points. Add a point where each hole goes.');
      for (const id of ids) { const p = toWorld(s.frame, skP(d, id)); if (!at.some(q => v3.dist(q.p, p) < 1e-6)) at.push({ p, fr: s.frame, id: r.sketch + id }); }
    }
    const R = this.num(f.dia, doc, 'Diameter') / 2, L = f.end === 'all' ? this.far(st) + Math.max(0, ...at.map(a => this.reach(st, a.p))) : this.num(f.depth, doc, 'Depth'), q: V2[] = [[0, 0]];
    if (f.style === 'cbore') { const c = this.num(f.cbDia, doc, 'Counterbore diameter') / 2, d = this.num(f.cbDepth, doc, 'Counterbore depth'); if (c <= R) fail('The counterbore has to be wider than the hole.'); if (d >= L) fail('The counterbore has to be shallower than the hole.'); q.push([c, 0], [c, d], [R, d]); }
    else if (f.style === 'csink') { const c = this.num(f.csDia, doc, 'Countersink diameter') / 2, a = this.num(f.csAngle, doc, 'Countersink angle', 'angle'); if (c <= R) fail('The countersink has to be wider than the hole.'); if (a >= Math.PI) fail('Keep the countersink angle under 180°.'); const d = (c - R) / Math.tan(a / 2); if (d >= L) fail('The countersink is deeper than the hole.'); q.push([c, 0], [R, d]); } else q.push([R, 0]);
    q.push([R, L], [0, f.end === 'blind' && f.tip !== false ? L + R / Math.tan(59 * Math.PI / 180) : L]);
    const tools = at.flatMap(({ p, fr, id }) => {
      const d = v3.mul(fr.n, f.flip ? 1 : -1), mp = new this.oc.BRepBuilderAPI_MakeWire(), c = q.map(([r, z]) => this.pnt(v3.add(p, v3.add(v3.mul(fr.x, r), v3.mul(d, z))))); c.forEach((a, i) => mp.Add(new this.oc.BRepBuilderAPI_MakeEdge(a, c[(i + 1) % c.length]).Edge())); const face = new this.oc.BRepBuilderAPI_MakeFace(mp.Wire(), false).Face(), op = new this.oc.BRepPrimAPI_MakeRevol(face, new this.oc.gp_Ax1(this.pnt(p), this.dir(d)), false);
      const shape = op.Shape(), sides = q.slice(0, -1).map((a, i) => { const b = q[i + 1]; return { z: (a[1] + b[1]) / 2, flat: a[1] === b[1], n: a[1] === b[1] && !a[1] ? 'top' : a[0] === R && b[0] === R ? 'wall' : a[1] >= L ? 'tip' : a[1] === b[1] ? f.style + 'f' : f.style }; });
      const es = this.explore(shape, 'FACE').map(x => { const z = v3.dot(v3.sub(this.faceAt(x), p), d), flat = !!this.faceFrame(x), l = sides.filter(k => k.flat === flat).sort((a, b) => Math.abs(a.z - z) - Math.abs(b.z - z)); return { shape: x, name: short(`${f.id}:${id}:${l[0]?.n ?? 'x'}`) }; });
      return this.solid(shape, es, f.id, 'This hole cannot be made at that size.');
    });
    if (!st.bodies.length) fail('Make a part first, then add holes to it.'); if (!st.bodies.some(b => tools.some(t => this.touches(b.shape, t.shape)))) fail('These holes miss the part. Try flipping the direction.');
    return this.use(st, tools, { id: f.id, op: 'remove' });
  }
  private reach(st: State, p: V3) { const b = this.bbox(st.bodies.map(b => b.shape)); return b ? Math.max(v3.dist(p, b.lo), v3.dist(p, b.hi)) : 0; }
  private draft(st: State, f: DraftF, doc: Doc): State {
    if (!f.faces.length) fail('Pick the faces to tilt.'); const p = this.plane(st, f.plane), a = this.num(f.angle, doc, 'Angle', 'angle') * (f.flip ? -1 : 1), msg = 'These faces cannot be tilted by that angle. Try a smaller one, or pick the faces next to them too.'; if (Math.abs(a) > 1.5) fail('Keep the angle under 85°.');
    return this.perBody(st, f.faces, (b, fs) => { const op = new this.oc.BRepOffsetAPI_DraftAngle(b.shape); for (const s of fs) { op.Add(this.oc.TopoDS.Face(s), this.dir(p.n), a, this.pln(p), true); if (!op.AddDone()) fail(msg); } op.Build(this.range()); return { op, extra: [] }; }, f.id, msg);
  }
  private bodies(st: State, ids: string[], empty: string): Body[] { if (!ids.length) fail(empty); return ids.map(i => st.bodies.find(b => b.id === i) ?? fail('A part this feature used no longer exists. Edit the feature and pick it again.')); }
  private replace(st: State, from: Body[], solids: Solid[], fid: string): State {
    let made = st.made; const l = [...solids].sort((a, b) => this.volume(b.shape) - this.volume(a.shape)).map((s, i): Body => i ? { id: `${fid}.${from[0].id}.${i}`, name: `Part ${++made}`, ...s } : { ...from[0], ...s, mesh: undefined }); return { ...st, made, bodies: st.bodies.flatMap(b => b === from[0] ? l : from.includes(b) ? [] : [b]) };
  }
  private combine(st: State, f: CombineF): State {
    const A = this.bodies(st, f.parts, 'Pick the parts to work on.');
    if (f.how === 'add') { if (A.length < 2) fail('Pick two or more parts to join.'); return this.replace(st, A, this.bool('Fuse', A.slice(0, 1), A.slice(1), f.id), f.id); }
    const B = this.bodies(st, f.tools.filter(t => !f.parts.includes(t)), f.how === 'remove' ? 'Pick the parts to cut away.' : 'Pick the parts to overlap with.'); let out = st;
    for (const a of A) { const r = this.bool(f.how === 'remove' ? 'Cut' : 'Common', [a], B, f.id); if (!r.length) fail('Nothing would be left of the part.'); out = this.replace(out, [a], r, f.id); } return f.keep ? out : { ...out, bodies: out.bodies.filter(b => !B.some(t => t.id === b.id)) };
  }
  private divide(st: State, f: SplitF): State {
    const p = this.plane(st, f.plane), src = f.parts.length ? this.bodies(st, f.parts, '') : st.bodies; if (!src.length) fail('There is no part to split yet.'); const R = this.far(st) + this.reach(st, p.o), face = new this.oc.BRepBuilderAPI_MakeFace(this.pln(p), -R, R, -R, R).Face(); let out = st, n = 0;
    for (const b of src) { const r = this.slice([b], face, f.id, 'cut'); if (r.length > 1) { n++; out = this.replace(out, [b], r, f.id); } } if (!n) fail('That plane does not pass through the part.'); return out;
  }
  private move(st: State, f: MoveF, doc: Doc): State {
    const src = this.bodies(st, f.parts, 'Pick the parts to transform.'), t = new this.oc.gp_Trsf(), n = (e: string, w: string, k: 'length' | 'angle' = 'length') => evalExpr(e, k, doc.unit, this.vars) ?? fail(`${w}: ${whyBad(e, k, doc.unit, this.vars)}`);
    const k = f.flip ? -1 : 1;
    if (f.how === 'shift') t.SetTranslation(this.vec([n(f.dx, 'X'), n(f.dy, 'Y'), n(f.dz, 'Z')]));
    else if (f.how === 'line') { const a = this.axis(st, f.dir ?? null, 'direction'), own = f.own !== false; if (own && !a.len) fail('That has no length of its own. Pick a straight line or edge, or type a distance.'); t.SetTranslation(this.vec(v3.mul(a.d, k * (own ? a.len! : n(f.dist ?? '', 'Distance'))))); }
    else if (f.how === 'points') { const a = this.point(st, f.from, 'the point to move from'), b = this.point(st, f.onto, 'the point to move to'); t.SetTranslation(this.vec(v3.sub(b, a))); }
    else if (f.how === 'scale') { const s = evalExpr(f.factor ?? '', 'number', doc.unit, this.vars) ?? fail(`Scale: ${whyBad(f.factor ?? '', 'number', doc.unit, this.vars)}`); if (s < 1e-4 || s > 1e4) fail('Use a scale between 0.0001 and 10000.'); t.SetScale(this.pnt(f.about ? this.point(st, f.about, 'the point to scale about') : [0, 0, 0]), s); }
    else if (f.how === 'turn') { const a = this.axis(st, f.axis); t.SetRotation(new this.oc.gp_Ax1(this.pnt(a.o), this.dir(a.d)), k * n(f.angle, 'Angle', 'angle')); }
    if (f.copy || f.how === 'copy') return this.apply(st, src.map(b => this.moved(b, t, `${f.id}:`)), 'new', f.id); return { ...st, bodies: st.bodies.map(b => src.includes(b) ? { ...b, ...this.moved(b, t, ''), mesh: undefined } : b) };
  }
  private planeBy(st: State, f: PlaneF, doc: Doc): Frame {
    const how = f.how ?? 'offset', val = (e: string, w: string, k: 'length' | 'angle' | 'number' = 'length') => evalExpr(e, k, doc.unit, this.vars) ?? fail(`${w}: ${whyBad(e, k, doc.unit, this.vars)}`);
    if (how === 'curve') {
      if (!f.curve) return fail('Pick the curve to cross.'); const e = this.path(st, [f.curve])[0], c = new this.oc.BRepAdaptor_Curve(e), a = c.FirstParameter(), z = c.LastParameter(), k = Math.min(100, Math.max(0, val(f.along ?? '0', 'Position', 'number'))) / 100, u = a + (z - a) * k, h = (z - a) * 1e-5, p = this.xyz(c.EvalD0(u)), q0 = this.xyz(c.EvalD0(Math.max(a, u - h))), q1 = this.xyz(c.EvalD0(Math.min(z, u + h)));
      const n = v3.mul(v3.unit(v3.sub(q1, q0)), f.flip ? -1 : 1); return { ...frameFor(p, n), o: p };
    }
    const b = this.plane(st, f.base); if (how === 'offset') return { ...b, o: v3.add(b.o, v3.mul(b.n, val(f.dist, 'Distance') * (f.flip ? -1 : 1))) };
    if (how === 'mid') {
      const c = this.plane(st, f.base2 ?? null), x = v3.cross(b.n, c.n), xx = v3.dot(x, x); if (xx < 1e-10) return frameFor(v3.mul(v3.add(b.o, c.o), .5), b.n);
      const d1 = v3.dot(b.o, b.n), d2 = v3.dot(c.o, c.n), p = v3.mul(v3.add(v3.mul(v3.cross(c.n, x), d1), v3.mul(v3.cross(x, b.n), d2)), 1 / xx); return frameFor(p, f.flip ? v3.sub(b.n, c.n) : v3.add(b.n, c.n));
    }
    const ax = this.axis(st, f.axis ?? null, 'line to turn about'), a = val(f.angle ?? '45', 'Angle', 'angle') * (f.flip ? -1 : 1), d = ax.d, n = b.n; const rot = v3.add(v3.add(v3.mul(n, Math.cos(a)), v3.mul(v3.cross(d, n), Math.sin(a))), v3.mul(d, v3.dot(d, n) * (1 - Math.cos(a)))); return frameFor(ax.o, rot);
  }
  private perBody(st: State, refs: TopoRef[], fn: (b: Body, shapes: Shape[], refs: TopoRef[]) => { op: any; extra: NF[] }, fid: string, msg: string): State {
    const by = new Map<Body, { s: Shape[]; r: TopoRef[] }>();
    for (const r of refs) { const { body, shape } = this.find(st, r); const e = by.get(body) ?? by.set(body, { s: [], r: [] }).get(body)!; if (!e.s.some(x => x.IsSame(shape))) { e.s.push(shape); e.r.push(r); } }
    const bodies = st.bodies.map(b => {
      const h = by.get(b); if (!h) return b;
      let res: Solid[] = [];
      try { const { op, extra } = fn(b, h.s, h.r); if (!op.IsDone()) fail(msg); const s = op.Shape(); res = this.split(s, this.carry(op, b.faces, s, fid, extra)); }
      catch (e) { if (e instanceof Fail) throw e; fail(msg); }
      if (res.length !== 1 || this.volume(res[0].shape) <= 1e-9 || !new this.oc.BRepCheck_Analyzer(res[0].shape, true, false).IsValid()) fail(msg);
      return { ...b, ...res[0], mesh: undefined };
    });
    return { ...st, bodies };
  }
  private blend(st: State, f: Extract<Feature, { type: 'fillet' | 'chamfer' }>, doc: Doc): State {
    if (!f.edges.length) fail('Pick one or more edges.');
    const isF = f.type === 'fillet', v = isF ? this.num(f.radius, doc, 'Radius') : this.num(f.dist, doc, 'Distance'), how = isF ? 'equal' : f.how ?? 'equal';
    const v2 = how === 'two' ? this.num((f as any).dist2 ?? '', doc, 'Second distance') : how === 'angle' ? this.num((f as any).angle ?? '', doc, 'Angle', 'angle') : 0; if (how === 'angle' && v2 >= Math.PI / 2) fail('Keep the angle under 90°.');
    // a picked face stands for all of its edges
    const refs = f.edges.flatMap((r): TopoRef[] => {
      if (r.kind !== 'face') return [r]; const { body, shape } = this.find(st, r), es = this.explore(shape, 'EDGE');
      return this.topoOf(body).edges.filter(e => es.some(x => x.IsSame(e.shape))).map(e => ({ kind: 'edge', name: e.name, at: e.mid }));
    });
    return this.perBody(st, refs, (b, es) => {
      const op = isF ? new this.oc.BRepFilletAPI_MakeFillet(b.shape) : new this.oc.BRepFilletAPI_MakeChamfer(b.shape);
      for (const e of es) if (how === 'equal') op.Add(v, e); else { const sides = b.faces.filter(q => this.explore(q.shape, 'EDGE').some(x => x.IsSame(e))).sort((p, q) => p.name < q.name ? -1 : 1), face = this.oc.TopoDS.Face(sides[(f as any).flip && sides[1] ? 1 : 0].shape); if (how === 'two') op.Add(v, v2, e, face); else op.AddDA(v, v2, e, face); } op.Build(this.range());
      if (!op.IsDone()) fail(isF ? 'This radius does not fit. Try a smaller one.' : 'This chamfer does not fit. Try a smaller distance.');
      const extra: NF[] = []; for (const e of this.topoOf(b).edges) for (const s of this.unlist(op.Generated(e.shape))) if (s.ShapeType() === 'TopAbs_FACE') extra.push({ shape: s, name: short(`${f.id}:f:${e.name}`) });
      return { op, extra };
    }, f.id, isF ? 'This radius does not fit. Try a smaller one.' : 'This chamfer does not fit. Try a smaller distance.');
  }
  private shell(st: State, f: Extract<Feature, { type: 'shell' }>, doc: Doc): State {
    if (!f.faces.length) fail('Pick the faces to open.'); const t = this.num(f.thick, doc, 'Thickness');
    return this.perBody(st, f.faces, (b, fs) => {
      const op = new this.oc.BRepOffsetAPI_MakeThickSolid();
      op.MakeThickSolidByJoin(b.shape, this.list(fs), -t, 1e-4, this.oc.BRepOffset_Mode.BRepOffset_Skin, false, false, this.oc.GeomAbs_JoinType.GeomAbs_Intersection, false, this.range());
      const extra: NF[] = []; if (op.IsDone()) for (const x of b.faces) for (const s of this.unlist(op.Generated(x.shape))) if (s.ShapeType() === 'TopAbs_FACE') extra.push({ shape: s, name: short(`${f.id}:i:${x.name}`) });
      return { op, extra };
    }, f.id, 'This thickness does not fit. Try a thinner wall.');
  }
  private repeat(st: State, f: MirrorF | LinearF | CircularF, ts: { t: any; tag: string }[]): State {
    if (f.what === 'part') {
      const src = f.parts?.length ? st.bodies.filter(b => f.parts!.includes(b.id)) : st.bodies; if (!src.length) fail('There is no part to copy yet.');
      const copies = src.map(b => ts.map(({ t, tag }) => this.moved(b, t, `${f.id}:${tag}:`)));
      if (f.op === 'new') return this.apply(st, copies.flat(), 'new', f.id);
      let out = st;
      src.forEach((b, i) => {
        const r = this.bool('Fuse', [b], copies[i], f.id).sort((a, c) => this.volume(c.shape) - this.volume(a.shape)); let made = out.made;
        const nb = r.map((s, k): Body => k ? { id: `${f.id}.${b.id}.${k}`, name: `Part ${++made}`, ...s } : { ...b, ...s, mesh: undefined });
        out = { ...out, made, bodies: out.bodies.flatMap(x => x.id === b.id ? nb : [x]) };
      });
      return out;
    }
    if (!f.features.length) fail('Pick the features to repeat, in the feature list.');
    const tools = { ...st.tools }; let out = st;
    for (const id of f.features) {
      const src = st.tools[id] ?? fail('Only features that add or remove a shape can be repeated. For others, repeat the whole part.');
      const c = ts.flatMap(({ t, tag }) => src.solids.map(s => this.moved(s, t, `${f.id}:${tag}:`)));
      out = this.apply(out, c, src.op, `${f.id}.${id}`);
      if (f.features.length === 1) tools[f.id] = { solids: [...src.solids, ...c], op: src.op };
    }
    return { ...out, tools };
  }
  private step(st: State, f: Feature, doc: Doc): State {
    const T = () => new this.oc.gp_Trsf();
    switch (f.type) {
      case 'sketch': { const frame = this.plane(st, f.plane); this.warn = staleDim(f.data, this.vars, doc.unit); return { ...st, sketches: [...st.sketches, { id: f.id, frame, data: f.data, regions: this.regions(f.data, frame) }] }; }
      case 'plane': return { ...st, planes: [...st.planes, { id: f.id, frame: this.planeBy(st, f, doc) }] };
      case 'sweep': return this.sweep(st, f); case 'loft': return this.loft(st, f); case 'hole': return this.hole(st, f, doc); case 'draft': return this.draft(st, f, doc);
      case 'combine': return this.combine(st, f); case 'split': return this.divide(st, f); case 'move': return this.move(st, f, doc);
      case 'import': { let made = st.made; const l = this.imported(f.file, f.unit ? PER[f.unit] : 1); return { ...st, bodies: [...st.bodies, ...l.map((s, i): Body => ({ id: `${f.id}.${i}`, name: (++made, s.name || `Part ${made}`), shape: s.shape, faces: s.faces.map((x, j) => ({ shape: x.shape, name: `${f.id}:${i}.${j}` })) }))], made }; }
      case 'drop': { const d = this.bodies(st, f.parts, 'Pick the parts to delete.'); return { ...st, bodies: st.bodies.filter(b => !d.includes(b)) }; }
      case 'extrude': return this.extrude(st, f, doc);
      case 'revolve': return this.revolve(st, f, doc);
      case 'fillet': case 'chamfer': return this.blend(st, f, doc);
      case 'shell': return this.shell(st, f, doc);
      case 'mirror': { const p = this.plane(st, f.plane), t = T(); t.SetMirror(new this.oc.gp_Ax2(this.pnt(p.o), this.dir(p.n), this.dir(p.x))); return this.repeat(st, f, [{ t, tag: 'm' }]); }
      case 'linear': {
        const cnt = (e: string, w: string) => { const v = Math.round(this.num(e, doc, w, 'number')); return v > 500 ? fail(`${w} is limited to 500.`) : v; };
        const n1 = cnt(f.count, 'Count'), n2 = f.second ? cnt(f.count2, 'Second count') : 1; if (n1 * n2 < 2) fail('The count must be at least 2.'); if (n1 * n2 > 500) fail('That is more than 500 copies.');
        const a = v3.mul(this.axis(st, f.dir, 'direction').d, this.num(f.dist, doc, 'Distance') * (f.flip ? -1 : 1));
        const b: V3 = f.second ? v3.mul(this.axis(st, f.dir2, 'second direction').d, this.num(f.dist2, doc, 'Second distance') * (f.flip2 ? -1 : 1)) : [0, 0, 0];
        const ts = []; for (let j = 0; j < n2; j++) for (let i = 0; i < n1; i++) if (i || j) { const t = T(); t.SetTranslation(this.vec(v3.add(v3.mul(a, i), v3.mul(b, j)))); ts.push({ t, tag: `${i},${j}` }); }
        return this.repeat(st, f, ts);
      }
      case 'circular': {
        const n = Math.round(this.num(f.count, doc, 'Count', 'number')); if (n < 2) fail('The count must be at least 2.'); if (n > 500) fail('That is more than 500 copies.');
        const ax = this.axis(st, f.axis), tot = this.num(f.angle, doc, 'Angle', 'angle'), a1 = new this.oc.gp_Ax1(this.pnt(ax.o), this.dir(ax.d));
        const step = !f.equal ? tot : Math.abs(tot - 2 * Math.PI) < 1e-9 ? tot / n : tot / (n - 1);
        return this.repeat(st, f, Array.from({ length: n - 1 }, (_, i) => { const t = T(); t.SetRotation(a1, step * (i + 1)); return { t, tag: String(i + 1) }; }));
      }
    }
  }
  private message(e: unknown): string {
    if (e instanceof Fail) return e.message;
    try { const m = this.oc.getExceptionMessage?.(e); if (m) return `The geometry engine could not build this (${Array.isArray(m) ? m[1] || m[0] : m}).`; } catch { /* fall through */ }
    return `The geometry engine could not build this${e instanceof Error ? ` (${e.message})` : ''}.`;
  }

  private run(doc: Job): { state: State; errors: Record<string, string> } {
    let st: State = { bodies: [], sketches: [], planes: [], tools: {}, made: 0 }; const errors: Record<string, string> = {}; let same = true;
    if (doc.assembly) { st.bodies = doc.assembly.items.flatMap(i => { const src = doc.assembly!.docs[i.tab], b = src && this.run(src).state.bodies.find(b => b.id === i.part); if (!b) return []; const t = new this.oc.gp_Trsf(), [X, Y, Z] = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).map(a => qrot(i.turn, a)); t.SetValues(X[0], Y[0], Z[0], i.at[0], X[1], Y[1], Z[1], i.at[1], X[2], Y[2], Z[2], i.at[2]); return [{ ...this.moved(b, t, ''), id: i.id, name: i.name }]; }); return { state: st, errors }; }
    const slot = `${doc.id}/${doc.tab ?? 'main'}`; this.cache = this.kept.get(slot) ?? []; this.kept.delete(slot); this.kept.set(slot, this.cache); if (this.kept.size > 6) this.kept.delete(this.kept.keys().next().value!);
    { const { vars } = evalVars(doc); this.vars = vars; this.varKey = JSON.stringify(vars); }
    const feats = doc.features.slice(0, doc.rollback ?? doc.features.length).filter(f => !f.suppressed);
    feats.forEach((f, i) => {
      const { name: _n, hidden: _h, ...def } = f as any; const body = JSON.stringify(def), key = doc.unit + body + (body.includes('#') ? this.varKey : '');
      const c = this.cache[i];
      if (same && c?.key === key) { st = c.state; if (c.error) errors[f.id] = c.error; return; }
      if (same) { same = false; this.cache.length = i; }
      let error: string | undefined;
      this.warn = null; try { st = this.step(st, f, doc); error = this.warn ?? undefined; } catch (e) { error = this.message(e); } if (error) errors[f.id] = error;
      this.cache.push({ key, state: st, error });
    });
    return { state: st, errors };
  }
  evaluate(doc: Job): EvalResult {
    const t = performance.now(), { state, errors } = this.run(doc);
    return {
      bodies: state.bodies.map(b => ({ ...(b.mesh ??= this.meshBody(b)), id: b.id, name: b.name })),
      sketches: state.sketches.map(s => ({ id: s.id, frame: s.frame, regions: s.regions.map(r => r.mesh) })),
      planes: state.planes, errors, ms: performance.now() - t,
    };
  }

  // ---------- files brought in ----------
  private files = new Map<string, string | Solid[]>();
  /** Takes the text of a STEP file or a mesh, to be read when a feature needs it. */
  file(id: string, text: string) { if (!this.files.has(id)) this.files.set(id, text); }
  private meshes = new Map<string, Solid[]>();
  /** Solids from closed triangle meshes. Triangles that lie in one plane become one flat face, so sketches and other tools can use it. */
  private meshed(id: string, text: string, k: number): Solid[] {
    const key = `${id}@${k}`, had = this.meshes.get(key); if (had) return had; const oc = this.oc;
    const B = new oc.TopoDS_Builder(), shell = (s: Skin) => { // neighbours share corners and edges, so nothing has to be matched up afterwards
      const v: Shape[] = []; for (let i = 0; i < s.pos.length; i += 3) v.push(new oc.BRepBuilderAPI_MakeVertex(this.pnt([s.pos[i] * k, s.pos[i + 1] * k, s.pos[i + 2] * k])).Vertex()); const edges = new Map<number, Shape>(), edge = (a: number, b: number) => { const key = Math.min(a, b) * v.length + Math.max(a, b); let e = edges.get(key); if (!e) { const m = new oc.BRepBuilderAPI_MakeEdge(v[Math.min(a, b)], v[Math.max(a, b)]); e = m.Edge(); m.delete(); edges.set(key, e); } return a < b ? e : oc.TopoDS.Edge(e.Reversed()); };
      const out = new oc.TopoDS_Shell(); B.MakeShell(out); for (let i = 0; i < s.idx.length; i += 3) { const [a, b, c] = s.idx.slice(i, i + 3), w = new oc.BRepBuilderAPI_MakeWire(edge(a, b), edge(b, c), edge(c, a)), f = new oc.BRepBuilderAPI_MakeFace(w.Wire(), true); if (!f.IsDone()) fail('This mesh could not be made into a solid.'); B.Add(out, f.Face()); w.delete(); f.delete(); } out.Closed(true); return out;
    };
    const l = fromKept(text).map(p => { const b = new oc.BRepBuilderAPI_MakeSolid(shell(p.skins[0])); for (const s of p.skins.slice(1)) b.Add(shell(s)); let shape = b.Solid(); const u = new oc.ShapeUpgrade_UnifySameDomain(shape, true, true, false); u.SetAngularTolerance(1e-4); u.Build(); const one = this.explore(u.Shape(), 'SOLID'); if (one.length === 1 && Math.abs(this.volume(one[0]) / this.volume(shape) - 1) < 1e-4) shape = one[0]; u.delete(); if (this.volume(shape) < 0) shape = shape.Reversed(); return { shape, name: p.name, faces: this.explore(shape, 'FACE').map(f => ({ shape: f, name: '' })) }; }); this.meshes.set(key, l); return l;
  }
  private imported(id: string, k = 1): (Solid & { name?: string })[] {
    const had = this.files.get(id); if (had === undefined) fail('The imported file is missing from this project. Import it again.'); if (typeof had !== 'string') return had!; if (isMesh(had)) return this.meshed(id, had, k);
    const oc = this.oc, r = new oc.STEPControl_Reader(); oc.FS.writeFile('/in.step', had); const ok = r.ReadFile('/in.step'); oc.FS.unlink('/in.step'); if (ok !== 'IFSelect_RetDone') fail("This file can't be read as STEP. It may be damaged.");
    r.TransferRoots(this.range()); const all: Shape[] = []; for (let i = 1; i <= r.NbShapes(); i++) all.push(r.Shape(i)); r.delete(); let solids = all.flatMap(s => this.explore(s, 'SOLID'));
    // some programs write a closed skin without calling it a solid
    if (!solids.length) solids = all.flatMap(s => this.explore(s, 'SHELL')).flatMap(s => { if (!oc.BRep_Tool.IsClosed(s)) return []; let b = new oc.BRepBuilderAPI_MakeSolid(s).Solid(); if (this.volume(b) < 0) b = b.Reversed(); return this.volume(b) > 1e-9 ? [b] : []; });
    if (!solids.length) fail('There are no solid parts in this file, only surfaces or curves.'); if (solids.length > 500) fail(`This file has ${solids.length} parts, and the most this app takes is 500.`);
    const l = solids.map(shape => ({ shape, faces: this.explore(shape, 'FACE').map(f => ({ shape: f, name: '' })) })); this.files.set(id, l); return l;
  }

  // ---------- output ----------
  private tessellate(faces: Shape[], tol: number, angle = 0.11) {
    const oc = this.oc, pos: number[] = [], nor: number[] = [], idx: number[] = [], span: [number, number][] = [];
    for (const f of faces) {
      const loc = new oc.TopLoc_Location(); let tr = oc.BRep_Tool.Triangulation(f, loc, 0);
      if (!tr) { new oc.BRepMesh_IncrementalMesh(f, tol, false, angle, false); tr = oc.BRep_Tool.Triangulation(f, loc, 0); }
      const start = idx.length; if (!tr) { span.push([start, 0]); continue; }
      oc.BRepLib_ToolTriangulatedShape.ComputeNormals(f, tr);
      const base = pos.length / 3, rev = f.Orientation() === 'TopAbs_REVERSED', s = rev ? -1 : 1, id = loc.IsIdentity(), T = id ? null : loc.Transformation();
      const m = T && [1, 2, 3].map(r => [1, 2, 3, 4].map(c => T.Value(r, c)));
      for (let i = 1, n = tr.NbNodes(); i <= n; i++) {
        let p = this.xyz(tr.Node(i)), q = this.xyz(tr.Normal(i));
        if (m) { p = m.map((r: number[]) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + r[3]) as V3; q = m.map((r: number[]) => r[0] * q[0] + r[1] * q[1] + r[2] * q[2]) as V3; }
        pos.push(...p); nor.push(q[0] * s, q[1] * s, q[2] * s);
      }
      for (let i = 1, n = tr.NbTriangles(); i <= n; i++) { const k = tr.Triangle(i), a = k.Value(1), b = k.Value(2), c = k.Value(3); k.delete(); idx.push(base + a - 1, base + (rev ? c : b) - 1, base + (rev ? b : c) - 1); }
      span.push([start, idx.length - start]);
    }
    return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), idx: Uint32Array.from(idx), span };
  }
  private meshBody(b: Body): BodyMesh {
    const oc = this.oc, box = this.bbox([b.shape])!, size = v3.dist(box.lo, box.hi), tol = Math.max(0.002, Math.min(0.5, size / 1500));
    new oc.BRepMesh_IncrementalMesh(b.shape, tol, false, 0.11, false);
    const m = this.tessellate(b.faces.map(f => f.shape), tol), topo = this.topoOf(b);
    const faces: FaceInfo[] = b.faces.map((f, i) => {
      const frame = this.faceFrame(f.shape) ?? undefined, axis = frame ? undefined : this.faceAxis(f.shape) ?? undefined;
      return { name: f.name, at: this.faceAt(f.shape), planar: !!frame, frame, axis, r: axis?.r, area: this.area(f.shape), start: m.span[i][0], count: m.span[i][1] };
    });
    const edges: EdgeInfo[] = topo.edges.map(e => {
      const c = new oc.BRepAdaptor_Curve(e.shape), g = new oc.GCPnts_TangentialDeflection(c, c.FirstParameter(), c.LastParameter(), 0.08, tol, 2, 1e-9, 1e-7), n = g.NbPoints(), pts = new Float32Array(n * 3);
      let len = 0, prev: V3 | null = null; for (let i = 0; i < n; i++) { const p = this.xyz(g.Value(i + 1)); pts.set(p, i * 3); if (prev) len += v3.dist(p, prev); prev = p; }
      const kind = String(c.GetType()).replace('GeomAbs_', '').toLowerCase(); let ci = {};
      if (kind === 'circle') { const k = c.Circle(), a = k.Axis(); const r = k.Radius(); ci = { c: this.xyz(a.Location()), n: this.xyz(a.Direction()), r }; len = r * Math.abs(c.LastParameter() - c.FirstParameter()); }
      const a = this.xyz(c.EvalD0(c.FirstParameter())), z = this.xyz(c.EvalD0(c.LastParameter())); c.delete(); g.delete();
      return { name: e.name, at: e.mid, pts, kind, len, a, b: z, ...ci };
    });
    const verts: BodyMesh['verts'] = []; const at: { p: V3; n: string[] }[] = [], cells = new Map<string, (typeof at)[number][]>(), near = (c: number) => [...new Set([Math.floor((c - 1e-5) * 1e3), Math.floor((c + 1e-5) * 1e3)])];
    for (const e of edges) for (const p of [e.a, e.b]) { const keys = near(p[0]).flatMap(x => near(p[1]).flatMap(y => near(p[2]).map(z => `${x},${y},${z}`))), h = keys.flatMap(k => cells.get(k) ?? []).find(x => v3.dist(x.p, p) < 1e-5); if (h) { h.n.push(e.name); continue; } const c = { p, n: [e.name] }, k = p.map(c => Math.floor(c * 1e3)).join(); at.push(c); const l = cells.get(k); l ? l.push(c) : cells.set(k, [c]); } for (const c of at) verts.push({ name: cornerName(c.n), at: c.p });
    return { id: b.id, name: b.name, pos: m.pos, nor: m.nor, idx: m.idx, faces, edges, verts, volume: this.volume(b.shape) };
  }
  /** Sizes of what is selected, and the shortest gap when there are two things. */
  measure(doc: Job, refs: (TopoRef | { body: string })[]) {
    const { state: st } = this.run(doc), shapes = refs.map(r => 'body' in r ? st.bodies.find(b => b.id === r.body)?.shape : r.kind === 'vertex' ? new this.oc.BRepBuilderAPI_MakeVertex(this.pnt(r.at)).Vertex() : this.find(st, r).shape).filter(Boolean); let gap: { d: number; a: V3; b: V3 } | null = null;
    if (shapes.length === 2 && refs.length === 2) { const d = new this.oc.BRepExtrema_DistShapeShape(shapes[0], shapes[1], undefined, undefined, this.range()); if (d.IsDone() && d.NbSolution()) gap = { d: d.Value(), a: this.xyz(d.PointOnShape1(1)), b: this.xyz(d.PointOnShape2(1)) }; d.delete(); }
    const parts = refs.flatMap(r => { const b = 'body' in r && st.bodies.find(b => b.id === r.body); if (!b) return []; const g = new this.oc.GProp_GProps(); this.oc.BRepGProp.VolumeProperties(b.shape, g, false, false, false); const c = this.xyz(g.CentreOfMass()), volume = g.Mass(); g.delete(); const x = this.bbox([b.shape])!; return [{ id: b.id, volume, area: this.area(b.shape), c, size: v3.sub(x.hi, x.lo) }]; }); return { gap, parts };
  }
  private chosen(doc: Job, ids?: string[]) { const { state } = this.run(doc); const b = ids?.length ? state.bodies.filter(b => ids.includes(b.id)) : state.bodies; return b.length ? b : fail('There is no part to export yet.'); }
  step3d(doc: Job, ids?: string[]): string {
    const oc = this.oc, w = new oc.STEPControl_Writer();
    for (const b of this.chosen(doc, ids)) w.Transfer(b.shape, oc.STEPControl_StepModelType.STEPControl_AsIs, true, this.range());
    if (w.Write('/out.step') !== 'IFSelect_RetDone') fail('The STEP file could not be written.');
    const s = oc.FS.readFile('/out.step', { encoding: 'utf8' }); oc.FS.unlink('/out.step'); return s;
  }
  /** Triangles of each part, for the mesh formats. */
  shown(doc: Job, ids?: string[]) { return this.chosen(doc, ids).map(b => { const m = b.mesh ??= this.meshBody(b); return { id: b.id, name: b.name, pos: m.pos, idx: m.idx }; }); }
  stl(doc: Job, ids?: string[]): Uint8Array {
    const ms = this.chosen(doc, ids).map(b => b.mesh ??= this.meshBody(b)), n = ms.reduce((s, m) => s + m.idx.length / 3, 0);
    const buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf); dv.setUint32(80, n, true); let o = 84;
    for (const m of ms) for (let i = 0; i < m.idx.length; i += 3) {
      const p = [0, 1, 2].map(k => { const j = m.idx[i + k] * 3; return [m.pos[j], m.pos[j + 1], m.pos[j + 2]] as V3; });
      for (const v of [v3.unit(v3.cross(v3.sub(p[1], p[0]), v3.sub(p[2], p[0]))), ...p]) for (const c of v) { dv.setFloat32(o, c, true); o += 4; } o += 2;
    }
    return new Uint8Array(buf);
  }
  messageOf = (e: unknown) => this.message(e);
}
