/** The view cube: 6 faces, 12 edges and 8 cut corners, each one click away from its view. */
import type { RefObject } from 'preact';
import type { V3 } from '../core/types';
import { v3 } from '../core/space';
import type { Viewport } from './viewport';

/** CUT is how wide the strips along the edges are; TIP is how much further each corner is cut, for a bigger target. */
const CUT = .32, TIP = .24, R = 31; interface Side { dir: V3; name: string; pts: V3[]; x?: V3; y?: V3 }
const word = (d: V3) => [d[2] > 0 ? 'top' : d[2] < 0 ? 'bottom' : '', d[1] < 0 ? 'front' : d[1] > 0 ? 'back' : '', d[0] > 0 ? 'right' : d[0] < 0 ? 'left' : ''].filter(Boolean).join(' ');
const RIGHT: Record<string, V3> = { front: [1, 0, 0], back: [-1, 0, 0], left: [0, -1, 0], right: [0, 1, 0], top: [1, 0, 0], bottom: [1, 0, 0] };
export const SIDES: Side[] = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => [x, y, z] as V3))).filter(d => d.some(Boolean)).map(dir => {
  // each corner of the cube is cut to six points: two on every face that meets there, and each strip gets one from either face
  const pts: V3[] = []; for (const k of [[-1, -1, -1], [1, -1, -1], [-1, 1, -1], [1, 1, -1], [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]]) if (dir.every((c, i) => !c || c === k[i])) for (const a of [0, 1, 2]) if (dir[a]) for (const b of [0, 1, 2]) if (b !== a && (dir[b] || dir.filter(Boolean).length !== 2)) pts.push(k.map((c, i) => i === a ? c : c * (1 - CUT - (i === b ? 0 : TIP))) as V3);
  const mid = v3.mul(pts.reduce((a, b) => v3.add(a, b)), 1 / pts.length), n = v3.unit(dir), u = v3.unit(v3.sub(pts[0], mid)), w = v3.cross(n, u), turn = (p: V3) => { const q = v3.sub(p, mid); return Math.atan2(v3.dot(q, w), v3.dot(q, u)); };
  const name = word(dir), x = RIGHT[name]; return { dir, name, pts: pts.sort((a, b) => turn(a) - turn(b)), ...(x && { x, y: v3.cross(n, x) }) };
}).sort((a, b) => a.dir.filter(Boolean).length - b.dir.filter(Boolean).length);

export function Cube({ el, vp }: { el: RefObject<SVGSVGElement | null>; vp: () => Viewport }) {
  return <svg class="cube" ref={el} width="112" height="112" viewBox="-56 -56 112 112" role="group" aria-label="View cube">{SIDES.map(s => {
    const go = () => vp().look(s.dir), label = s.name[0].toUpperCase() + s.name.slice(1);
    return <g key={s.name} data-f={s.name.replace(/ /g, '-')} role="button" aria-label={`View from ${s.name}`} tabIndex={s.x ? 0 : -1} onClick={go} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); go(); } }}><title>{label}</title><polygon />{s.x && <text text-anchor="middle" dominant-baseline="central">{label}</text>}</g>; })}</svg>;
}
/** Redraws the cube for the current camera. Only sides facing the viewer are shown; a convex shape needs no sorting. */
export function turnCube(el: SVGSVGElement | null, vp: Viewport) {
  if (!el) return; const r = vp.right.toArray() as V3, u = vp.up.toArray() as V3, b = vp.back.toArray() as V3, at = (p: V3) => [v3.dot(p, r) * R, -v3.dot(p, u) * R];
  SIDES.forEach((s, i) => {
    const g = el.children[i] as SVGGElement, n = v3.unit(s.dir), f = v3.dot(n, b); g.style.display = f > .03 ? '' : 'none'; if (f <= .03) return;
    g.firstElementChild!.nextElementSibling!.setAttribute('points', s.pts.map(p => at(p).map(c => c.toFixed(2)).join()).join(' ')); const lit = Math.max(0, -.35 * v3.dot(n, r) + .55 * v3.dot(n, u) + .75 * f); g.style.setProperty('--l', (78 + 20 * Math.min(1, lit)).toFixed(1) + '%');
    if (s.x) { const X = at(s.x), Y = at(s.y!), o = at(n); g.lastElementChild!.setAttribute('transform', `matrix(${[X[0], X[1], -Y[0], -Y[1]].map(c => (c / R).toFixed(4)).join()},${o[0].toFixed(2)},${o[1].toFixed(2)})`); }
  });
}
