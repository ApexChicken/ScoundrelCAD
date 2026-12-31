/** Copies a part tab from one project into another, with the variables and files it needs. */
import { filled, tabsOf } from './tabs';
import { uid, type Doc, type Feature, type PartTab } from './types';
import { hashNames, type Vars } from './units';
import { evalVars, FORMULAS, inUnit, renameVar, usesIn, walk } from './vars';

/** A short fingerprint, to notice when either side has changed since the copy was made. */
const mark = (x: unknown) => { let h = 2166136261; const s = JSON.stringify(x); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return `${s.length}.${(h >>> 0).toString(36)}`; };
/** Variable names typed without their # get it, so they can be found and renamed. */
function hashed(d: Doc, tab: string): Doc {
  const names = Object.fromEntries((d.variables ?? []).map(v => [v.name, 1])), h = (s: string) => hashNames(s, names), t = filled(d).find(t => t.id === tab) as PartTab;
  const features = (t.features ?? []).map(f => { const g: any = { ...f }; for (const k of FORMULAS) if (typeof g[k] === 'string') g[k] = h(g[k]); if (g.type === 'sketch') g.data = { ...g.data, cons: g.data.cons.map((c: any) => c.expr ? { ...c, expr: h(c.expr) } : c) }; return g as Feature; });
  return { ...d, version: 3, tab: undefined, tabs: undefined, parts: t.parts, planesOff: t.planesOff, rollback: t.rollback, features, variables: d.variables?.map(v => ({ ...v, expr: h(v.expr) })) };
}
const inTab = (features: Feature[]) => { const out = new Set<string>(); walk(features, s => { if (s.includes('#')) usesIn(s).forEach(n => out.add(n)); return s; }); return out; };
const same = (a: Vars[string] | undefined, b: Vars[string] | undefined) => !!a && !!b && a.kind === b.kind && Math.abs(a.v - b.v) <= 1e-9 * Math.max(1, Math.abs(a.v));

/** The project with the tab added at the end, and the id of that tab. A copy that is still the same on both sides is used again. */
export function bringTab(into: Doc, from: Doc, tab: string): { doc: Doc; tab: string } {
  const src = filled(from).find(t => t.id === tab) as PartTab, key = mark([src.features, src.parts, src.rollback, from.variables, from.unit]);
  const own = (t: PartTab) => mark([t.features, t.rollback]), have = filled(into).find((t): t is PartTab => t.type === 'part' && t.from?.doc === from.id && t.from.tab === tab && t.from.was === key && t.from.is === own(t)); if (have) return { doc: into, tab: have.id };
  let d = inUnit(hashed(from, tab), into.unit);
  // only the variables the tab uses, and the ones those use
  const by = new Map((d.variables ?? []).map(v => [v.name, v])), need = inTab(d.features), queue = [...need]; while (queue.length) for (const n of usesIn(by.get(queue.pop()!)?.expr ?? '')) if (!need.has(n)) { need.add(n); queue.push(n); }
  d = { ...d, variables: d.variables?.filter(v => need.has(v.name)) }; const a = evalVars(d).vars, b = evalVars(into).vars, mine = into.variables ?? [], reuse = new Set<string>();
  // a variable that is the same in both projects is shared; any other with a taken name gets a new one
  const alike = (n: string, seen: string[] = []): boolean => { const x = d.variables!.find(v => v.name === n), y = mine.find(v => v.name === n); return !!x && !!y && x.expr === y.expr && same(a[n], b[n]) && usesIn(x.expr).every(m => seen.includes(m) || alike(m, [...seen, n])); };
  for (const v of d.variables ?? []) if (alike(v.name)) reuse.add(v.id);
  for (const v of d.variables ?? []) if (!reuse.has(v.id) && mine.some(m => m.name === v.name)) { let n = 2; while ([...mine, ...d.variables!].some(m => m.name === `${v.name}_${n}`)) n++; d = renameVar(d, v.id, `${v.name}_${n}`); }
  const extra = (d.variables ?? []).filter(v => !reuse.has(v.id)).map(v => ({ ...v, id: uid('v') })), used = new Set(d.features.flatMap(f => f.type === 'sketch' ? (f.images ?? []).map(i => i.src) : f.type === 'import' ? [f.file] : []));
  const pick = (k: 'images' | 'files') => { const l = Object.entries(from[k] ?? {}).filter(([i]) => used.has(i)); return l.length ? { [k]: { ...into[k], ...Object.fromEntries(l) } } : {}; };
  const base = tabsOf(from).filter(t => t.type === 'part').length > 1 ? `${from.name}, ${src.name}` : from.name; let name = base; for (let n = 2; tabsOf(into).some(t => t.name === name); n++) name = `${base} ${n}`;
  const t: PartTab = { id: uid('t'), name, type: 'part', features: d.features, ...(d.parts && { parts: d.parts }), ...(d.planesOff && { planesOff: d.planesOff }), ...(d.rollback !== undefined && { rollback: d.rollback }) }; t.from = { doc: from.id, tab, was: key, is: own(t) };
  return { doc: { ...into, ...pick('images'), ...pick('files'), ...(extra.length && { variables: [...mine, ...extra] }), tabs: [...tabsOf(into), t] }, tab: t.id };
}
