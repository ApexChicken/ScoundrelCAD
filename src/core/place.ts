/** Placing parts in an assembly: a turn, kept as a quaternion [x, y, z, w], then a move. */
import { v3 } from './space';
import type { BodyMesh, V3 } from './types';
export type Q = [number, number, number, number];
export interface Place { at: V3; turn: Q }
export const NO_TURN: Q = [0, 0, 0, 1];
export const qmul = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qunit = (q: Q): Q => { const l = Math.hypot(...q) || 1; return q.map(c => Math.abs(c / l) < 1e-12 ? 0 : c / l) as Q; };
export const qaxis = (d: V3, a: number): Q => { const u = v3.unit(d), s = Math.sin(a / 2); return [u[0] * s, u[1] * s, u[2] * s, Math.cos(a / 2)]; };
export const qrot = (q: Q, p: V3): V3 => { const u: V3 = [q[0], q[1], q[2]], t = v3.mul(v3.cross(u, p), 2); return v3.add(v3.add(p, v3.mul(t, q[3])), v3.cross(u, t)); };
/** Turns about X, then Y, then Z, all fixed in space, in radians. */
export const fromAngles = ([x, y, z]: V3): Q => qunit(qmul(qaxis([0, 0, 1], z), qmul(qaxis([0, 1, 0], y), qaxis([1, 0, 0], x))));
export function toAngles(q: Q): V3 {
  const [x, y, z] = [qrot(q, [1, 0, 0]), qrot(q, [0, 1, 0]), qrot(q, [0, 0, 1])], s = -x[2]; if (Math.abs(s) > 1 - 1e-9) return [Math.atan2(-z[1], y[1]), Math.sign(s) * Math.PI / 2, 0]; return [Math.atan2(y[2], z[2]), Math.asin(s), Math.atan2(x[1], x[0])];
}
const tidy = (p: V3): V3 => p.map(c => Math.abs(c) < 1e-10 ? 0 : c) as V3;
export const put = (p: Place, a: V3): V3 => v3.add(qrot(p.turn, a), p.at);
/** Moves something already placed: a turn about a point, then a shift. */
export const nudged = <T extends Place>(p: T, about: V3, turn: Q, by: V3): T => ({ ...p, turn: qunit(qmul(turn, p.turn)), at: tidy(v3.add(v3.add(qrot(turn, v3.sub(p.at, about)), about), by)) });
/** A copy of a mesh where the part has been placed. */
export function placed(b: BodyMesh, p: Place, id: string, name: string): BodyMesh {
  const still = p.turn[3] === 1 && p.at.every(c => !c); if (still) return { ...b, id, name }; const X = qrot(p.turn, [1, 0, 0]), Y = qrot(p.turn, [0, 1, 0]), Z = qrot(p.turn, [0, 0, 1]);
  const many = (a: Float32Array, o: V3) => { const r = new Float32Array(a.length); for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) r[i + k] = a[i] * X[k] + a[i + 1] * Y[k] + a[i + 2] * Z[k] + o[k]; return r; }, P = (a: V3) => put(p, a), D = (a: V3) => qrot(p.turn, a);
  return { ...b, id, name, pos: many(b.pos, p.at), nor: many(b.nor, [0, 0, 0]), faces: b.faces.map(f => ({ ...f, at: P(f.at), ...(f.frame && { frame: { o: P(f.frame.o), x: D(f.frame.x), y: D(f.frame.y), n: D(f.frame.n) } }), ...(f.axis && { axis: { ...f.axis, o: P(f.axis.o), d: D(f.axis.d) } }) })),
    edges: b.edges.map(e => ({ ...e, at: P(e.at), a: P(e.a), b: P(e.b), pts: many(e.pts, p.at), ...(e.c && { c: P(e.c) }), ...(e.n && { n: D(e.n) }) })), verts: b.verts.map(v => ({ ...v, at: P(v.at) })) };
}
/** The box around some meshes. */
export function boxOf(bodies: BodyMesh[]): { lo: V3; hi: V3 } | null {
  if (!bodies.length) return null; const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity]; for (const b of bodies) for (let i = 0; i < b.pos.length; i += 3) for (let k = 0; k < 3; k++) { const c = b.pos[i + k]; if (c < lo[k]) lo[k] = c; if (c > hi[k]) hi[k] = c; } return { lo, hi };
}
