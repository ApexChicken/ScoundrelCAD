/** The pages around the drawing: project details, settings and help. Each has its own address. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Unit } from '../core/types';
import { pack, trimmed } from '../core/share';
import { featureLists, openId, tabsOf } from '../core/tabs';
import type { App } from './app';
import { EquationHelp, Icon } from './bits';
import { desk } from './disk';
import { NAME, VERSION } from '../core/brand';
import { LICENCES, NOTICES } from './licences';
import { canPage, openAny, pageWith, safe, saveAs, saveBackup } from './files';
import { settings, type Settings } from './settings';
import { hardToRead, LOOKS, themeOf, type Look } from './theme';
import { KeyChoice, Shortcuts } from './shortcuts';

export const Mark = ({ s = 26 }: { s?: number }) => <svg class="mark" width={s} height={s} viewBox="1.4 2.6 21 21" aria-hidden="true"><path d="M2.4 19.3 3.9 18.2 11.9 7.3C14.9 3.2 21.3 4.3 21.6 10.2L21.7 13.4 19.6 11.4 17.7 13.4 17.6 10.5C17.5 8.7 16.1 8.5 15.2 9.7L6.9 21 6.3 22.2C4.7 21.7 3.3 20.7 2.4 19.3Z" /></svg>;
/** In the bottom left corner of every page, so an old copy is easy to tell from a new one. */
export const Version = () => <span class="ver" title={`${NAME} ${VERSION}, ${desk ? 'desktop app' : 'browser version'}`}>Version {VERSION}<i>, {desk ? 'desktop' : 'browser'}</i></span>;
/** The units a project can use. */
export const UNITS: { name: string; of: [Unit, string][] }[] = [{ name: 'Metric', of: [['mm', 'Millimetres'], ['cm', 'Centimetres'], ['m', 'Metres']] }, { name: 'Imperial', of: [['in', 'Inches'], ['ft', 'Feet']] }];
export const Units = ({ app }: { app: App }) => <select aria-label="Units" title="This project's units" value={app.doc.unit} disabled={app.mode.k === 'feature' || app.viewing} onChange={e => app.setUnit((e.target as HTMLSelectElement).value as Unit)}>{UNITS.map(g => <optgroup label={g.name}>{g.of.map(([u, n]) => <option value={u} aria-label={n}>{u}</option>)}</optgroup>)}</select>;

/** The frame every page shares: ways out on the left, one sheet on the right. */
export function Page({ app, cls = '', children, rail }: { app: App; cls?: string; children: ComponentChildren; rail?: ComponentChildren }) {
  const at = app.page, sheet = useRef<HTMLElement>(null); useEffect(() => { sheet.current?.focus({ preventScroll: true }); }, []);
  return <div class={`page ${cls}`}><nav class="rail" aria-label="Pages">
    <button type="button" class="logo" aria-label={`${NAME}, all projects`} onClick={() => app.goHome()}><Mark /><b>{NAME}</b></button>
    {rail ?? <><button type="button" class="nav back" onClick={() => app.back()}><Icon n="back" s={18} /><span>{app.from === 'home' && at !== 'details' ? 'Back to projects' : `Back to ${app.doc.name}`}</span></button><button type="button" class="nav" onClick={() => app.goHome()}><Icon n="home" s={18} /><span>All projects</span></button></>}
    <span class="grow" /><a class={`nav ${at === 'settings' ? 'on' : ''}`} href="#/settings" aria-current={at === 'settings' ? 'page' : undefined}><Icon n="gear" s={18} /><span>Settings</span></a><a class={`nav ${at === 'help' ? 'on' : ''}`} href="#/help" aria-current={at === 'help' ? 'page' : undefined}><Icon n="help" s={18} /><span>Shortcuts and help</span></a><Version /></nav>
    <main class="paper" ref={sheet} tabIndex={-1}>{children}</main></div>;
}

const FIXED: [string, string][] = [['Enter', 'Accept'], ['Shift+Enter', 'Accept and start the same feature again'], ['Esc', 'Cancel or step back'], ['Delete', 'Delete'], ['Ctrl+Z, Ctrl+Y', 'Undo, redo'], ['Ctrl+S', desk ? 'Save now (projects also save themselves)' : 'Save to file'], ['Ctrl+A', 'Select all in a sketch'], ['Shift', 'Hold while drawing to turn snapping off'], ['Arrows', 'Turn 15° (Shift 90°, Ctrl 5°)'], ['Ctrl+Shift+Arrows', 'Pan']];
const MOUSE: [string, string][] = [['Right-drag', 'Rotate'], ['Alt + right-drag', 'Rotate, staying level'], ['Middle-drag', 'Pan (or Ctrl + right-drag)'], ['Scroll up', 'Zoom in at the pointer'], ['Click', 'Select; click again to deselect'], ['Drag right', 'Select what is fully inside'], ['Drag left', 'Select what it touches'], ['Right-click', 'Menu, or finish the current tool']];
export function HelpPage({ app }: { app: App }) {
  const Keys = ({ t, l }: { t: string; l: [string, string][] }) => <section><h2>{t}</h2><dl>{l.map(([k, v]) => <div><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>;
  return <Page app={app}><h1>Shortcuts and help</h1><Shortcuts app={app} /><div class="keys two-up"><Keys t="Mouse" l={MOUSE} /><Keys t="Keys that never change" l={FIXED} /></div>
    <section class="prose"><h2>Equations</h2><EquationHelp /></section><section class="prose"><h2>About</h2><p>{NAME} is free software under the GNU GPL, version 3 or later, with no warranty. What you design with it is yours, including to sell. It uses Open CASCADE Technology (LGPL 2.1), three.js and Preact (MIT) and the Barlow typeface (OFL).</p></section>
    <section class="prose legal" id="licences"><h2>Licences and notices</h2><details><summary>What {NAME} is built with</summary><pre tabIndex={0}>{NOTICES}</pre></details>{LICENCES.map(([name, text]) => <details key={name}><summary>{name}</summary><pre tabIndex={0}>{text}</pre></details>)}</section></Page>;
}

const PARTS_OF: [keyof Look, string, string][] = [['accent', 'Accent', 'Buttons, active tools and sketch lines'], ['picked', 'Picked', 'Whatever you have selected'], ['frame', 'Frame', 'Behind the toolbar and lists'], ['panel', 'Panels', 'Dialogs, menus and boxes'], ['sheet', 'Drawing area', 'Behind the model, and these pages'], ['text', 'Text', 'Words and icons']];
const same = (a: Look, b: Look) => (Object.keys(a) as (keyof Look)[]).every(k => a[k].toLowerCase() === b[k]?.toLowerCase());
function CustomTheme({ app }: { app: App }) {
  const l = settings.look, mine = settings.looks, set = (look: Look) => app.prefer({ look }), hard = hardToRead(l), [name, setName] = useState(''), n = name.trim(), taken = mine.some(m => m.name === n), cur = mine.find(m => same(m.look, l));
  const save = (e: Event) => { e.preventDefault(); if (!n) return; const t = { name: n, look: { ...l } }; app.prefer({ looks: taken ? mine.map(m => m.name === n ? t : m) : [...mine, t] }); setName(''); app.toast(`Theme ${n} saved.`); };
  const Mini = ({ v }: { v: Look }) => <span class="mini" style={{ background: v.frame }}><i style={{ background: v.sheet, borderColor: themeOf(v).canvas.planeLine }}><b style={{ background: v.accent }} /><b style={{ background: v.picked }} /></i></span>;
  return <div class="look"><div class="looks" role="group" aria-label="Start from">{Object.entries(LOOKS).map(([n, v]) => <button type="button" aria-label={`Start from ${n}`} onClick={() => set({ ...v })}><Mini v={v} />{n}</button>)}</div>
    {mine.length > 0 && <><h3>Your themes</h3><div class="looks" role="group" aria-label="Your themes">{mine.map(m => <div class={`mine ${m === cur ? 'on' : ''}`} key={m.name}><button type="button" aria-label={`Use ${m.name}`} aria-pressed={m === cur} onClick={() => set({ ...m.look })}><Mini v={m.look} /><span>{m.name}</span></button><button type="button" class="x" aria-label={`Delete theme ${m.name}`} title="Delete" onClick={() => app.prefer({ looks: mine.filter(x => x !== m) })}><Icon n="close" s={14} /></button></div>)}</div></>}
    <div class="colours">{PARTS_OF.map(([k, n, d]) => <label key={k}><input type="color" aria-label={n} value={l[k]} onInput={e => set({ ...settings.look, [k]: (e.target as HTMLInputElement).value })} /><span><b>{n}</b><small>{d}</small></span></label>)}</div>
    {hard.length > 0 && <p class="hint" role="status">The text is hard to read on {hard.join(' and ')}. Pick colours that are further apart.</p>}
    <form class="savelook" onSubmit={save}><input class="find" aria-label="Theme name" placeholder="Name for this theme" maxLength={40} value={name} onInput={e => setName((e.target as HTMLInputElement).value)} /><button type="submit" class="plain" disabled={!n}>{taken ? 'Replace theme' : 'Save theme'}</button></form></div>;
}
const Opt = ({ l, note, children }: { l: string; note?: string; children: ComponentChildren }) => <div class="opt"><div><b>{l}</b>{note && <p>{note}</p>}</div>{children}</div>;
export function SettingsPage({ app }: { app: App }) {
  const file = useRef<HTMLInputElement>(null), s = settings, set = (p: Partial<Settings>) => app.prefer(p), Pick = ({ l, k, o }: { l: string; k: keyof Settings; o: [string, string][] }) => <div class="seg" role="radiogroup" aria-label={l}>{o.map(([v, n]) => <button type="button" role="radio" aria-checked={String(s[k]) === v} class={String(s[k]) === v ? 'on' : ''} onClick={() => set({ [k]: typeof s[k] === 'number' ? +v : typeof s[k] === 'boolean' ? v === 'true' : v } as any)}>{n}</button>)}</div>, yes: [string, string][] = [['true', 'On'], ['false', 'Off']];
  return <Page app={app}><h1>Settings</h1><div class="opts">
    <h2>General</h2>
    <Opt l="Theme">{Pick({ l: 'Theme', k: 'theme', o: [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark'], ['custom', 'Custom']] })}</Opt>
    {s.theme === 'custom' && <CustomTheme app={app} />}
    <Opt l={`When ${NAME} opens`}>{Pick({ l: `When ${NAME} opens`, k: 'start', o: [['home', 'Show projects'], ['last', 'Open the last one']] })}</Opt>
    <Opt l="Units for new projects" note="Each project keeps its own units. Change them at the top of the project, or in its File menu.">{Pick({ l: 'Units for new projects', k: 'unit', o: [['mm', 'mm'], ['cm', 'cm'], ['m', 'm'], ['in', 'in'], ['ft', 'ft']] })}</Opt>
    <Opt l="Decimal places shown" note="Only changes how sizes are shown, never the model.">{Pick({ l: 'Decimal places shown', k: 'decimals', o: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']] })}</Opt>
    <h2>Keyboard</h2>
    <Opt l="Shortcuts" note="Use a ready-made set or one of your own."><KeyChoice app={app} /><button type="button" class="plain" onClick={() => app.show('help')}>Change shortcuts</button></Opt>
    <h2>Mouse and view</h2>
    <Opt l="Scrolling up">{Pick({ l: 'Scrolling up', k: 'wheel', o: [['in', 'Zooms in'], ['out', 'Zooms out']] })}</Opt>
    <Opt l="Rotation speed">{Pick({ l: 'Rotation speed', k: 'speed', o: [['0.6', 'Slow'], ['1', 'Normal'], ['1.6', 'Fast']] })}</Opt>
    <h2>Sketching</h2>
    <Opt l="Face the sketch when it opens">{Pick({ l: 'Face the sketch when it opens', k: 'square', o: yes })}</Opt>
    <Opt l="Snapping while drawing" note="Hold Shift to do the opposite.">{Pick({ l: 'Snapping while drawing', k: 'snap', o: yes })}</Opt>
    <Opt l="Show constraints in new sketches">{Pick({ l: 'Show constraints in new sketches', k: 'showCons', o: yes })}</Opt>
    <h2>Your projects</h2>
    <Opt l="Backup" note={desk ? 'Your projects are ordinary files, so any backup of your computer covers them. This puts all of them in one file, with your themes and shortcut sets.' : 'Projects are kept only in this browser. Clearing its site data removes them, so save a backup now and then. It includes your themes and shortcut sets.'}><button type="button" class="plain" onClick={() => saveBackup().catch(e => app.toast(e.message))}>Save a backup</button><button type="button" class="plain" onClick={() => file.current!.click()}>Restore a backup</button></Opt>
  </div><input ref={file} type="file" accept=".json" hidden onChange={e => { const i = e.target as HTMLInputElement, f = i.files?.[0]; i.value = ''; if (f) openAny(app, f).catch(e => app.toast(e.message)); }} /></Page>;
}

/** One project: what it is, how to share it, and how to take it elsewhere. */
export function DetailsPage({ app }: { app: App }) {
  const { doc, result } = app, [pic, setPic] = useState(''), [link, setLink] = useState(''), [said, setSaid] = useState(false), box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (result && app.vp) try { setPic(app.picture(doc, result, 960, 640)); } catch { /* no picture */ } }, [result, settings.theme]);
  useEffect(() => { let on = true; setSaid(false); pack(doc).then(t => { if (on) setLink(location.href.split('#')[0] + '#/view/' + t); }, () => {}); return () => { on = false; }; }, [doc]);
  const web = /^https?:$/.test(location.protocol), local = /^(localhost|127\.|\[::1\])/.test(location.hostname), n = featureLists(doc).reduce((a, l) => a + l.features.length, 0), b = result?.bodies.length ?? 0;
  const copy = async () => { try { await navigator.clipboard.writeText(link); } catch { box.current!.select(); document.execCommand('copy'); } setSaid(true); };
  return <Page app={app} cls="details"><div class="two"><div class="shotbox">{pic ? <img src={pic} alt={`Preview of ${doc.name}`} /> : <Icon n="cube" s={56} />}</div><div class="facts">
    <input class="title" aria-label="Project name" key={doc.id + doc.name} defaultValue={doc.name} onChange={e => app.set({ ...app.doc, name: (e.target as HTMLInputElement).value.trim() || 'Untitled project' })} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} />
    <dl class="cells"><div><dt>Units</dt><dd><Units app={app} /></dd></div>{tabsOf(doc).length > 1 && <div><dt>Tabs</dt><dd>{tabsOf(doc).length}</dd></div>}<div><dt>Features</dt><dd>{n}</dd></div><div><dt>{tabsOf(doc).length > 1 ? 'Parts in open tab' : 'Parts'}</dt><dd>{b}</dd></div></dl>
    <div class="acts"><button type="button" class="go" onClick={() => app.show('part')}>Open project</button><button type="button" class="plain" onClick={() => app.duplicate()}>Make a copy</button></div>
    <section><h2>Share</h2><p>Whoever you share with can look around, measure and make their own copy. Your project stays as it is.</p>
      {web && <><div class="linkrow"><input ref={box} readOnly aria-label="Share link" value={link} onFocus={e => (e.target as HTMLInputElement).select()} /><button type="button" class="go" disabled={!link} onClick={copy}>{said ? 'Copied' : 'Copy link'}</button></div>
        <p class="hint">{local ? `${NAME} is running on this computer, so this link only opens here. Put ${NAME} on a website to send links to others.` : link.length > 8000 ? `This link is ${Math.round(link.length / 1000)} thousand characters long, and some apps cut long links. Send a file instead if it does not open.` : 'The project is inside the link itself and is not uploaded. Anyone who has the link can open it, as often as they like, and it cannot be taken back.'}{featureLists(doc).some(l => l.features.some(f => f.type === 'sketch' && f.images?.length)) && ' Pictures you traced are left out of the link.'}</p></>}
      {canPage() && <><button type="button" class="plain" onClick={async () => { saveAs(await pageWith({ ...trimmed(doc), id: 'shared' }, doc.name), safe(doc.name) + '.html', 'text/html'); }}>Save as a view-only page</button><p class="hint">One file that opens in any recent browser, with this project and {NAME} inside. Nothing to install, and nothing is uploaded.</p></>}</section>
    <section><h2>Export{tabsOf(doc).length > 1 && ` ${tabsOf(doc).find(t => t.id === openId(doc))?.name}`}</h2><div class="acts"><button type="button" class="plain" disabled={!b} onClick={() => app.exportAs('step')}>STEP</button><button type="button" class="plain" disabled={!b} onClick={() => app.exportAs('3mf')}>3MF</button><button type="button" class="plain" disabled={!b} onClick={() => app.exportAs('stl')}>STL</button><button type="button" class="plain" disabled={!b} onClick={() => app.exportAs('obj')}>OBJ</button><button type="button" class="plain" disabled={!doc.features.some(f => f.type === 'sketch')} onClick={() => app.exportAs('dxf')}>Sketch as DXF</button><button type="button" class="plain" onClick={() => app.saveFile()}>{NAME} file</button></div><p class="hint">STEP keeps exact shapes for other CAD programs. 3MF, STL and OBJ are meshes, where curves become many small flat faces: 3MF or STL for 3D printing, OBJ for 3D art programs. Of these, 3MF also keeps names, colours and the unit, and a {NAME} file keeps every feature editable.</p></section>
  </div></div></Page>;
}
