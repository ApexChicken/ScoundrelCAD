/** Tabs of a project. The open tab's contents sit at the top of the document; every other tab keeps its own in doc.tabs.
 *  A project without doc.tabs has one part tab, which is how files from before tabs still open. */
import { FORMAT } from './brand';
import { uid, type AssemblyTab, type Doc, type Feature, type Instance, type PartTab, type Tab } from './types';
export const FIRST = 'main';
const KEEP = ['features', 'planesOff', 'parts', 'rollback'] as const;
export const tabsOf = (d: Doc): Tab[] => d.tabs ?? [{ id: FIRST, name: 'Parts 1', type: 'part' }];
export const openId = (d: Doc) => d.tab ?? FIRST;
export const assemblyOf = (d: Doc): AssemblyTab | null => { const t = d.tabs?.find(t => t.id === d.tab); return t?.type === 'assembly' ? t : null; };
const withTabs = (d: Doc): Doc & { tabs: Tab[]; tab: string } => d.tabs && d.tab ? d as Doc & { tabs: Tab[]; tab: string } : { ...d, version: 3, tabs: tabsOf(d), tab: FIRST };
const only = (o: any, keys: readonly string[]) => Object.fromEntries(keys.flatMap(k => o[k] === undefined ? [] : [[k, o[k]]])), without = (o: any, keys: readonly string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
/** Every tab with its contents, the open one included. */
export const filled = (d: Doc): Tab[] => tabsOf(d).map(t => t.id !== openId(d) ? t : { ...t, ...only(d, t.type === 'assembly' ? ['planesOff', 'parts'] : KEEP) } as Tab);
export function openTab(d: Doc, id: string): Doc {
  const t = tabsOf(d).find(t => t.id === id); if (!t || id === openId(d)) return d; const tabs = filled(d).map(x => x.id === id ? without(x, KEEP) as unknown as Tab : x);
  return { ...without(withTabs(d), KEEP), features: [], ...only(t, KEEP), tabs, tab: id } as unknown as Doc;
}
/** One part tab as a project of its own, which is what the geometry engine works on. */
export function content(d: Doc, id: string): Doc | null {
  const t = filled(d).find(t => t.id === id) as PartTab | undefined; if (t?.type !== 'part') return null;
  return { format: FORMAT, version: 2, id: d.id, tab: id, name: d.name, unit: d.unit, ...(d.variables && { variables: d.variables }), features: t.features ?? [], ...(d.files && { files: d.files }), ...(t.rollback !== undefined && { rollback: t.rollback }) };
}
const free = (d: Doc, base: string) => { const have = new Set(tabsOf(d).map(t => t.name)); let n = 1; while (have.has(`${base} ${n}`)) n++; return `${base} ${n}`; };
/** Adds a tab after the open one and opens it. */
export function addTab(d: Doc, type: Tab['type']): Doc {
  const w = withTabs(d), id = uid('t'), t: Tab = type === 'part' ? { id, name: free(d, 'Parts'), type, features: [] } : { id, name: free(d, 'Assembly'), type, items: [] }, i = w.tabs.findIndex(x => x.id === w.tab) + 1;
  return openTab({ ...w, tabs: [...w.tabs.slice(0, i), t, ...w.tabs.slice(i)] }, id);
}
export function copyTab(d: Doc, id: string): Doc {
  const w = withTabs(d), src = filled(w).find(t => t.id === id); if (!src) return d; let name = `${src.name} copy`; for (let n = 2; w.tabs.some(t => t.name === name); n++) name = `${src.name} copy ${n}`; const t = { ...structuredClone(src), id: uid('t'), name }, i = w.tabs.findIndex(x => x.id === id) + 1;
  return openTab({ ...w, tabs: [...w.tabs.slice(0, i), t, ...w.tabs.slice(i)] }, t.id);
}
export const renameTab = (d: Doc, id: string, name: string): Doc => { const w = withTabs(d); return { ...w, tabs: w.tabs.map(t => t.id === id ? { ...t, name } : t) }; };
export function moveTab(d: Doc, id: string, to: number): Doc { const w = withTabs(d), l = [...w.tabs], i = l.findIndex(t => t.id === id); if (i < 0) return d; const [t] = l.splice(i, 1); l.splice(to > i ? to - 1 : to, 0, t); return l.every((x, j) => x === w.tabs[j]) ? d : { ...w, tabs: l }; }
/** How many parts in assemblies come from this tab. */
export const usesOfTab = (d: Doc, id: string) => tabsOf(d).reduce((n, t) => n + (t.type === 'assembly' ? t.items.filter(i => i.tab === id).length : 0), 0);
/** Deletes a tab, and the parts of it that assemblies use. The last tab stays. */
export function dropTab(d: Doc, id: string): Doc {
  const w = withTabs(d); if (w.tabs.length < 2) return d; const i = w.tabs.findIndex(t => t.id === id), next = w.tabs[i + 1] ?? w.tabs[i - 1], o = id === w.tab ? openTab(w, next.id) : w;
  return { ...o, tabs: o.tabs!.filter(t => t.id !== id).map(t => t.type === 'assembly' && t.items.some(x => x.tab === id) ? { ...t, items: t.items.filter(x => x.tab !== id) } : t) };
}
export const setItems = (d: Doc, items: Instance[]): Doc => ({ ...d, tabs: d.tabs!.map(t => t.id === d.tab ? { ...t, items } as Tab : t) });
/** Every list of features in the project, with the tab it belongs to. */
export const featureLists = (d: Doc) => filled(d).flatMap(t => t.type === 'part' ? [{ tab: t, features: t.features ?? [] }] : []);
/** Changes the features of every tab. A list that comes back unchanged is left alone. */
export function mapFeatures(d: Doc, f: (l: Feature[]) => Feature[]): Doc {
  const top = f(d.features); let hit = top !== d.features; const tabs = d.tabs?.map(t => { if (t.type !== 'part' || !t.features) return t; const n = f(t.features); if (n === t.features) return t; hit = true; return { ...t, features: n }; });
  return hit ? { ...d, features: top, ...(tabs && { tabs }) } : d;
}
