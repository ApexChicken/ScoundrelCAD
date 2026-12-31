/** The 3D view: camera, drawing, and finding what is under the pointer. */
import * as T from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import type { EvalResult, Frame, SketchData, SkImage, TopoRef, V2, V3 } from '../core/types';
import { STD, toWorld, v3 } from '../core/space';
import { polyline } from '../core/geom';
import { NO_TURN, type Q } from '../core/place';
import { isPicture } from '../core/share';
import { cornersOf } from './images';

export type Sel =
  | { t: 'face' | 'edge' | 'vertex'; ref: TopoRef; body: string }
  | { t: 'region'; sketch: string; ents: string[]; at: V2 }
  | { t: 'sketchline'; sketch: string; ent: string }
  | { t: 'plane'; id: string } | { t: 'part'; id: string }
  | { t: 'spot'; sketch: string; pt: string };
export type SelKind = Sel['t'];
const at2 = (a: number[], b: number[], e: number) => a.every((c, i) => Math.abs(c - b[i]) < e);
export const sameSel = (a: Sel, b: Sel): boolean => {
  if (a.t === 'plane' || a.t === 'part') return a.t === b.t && a.id === (b as typeof a).id; if (a.t === 'spot') return b.t === 'spot' && a.pt === b.pt && a.sketch === b.sketch;
  if (a.t === 'region') return b.t === 'region' && a.sketch === b.sketch && a.ents.join() === b.ents.join() && at2(a.at, b.at, 1e-6); if (a.t === 'sketchline') return b.t === 'sketchline' && a.ent === b.ent && a.sketch === b.sketch;
  return a.t === b.t && a.ref.name === (b as typeof a).ref.name && v3.dist(a.ref.at, (b as typeof a).ref.at) < 1e-4;
};

/** Canvas colours; the theme changes them in place. */
export const C = { ink: '#1c2430', blue: '#2743b5', brass: '#e08600', hover: '#f5a623', plane: '#5f7fae', ground: '#f7f9fb', red: '#c4302b', edge: '#27303c', sketch: '#4a5a86', planeLine: '#9aaccb', name: '#5a6d93', soft: '#7b8694', card: '#ffffff', cardLine: '#c3cbd5', hot: '#ffe2ad', tip: '#1c2430', tipText: '#ffffff', area: '#7f93c9' };
const PARTS = ['#b9c3cd', '#c9b98f', '#9fb7a8', '#b5a5bd', '#a9bccf', '#c4a99a'];
/** The colour a part has until one is chosen. */
export const partHue = (name: string, i: number) => PARTS[Math.abs(parseInt(name.replace(/\D/g, '')) - 1 || i) % PARTS.length];
const tmp = new T.Vector3();
export interface SketchView { id: string; frame: Frame; data: SketchData; regions: EvalResult['sketches'][0]['regions'] }
export interface PlaneView { id: string; name: string; frame: Frame }
export interface ImageView { frame: Frame; image: SkImage; src: string }
export interface SceneData { images?: ImageView[]; result: EvalResult | null; /** geometry to pick from, when it differs from what is drawn */ pickFrom: EvalResult | null; sketches: SketchView[]; planes: PlaneView[]; looks?: Record<string, { color?: string }> }

const ISO: V3 = [1, -1, 1];
const V = (a: V3) => new T.Vector3(...a);
export class Viewport {
  cam = new T.OrthographicCamera(-1, 1, 1, -1, -1e5, 1e5);
  target = new T.Vector3(); quat = new T.Quaternion(); /** mm per pixel */ scale = 0.35;
  w = 1; h = 1; private gl: T.WebGLRenderer; private scene = new T.Scene(); private head = new T.DirectionalLight('#ffffff', 2.1);
  private solids = new T.Group(); private flats = new T.Group(); private marks = new T.Group();
  private lineMats: LineMaterial[] = []; private edgeMat = this.lm(C.edge, 1.3);
  data: SceneData = { result: null, pickFrom: null, sketches: [], planes: [] };
  onDraw: () => void = () => {}; onView: () => void = () => {};
  private dirty = true; private anim: { q0: T.Quaternion; q1: T.Quaternion; t0: T.Vector3; t1: T.Vector3; s0: number; s1: number; at: number } | null = null;
  planeSize = 60; private pickers: { body: string; mesh: T.Mesh }[] = [];

  constructor(public canvas: HTMLCanvasElement) {
    this.gl = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.gl.setClearColor(C.ground); this.scene.add(new T.HemisphereLight('#ffffff', '#8d98a6', 1.5), this.head, this.solids, this.flats, this.marks);
    this.quat.copy(this.lookQuat(ISO)); new ResizeObserver(() => this.resize()).observe(canvas.parentElement!); this.resize();
    const loop = (t: number) => { requestAnimationFrame(loop); if (this.anim) this.animate(t); if (this.dirty) { this.dirty = false; this.render(); } }; requestAnimationFrame(loop);
  }
  private lm(color: string, width: number, top = false) { const m = new LineMaterial({ color, linewidth: width, depthTest: !top, transparent: top }); m.polygonOffset = true; this.lineMats.push(m); return m; }
  /** Takes up the colours of the current theme. */
  recolor() { this.gl.setClearColor(C.ground, 1); this.edgeMat.color.set(C.edge); this.planeMat.color.set(C.planeLine); this.hiMat.sel.color.set(C.brass); this.hiMat.hov.color.set(C.hover); this.invalidate(); }
  /** A small see-through picture of a model from the standard corner, for the home page. */
  snapshot(d: SceneData, w = 480, h = 320): string {
    const keep = { d: this.data, t: this.target.clone(), q: this.quat.clone(), s: this.scale, a: this.anim }; let out = '';
    try {
      this.anim = null; this.clear(this.marks); this.setScene({ ...d, planes: [], pickFrom: null }); if (d.result?.bodies.length || d.sketches.some(s => s.data.ents.length)) {
        this.w = w; this.h = h; this.quat.copy(this.lookQuat(ISO)); const f = this.framed(this.quat); this.target.copy(f.c); this.scale = f.s * .86; this.gl.setPixelRatio(1); this.gl.setSize(w, h, false); this.lineMats.forEach(m => m.resolution.set(w, h)); this.gl.setClearColor('#000000', 0); for (const f of this.flats.children) if (f.userData.n) { const m = (f as any).material as LineMaterial; m.color.set('#6f86d6'); m.resolution.set(w, h); } this.sync(); this.gl.render(this.scene, this.cam);
        const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.drawImage(this.canvas, 0, 0); out = c.toDataURL('image/webp', .85); }
    } finally { this.target.copy(keep.t); this.quat.copy(keep.q); this.scale = keep.s; this.anim = keep.a; this.recolor(); this.resize(); this.setScene(keep.d); this.render(); } return out;
  }
  speed = 1;
  invalidate() { this.dirty = true; }
  private resize() {
    const p = this.canvas.parentElement!; this.w = Math.max(1, p.clientWidth); this.h = Math.max(1, p.clientHeight);
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 2)); this.gl.setSize(this.w, this.h, true); this.lineMats.forEach(m => m.resolution.set(this.w, this.h)); this.invalidate();
  }
  private sync() {
    const c = this.cam, B = this.ball, D = this.target.distanceTo(B.center) + B.radius * 1.05 + 1e-3 + this.reach; c.near = -D; c.far = D; /* a tight depth range keeps lines on faces crisp at any zoom */ c.left = -this.w / 2 * this.scale; c.right = -c.left; c.top = this.h / 2 * this.scale; c.bottom = -c.top;
    c.position.copy(this.target); c.quaternion.copy(this.quat); c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    // light comes from over the viewer's left shoulder; edges sit a hair in front of faces, but never far enough to show through a thin part
    const lift = this.toward(Math.min(this.scale * 1.2, B.radius * .005));
    this.head.position.copy(new T.Vector3(-.45, .75, 1).applyQuaternion(this.quat)); for (const g of this.solids.children) for (const o of g.children) if (o instanceof LineSegments2) o.position.copy(lift).applyQuaternion(g.quaternion.clone().invert());
    const r = this.right, u = this.up, b = this.back; for (const f of this.flats.children) { const n = f.userData.n as T.Vector3 | undefined; if (!n) continue; f.position.copy(lift); const z = n.dot(b), k = Math.sign(z || 1) * Math.max(Math.abs(z), .04); (f as any).material.uniforms.slant.value.set(-n.dot(r) / k, -n.dot(u) / k); }
  }
  /** what the camera has to cover: the model, its sketches and the planes */ private ball = new T.Sphere(new T.Vector3(), 100);
  /** A line material whose width lies in the plane of the sketch, so what hides it does not depend on the zoom. */
  private flatLine(color: string, width: number) {
    const m = new LineMaterial({ color, linewidth: width }); m.polygonOffset = true; m.polygonOffsetUnits = -600; m.uniforms.slant = { value: new T.Vector2() }; m.resolution.set(this.w, this.h);
    m.vertexShader = 'uniform vec2 slant;\n' + m.vertexShader.replace('clip.xy += offset;', 'clip.xy += offset; clip.z += projectionMatrix[2][2] * dot(slant, offset / vec2(projectionMatrix[0][0], projectionMatrix[1][1]));'); return m;
  }
  private toward(d: number) { return new T.Vector3(0, 0, d).applyQuaternion(this.quat); }
  private render() { this.sync(); this.gl.render(this.scene, this.cam); this.onDraw(); }

  // ---------- camera ----------
  get right() { return new T.Vector3(1, 0, 0).applyQuaternion(this.quat); }
  get up() { return new T.Vector3(0, 1, 0).applyQuaternion(this.quat); }
  get back() { return new T.Vector3(0, 0, 1).applyQuaternion(this.quat); }
  lookQuat(from: V3, up?: V3) {
    const z = V(from).normalize(), u = up ? V(up) : Math.abs(z.z) > .999 ? new T.Vector3(0, Math.sign(z.z) || 1, 0) : new T.Vector3(0, 0, 1);
    const x = new T.Vector3().crossVectors(u, z).normalize(), y = new T.Vector3().crossVectors(z, x);
    return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z));
  }
  project(p: V3): V2 { const d = V(p).sub(this.target); return [this.w / 2 + d.dot(this.right) / this.scale, this.h / 2 - d.dot(this.up) / this.scale]; }
  /** Fast projector for drawing many points in one frame. */
  projector(f: Frame): (p: V2) => V2 {
    const r = this.right, u = this.up, d = V(f.o).sub(this.target), X = V(f.x), Y = V(f.y), k = 1 / this.scale;
    const a = X.dot(r) * k, b = Y.dot(r) * k, c = this.w / 2 + d.dot(r) * k, e = -X.dot(u) * k, g = -Y.dot(u) * k, h = this.h / 2 - d.dot(u) * k;
    return p => [a * p[0] + b * p[1] + c, e * p[0] + g * p[1] + h];
  }
  ray(x: number, y: number): { o: V3; d: V3 } {
    const o = this.target.clone().addScaledVector(this.right, (x - this.w / 2) * this.scale).addScaledVector(this.up, (this.h / 2 - y) * this.scale);
    return { o: o.toArray() as V3, d: this.back.negate().toArray() as V3 };
  }
  /** Where the pointer meets a sketch plane; null when looking along it. */
  onPlane(f: Frame, x: number, y: number): V2 | null {
    const { o, d } = this.ray(x, y), k = v3.dot(d, f.n); if (Math.abs(k) < .02) return null;
    const p = v3.sub(v3.add(o, v3.mul(d, v3.dot(v3.sub(f.o, o), f.n) / k)), f.o); return [v3.dot(p, f.x), v3.dot(p, f.y)];
  }
  /** Reads the view, or puts one back. */
  camera(c?: { t: T.Vector3; q: T.Quaternion; s: number }) { if (c) { this.anim = null; this.target.copy(c.t); this.quat.copy(c.q); this.scale = c.s; this.invalidate(); this.onView(); } return { t: (this.anim?.t1 ?? this.target).clone(), q: (this.anim?.q1 ?? this.quat).clone(), s: this.anim?.s1 ?? this.scale }; }
  pan(dx: number, dy: number) { this.target.addScaledVector(this.right, -dx * this.scale).addScaledVector(this.up, dy * this.scale); this.anim = null; this.invalidate(); }
  zoom(f: number, x = this.w / 2, y = this.h / 2) {
    const n = Math.max(1e-5, Math.min(1e3, this.scale * f)), k = this.scale - n;
    this.target.addScaledVector(this.right, (x - this.w / 2) * k).addScaledVector(this.up, (this.h / 2 - y) * k); this.scale = n; this.anim = null; this.invalidate();
  }
  turn(axis: T.Vector3, a: number, pivot: T.Vector3) {
    const q = new T.Quaternion().setFromAxisAngle(axis, a); this.quat.premultiply(q).normalize(); this.target.sub(pivot).applyQuaternion(q).add(pivot);
  }
  orbit(dx: number, dy: number, pivot: V3, level = false) {
    this.anim = null; const p = V(pivot), k = .0085 * this.speed;
    this.turn(level ? new T.Vector3(0, 0, 1) : this.up, -dx * k, p); this.turn(this.right, -dy * k, p); this.invalidate(); this.onView();
  }
  spin(ax: 'x' | 'y' | 'z', deg: number) {
    const q = new T.Quaternion().setFromAxisAngle(ax === 'x' ? this.right : ax === 'y' ? this.up : this.back, deg * Math.PI / 180); const c = this.center();
    this.glide(q.clone().multiply(this.anim?.q1 ?? this.quat), this.target.clone().sub(c).applyQuaternion(q).add(c));
  }
  glide(q: T.Quaternion, t = this.target.clone(), s = this.scale) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) { this.quat.copy(q); this.target.copy(t); this.scale = s; this.invalidate(); this.onView(); return; }
    this.anim = { q0: this.quat.clone(), q1: q.clone(), t0: this.target.clone(), t1: t.clone(), s0: this.scale, s1: s, at: performance.now() };
  }
  private animate(t: number) {
    const a = this.anim!, k = Math.max(0, Math.min(1, (t - a.at) / 240)), e = k * k * (3 - 2 * k);
    this.quat.slerpQuaternions(a.q0, a.q1, e); this.target.lerpVectors(a.t0, a.t1, e); this.scale = a.s0 * Math.pow(a.s1 / a.s0, e); if (k >= 1) this.anim = null; this.dirty = true; this.onView();
  }
  view(name: string) {
    const d: Record<string, V3> = { front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 0, 1], bottom: [0, 0, -1], iso: ISO };
    this.look(d[name]);
  }
  /** Turns to look from a direction, with the whole model in view. */
  look(d: V3) { this.fit(this.lookQuat(d, !d[0] && !d[1] ? [0, 1, 0] : undefined)); }
  /** Looks straight at a plane. flip: when already doing so, looks at its back. */
  normalTo(f: Frame, fit = false, flip = true) {
    let q = this.lookQuat(f.n, f.y); if (flip && 1 - Math.abs(q.dot(this.quat)) < 1e-6) q = this.lookQuat(v3.mul(f.n, -1), f.y);
    if (fit) this.fit(q); else { // stay on what is in the middle of the screen, unless that is far from the model
      const p = this.onPlane(f, this.w / 2, this.h / 2), at = p && V(toWorld(f, p)); this.glide(q, at && this.extent().distanceToPoint(at) < 1e-3 + this.scale * Math.min(this.w, this.h) * .1 ? at : this.center()); }
  }
  private extent(): T.Box3 {
    const b = new T.Box3(); const r = this.data.result; for (const m of r?.bodies ?? []) for (const e of m.edges) { b.expandByPoint(V(e.a)); b.expandByPoint(V(e.b)); b.expandByPoint(V(e.at)); }
    for (const s of this.data.sketches) for (const e of s.data.ents) for (const p of polyline(s.data, e, .5)) b.expandByPoint(V(toWorld(s.frame, p)));
    for (const i of this.data.images ?? []) for (const p of cornersOf(i.image)) b.expandByPoint(V(toWorld(i.frame, p)));
    if (b.isEmpty()) { const k = this.planeSize; b.set(new T.Vector3(-k, -k, -k), new T.Vector3(k, k, k)); } return b;
  }
  center() { return this.extent().getCenter(new T.Vector3()); }
  fit(q = this.anim?.q1 ?? this.quat) { const { c, s } = this.framed(q); this.glide(q, c, s); }
  private framed(q: T.Quaternion) {
    const b = this.extent(), c = b.getCenter(new T.Vector3()), r = new T.Vector3(1, 0, 0).applyQuaternion(q), u = new T.Vector3(0, 1, 0).applyQuaternion(q); let mx = 1e-3, my = 1e-3;
    for (let i = 0; i < 8; i++) { const p = new T.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(c); mx = Math.max(mx, Math.abs(p.dot(r))); my = Math.max(my, Math.abs(p.dot(u))); }
    return { c, s: Math.max(mx / (this.w * .36), my / (this.h * .38)) };
  }

  // ---------- drawing ----------
  private clear(g: T.Group) { g.traverse(o => { if (o instanceof T.Mesh || o instanceof LineSegments2) { o.geometry.dispose(); const m = o.material as T.Material; if (!this.lineMats.includes(m as LineMaterial)) m.dispose(); } }); g.clear(); }
  private segs(lists: (Float32Array | number[])[], mat: LineMaterial) {
    let n = 0; for (const l of lists) n += Math.max(0, l.length / 3 - 1); const a = new Float32Array(n * 6); let o = 0;
    for (const l of lists) for (let i = 0; i + 3 < l.length; i += 3) { for (let k = 0; k < 6; k++) a[o++] = l[i + k]; }
    const g = new LineSegmentsGeometry(); g.setPositions(a.length ? a : new Float32Array(6)); const s = new LineSegments2(g, mat); s.frustumCulled = false; return s;
  }
  private geo(pos: Float32Array, idx: Uint32Array, nor?: Float32Array) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); if (nor) g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setIndex(new T.BufferAttribute(idx, 1)); return g; }
  setScene(d: SceneData) {
    const old = this.data; this.data = d;
    if (old.result !== d.result || old.looks !== d.looks || !d.result) {
      this.clear(this.solids);
      d.result?.bodies.forEach((b, i) => {
        const g = new T.Group(); g.userData.body = b.id; this.solids.add(g); g.add(new T.Mesh(this.geo(b.pos, b.idx, b.nor), new T.MeshStandardMaterial({ color: d.looks?.[b.id]?.color ?? partHue(b.name, i), roughness: .62, metalness: .08, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 4 })));
        g.add(this.segs(b.edges.map(e => e.pts), this.edgeMat));
      });
    }
    const pick = d.pickFrom ?? d.result;
    if ((old.pickFrom ?? old.result) !== pick || !this.pickers.length) this.pickers = (pick?.bodies ?? []).map(b => { const g = this.geo(b.pos, b.idx); g.computeBoundingSphere(); return { body: b.id, mesh: new T.Mesh(g, new T.MeshBasicMaterial({ side: T.DoubleSide })) }; });
    let R = 0; for (const b of pick?.bodies ?? []) for (const v of b.verts) R = Math.max(R, ...v.at.map(Math.abs)); for (const s of d.sketches) for (const p in s.data.pts) R = Math.max(R, ...s.data.pts[p].map(Math.abs));
    this.planeSize = R ? R * 1.2 : 60; const box = this.extent(); for (const p of d.planes) for (const c of this.corners(p.frame)) box.expandByPoint(V(c)); for (const b of pick?.bodies ?? []) for (const v of b.verts) box.expandByPoint(V(v.at)); for (const b of d.result?.bodies ?? []) for (let i = 0; i < b.pos.length; i += 3) box.expandByPoint(tmp.fromArray(b.pos, i)); box.getBoundingSphere(this.ball);
    this.clear(this.flats);
    for (const { frame, image: i, src } of d.images ?? []) {
      if (!isPicture(src)) continue; let t = this.pics.get(src); if (!t) { if (this.pics.size > 11) { const [k, o] = this.pics.entries().next().value!; o.dispose(); this.pics.delete(k); } t = new T.TextureLoader().load(src, () => this.invalidate()); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; this.pics.set(src, t); }
      const g = this.geo(new Float32Array(cornersOf(i).flatMap(p => toWorld(frame, p))), new Uint32Array([0, 1, 2, 0, 2, 3])); g.setAttribute('uv', new T.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
      const m = new T.Mesh(g, new T.MeshBasicMaterial({ map: t, transparent: true, opacity: i.o ?? .5, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -100 })); m.renderOrder = -1; this.flats.add(m);
    }
    for (const s of d.sketches) {
      const mat = this.flatLine(C.sketch, 1.4), add = (l: number[][]) => { const o = this.segs(l, mat); o.userData.n = V(s.frame.n); this.flats.add(o); };
      for (const r of s.regions) this.flats.add(new T.Mesh(this.geo(r.pos, r.idx), new T.MeshBasicMaterial({ color: C.area, transparent: true, opacity: .2, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -200 })));
      add(s.data.ents.filter(e => !e.cons).map(e => polyline(s.data, e).flatMap(p => toWorld(s.frame, p))));
      const dashed = s.data.ents.filter(e => e.cons).flatMap(e => { const l = polyline(s.data, e, .2), out: number[][] = []; for (let i = 0; i + 1 < l.length; i++) { const a = l[i], b = l[i + 1], n = e.type === 'line' ? 12 : 1; if (n === 1 && i % 2) continue; for (let k = 0; k < n; k++) { const at = (t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; out.push([...toWorld(s.frame, at(k / n)), ...toWorld(s.frame, at((k + .6) / n))]); } } return out; });
      if (dashed.length) add(dashed);
    }
    for (const p of d.planes) {
      const c = this.corners(p.frame), pos = new Float32Array(c.flat());
      this.flats.add(new T.Mesh(this.geo(pos, new Uint32Array([0, 1, 2, 0, 2, 3])), new T.MeshBasicMaterial({ color: C.plane, transparent: true, opacity: .045, side: T.DoubleSide, depthWrite: false })));
      this.flats.add(this.segs([[...c, c[0]].flat()], this.planeMat));
    }
    this.reach = 0; this.invalidate();
  }
  private pics = new Map<string, T.Texture>();
  private planeMat = this.lm(C.planeLine, 1);
  corners(f: Frame): V3[] { const k = this.planeSize; return ([[-k, -k], [k, -k], [k, k], [-k, k]] as V2[]).map(p => toWorld(f, p)); }

  private hiMat = { sel: this.lm(C.brass, 3.2, true), hov: this.lm(C.hover, 2.6, true) };
  /** how far a dragged part is from where it was */ private reach = 0;
  /** Shows some bodies, and what is marked, moved but not yet rebuilt. No turn puts them back. */
  nudge(ids: string[], about: V3, turn: Q | null, by: V3 = [0, 0, 0]) {
    const q = new T.Quaternion(...(turn ?? NO_TURN)), p = turn ? V(about).applyQuaternion(q).negate().add(V(about)).add(V(by)) : new T.Vector3();
    for (const g of [...this.solids.children.filter(g => ids.includes(g.userData.body)), this.marks]) { g.quaternion.copy(q); g.position.copy(p); } this.reach = turn ? v3.len(by) + this.ball.radius : 0; this.invalidate();
  }
  setMarks(sel: Sel[], hover: Sel | null) {
    this.clear(this.marks); this.marks.position.set(0, 0, 0); this.marks.quaternion.identity(); const pick = this.data.pickFrom ?? this.data.result;
    const draw = (s: Sel, hov: boolean) => {
      const col = hov ? C.hover : C.brass, mat = hov ? this.hiMat.hov : this.hiMat.sel, op = hov ? .3 : .5;
      const flat = (g: T.BufferGeometry) => this.marks.add(new T.Mesh(g, new T.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -400 })));
      if (s.t === 'plane') { const p = this.data.planes.find(p => p.id === s.id); if (p) { const c = this.corners(p.frame); flat(this.geo(new Float32Array(c.flat()), new Uint32Array([0, 1, 2, 0, 2, 3]))); this.marks.add(this.segs([[...c, c[0]].flat()], mat)); } return; }
      if (s.t === 'region') { const r = this.data.sketches.find(k => k.id === s.sketch)?.regions.find(r => r.ents.join() === s.ents.join() && Math.hypot(r.at[0] - s.at[0], r.at[1] - s.at[1]) < 1e-3); if (r) flat(this.geo(r.pos, r.idx)); return; }
      if (s.t === 'sketchline') { const k = this.data.sketches.find(k => k.id === s.sketch), e = k?.data.ents.find(e => e.id === s.ent); if (k && e) this.marks.add(this.segs([polyline(k.data, e).flatMap(p => toWorld(k.frame, p))], mat)); return; }
      const dot = (p: V3) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(p), 3)); this.marks.add(new T.Points(g, new T.PointsMaterial({ color: col, size: 9 * Math.min(devicePixelRatio, 2), sizeAttenuation: false, depthTest: false, transparent: true }))); };
      if (s.t === 'spot') { const k = this.data.sketches.find(k => k.id === s.sketch), p = s.pt === 'O' ? [0, 0] as V2 : k?.data.pts[s.pt]; if (k && p) dot(toWorld(k.frame, p)); return; }
      if (s.t === 'part') { const b = pick?.bodies.find(b => b.id === s.id); if (b) { flat(this.geo(b.pos, b.idx.slice())); this.marks.add(this.segs(b.edges.map(e => e.pts), mat)); } return; }
      for (const b of pick?.bodies ?? []) {
        if (s.t === 'face') { const f = near(b.faces, s.ref); if (f) flat(this.geo(b.pos, b.idx.slice(f.start, f.start + f.count))); }
        if (s.t === 'edge') { const e = near(b.edges, s.ref); if (e) this.marks.add(this.segs([e.pts], mat)); }
        if (s.t === 'vertex') { dot(s.ref.at); return; }
      }
    };
    sel.forEach(s => draw(s, false)); if (hover && !sel.some(s => sameSel(s, hover))) draw(hover, true); this.invalidate();
  }

  // ---------- picking ----------
  private rc = new T.Raycaster();
  hitPoint(x: number, y: number): V3 | null { this.aim(x, y); const h = this.rc.intersectObjects(this.pickers.map(p => p.mesh))[0]; return h ? h.point.toArray() as V3 : null; }
  private aim(x: number, y: number) { const r = this.ray(x, y); this.rc.set(V(r.o).addScaledVector(this.back, 1e5), V(r.d)); this.rc.far = Infinity; }
  pick(x: number, y: number, kinds: SelKind[]): Sel | null {
    const ok = (k: SelKind) => kinds.includes(k), pick = this.data.pickFrom ?? this.data.result; this.aim(x, y); this.sync();
    const back = this.back.toArray() as V3, depth = (p: V3) => v3.dot(p, back);
    let front = -Infinity, face: Sel | null = null;
    for (const p of this.pickers) { const h = this.rc.intersectObject(p.mesh)[0]; if (!h) continue; const d = depth(h.point.toArray() as V3); if (d > front) { front = d; const b = pick!.bodies.find(b => b.id === p.body)!, i = h.faceIndex! * 3, f = b.faces.find(f => i >= f.start && i < f.start + f.count)!; face = { t: 'face', ref: { kind: 'face', name: f.name, at: f.at }, body: b.id }; } }
    const see = front - this.scale * 8; let best: Sel | null = null, bd = 9;
    if (ok('vertex')) for (const b of pick?.bodies ?? []) for (const v of b.verts) { const q = this.project(v.at), d = Math.hypot(q[0] - x, q[1] - y); if (d < bd && depth(v.at) > see) { bd = d; best = { t: 'vertex', ref: { kind: 'vertex', ...v }, body: b.id }; } }
    if (ok('spot')) for (const s of this.data.sketches) { const ids = new Set(s.data.ents.filter(e => e.type !== 'spline').flatMap(e => e.type === 'circle' || e.type === 'arc' || e.type === 'ellipse' ? [e.p[0]] : e.type === 'conic' ? e.p.slice(0, 2) : e.p)); for (const id of ids) { const w = toWorld(s.frame, s.data.pts[id]), q = this.project(w), d = Math.hypot(q[0] - x, q[1] - y); if (d < bd && (!ok('face') || depth(w) > see)) { bd = d; best = { t: 'spot', sketch: s.id, pt: id }; } } }
    if (best) return best; bd = 7;
    const r = this.right.toArray() as V3, u = this.up.toArray() as V3, t = this.target.toArray() as V3, cx = this.w / 2, cy = this.h / 2, k = 1 / this.scale;
    const scan = (pts: ArrayLike<number>, sel: () => Sel) => {
      let px = 0, py = 0, pz = 0; for (let i = 0; i < pts.length; i += 3) {
        const a = pts[i] - t[0], b = pts[i + 1] - t[1], c = pts[i + 2] - t[2], sx = cx + (a * r[0] + b * r[1] + c * r[2]) * k, sy = cy - (a * u[0] + b * u[1] + c * u[2]) * k, sz = depth([pts[i], pts[i + 1], pts[i + 2]]);
        if (i) { const dx = sx - px, dy = sy - py, l = dx * dx + dy * dy, f = l ? Math.max(0, Math.min(1, ((x - px) * dx + (y - py) * dy) / l)) : 0, d = Math.hypot(px + dx * f - x, py + dy * f - y); if (d < bd && pz + (sz - pz) * f > see) { bd = d; best = sel(); } } px = sx; py = sy; pz = sz;
      }
    };
    if (ok('edge')) for (const b of pick?.bodies ?? []) for (const e of b.edges) scan(e.pts, () => ({ t: 'edge', ref: { kind: 'edge', name: e.name, at: e.at }, body: b.id }));
    if (ok('sketchline')) for (const s of this.data.sketches) for (const e of s.data.ents) if (e.type !== 'point') scan(polyline(s.data, e, .1).flatMap(p => toWorld(s.frame, p)), () => ({ t: 'sketchline', sketch: s.id, ent: e.id }));
    if (best) return best;
    let flat: Sel | null = null, fd = ok('face') ? front - this.scale * .5 - 1e-4 : ok('region') ? -Infinity : front;
    if (ok('region')) for (const s of this.data.sketches) { const p = this.onPlane(s.frame, x, y); if (!p) continue; const d = depth(toWorld(s.frame, p)); if (d < fd) continue; for (const g of s.regions) if (inside(g, s.frame, p)) { flat = { t: 'region', sketch: s.id, ents: g.ents, at: g.at }; fd = d; } }
    if (flat) return flat; if (face && ok('face')) return face; if (face && ok('part')) return { t: 'part', id: (face as { body: string }).body };
    if (ok('plane') && !face) { let pd = -Infinity; for (const p of this.data.planes) { const q = this.onPlane(p.frame, x, y); if (!q || Math.max(Math.abs(q[0]), Math.abs(q[1])) > this.planeSize) continue; const d = depth(toWorld(p.frame, q)); if (d > pd) { pd = d; flat = { t: 'plane', id: p.id }; } } }
    return flat;
  }
}
function near<X extends { name: string; at: V3 }>(l: X[], r: TopoRef): X | null { let b: X | null = null, d = 1e-2; for (const x of l) if (x.name === r.name) { const e = v3.dist(x.at, r.at); if (e < d) { d = e; b = x; } } return b; }
function inside(g: { pos: Float32Array; idx: Uint32Array }, f: Frame, p: V2) {
  const at = (i: number): V2 => { const w = v3.sub([g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]], f.o); return [v3.dot(w, f.x), v3.dot(w, f.y)]; };
  for (let i = 0; i < g.idx.length; i += 3) { const [a, b, c] = [at(g.idx[i]), at(g.idx[i + 1]), at(g.idx[i + 2])]; const s = (u: V2, v: V2) => (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]); const x = s(a, b), y = s(b, c), z = s(c, a); if ((x >= 0 && y >= 0 && z >= 0) || (x <= 0 && y <= 0 && z <= 0)) return true; }
  return false;
}
export { STD };
