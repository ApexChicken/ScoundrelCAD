/** Packs a whole project into text short enough for a link, and reads it back. Nothing here talks to a network. */
import { PER } from './units';
import { isFormat, NAME } from './brand';
import { isMesh } from './mesh';
import { featureLists, mapFeatures } from './tabs';
import type { Doc, Feature } from './types';
const LIMIT = 20e6;
async function pipe(b: Uint8Array, s: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const w = s.writable.getWriter(); w.write(b as BufferSource).catch(() => {}); w.close().catch(() => {}); const r = s.readable.getReader(), out: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > LIMIT) { r.cancel().catch(() => {}); throw new Error('This project is too big to open.'); } out.push(value); }
  const all = new Uint8Array(n); let i = 0; for (const o of out) { all.set(o, i); i += o.length; } return all;
}
export const isPicture = (v: unknown): v is string => typeof v === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(v);
/** The first words of every STEP file. */
export const isStep = (v: unknown): v is string => typeof v === 'string' && /^\s*ISO-10303-21\s*;/.test(v.slice(0, 200));
/** The project without its pictures, which are far too long for a link and mean nothing to the geometry. */
export const bare = (d: Doc): Doc => { const has = (f: Feature) => f.type === 'sketch' && !!f.images; if (!d.images && !featureLists(d).some(l => l.features.some(has))) return d; const { images: _, ...r } = d; return mapFeatures(r, l => l.some(has) ? l.map(f => { if (f.type !== 'sketch' || !f.images) return f; const { images: _, ...g } = f; return g; }) : l); };
/** The project with only the pictures and imported files its features still use. */
export const trimmed = (d: Doc): Doc => {
  if (!d.images && !d.files) return d; const used = new Set(featureLists(d).flatMap(l => l.features).flatMap(f => f.type === 'sketch' ? (f.images ?? []).map(i => i.src) : f.type === 'import' ? [f.file] : [])); let out = d;
  for (const k of ['images', 'files'] as const) { const ids = Object.keys(d[k] ?? {}); if (!ids.every(i => used.has(i))) out = { ...out, [k]: Object.fromEntries(ids.filter(i => used.has(i)).map(i => [i, d[k]![i]])) }; } return out;
};
/** Checks that something read from outside is a project this version can open. */
export function checkDoc(d: any): Doc {
  const no = () => { throw new Error(`That isn't a ${NAME} project.`); }, features = (l: any) => { if (!Array.isArray(l) || l.some((f: any) => !f || typeof f.id !== 'string' || typeof f.type !== 'string')) no(); };
  if (!d || typeof d !== 'object' || !isFormat(d.format) || typeof d.name !== 'string' || !Object.hasOwn(PER, d.unit)) no(); features(d.features);
  if (d.version > 3) throw new Error(`This project was made by a newer version of ${NAME}.`);
  if (d.tabs !== undefined) {
    if (!Array.isArray(d.tabs) || !d.tabs.length || new Set(d.tabs.map((t: any) => t?.id)).size !== d.tabs.length || !d.tabs.some((t: any) => t?.id === d.tab)) no(); const nums = (a: any, n: number) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
    for (const t of d.tabs) { if (typeof t.id !== 'string' || typeof t.name !== 'string' || (t.type !== 'part' && t.type !== 'assembly')) no(); if (t.type === 'part') { if (t.id !== d.tab || t.features) features(t.features); } else if (!Array.isArray(t.items) || t.items.some((i: any) => !i || typeof i.id !== 'string' || typeof i.tab !== 'string' || typeof i.part !== 'string' || !nums(i.at, 3) || !nums(i.turn, 4) || !i.turn.some(Boolean))) no(); }
  } else delete d.tab;
  if (d.files) d.files = Object.fromEntries(Object.entries(d.files).filter(([, v]) => isStep(v) || isMesh(v))); // imported files must look like STEP or a mesh of ours
  // pictures must be pictures: anything else in their place is dropped
  if (d.images) d.images = Object.fromEntries(Object.entries(d.images).filter(([, v]) => isPicture(v))); for (const f of [d.features, ...(d.tabs ?? []).map((t: any) => t.features ?? [])].flat()) if (f.images) f.images = Array.isArray(f.images) ? f.images.filter((i: any) => i && typeof i.src === 'string' && Array.isArray(i.at) && [...i.at, i.w, i.h].every(Number.isFinite) && i.at.length === 2 && i.w > 0 && i.h > 0) : undefined;
  return d;
}
export async function pack(doc: Doc): Promise<string> { const { id: _, ...d } = bare(doc), b = await pipe(new TextEncoder().encode(JSON.stringify(d)), new CompressionStream('deflate-raw')); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
export async function unpack(text: string): Promise<Doc> {
  let d: any; try { const b = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); d = JSON.parse(new TextDecoder().decode(await pipe(b, new DecompressionStream('deflate-raw')))); } catch { throw new Error('This link is incomplete or damaged. Ask for it again.'); }
  return checkDoc({ ...d, id: 'shared' });
}
