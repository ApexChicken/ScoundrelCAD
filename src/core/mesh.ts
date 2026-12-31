/** Triangle meshes: reading OBJ, 3MF and STL, checking that a shape is closed, and writing OBJ and 3MF. No page code.
 *  A mesh is kept in a project as OBJ text of our own: one "o" per part, one "g" per closed skin, the outside first and hollows after it. */
import { ShapeUtils, Vector2 } from 'three';
import type { V3 } from './types';
export interface Skin { pos: number[]; idx: number[] }
export interface Part { name: string; skins: Skin[] }
interface Raw extends Skin { name: string }
const HEAD = '# closed mesh';
export const isMesh = (t: unknown): t is string => typeof t === 'string' && t.startsWith(HEAD);
/** Above this the solid tools get too slow to use. */
export const MOST = 20000;
const no = (m: string): never => { throw new Error(m); };

// ---------- reading ----------
/** Splits a polygon into triangles, also when it is not convex. */
function split(poly: number[], pos: number[], out: number[]) {
  if (poly.length < 3) return; if (poly.length === 3) { out.push(...poly); return; } const P = poly.map(i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]), n = [0, 0, 0]; P.forEach((a, i) => { const b = P[(i + 1) % P.length]; for (let k = 0; k < 3; k++) { const u = (k + 1) % 3, w = (k + 2) % 3; n[k] += (a[u] - b[u]) * (a[w] + b[w]); } });
  const k = [0, 1, 2].reduce((a, b) => Math.abs(n[b]) > Math.abs(n[a]) ? b : a), u = (k + 1) % 3, w = (k + 2) % 3, flip = n[k] < 0; const t = ShapeUtils.triangulateShape(P.map(p => new Vector2(flip ? p[w] : p[u], flip ? p[u] : p[w])), []); for (const f of t) out.push(...f.map(i => poly[i]));
}
export function readObj(text: string): Raw[] {
  const pos: number[] = [], out: Raw[] = []; let cur: Raw | null = null, name = '', objects = false; const start = () => { cur = { name, pos, idx: [] }; out.push(cur); };
  for (const line of text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const p = line.trim().split(/\s+/), t = p[0]; if (t === 'v') { const v = [+p[1], +p[2], +p[3]]; if (!v.every(Number.isFinite)) no('This OBJ file is damaged.'); pos.push(...v); }
    else if (t === 'o' || (t === 'g' && !objects)) { if (t === 'o') objects = true; name = p.slice(1).join(' '); cur = null; }
    else if (t === 'f') { const n = pos.length / 3, poly = p.slice(1).map(s => { const i = parseInt(s); return i < 0 ? n + i : i - 1; }); if (poly.some(i => !(i >= 0 && i < n))) no('This OBJ file is damaged.'); if (!cur) start(); split(poly, pos, cur!.idx); }
  } return out;
}
export function readStl(b: Uint8Array): Raw[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length >= 84 ? dv.getUint32(80, true) : 0, pos: number[] = [];
  if (b.length >= 84 && 84 + n * 50 === b.length) for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) pos.push(dv.getFloat32(84 + i * 50 + 12 + k * 4, true));
  else for (const m of new TextDecoder().decode(b).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) pos.push(+m[1], +m[2], +m[3]);
  if (!pos.length || pos.length % 9 || !pos.every(Number.isFinite)) no("This file can't be read as STL. It may be damaged."); return [{ name: '', pos, idx: Array.from({ length: pos.length / 3 }, (_, i) => i) }];
}
/** The files in a zip, unpacked when asked for. */
export function unzip(b: Uint8Array): Map<string, () => Promise<string>> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map<string, () => Promise<string>>(), bad = () => no("This file can't be read as 3MF. It may be damaged."); let e = b.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) return bad();
  let at = dv.getUint32(e + 16, true); try { for (let i = dv.getUint16(e + 10, true); i > 0; i--) {
    if (dv.getUint32(at, true) !== 0x02014b50) bad(); const how = dv.getUint16(at + 10, true), size = dv.getUint32(at + 20, true), full = dv.getUint32(at + 24, true), nl = dv.getUint16(at + 28, true), lo = dv.getUint32(at + 42, true), name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nl)); at += 46 + nl + dv.getUint16(at + 30, true) + dv.getUint16(at + 32, true);
    out.set('/' + name.replace(/^\//, '').toLowerCase(), async () => { const s = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), raw = b.slice(s, s + size); if (full > 3e8) no('This file is too big to open.'); if (how === 0) return new TextDecoder().decode(raw); if (how !== 8) return bad(); return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); });
  } } catch { bad(); } return out;
}
const attrs = (s: string) => Object.fromEntries([...s.matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(m => [m[1], m[2] ?? m[3]])), plain = (s = '') => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&amp;/g, '&');
const UNITS: Record<string, number> = { micron: .001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
type Mat = number[]; const ONE: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], mat = (s?: string): Mat => { const m = s?.trim().split(/\s+/).map(Number); return m?.length === 12 && m.every(Number.isFinite) ? m : ONE; };
/** p goes through a first and b after it, with points as rows as 3MF has them. */
const times = (a: Mat, b: Mat): Mat => [0, 1, 2, 3].flatMap(r => [0, 1, 2].map(c => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c] + (r === 3 ? b[9 + c] : 0)));
/** Sizes come out in mm. */
export async function read3mf(b: Uint8Array): Promise<Raw[]> {
  const zip = unzip(b), rels = await zip.get('/_rels/.rels')?.(), main = ([...(rels ?? '').matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)].map(m => attrs(m[0])).find(a => /3dmodel$/.test(a.Type ?? ''))?.Target ?? '/3D/3dmodel.model').replace(/^\/?/, '/').toLowerCase();
  type Obj = { name: string; pos: number[]; idx: number[]; parts: { file: string; id: string; m: Mat }[]; skip: boolean }; const files = new Map<string, { k: number; objects: Map<string, Obj>; items: { file: string; id: string; m: Mat; hide: boolean }[] }>();
  const load = async (f: string) => {
    const had = files.get(f); if (had) return had; const get = zip.get(f); if (!get) return no("This 3MF file has no 3D model in it."); const x = (await get()).replace(/<!--[\s\S]*?-->/g, ''), head = attrs(/<(?:\w+:)?model\b[^>]*>/.exec(x)?.[0] ?? ''), here = { k: UNITS[head.unit ?? 'millimeter'] ?? 1, objects: new Map<string, Obj>(), items: [] as { file: string; id: string; m: Mat; hide: boolean }[] }; files.set(f, here);
    const link = (s: string) => { const a = attrs(s), p = Object.keys(a).find(k => /:path$/.test(k)); return { file: p ? a[p].replace(/^\/?/, '/').toLowerCase() : f, id: a.objectid, m: mat(a.transform), hide: a.printable === '0' }; };
    for (const m of x.matchAll(/<(?:\w+:)?object\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?object>/g)) { const a = attrs(m[1]), o: Obj = { name: plain(a.name), pos: [], idx: [], parts: [], skip: !['model', 'solidsupport', undefined].includes(a.type) || a.type === 'solidsupport' }; for (const v of m[2].matchAll(/<(?:\w+:)?vertex\b([^>]*)>/g)) { const q = attrs(v[1]); o.pos.push(+q.x, +q.y, +q.z); } for (const t of m[2].matchAll(/<(?:\w+:)?triangle\b([^>]*)>/g)) { const q = attrs(t[1]); o.idx.push(+q.v1, +q.v2, +q.v3); } for (const c of m[2].matchAll(/<(?:\w+:)?component\b[^>]*>/g)) o.parts.push(link(c[0])); if (!o.pos.every(Number.isFinite) || o.idx.some(i => !(i >= 0 && i * 3 < o.pos.length))) no('This 3MF file is damaged.'); here.objects.set(a.id, o); }
    for (const i of x.matchAll(/<(?:\w+:)?item\b[^>]*>/g)) here.items.push(link(i[0])); return here;
  };
  const out: Raw[] = [], root = await load(main); const put = async (file: string, id: string, m: Mat, name: string, depth: number) => {
    if (depth > 12) no('This 3MF file is damaged.'); if (file !== main && !files.has(file)) await load(file); const o = files.get(file)?.objects.get(id); if (!o || o.skip) return; const n = o.name || name;
    if (o.idx.length) { const pos: number[] = [], k = root.k; for (let i = 0; i < o.pos.length; i += 3) { const [x, y, z] = [o.pos[i], o.pos[i + 1], o.pos[i + 2]]; for (let c = 0; c < 3; c++) pos.push((x * m[c] + y * m[3 + c] + z * m[6 + c] + m[9 + c]) * k); } const back = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]) < 0, idx = back ? o.idx.map((_, i) => o.idx[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i]) : o.idx; out.push({ name: n, pos, idx }); }
    for (const c of o.parts) await put(c.file, c.id, times(c.m, m), n, depth + 1);
  };
  for (const i of root.items) await put(i.file, i.id, i.m, '', 0); if (!root.items.length) for (const id of root.objects.keys()) await put(main, id, ONE, '', 0); return out;
}

// ---------- tidying ----------
/** Joins corners at the same place, so neighbours share them. */
function weld(r: Skin, tol: number): Skin {
  const at = new Map<string, number>(), pos: number[] = [], to = new Map<number, number>(), idx: number[] = []; const id = (i: number) => { let n = to.get(i); if (n !== undefined) return n; const p = [r.pos[i * 3], r.pos[i * 3 + 1], r.pos[i * 3 + 2]], q = p.map(c => Math.round(c / tol)); search: for (const a of [0, -1, 1]) for (const b of [0, -1, 1]) for (const c of [0, -1, 1]) { const h = at.get(`${q[0] + a},${q[1] + b},${q[2] + c}`); if (h !== undefined && Math.hypot(pos[h * 3] - p[0], pos[h * 3 + 1] - p[1], pos[h * 3 + 2] - p[2]) <= tol) { n = h; break search; } } if (n === undefined) { n = pos.length / 3; pos.push(...p); at.set(q.join(), n); } to.set(i, n); return n; };
  for (let i = 0; i < r.idx.length; i += 3) { const [a, b, c] = [id(r.idx[i]), id(r.idx[i + 1]), id(r.idx[i + 2])]; if (a !== b && b !== c && c !== a) idx.push(a, b, c); } return { pos, idx };
}
export const volume = (s: Skin) => { let v = 0; for (let i = 0; i < s.idx.length; i += 3) { const [a, b, c] = [0, 1, 2].map(k => s.pos.slice(s.idx[i + k] * 3, s.idx[i + k] * 3 + 3)); v += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } return v / 6; };
const turned = (s: Skin): Skin => ({ pos: s.pos, idx: s.idx.map((_, i) => s.idx[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i]) });
/** Separate skins of a welded mesh, each facing one way all over. null where a skin has a gap. */
function skins(s: Skin): (Skin | null)[] {
  const n = s.idx.length / 3, edges = new Map<number, number[]>(), P = s.pos.length / 3; for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const a = s.idx[t * 3 + k], b = s.idx[t * 3 + (k + 1) % 3], key = Math.min(a, b) * P + Math.max(a, b), l = edges.get(key); l ? l.push(t * 2 + +(a < b)) : edges.set(key, [t * 2 + +(a < b)]); }
  const seen = new Int8Array(n), out: (Skin | null)[] = []; // 1 as it is, -1 turned over
  for (let t0 = 0; t0 < n; t0++) if (!seen[t0]) {
    seen[t0] = 1; const list = [t0]; let ok = true; for (let i = 0; i < list.length; i++) { const t = list[i]; for (let k = 0; k < 3; k++) { const a = s.idx[t * 3 + k], b = s.idx[t * 3 + (k + 1) % 3], l = edges.get(Math.min(a, b) * P + Math.max(a, b))!; if (l.length !== 2) { ok = false; if (l.length === 1) continue; } for (const e of l) { const u = e >> 1; if (u === t || l.length !== 2) continue; const want = ((e & 1) === +(a < b) ? -1 : 1) * seen[t]; if (!seen[u]) { seen[u] = want; list.push(u); } else if (seen[u] !== want) ok = false; } } }
    if (!ok) { out.push(null); continue; } const map = new Map<number, number>(), pos: number[] = [], idx: number[] = []; for (const t of list) { const v = [0, 1, 2].map(k => { const i = s.idx[t * 3 + k]; let m = map.get(i); if (m === undefined) { m = pos.length / 3; map.set(i, m); pos.push(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]); } return m; }); idx.push(v[0], ...(seen[t] < 0 ? [v[2], v[1]] : [v[1], v[2]])); } out.push({ pos, idx });
  } return out;
}
const boxOf = (s: Skin) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; s.pos.forEach((c, i) => { lo[i % 3] = Math.min(lo[i % 3], c); hi[i % 3] = Math.max(hi[i % 3], c); }); return { lo, hi }; };
/** Whether a point is inside a closed skin, by counting crossings along a slanted line. */
function inside(p: V3, s: Skin) { const d = [.57123, .33271, .75019]; let n = 0; for (let i = 0; i < s.idx.length; i += 3) { const [a, b, c] = [0, 1, 2].map(k => { const j = s.idx[i + k] * 3; return [s.pos[j], s.pos[j + 1], s.pos[j + 2]]; }), e = b.map((x, k) => x - a[k]), f = c.map((x, k) => x - a[k]), h = [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]], det = e[0] * h[0] + e[1] * h[1] + e[2] * h[2]; if (Math.abs(det) < 1e-14) continue; const q = p.map((x, k) => x - a[k]), u = (q[0] * h[0] + q[1] * h[1] + q[2] * h[2]) / det; if (u < 0 || u > 1) continue; const r = [q[1] * e[2] - q[2] * e[1], q[2] * e[0] - q[0] * e[2], q[0] * e[1] - q[1] * e[0]], v = (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / det; if (v < 0 || u + v > 1) continue; if ((f[0] * r[0] + f[1] * r[1] + f[2] * r[2]) / det > 0) n++; } return n % 2 === 1; }
/** Turns what a file holds into closed parts. open counts the pieces with gaps, which are left out. */
export function toParts(raw: Raw[]): { parts: Part[]; open: number; triangles: number } {
  const parts: Part[] = []; let open = 0, triangles = 0;
  for (const r of raw) {
    let lo = Infinity, hi = -Infinity; for (const i of r.idx) for (let k = 0; k < 3; k++) { const c = r.pos[i * 3 + k]; if (c < lo) lo = c; if (c > hi) hi = c; } if (!(hi > lo)) continue;
    const found = skins(weld(r, (hi - lo) * 1e-6)), good = found.flatMap(s => { if (!s) { open++; return []; } const v = volume(s); return Math.abs(v) < (hi - lo) ** 3 * 1e-12 ? [] : [{ s, v, b: boxOf(s) }]; }).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    // a skin inside another, turned inward, is a hollow; all others are parts
    const own: { s: Skin; b: ReturnType<typeof boxOf>; part: Part }[] = []; for (const g of good) { const host = g.v < 0 ? own.filter(o => o.b.lo.every((c, k) => c <= g.b.lo[k]) && o.b.hi.every((c, k) => c >= g.b.hi[k]) && inside(g.s.pos.slice(0, 3) as V3, o.s)).at(-1) : undefined; if (host) host.part.skins.push(g.s); else { const s = g.v < 0 ? turned(g.s) : g.s, part = { name: r.name, skins: [s] }; own.push({ s, b: g.b, part }); parts.push(part); } } for (const g of good) triangles += g.s.idx.length / 3;
  } return { parts, open, triangles };
}
const num = (n: number) => String(+n.toPrecision(9));
/** The text a project keeps. */
export function keepText(parts: Part[]): string { const out = [HEAD]; let base = 1; for (const p of parts) { out.push('o ' + p.name.replace(/\s+/g, ' ').trim()); p.skins.forEach((s, i) => { out.push('g ' + i); for (let k = 0; k < s.pos.length; k += 3) out.push(`v ${num(s.pos[k])} ${num(s.pos[k + 1])} ${num(s.pos[k + 2])}`); for (let k = 0; k < s.idx.length; k += 3) out.push(`f ${s.idx[k] + base} ${s.idx[k + 1] + base} ${s.idx[k + 2] + base}`); base += s.pos.length / 3; }); } return out.join('\n') + '\n'; }
export function fromKept(text: string): Part[] { const parts: Part[] = []; let base = 1, s: Skin | null = null; for (const line of text.split('\n')) { const p = line.split(' '); if (p[0] === 'o') parts.push({ name: line.slice(2), skins: [] }); else if (p[0] === 'g') { if (s) base += s.pos.length / 3; s = { pos: [], idx: [] }; parts.at(-1)?.skins.push(s); } else if (p[0] === 'v') s?.pos.push(+p[1], +p[2], +p[3]); else if (p[0] === 'f') s?.idx.push(+p[1] - base, +p[2] - base, +p[3] - base); } return parts; }

// ---------- writing ----------
export interface Shown { name: string; color?: string; pos: ArrayLike<number>; idx: ArrayLike<number> }
const joined = (m: Shown): Skin => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < m.pos.length; i++) { lo = Math.min(lo, m.pos[i]); hi = Math.max(hi, m.pos[i]); } return weld({ pos: Array.from(m.pos), idx: Array.from(m.idx) }, Math.max(1e-5, (hi - lo) * 1e-6)); };
export function writeObj(l: Shown[], app: string): string { const out = [`# Made with ${app}. Sizes are in millimetres.`]; let base = 1; for (const m of l) { const s = joined(m); out.push(`o ${m.name.replace(/\s+/g, '_')}`); for (let k = 0; k < s.pos.length; k += 3) out.push(`v ${num(s.pos[k])} ${num(s.pos[k + 1])} ${num(s.pos[k + 2])}`); for (let k = 0; k < s.idx.length; k += 3) out.push(`f ${s.idx[k] + base} ${s.idx[k + 1] + base} ${s.idx[k + 2] + base}`); base += s.pos.length / 3; } return out.join('\n') + '\n'; }
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export async function write3mf(l: Shown[], app: string): Promise<Uint8Array> {
  const colors = [...new Set(l.flatMap(m => m.color ?? []))], objects = l.map((m, i) => { const s = joined(m), v: string[] = [], t: string[] = []; for (let k = 0; k < s.pos.length; k += 3) v.push(`<vertex x="${num(s.pos[k])}" y="${num(s.pos[k + 1])}" z="${num(s.pos[k + 2])}"/>`); for (let k = 0; k < s.idx.length; k += 3) t.push(`<triangle v1="${s.idx[k]}" v2="${s.idx[k + 1]}" v3="${s.idx[k + 2]}"/>`); return `<object id="${i + 2}" type="model" name="${xml(m.name)}"${m.color ? ` pid="1" pindex="${colors.indexOf(m.color)}"` : ''}><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object>`; });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">${xml(app)}</metadata><resources>${colors.length ? `<basematerials id="1">${colors.map((c, i) => `<base name="Colour ${i + 1}" displaycolor="${c.toUpperCase()}"/>`).join('')}</basematerials>` : ''}${objects.join('')}</resources><build>${l.map((_, i) => `<item objectid="${i + 2}"/>`).join('')}</build></model>`;
  return zipped([['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'], ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'], ['3D/3dmodel.model', model]]);
}
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), crc = (b: Uint8Array) => { let c = ~0; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
async function zipped(files: [string, string][]): Promise<Uint8Array> {
  const out: Uint8Array[] = [], dir: Uint8Array[] = []; let at = 0; const rec = (size: number, f: (d: DataView) => void) => { const b = new Uint8Array(size); f(new DataView(b.buffer)); return b; };
  for (const [n, text] of files) { const name = new TextEncoder().encode(n), raw = new TextEncoder().encode(text), z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()), c = crc(raw), common = (d: DataView, o: number) => { d.setUint16(o, 20, true); d.setUint16(o + 2, 0, true); d.setUint16(o + 4, 8, true); d.setUint16(o + 8, 0x21, true); d.setUint32(o + 10, c, true); d.setUint32(o + 14, z.length, true); d.setUint32(o + 18, raw.length, true); d.setUint16(o + 22, name.length, true); };
    const h = rec(30, d => { d.setUint32(0, 0x04034b50, true); common(d, 4); }); dir.push(rec(46, d => { d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); common(d, 6); d.setUint32(42, at, true); }), name); out.push(h, name, z); at += 30 + name.length + z.length; }
  const size = dir.reduce((s, b) => s + b.length, 0), end = rec(22, d => { d.setUint32(0, 0x06054b50, true); d.setUint16(8, files.length, true); d.setUint16(10, files.length, true); d.setUint32(12, size, true); d.setUint32(16, at, true); }); const all = [...out, ...dir, end], b = new Uint8Array(at + size + 22); let o = 0; for (const x of all) { b.set(x, o); o += x.length; } return b;
}
