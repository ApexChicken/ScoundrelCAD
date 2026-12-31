/** Named variables: working them out, and pushing new values into sketches. */
import type { Doc, Feature, SketchData, Variable } from './types';
import { evalExpr, hashNames, PER, pinUnits, VAR_NAME, whyBad, type Vars } from './units';
import { solve } from './solver';
import { featureLists, mapFeatures } from './tabs';

export const usesIn = (s: string) => [...s.matchAll(/#([\p{L}_][\p{L}\p{N}_]*)/gu)].map(m => m[1]);
/** Works out every variable, in whatever order they depend on each other. */
export function evalVars(doc: Pick<Doc, 'variables' | 'unit'>): { vars: Vars; errors: Record<string, string> } {
  const list = doc.variables ?? [], vars: Vars = {}, errors: Record<string, string> = {}, by = new Map<string, Variable>(); const busy = new Set<string>(), done = new Set<string>();
  for (const v of list) { if (!VAR_NAME.test(v.name)) errors[v.id] = v.name ? 'Use letters, numbers and _ only, starting with a letter.' : 'Give this variable a name.'; else if (by.has(v.name)) errors[v.id] = `Another variable is already called #${v.name}.`; else by.set(v.name, v); }
  const names = Object.fromEntries(by); const go = (v: Variable) => {
    if (done.has(v.id) || errors[v.id]) return; busy.add(v.id);
    for (const n of usesIn(hashNames(v.expr, names))) { const d = by.get(n); if (!d) continue; if (busy.has(d.id)) { errors[v.id] = d === v ? 'A variable cannot use itself.' : `#${v.name} and #${d.name} depend on each other.`; busy.delete(v.id); return; } go(d); }
    busy.delete(v.id); if (errors[v.id]) return; const x = evalExpr(v.expr, v.kind, doc.unit, vars);
    if (x === null) errors[v.id] = whyBad(v.expr, v.kind, doc.unit, vars)!; else { vars[v.name] = { v: x, kind: v.kind }; done.add(v.id); }
  };
  by.forEach(go); return { vars, errors };
}
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
export const kindOf = (t: string) => t === 'angle' ? 'angle' as const : t === 'rho' ? 'number' as const : 'length' as const;
/** Gives every sketch dimension that uses a variable its current value. null when nothing had to change. */
export function refreshSketch(s: SketchData, vars: Vars, unit: Doc['unit']): SketchData | null {
  const want = new Map<string, number>(); for (const c of s.cons) if (c.expr?.includes('#') && !c.driven) { const v = evalExpr(c.expr, kindOf(c.type), unit, vars); if (v !== null && v >= 0 && !near(v, c.v ?? NaN)) want.set(c.id, v); }
  if (!want.size) return null; const at = (d: SketchData, k: number): SketchData => ({ ...d, cons: d.cons.map(c => want.has(c.id) ? { ...c, v: s.cons.find(q => q.id === c.id)!.v! * (1 - k) + want.get(c.id)! * k } : c) });
  const one = solve(at(s, 1)); if (one.ok) return one.data; let d = s; // big jumps go in small steps
  for (let i = 1; i <= 16; i++) { const r = solve(at(d, i / 16)); if (!r.ok) return null; d = r.data; } return d;
}
/** Brings every sketch in every tab up to date. */
export function refreshAll(doc: Doc): Doc {
  const { vars } = evalVars(doc); return mapFeatures(doc, l => { let hit = false; const n = l.map(f => { if (f.type !== 'sketch') return f; const d = refreshSketch(f.data, vars, doc.unit); if (!d) return f; hit = true; return { ...f, data: d }; }); return hit ? n : l; });
}
/** Says which dimension no longer matches its formula. */
export function staleDim(s: SketchData, vars: Vars, unit: Doc['unit']): string | null {
  for (const c of s.cons) if (c.expr?.includes('#') && !c.driven) { const v = evalExpr(c.expr, kindOf(c.type), unit, vars); if (v === null) return `The size "${c.expr}" does not work. ${whyBad(c.expr, kindOf(c.type), unit, vars)}`; if (!near(v, c.v ?? NaN)) return `This sketch cannot be drawn with "${c.expr}" at ${+(c.type === 'angle' ? v * 180 / Math.PI : c.type === 'rho' ? v : v / PER[unit]).toFixed(4)}, so it kept its last size.`; } return null;
}
/** The sizes of features that are lengths, and everything else that can hold a formula. */
const LENGTHS = ['depth', 'depth2', 'radius', 'dist', 'dist2', 'thick', 'dx', 'dy', 'dz', 'dia', 'cbDia', 'cbDepth', 'csDia'];
export const FORMULAS = [...LENGTHS, 'angle', 'draftAngle', 'csAngle', 'count', 'count2', 'factor', 'along'];
/** The project in another unit. Sizes already typed keep their unit, so 25 becomes 25 mm and nothing changes shape. */
export function inUnit(doc: Doc, unit: Doc['unit']): Doc {
  const old = doc.unit; if (old === unit) return doc; const { vars } = evalVars(doc), conv = (e: string) => pinUnits(e, old, unit, vars);
  const next = mapFeatures(doc, l => l.map(f => { const g: any = { ...f }; for (const k of LENGTHS) if (typeof g[k] === 'string') g[k] = conv(g[k]); if (g.type === 'sketch') g.data = { ...g.data, cons: g.data.cons.map((c: any) => c.expr && c.type !== 'angle' && c.type !== 'rho' ? { ...c, expr: conv(c.expr) } : c) }; return g as Feature; }));
  const variables = doc.variables?.map(v => v.kind === 'length' ? { ...v, expr: conv(v.expr) } : v); return { ...next, unit, variables };
}
export const walk = (x: any, f: (s: string) => string): any => typeof x === 'string' ? f(x) : Array.isArray(x) ? x.map(y => walk(y, f)) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, ['name', 'id', 'note'].includes(k) ? v : walk(v, f)])) : x;
export function renameVar(doc: Doc, id: string, to: string): Doc {
  const old = doc.variables?.find(v => v.id === id)?.name; if (old === undefined || old === to) return doc; const swap = (s: string) => s.includes('#') ? s.replace(/#([\p{L}_][\p{L}\p{N}_]*)/gu, (m, n) => n === old ? '#' + to : m) : s, clash = !old || doc.variables!.some(v => v.id !== id && (v.name === old || v.name === to)) || !VAR_NAME.test(to);
  const vs = doc.variables!.map(v => ({ ...v, name: v.id === id ? to : v.name, expr: clash ? v.expr : swap(v.expr) })); return { ...(clash ? doc : mapFeatures(doc, l => walk(l, swap))), variables: vs };
}
/** Where a variable is used, by name. */
export function usersOf(doc: Doc, name: string): string[] {
  const out: string[] = (doc.variables ?? []).filter(v => usesIn(v.expr).includes(name)).map(v => '#' + v.name);
  const lists = featureLists(doc); for (const { tab, features } of lists) for (const f of features) { let hit = false; walk(f, s => { if (s.includes('#') && usesIn(s).includes(name)) hit = true; return s; }); if (hit) out.push(lists.length > 1 ? `${f.name} in ${tab.name}` : f.name); } return out;
}
/** Reads rows copied from a spreadsheet or a CSV file: name, value, note. */
export function parseSheet(text: string): { name: string; expr: string; kind: Variable['kind']; note?: string }[] {
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false; const sep = text.includes('\t') ? '\t' : /^[^\n]*;/.test(text) && !/^[^\n]*,/.test(text) ? ';' : ',';
  for (let i = 0; i <= text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"' || c === undefined) q = false; else cell += c; if (c !== undefined) continue; } if (c === '"' && !cell) q = true; else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n' || c === undefined) { row.push(cell); if (row.some(x => x.trim())) rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c; }
  return rows.map(r => r.map(c => c.trim())).filter((r, i) => r[1] && !(i === 0 && /^(name|variable)$/i.test(r[0]))).map(([n, expr, a, b]) => { const isK = /^(length|angle|number)$/i.test(a ?? ''); const name = n.replace(/^#/, '').replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^(\d)/, '_$1'); const kind = isK ? a.toLowerCase() as Variable['kind'] : /deg|°|\brad\b/i.test(expr) ? 'angle' : 'length'; const note = (isK ? b : a) || undefined; return { name, expr: expr.replace(/^=/, ''), kind, note }; });
}
export const toSheet = (doc: Doc) => { const c = (s: string) => /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; return ['name,value,type,note', ...(doc.variables ?? []).map(v => [v.name, v.expr, v.kind, v.note ?? ''].map(c).join())].join('\n') + '\n'; };
