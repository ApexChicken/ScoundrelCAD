/** 3D vectors and sketch planes. */
import type { Frame, V2, V3 } from './types';
export const v3 = {
  add: (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k], dot: (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a: V3) => Math.hypot(...a), unit: (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  dist: (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
};
export const STD: Record<string, Frame> = {
  top: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] },
  front: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] },
  right: { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] },
};
/** Sketch axes on a plane: x stays level, and the origin is the model origin dropped onto the plane. */
export function frameFor(p: V3, n: V3): Frame {
  n = v3.unit(n); const flat = Math.abs(n[2]) > 0.9999;
  const x: V3 = flat ? [1, 0, 0] : v3.unit(v3.cross([0, 0, 1], n));
  const clean = (v: V3): V3 => v.map(c => Math.abs(c) < 1e-12 ? 0 : c) as V3;
  return { o: clean(v3.mul(n, v3.dot(p, n))), x: clean(x), y: clean(v3.cross(n, x)), n: clean(n) };
}
export const toWorld = (f: Frame, p: V2): V3 => v3.add(f.o, v3.add(v3.mul(f.x, p[0]), v3.mul(f.y, p[1])));
