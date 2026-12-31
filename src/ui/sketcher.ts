/** Sketch mode: tools, snapping, dragging, dimensions, and drawing the active sketch. */
import { keyOf } from './keys';
import { DIMS, INTERNAL, ORIGIN, type Con, type ConType, type EdgeInfo, type Ent, type Frame, type SketchData, type SkImage, type Unit, type V2, type V3 } from '../core/types';
import { Draft } from '../core/edit';
import { P, TAU, conicAt, conicRho, add, ang, arcSpan, circleThrough, closest, cross, dist, dot, ent, intersect, len, mid, mul, perp, polar, polyline, sub, unit as norm, wrap } from '../core/geom';
import { analyse, isDim, isRedundant, measure, rims, solve, type Analysis } from '../core/solver';
import { evalExpr, fmtAng, fmtLen, whyBad, type Kind, type Vars } from '../core/units';
import { kindOf } from '../core/vars';
import { v3 } from '../core/space';
import type { Viewport } from './viewport';
import { C } from './viewport';
import { ICONS } from './icons';
import { ImageTool } from './images';

export interface Snap { at: V2; pt?: string; on?: string; mid?: string; hv?: 'horizontal' | 'vertical'; align?: ['horizontal' | 'vertical', string][]; perp?: string; tan?: string; label?: string }
interface Built { binds: [number, string][]; line?: string; dims: { label: string; type: ConType; refs: string[] }[]; end?: string; /** thin lines drawn with the preview */ guide?: V2[] }
export interface Field { label: string; value: string; kind: Kind }
export interface DimInput { fields: Field[]; i: number; at: () => V2; commit: (vals: string[]) => void; cancel?: () => void; live?: boolean; /** characters are still arriving, so don't select the text */ typing?: boolean }
interface ToolDef { hint: string[]; n: number; build?: (d: Draft, p: V2[], k: Sketcher, sn: Snap[]) => Built | null }
const none: Built = { binds: [], dims: [] };
const lenDim = (label: string, e: Ent) => ({ label, type: 'dist' as ConType, refs: [...e.p] });

export const TOOLS: Record<string, ToolDef> = {
  line: { hint: ['Click the start point', 'Click the end point, or type a length'], n: 2, build: (d, [a, b]) => { if (dist(a, b) < 1e-6) return null; const l = d.line(a, b); return { binds: [[0, l.p[0]], [1, l.p[1]]], line: l.id, dims: [lenDim('Length', l)], end: l.p[1] }; } },
  rect: { hint: ['Click one corner', 'Click the opposite corner, or type a width'], n: 2, build: (d, [a, b]) => { if (Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6) return null; const l = d.cornerRect(a, b); return { binds: [[0, l[0].p[0]], [1, l[2].p[0]]], dims: [lenDim('Width', l[0]), lenDim('Height', l[1])] }; } },
  rectc: { hint: ['Click the centre', 'Click a corner, or type a width'], n: 2, build: (d, [a, b]) => { if (Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6) return null; const { l, center } = d.centerRect(a, b); return { binds: [[0, center], [1, l[2].p[0]]], dims: [lenDim('Width', l[0]), lenDim('Height', l[1])] }; } },
  recta: { hint: ['Click the start of one side', 'Click the end of that side', 'Click to set the height'], n: 3, build: (d, [a, b, c]) => { if (!c) { const l = d.line(a, b); return { binds: [[0, l.p[0]], [1, l.p[1]]], dims: [lenDim('Length', l)] }; } if (Math.abs(cross(norm(sub(b, a)), sub(c, a))) < 1e-6) return null; const l = d.alignedRect(a, b, c); return { binds: [[0, l[0].p[0]], [1, l[0].p[1]]], dims: [lenDim('Height', l[1])] }; } },
  circle: { hint: ['Click the centre', 'Click to set the size, or type a diameter'], n: 2, build: (d, [a, b]) => { const r = dist(a, b); if (r < 1e-6) return null; const c = d.circle(a, r); return { binds: [[0, c.p[0]], [1, '@' + c.id]], dims: [{ label: 'Diameter', type: 'diameter', refs: [c.id] }] }; } },
  circle3: { hint: ['Click a point on the circle', 'Click a second point', 'Click a third point'], n: 3, build: (d, [a, b, c]) => { if (!c) { d.line(a, b, true); return none; } const k = circleThrough(a, b, c); if (!k) return null; const e = d.circle(k.c, k.r); return { binds: [[0, '@' + e.id], [1, '@' + e.id], [2, '@' + e.id]], dims: [{ label: 'Diameter', type: 'diameter', refs: [e.id] }] }; } },
  ellipse: { hint: ['Click the centre', 'Click the end of the first axis', 'Click to set the other axis'], n: 3, build: (d, [a, b, c]) => { if (dist(a, b) < 1e-6) return null; if (!c) { const l = d.line(a, b, true); return { binds: [], dims: [lenDim('Half axis', l)] }; } const r = Math.abs(cross(norm(sub(b, a)), sub(c, a))); if (r < 1e-6) return null; const e = d.ent('ellipse', [a, b], r); return { binds: [[0, e.p[0]], [1, e.p[1]]], dims: [{ label: 'Half axis', type: 'radius', refs: [e.id] }] }; } },
  arc: { hint: ['Click the start point', 'Click the end point', 'Click a point on the arc, or type a radius'], n: 3, build: (d, [a, b, c]) => { if (dist(a, b) < 1e-6) return null; if (!c) { d.line(a, b, true); return none; } const e = d.arc3(a, b, c); if (!e) return null; const fwd = dist(d.at(e.p[1]), a) < 1e-6; return { binds: [[0, e.p[fwd ? 1 : 2]], [1, e.p[fwd ? 2 : 1]], [2, '@' + e.id]], dims: [{ label: 'Radius', type: 'radius', refs: [e.id] }] }; } },
  arct: { hint: ['Click the end of a line or arc', 'Click the end point, or type a radius'], n: 2, build: (d, [a, b], _k, sn) => { const s = tangentAt(d.s, sn[0]); if (!s) return null; const e = d.tangentArc(a, s.dir, b); if (!e) return null; const fwd = dist(d.at(e.p[1]), a) < 1e-6; d.con('tangent', [s.ent, e.id]); const i = fwd ? 1 : 2; return { binds: [[0, e.p[i]], [1, e.p[3 - i]]], dims: [{ label: 'Radius', type: 'radius', refs: [e.id] }], end: e.p[3 - i] }; } },
  arcc: { hint: ['Click the centre', 'Click the start point, or type a radius', 'Click the end point'], n: 3, build: (d, [c, a, b], k) => { if (dist(c, a) < 1e-6) return null; if (!b) { const l = d.line(c, a, true); return { binds: [], dims: [lenDim('Radius', l)] }; } const q = add(c, mul(norm(sub(b, c)), dist(c, a))); if (dist(q, a) < 1e-6) return null; const e = k.ccw ? d.arc(c, a, q) : d.arc(c, q, a); return { binds: [[0, e.p[0]], [1, e.p[k.ccw ? 1 : 2]]], dims: [] }; } },
  polygon: { hint: ['Click the centre', 'Click a corner, or type a diameter'], n: 2, build: (d, [a, b], k) => { if (dist(a, b) < 1e-6) return null; const r = d.polygon(a, b, k.sides, false); return { binds: [[0, r.k.p[0]], [1, r.l[0].p[0]]], dims: [{ label: 'Diameter', type: 'diameter', refs: [r.k.id] }] }; } },
  polygono: { hint: ['Click the centre', 'Click the middle of a side, or type a width'], n: 2, build: (d, [a, b], k) => { if (dist(a, b) < 1e-6) return null; const r = d.polygon(a, b, k.sides, true); return { binds: [[0, r.k.p[0]]], dims: [{ label: 'Width', type: 'diameter', refs: [r.k.id] }] }; } },
  spline: { hint: ['Click the first point', 'Click more points; double-click or press Enter to finish'], n: Infinity, build: (d, p) => { const q = p.filter((v, i) => !i || dist(v, p[i - 1]) > 1e-6); if (q.length < 2) return null; const e = d.ent('spline', q); return { binds: q.length === p.length ? p.map((_, i) => [i, e.p[i]] as [number, string]) : [], dims: [] }; } },
  conic: { hint: ['Click the start point', 'Click the end point', 'Click the corner the curve bends toward', 'Click to set how sharp the curve is, or type rho from 0.05 to 0.95'], n: 4, build: (d, [a, b, c, q]) => {
    if (dist(a, b) < 1e-6) return null; if (!c) { d.line(a, b, true); return none; } if (Math.abs(cross(sub(b, a), sub(c, a))) < 1e-6 * dist(a, b)) return null; const r = q ? conicRho([a, b, c], q) ?? .5 : .5, e = d.ent('conic', [a, b, c], r);
    return { binds: [[0, e.p[0]], [1, e.p[1]], [2, e.p[2]]], dims: q ? [{ label: 'Rho', type: 'rho', refs: [e.id] }] : [], guide: [a, c, b] }; } },
  point: { hint: ['Click to place a point'], n: 1, build: (d, [a]) => { const e = d.ent('point', [a]); return { binds: [[0, e.p[0]]], dims: [] }; } },
  slot: { hint: ['Click the first centre', 'Click the second centre, or type a length', 'Click to set the width'], n: 3, build: (d, [a, b, c]) => { if (dist(a, b) < 1e-6) return null; if (!c) { const l = d.line(a, b, true); return { binds: [[0, l.p[0]], [1, l.p[1]]], dims: [lenDim('Length', l)] }; } const r = Math.abs(cross(norm(sub(b, a)), sub(c, a))); if (r < 1e-6) return null; const s = d.slot(a, b, r); return { binds: [[0, s.mid.p[0]], [1, s.mid.p[1]]], line: s.mid.id, dims: [{ label: 'Width', type: 'diameter', refs: [s.e1.id] }] }; } },
  dimension: { hint: ['Click a line, circle, arc or two things to dimension', 'Click where the dimension goes, or click a second thing to measure between them'], n: 0 }, trim: { hint: ['Click the piece to remove, or drag across several'], n: 0 }, extend: { hint: ['Click a line or arc near the end to lengthen'], n: 0 },
  skfillet: { hint: ['Click a corner to round'], n: 0 }, offset: { hint: ['Click a curve to offset', 'Move to the side you want and click, or type a distance'], n: 0 },
  skmirror: { hint: ['Click the mirror line', 'Click the curves to mirror'], n: 0 }, sklinear: { hint: ['Click the curves to repeat, then set the spacing'], n: 0 }, skcircular: { hint: ['Click the curves to repeat. Click a point to set the centre'], n: 0 }, use: { hint: ['Click an edge of the part to copy it into the sketch'], n: 0 },
};
export const CON_TOOLS: Partial<Record<ConType, string>> = { coincident: 'Click a point, then a point or curve', concentric: 'Click two circles or arcs', parallel: 'Click two lines', tangent: 'Click two curves', horizontal: 'Click a line, or two points', vertical: 'Click a line, or two points', perpendicular: 'Click two lines', equal: 'Click two lines, or two circles', midpoint: 'Click a point, then a line', symmetric: 'Click two points or matching curves, then the line between them', fix: 'Click a point or curve to lock' };

function tangentAt(s: SketchData, sn?: Snap): { ent: string; dir: V2 } | null {
  if (!sn?.pt) return null;
  const at = P(s, sn.pt), joined = new Set([sn.pt, ...s.cons.filter(c => c.type === 'coincident' && c.refs.includes(sn.pt!)).flatMap(c => c.refs)]);
  for (const e of s.ents) {
    if (e.type === 'line') for (const i of [0, 1]) if (joined.has(e.p[i])) return { ent: e.id, dir: norm(sub(at, P(s, e.p[1 - i]))) };
    if (e.type === 'arc') for (const i of [1, 2]) if (joined.has(e.p[i])) return { ent: e.id, dir: mul(perp(norm(sub(at, P(s, e.p[0])))), i === 2 ? 1 : -1) };
  }
  return null;
}
type Hit = { id: string; kind: 'pt' | 'ent' | 'con' };
export interface Host { vp: Viewport; unit: () => Unit; vars: () => Vars; changed: (s: SketchData) => void; toast: (m: string) => void; bump: () => void; edgeAt: (x: number, y: number) => EdgeInfo | null; images: () => SkImage[]; /** step starts a new undo step; keep saves */ setImages: (l: SkImage[], step: boolean, keep: boolean) => void; addImage: () => void }

export class Sketcher {
  tool = 'select'; clicks: Snap[] = []; cur: Snap | null = null; sel: string[] = []; hover: Hit | null = null; construction = false; showCons = false; sides = 6; ccw = true;
  input: DimInput | null = null; an: Analysis; opts = { nx: '3', dx: '20', ny: '1', dy: '20', n: '6', angle: '360', center: ORIGIN };
  private woken: string[] = []; private px: V2 = [0, 0]; private down: { at: V2; hit: Hit | null; data: SketchData; p: V2; moved: boolean; box?: boolean; trimmed?: boolean } | null = null; private last: { line?: string; end?: string } = {}; private mirrorLine: string | null = null; private useEdge: EdgeInfo | null = null;
  constructor(public s: SketchData, public frame: Frame, private h: Host) { this.an = analyse(s); this.img = new ImageTool(this, h, frame); } readonly img: ImageTool;

  get hint(): string { if (this.tool === 'image') return this.img.hint; const c = CON_TOOLS[this.tool as ConType]; if (c) return c; const t = TOOLS[this.tool]; if (!t) { const k = this.hover?.kind === 'con' && this.s.cons.find(k => k.id === this.hover!.id); if (k && isDim(k)) return `${k.expr?.includes('#') ? `${k.expr}. ` : ''}${k.driven ? 'Reference dimension. Right-click to change that' : 'Double-click to change this dimension'}`; } if (!t) return this.sel.length ? this.selInfo() : `${keyOf('dimension') ? `Press ${keyOf('dimension')} or pick` : 'Pick'} Dimension to set sizes. Drag to move geometry. Click to select`; const i = this.tool === 'offset' || this.tool === 'dimension' ? +!!this.sel.length : this.tool === 'skmirror' ? +!!this.mirrorLine : this.clicks.length; return t.hint[Math.min(i, t.hint.length - 1)]; }
  selInfo() {
    const u = this.h.unit(), es = this.sel.map(i => ent(this.s, i)).filter(Boolean) as Ent[];
    if (es.length === 1 && this.sel.length === 1) { const e = es[0]; if (e.type === 'line') return `Line, length ${fmtLen(dist(P(this.s, e.p[0]), P(this.s, e.p[1])), u, true)}`; if (e.type === 'conic') return `Conic, rho ${e.r!.toFixed(3)}, ${e.r! < .4995 ? 'elliptic' : e.r! > .5005 ? 'hyperbolic' : 'parabolic'}`; if (e.type === 'circle') return `Circle, diameter ${fmtLen(e.r! * 2, u, true)}`; if (e.type === 'arc') return `Arc, radius ${fmtLen(e.r!, u, true)}`; }
    const pt = this.sel.filter(i => i === ORIGIN || this.s.pts[i]); if (pt.length === 2 && this.sel.length === 2) return `Distance ${fmtLen(dist(P(this.s, pt[0]), P(this.s, pt[1])), u, true)}`;
    return `${this.sel.length} selected`;
  }
  // ---------- state ----------
  load(s: SketchData) { this.s = s; this.an = analyse(s); this.sel = this.sel.filter(i => i === ORIGIN || s.pts[i] || ent(s, i) || s.cons.some(c => c.id === i)); this.hover = null; this.redraw(); }
  private redraw() { this.h.vp.invalidate(); this.h.bump(); }
  /** Solves and keeps an edit, or explains why it can't. */
  apply(d: Draft, hold: Record<string, V2> = {}, msg = 'That conflicts with the constraints already there.'): boolean {
    const r = solve(d.s, { drag: hold }); if (!r.ok) { this.h.toast(msg); return false; }
    this.s = r.data; this.an = analyse(this.s); this.h.changed(this.s); this.redraw(); return true;
  }
  setTool(t: string) {
    if (t === 'construction') { this.toggleConstruction(); return; }
    const c = t as ConType; this.clicks = []; this.toolClicks = 0; this.input = null; this.last = {}; this.mirrorLine = null; this.useEdge = null;
    if (CON_TOOLS[c] && this.sel.length) { const l = this.consFor(c, this.sel); if (typeof l !== 'string') { this.addCons(l); this.sel = []; this.tool = 'select'; this.redraw(); return; } this.sel = []; }
    else if (!['skmirror', 'sklinear', 'skcircular'].includes(t) && !(t === 'dimension')) this.sel = [];
    this.tool = t === this.tool && t !== 'select' ? 'select' : t; this.img.sel = this.img.cal = null; if (this.tool === 'image') { const l = this.h.images(); if (l.length) this.img.sel = l[l.length - 1].id; else this.h.addImage(); } if (this.tool === 'skmirror') this.sel = this.sel.filter(i => ent(this.s, i));
    if (this.tool === 'dimension') this.sel = this.sel.filter(i => i === ORIGIN || this.s.pts[i] || ent(this.s, i)).slice(0, 2);
    this.move(...this.px, false, false); this.redraw();
  }
  toggleConstruction() { const e = this.sel.filter(i => ent(this.s, i)); if (e.length && this.tool === 'select') { const d = new Draft(this.s); d.toggleConstruction(e); this.apply(d); } else this.construction = !this.construction; this.redraw(); }
  /** Returns false when there was nothing left to cancel. */
  escape(): boolean {
    if (this.input) { const c = this.input.cancel; this.input = null; c?.(); this.redraw(); return true; }
    if (this.tool === 'image' && this.img.escape()) { this.redraw(); return true; }
    if (this.clicks.length || (this.tool === 'offset' && this.sel.length) || (this.tool === 'dimension' && this.sel.length)) { this.clicks = []; this.sel = []; this.last = {}; this.redraw(); return true; }
    if (this.tool !== 'select') { this.tool = 'select'; this.sel = []; this.redraw(); return true; }
    if (this.sel.length) { this.sel = []; this.redraw(); return true; } return false;
  }
  enter() { if (this.tool === 'spline' && this.clicks.length > 1) this.finish(); else if (this.tool === 'sklinear' || this.tool === 'skcircular') this.commitPattern(); else if (this.tool !== 'select') this.setTool('select'); }
  remove() { if (this.tool === 'image') { this.img.remove(); return; } const l = this.sel.filter(i => i !== ORIGIN && !(this.s.pts[i] && !this.s.ents.some(e => e.type === 'point' && e.p[0] === i))); if (!l.length) return; const d = new Draft(this.s); d.remove(l); this.sel = []; this.apply(d); }

  // ---------- finding things ----------
  private to = (x: number, y: number): V2 => this.h.vp.onPlane(this.frame, x, y) ?? [0, 0];
  private scr = (p: V2): V2 => this.h.vp.projector(this.frame)(p);
  private get mm() { return this.h.vp.scale; }
  hit(x: number, y: number, want: { con?: boolean; pt?: boolean; ent?: boolean } = { con: true, pt: true, ent: true }): Hit | null {
    if (want.con) for (const b of this.boxes) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { id: b.id, kind: 'con' };
    const pr = this.h.vp.projector(this.frame);
    if (want.pt !== false) { let b: string | null = null, bd = 8; const o = pr([0, 0]); if (Math.hypot(o[0] - x, o[1] - y) < 8) b = ORIGIN; for (const e of this.s.ents) for (const p of e.p) { const q = pr(this.s.pts[p]), d = Math.hypot(q[0] - x, q[1] - y); if (d < bd - .01) { bd = d; b = p; } } if (b) return { id: b, kind: 'pt' }; }
    if (want.ent !== false) { const q = this.to(x, y); let b: string | null = null, bd = 7 * this.mm; for (const e of this.s.ents) if (e.type !== 'point') { const d = closest(this.s, e, q).d; if (d < bd) { bd = d; b = e.id; } } if (b) return { id: b, kind: 'ent' }; }
    return null;
  }
  private snap(x: number, y: number, free: boolean): Snap {
    const q = this.to(x, y); if (free) return { at: q };
    const drawing = !!TOOLS[this.tool]?.build, from = this.clicks[this.clicks.length - 1]; const h = this.hit(x, y, { con: false });
    if (h?.kind === 'pt') { this.woken = [h.id, ...this.woken.filter(i => i !== h.id)].slice(0, 4); return { at: P(this.s, h.id), pt: h.id, label: 'coincident' }; }
    const tol = 7 * this.mm;
    for (const e of this.s.ents) if (e.type === 'line') { const m = mid(P(this.s, e.p[0]), P(this.s, e.p[1])); if (dist(m, q) < tol) return { at: m, mid: e.id, label: 'midpoint' }; }
    const out: Snap = { at: q }; const near = h?.kind === 'ent' ? ent(this.s, h.id)! : null;
    // crossing of two curves
    if (near) for (const o of this.s.ents) if (o !== near && o.type !== 'point') for (const i of intersect(this.s, near, o)) if (dist(i, q) < tol) return { at: i, on: near.id, label: 'on' };
    const lineLike = ['line', 'slot', 'recta'].includes(this.tool) && from && this.clicks.length === 1;
    if (lineLike) {
      const v = sub(q, from.at), t = this.last.line ? ent(this.s, this.last.line) : null;
      const tg = tangentAt(this.s, from), te = tg && ent(this.s, tg.ent);
      if (Math.abs(v[1]) < tol && Math.abs(v[0]) > tol) { out.at = [q[0], from.at[1]]; out.hv = 'horizontal'; out.label = 'horizontal'; }
      else if (Math.abs(v[0]) < tol && Math.abs(v[1]) > tol) { out.at = [from.at[0], q[1]]; out.hv = 'vertical'; out.label = 'vertical'; }
      else if (te?.type === 'arc' && Math.abs(cross(tg!.dir, v)) < tol && dot(tg!.dir, v) > 0) { out.at = add(from.at, mul(tg!.dir, dot(tg!.dir, v))); out.tan = te.id; out.label = 'tangent'; }
      else if (t?.type === 'line') { const u = norm(sub(P(this.s, t.p[1]), P(this.s, t.p[0]))), n = perp(u); if (Math.abs(dot(v, u)) < tol && len(v) > 2 * tol) { out.at = add(from.at, mul(n, dot(v, n))); out.perp = t.id; out.label = 'perpendicular'; } }
      if (out.hv && near?.type === 'line') { // keep level and still land on the curve
        const a = P(this.s, near.p[0]), b = P(this.s, near.p[1]), u = sub(b, a), k = out.hv === 'horizontal' ? 1 : 0; if (Math.abs(u[k]) > 1e-9) { const at = add(a, mul(u, (from.at[k] - a[k]) / u[k])); if (dist(at, q) < 2 * tol) return { at, on: near.id, hv: out.hv, label: out.hv }; }
      }
    }
    if (near && !out.hv && !out.perp && !out.tan) { const c = closest(this.s, near, q); return { at: c.at, on: near.id, label: 'on' }; }
    if (drawing) for (const w of new Set([...this.woken, ORIGIN])) { // line up with points the pointer visited
      if (w !== ORIGIN && !this.s.pts[w]) continue; const p = P(this.s, w); if (from?.pt === w || (from && dist(p, from.at) < 1e-6) || out.perp || out.tan) continue;
      if (out.hv !== 'horizontal' && Math.abs(q[1] - p[1]) < tol * .7 && !out.align?.some(a => a[0] === 'horizontal')) { out.at = [out.at[0], p[1]]; (out.align ??= []).push(['horizontal', w]); }
      else if (out.hv !== 'vertical' && Math.abs(q[0] - p[0]) < tol * .7 && !out.align?.some(a => a[0] === 'vertical')) { out.at = [p[0], out.at[1]]; (out.align ??= []).push(['vertical', w]); }
    }
    return out;
  }

  // ---------- pointer ----------
  move(x: number, y: number, shift: boolean, _ctrl: boolean) {
    this.px = [x, y]; if (this.tool === 'image') { this.img.move(x, y, shift); this.h.vp.invalidate(); return; } const d = this.down;
    if (d && !d.moved && Math.hypot(x - d.at[0], y - d.at[1]) > 4) { d.moved = true; if (this.tool === 'select') { if (!d.hit) d.box = true; else if (d.hit.kind !== 'con' && !this.sel.includes(d.hit.id)) this.sel = []; } }
    if (d?.moved && this.tool === 'select' && !d.box) { this.dragTo(x, y); this.redraw(); return; }
    if (d?.moved && this.tool === 'trim') { const h = this.hit(x, y, { con: false, pt: false }); if (h) { this.trimAt(h.id, x, y); d.trimmed = true; } }
    if (this.tool === 'use') { this.useEdge = this.h.edgeAt(x, y); this.h.vp.invalidate(); return; }
    this.hover = this.wantHit(x, y);
    this.cur = TOOLS[this.tool]?.build ? this.snap(x, y, shift) : null;
    if (this.tool === 'arcc' && this.clicks.length === 2 && this.cur) { const c = this.clicks[0].at, w = wrap(ang(sub(this.cur.at, c)) - ang(sub(this.clicks[1].at, c))); if (w < .5) this.ccw = true; else if (w > TAU - .5) this.ccw = false; }
    this.redraw();
  }
  private wantHit(x: number, y: number) { const t = this.tool; if (t === 'select') return this.hit(x, y); if (TOOLS[t]?.build) return null; if (['trim', 'extend', 'offset', 'skmirror', 'sklinear'].includes(t)) return this.hit(x, y, { con: false, pt: false }); if (t === 'skfillet') return this.hit(x, y, { con: false, ent: false }); return this.hit(x, y, { con: t === 'dimension' && !this.sel.length }); }
  press(x: number, y: number) {
    if (this.input) { if (this.input.live) { this.input = null; } else this.confirmInput(); }
    if (this.tool === 'image') { this.img.press(x, y); this.redraw(); return; }
    this.down = { at: [x, y], hit: this.tool === 'select' ? this.hit(x, y) : null, data: this.s, p: this.to(x, y), moved: false };
  }
  release(x: number, y: number, shift: boolean) {
    if (this.tool === 'image') { this.img.release(x, y); this.redraw(); return; } const d = this.down; this.down = null; if (!d) return;
    if (this.tool === 'select') {
      if (d.box) { this.boxSelect(d.at, [x, y]); this.redraw(); return; }
      if (d.moved) { if (this.s !== d.data) { this.an = analyse(this.s); this.h.changed(this.s); } this.redraw(); return; }
      const h = this.hit(x, y); if (!h) this.sel = []; else this.sel = this.sel.includes(h.id) ? this.sel.filter(i => i !== h.id) : [...this.sel, h.id]; this.redraw(); return;
    }
    if (d.trimmed) return;
    const t = TOOLS[this.tool];
    if (t?.build) {
      if (d.moved && !this.clicks.length && t.n >= 2) { this.click(this.snap(...d.at, shift)); if (!this.clicks.length) return; } // press-drag-release draws too
      this.click(this.snap(x, y, shift)); return;
    }
    this.modify(x, y);
  }
  private toolClicks = 0;
  dbl(x: number, y: number) {
    if (this.tool === 'spline') { this.clicks.pop(); this.finish(); return; }
    if (this.tool === 'line' || this.tool === 'arct') { if (this.toolClicks < 2) return; this.clicks = []; this.last = {}; this.redraw(); return; }
    const h = this.hit(x, y); if (h?.kind === 'con') { const c = this.s.cons.find(c => c.id === h.id); if (c && isDim(c)) this.editDim(c.id); }
  }
  private boxSelect(a: V2, b: V2) {
    const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])], inn = (p: V2) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1, touch = b[0] < a[0];
    const cr = (p: V2, q: V2) => { if (inn(p) || inn(q)) return true; for (let i = 1; i < 24; i++) if (inn([p[0] + (q[0] - p[0]) * i / 24, p[1] + (q[1] - p[1]) * i / 24])) return true; return false; };
    for (const e of this.s.ents) { const l = polyline(this.s, e).map(this.scr); if (touch ? l.some((p, i) => i ? cr(l[i - 1], p) : inn(p)) : l.every(inn)) if (!this.sel.includes(e.id)) this.sel.push(e.id); }
  }
  private dragTo(x: number, y: number) {
    const d = this.down!, h = d.hit!, q = this.to(x, y), dv = sub(q, d.p);
    if (h.kind === 'con') { const c = this.s.cons.find(c => c.id === h.id); if (c && isDim(c)) { const c0 = d.data.cons.find(k => k.id === h.id)!; const at = add(c0.at ?? this.labelAt(d.data, c0), dv); this.s = { ...this.s, cons: this.s.cons.map(k => k.id === c.id ? { ...k, at } : k) }; } return; }
    const drag: Record<string, V2> = {}, dragR: Record<string, number> = {}; const base = d.data;
    const ids = this.sel.includes(h.id) && this.sel.length > 1 ? this.sel : [h.id];
    for (const id of ids) { const e = ent(base, id); if (!e) { if (id !== ORIGIN && base.pts[id]) drag[id] = ids.length === 1 ? q : add(base.pts[id], dv); continue; } if (e.type === 'conic' && ids.length === 1) { const r = conicRho(e.p.map(i => P(this.s, i)), q); if (r) dragR[id] = r; } else if (e.type === 'circle' && ids.length === 1) dragR[id] = Math.max(1e-3, dist(q, P(this.s, e.p[0]))); else e.p.forEach(p => { drag[p] = add(base.pts[p], dv); }); }
    const r = solve(this.s, { drag, dragR }); if (r.ok) this.s = r.data;
  }
  private click(sn: Snap) {
    const t = TOOLS[this.tool]; if (this.tool === 'arct' && !this.clicks.length && !tangentAt(this.s, sn)) { this.h.toast('Start on the end of a line or arc.'); return; }
    const l = this.clicks[this.clicks.length - 1]; if (l && dist(l.at, sn.at) < 1e-6) return;
    this.clicks.push(sn); this.toolClicks++; this.ccw = true; if (this.clicks.length >= t.n) this.finish(); else this.redraw();
  }
  private preview(): { d: Draft; b: Built } | null {
    const t = TOOLS[this.tool]; if (!t?.build || !this.clicks.length || !this.cur) return null;
    if (this.poly && this.input?.live) { const n = this.readSides(this.input.fields.at(-1)!.value); if (n) this.sides = n; }
    const sn = [...this.clicks, this.cur], d = new Draft(this.s, this.construction), b = t.build(d, sn.map(s => s.at), this, sn); return b ? { d, b } : null;
  }
  /** Turns the clicks so far into geometry, with typed sizes if there are any. */
  private finish(vals: (string | undefined)[] = [], sn = this.clicks) {
    const t = TOOLS[this.tool], d = new Draft(this.s, this.construction), b = t.build!(d, sn.map(s => s.at), this, sn); if (!b) { this.clicks = t.n === 1 ? [] : this.clicks.slice(0, 1); this.redraw(); return; }
    for (const [i, id] of b.binds) { // keep what the pointer snapped to as real constraints
      const s = sn[i]; if (!s) continue; const curve = id[0] === '@' ? id.slice(1) : null;
      if (curve) { if (s.pt && s.pt !== ORIGIN) d.con('on', [s.pt, curve]); else if (s.pt) d.con('on', [ORIGIN, curve]); continue; }
      if (s.pt) { if (!(s.pt === ORIGIN && d.s.cons.some(c => c.type === 'coincident' && c.refs.includes(id) && c.refs.includes(ORIGIN)))) d.con('coincident', [s.pt, id]); } else if (s.mid) d.con('midpoint', [id, s.mid]); else if (s.on && ent(d.s, s.on)?.type !== 'spline') d.con('on', [id, s.on]);
      for (const [k, w] of s.align ?? []) d.con(k, [w, id]);
    }
    const lst = sn[1]; if (b.line && lst) { if (lst.hv) d.con(lst.hv, [b.line]); else if (lst.perp) d.con('perpendicular', [lst.perp, b.line]); else if (lst.tan) d.con('tangent', [lst.tan, b.line]); }
    const typed: Con[] = []; let bad: string | null = null; b.dims.forEach((q, i) => { const x = vals[i]; if (!x) return; const v = evalExpr(x, kindOf(q.type), this.h.unit(), this.h.vars()); if (v === null || v <= 0 || (q.type === 'rho' && (v < .05 || v > .95))) { bad ??= v !== null && q.type === 'rho' ? RHO : whyBad(x, kindOf(q.type), this.h.unit(), this.h.vars()) ?? 'Enter a size greater than zero.'; return; } typed.push(d.con(q.type, q.refs, { v, expr: x })); });
    if (bad) { this.h.toast(bad); return; }
    // drop snaps that repeat what other snaps already guarantee
    const base = new Set(this.s.cons.map(c => c.id)); for (const c of d.s.cons.filter(c => !base.has(c.id) && ['horizontal', 'vertical', 'perpendicular', 'on', 'midpoint'].includes(c.type) && c.refs.some(r => this.s.pts[r] || ent(this.s, r) || r === ORIGIN))) { const rest = { ...d.s, cons: d.s.cons.filter(k => k !== c) }; if (isRedundant(rest, c)) d.s = rest; }
    const chain = (this.tool === 'line' || this.tool === 'arct') && b.end; const first = b.binds.find(x => x[0] === 0 && x[1][0] !== '@');
    const hold = first ? { [first[1]]: sn[0].at } : {}; if (typed.length) { const r = solve(d.s, { drag: hold }); if (r.ok) for (const c of typed) c.at = this.labelAt(r.data, c); }
    const ok = this.apply(d, hold); this.clicks = []; this.input = null; if (ok && this.poly && !vals.length) { this.askSides(b.dims[0].refs[0]); return; }
    if (ok && chain && !sn[1].pt) { this.clicks = [{ at: P(this.s, b.end!), pt: b.end }]; this.last = { line: b.line, end: b.end }; } else this.last = {};
    this.redraw();
  }
  private get poly() { return this.tool === 'polygon' || this.tool === 'polygono'; }
  private readSides(v: string) { const n = evalExpr(v, 'number', this.h.unit(), this.h.vars()); return n !== null && Math.abs(n - Math.round(n)) < 1e-9 && n >= 3 && n <= 64 ? Math.round(n) : null; }
  /** How many sides the picked polygon has, or null when no single polygon is picked. */
  get picked(): { id: string; n: number } | null { if (this.tool !== 'select' || !this.sel.length) return null; const d = new Draft(this.s), l = this.sel.map(i => d.polygonOf(i)); return l.every(p => p && p.k.id === l[0]!.k.id) ? { id: l[0]!.k.id, n: l[0]!.l.length } : null; }
  setSides(id: string, n: number) { const d = new Draft(this.s); if (n < 3 || n > 64 || !d.resides(id, n)) { this.h.toast(SIDES); return; } this.sides = n; if (n !== new Draft(this.s).polygonOf(id)?.l.length) this.apply(d, {}, 'That many sides conflicts with constraints on the polygon.'); this.sel = this.sel.filter(i => ent(this.s, i) || this.s.pts[i]); this.redraw(); }
  /** Opens a box for the number of sides, in the middle of the polygon. */
  askSides(id: string) { const g = new Draft(this.s).polygonOf(id); if (!g) return; const c = g.k.id; this.input = { i: 0, fields: [{ label: 'Sides', value: String(g.l.length), kind: 'number' }], at: () => { const e = ent(this.s, c); return e ? this.scr(P(this.s, e.p[0])) : this.px; }, commit: ([v]) => { const n = this.readSides(v); if (!n) { this.h.toast(SIDES); return; } this.input = null; this.setSides(c, n); } }; this.redraw(); }
  /** Typing a number while drawing opens the size boxes. */
  typeSize(ch: string): boolean {
    const c0 = this.clicks[this.clicks.length - 1]; if (c0 && this.cur && dist(c0.at, this.cur.at) < 1e-6) this.cur = { at: add(c0.at, [60 * this.mm, 40 * this.mm]) }; // typed before moving away
    const p = this.preview(); if (!p || !p.b.dims.length || this.input) { if (this.tool === 'offset' && this.sel.length && !this.input) { this.input = { fields: [{ label: 'Distance', value: ch, kind: 'length' }], i: 0, live: true, typing: true, at: () => this.px, commit: v => this.commitOffset(v[0]) }; this.redraw(); return true; } return false; }
    const cur = this.cur!; this.input = { live: true, typing: true, i: 0, at: () => this.px, fields: [...p.b.dims.map((d, i) => ({ label: d.label, value: i ? '' : ch, kind: kindOf(d.type) })), ...(this.poly ? [{ label: 'Sides', value: String(this.sides), kind: 'number' as Kind }] : [])], commit: v => {
      if (this.poly && !this.readSides(v.at(-1)!)) { this.h.toast(SIDES); return; }
      const last = this.clicks.length + 1 >= TOOLS[this.tool].n; if (last) { this.finish(v, [...this.clicks, cur]); return; }
      // an in-between size sets how far the next click lands
      const x = evalExpr(v[0], 'length', this.h.unit(), this.h.vars()); if (x === null || x <= 0) { this.h.toast(whyBad(v[0], 'length', this.h.unit(), this.h.vars()) ?? 'Enter a size greater than zero.'); return; } const f = this.clicks[this.clicks.length - 1].at; this.input = null; this.clicks.push({ at: add(f, mul(norm(sub(cur.at, f)), x)), hv: cur.hv }); this.redraw();
    } }; this.redraw(); return true;
  }
  confirmInput() { const i = this.input; if (!i) return; i.commit(i.fields.map(f => f.value)); }

  // ---------- changing geometry ----------
  private trimAt(id: string, x: number, y: number) { const d = new Draft(this.s); if (d.trim(id, this.to(x, y))) this.apply(d); this.hover = null; }
  private modify(x: number, y: number) {
    const t = this.tool, h = this.wantHit(x, y), q = this.to(x, y);
    if (CON_TOOLS[t as ConType]) {
      if (!h) return; this.sel = this.sel.includes(h.id) ? this.sel.filter(i => i !== h.id) : [...this.sel, h.id]; const l = this.consFor(t as ConType, this.sel);
      if (typeof l !== 'string') { this.addCons(l); this.sel = []; } else if (this.sel.length >= (t === 'symmetric' ? 3 : 2)) { this.h.toast(l); this.sel = []; } this.redraw(); return;
    }
    switch (t) {
      case 'trim': if (h) this.trimAt(h.id, x, y); break;
      case 'extend': if (h) { const d = new Draft(this.s); if (d.extend(h.id, q)) this.apply(d); else this.h.toast('There is nothing to extend to in that direction.'); } break;
      case 'skfillet': if (h) this.startFillet(h.id); break;
      case 'offset': if (!this.sel.length) { if (h) this.sel = [h.id]; } else { const e = ent(this.s, this.sel[0])!; this.commitOffset(fmtLen(Math.max(this.mm, closest(this.s, e, q).d), this.h.unit()), true); } break;
      case 'skmirror': if (!h) break; if (!this.mirrorLine) { if (ent(this.s, h.id)?.type !== 'line') { this.h.toast('The mirror line has to be a straight line.'); break; } this.mirrorLine = h.id; const l = this.sel.filter(i => i !== h.id); this.sel = []; if (l.length) { this.mirror(l); this.setTool('select'); return; } } else if (h.id !== this.mirrorLine) this.mirror([h.id]); break;
      case 'sklinear': case 'skcircular': if (h?.kind === 'pt') { if (t === 'skcircular') this.opts.center = h.id; } else if (h) this.sel = this.sel.includes(h.id) ? this.sel.filter(i => i !== h.id) : [...this.sel, h.id]; break;
      case 'use': this.commitUse(); break;
      case 'dimension': this.dimClick(h, q); break;
    }
    this.redraw();
  }
  private mirror(ids: string[]) { const d = new Draft(this.s); d.mirror(ids, this.mirrorLine!); this.apply(d); }
  private startFillet(p: string) {
    const go = (v: string) => { const r = evalExpr(v, 'length', this.h.unit(), this.h.vars()); if (r === null || r <= 0) { this.h.toast('Enter a radius greater than zero.'); return; } const d = new Draft(this.s), c = d.fillet(p, r); if (!c) { this.h.toast('That radius does not fit between two lines here.'); return; } c.expr = v; this.radius = v; if (this.apply(d)) this.input = null; this.redraw(); };
    const at = P(this.s, p); this.input = { i: 0, fields: [{ label: 'Radius', value: this.radius ?? fmtLen(this.niceStep() * 2, this.h.unit()), kind: 'length' }], at: () => this.scr(at), commit: v => go(v[0]) };
  }
  private radius: string | null = null;
  private niceStep() { const px = this.mm * 10, p = 10 ** Math.floor(Math.log10(px)); return [1, 2, 5, 10].map(k => k * p).find(k => k >= px)!; }
  private commitOffset(v: string, plain = false) {
    const x = evalExpr(v, 'length', this.h.unit(), this.h.vars()); if (x === null || x <= 0) { this.h.toast('Enter a distance greater than zero.'); return; }
    const d = new Draft(this.s), c = d.offset(this.sel[0], x, this.to(...this.px)); if (!c) { this.h.toast('That offset does not fit. Try a smaller distance.'); return; }
    if (c.type === 'll') c.expr = v; if (plain && c.type === 'll') c.v = x; this.input = null; if (this.apply(d)) this.sel = []; this.redraw();
  }
  private buildPattern(d: Draft): string[] | null {
    const u = this.h.unit(), ids = this.sel.filter(i => ent(d.s, i)), o = this.opts; if (!ids.length) return null; const n = (s: string) => { const v = evalExpr(s, 'number', u, this.h.vars()); return v && v >= 1 && v <= 200 ? Math.round(v) : null; };
    if (this.tool === 'skcircular') { const k = n(o.n), a = evalExpr(o.angle, 'angle', u, this.h.vars()); if (!k || k < 2 || !a || (o.center !== ORIGIN && !d.s.pts[o.center])) return null; return d.circular(ids, o.center, k, a); }
    const nx = n(o.nx), ny = n(o.ny), dx = evalExpr(o.dx, 'length', u, this.h.vars()), dy = evalExpr(o.dy, 'length', u, this.h.vars()); if (!nx || !ny || nx * ny < 2 || nx * ny > 400 || (nx > 1 && !dx) || (ny > 1 && !dy)) return null;
    const r = d.linear(ids, [dx ?? 0, 0], nx, [0, dy ?? 0], ny);
    for (const [p, ax, v, e] of [[r.a, 'h', dx, o.dx], [r.b, 'v', dy, o.dy]] as const) if (p) { d.con(ax === 'h' ? 'horizontal' : 'vertical', p); const c = d.con(ax === 'h' ? 'hdist' : 'vdist', p, { v: Math.abs(v!), expr: e.replace(/^-/, '') }); c.at = this.labelAt(d.s, c); } return r.ids;
  }
  commitPattern() { const d = new Draft(this.s); if (!this.buildPattern(d)) { this.h.toast(this.sel.length ? 'Check the counts and spacing.' : 'Click the curves to repeat first.'); return; } if (this.apply(d)) this.setTool('select'); }
  private commitUse() {
    const e = this.useEdge; if (!e) return; const f = this.frame, to2 = (p: V3): V2 => { const w = v3.sub(p, f.o); return [v3.dot(w, f.x), v3.dot(w, f.y)]; }; const d = new Draft(this.s, this.construction), a = to2(e.a), b = to2(e.b), m = to2(e.at); let k: Ent | null = null;
    if (e.kind === 'line' && dist(a, b) > 1e-6) k = d.line(a, b); else if (e.kind === 'circle' && Math.abs(Math.abs(v3.dot(e.n!, f.n)) - 1) < 1e-6) k = v3.dist(e.a, e.b) < 1e-6 ? d.circle(to2(e.c!), e.r!) : d.arc3(a, b, m);
    if (!k) { this.h.toast('Only straight edges, and round edges facing the sketch, can be copied.'); return; } d.con('fix', [k.id]); this.apply(d);
  }

  // ---------- constraints ----------
  private consFor(t: ConType, ids: string[]): Omit<Con, 'id'>[] | string {
    const pts = ids.filter(i => i === ORIGIN || this.s.pts[i]), es = ids.map(i => ent(this.s, i)).filter(Boolean) as Ent[], ty = es.map(e => e.type), lines = es.filter(e => e.type === 'line'), round = es.filter(e => e.type === 'circle' || e.type === 'arc'), need = CON_TOOLS[t]! + '.'; const con = (refs: string[]): Omit<Con, 'id'> => ({ type: t, refs });
    switch (t) {
      case 'fix': return ids.length && pts.length + es.length === ids.length ? ids.map(i => con([i])) : need;
      case 'horizontal': case 'vertical': if (lines.length && lines.length === ids.length) return lines.map(l => con([l.id])); return pts.length >= 2 && !es.length ? pts.slice(1).map(p => con([pts[0], p])) : need;
      case 'coincident': if (pts.length === 2 && !es.length) return [con(pts)]; if (pts.length === 1 && es.length === 1 && !['spline', 'point'].includes(ty[0])) return [{ type: 'on', refs: [pts[0], es[0].id] }]; if (lines.length === 2 && ids.length === 2) return [0, 1].map(i => ({ type: 'on', refs: [lines[1].p[i], lines[0].id] })); return need;
      case 'midpoint': return pts.length === 1 && es.length === 1 && (ty[0] === 'line' || ty[0] === 'arc') ? [con([pts[0], es[0].id])] : need;
      case 'parallel': case 'perpendicular': return lines.length >= 2 && lines.length === ids.length ? lines.slice(1).map(l => con([lines[0].id, l.id])) : need;
      case 'tangent': if (es.length === 2 && ty.includes('conic') && es.every(e => e.type === 'line' || e.type === 'arc' || e.type === 'conic')) { const ends = (e: Ent) => e.type === 'arc' ? e.p.slice(1) : e.p.slice(0, 2), d = new Draft(this.s); return ends(es[0]).some(p => d.joined(p).some(q => ends(es[1]).includes(q))) ? [con(ids)] : 'A conic can only be tangent to a line, arc or conic that shares one of its ends.'; }
        return ids.length === 2 && es.length === 2 && round.length && round.length + lines.length === 2 ? [con(ids)] : need;
      case 'concentric': return round.length >= 2 && round.length === ids.length ? round.slice(1).map(r => con([round[0].id, r.id])) : need;
      case 'equal': { const g = lines.length === ids.length ? lines : round.length === ids.length ? round : []; return g.length >= 2 ? g.slice(1).map(l => con([g[0].id, l.id])) : need; }
      case 'symmetric': {
        if (pts.length === 2 && lines.length === 1 && ids.length === 3) return [con([...pts, lines[0].id])]; if (es.length !== 3) return need; const l = es[2], [a, b] = es; if (l.type !== 'line' || a.type !== b.type || a.type === 'spline' || a.type === 'conic') return need;
        if (a.type === 'line') { const L0 = P(this.s, l.p[0]), n = perp(norm(sub(P(this.s, l.p[1]), L0))), rf = (p: V2) => sub(p, mul(n, 2 * dot(sub(p, L0), n))); const f = dist(rf(P(this.s, a.p[0])), P(this.s, b.p[0])) + dist(rf(P(this.s, a.p[1])), P(this.s, b.p[1])) <= dist(rf(P(this.s, a.p[0])), P(this.s, b.p[1])) + dist(rf(P(this.s, a.p[1])), P(this.s, b.p[0])); return [con([a.p[0], b.p[f ? 0 : 1], l.id]), con([a.p[1], b.p[f ? 1 : 0], l.id])]; }
        const r = [con([a.p[0], b.p[0], l.id])]; if (a.type === 'arc') r.push(con([a.p[1], b.p[2], l.id]), con([a.p[2], b.p[1], l.id])); else r.push({ type: 'equal', refs: [a.id, b.id] }); return r;
      }
    }
    return need;
  }
  private addCons(l: Omit<Con, 'id'>[]) { const d = new Draft(this.s); let n = 0; for (const c of l) { const k = { ...c, id: '' }; if (c.type === 'coincident' ? d.joined(c.refs[0]).includes(c.refs[1]) : d.s.cons.some(x => x.type === c.type && x.refs.join() === c.refs.join()) || (isRedundant(d.s, k) && solve({ ...d.s, cons: [...d.s.cons, k] }).ok && this.satisfied(k))) continue; d.con(c.type, c.refs); n++; } if (!n) { this.h.toast('That is already true here.'); return; } this.apply(d); }
  private satisfied(c: Con) { const r = solve({ ...this.s, cons: [...this.s.cons, c] }); return r.ok && Object.keys(r.data.pts).every(p => dist(r.data.pts[p], this.s.pts[p]) < 1e-6); }

  // ---------- dimensions ----------
  /** Where each thing was clicked for a dimension, to tell which side of an arc is meant. */ private near: Record<string, V2> = {};
  /** The side of an arc, along u, that a dimension goes to: the end that is on the arc and nearest to the click. 0 is the centre, for full circles and for arcs that don't reach that far. */
  private side(id: string, u: V2, at: V2) {
    const e = ent(this.s, id); if (e?.type !== 'arc') return 0; const c = P(this.s, e.p[0]), [a0, w] = arcSpan(this.s, e), q = this.near[id] ?? at, on = (m: number) => { const t = wrap(ang(mul(u, m)) - a0); return t <= w + 1e-6 || t > TAU - 1e-6; }, far = (m: number) => dist(q, add(c, mul(u, m * e.r!)));
    return [1, -1].filter(on).sort((a, b) => far(a) - far(b))[0] ?? 0;
  }
  /** Moves the ends of a dimension from centres to edges, where an arc itself was picked. */
  private toRims(c: Omit<Con, 'id'> | null, ids: string[]): Omit<Con, 'id'> | null {
    if (!c || c.k === 2 || !['pl', 'dist', 'hdist', 'vdist'].includes(c.type)) return c; const j = new Draft(this.s), ends = c.type === 'pl' ? [] : [...j.joined(c.refs[0]), ...j.joined(c.refs[1])].filter(p => !c.refs.includes(p) || !ids.some(i => ent(this.s, i)?.p[0] === p)), own = (r: string) => ids.find(i => { const e = ent(this.s, i); return e?.type === 'arc' && e.p[0] === r && !ends.some(p => e.p.includes(p)); });
    let u: V2, l = [own(c.refs[0]), c.type === 'pl' ? undefined : own(c.refs[1])]; if (c.type === 'pl') { const k = ent(this.s, c.refs[1])!; u = perp(norm(sub(P(this.s, k.p[1]), P(this.s, k.p[0])))); } else u = c.type === 'hdist' ? [1, 0] : c.type === 'vdist' ? [0, 1] : norm(sub(P(this.s, c.refs[1]), P(this.s, c.refs[0])));
    const m = l.map((id, i) => id ? this.side(id, u, c.at!) * (c.type === 'dist' && !i ? -1 : 1) : 0) as [number, number]; return m.some(Boolean) ? { ...c, rim: m, refs: [...c.refs.slice(0, 2), ...l.filter((_, i) => m[i]) as string[]] } : c;
  }
  /** Picks the dimension that fits the selected things and where the pointer is. */
  private dimFor(ids: string[], at: V2) { return this.toRims(this.dimOf(ids, at), ids); }
  /** The other places a distance to a circle or arc could be measured to. */
  rimChoices(id: string): { label: string; act: () => void }[] {
    const c = this.s.cons.find(c => c.id === id); if (!c || c.k === 2 || !['pl', 'dist', 'hdist', 'vdist'].includes(c.type)) return [];
    const now = rims(c), round = (c.type === 'pl' ? [0] : [0, 1]).map(i => now.find(r => r.i === i)?.e ?? (() => { const same = new Draft(this.s).joined(c.refs[i]); return this.s.ents.find(e => (e.type === 'circle' || e.type === 'arc') && same.includes(e.p[0]))?.id; })()), both = round.every(Boolean) && round.length > 1;
    return round.flatMap((e, i) => {
      if (!e) return []; const make = (m: number): Con => { const rim: [number, number] = [...(c.rim ?? [0, 0])]; rim[i] = m; return { ...c, rim: rim.some(Boolean) ? rim : undefined, refs: [...c.refs.slice(0, 2), ...round.filter((_, k) => rim[k]) as string[]] }; }, size = (m: number) => measure(this.s, make(m)), far = size(1) >= size(-1) ? 1 : -1, cur = c.rim?.[i] ?? 0;
      return [[0, 'the centre'], [-far, 'the near edge'], [far, 'the far edge']].filter(([m]) => m !== cur).map(([m, n]) => ({ label: `Measure to ${n}${both ? ` of the ${i ? 'second' : 'first'} one` : ''}`, act: () => { const k = make(m as number), d = new Draft(this.s); k.v = measure(this.s, k); delete k.expr; if (!k.rim) delete k.rim; d.s.cons = d.s.cons.map(x => x.id === id ? k : x); this.apply(d); } }));
    });
  }
  private dimOf(ids: string[], at: V2): Omit<Con, 'id'> | null {
    let l = ids.map(i => ({ i, e: ent(this.s, i) })); if (l.length === 2) l = l.map(x => x.e && ['circle', 'arc', 'ellipse', 'point'].includes(x.e.type) ? { i: x.e.p[0], e: undefined } : x);
    const two = (a: string, b: string): Omit<Con, 'id'> | null => { const p = P(this.s, a), q = P(this.s, b); if (dist(p, q) < 1e-9) return null; const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]), ix = at[0] > x0 && at[0] < x1, iy = at[1] > y0 && at[1] < y1, flat = x1 - x0 < 1e-6 || y1 - y0 < 1e-6; return { type: flat || ix === iy ? 'dist' : ix ? 'hdist' : 'vdist', refs: [a, b], at }; };
    if (l.length === 1) { const e = l[0].e; if (!e) return null; if (e.type === 'line') return two(e.p[0], e.p[1]); if (e.type === 'conic') return { type: 'rho', refs: [e.id], at }; if (e.type === 'circle') return { type: 'diameter', refs: [e.id], at }; if (e.type === 'arc' || e.type === 'ellipse') return { type: 'radius', refs: [e.id], at }; return null; }
    if (l.length !== 2) return null; const [a, b] = l; if (a.e && a.e.type !== 'line' || b.e && b.e.type !== 'line') return null;
    if (!a.e && !b.e) return two(a.i, b.i); // past a construction line, the size is taken across it, as a diameter
    const across = (p: V2, l: Ent) => { const o = P(this.s, l.p[0]), u = sub(P(this.s, l.p[1]), o); return !!l.cons && cross(u, sub(p, o)) * cross(u, sub(at, o)) < 0 ? 2 : undefined; };
    if (!a.e || !b.e) { const [p, k] = a.e ? [b.i, a.e] : [a.i, b.e!]; return { type: 'pl', refs: [p, k.id], at, k: across(P(this.s, p), k) }; }
    const A = P(this.s, a.e.p[0]), u = sub(P(this.s, a.e.p[1]), A), B = P(this.s, b.e.p[0]), v = sub(P(this.s, b.e.p[1]), B), x = cross(u, v); if (Math.abs(x) < 1e-6 * len(u) * len(v)) { const [p, c] = a.e.cons && !b.e.cons ? [b.e, a.e] : [a.e, b.e]; return { type: 'll', refs: [p.id, c.id], at, k: p.cons ? undefined : across(P(this.s, p.p[0]), c) }; }
    // measure the corner the pointer is in
    const X = add(A, mul(u, cross(sub(B, A), v) / x)), w = sub(at, X), s = cross(w, v) / x, t = cross(u, w) / x; return { type: 'angle', refs: [a.i, b.i], k: (s < 0 ? 1 : 0) | (t < 0 ? 2 : 0), at };
  }
  private dimClick(h: Hit | null, q: V2) {
    if (h?.kind === 'con') { this.editDim(h.id); return; }
    if (h && !this.sel.includes(h.id) && this.sel.length < 2) { this.near[h.id] = q; const n = [...this.sel, h.id]; if (n.length === 1 || this.dimFor(n, q)) { this.sel = n; return; } }
    const c = this.dimFor(this.sel, q); if (!c) return; const con: Con = { ...c, id: '' }; const v = measure(this.s, con), d = new Draft(this.s), red = isRedundant(this.s, { ...con, v }), k = d.con(c.type, c.refs, { ...c, v, driven: red || undefined }); this.sel = [];
    this.near = {}; if (!this.apply(d)) return; if (red) this.h.toast('The sketch already sets this size, so it is shown for reference only.'); else this.editDim(k.id, true);
  }
  /** Switches a dimension between setting the size and only showing it. */
  toggleDriven(id: string) {
    const c = this.s.cons.find(c => c.id === id); if (!c || !isDim(c)) return; const v = measure(this.s, c); if (c.driven && isRedundant(this.s, { ...c, v })) { this.h.toast('Other dimensions and constraints already set this size. Remove one of them first.'); return; }
    const d = new Draft(this.s), k = d.s.cons.find(k => k.id === id)!; k.driven = c.driven ? undefined : true; k.v = v; delete k.expr; this.apply(d);
  }
  editDim(id: string, fresh = false) {
    const c = this.s.cons.find(c => c.id === id); if (!c || !isDim(c)) return; if (c.driven) { this.h.toast('This dimension only shows the size. Right-click it to make it set the size.'); return; }
    const kind = kindOf(c.type), u = this.h.unit(), val = kind === 'angle' ? fmtAng(c.v!).replace('°', '') : kind === 'number' ? String(+c.v!.toFixed(4)) : fmtLen(c.v!, u);
    this.input = { i: 0, fields: [{ label: c.k === 2 && c.type !== 'angle' ? 'Diameter' : NAMES[c.type] ?? 'Size', value: !fresh && c.expr ? c.expr : val, kind }], at: () => { const k = this.s.cons.find(k => k.id === id); return k ? this.scr(k.at ?? this.labelAt(this.s, k)) : [0, 0]; }, commit: ([x]) => {
      if (x === val && fresh) { this.input = null; this.redraw(); return; }
      const v = evalExpr(x, kind, u, this.h.vars()); if (v === null || v < 0 || (v < 1e-9 && !['hdist', 'vdist', 'pl', 'll'].includes(c.type))) { this.h.toast(whyBad(x, kind, u, this.h.vars()) ?? 'Enter a size greater than zero.'); return; }
      if (c.type === 'rho' && (v < .05 || v > .95)) { this.h.toast(RHO); return; }
      const d = new Draft(this.s), k = d.s.cons.find(k => k.id === id)!; k.v = v; k.expr = x; if (this.apply(d, {}, 'That value conflicts with the other constraints.')) this.input = null; this.redraw();
    } }; this.redraw();
  }
  private anchors(s: SketchData, c: Con): { A: V2; B: V2; u: V2 } | null {
    const a = this.middles(s, c); if (!a || !c.rim) return a; let { A, B } = a; const l = c.type === 'pl' ? ent(s, c.refs[1])! : null, axis = l ? perp(norm(sub(P(s, l.p[1]), P(s, l.p[0])))) : a.u;
    for (const k of rims(c)) { const v = mul(axis, k.m * (ent(s, k.e)?.r ?? 0) * (c.type === 'dist' && !k.i ? -1 : 1)); if (k.i) B = add(B, v); else A = add(A, v); } return { A, B, u: c.type === 'pl' || c.type === 'dist' ? axis : a.u };
  }
  private middles(s: SketchData, c: Con): { A: V2; B: V2; u: V2 } | null {
    const p = (i: string) => P(s, i), e = (i: number) => ent(s, c.refs[i])!;
    if (c.type === 'dist') { const A = p(c.refs[0]), B = p(c.refs[1]); return { A, B, u: norm(sub(B, A)) }; } if (c.type === 'hdist') return { A: p(c.refs[0]), B: p(c.refs[1]), u: [1, 0] }; if (c.type === 'vdist') return { A: p(c.refs[0]), B: p(c.refs[1]), u: [0, 1] };
    if (c.type === 'pl' || c.type === 'll') { const l = e(1), a = p(l.p[0]), t = norm(sub(p(l.p[1]), a)), k = c.type === 'll' ? e(0) : null, A = k ? mid(p(k.p[0]), p(k.p[1])) : p(c.refs[0]), F = add(a, mul(t, dot(sub(A, a), t))), B = c.k === 2 ? sub(mul(F, 2), A) : F; return { A, B, u: dist(A, B) < 1e-9 ? perp(t) : norm(sub(B, A)) }; } return null;
  }
  labelAt(s: SketchData, c: Con): V2 { const a = this.anchors(s, c), g = 26 * this.mm; if (a) { const n = perp(a.u), m = mid(a.A, a.B), below = n[1] > 1e-6 || (Math.abs(n[1]) <= 1e-6 && n[0] < 0) ? -1 : 1; return add(m, mul(n, g * below)); } const e = ent(s, c.refs[0]); if (e?.type === 'conic') { const p = e.p.map(i => P(s, i)), q = conicAt(p, e.r!, .5), m = mid(p[0], p[1]); return add(q, mul(norm(sub(m, q)), g)); } if (e?.r !== undefined) { let t = .75; if (e.type === 'arc') { const [a0, w] = arcSpan(s, e); t = a0 + w / 2; } return polar(P(s, e.p[0]), e.r + g, t); } return e ? add(P(s, e.p[0]), [g, g]) : [0, 0]; }

  // ---------- drawing ----------
  private boxes: { id: string; x: number; y: number; w: number; h: number }[] = [];
  draw(g: CanvasRenderingContext2D) {
    const pr = this.h.vp.projector(this.frame), { s, sel, hover } = this; this.boxes = [];
    const path = (d: SketchData, e: Ent) => { g.beginPath(); polyline(d, e, .15 * this.mm).forEach((p, i) => { const q = pr(p); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); };
    const dot_ = (p: V2, col: string, r = 3) => { const q = pr(p); g.beginPath(); g.arc(q[0], q[1], r, 0, 7); g.fillStyle = col; g.fill(); };
    g.lineCap = 'round'; g.lineJoin = 'round';
    const o = pr([0, 0]); g.strokeStyle = C.soft; g.lineWidth = 1; g.beginPath(); g.moveTo(o[0] - 9, o[1]); g.lineTo(o[0] + 9, o[1]); g.moveTo(o[0], o[1] - 9); g.lineTo(o[0], o[1] + 9); g.stroke(); dot_([0, 0], sel.includes(ORIGIN) ? C.brass : hover?.id === ORIGIN ? C.hover : C.ink, 3.4);
    const col = (id: string) => sel.includes(id) || this.mirrorLine === id ? C.brass : hover?.id === id ? (this.tool === 'trim' ? C.red : C.hover) : this.an.fixed.has(id) ? C.ink : C.blue;
    const refs = new Set(s.cons.find(c => c.id === hover?.id)?.refs ?? []);
    for (const e of s.ents) { if (e.type === 'point') continue; path(s, e); g.strokeStyle = refs.has(e.id) ? C.hover : col(e.id); g.lineWidth = sel.includes(e.id) || hover?.id === e.id || refs.has(e.id) ? 3 : e.cons ? 1.2 : 2; g.setLineDash(e.cons ? [7, 5] : []); g.stroke(); }
    g.setLineDash([]);
    for (const e of s.ents) for (const p of e.p) { const hot = sel.includes(p) || hover?.id === p || refs.has(p); dot_(s.pts[p], refs.has(p) ? C.hover : col(p), hot ? 5 : e.type === 'point' ? 4 : 2.8); }
    // what the current tool would make
    if (this.tool === 'image') this.img.draw(g, pr, this.px);
    const pv = this.preview(); if (pv) { if (pv.b.guide) { g.strokeStyle = C.soft; g.lineWidth = 1; g.setLineDash([3, 4]); g.beginPath(); pv.b.guide.map(pr).forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); g.setLineDash([]); } const have = new Set(s.ents.map(e => e.id)); g.strokeStyle = C.brass; g.lineWidth = 2; for (const e of pv.d.s.ents) if (!have.has(e.id)) { path(pv.d.s, e); g.setLineDash(e.cons ? [7, 5] : []); g.stroke(); } g.setLineDash([]); if (!this.input) this.note(g, pv.b.dims.map(d => { const v = measure(pv.d.s, { ...d, id: '' }); return `${d.label} ${d.type === 'rho' ? v.toFixed(2) : fmtLen(v, this.h.unit())}`; }).join('   ')); }
    if (this.tool === 'sklinear' || this.tool === 'skcircular') { const d = new Draft(s), ids = this.buildPattern(d); if (ids) { g.strokeStyle = C.brass; g.lineWidth = 1.6; for (const i of ids) { path(d.s, ent(d.s, i)!); g.stroke(); } } if (this.tool === 'skcircular') dot_(P(s, s.pts[this.opts.center] ? this.opts.center : ORIGIN), C.brass, 5.5); }
    if (this.tool === 'offset' && this.sel.length) { const e = ent(s, this.sel[0])!, q = this.to(...this.px), typed = this.input ? evalExpr(this.input.fields[0].value, 'length', this.h.unit(), this.h.vars()) : null, k = typed ?? closest(s, e, q).d; if (k > this.mm) { const d = new Draft(s); if (d.offset(e.id, k, q)) { const have = new Set(s.ents.map(e => e.id)); g.strokeStyle = C.brass; g.lineWidth = 2; for (const n of d.s.ents) if (!have.has(n.id)) { path(d.s, n); g.stroke(); } if (!this.input) this.note(g, `Distance ${fmtLen(k, this.h.unit())}`); } } }
    if (this.useEdge) { const p = this.useEdge.pts; g.beginPath(); for (let i = 0; i < p.length; i += 3) { const q = this.h.vp.project([p[i], p[i + 1], p[i + 2]]); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.strokeStyle = C.hover; g.lineWidth = 4; g.stroke(); }
    for (const k of this.clicks) dot_(k.at, C.brass, 4);
    if (this.cur) this.drawSnap(g, pr, this.cur);
    for (const c of s.cons) if (isDim(c)) this.drawDim(g, pr, s, c, sel.includes(c.id) ? C.brass : hover?.id === c.id ? C.hover : c.driven ? C.soft : C.ink);
    if (this.tool === 'dimension' && this.sel.length && !this.input) { const c = this.dimFor(this.sel, this.to(...this.px)); if (c) { const k: Con = { ...c, id: '' }; k.v = measure(s, k); this.drawDim(g, pr, s, k, C.brass); this.boxes.pop(); } }
    this.drawGlyphs(g, pr);
    if (this.down?.box) { const [a, b] = [this.down.at, this.px], t = b[0] < a[0]; g.fillStyle = t ? 'rgba(224,134,0,.1)' : C.blue + '1a'; g.strokeStyle = t ? C.brass : C.blue; g.lineWidth = 1; g.setLineDash(t ? [5, 4] : []); g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); g.setLineDash([]); }
  }
  private note(g: CanvasRenderingContext2D, t: string) { if (!t) return; g.font = '500 13px "Barlow Semi Condensed", sans-serif'; const w = g.measureText(t).width; let [x, y] = [this.px[0] + 18, this.px[1] + 24]; if (x + w + 20 > this.h.vp.w) x = this.px[0] - w - 30; g.fillStyle = C.tip; g.beginPath(); g.roundRect(x, y, w + 14, 22, 3); g.fill(); g.fillStyle = C.tipText; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(t, x + 7, y + 11.5); }
  private glyph(g: CanvasRenderingContext2D, k: string, x: number, y: number, z = 16) { const i = ICONS[k]; if (!i) return; g.save(); g.translate(x, y); g.scale(z / 24, z / 24); g.lineWidth = 2.4; g.strokeStyle = C.ink; if (i[0]) g.stroke(new Path2D(i[0])); g.strokeStyle = C.blue; if (i[1]) g.stroke(new Path2D(i[1])); g.fillStyle = C.blue; for (let j = 0; j < (i[2]?.length ?? 0); j += 2) { g.beginPath(); g.arc(i[2]![j], i[2]![j + 1], 2.6, 0, 7); g.fill(); } g.restore(); }
  private drawSnap(g: CanvasRenderingContext2D, pr: (p: V2) => V2, c: Snap) {
    const q = pr(c.at); g.setLineDash([3, 4]); g.lineWidth = 1; g.strokeStyle = C.soft; for (const [, w] of c.align ?? []) { const p = pr(P(this.s, w)); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); } g.setLineDash([]);
    g.beginPath(); g.arc(q[0], q[1], c.pt || c.mid || c.on ? 6 : 3, 0, 7); g.strokeStyle = C.brass; g.lineWidth = 1.8; g.stroke(); const l = c.label ?? c.align?.[0][0]; if (l) { g.fillStyle = C.card; g.strokeStyle = C.cardLine; g.lineWidth = 1; g.beginPath(); g.roundRect(q[0] + 10, q[1] - 30, 22, 22, 3); g.fill(); g.stroke(); this.glyph(g, l, q[0] + 13, q[1] - 27); }
  }
  private drawGlyphs(g: CanvasRenderingContext2D, pr: (p: V2) => V2) {
    const focus = new Set([...this.sel, ...(this.hover ? [this.hover.id] : [])]); if (!this.showCons && !focus.size) return; const used = new Map<string, number>();
    for (const c of this.s.cons) {
      if (isDim(c) || INTERNAL.includes(c.type) || (!this.showCons && !focus.has(c.id) && !c.refs.some(r => focus.has(r)) && !c.refs.some(r => ent(this.s, r)?.p.some(p => focus.has(p) && this.hover?.kind === 'pt')))) continue; if (c.type === 'coincident' && !focus.has(c.id) && !c.refs.some(r => focus.has(r))) continue;
      const spots = ['parallel', 'perpendicular', 'equal', 'tangent', 'concentric'].includes(c.type) ? c.refs : [c.refs[0]];
      for (const r of spots) { const e = ent(this.s, r); let p: V2; if (e) { const l = polyline(this.s, e); p = e.type === 'line' ? mid(l[0], l[1]) : l[Math.floor(l.length * .3)]; } else p = P(this.s, r); const q = pr(p), key = r, n = used.get(key) ?? 0; used.set(key, n + 1); const x = q[0] + 8 + n * 21, y = q[1] + 7, hot = this.sel.includes(c.id) || this.hover?.id === c.id; g.fillStyle = hot ? C.hot : C.card; g.strokeStyle = hot ? C.brass : C.cardLine; g.lineWidth = 1; g.beginPath(); g.roundRect(x, y, 19, 19, 3); g.fill(); g.stroke(); this.glyph(g, c.type, x + 2.5, y + 2.5, 14); this.boxes.push({ id: c.id, x, y, w: 19, h: 19 }); }
    }
  }
  private drawDim(g: CanvasRenderingContext2D, pr: (p: V2) => V2, s: SketchData, c: Con, col: string) {
    const v = c.driven || c.v === undefined ? measure(s, c) : c.v, at = c.at ?? this.labelAt(s, c), t = pr(at); let txt = c.type === 'angle' ? fmtAng(v) : c.type === 'rho' ? 'ρ ' + +v.toFixed(3) : fmtLen(v, this.h.unit(), true); if (c.type === 'radius') txt = 'R' + txt; if (c.type === 'diameter' || ((c.type === 'pl' || c.type === 'll') && c.k === 2)) txt = '⌀' + txt; if (c.driven) txt = `(${txt})`;
    g.font = '500 14px "Barlow Semi Condensed", sans-serif'; const w = g.measureText(txt).width + 8; g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1.1;
    const seg = (a: V2, b: V2) => { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }, arrow = (p: V2, d: V2) => { const u = norm(d), n = perp(u); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] - u[0] * 9 + n[0] * 3, p[1] - u[1] * 9 + n[1] * 3); g.lineTo(p[0] - u[0] * 9 - n[0] * 3, p[1] - u[1] * 9 - n[1] * 3); g.fill(); };
    const an = this.anchors(s, c);
    if (an) { const n = perp(an.u), foot = (p: V2) => add(p, mul(n, dot(sub(at, p), n))), a = pr(foot(an.A)), b = pr(foot(an.B)), A = pr(an.A), B = pr(an.B); const ext = (p: V2, q: V2) => { const l = dist(p, q); if (l < 6) return; const u = norm(sub(q, p)); seg(add(p, mul(u, 4)), add(q, mul(u, 4))); }; g.globalAlpha = .55; ext(A, a); ext(B, b); g.globalAlpha = 1; const L = dist(a, b), u = norm(sub(b, a)), k = dot(sub(t, a), u); seg(k < 0 ? t : a, k > L ? t : b); if (L > 30) { arrow(a, mul(u, -1)); arrow(b, u); } else { seg(a, add(a, mul(u, -16))); seg(b, add(b, mul(u, 16))); arrow(a, u); arrow(b, mul(u, -1)); } }
    else if (c.type === 'angle') { const [a, b] = c.refs.map(r => ent(s, r)!), A = P(s, a.p[0]), u = sub(P(s, a.p[1]), A), B = P(s, b.p[0]), w = sub(P(s, b.p[1]), B), x = cross(u, w); if (Math.abs(x) > 1e-9) { const X = add(A, mul(u, cross(sub(B, A), w) / x)), r = dist(X, at), t0 = ang(mul(u, c.k! & 1 ? -1 : 1)), t1 = ang(mul(w, c.k! & 2 ? -1 : 1)), d = wrap(t1 - t0), sw = d > Math.PI ? d - TAU : d; g.beginPath(); for (let i = 0; i <= 32; i++) { const q = pr(polar(X, r, t0 + sw * i / 32)); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.stroke(); const e = (z: number, y: number) => arrow(pr(polar(X, r, z)), sub(pr(polar(X, r, z)), pr(polar(X, r, y)))); e(t0, t0 + sw * .06); e(t0 + sw, t0 + sw * .94); g.globalAlpha = .55; for (const [l, z] of [[a, t0], [b, t0 + sw]] as const) { const m = Math.max(dist(P(s, l.p[0]), X), dist(P(s, l.p[1]), X)); if (r > m) seg(pr(polar(X, m, z)), pr(polar(X, r, z))); } g.globalAlpha = 1; } }
    else if (c.type === 'rho') { const e = ent(s, c.refs[0])!, q = pr(conicAt(e.p.map(i => P(s, i)), e.r!, .5)); g.globalAlpha = .55; if (dist(q, t) > 14) seg(q, t); g.globalAlpha = 1; }
    else { const e = ent(s, c.refs[0])!, o = P(s, e.p[0]), z = ang(sub(at, o)), r = e.r!, rim = pr(polar(o, r, z)), far = pr(polar(o, r, z + Math.PI)), out = dist(at, o) > r; if (c.type === 'diameter') { seg(far, out ? t : rim); arrow(far, sub(far, rim)); } else seg(pr(o), out ? t : rim); arrow(rim, sub(rim, pr(o))); }
    g.fillStyle = C.ground; g.fillRect(t[0] - w / 2, t[1] - 9, w, 18); g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, t[0], t[1] + .5); this.boxes.push({ id: c.id, x: t[0] - w / 2, y: t[1] - 10, w, h: 20 });
  }
}
const NAMES: Partial<Record<ConType, string>> = { dist: 'Length', hdist: 'Horizontal', vdist: 'Vertical', pl: 'Distance', ll: 'Distance', radius: 'Radius', diameter: 'Diameter', angle: 'Angle', rho: 'Rho' };
const SIDES = 'A polygon needs from 3 to 64 sides.';
const RHO = 'Use a rho from 0.05 to 0.95. 0.5 is a parabola.';
export { DIMS };
