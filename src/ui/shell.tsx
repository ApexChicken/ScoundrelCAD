import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { connect, desk } from './disk';
import { EXTS, NAME } from '../core/brand';
import type { ComponentChildren } from 'preact';
import type { Doc, Feature, Frame, V3 } from '../core/types';
import { STD, v3 } from '../core/space';
import { pickDef, type App, type MenuItem } from './app';
import { Btn, Expr, Fx, Head, Icon } from './bits';
import { FeaturePanel } from './panel';
import { Sheet } from './sheet';
import { Home } from './home';
import { AssemblyTools, InsertPanel, itemMenu, pickedItems, PlacePanel } from './assembly';
import { TabBar } from './tabs';
import { Measure } from './measure';
import { Cube, turnCube } from './cube';
import { saveSettings, settings } from './settings';
import { DetailsPage, HelpPage, Mark, SettingsPage, Units, UNITS, Version } from './pages';
import { chord, keyOf, match, show, withKey } from './keys';
import { PART, SKETCH, type Tool } from './tools';
import { TOOLS } from './sketcher';
import { isDim } from '../core/solver';
import { ALL, kindOf, KINDS } from '../core/incoming';
import { openAny } from './files';
import { C, partHue, Viewport } from './viewport';
import { newDoc } from '../core/types';
import { evalExpr, fmtLen } from '../core/units';


export function Shell({ app }: { app: App }) {
  const [, tick] = useReducer((x: number) => x + 1, 0); useEffect(() => app.subscribe(() => tick(0)), []); const title = app.page === 'part' || app.page === 'details' ? `${app.doc.name} - ${NAME}` : NAME; useEffect(() => { document.title = title; }, [title]);
  useKeys(app); const m = app.mode;
  return <><div class="shell" inert={app.page !== 'part'}>
    <Top app={app} /><Tools app={app} />
    <div class="work"><Tree app={app} /><View app={app}>{m.k === 'feature' && <FeaturePanel app={app} key={m.draft.id} />}{m.k === 'sketch' && <SketchPanel app={app} />}{app.asm && !app.measuring && (app.inserting ? <InsertPanel app={app} /> : <PlacePanel app={app} key={app.sel.map(s => (s as any).id).join()} />)}</View></div>
    {app.sheet && <Sheet app={app} />}
    <TabBar app={app} />
    <Status app={app} />
  </div>
    {app.page === 'home' && <Home app={app} />}{app.page === 'details' && <DetailsPage app={app} />}{app.page === 'settings' && <SettingsPage app={app} />}{app.page === 'help' && <HelpPage app={app} />}
    {app.menu && <Menu app={app} />}<div class="toasts" role="status">{app.toasts.map(t => <div key={t.id}>{t.text}</div>)}</div>
  </>;
}

// ---------- top bar ----------
/** The kinds of file parts can be saved as, all shown parts or just one. */
const solidsMenu = (app: App, only?: string): MenuItem[] => ([['step', 'other CAD programs'], ['3mf', '3D printing'], ['stl', '3D printing'], ['obj', '3D art programs']] as const).map(([k, key]) => ({ label: KINDS[k].name, key, off: !app.result?.bodies.length, act: () => app.exportAs(k, only) }));
function Top({ app }: { app: App }) {
  const file = useRef<HTMLInputElement>(null), idle = app.mode.k === 'idle', view = app.viewing;
  const openMenu = (e: MouseEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); app.menu = { x: r.left, y: r.bottom + 4, items: [
    { label: 'All projects', act: () => app.goHome() }, ...(view ? [] : [{ label: 'Project details', act: () => app.show('details') }]), { label: 'New project', off: !idle, act: () => app.create(newDoc(settings.unit, 'Untitled project')) }, { label: 'Open file', off: !idle, act: () => file.current!.click() }, { label: desk ? 'Save a copy to file' : 'Save to file', key: desk ? undefined : 'Ctrl+S', act: () => app.saveFile() }, { label: '', sep: true },
    ...(view ? [] : [{ label: 'Import', off: !idle, sub: [{ label: 'STEP', key: 'exact shapes', act: () => app.chooseImport('step') }, ...(['3mf', 'obj', 'stl'] as const).map(k => ({ label: KINDS[k].name, key: 'mesh', act: () => app.chooseImport(k) }))] }]),
    { label: 'Export', sub: [...solidsMenu(app), { label: 'DXF', key: 'one sketch', off: !app.doc.features.some(f => f.type === 'sketch'), act: () => app.exportAs('dxf') }] },
    ...(view ? [] : [{ label: '', sep: true }, { label: 'Project units', off: app.mode.k === 'feature', sub: UNITS.flatMap((g, i) => [...(i ? [{ label: '', sep: true }] : []), ...g.of.map(([u, n]) => ({ label: n, key: app.doc.unit === u ? '✓' : g.name.toLowerCase(), act: () => app.setUnit(u) }))]) }]),
    ...(desk ? [{ label: '', sep: true }, { label: 'Show in folder', act: () => desk!.show(app.doc.id).catch(e => app.toast(e.message)) }] : []) ] }; app.bump(); };
  return <header class="top">
    <button type="button" class="logo" aria-label={`${NAME}, all projects`} title="All projects" onClick={() => app.goHome()}><Mark /></button>
    <input class="docname" aria-label="Project name" size={Math.max(8, Math.min(34, app.doc.name.length))} readOnly={view} key={app.doc.id + app.doc.name} defaultValue={app.doc.name} onChange={e => app.set({ ...app.doc, name: (e.target as HTMLInputElement).value.trim() || 'Untitled project' })} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} />
    <button type="button" class="tbtn" onClick={openMenu} aria-haspopup="menu">File <Icon n="down" s={14} /></button>
    {!view && <><button type="button" class="tbtn sq" aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)" disabled={!app.canUndo} onClick={() => app.undo()}><Icon n="undo" s={19} /></button><button type="button" class="tbtn sq" aria-label="Redo (Ctrl+Y)" title="Redo (Ctrl+Y)" disabled={!app.canRedo} onClick={() => app.redo()}><Icon n="redo" s={19} /></button></>}
    <span class="grow" />
    {view ? <><span class="note">Shared with you, view only</span><button type="button" class="go" onClick={() => app.duplicate()}>Make a copy</button></> : <><label class="units" title="This project's units"><span>Units</span><Units app={app} /></label><button type="button" class="tbtn" onClick={() => app.show('details')}><Icon n="share" s={18} /> Share</button></>}
    <button type="button" class="tbtn sq" aria-label="Settings" title="Settings" onClick={() => app.show('settings')}><Icon n="gear" s={19} /></button>
    <button type="button" class="tbtn sq" aria-label={withKey('Shortcuts', 'help')} title={withKey('Shortcuts', 'help')} onClick={() => app.show('help')}><Icon n="help" s={19} /></button>
    <input ref={file} type="file" accept={`${EXTS},.json,${ALL}`} hidden onChange={async e => { const i = e.target as HTMLInputElement, f = i.files?.[0]; i.value = ''; if (f) openAny(app, f).catch(e => app.toast(e.message)); }} />
  </header>;
}

// ---------- toolbar ----------
const tip = (t: Tool) => withKey(t.name, t.id);
function Tools({ app }: { app: App }) {
  const sk = !!app.sk, groups = sk ? SKETCH : PART, wait = app.mode.k === 'feature' || (app.mode.k === 'sketch' && !app.sk);
  return <div class="tools" role="toolbar" aria-label={sk ? 'Sketch tools' : 'Part tools'}>{app.asm && !app.viewing && <AssemblyTools app={app} />}{(app.viewing || app.asm ? [] : groups).map((g, i) => <div class="grp" key={`${sk}${i}`}>{g.map(v => v.length > 1 ? <Fly key={v[0].id} v={v} app={app} /> : <Btn key={v[0].id} icon={v[0].id} tip={tip(v[0])} off={wait} on={sk && (app.sk!.tool === v[0].id || (v[0].id === 'construction' && app.sk!.construction))} act={() => run(app, v[0].id)}>{(v[0].id === 'dimension' || !sk && i < 2) && v[0].id !== 'sweep' && v[0].id !== 'loft' && <span>{v[0].name}</span>}</Btn>)}</div>)}<span class="grow" /><div class="grp side"><Btn icon="measure" tip={withKey('Measure', 'measure')} on={app.measuring} act={() => app.toggleMeasure()}>{!sk && <span>Measure</span>}</Btn><Btn icon="vars" tip={withKey('Variables', 'variables')} on={app.sheet} act={() => { app.sheet = !app.sheet; app.bump(); }}>{!sk && <span>Variables</span>}</Btn></div></div>;
}
export const run = (app: App, id: string) => { app.bar = null; if (app.sk && id !== 'sketch' && (TOOLS[id] || SKETCH.flat(2).some(t => t.id === id))) app.setTool(id); else app.start(id as Feature['type']); };
function Fly({ v, app }: { v: Tool[]; app: App }) {
  const [cur, setCur] = useState(v[0]), [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null); const act = v.find(t => t.id === app.sk?.tool), show = act ?? cur;
  useEffect(() => { if (act) setCur(act); }, [act?.id]); useEffect(() => { if (!open) return; const f = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }; addEventListener('pointerdown', f, true); return () => removeEventListener('pointerdown', f, true); }, [open]);
  return <div class="fly" ref={ref}><Btn icon={show.id} tip={tip(show)} on={!!act} off={app.mode.k === 'feature' || (app.mode.k === 'sketch' && !app.sk)} act={() => { setOpen(false); run(app, show.id); }} /><button type="button" class="more" aria-label={`More like ${show.name}`} aria-expanded={open} onClick={() => setOpen(!open)}><Icon n="down" s={12} /></button>
    {open && <div class="flymenu" role="menu">{v.map(t => <button type="button" role="menuitem" onClick={() => { setCur(t); setOpen(false); run(app, t.id); }}><Icon n={t.id} /> {t.name}<kbd>{keyOf(t.id)}</kbd></button>)}</div>}</div>;
}

// ---------- feature list ----------
const planeItems = (app: App, id: string) => { const on = app.planeShown(id), all = app.allPlanes(), any = all.some(i => app.planeShown(i)); return [{ label: on ? 'Hide plane' : 'Show plane', act: () => app.setPlanes([id], !on) }, { label: 'Show only this plane', act: () => app.setPlanes([id], true, true) }, { label: any ? 'Hide all planes' : 'Show all planes', key: keyOf('planes'), act: () => app.togglePlanes() }]; };
/** Isolates the selected parts, or the parts the selected faces and edges belong to. */
const partsOf = (app: App) => [...new Set(app.sel.flatMap(s => s.t === 'part' ? [s.id] : 'body' in s && s.body ? [s.body] : []))];
const isolate = (app: App) => { const l = partsOf(app); if (l.length) app.isolate(l); else app.toast('Pick a part first, then isolate it.'); };
function Tree({ app }: { app: App }) {
  const { doc, mode: m } = app, end = doc.rollback ?? doc.features.length, [over, setOver] = useState<number | null>(null), [ren, setRen] = useState<string | null>(null), drag = useRef<string | null>(null);
  const lights = (id: string) => ({ onPointerEnter: () => app.light(id), onPointerLeave: () => app.light(null) });
  const uses = (id: string) => (m.k === 'feature' && m.draft.id !== id && JSON.stringify(m.draft).includes(`"${id}"`));
  const ctx = (e: MouseEvent, f: Feature, i: number) => { e.preventDefault(); if (m.k !== 'idle') return; app.menu = { x: e.clientX, y: e.clientY, items: [
    { label: 'Edit', edits: true, act: () => app.editFeature(f.id) }, { label: 'Rename', edits: true, act: () => { setRen(f.id); } }, ...(f.type === 'sketch' ? [{ label: f.hidden ? 'Show' : 'Hide', act: () => app.toggleHidden(f.id) }] : f.type === 'plane' ? planeItems(app, f.id) : []), { label: f.suppressed ? 'Unsuppress' : 'Suppress', edits: true, act: () => app.patch(f.id, { suppressed: !f.suppressed }) }, { label: 'Roll back to here', edits: true, act: () => app.rollTo(i + 1) }, { label: '', sep: true, edits: true }, { label: 'Delete', key: 'Del', edits: true, act: () => app.remove(f.id) }] }; app.bump(); };
  const off = (f: Feature) => f.type === 'plane' ? !app.planeShown(f.id) : !!f.hidden;
  const drop = (i: number) => ({ onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(i); }, onDrop: (e: DragEvent) => { e.preventDefault(); setOver(null); if (drag.current === '|') app.rollTo(i); else if (drag.current) app.reorder(drag.current, i); drag.current = null; } });
  const bar = <li class="roll" key="roll" draggable={m.k === 'idle' && !app.viewing} tabIndex={0} title="Drag up to roll the model back" aria-label="Rollback bar" onDragStart={e => { drag.current = '|'; e.dataTransfer!.setData('text', '|'); }} onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); app.rollTo(Math.max(0, end + (e.key === 'ArrowUp' ? -1 : 1))); } }} />;
  const [openPl, setOpenPl] = useState(settings.planesOpen), setPlanesOpen = (v: boolean) => { setOpenPl(v); saveSettings({ planesOpen: v }); }, planesOpen = openPl || (m.k === 'sketch' && !m.frame) || (m.k === 'feature' && !!m.field && pickDef(m.draft, m.field).kinds.includes('plane'));
  const anyPl = app.allPlanes().some(p => app.planeShown(p)), bodies = (m.k === 'feature' && app.pre?.bodies.length ? app.pre : app.result)?.bodies ?? [];
  return <nav class="tree" aria-label="Features">
    <div class="fold"><button type="button" aria-expanded={planesOpen} onClick={() => setPlanesOpen(!openPl)}><Icon n="down" s={14} /><h2>Planes</h2></button><button type="button" class={`eye ${anyPl ? '' : 'keep'}`} aria-label={anyPl ? 'Hide all planes' : 'Show all planes'} title={withKey(`${anyPl ? 'Hide' : 'Show'} all planes`, 'planes')} onClick={() => app.togglePlanes()}><Icon n={anyPl ? 'eye' : 'eyeoff'} s={16} /></button></div>
    {planesOpen && <ul>{(['top', 'front', 'right'] as const).map(p => { const name = p[0].toUpperCase() + p.slice(1), on = app.planeShown(p), sel = m.k === 'feature' ? JSON.stringify(m.draft).includes(`"kind":"plane","id":"${p}"`) : m.k === 'sketch' ? m.draft.plane.kind === 'plane' && m.draft.plane.id === p && !!m.frame : app.sel.some(s => s.t === 'plane' && s.id === p); return <li {...lights(p)} class={`row std ${on ? '' : 'off'} ${sel ? 'sel' : ''}`} onContextMenu={e => { e.preventDefault(); if (m.k !== 'idle') return; app.menu = { x: e.clientX, y: e.clientY, items: planeItems(app, p) }; app.bump(); }}><button type="button" class="main" onClick={() => app.clickPlane(p)}><Icon n="plane" s={18} /><span>{name}</span></button><button type="button" class="eye" aria-label={`${on ? 'Hide' : 'Show'} ${name}`} onClick={() => app.setPlanes([p], !on)}><Icon n={on ? 'eye' : 'eyeoff'} s={16} /></button></li>; })}</ul>}
    {!app.asm && <><h2>Features</h2><ul class="feats">
      {doc.features.flatMap((f, i) => { const err = app.errors[f.id], editing = m.k !== 'idle' && m.draft.id === f.id; const row = <li {...lights(f.id)} key={f.id} class={`row ${app.picked === f.id || app.sel.some(s => s.t === 'plane' && s.id === f.id) || uses(f.id) ? 'sel' : ''} ${editing ? 'edit' : ''} ${i >= end ? 'later' : ''} ${f.suppressed ? 'sup' : ''} ${err ? 'err' : ''} ${over === i ? 'over' : ''}`} draggable={m.k === 'idle' && ren !== f.id && !app.viewing} onDragStart={e => { drag.current = f.id; e.dataTransfer!.setData('text', f.id); }} onDragEnd={() => setOver(null)} {...drop(i)} onContextMenu={e => ctx(e, f, i)}>
        {ren === f.id ? <Rename name={f.name} done={v => { setRen(null); if (v) app.patch(f.id, { name: v }); }} />
          : <button type="button" class="main" title={err ?? (app.viewing ? undefined : 'Double-click to edit')} onClick={() => app.clickFeature(f.id)} onDblClick={() => app.editFeature(f.id)}><Icon n={err ? 'warn' : f.type} s={18} /><span>{f.name}</span></button>}
        {(f.type === 'sketch' || f.type === 'plane') && <button type="button" class="eye" aria-label={off(f) ? `Show ${f.name}` : `Hide ${f.name}`} onClick={() => app.toggleHidden(f.id)}><Icon n={off(f) ? 'eyeoff' : 'eye'} s={16} /></button>}</li>; return i === end ? [bar, row] : [row]; })}
      {end >= doc.features.length && bar}<li class={`tail ${over === doc.features.length ? 'over' : ''}`} {...drop(doc.features.length)} />
    </ul></>}
    <h2>Parts{bodies.length > 0 && <i>{bodies.length}</i>}</h2><ul class="parts">{bodies.map((b, i) => <PartRow key={b.id} app={app} id={b.id} raw={b.name} i={i} ren={ren === b.id} setRen={setRen} />)}{app.missing.map(i => <li class="row err" key={i.id}><button type="button" class="main" title="This part is no longer made in its tab" onClick={() => { app.sel = [{ t: 'part', id: i.id }]; app.marks(); app.bump(); }}><Icon n="warn" s={18} /><span>Missing part</span></button><button type="button" class="eye keep" aria-label="Remove missing part" title="Remove" onClick={() => app.dropParts([i.id])}><Icon n="close" s={16} /></button></li>)}{!bodies.length && !app.missing.length && <li class="empty">{app.asm ? 'None yet. Choose Insert parts to add some.' : 'None yet. Extrude or revolve a sketch to make one.'}</li>}</ul>
  </nav>;
}

/** Opens the colours for one or more parts. */
const colourMenu = (app: App, ids: string[], x: number, y: number) => { const own = ids.some(i => app.doc.parts?.[i]?.color), b = app.result?.bodies ?? [], i = b.findIndex(k => k.id === ids[0]); app.menu = { x, y, colours: COLOURS, colour: app.tone(ids[0], b[i]?.name, Math.max(0, i)), pick: color => app.look(ids, { color }), items: own ? [{ label: 'Use the automatic colour', act: () => app.look(ids, { color: undefined }) }] : [] }; app.bump(); };
/** A part, or everything selected when it is one of several. */
const withSel = (app: App, id: string) => { const l = partsOf(app); return l.includes(id) ? l : [id]; };
const COLOURS = ['#b9c3cd', '#5f6b7a', '#d9b45b', '#c96f4a', '#b8443c', '#5f9e6e', '#3f8f9b', '#4f74c4', '#8a6bb5', '#f2f0ea', '#33383f'];
function PartRow({ app, id, raw, i, ren, setRen }: { app: App; id: string; raw: string; i: number; ren: boolean; setRen: (s: string | null) => void }) {
  const m = app.mode, name = app.partName(id), hid = !app.partShown(id), d = m.k === 'feature' ? m.draft as any : null, on = d ? [...(d.parts ?? []), ...(d.tools ?? [])].includes(id) : app.sel.some(s => s.t === 'part' && s.id === id);
  const ctx = (e: MouseEvent) => { e.preventDefault(); if (m.k !== 'idle') return; const as = (t: Feature['type']) => () => { app.sel = [{ t: 'part', id }]; app.start(t); }; app.menu = { x: e.clientX, y: e.clientY, items: [{ label: 'Rename', edits: true, act: () => setRen(id) }, { label: 'Colour', edits: true, act: () => colourMenu(app, withSel(app, id), e.clientX, e.clientY) }, { label: hid ? 'Show' : 'Hide', act: () => app.togglePart(id) }, app.isolated ? { label: 'Show all parts again', key: keyOf('isolate'), act: () => app.endIsolate() } : { label: partsOf(app).includes(id) && partsOf(app).length > 1 ? 'Isolate selected parts' : 'Isolate', key: keyOf('isolate'), act: () => { const l = partsOf(app); app.isolate(l.includes(id) ? l : [id]); } }, ...(app.asm ? itemMenu(app, withSel(app, id)) : [{ label: 'Transform', edits: true, act: as('move') }]), { label: 'Export', sub: solidsMenu(app, id) }, { label: '', sep: true, edits: true }, { label: 'Delete part', key: app.asm ? 'Del' : undefined, edits: true, act: app.asm ? () => app.dropParts(withSel(app, id)) : as('drop') }] }; app.bump(); };
  return <li class={`row ${hid ? 'off' : ''} ${on ? 'sel' : ''}`} onPointerEnter={() => app.light(id)} onPointerLeave={() => app.light(null)} onContextMenu={ctx}>{ren ? <Rename name={name} done={v => { setRen(null); if (v) app.look(id, { name: v }); }} /> : <button type="button" class="main" onClick={() => app.clickPart(id)} onDblClick={() => m.k === 'idle' && !app.viewing && setRen(id)}><Icon n="part" s={18} /><span>{name}</span></button>}<button type="button" class="tone" disabled={app.viewing || m.k !== 'idle'} aria-label={`Colour of ${name}`} title="Colour" onClick={e => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); colourMenu(app, withSel(app, id), r.left, r.bottom + 2); }}><i style={{ background: app.tone(id, raw, i) }} /></button><button type="button" class="eye" aria-label={hid ? `Show ${name}` : `Hide ${name}`} onClick={() => app.togglePart(id)}><Icon n={hid ? 'eyeoff' : 'eye'} s={16} /></button></li>;
}
const Rename = ({ name, done }: { name: string; done: (v: string | null) => void }) => <input class="ren" aria-label="Name" defaultValue={name} ref={e => { if (e && document.activeElement !== e) { e.focus(); e.select(); } }} onBlur={e => { const v = (e.target as HTMLInputElement).value.trim(); done(v && v !== name ? v : null); }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLElement).blur(); if (e.key === 'Escape') { (e.target as HTMLInputElement).value = name; (e.target as HTMLElement).blur(); } }} />;

// ---------- 3D view ----------
function View({ app, children }: { app: App; children: ComponentChildren }) {
  const gl = useRef<HTMLCanvasElement>(null), ov = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), cube = useRef<SVGSVGElement>(null);
  const drag = useRef<{ b: number; x: number; y: number; moved: boolean; pivot: V3; mode: 'orbit' | 'level' | 'pan' | 'pick' } | null>(null), at = useRef<[number, number]>([0, 0]), lastClick = useRef<{ t: number; x: number; y: number }>({ t: 0, x: 0, y: 0 });
  useLayoutEffect(() => {
    let vp: Viewport; try { vp = new Viewport(gl.current!); } catch { app.fatal = 'This browser cannot show 3D graphics. Turn on hardware acceleration or try another browser.'; app.bump(); return; }
    vp.onDraw = () => {
      app.onZoom();
      const c = ov.current!, r = Math.min(devicePixelRatio, 2); if (c.width !== Math.round(vp.w * r) || c.height !== Math.round(vp.h * r)) { c.width = Math.round(vp.w * r); c.height = Math.round(vp.h * r); c.style.width = vp.w + 'px'; c.style.height = vp.h + 'px'; }
      const g = c.getContext('2d')!; g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, vp.w, vp.h);
      g.font = '500 13px "Barlow Semi Condensed", sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = C.name; for (const p of vp.data.planes) { if (Math.abs(v3.dot(p.frame.n, vp.back.toArray() as V3)) < .12) continue; const q = vp.project(vp.corners(p.frame)[3]); g.fillText(p.name, q[0] + 5, q[1] + (vp.project(vp.corners(p.frame)[0])[1] > q[1] ? 15 : -6)); }
      app.sk?.draw(g); if (app.asm && app.mode.k === 'idle') app.mover.draw(g); if (app.mode.k === 'feature') app.puller.draw(g); const gap = app.measuring && app.mode.k === 'idle' ? app.measured?.gap : null; if (gap && gap.d > 1e-7) { const a = vp.project(gap.a), b = vp.project(gap.b), t = fmtLen(gap.d, app.doc.unit, true), x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2; g.strokeStyle = C.brass; g.fillStyle = C.brass; g.lineWidth = 2; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]); for (const p of [a, b]) { g.beginPath(); g.arc(p[0], p[1], 4, 0, 7); g.fill(); } g.font = '500 14px "Barlow Semi Condensed", sans-serif'; const w = g.measureText(t).width + 14; g.fillStyle = C.tip; g.beginPath(); g.roundRect(x - w / 2, y - 11, w, 22, 3); g.fill(); g.fillStyle = C.tipText; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y + 1); }
      turnCube(cube.current, vp);
    };
    app.boot(vp).finally(() => connect(app)); document.fonts?.ready.then(() => vp.invalidate());
  }, []);
  const pos = (e: MouseEvent): [number, number] => { const r = box.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e: PointerEvent) => {
    (document.activeElement as HTMLElement)?.blur?.(); app.menu = null; app.bar = null; const [x, y] = pos(e); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); const b = e.button, mode = b === 1 || (b === 2 && (e.ctrlKey || e.metaKey)) ? 'pan' : b === 2 ? (e.altKey ? 'level' : 'orbit') : 'pick';
    drag.current = { b, x, y, moved: false, mode, pivot: mode === 'orbit' || mode === 'level' ? app.vp.hitPoint(x, y) ?? app.vp.center().toArray() as V3 : [0, 0, 0] }; if (b === 1) e.preventDefault(); if (mode === 'pick') { app.sk?.press(x, y); app.mover.press(x, y); app.puller.press(x, y); } app.bump();
  };
  const move = (e: PointerEvent) => {
    const [x, y] = pos(e), d = drag.current; at.current = [x, y]; if (d && d.mode !== 'pick') { const dx = x - d.x, dy = y - d.y; if (!d.moved && Math.hypot(dx, dy) < 3) return; d.moved = true; d.x = x; d.y = y; if (d.mode === 'pan') app.vp.pan(dx, dy); else app.vp.orbit(dx, dy, d.pivot, d.mode === 'level'); if (app.sk) app.bump(); return; }
    if (d && (app.mover.move(x, y, e.shiftKey === settings.snap) || app.puller.move(x, y, e.shiftKey === settings.snap))) return;
    if (app.sk) app.sk.move(x, y, e.shiftKey === settings.snap, e.ctrlKey); else { const grab = app.mover.hover(x, y) || app.puller.hover(x, y); box.current!.style.cursor = grab ? 'grab' : ''; app.setHover(grab ? null : app.pickAt(x, y)); }
  };
  const up = (e: PointerEvent) => {
    const d = drag.current; drag.current = null; if (!d) return; const [x, y] = pos(e);
    if (d.b === 2 && !d.moved) { context(x, y, e); return; } if (d.mode !== 'pick') return; if (app.mover.release() || app.puller.release()) { app.bump(); return; } const lc = lastClick.current, dbl = e.timeStamp - lc.t < 350 && Math.hypot(x - lc.x, y - lc.y) < 5; lastClick.current = { t: dbl ? 0 : e.timeStamp, x, y };
    if (app.sk) { app.sk.release(x, y, e.shiftKey === settings.snap); if (dbl) app.sk?.dbl(x, y); } else if (Math.hypot(x - d.x, y - d.y) < 5) app.click(app.pickAt(x, y));
  };
  const context = (x: number, y: number, e: MouseEvent) => {
    const sk = app.sk; const view = [{ label: 'Fit', key: keyOf('fit'), act: () => app.vp.fit() }, { label: 'Look straight at it', key: keyOf('normal'), off: !normalTarget(app), act: () => normal(app) }, { label: 'Isometric', key: keyOf('iso'), act: () => app.vp.view('iso') }];
    if (sk) { const h = sk.tool === 'select' ? sk.hit(x, y) : null, c = h?.kind === 'con' ? sk.s.cons.find(c => c.id === h.id) : null, dim = c && isDim(c) ? c : null; if (h) { if (!sk.sel.includes(h.id)) sk.sel = [h.id]; } else if (sk.escape()) return; app.menu = { x: e.clientX, y: e.clientY, items: [...(dim ? [{ label: 'Edit value', off: !!dim.driven, act: () => sk.editDim(dim.id) }, { label: dim.driven ? 'Let it set the size' : 'Only show the size', act: () => sk.toggleDriven(dim.id) }, ...sk.rimChoices(dim.id)] : [{ label: 'Dimension', key: keyOf('dimension'), act: () => sk.setTool('dimension') }]), { label: 'Finish sketch', act: () => app.accept_() }, ...(sk.picked ? [{ label: 'Number of sides', act: () => sk.askSides(sk.picked!.id) }] : []), ...(!h && sk.tool === 'select' && sk.img.at(app.vp.onPlane(sk.frame, x, y) ?? [1e9, 1e9]) ? [{ label: 'Change picture', act: () => sk.setTool('image') }] : []), ...(sk.sel.length ? [{ label: 'Toggle construction', key: keyOf('construction'), act: () => sk.toggleConstruction() }, { label: 'Delete', key: 'Del', act: () => sk.remove() }] : []), { label: sk.showCons ? 'Hide constraints' : 'Show constraints', act: () => { sk.showCons = !sk.showCons; app.vp.invalidate(); } }, { label: '', sep: true }, ...view] }; app.bump(); return; }
    const s = app.pickAt(x, y); if (s && app.mode.k === 'idle' && !app.sel.length) app.click(s); const id = app.mode.k === 'idle', maker = s?.t === 'face' ? app.doc.features.find(f => s.ref.name.startsWith(f.id + ':')) : undefined;
    app.menu = { x: e.clientX, y: e.clientY, items: [...(id ? [...(app.asm ? [] : [{ label: 'New sketch here', edits: true, off: !app.sel.some(s => s.t === 'plane' || s.t === 'face'), act: () => app.start('sketch') }, ...(maker ? [{ label: `Edit ${maker.name}`, edits: true, act: () => app.editFeature(maker.id) }] : []), ...(app.sel.some(s => s.t === 'edge') ? [{ label: 'Fillet', edits: true, act: () => app.start('fillet') }, { label: 'Chamfer', edits: true, act: () => app.start('chamfer') }] : [])]), ...(!app.asm && s && 'body' in s ? [...(app.isolated ? [] : [{ label: partsOf(app).length > 1 ? 'Isolate selected parts' : 'Isolate', key: keyOf('isolate'), act: () => { const l = partsOf(app); app.isolate(l.includes(s.body) ? l : [s.body]); } }]), { label: 'Hide part', key: keyOf('hide'), act: () => app.togglePart(s.body) }, { label: 'Colour', edits: true, act: () => colourMenu(app, withSel(app, s.body), e.clientX, e.clientY) }, { label: 'Transform', edits: true, act: () => { app.sel = [{ t: 'part', id: s.body }]; app.start('move'); } }] : []), ...(app.asm && s?.t === 'part' ? [{ label: 'Isolate', key: keyOf('isolate'), act: () => app.isolate(withSel(app, s.id)) }, { label: 'Hide part', key: keyOf('hide'), act: () => app.togglePart(s.id) }, { label: 'Colour', edits: true, act: () => colourMenu(app, withSel(app, s.id), e.clientX, e.clientY) }, ...itemMenu(app, withSel(app, s.id)), { label: 'Delete part', key: 'Del', edits: true, act: () => app.dropParts(withSel(app, s.id)) }] : []), ...(app.isolated ? [{ label: 'Show all parts again', key: keyOf('isolate'), act: () => app.endIsolate() }] : []), ...(s?.t === 'plane' ? planeItems(app, s.id) : !s ? [{ label: app.allPlanes().some(i => app.planeShown(i)) ? 'Hide all planes' : 'Show all planes', key: keyOf('planes'), act: () => app.togglePlanes() }] : []), { label: 'Clear selection', key: keyOf('clear'), off: !app.sel.length, act: () => app.clearSel() }, { label: '', sep: true }] : []), ...view] }; app.bump();
  };
  const wheel = (e: WheelEvent) => { e.preventDefault(); const [x, y] = pos(e), k = e.deltaMode === 1 ? 30 : 1; app.vp.zoom(Math.exp(Math.max(-250, Math.min(250, e.deltaY * k)) * (settings.wheel === 'in' || e.ctrlKey ? 1 : -1) * (e.ctrlKey ? .01 : .0016)), x, y); if (app.sk) { app.sk.move(x, y, e.shiftKey === settings.snap, false); } };
  useEffect(() => { const b = box.current!; b.addEventListener('wheel', wheel, { passive: false }); (app as any).pointer = () => { const r = b.getBoundingClientRect(); return [at.current[0] + r.left, at.current[1] + r.top, ...at.current]; }; return () => b.removeEventListener('wheel', wheel); }, []);
  const tool = app.sk?.tool;
  return <main class="view"><div class={`stage ${tool && tool !== 'select' && (tool !== 'image' || app.sk!.img.cal) ? 'draw' : ''}`} ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; app.mover.cancel(); app.puller.release(); }} onPointerLeave={() => { if (!app.sk) app.setHover(null); }} onContextMenu={e => e.preventDefault()} onDragOver={e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }} onDrop={e => { const f = e.dataTransfer?.files[0]; if (!f) return; e.preventDefault(); if (/^image\//.test(f.type)) app.addPicture(f); else if (app.mode.k !== 'idle') app.toast('Finish what is open first.'); else if (kindOf(f.name) && !app.viewing) f.arrayBuffer().then(b => app.addImport(f.name, new Uint8Array(b))); else openAny(app, f).catch(e => app.toast(e.message)); }}><canvas ref={gl} /><canvas class="over" ref={ov} /></div>
    <Cube el={cube} vp={() => app.vp} />
    <div class="cubebar"><button type="button" title={withKey('Isometric', 'iso')} aria-label="Isometric" onClick={() => app.vp.view('iso')}><Icon n="cube" s={18} /></button><button type="button" title={withKey('Fit', 'fit')} aria-label="Fit to window" onClick={() => app.vp.fit()}><Icon n="fit" s={18} /></button></div>
    {app.isolated && app.mode.k === 'idle' && <div class="iso"><span>Showing only {app.isolated.keep.length === 1 ? app.partName(app.isolated.keep[0]) : `${app.isolated.keep.length} parts`}</span><button type="button" class="lnk" onClick={() => app.endIsolate()}>Show all parts</button></div>}
    <div class="left">{children}</div><SizeInput app={app} />{app.bar && <ShortBar app={app} />}{app.measuring && app.mode.k !== 'feature' && <Measure app={app} />}
    {app.fatal ? <div class="cover"><p><b>{NAME} could not start.</b> {app.fatal}</p></div> : !app.ready && <div class="load">Loading the geometry engine…</div>}
    {app.ready && !app.doc.features.length && app.mode.k === 'idle' && !app.viewing && !app.asm && <div class="start"><p>Start with a sketch on one of the three planes, then extrude it into a part.</p><button type="button" class="go" onClick={() => app.start('sketch')}>New sketch</button></div>}
    {app.ready && app.asm && !app.items.length && !app.inserting && !app.viewing && <div class="start"><p>Insert parts from your part tabs, then drag them where you want them.</p><button type="button" class="go" onClick={() => app.insert(true)}>Insert parts</button></div>}</main>;
}
const normalTarget = (app: App): Frame | null => { if (app.sk) return app.sk.frame; const s = app.sel[0]; if (!s) return null; if (s.t === 'plane') return STD[s.id] ?? app.result?.planes.find(p => p.id === s.id)?.frame ?? null; if (s.t === 'face') return app.result?.bodies.flatMap(b => b.faces).find(f => f.name === s.ref.name && v3.dist(f.at, s.ref.at) < 1e-3)?.frame ?? null; if (s.t === 'region' || s.t === 'sketchline') return app.result?.sketches.find(k => k.id === s.sketch)?.frame ?? null; return null; };
const normal = (app: App) => { const f = normalTarget(app); if (f) app.vp.normalTo(f); };

function SizeInput({ app }: { app: App }) {
  const sk = app.sk, i = sk?.input, ref = useRef<HTMLDivElement>(null); useLayoutEffect(() => { if (!i) return; const e = ref.current?.querySelectorAll('input')[i.i]; if (e && document.activeElement !== e) { e.focus(); if (i.typing) { i.typing = false; e.setSelectionRange(e.value.length, e.value.length); } else e.select(); } });
  if (!sk || !i) return null; const [x, y] = i.at(), W = app.vp.w, dx = i.live ? 18 : -48;
  return <div class="size" ref={ref} style={{ left: Math.max(4, Math.min(W - 150, x + dx)) + 'px', top: Math.max(4, Math.min(app.vp.h - 90, y + (i.live ? 22 : -17))) + 'px' }}>{i.fields.map((f, k) => <label key={k}><span>{f.label}</span><Fx app={app} v={f.value} kind={f.kind} onFocus={() => { i.i = k; }} set={v => { f.value = v; app.vp.invalidate(); app.bump(); }} onKey={e => { if (e.key === 'Enter') { e.preventDefault(); sk.confirmInput(); if (!sk.input) (e.target as HTMLElement).blur(); app.bump(); } else if (e.key === 'Escape') { (e.target as HTMLElement).blur(); sk.escape(); } else if (e.key === 'Tab') { e.preventDefault(); i.i = (k + (e.shiftKey ? i.fields.length - 1 : 1)) % i.fields.length; const n = ref.current!.querySelectorAll('input')[i.i]; n.focus(); n.select(); } }} />{f.kind !== 'number' && <i>{/[a-z"'°#]/i.test(f.value) ? '' : f.kind === 'length' ? app.doc.unit : 'deg'}</i>}</label>)}</div>;
}
function ShortBar({ app }: { app: App }) { const ids = app.sk ? ['line', 'rect', 'rectc', 'circle', 'arc', 'dimension', 'trim', 'construction', 'offset', 'skmirror'] : ['sketch', 'extrude', 'revolve', 'fillet', 'chamfer', 'linear', 'circular', 'mirror']; const all = [...PART, ...SKETCH].flat(2); return <div class="sbar" style={{ left: Math.max(4, Math.min(app.vp.w - ids.length * 38 - 12, app.bar!.x - 80)) + 'px', top: Math.max(4, app.bar!.y - 52) + 'px' }}>{ids.map(id => { const t = all.find(t => t.id === id)!; return <Btn icon={id} tip={tip(t)} act={() => run(app, id)} />; })}</div>; }

// ---------- panels ----------
function Sides({ n, set }: { n: number; set: (n: number) => void }) {
  const go = (v: number) => { if (v >= 3 && v <= 64) set(Math.round(v)); };
  return <div class="f"><label><span>Sides</span><button type="button" class="flip" aria-label="Fewer sides" disabled={n <= 3} onClick={() => go(n - 1)}>−</button><input class="few" aria-label="Sides" inputMode="numeric" value={n} onFocus={e => (e.target as HTMLInputElement).select()} onChange={e => { const i = e.target as HTMLInputElement; go(+i.value); i.value = String(n); }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLElement).blur(); }} /></label><button type="button" class="flip" aria-label="More sides" disabled={n >= 64} onClick={() => go(n + 1)}>+</button></div>;
}
/** The picture being placed: its size, turn and how solid it looks. */
function PicturePanel({ app, sk }: { app: App; sk: NonNullable<App['sk']> }) {
  const i = sk.img.cur, u = app.doc.unit, Box = ({ l, v, kind, set }: { l: string; v: string; kind: 'length' | 'angle'; set: (n: number) => void }) => <div class="f"><label><span>{l}</span><input aria-label={l} key={v} defaultValue={v} onFocus={e => (e.target as HTMLInputElement).select()} onChange={e => { const n = evalExpr((e.target as HTMLInputElement).value, kind, u, app.vars); if (n === null || (kind === 'length' && n <= 0)) { app.toast('That is not a size.'); (e.target as HTMLInputElement).value = v; } else set(n); }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLElement).blur(); }} /></label><i>{kind === 'length' ? u : 'deg'}</i></div>;
  return <>{i ? <>
    {Box({ l: 'Width', v: fmtLen(i.w, u), kind: 'length', set: n => sk.img.size(n) })}{Box({ l: 'Height', v: fmtLen(i.h, u), kind: 'length', set: n => sk.img.size(n * i.w / i.h) })}{Box({ l: 'Turn', v: String(+((i.rot ?? 0) * 180 / Math.PI).toFixed(2)), kind: 'angle', set: rot => sk.img.set({ rot }) })}
    <div class="f"><label><span>Strength</span><input type="range" aria-label="Strength" min="10" max="100" value={Math.round((i.o ?? .5) * 100)} onPointerDown={() => sk.img.set({}, true, false)} onInput={e => sk.img.set({ o: +(e.target as HTMLInputElement).value / 100 }, false, false)} onChange={e => { sk.img.set({}, false, true); (e.target as HTMLElement).blur(); }} /></label></div>
    <button type="button" class={`plain wide ${sk.img.cal ? 'on' : ''}`} onClick={() => { sk.img.cal = sk.img.cal ? null : []; app.vp.invalidate(); app.bump(); }}>{sk.img.cal ? 'Click two points on the picture' : 'Set size from a known distance'}</button>
    <div class="acts"><button type="button" class="lnk" onClick={() => app.choosePicture()}>Add another</button><button type="button" class="lnk" onClick={() => sk.img.remove()}>Remove picture</button></div></>
    : <button type="button" class="go" onClick={() => app.choosePicture()}>Choose a picture</button>}</>;
}
function SketchPanel({ app }: { app: App }) {
  const m = app.mode; if (m.k !== 'sketch') return null; const sk = app.sk; if (!sk) return <section class="panel"><Head app={app} title={m.draft.name} icon="sketch" /><p class="pick on">{sketchHint(app)}</p></section>; const o = sk.opts, up = (p: Partial<typeof o>) => { sk.opts = { ...o, ...p }; app.vp.invalidate(); app.bump(); }; const t = sk.tool, poly = sk.picked;
  const In = ({ k, l }: { k: keyof typeof o; l: string }) => <Expr key={k} app={app} l={l} v={o[k]} kind={k === 'dx' || k === 'dy' ? 'length' : k === 'angle' ? 'angle' : 'number'} set={v => up({ [k]: v })} onKey={e => { if (e.key === 'Enter') sk.commitPattern(); if (e.key === 'Escape') sk.escape(); }} />;
  return <section class="panel"><Head app={app} title={m.draft.name} icon="sketch" err={app.errors[m.draft.id]} />
    {t === 'polygon' || t === 'polygono' ? <Sides n={sk.sides} set={n => { sk.sides = n; app.vp.invalidate(); app.bump(); }} /> : poly && <Sides n={poly.n} set={n => sk.setSides(poly.id, n)} />}
    {t === 'image' && <PicturePanel app={app} sk={sk} key={sk.img.sel ?? ''} />}
    {t === 'sklinear' && <>{In({ k: 'nx', l: 'Copies across' })}{In({ k: 'dx', l: 'Spacing across' })}{In({ k: 'ny', l: 'Copies up' })}{+o.ny > 1 && In({ k: 'dy', l: 'Spacing up' })}</>}{t === 'skcircular' && <>{In({ k: 'n', l: 'Copies' })}{In({ k: 'angle', l: 'Total angle' })}</>}
    {(t === 'sklinear' || t === 'skcircular') && <button type="button" class="go" onClick={() => sk.commitPattern()}>Add pattern</button>}
    <label class="c"><input type="checkbox" checked={sk.showCons} onChange={() => { sk.showCons = !sk.showCons; app.vp.invalidate(); app.bump(); }} /> Show constraints</label>
    <p class="dof">{!sk.s.ents.length ? t === 'image' ? 'Trace it with the other tools. They leave the picture alone.' : t === 'select' ? 'Pick a tool to start drawing.' : 'Nothing drawn yet.' : sk.an.dof === 0 ? 'Fully defined' : `Under-defined. ${sk.an.dof} ${sk.an.dof === 1 ? 'way' : 'ways'} it can still move.`}</p></section>;
}
const sketchHint = (app: App) => app.allPlanes().some(p => app.planeShown(p)) ? 'Pick a plane or a flat face to sketch on' : 'Pick a flat face, or a plane in the list on the left';
/** How big things look. The view has no perspective, so one number holds everywhere: at 100%, 1 mm covers 1 mm of a screen with the usual 96 dots per inch. */
const LIFE = 25.4 / 96, zoomText = (scale: number) => { const z = LIFE / scale * 100; return (z >= 10 ? Math.round(z).toLocaleString('en') : String(+z.toPrecision(2))) + '%'; };
function Zoom({ app }: { app: App }) {
  const ref = useRef<HTMLButtonElement>(null); // written straight to the page, because the view moves far more often than the rest is drawn
  useEffect(() => { let last = ''; const f = () => { const t = app.vp ? zoomText(app.vp.scale) : ''; if (t !== last && ref.current) ref.current.textContent = 'Zoom ' + (last = t); }; app.onZoom = f; f(); return () => { app.onZoom = () => {}; }; }, []);
  const tip = 'At 100% the model is about life size on a typical screen. Click to go to 100%.'; return <button type="button" class="zoom" ref={ref} title={tip} onClick={() => app.vp.zoom(LIFE / app.vp.scale)} />;
}
function Status({ app }: { app: App }) {
  const m = app.mode, t = app.held ? `${show(app.held)}, then…` : app.sk ? app.sk.hint : m.k === 'sketch' ? sketchHint(app) : m.k === 'feature' ? (m.field ? pickDef(m.draft, m.field).empty : '') : app.info() || (app.asm && app.items.length ? 'Drag a part to move it. Pick one for arrows and arcs' : app.doc.features.length ? 'Right-drag to rotate, middle-drag to pan, scroll to zoom' : ''); const n = Object.keys(app.errors).length;
  return <footer class="status"><Version /><span>{t}</span><span class="grow" />{n > 0 && m.k === 'idle' && <span class="bad">{n} {n === 1 ? 'feature needs' : 'features need'} attention</span>}<Zoom app={app} /></footer>;
}
function Menu({ app }: { app: App }) {
  const ref = useRef<HTMLDivElement>(null), m = app.menu!, [p, setP] = useState([m.x, m.y]), [sub, setSub] = useState<string | null>(null); const close = () => { app.menu = null; app.bump(); };
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); setP([Math.min(m.x, innerWidth - r.width - 6), Math.min(m.y, innerHeight - r.height - 6)]); }, [m]); useEffect(() => { const f = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); }; addEventListener('pointerdown', f, true); return () => removeEventListener('pointerdown', f, true); }, []);
  // the first item takes the focus when the menu was opened from the keyboard
  useEffect(() => { if (document.activeElement?.matches('button')) ref.current!.querySelector<HTMLElement>('button:enabled')?.focus(); }, [m]);
  const keys = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement, box = el.closest('[role=menu]')!, l = [...box.querySelectorAll<HTMLElement>(':scope > button:enabled, :scope > .sub > button:enabled')], i = l.indexOf(el), to = (n?: HTMLElement | null) => { e.preventDefault(); e.stopPropagation(); n?.focus(); };
    if (e.key === 'ArrowDown') to(l[(i + 1) % l.length]); else if (e.key === 'ArrowUp') to(l[(i - 1 + l.length) % l.length]); else if (e.key === 'ArrowRight' && el.ariaHasPopup) { setSub(el.dataset.k!); to(); setTimeout(() => el.parentElement!.querySelector<HTMLElement>('.sub > .menu > button:enabled')?.focus()); }
    else if (e.key === 'ArrowLeft' && box !== ref.current) { to(box.parentElement!.querySelector('button')); setSub(null); }
  };
  const list = (l: MenuItem[], top = true): ComponentChildren => l.filter(i => !(i.edits && app.viewing)).map(i => i.sep ? <hr /> : i.sub ? <div class="sub" onPointerEnter={() => !i.off && setSub(i.label)}><button type="button" role="menuitem" data-k={i.label} aria-haspopup="menu" aria-expanded={sub === i.label} disabled={i.off} onClick={e => { setSub(i.label); if (!e.detail) { const p = (e.currentTarget as HTMLElement).parentElement!; setTimeout(() => p.querySelector<HTMLElement>('.sub > .menu > button:enabled')?.focus()); } }}>{i.label}<kbd><Icon n="down" s={14} /></kbd></button>{sub === i.label && <div class="menu" role="menu" aria-label={i.label}>{list(i.sub, false)}</div>}</div>
    : <button type="button" role="menuitem" disabled={i.off} onPointerEnter={() => top && setSub(null)} onClick={() => { close(); i.act?.(); app.bump(); }}>{i.label}{i.key && <kbd>{i.key}</kbd>}</button>);
  return <div class="menu" role="menu" ref={ref} onKeyDown={keys} style={{ left: p[0] + 'px', top: p[1] + 'px' }}>{m.colours && <div class="swatches">{m.colours.map(c => <button type="button" aria-label={`Colour ${c}`} style={{ background: c }} onClick={() => { close(); m.pick!(c); }} />)}<label class="own"><input type="color" value={m.colour} aria-label="Any colour" ref={e => { if (e) e.onchange = () => { close(); m.pick!(e.value); }; }} />Any colour</label></div>}{list(m.items)}</div>;
}
// ---------- keyboard ----------
const VIEWS = ['front', 'back', 'left', 'right', 'top', 'bottom', 'iso'] as const, FLIPS = ['plane', 'extrude', 'revolve', 'linear', 'hole', 'draft', 'chamfer'];
/** Does what a shortcut stands for. */
function act(app: App, id: string) {
  const sk = app.sk, m = app.mode, idle = m.k === 'idle'; if (VIEWS.includes(id as any)) { app.vp.view(id as typeof VIEWS[number]); return; }
  switch (id) {
    case 'help': app.show('help'); return; case 'measure': app.toggleMeasure(); return; case 'variables': app.sheet = !app.sheet; app.bump(); return; case 'clear': app.clearSel(); return;
    case 'bar': { const [, , x, y] = (app as any).pointer(); app.bar = app.bar ? null : { x, y }; app.bump(); return; }
    case 'fit': app.vp.fit(); return; case 'normal': normal(app); return; case 'zoomout': app.vp.zoom(1.25); return; case 'zoomin': app.vp.zoom(.8); return;
    case 'planes': app.togglePlanes(); return; case 'sketches': app.showSketches = !app.showSketches; app.refresh(); return; case 'isolate': if (app.isolated) app.endIsolate(); else isolate(app); return;
    case 'showall': app.isolated = null; app.hiddenParts.clear(); app.refresh(); app.bump(); return; case 'hide': if (app.hover?.t === 'part' || app.hover && 'body' in app.hover) { const b = app.hover.t === 'part' ? app.hover.id : app.hover.body; app.setHover(null); app.togglePart(b); } return;
    case 'flip': if (m.k === 'feature' && FLIPS.includes(m.draft.type)) app.edit({ flip: !(m.draft as any).flip } as any); return; case 'dimension': if (sk) app.setTool(id); else if (idle) app.dimension(); return;
  }
  if (sk && SKETCH.flat(2).some(t => t.id === id)) app.setTool(id); else if (sk || idle) app.start(id as Feature['type']);
}
function useKeys(app: App) {
  // after a mouse click on a button, the keyboard belongs to the model again
  useEffect(() => { const f = (e: MouseEvent) => { if (e.detail > 0) { const b = (e.target as HTMLElement).closest('button'); b?.blur(); if ((e.target as HTMLElement).matches('input[type=checkbox]')) (e.target as HTMLElement).blur(); } }; addEventListener('click', f); return () => removeEventListener('click', f); }, []);
  useEffect(() => { const f = (e: ClipboardEvent) => { const i = [...e.clipboardData?.files ?? []].find(i => /^image\//.test(i.type)); if (i && app.page === 'part' && !(e.target as HTMLElement).closest?.('input,textarea')) { e.preventDefault(); app.addPicture(i); } }; addEventListener('paste', f); return () => removeEventListener('paste', f); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement; if (app.page !== 'part') { if (e.key === 'Escape' && (app.menu || app.page !== 'home') && !el.closest('dialog')) { if (app.menu) { app.menu = null; app.bump(); } else app.back(); } return; } if (el.closest('input,select,textarea,dialog')) return; const c = e.ctrlKey || e.metaKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key; const sk = app.sk, m = app.mode; const done = () => { e.preventDefault(); };
      if (sk?.input) { // keys that arrive before the size box has focus
        const i = sk.input; if (k === 'Enter') { done(); sk.confirmInput(); app.bump(); return; } if (k === 'Tab') { done(); i.typing = false; i.i = (i.i + 1) % i.fields.length; app.bump(); return; } if (e.key.length === 1 && !c) { done(); i.fields[i.i].value = i.typing ? i.fields[i.i].value + e.key : e.key; i.typing = true; app.bump(); return; }
      }
      if (c && k === 'a') { done(); if (sk && sk.tool === 'select') { sk.sel = sk.s.ents.map(e => e.id); app.vp.invalidate(); app.bump(); } return; }
      if (c && !e.shiftKey && k === 'z') { done(); app.undo(); return; } if (c && (k === 'y' || (e.shiftKey && k === 'z'))) { done(); app.redo(); return; } if (c && k === 's') { done(); app.keep(); return; }
      if (k.startsWith('Arrow')) { done(); const [x, y] = k === 'ArrowLeft' ? [-1, 0] : k === 'ArrowRight' ? [1, 0] : k === 'ArrowUp' ? [0, -1] : [0, 1]; if (c && e.shiftKey) { app.vp.pan(x * 40, y * 40); return; } const a = e.shiftKey ? 90 : c ? 5 : 15; if (x) app.vp.spin('y', x * a); else app.vp.spin('x', y * a); return; }
      const press = chord(e); if (!press) return; const held = app.held; if (k === 'Escape') { app.hold(''); app.esc(); return; }
      if (!c && !e.altKey && k === 'Enter') { if (el.closest('button,[role=button]')) return; done(); if (sk && sk.tool !== 'select') { sk.enter(); app.bump(); } else if (m.k !== 'idle') { const t = m.draft.type; if (app.accept_() && e.shiftKey) app.start(t); } return; }
      if (!c && !e.altKey && (k === 'Delete' || k === 'Backspace')) { done(); if (sk) sk.remove(); else if (app.asm) app.dropParts(pickedItems(app).map(i => i.id)); else if (m.k === 'idle' && app.picked) app.remove(app.picked); return; } if (k === ' ' && el.closest('button,[role=button]')) return;
      if (sk && !held && !c && /^[\d.]$/.test(k) && !e.shiftKey && sk.typeSize(k)) { done(); return; }
      const hit = match(held, press, sk ? 'sketch' : m.k === 'idle' ? 'part' : m.k === 'feature' ? 'feature' : 'any'); app.hold(hit.held); if (hit.id || hit.held) done(); if (hit.id) act(app, hit.id); else if (e.key === '?' && !hit.held) app.show('help');
    }; addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);
}
