/** Every action a key can start, the ready-made sets, and the matching of key presses to actions. No page code. */
import { PART, SKETCH } from './tools';
/** Where a key works. home is the page with all projects, and any is anywhere in an open project. The same key can do one thing in a sketch and another outside it. */
export type Where = 'home' | 'any' | 'part' | 'sketch' | 'feature';
export interface Action { id: string; name: string; where: Where; key: string; group: string }
export type KeyMap = Record<string, string>;
export interface KeySet { name: string; keys: KeyMap }
const a = (id: string, name: string, key: string, group: string, where: Where = 'any'): Action => ({ id, name, where, key, group });
const EVERYWHERE = ['extrude', 'revolve', 'dimension'];
export const ACTIONS: Action[] = [
  a('bar', 'Shortcut bar at the pointer', 'S', 'Editing'), a('clear', 'Clear selection', 'Space', 'Editing'), a('flip', 'Flip direction in a feature', 'A', 'Editing', 'feature'), a('measure', 'Measure', '[', 'Editing'), a('variables', 'Variables', 'V', 'Editing', 'part'), a('help', 'Shortcuts and help', 'Shift+/', 'Editing'),
  a('fit', 'Fit to window', 'F', 'View'), a('normal', 'Look straight at the sketch or face', 'N', 'View'), a('zoomout', 'Zoom out', 'Z', 'View'), a('zoomin', 'Zoom in', 'Shift+Z', 'View'),
  ...['Front', 'Back', 'Left', 'Right', 'Top', 'Bottom'].map((n, i) => a(n.toLowerCase(), `${n} view`, `Shift+${i + 1}`, 'View')), a('iso', 'Isometric view', 'Shift+7', 'View'),
  a('planes', 'Show or hide all planes', 'P', 'View'), a('sketches', 'Show or hide sketches', 'Shift+H', 'View'), a('isolate', 'Isolate the picked part', 'I', 'View', 'part'), a('hide', 'Hide the part under the pointer', 'Y', 'View'), a('showall', 'Show all parts', 'Shift+Y', 'View'),
  a('newproject', 'New project', 'N', 'Home page', 'home'),
  ...PART.flat(2).map(t => a(t.id, t.name, t.key ?? '', 'Part tools', EVERYWHERE.includes(t.id) ? 'any' : 'part')), ...SKETCH.flatMap((g, i) => g.flat().map(t => ({ t, i }))).map(({ t, i }) => a(t.id, t.name, t.key ?? '', i === 0 ? 'Drawing in sketches' : i === SKETCH.length - 1 ? 'Constraints' : 'Changing sketches', EVERYWHERE.includes(t.id) ? 'any' : 'sketch')),
];
const BY = new Map(ACTIONS.map(x => [x.id, x]));
export const actionName = (id: string) => BY.get(id)?.name ?? id;

const meet = (p: Where, q: Where) => p === q || (p !== 'home' && q !== 'home' && (p === 'any' || q === 'any'));
const starts = (p: string, q: string) => p === q || q.startsWith(p + ' ');
/** Actions that would fight over this key: the same key, or one that is the beginning of the other. */
export const clashes = (m: KeyMap, id: string, key: string) => key ? ACTIONS.filter(x => x.id !== id && m[x.id] && meet(x.where, BY.get(id)!.where) && (starts(m[x.id], key) || starts(key, m[x.id]))).map(x => x.id) : [];
/** A whole set from a few chosen keys. Everything else keeps its standard key, or Shift with it, where that is still free. */
export function fill(chosen: KeyMap): KeyMap {
  const m: KeyMap = {}; for (const x of ACTIONS) if (typeof chosen[x.id] === 'string') m[x.id] = chosen[x.id];
  for (const alt of [(k: string) => k, (k: string) => /^[A-Z]$/.test(k) ? `Shift+${k}` : '']) for (const x of ACTIONS) if (!m[x.id] && !(x.id in chosen)) { const k = alt(x.key); m[x.id] = k && !clashes(m, x.id, k).length ? k : ''; }
  return m;
}
export interface Ready extends KeySet { id: string; note: string }
export const READY: Ready[] = [
  { id: 'standard', name: 'Standard, like Onshape', note: '', keys: {} },
  // autodesk.com/shortcuts/fusion-360
  { id: 'fusion', name: 'Like Fusion', note: 'From Autodesk’s published list. The Home key for fit to window is our own choice.', keys: { line: 'L', rect: 'R', circle: 'C', trim: 'T', offset: 'O', measure: 'I', use: 'P', construction: 'X', dimension: 'D', extrude: 'E', hole: 'H', fillet: 'F', move: 'M', hide: 'V', bar: 'S', fit: 'Home' } },
  // the SOLIDWORKS default shortcut sheet from Solid Solutions, 2018
  { id: 'solidworks', name: 'Like SOLIDWORKS', note: 'From a published list of its defaults. Some browsers keep Ctrl with a number for switching tabs. Give those views other keys if that happens.', keys: { front: 'Ctrl+1', back: 'Ctrl+2', left: 'Ctrl+3', right: 'Ctrl+4', top: 'Ctrl+5', bottom: 'Ctrl+6', iso: 'Ctrl+7', normal: 'Ctrl+8', fit: 'F', bar: 'S', line: 'L', arct: 'A', zoomout: 'Z', zoomin: 'Shift+Z' } },
  // the command definitions in FreeCAD's own source: Sketcher and Gui
  { id: 'freecad', name: 'Like FreeCAD', note: 'From FreeCAD’s own source code. Many are two or three keys, pressed one after the other. V then F fits the view outside sketches; inside one, V is Vertical.', keys: { point: 'G Y', line: 'G L', arcc: 'G A', arc: 'G 3 A', circle: 'G C', circle3: 'G 3 C', ellipse: 'G E E', rect: 'G R', rectc: 'G V', polygon: 'G P R', slot: 'G S', spline: 'G B B', skfillet: 'G F F', trim: 'G T', extend: 'G Q', use: 'G X', construction: 'G N', skmirror: 'Z S', sklinear: 'Z A', skcircular: 'Z P', offset: 'Z T', dimension: 'D', horizontal: 'H', vertical: 'V', fix: 'K B', coincident: 'C', parallel: 'P', perpendicular: 'N', tangent: 'T', equal: 'E', symmetric: 'S', front: '1', top: '2', right: '3', back: '4', bottom: '5', left: '6', iso: '0', fit: 'V F', normal: 'Q P', hide: 'Space', clear: '' } },
];
export const isKeySet = (s: any): s is KeySet => !!s && typeof s.name === 'string' && !!s.name.trim() && !!s.keys && typeof s.keys === 'object' && Object.values(s.keys).every(k => typeof k === 'string' && k.length < 40);

// ---------- the set in use ----------
let now: KeyMap = fill({});
export const keysNow = () => now;
export const useSet = (id: string, mine: KeySet[]) => { now = fill((READY.find(r => r.id === id) ?? mine.find(s => s.name === id) ?? READY[0]).keys); };
/** How a key is written on screen. */
export const show = (key: string) => key.split(' ').join(', ');
export const keyOf = (id: string) => show(now[id] ?? '');
/** A name with its key, for tooltips. */
export const withKey = (name: string, id: string) => keyOf(id) ? `${name} (${keyOf(id)})` : name;

// ---------- key presses ----------
export interface Press { key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; getModifierState?: (k: string) => boolean }
const CODES: Record<string, string> = { Slash: '/', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Minus: '-', Equal: '=', Backquote: '`', Backslash: '\\' };
/** The name of a key press, such as Shift+S. Empty for Shift, Ctrl and Alt alone. */
export function chord(e: Press): string {
  if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Process', 'Unidentified'].includes(e.key)) return ''; if (e.getModifierState?.('AltGraph') && e.key.length === 1) return e.key;
  const c = /^Key([A-Z])$/.exec(e.code)?.[1], d = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1]; const k = e.key === ' ' ? 'Space' : /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : c ?? d ?? (e.key.length === 1 ? (e.shiftKey || e.altKey ? CODES[e.code] : undefined) ?? e.key : e.key);
  return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + k;
}
/** Keys with one fixed job, and keys the browser never gives to a page. */
export const refused = (k: string): string => /^(Shift\+|Ctrl\+)*(Enter|Escape|Delete|Backspace|Tab|Arrow\w+)$/.test(k) || /^Ctrl\+(Shift\+)?Z$|^Ctrl\+[AYSV]$/.test(k) ? 'always does the same job' : /^Ctrl\+(Shift\+)?[WTN]$|^Alt\+F4$|^F(5|11|12)$/.test(k) ? 'belongs to the browser' : '';
/** Finds what a press means after the ones held so far. */
export function match(held: string, press: string, at: Where, m: KeyMap = now): { id?: string; held: string } {
  const l = ACTIONS.filter(x => m[x.id] && meet(x.where, at)); const look = (k: string) => { const id = l.find(x => m[x.id] === k)?.id; return id ? { id, held: '' } : l.some(x => m[x.id].startsWith(k + ' ')) ? { held: k } : null; };
  return (held ? look(`${held} ${press}`) : null) ?? look(press) ?? { held: '' };
}
