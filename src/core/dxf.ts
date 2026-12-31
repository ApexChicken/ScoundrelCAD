import type { SketchData } from './types';
import { P, arcSpan, polyline } from './geom';
/** Writes a sketch as DXF (R12) in millimetres, for laser and CNC software. Construction curves are left out. */
export function toDxf(s: SketchData): string {
  const o: (string | number)[] = [0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES']; const d = (r: number) => r * 180 / Math.PI;
  for (const e of s.ents) {
    if (e.cons) continue; const p = P(s, e.p[0]);
    if (e.type === 'point') o.push(0, 'POINT', 8, 0, 10, p[0], 20, p[1]);
    else if (e.type === 'circle') o.push(0, 'CIRCLE', 8, 0, 10, p[0], 20, p[1], 40, e.r!);
    else if (e.type === 'arc') { const [a, w] = arcSpan(s, e); o.push(0, 'ARC', 8, 0, 10, p[0], 20, p[1], 40, e.r!, 50, d(a), 51, d(a + w)); }
    else { const l = polyline(s, e, .01); if (l.length === 2) o.push(0, 'LINE', 8, 0, 10, l[0][0], 20, l[0][1], 11, l[1][0], 21, l[1][1]); else { o.push(0, 'POLYLINE', 8, 0, 66, 1, 70, 0); for (const q of l) o.push(0, 'VERTEX', 8, 0, 10, q[0], 20, q[1]); o.push(0, 'SEQEND'); } }
  }
  o.push(0, 'ENDSEC', 0, 'EOF'); return o.join('\r\n') + '\r\n';
}
