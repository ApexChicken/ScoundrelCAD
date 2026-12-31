/** Pictures placed in a sketch to trace over: choosing, moving, turning and scaling them. */
import type { Frame, SkImage, V2 } from '../core/types';
import { add, ang, dist, mul, sub } from '../core/geom';
import { evalExpr } from '../core/units';
import type { Host, Sketcher } from './sketcher';
import { C } from './viewport';
const spin = (p: V2, a: number): V2 => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
export const cornersOf = (i: SkImage): V2[] => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as V2[]).map(([x, y]) => add(i.at, spin([x * i.w / 2, y * i.h / 2], i.rot ?? 0)));
/** Reads any picture this browser can show and stores it again, smaller if it is large. The copy has no location or camera details. */
export async function readPicture(f: Blob): Promise<{ url: string; ratio: number }> {
  const at = URL.createObjectURL(f); try {
    const im = new Image(); im.src = at; await im.decode(); const w = im.naturalWidth || 1000, h = im.naturalHeight || 1000, k = Math.min(1, 2000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height); return { url: c.toDataURL('image/webp', .86), ratio: h / w };
  } finally { URL.revokeObjectURL(at); }
}

export class ImageTool {
  sel: string | null = null; /** points clicked so far while setting the size from a known distance */ cal: V2[] | null = null;
  private grab: { how: 'move' | 'size' | 'turn'; from: V2; was: SkImage; began: boolean } | null = null;
  constructor(private k: Sketcher, private h: Host, private frame: Frame) {}
  private to = (x: number, y: number): V2 => this.h.vp.onPlane(this.frame, x, y) ?? [0, 0];
  get cur() { return this.h.images().find(i => i.id === this.sel) ?? null; }
  get hint() { return this.cal ? this.cal.length ? 'Click the second point' : 'Click a point on the picture that you know the distance from' : this.cur ? 'Drag to move, a corner to resize, or the round handle to turn' : this.h.images().length ? 'Click a picture to change it' : 'Choose a picture to trace'; }
  at(q: V2) { return [...this.h.images()].reverse().find(i => { const p = spin(sub(q, i.at), -(i.rot ?? 0)); return Math.abs(p[0]) <= i.w / 2 && Math.abs(p[1]) <= i.h / 2; }) ?? null; }
  private knob(i: SkImage): V2 { return add(i.at, spin([0, i.h / 2 + 26 * this.h.vp.scale], i.rot ?? 0)); }
  /** Changes the chosen picture. One undo step unless it continues a drag. */
  set(p: Partial<SkImage>, step = true, keep = true) { this.h.setImages(this.h.images().map(i => i.id === this.sel ? { ...i, ...p } : i), step, keep); }
  size(w: number) { const i = this.cur; if (i && w > 0) this.set({ w, h: w * i.h / i.w }); }
  remove() { if (!this.sel) return; const s = this.sel; this.sel = null; this.cal = null; this.h.setImages(this.h.images().filter(i => i.id !== s), true, true); }
  press(x: number, y: number) {
    if (this.cal) return; const q = this.to(x, y), i = this.cur, near = (p: V2, r: number) => dist(p, q) < r * this.h.vp.scale;
    if (i && near(this.knob(i), 11)) this.grab = { how: 'turn', from: q, was: i, began: false }; else if (i && cornersOf(i).some(c => near(c, 11))) this.grab = { how: 'size', from: q, was: i, began: false };
    else { const n = this.at(q); this.sel = n?.id ?? null; this.grab = n ? { how: 'move', from: q, was: n, began: false } : null; }
  }
  move(x: number, y: number, shift: boolean) {
    const g = this.grab; if (!g) return; const q = this.to(x, y), w = g.was; if (!g.began && dist(q, g.from) < 3 * this.h.vp.scale) return; const first = !g.began; g.began = true;
    if (g.how === 'move') this.set({ at: add(w.at, sub(q, g.from)) }, first, false);
    else if (g.how === 'size') { const k = Math.max(.01, dist(q, w.at) / dist(g.from, w.at)); this.set({ w: w.w * k, h: w.h * k }, first, false); }
    else { let r = ang(sub(q, w.at)) - Math.PI / 2; const s = Math.PI / 12, near = Math.round(r / s) * s; if (!shift && Math.abs(near - r) < .035) r = near; this.set({ rot: r }, first, false); }
  }
  release(x: number, y: number) {
    const g = this.grab; this.grab = null; if (g?.began) this.set({}, false, true);
    if (!this.cal || !this.cur) return; this.cal.push(this.to(x, y)); if (this.cal.length < 2) return; const [a, b] = this.cal, d = dist(a, b); if (d < 1e-6) { this.cal.pop(); return; }
    this.k.input = { i: 0, fields: [{ label: 'Real distance', value: '', kind: 'length' }], at: () => this.h.vp.projector(this.frame)([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), cancel: () => { this.cal = null; }, commit: ([v]) => {
      const n = evalExpr(v, 'length', this.h.unit(), this.h.vars()), i = this.cur; if (n === null || n <= 0) { this.h.toast('Enter the real distance between the two points.'); return; } if (i) { const s = n / d; this.set({ w: i.w * s, h: i.h * s, at: add(a, mul(sub(i.at, a), s)) }); } this.cal = null; this.k.input = null; this.h.vp.invalidate(); this.h.bump(); } };
  }
  /** Returns false when there was nothing left to cancel. */
  escape() { if (this.cal) { this.cal = null; return true; } if (this.sel) { this.sel = null; return true; } return false; }
  draw(g: CanvasRenderingContext2D, pr: (p: V2) => V2, ptr: V2) {
    const i = this.cur; if (!i) return; const c = cornersOf(i).map(pr), k = pr(this.knob(i)), dot = (p: V2, r: number) => { g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); g.stroke(); };
    g.strokeStyle = C.brass; g.fillStyle = C.card; g.lineWidth = 1.6; g.beginPath(); c.forEach((p, n) => n ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.stroke();
    if (this.cal) { const l = [...this.cal.map(pr), ...(this.cal.length === 1 ? [ptr] : [])]; g.fillStyle = C.brass; g.beginPath(); l.forEach((p, n) => n ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); for (const p of this.cal.map(pr)) dot(p, 4); return; }
    const m: V2 = [(c[2][0] + c[3][0]) / 2, (c[2][1] + c[3][1]) / 2]; g.beginPath(); g.moveTo(...m); g.lineTo(...k); g.stroke(); for (const p of c) { g.beginPath(); g.rect(p[0] - 4.5, p[1] - 4.5, 9, 9); g.fill(); g.stroke(); } dot(k, 5.5);
  }
}
