/** Reads parts from a file made by another program, whichever kind it is. */
import { isStep } from './share';
import { keepText, MOST, read3mf, readObj, readStl, toParts } from './mesh';
import type { Unit } from './types';
export const KINDS = { step: { name: 'STEP', ext: ['step', 'stp', 'p21'] }, '3mf': { name: '3MF', ext: ['3mf'] }, obj: { name: 'OBJ', ext: ['obj'] }, stl: { name: 'STL', ext: ['stl'] } } as const;
export type Kind = keyof typeof KINDS;
export const ALL = Object.values(KINDS).flatMap(k => k.ext.map(e => '.' + e)).join();
export interface Incoming { title: string; /** what the project keeps */ text: string; /** set when the file doesn't say which unit it uses */ unit?: Unit; /** something to tell the person */ note?: string }
export const kindOf = (name: string): Kind | undefined => { const e = /\.(\w+)$/.exec(name)?.[1].toLowerCase(); return (Object.keys(KINDS) as Kind[]).find(k => (KINDS[k].ext as readonly string[]).includes(e ?? '')); };
export async function incoming(name: string, b: Uint8Array): Promise<Incoming> {
  if (b.length > 4e7) throw new Error('That file is over 40 MB, which is more than this app takes.');
  const kind = kindOf(name) ?? 'step', title = name.replace(/\.\w+$/, '') || 'Imported part', text = () => new TextDecoder().decode(b);
  if (kind === 'step') { const t = text(); if (!isStep(t)) throw new Error("That isn't a STEP file."); return { title, text: t }; }
  const raw = kind === '3mf' ? await read3mf(b) : kind === 'stl' ? readStl(b) : readObj(text()), n = raw.reduce((s, r) => s + r.idx.length / 3, 0); if (!n) throw new Error(`There are no shapes in this ${KINDS[kind].name} file.`);
  if (n > MOST) throw new Error(`This mesh has ${n.toLocaleString('en')} triangles, and the most this app takes is ${MOST.toLocaleString('en')}. Simplify it in a mesh program first, or use a STEP file if there is one.`);
  const { parts, open } = toParts(raw); if (!parts.length) throw new Error('This mesh has gaps, so it does not enclose a solid. Repair it in a mesh program first.'); if (parts.length > 500) throw new Error(`This file has ${parts.length} parts, and the most this app takes is 500.`);
  return { title, text: keepText(parts), ...(kind !== '3mf' && { unit: 'mm' as Unit }), ...(open && { note: `${open === 1 ? 'One piece was' : `${open} pieces were`} left out because of gaps, so ${open === 1 ? 'it does' : 'they do'} not enclose a solid.` }) };
}
