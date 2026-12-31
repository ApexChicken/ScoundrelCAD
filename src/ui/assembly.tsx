/** What an assembly tab shows: its tools, the list of parts to add, and the numbers for the picked part. */
import { useEffect, useState } from 'preact/hooks';
import { boxOf, fromAngles, NO_TURN, nudged, put, toAngles } from '../core/place';
import { featureLists, tabsOf } from '../core/tabs';
import type { Doc, V3 } from '../core/types';
import { listRows, type Row } from './storage';
import { evalExpr, fmtLen } from '../core/units';
import { partHue } from './viewport';
import type { App, MenuItem } from './app';
import { Btn, Icon } from './bits';

export const pickedItems = (app: App) => { const l = app.sel.flatMap(s => s.t === 'part' ? [s.id] : []); return app.items.filter(i => l.includes(i.id)); };
export function AssemblyTools({ app }: { app: App }) {
  const p = pickedItems(app), ids = p.map(i => i.id), fixed = p.length > 0 && p.every(i => i.fixed);
  return <><div class="grp"><Btn icon="insert" tip="Insert parts" on={app.inserting} act={() => app.insert()}><span>Insert parts</span></Btn></div><div class="grp"><Btn icon="copy" tip="Duplicate" off={!p.length} act={() => app.copyParts(ids)}><span>Duplicate</span></Btn><Btn icon="fix" tip={fixed ? 'Let it move' : 'Fix in place'} on={fixed} off={!p.length} act={() => app.fixParts(ids, !fixed)}><span>Fix in place</span></Btn><Btn icon="drop" tip="Delete part" off={!p.length} act={() => app.dropParts(ids)} /></div></>;
}
/** The extra lines in the menu of a part in an assembly. */
export const itemMenu = (app: App, ids: string[]): MenuItem[] => {
  const l = app.items.filter(i => ids.includes(i.id)); if (!l.length) return []; const fixed = l.every(i => i.fixed), t = l.length === 1 ? tabsOf(app.doc).find(t => t.id === l[0].tab) : undefined;
  return [{ label: 'Duplicate', edits: true, act: () => app.copyParts(ids) }, { label: fixed ? 'Let it move' : 'Fix in place', edits: true, act: () => app.fixParts(ids, !fixed) }, ...(t ? [{ label: `Open ${t.name}`, act: () => app.goTab(t.id) }] : [])];
};
export function InsertPanel({ app }: { app: App }) {
  const tabs = tabsOf(app.doc).filter(t => t.type === 'part'), one = (tab: string, part: string) => app.addParts([{ tab, part }]);
  return <section class="panel insert"><div class="ph"><Icon n="insert" s={20} /><b>Insert parts</b><button type="button" class="no" aria-label="Close" title="Close (Esc)" onClick={() => app.insert(false)}><Icon n="close" s={18} /></button></div>
    {tabs.map(t => { const l = app.partsIn(t.id), looks = t.type === 'part' ? t.parts : undefined; return <div key={t.id} class="from"><h3>{t.name}</h3>{!l ? <p class="hint">Building…</p> : !l.length ? <p class="hint">No parts yet.</p> : <>{l.map((b, i) => <button type="button" class="add" aria-label={`Insert ${looks?.[b.id]?.name ?? b.name} from ${t.name}`} onClick={() => one(t.id, b.id)}><i style={{ background: looks?.[b.id]?.color ?? partHue(b.name, i) }} /><span>{looks?.[b.id]?.name ?? b.name}</span><Icon n="plus" s={16} /></button>)}{l.length > 1 && <button type="button" class="lnk" onClick={() => app.addParts(l.map(b => ({ tab: t.id, part: b.id })))}>Insert all {l.length} as they are</button>}</>}</div>; })}
    <Others app={app} />
  </section>;
}
/** Parts from the other projects in this browser. Picking one copies its tab into this project. */
function Others({ app }: { app: App }) {
  const [rows, setRows] = useState<Row[]>([]), [q, setQ] = useState(''), [open, setOpen] = useState<string | null>(null), [got, setGot] = useState<Awaited<ReturnType<App['partsOf']>> | string | null>(null), here = app.doc.id;
  useEffect(() => { let on = true; listRows().then(r => { if (on) setRows(r.filter(r => !r.trash && r.id !== here && featureLists(r.doc).some(l => l.features.length))); }, () => {}); return () => { on = false; }; }, [here]);
  const row = rows.find(r => r.id === open); useEffect(() => { if (!row) return; let on = true; setGot(null); app.partsOf(row.doc).then(l => { if (on) setGot(l); }, e => { if (on) setGot((e as Error).message); }); return () => { on = false; }; }, [open]);
  if (!rows.length) return null; const find = q.trim().toLowerCase(), shown = rows.filter(r => r.name.toLowerCase().includes(find)), put = (d: Doc, tab: string, parts: string[]) => app.addFrom(d, tab, parts).catch(e => app.toast((e as Error).message));
  return <div class="from others"><h3>Other projects</h3>{rows.length > 6 && <input class="find" type="search" placeholder="Search projects" aria-label="Search other projects" value={q} onInput={e => setQ((e.target as HTMLInputElement).value)} />}{!shown.length && <p class="hint">Nothing called "{q.trim()}".</p>}
    {shown.map(r => <div key={r.id}><button type="button" class="add proj" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>{r.thumb ? <img src={r.thumb} alt="" /> : <Icon n="cube" s={20} />}<span>{r.name}</span></button>
      {open === r.id && <div class="inner">{got === null ? <p class="hint">Building…</p> : typeof got === 'string' ? <p class="hint">{got}</p> : <>{got.map(t => <div key={t.tab}>{got.length > 1 && t.bodies.length > 0 && <h3>{t.name}</h3>}{t.bodies.map((b, i) => { const n = t.looks?.[b.id]?.name ?? b.name; return <button type="button" class="add" aria-label={`Insert ${n} from ${r.name}${got.length > 1 ? `, ${t.name}` : ''}`} onClick={() => put(r.doc, t.tab, [b.id])}><i style={{ background: t.looks?.[b.id]?.color ?? partHue(b.name, i) }} /><span>{n}</span><Icon n="plus" s={16} /></button>; })}{t.bodies.length > 1 && <button type="button" class="lnk" onClick={() => put(r.doc, t.tab, t.bodies.map(b => b.id))}>Insert all {t.bodies.length} as they are</button>}</div>)}{!got.some(t => t.bodies.length) && <p class="hint">No parts yet.</p>}</>}</div>}</div>)}
  </div>;
}
/** Where the picked part is, in numbers. */
export function PlacePanel({ app }: { app: App }) {
  const l = pickedItems(app), it = l[0], u = app.doc.unit, [mode, setMode] = useState<'at' | 'by'>('at'); if (!it || app.viewing) return null; const many = l.length > 1, by = many || mode === 'by', ids = l.map(i => i.id), deg = 180 / Math.PI, ang = toAngles(it.turn);
  const box = (i: number, turn: boolean) => {
    const v = by ? '0' : turn ? String(+(ang[i] * deg).toFixed(3)) : fmtLen(it.at[i], u), l = `${turn ? 'Turn' : 'Move'} ${'XYZ'[i]}`;
    return <div class="f" key={l}><label><span>{turn ? `Turn about ${'XYZ'[i]}` : 'XYZ'[i]}</span><input aria-label={l} disabled={it.fixed} key={v + app.items.length + JSON.stringify(it.at) + it.turn} defaultValue={v} onFocus={e => (e.target as HTMLInputElement).select()} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') (e.target as HTMLInputElement).value = v; if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLElement).blur(); }} onChange={e => {
      const t = e.target as HTMLInputElement, n = evalExpr(t.value, turn ? 'angle' : 'length', u, app.vars); if (n === null) { app.toast('That is not a size.'); t.value = v; return; } if (by && !n) return;
      if (!by) { if (turn) { const a = [...ang] as V3; a[i] = n; app.place(ids, p => ({ at: p.at, turn: fromAngles(a) })); } else app.place(ids, p => ({ turn: p.turn, at: p.at.map((c, k) => k === i ? n : c) as V3 })); return; }
      const d: V3 = [0, 0, 0]; d[i] = n; const b = boxOf(app.result?.bodies.filter(b => ids.includes(b.id)) ?? []), c: V3 = b ? b.lo.map((c, k) => (c + b.hi[k]) / 2) as V3 : put(it, [0, 0, 0]); app.place(ids, p => nudged(p, c, turn ? fromAngles(d) : NO_TURN, turn ? [0, 0, 0] : d));
    }} /></label><i>{turn ? 'deg' : u}</i></div>;
  };
  return <section class="panel"><div class="ph"><Icon n="part" s={20} /><b>{many ? `Move ${l.length} parts` : app.partName(it.id)}</b></div>{it.fixed && !many ? <p class="hint">Fixed in place, so it can't be dragged.</p> : <>{!many && <div class="seg" role="radiogroup" aria-label="Numbers">{([['at', 'Position'], ['by', 'Move by']] as const).map(([k, n]) => <button type="button" role="radio" aria-checked={mode === k} class={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{n}</button>)}</div>}
    {[0, 1, 2].map(i => box(i, false))}{[0, 1, 2].map(i => box(i, true))}{!many && !by && <button type="button" class="lnk" onClick={() => app.place(ids, () => ({ at: [0, 0, 0], turn: NO_TURN }))}>Back to where it was drawn</button>}</>}</section>;
}
