/** Dragging parts in an assembly: a part itself, an arrow to slide it, or an arc to turn it. */
import { boxOf, NO_TURN, nudged, qaxis, type Q } from '../core/place';
import { v3 } from '../core/space';
import { fmtLen, PER } from '../core/units';
import type { V2, V3 } from '../core/types';
import type { App } from './app';
import { C } from './viewport';

const AXES: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], HUES = ['#d64545', '#3f9a52', '#3b76d9'], REACH = 74, ARC = 52;
/** A round step, in mm, that is at least a few pixels at this zoom. */
export function roundStep(app: App) { const u = PER[app.doc.unit], px = app.vp.scale * 3 / u, p = 10 ** Math.floor(Math.log10(px)); return ([1, 2, 5, 10].find(m => m * p >= px) ?? 10) * p * u; }
type Grip = { k: 'body' } | { k: 'slide' | 'turn'; a: number };
export class Mover {
  private now: { ids: string[]; grip: Grip; from: V2; c: V3; q: Q; by: V3; on: boolean; label: string; /** from the middle toward where an arc was taken */ out: V3; /** the turn so far, past half a circle */ last: number } | null = null; private over: Grip | null = null;
  constructor(private app: App) {}
  /** The picked parts, when all of them can move. */
  private get ids() { const a = this.app; if (!a.asm || a.viewing || a.measuring) return []; const l = a.sel.flatMap(s => s.t === 'part' && a.partShown(s.id) ? [s.id] : []), i = a.items; return l.some(id => i.find(x => x.id === id)?.fixed) ? [] : l; }
  private memo: { r: unknown; k: string; c: V3 } | null = null;
  private centre(ids: string[]): V3 { const r = this.app.result, k = ids.join(); if (this.memo?.r === r && this.memo.k === k) return this.memo.c; const b = boxOf(r?.bodies.filter(b => ids.includes(b.id)) ?? []), c: V3 = b ? v3.mul(v3.add(b.lo, b.hi), .5) : [0, 0, 0]; this.memo = { r, k, c }; return c; }
  private get where() { const n = this.now, c = n?.c ?? this.centre(this.ids); return n ? v3.add(c, n.by) : c; }
  /** Where an axis points on screen, per mm. */
  private flat(a: V3): V2 { const vp = this.app.vp; return [v3.dot(a, vp.right.toArray() as V3) / vp.scale, -v3.dot(a, vp.up.toArray() as V3) / vp.scale]; }
  private arrow(a: number): [V2, V2] | null { const p = this.app.vp.project(this.where), k = this.app.vp.scale, f = this.flat(AXES[a]), l = Math.hypot(...f) * k; return l < .2 ? null : [[p[0] + f[0] * k * 14, p[1] + f[1] * k * 14], [p[0] + f[0] * k * REACH, p[1] + f[1] * k * REACH]]; }
  private outAt(a: number, x: number, y: number): V3 { const l = this.arc(a); let i = 0; l.forEach((p, k) => { if (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(l[i][0] - x, l[i][1] - y)) i = k; }); const t = (.12 + .76 * i / 16) * Math.PI / 2; return v3.add(v3.mul(AXES[(a + 1) % 3], Math.cos(t)), v3.mul(AXES[(a + 2) % 3], Math.sin(t))); }
  /** The quarter circle between the other two arrows. */
  private arc(a: number): V2[] { const vp = this.app.vp, u = AXES[(a + 1) % 3], w = AXES[(a + 2) % 3], c = this.where, R = ARC * vp.scale; return Array.from({ length: 17 }, (_, i) => { const t = (.12 + .76 * i / 16) * Math.PI / 2; return vp.project(v3.add(c, v3.add(v3.mul(u, Math.cos(t) * R), v3.mul(w, Math.sin(t) * R)))); }); }
  private grip(x: number, y: number): Grip | null {
    if (!this.ids.length) return null; const near = (l: V2[]) => { let d = Infinity; for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y)); } return d; };
    let best: Grip | null = null, bd = 9; for (const a of [0, 1, 2]) { const s = this.arrow(a), d = s ? near(s) : Infinity; if (d < bd) { bd = d; best = { k: 'slide', a }; } } for (const a of [0, 1, 2]) { const d = near(this.arc(a)); if (d < Math.min(bd, 7)) { bd = d; best = { k: 'turn', a }; } } return best;
  }
  /** True when the pointer is over an arrow or arc. */
  hover(x: number, y: number): boolean { const g = this.app.asm ? this.grip(x, y) : null, o = this.over; if (g?.k !== o?.k || (g as any)?.a !== (o as any)?.a) { this.over = g; this.app.vp.invalidate(); } return !!g; }
  press(x: number, y: number) {
    this.now = null; const a = this.app; if (!a.asm || a.measuring) return; let g = this.grip(x, y), ids = this.ids; if (!g) { const s = a.vp.pick(x, y, ['part']); if (s?.t !== 'part') return; if (!ids.includes(s.id)) ids = [s.id]; g = { k: 'body' }; }
    this.now = { ids, grip: g, from: [x, y], c: this.centre(ids), q: NO_TURN, by: [0, 0, 0], on: false, label: '', out: g.k === 'turn' ? this.outAt(g.a, x, y) : [0, 0, 0], last: 0 };
  }
  get active() { return !!this.now?.on; }
  /** Follows the pointer. free turns off round steps. */
  move(x: number, y: number, free: boolean): boolean {
    const n = this.now, a = this.app, vp = a.vp; if (!n) return false; const dx = x - n.from[0], dy = y - n.from[1];
    if (!n.on) { if (Math.hypot(dx, dy) < 4) return false; if (a.viewing) { this.now = null; return false; } if (n.ids.some(id => a.items.find(i => i.id === id)?.fixed)) { this.now = null; a.toast('That part is fixed in place. Right-click it to free it.'); return false; } n.on = true; if (n.grip.k === 'body') { a.sel = n.ids.map(id => ({ t: 'part', id })); } a.hover = null; a.marks(); a.bump(); }
    const g = n.grip, u = a.doc.unit;
    if (g.k === 'body') { n.by = v3.add(v3.mul(vp.right.toArray() as V3, dx * vp.scale), v3.mul(vp.up.toArray() as V3, -dy * vp.scale)); n.label = ''; }
    else if (g.k === 'slide') { const f = this.flat(AXES[g.a]), l = f[0] ** 2 + f[1] ** 2; let d = (dx * f[0] + dy * f[1]) / l; if (!free) { const s = roundStep(a); d = Math.round(d / s) * s; } n.by = v3.mul(AXES[g.a], d); n.label = `${'XYZ'[g.a]} ${fmtLen(d, u, true)}`; }
    else {
      const c = vp.project(n.c), face = v3.dot(AXES[g.a], vp.back.toArray() as V3); let t: number;
      if (Math.abs(face) > .25) { const at = (px: number, py: number) => Math.atan2(-(py - c[1]), px - c[0]); t = at(x, y) - at(...n.from); t = Math.atan2(Math.sin(t), Math.cos(t)) * Math.sign(face); t += Math.round((n.last - t) / (2 * Math.PI)) * 2 * Math.PI; n.last = t; }
      else { const f = this.flat(v3.cross(AXES[g.a], n.out)), l = Math.hypot(...f) || 1; t = (dx * f[0] + dy * f[1]) / l / ARC; }
      if (!free) t = Math.round(t / (Math.PI / 36)) * Math.PI / 36; n.q = qaxis(AXES[g.a], t); n.label = `${'XYZ'[g.a]} ${+(t * 180 / Math.PI).toFixed(1)}°`;
    }
    vp.nudge(n.ids, n.c, n.q, n.by); return true;
  }
  /** Keeps the drag. False when nothing was dragged, so it was a click. */
  release(): boolean { const n = this.now, grip = !!n && n.grip.k !== 'body'; this.now = null; if (!n?.on) return grip; const turned = Math.abs(n.q[3]) < 1 - 1e-12; if (!turned && v3.len(n.by) < 1e-9) { this.app.vp.nudge(n.ids, n.c, null); return true; } this.app.place(n.ids, p => nudged(p, n.c, n.q, n.by)); return true; }
  cancel(): boolean { const n = this.now; this.now = null; this.over = null; if (!n?.on) return false; this.app.vp.nudge(n.ids, n.c, null); return true; }
  draw(g: CanvasRenderingContext2D) {
    const n = this.now?.on ? this.now : null; if (!this.ids.length && !n) return; const only = n && n.grip.k !== 'body' ? n.grip : null, hot = only ?? this.over, is = (k: string, a: number) => hot?.k === k && (hot as any).a === a; g.lineCap = 'round'; g.lineJoin = 'round';
    if (n?.grip.k !== 'body') for (const a of [0, 1, 2]) {
      if (!only || is('turn', a)) { const l = this.arc(a); g.beginPath(); l.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.strokeStyle = C.ground; g.lineWidth = is('turn', a) ? 9 : 7; g.stroke(); g.strokeStyle = HUES[a]; g.lineWidth = is('turn', a) ? 5 : 3; g.stroke(); }
      const s = this.arrow(a); if (s && (!only || is('slide', a))) { const [p, q] = s, l = Math.hypot(q[0] - p[0], q[1] - p[1]), x = (q[0] - p[0]) / l, y = (q[1] - p[1]) / l, w = is('slide', a) ? 1.35 : 1; for (const [c, o] of [[C.ground, 4], [HUES[a], 0]] as const) { g.strokeStyle = g.fillStyle = c; g.lineWidth = 3 * w + o; g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); g.lineWidth = o || 1; g.beginPath(); g.moveTo(q[0] + x * 11 * w, q[1] + y * 11 * w); g.lineTo(q[0] - y * 5.5 * w, q[1] + x * 5.5 * w); g.lineTo(q[0] + y * 5.5 * w, q[1] - x * 5.5 * w); g.closePath(); g.fill(); g.stroke(); } }
    }
    if (n?.label) { const [x, y] = this.app.vp.project(this.where); g.font = '500 14px "Barlow Semi Condensed", sans-serif'; const w = g.measureText(n.label).width + 14; g.fillStyle = C.tip; g.beginPath(); g.roundRect(x - w / 2, y + 22, w, 22, 3); g.fill(); g.fillStyle = C.tipText; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n.label, x, y + 34); }
  }
}
