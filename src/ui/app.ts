/** Application state and everything the interface can do to it. */
import { emptySketch, newDoc, uid, type AxisRef, type BodyMesh, type Doc, type Instance, type PartTab, type EdgeInfo, type EvalResult, type Feature, type FeatureType, type Frame, type PlaneRef, type RegionRef, type SketchData, type SketchF, type SkImage, type TopoRef, type Variable, type SpotRef, type PathRef, type V3 } from '../core/types';
import { KernelClient } from '../kernel/client';
import { STD } from '../core/space';
import { fmtLen, PER, type Vars } from '../core/units';
import { evalVars, inUnit, refreshAll, usersOf } from '../core/vars';
import { addTab, assemblyOf, content, copyTab, dropTab, filled as everyTab, mapFeatures, moveTab, openId, openTab, renameTab, setItems, tabsOf, usesOfTab } from '../core/tabs';
import { bringTab } from '../core/bring';
import { boxOf, NO_TURN, placed, type Place } from '../core/place';
import { Mover } from './mover';
import { Puller } from './puller';
import type { Job } from '../kernel/kernel';
import { toWorld, v3 } from '../core/space';
import { partHue, sameSel, Viewport, type Sel, type SelKind } from './viewport';
import { Sketcher } from './sketcher';
import { listRows, loadDoc, saveDoc, saveThumb, type Row } from './storage';
import { desk, saveRest } from './disk';
import { EXT, FORMAT, NAME } from '../core/brand';
import { onSystemTheme, paint, saveSettings, settings, type Settings } from './settings';
import { toDxf } from '../core/dxf';
import { checkDoc, isStep, trimmed, unpack } from '../core/share';
import { ALL, incoming, kindOf, KINDS, type Incoming, type Kind } from '../core/incoming';
import { write3mf, writeObj, type Shown } from '../core/mesh';
import { insidePage } from './files';
import { readPicture } from './images';

export const LABEL: Record<FeatureType, string> = { sketch: 'Sketch', plane: 'Plane', extrude: 'Extrude', revolve: 'Revolve', sweep: 'Sweep', loft: 'Loft', hole: 'Hole', fillet: 'Fillet', chamfer: 'Chamfer', draft: 'Draft', shell: 'Shell', mirror: 'Mirror', linear: 'Linear pattern', circular: 'Circular pattern', combine: 'Combine', split: 'Split', move: 'Transform', drop: 'Delete part', import: 'Import' };
interface PickDef { kinds: SelKind[]; many: boolean; label: string; empty: string }
const flat = (label: string): PickDef => ({ kinds: ['plane', 'face'], many: false, label, empty: 'Pick a plane or flat face' }), line = (label: string, empty = 'Pick a line, edge or face'): PickDef => ({ kinds: ['sketchline', 'edge', 'face'], many: false, label, empty });
const PICKS: Record<string, PickDef> = {
  plane: flat('Plane'), base: flat('Plane'), base2: flat('Second plane'), to: { ...flat('Stop at'), empty: 'Pick a face or plane to stop at' }, axis: line('Axis', 'Pick a line, edge or cylinder'), dir: line('Direction'), dir2: line('Second direction'),
  profiles: { kinds: ['region', 'sketchline', 'face'], many: true, label: 'Areas', empty: 'Pick sketch areas or flat faces, or a sketch in the list' }, path: { kinds: ['sketchline', 'edge'], many: true, label: 'Path', empty: 'Pick the lines or edges to follow, or a sketch in the list' }, curve: { kinds: ['sketchline', 'edge'], many: false, label: 'Curve', empty: 'Pick a line, curve or edge' },
  spots: { kinds: ['spot'], many: true, label: 'Hole centres', empty: 'Pick sketch points, or a sketch in the list for all its points' }, edges: { kinds: ['edge', 'face'], many: true, label: 'Edges', empty: 'Pick edges, or a face for all its edges' }, faces: { kinds: ['face'], many: true, label: 'Open faces', empty: 'Pick the faces to open' },
  from: { kinds: ['vertex', 'spot'], many: false, label: 'From', empty: 'Pick a corner or sketch point' }, onto: { kinds: ['vertex', 'spot'], many: false, label: 'To', empty: 'Pick where that point should go' }, about: { kinds: ['vertex', 'spot'], many: false, label: 'Scale about', empty: 'The origin. Pick a point to use that' },
  parts: { kinds: ['part'], many: true, label: 'Parts', empty: 'Pick parts in the view or the list' }, tools: { kinds: ['part'], many: true, label: 'Parts to cut away', empty: 'Pick parts in the view or the list' }, features: { kinds: [], many: true, label: 'Features', empty: 'Pick features in the list' },
};
/** What a field is called, and accepts, in a particular feature. */
export function pickDef(d: Feature, f: string): PickDef {
  const p = PICKS[f], t = d.type, x = (o: Partial<PickDef>) => ({ ...p, ...o });
  if (f === 'plane') return t === 'draft' ? x({ label: 'Neutral plane', empty: 'Pick the plane or face that keeps its size' }) : t === 'split' ? x({ label: 'Split with' }) : t === 'mirror' ? x({ label: 'Mirror plane' }) : p;
  if (f === 'faces' && t === 'draft') return x({ label: 'Faces to tilt', empty: 'Pick the faces to tilt' }); if (f === 'profiles' && t === 'loft') return x({ label: 'Areas, in order', empty: 'Pick each area in order, from one end to the other' });
  if (f === 'parts' && optional(d, f)) return x({ empty: 'All parts. Pick some to use only those' }); if (f === 'parts' && t === 'combine') return x({ label: d.how === 'add' ? 'Parts to join' : 'Parts to keep' }); if (f === 'tools' && t === 'combine' && d.how === 'intersect') return x({ label: 'Overlap with' });
  if (f === 'base' && (!('how' in d) || !d.how || d.how === 'offset')) return x({ label: 'Offset from' }); if (f === 'axis' && t === 'plane') return x({ label: 'Turn about', empty: 'Pick a line or straight edge' }); return p;
}
export const optional = (d: Feature, f: string) => f === 'about' || f === 'parts' && ['mirror', 'linear', 'circular', 'split'].includes(d.type);
/** The pick fields a feature shows right now, in the order they are filled in. */
export function fieldsOf(d: Feature): string[] {
  const rep = (l: string[]) => [...l, (d as any).what === 'feature' ? 'features' : 'parts'];
  switch (d.type) {
    case 'sketch': return ['plane']; case 'plane': return !d.how || d.how === 'offset' ? ['base'] : d.how === 'mid' ? ['base', 'base2'] : d.how === 'angle' ? ['base', 'axis'] : ['curve']; case 'extrude': return d.end === 'face' ? ['profiles', 'to'] : ['profiles']; case 'revolve': return ['profiles', 'axis']; case 'sweep': return ['profiles', 'path']; case 'loft': return ['profiles']; case 'hole': return ['spots'];
    case 'fillet': case 'chamfer': return ['edges']; case 'shell': return ['faces']; case 'draft': return ['plane', 'faces']; case 'mirror': return rep(['plane']); case 'linear': return rep(d.second ? ['dir', 'dir2'] : ['dir']); case 'circular': return rep(['axis']);
    case 'combine': return d.how === 'add' ? ['parts'] : ['parts', 'tools']; case 'split': return ['plane', 'parts']; case 'move': return ['parts', ...({ turn: ['axis'], line: ['dir'], points: ['from', 'onto'], scale: ['about'] } as Record<string, string[]>)[d.how] ?? []]; case 'drop': return ['parts']; case 'import': return [];
  }
}
const filled = (v: any) => Array.isArray(v) ? v.length > 0 : !!v;
export const REPEATS = ['extrude', 'revolve', 'sweep', 'loft', 'hole'];
export type Mode = { k: 'idle' } | { k: 'feature'; draft: Feature; index: number; isNew: boolean; field: string | null } | { k: 'sketch'; draft: SketchF; index: number; isNew: boolean; frame: Frame | null; before: Doc };

/** A feature for parts from a file. */
const importOf = (f: Incoming, from: string) => ({ id: uid('f'), name: 'Import 1', type: 'import' as const, file: uid('x'), from, ...(f.unit && { unit: f.unit }) });
export type PageName = 'home' | 'part' | 'details' | 'settings' | 'help';

export class App {
  doc: Doc = newDoc(); mode: Mode = { k: 'idle' }; result: EvalResult | null = null; pre: EvalResult | null = null; errors: Record<string, string> = {};
  sel: Sel[] = []; hover: Sel | null = null; /** the view was drawn, maybe at another zoom */ onZoom = () => {}; /** what the mouse is over in the list on the left */ lit: string | null = null; picked: string | null = null; sk: Sketcher | null = null; vp!: Viewport; kernel: KernelClient;
  showPlanes = true; showSketches = true; ready = false; fatal: string | null = null; toasts: { id: number; text: string }[] = []; menu: { x: number; y: number; items: MenuItem[]; colours?: string[]; /** the colour now */ colour?: string; pick?: (c: string) => void } | null = null; bar: { x: number; y: number } | null = null; page: PageName = 'part'; /** the page to go back to from settings and help */ from: PageName = 'part'; /** someone else's project, opened to look at */ viewing = false; private viewHash = ''; /** the folder open on the home page, and the one a new project goes into */ homeAt: string | null = null; private folder: string | null = null;
  measuring = false; measured: { gap: { d: number; a: V3; b: V3 } | null; parts: { id: string; volume: number; area: number; c: V3; size: V3 }[] } | null = null; private shown: Doc = this.doc; /** the variables table is open */ sheet = false;
  /** Bodies and features hidden in the view */ hiddenParts = new Set<string>();
  private undoS: Doc[] = []; private redoS: Doc[] = []; private subs = new Set<() => void>(); private queued = false;
  constructor() { this.kernel = new KernelClient(m => this.toast(m)); this.kernel.ready.then(() => { this.ready = true; this.bump(); }, e => { this.fatal = e.message; this.bump(); }); }
  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  bump = () => { if (this.queued) return; this.queued = true; requestAnimationFrame(() => { this.queued = false; this.subs.forEach(f => f()); }); };
  toast = (text: string) => { const id = Math.random(); this.toasts = [...this.toasts.filter(t => t.text !== text), { id, text }].slice(-3); this.bump(); setTimeout(() => { this.toasts = this.toasts.filter(t => t.id !== id); this.bump(); }, 4500); };
  private varMemo: { k: unknown; u: string; r: ReturnType<typeof evalVars> } | null = null;
  get varState() { const { variables: k, unit: u } = this.doc; if (!this.varMemo || this.varMemo.k !== k || this.varMemo.u !== u) this.varMemo = { k, u, r: evalVars(this.doc) }; return this.varMemo.r; }
  get vars(): Vars { return this.varState.vars; }
  get canUndo() { return this.undoS.length > 0 && this.mode.k !== 'feature'; } get canRedo() { return this.redoS.length > 0 && this.mode.k !== 'feature'; }

  // ---------- document ----------
  async boot(vp: Viewport) { this.vp = vp; this.paint(); onSystemTheme(() => this.paint()); addEventListener('hashchange', () => this.route());
    const at = this.address(), id = at.id, inside = insidePage(); if (at.data || (inside && !id)) { this.viewHash = at.data ? location.hash : '#/view'; try { this.openView(at.data ? await unpack(at.data) : checkDoc(inside)); this.vp.view('iso'); return; } catch (e) { this.toast((e as Error).message); location.hash = '#/'; } }
    const all = (await listRows().catch(() => [] as Row[])).filter(r => !r.trash), d = id ? all.find(r => r.id === id)?.doc : settings.start === 'last' ? all[0]?.doc : undefined;
    if (d) { this.doc = d; if (at.page === 'details') this.page = 'details'; } else if (all.length) this.page = 'home'; else this.doc = newDoc(settings.unit, 'Untitled project');
    if (at.page === 'settings' || at.page === 'help') { this.from = this.page; this.page = at.page; } this.link(); this.rebuild(); this.vp.view('iso'); this.bump(); }
  // ---------- home page ----------
  private address(): { page: PageName; id?: string; data?: string } { const h = location.hash, p = /^#\/p\/([^/]+)(\/details)?$/.exec(h), v = /^#\/view(?:\/(.+))?$/.exec(h); if (p) return { page: p[2] ? 'details' : 'part', id: p[1] }; if (v) return { page: 'part', data: v[1] }; return { page: h === '#/settings' ? 'settings' : h === '#/help' ? 'help' : 'home' }; }
  private link() { const p = this.page, h = p === 'home' ? '#/' : p === 'settings' || p === 'help' ? '#/' + p : this.viewing ? this.viewHash : `#/p/${this.doc.id}${p === 'details' ? '/details' : ''}`; if (location.hash !== h) location.hash = h; }
  private async route() {
    const { page, id, data } = this.address(), h = location.hash; if (h.startsWith('#/view')) { if (this.viewing && h === this.viewHash) { this.show('part'); return; } const d = insidePage(); if (!data && !d) { await this.show('home'); return; } if (this.mode.k !== 'idle' && !this.accept_()) { this.link(); return; } await this.saving; try { const doc = data ? await unpack(data) : checkDoc(d); this.viewHash = h; this.openView(doc); } catch (e) { this.toast((e as Error).message); await this.show('home'); } return; }
    if (id && (this.viewing || id !== this.doc.id)) { await this.openStored(id); if (this.page === 'part' && page === 'details') await this.show(page); } else if (page !== this.page) await this.show(page);
  }
  /** Finishes what is open, so another project can be opened. */
  free() { return this.mode.k === 'idle' || this.accept_(); }
  /** Before the desktop program closes: everything finished and written. */
  async settle() { if (!this.viewing && !this.free()) return { unfinished: true }; try { await this.saving; await saveRest(); return {}; } catch (e) { return { error: (e as Error).message }; } }
  /** Ctrl+S. Projects save themselves, so in the desktop program this only says where. */
  async keep() { if (!desk || this.viewing) { this.saveFile(); return; } this.save(); try { await this.saving; const r = await desk.get(this.doc.id); if (r?.path) this.toast(`Saved in ${r.path}`); } catch { /* already said */ } }
  /** Finishes what is open, saves, and shows every project. */
  goHome() { return this.show('home'); }
  /** Goes to a page. Settings and help leave an open sketch or feature as it is; the others finish it first. */
  async show(p: PageName) {
    if ((p === 'home' || p === 'details') && this.mode.k !== 'idle' && !this.accept_()) { this.link(); return; } this.menu = this.bar = null; if (p === 'home' || p === 'details') await this.saving;
    if ((p === 'settings' || p === 'help') && this.page !== 'settings' && this.page !== 'help') this.from = this.page; this.page = p; this.link(); this.bump();
  }
  back() { return this.show(this.page === 'details' ? 'part' : this.from); }
  // ---------- shared projects ----------
  private openView(d: Doc) { this.open(d, null, false, true); }
  /** True, with a word on why, when the open project is only for looking at. */
  private locked() { if (this.viewing) this.toast('This project is view only. Make a copy to change it.'); return this.viewing; }
  /** Your own copy of the open project. */
  async duplicate() { const shared = this.viewing; await this.saving; this.create({ ...this.doc, id: uid('d'), name: shared ? this.doc.name : `${this.doc.name} copy` }); this.toast(shared ? 'This copy is yours. It is with your projects.' : 'You are now in the copy.'); }
  create(d: Doc, folder: string | null = null) { this.open(d, folder); }
  /** Lets go of a project that was thrown away. */
  forget(id: string) { if (this.doc.id === id) { this.doc = newDoc(settings.unit, 'Untitled project'); this.undoS = []; this.redoS = []; this.sel = []; this.rebuild(); } }
  /** Draws the previews that are missing or out of date, one at a time. */
  async fillThumbs(rows: Row[], live: () => boolean, done: () => void) {
    try { await this.kernel.ready; } catch { return; }
    for (const r of rows) { if (!live() || this.page !== 'home') return; if (r.trash || r.thumbAt === r.at) continue; try { const e = assemblyOf(r.doc) ? await this.assembled(r.doc) : await this.kernel.call<EvalResult>('evaluate', { ...r.doc, rollback: undefined }); if (!live()) return; await saveThumb(r.id, r.at, this.picture(r.doc, e)); done(); } catch { /* leave this one without a picture */ } }
  }
  picture(d: Doc, e: EvalResult, w?: number, h?: number) { const sketches = e.bodies.length ? [] : e.sketches.flatMap(s => { const f = d.features.find(f => f.id === s.id); return f?.type === 'sketch' ? [{ id: s.id, frame: s.frame, data: f.data, regions: s.regions }] : []; }); return this.vp.snapshot({ result: e, pickFrom: null, sketches, planes: [], looks: this.looksOf(d, e) }, w, h); }
  // ---------- settings ----------
  private paint() { paint(); if (this.vp) { this.vp.speed = settings.speed; this.vp.recolor(); this.refresh(); } this.bump(); }
  /** Keys pressed so far of a shortcut that takes several. */
  held = ''; private heldTimer = 0;
  hold(k: string) { clearTimeout(this.heldTimer); if (k) this.heldTimer = setTimeout(() => this.hold(''), 1500) as unknown as number; if (k !== this.held) { this.held = k; this.bump(); } }
  prefer(p: Partial<Settings>) { saveSettings(p); this.paint(); }
  // ---------- measuring ----------
  toggleMeasure() { this.measuring = !this.measuring; this.measured = null; this.mKey = ''; if (this.vp) this.marks(); this.bump(); } private mKey = '';
  private remeasure() {
    if (!this.measuring || this.mode.k !== 'idle') { if (this.measured) this.measured = null; return; } const refs = this.sel.map(s => { if (s.t === 'part') return { body: s.id }; if (s.t === 'face' || s.t === 'edge' || s.t === 'vertex') return s.ref; if (s.t === 'spot') { const k = this.result?.sketches.find(k => k.id === s.sketch), f = this.doc.features.find(f => f.id === s.sketch), p = f?.type === 'sketch' ? f.data.pts[s.pt] : undefined; return k && p ? { kind: 'vertex' as const, name: 'v', at: toWorld(k.frame, p) } : null; } return null; });
    const key = JSON.stringify(refs) + (this.result?.ms ?? ''); if (key === this.mKey) return; this.mKey = key; this.measured = null; if (!refs.length || refs.some(r => !r) || (refs.length > 2 && !refs.every(r => 'body' in r!))) return;
    this.kernel.call<NonNullable<App['measured']>>('measure', this.asm ? this.job(this.doc) : this.shown, refs).then(m => { if (this.mKey === key) { this.measured = m; this.vp.invalidate(); this.bump(); } }, () => {});
  }
  private saving: Promise<unknown> = Promise.resolve(); private save() { if (this.viewing) return; this.saving = saveDoc(trimmed(this.doc), this.folder).then(async () => { this.warned = false; if (desk) { const s = await desk.said(); if (s) this.toast(s); } }).catch(e => { if (desk) { this.toast(`Your last change is not saved. ${(e as Error).message}`); return; } if (!this.warned) { this.warned = true; this.toast('This browser is not keeping your work. Use Save to file before you close.'); } }); } private warned = false;
  set(doc: Doc, undo = true) { if (this.locked()) { this.bump(); return; } if (undo) { this.undoS.push(this.doc); if (this.undoS.length > 200) this.undoS.shift(); this.redoS = []; } this.doc = doc; this.save(); this.rebuild(); this.bump(); }
  undo() { this.step(this.undoS, this.redoS); } redo() { this.step(this.redoS, this.undoS); }
  private step(from: Doc[], to: Doc[]) {
    if (this.mode.k === 'feature' || !from.length) return; const d = from.pop()!, was = openId(this.doc); to.push(this.doc); if (openId(d) !== was) this.leave(); this.doc = d; this.save();
    if (this.mode.k === 'sketch') { const m = this.mode, f = d.features.find(f => f.id === m.draft.id) as SketchF | undefined; if (!f || !this.sk) { this.mode = { k: 'idle' }; this.sk = null; } else { m.draft = f; this.sk.load(f.data); } }
    this.sel = []; if (openId(d) !== was) this.arrive(); this.rebuild(); this.bump();
  }
  open(d: Doc, folder: string | null = null, keep = true, viewing = false) { this.viewing = viewing; this.folder = folder; this.page = 'part'; this.measured = null; this.mode = { k: 'idle' }; this.sk = null; this.sel = []; this.undoS = []; this.redoS = []; this.hiddenParts = new Set(); this.isolated = null; this.inserting = false; this.views.clear(); this.evals.clear(); this.doc = d; if (keep) this.save(); this.link(); this.fitNext = true; this.rebuild(); this.bump(); } private fitNext = false;
  async openStored(id: string) { await this.saving; const d = await loadDoc(id); if (d) this.open(d, null, false); else { this.toast('That project is no longer in this browser.'); this.page = 'home'; this.link(); this.bump(); } }
  async readFile(text: string, folder: string | null = null) { try { const d = checkDoc(JSON.parse(text)); const old = await loadDoc(d.id); if (old && JSON.stringify(old) !== JSON.stringify(d)) { d.id = uid('d'); this.toast('A different version of this project is already here, so this opened as a separate one.'); } this.open(d, folder); } catch (e) { this.toast(e instanceof SyntaxError ? `That isn't a ${NAME} file.` : (e as Error).message); } }
  /** Reads what a person opens or drops: a project, or parts from another program as a new project. */
  async openFile(name: string, data: Uint8Array, folder: string | null = null) {
    if (!kindOf(name) && !isStep(new TextDecoder().decode(data.subarray(0, 200)))) return this.readFile(new TextDecoder().decode(data), folder);
    try { const f = await incoming(name, data), x = importOf(f, name); this.open({ ...newDoc(settings.unit, f.title), features: [x], files: { [x.file]: f.text } }, folder); this.brought(f, x.id); } catch (e) { this.toast((e as Error).message); }
  }
  /** What is still to say or ask after an import: pieces that were left out, and the unit when the file doesn't have one. */
  private brought(f: Incoming, id: string) { if (f.note) this.toast(f.note); if (f.unit) this.editFeature(id); }
  /** Asks for a file of one kind, or of any kind. */
  private choose(kind: Kind | undefined, done: (name: string, data: Uint8Array) => void) { const i = document.createElement('input'); i.type = 'file'; i.accept = kind ? KINDS[kind].ext.map(e => '.' + e).join() : ALL; i.onchange = async () => { const f = i.files?.[0]; if (f) done(f.name, new Uint8Array(await f.arrayBuffer())); }; i.click(); }
  chooseImport(kind?: Kind) { this.choose(kind, (n, b) => this.addImport(n, b)); }
  /** Adds the parts of a file to the open part tab, or to a new one when an assembly is open. */
  async addImport(name: string, data: Uint8Array) {
    if (this.locked() || this.mode.k !== 'idle') return; let f: Incoming; try { f = await incoming(name, data); } catch (e) { this.toast((e as Error).message); return; } if (this.locked() || (this.mode as Mode).k !== 'idle') return;
    const x = importOf(f, name); let d = this.doc, tab = false; if (this.asm) { d = addTab(d, 'part'); d = renameTab(d, d.tab!, f.title); tab = true; }
    const at = d.rollback ?? d.features.length, first = !d.features.length; d = { ...d, files: { ...d.files, [x.file]: f.text }, features: [...d.features.slice(0, at), { ...x, name: this.nextName('import') }, ...d.features.slice(at)], ...(d.rollback !== undefined && { rollback: at + 1 }) }; if (tab) this.leave(); this.undoS.push(this.doc); this.redoS = []; this.doc = d; this.save(); if (tab) this.arrive(); else if (first) this.fitNext = true; this.rebuild(); this.bump(); this.brought(f, x.id);
  }
  /** Swaps the file behind an import. Later features find their faces again when the new file is laid out the same way. */
  replaceImport(id: string) { this.choose(undefined, async (name, data) => { let f: Incoming; try { f = await incoming(name, data); } catch (e) { this.toast((e as Error).message); return; } if (this.mode.k !== 'idle') this.cancel(); const n = importOf(f, name); this.set({ ...this.doc, files: { ...this.doc.files, [n.file]: f.text }, features: this.doc.features.map(x => x.id === id && x.type === 'import' ? { ...x, file: n.file, from: name, unit: f.unit && (x.unit ?? f.unit) } : x) }); if (f.note) this.toast(f.note); }); }
  /** How big the parts of an import are, in words. */
  sizeOf(id: string) { const b = this.result?.bodies.filter(b => b.id.startsWith(id + '.')) ?? [], x = b.length ? boxOf(b) : null, u = this.doc.unit; return x && x.hi.map((h, i) => fmtLen(h - x.lo[i], u)).join(' × ') + ' ' + u; }
  /** Shows everything again after a change of size. */ refit() { this.fitNext = true; }
  private download(data: BlobPart, ext: string, type: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = this.doc.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'part'; a.download += '.' + ext; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  saveFile() { this.download(JSON.stringify(trimmed(this.doc), null, 1), EXT, 'application/json'); }
  async exportAs(k: Kind | 'dxf', only?: string) {
    try {
      if (k === 'dxf') { const f = this.doc.features.filter((f): f is SketchF => f.type === 'sketch'), s = f.find(f => f.id === this.picked) ?? f[f.length - 1]; if (!s) { this.toast('There is no sketch to export yet.'); return; } this.download(toDxf(s.data), 'dxf', 'image/vnd.dxf'); return; }
      const vis = only ? [only] : this.result?.bodies.filter(b => this.partShown(b.id)).map(b => b.id), job = this.asm ? this.job(this.doc) : this.doc;
      if (k === 'step' || k === 'stl') { this.download(await this.kernel.call<string | Uint8Array>(k === 'step' ? 'step3d' : 'stl', job, vis) as BlobPart, k, `model/${k}`); return; }
      const l = (await this.kernel.call<(Shown & { id: string })[]>('shown', job, vis)).map((m, i) => ({ ...m, name: this.partName(m.id), color: this.tone(m.id, this.result?.bodies.find(b => b.id === m.id)?.name, i) })); if (k === 'obj') this.download(writeObj(l, NAME), k, 'model/obj'); else this.download(await write3mf(l, NAME) as BlobPart, k, 'model/3mf');
    } catch (e) { this.toast((e as Error).message); }
  }

  // ---------- building ----------
  /** The document as it looks while a feature is being edited: later features wait. */
  private withDraft(draft: Feature, index: number, isNew: boolean): Doc { const f = [...this.doc.features]; if (isNew) f.splice(index, 0, draft); else f[index] = draft; return { ...this.doc, features: f, rollback: index + 1 }; }
  rebuild() {
    if (this.asm) { this.rebuildAssembly(); return; } const m = this.mode; let d = this.doc; if (m.k === 'feature') d = this.withDraft(m.draft, m.index, m.isNew); else if (m.k === 'sketch') d = m.frame ? this.withDraft(m.draft, m.index, m.isNew) : { ...this.doc, rollback: m.index };
    this.shown = d; this.kernel.evaluate(d, r => { if (this.shown !== d) return; if (d === this.doc) this.keepEval(d, r); this.result = r; this.errors = r.errors; if (this.mode.k === 'idle') this.pre = null; if (this.isolated && this.mode.k === 'idle' && !r.bodies.some(b => this.partShown(b.id))) this.isolated = null; this.refresh(); if (this.fitNext) { this.fitNext = false; this.vp.view('iso'); } this.bump(); });
  }
  // ---------- tabs ----------
  /** The assembly that is open, if the open tab is one. */
  get asm() { return assemblyOf(this.doc); }
  /** What each tab looked like when it was left: the view, and what was hidden. */ private views = new Map<string, { cam: ReturnType<Viewport['camera']>; hidden: Set<string> }>();
  private leave() { this.views.set(openId(this.doc), { cam: this.vp.camera(), hidden: this.hiddenParts }); this.mover.cancel(); }
  private arrive() { const v = this.views.get(openId(this.doc)); this.hiddenParts = v?.hidden ?? new Set(); this.isolated = null; this.inserting = false; this.sel = []; this.hover = this.lit = null; this.picked = null; this.result = null; this.errors = {}; if (v) this.vp.camera(v.cam); else { this.fitNext = true; this.vp.view('iso'); } }
  /** Finishes what is open, then opens another tab. Going to a tab is not a change, so undo skips it. */
  goTab(id: string) { if (id === openId(this.doc) || (this.mode.k !== 'idle' && !this.accept_())) return; this.leave(); this.doc = openTab(this.doc, id); this.save(); this.arrive(); this.rebuild(); this.refresh(); this.bump(); }
  private changeTabs(f: (d: Doc) => Doc) { if (this.locked() || (this.mode.k !== 'idle' && !this.accept_())) return false; const d = f(this.doc), moved = openId(d) !== openId(this.doc); if (d === this.doc) return false; if (moved) this.leave(); this.undoS.push(this.doc); this.redoS = []; this.doc = d; this.save(); if (moved) this.arrive(); this.rebuild(); this.refresh(); this.bump(); return true; }
  newTab(type: 'part' | 'assembly') { if (this.changeTabs(d => addTab(d, type)) && type === 'assembly') this.insert(true); }
  copyTab(id: string) { this.changeTabs(d => copyTab(d, id)); } renameTab(id: string, name: string) { this.changeTabs(d => renameTab(d, id, name)); } moveTab(id: string, to: number) { this.changeTabs(d => moveTab(d, id, to)); }
  dropTab(id: string) { const t = tabsOf(this.doc).find(t => t.id === id), n = usesOfTab(this.doc, id); if (t && this.changeTabs(d => dropTab(d, id))) this.toast(`Deleted ${t.name}${n ? ` and its ${n} ${n === 1 ? 'part' : 'parts'} in assemblies` : ''}. Undo brings it back.`); }

  // ---------- assemblies ----------
  puller = new Puller(this); mover = new Mover(this); /** the list of parts to add is open */ inserting = false;
  /** Built part tabs, kept until something in them changes. */ private evals = new Map<string, { f: unknown; v: unknown; u: string; b?: number; r: EvalResult }>();
  private keepEval(d: Doc, r: EvalResult) { this.evals.set(`${d.id}/${openId(d)}`, { f: d.features, v: d.variables, u: d.unit, b: d.rollback, r }); }
  private kept(c: Doc) { const e = this.evals.get(`${c.id}/${openId(c)}`); return e && e.f === c.features && e.v === c.variables && e.u === c.unit && e.b === c.rollback ? e.r : null; }
  /** Builds the part tabs that aren't built yet. True when everything was there already. */
  private need(d: Doc, ids: Iterable<string>): true | Promise<void> { const l = [...ids].flatMap(id => content(d, id) ?? []).filter(c => !this.kept(c)); return !l.length || (async () => { for (const c of l) this.keepEval(c, await this.kernel.call<EvalResult>('evaluate', c)); })(); }
  /** The parts a tab makes, once it has been built. */
  partsIn(tab: string): BodyMesh[] | null { const c = content(this.doc, tab); return (c && this.kept(c)?.bodies) || null; }
  private names(d: Doc, items: Instance[]) {
    const n = new Map<string, number>(), out = new Map<string, { name: string; hue: string; color?: string }>(), kinds: string[] = []; for (const i of items) {
      const t = tabsOf(d).find(t => t.id === i.tab), c = content(d, i.tab), l = c && this.kept(c)?.bodies, b = l?.find(b => b.id === i.part), own = t?.type === 'part' ? t.parts?.[i.part] : undefined, base = own?.name ?? (l?.length === 1 && t ? t.name : `${b?.name ?? 'Missing part'}${t ? `, ${t.name}` : ''}`), k = n.get(base) ?? 0; n.set(base, k + 1);
      const kind = `${i.tab}/${i.part}`; if (!kinds.includes(kind)) kinds.push(kind); out.set(i.id, { name: k ? `${base} (${k + 1})` : base, hue: own?.color ?? partHue('', kinds.indexOf(kind)), color: own?.color });
    } return out;
  }
  private spots = new WeakMap<Instance, { b: BodyMesh; name: string; r: BodyMesh }>();
  private compose(d: Doc): EvalResult {
    const items = assemblyOf(d)?.items ?? [], names = this.names(d, items); return { sketches: [], planes: [], errors: {}, ms: Math.random(), bodies: items.flatMap(i => { const c = content(d, i.tab), b = c && this.kept(c)?.bodies.find(b => b.id === i.part), name = names.get(i.id)!.name; if (!b) return []; const s = this.spots.get(i); if (s && s.b === b && s.name === name) return [s.r]; const r = placed(b, i, i.id, name); this.spots.set(i, { b, name, r }); return [r]; }) };
  }
  /** An assembly that may not be the open one, for its picture. */
  private async assembled(d: Doc) { await this.need(d, new Set(assemblyOf(d)!.items.map(i => i.tab))); return this.compose(d); }
  private rebuildAssembly() {
    const d = this.shown = this.doc, ids = new Set(this.asm!.items.map(i => i.tab)); if (this.inserting) for (const t of tabsOf(d)) if (t.type === 'part') ids.add(t.id);
    const done = () => { if (this.shown !== d || this.doc !== d) return; this.result = this.compose(d); this.pre = null; this.errors = {}; this.refresh(); if (this.fitNext && this.result.bodies.length) { this.fitNext = false; this.vp.view('iso'); } this.bump(); };
    const w = this.need(d, ids); if (w === true) done(); else w.then(done, e => this.toast((e as Error).message));
  }
  /** The open assembly as the geometry engine needs it, to measure and export. */
  private job(d: Doc): Job { const items = assemblyOf(d)!.items, names = this.names(d, items); return { format: FORMAT, version: 2, id: d.id, tab: d.tab, name: d.name, unit: d.unit, features: [], assembly: { docs: Object.fromEntries([...new Set(items.map(i => i.tab))].flatMap(t => { const c = content(d, t); return c ? [[t, c]] : []; })), items: items.map(i => ({ ...i, name: d.parts?.[i.id]?.name ?? names.get(i.id)!.name })) } }; }
  private lookMemo: { d: Doc['parts']; e: unknown; r: Record<string, { color?: string }> } | null = null;
  /** Colours by body. Parts in an assembly take theirs from their own tab until they are given another. */
  private looksOf(d: Doc, e: EvalResult | null): Record<string, { color?: string }> | undefined { const a = assemblyOf(d); if (!a) return d.parts; if (this.lookMemo && this.lookMemo.d === d.parts && this.lookMemo.e === e) return this.lookMemo.r; const r = Object.fromEntries([...this.names(d, a.items)].map(([id, n]) => [id, { color: d.parts?.[id]?.color ?? n.hue }])); this.lookMemo = { d: d.parts, e, r }; return r; }
  /** The colour a part shows in. */
  tone(id: string, raw = '', i = 0) { return (this.asm ? this.looksOf(this.doc, this.result)?.[id]?.color : this.doc.parts?.[id]?.color) ?? partHue(raw, i); }
  get items() { return this.asm?.items ?? []; }
  get missing() { const have = new Set(this.result?.bodies.map(b => b.id)); return this.result ? this.items.filter(i => !have.has(i.id)) : []; }
  setItems(items: Instance[]) { if (this.asm) this.set(setItems(this.doc, items)); }
  insert(open = !this.inserting) { if (!this.asm || (open && this.locked())) return; this.inserting = open; this.rebuild(); this.bump(); }
  /** Adds parts where they were drawn, or beside the ones that are already there. */
  addParts(l: { tab: string; part: string }[]) {
    const fresh: Instance[] = l.map(p => ({ id: uid('n'), ...p, at: [0, 0, 0], turn: NO_TURN })), box = boxOf(l.flatMap(p => this.partsIn(p.tab)?.find(b => b.id === p.part) ?? [])), taken = (dx: number) => this.items.some(i => l.some(p => p.tab === i.tab && p.part === i.part) && v3.dist(i.at, [dx, 0, 0]) < 1e-6 && i.turn[3] === 1);
    let dx = 0; const step = box ? Math.max(1e-3, (box.hi[0] - box.lo[0]) * 1.25) : 25; while (taken(dx)) dx += step; const first = !this.items.length; for (const i of fresh) i.at = [dx, 0, 0]; this.sel = fresh.map(i => ({ t: 'part', id: i.id })); if (first) this.fitNext = true; this.setItems([...this.items, ...fresh]);
  }
  /** The part tabs of another project, built. The model is worked out here, in this browser. */
  async partsOf(d: Doc) { const t = tabsOf(d).filter(t => t.type === 'part'); await this.need(d, t.map(t => t.id)); return t.map(t => ({ tab: t.id, name: t.name, looks: (everyTab(d).find(x => x.id === t.id) as PartTab).parts, bodies: this.kept(content(d, t.id)!)?.bodies ?? [] })); }
  /** Copies a part tab of another project into this one, then adds parts from it. One undo takes back both. */
  async addFrom(d: Doc, tab: string, parts: string[]) {
    if (!this.asm || this.locked()) return; const before = this.doc, r = bringTab(before, d, tab); await this.need(r.doc, [r.tab]); if (this.doc !== before || !this.asm) return;
    this.doc = r.doc; this.addParts(parts.map(part => ({ tab: r.tab, part }))); this.undoS[this.undoS.length - 1] = before; if (r.doc !== before) this.toast(`Copied ${tabsOf(r.doc).at(-1)!.name} into this project as its own tab. Changing the original won't change this copy.`);
  }
  copyParts(ids: string[]) { const src = this.items.filter(i => ids.includes(i.id)); if (!src.length) return; const box = boxOf(this.result!.bodies.filter(b => ids.includes(b.id))), dx = box ? (box.hi[0] - box.lo[0]) * 1.25 : 25, l = src.map((i): Instance => ({ ...i, id: uid('n'), fixed: undefined, at: [i.at[0] + dx, i.at[1], i.at[2]] })), parts = { ...this.doc.parts }; src.forEach((s, k) => { const c = parts[s.id]?.color; if (c) parts[l[k].id] = { color: c }; }); this.sel = l.map(i => ({ t: 'part', id: i.id })); this.set({ ...setItems(this.doc, [...this.items, ...l]), parts }); }
  dropParts(ids: string[]) { if (!ids.length || this.locked()) return; this.sel = []; this.setItems(this.items.filter(i => !ids.includes(i.id))); }
  fixParts(ids: string[], fixed: boolean) { this.setItems(this.items.map(i => ids.includes(i.id) ? { ...i, fixed: fixed || undefined } : i)); }
  /** Puts parts somewhere: the result of a drag, or numbers typed in the panel. */
  place(ids: string[], f: (p: Instance) => Place) { this.setItems(this.items.map(i => ids.includes(i.id) ? { ...i, ...f(i) } : i)); }
  /** Sends the current model, sketches and planes to the view. */
  refresh() {
    if (!this.vp) return; const m = this.mode, r = this.result; const src = m.k === 'feature' && this.pre ? this.pre : r; const live = m.k === 'idle' ? this.doc.features.length : m.index, feats = this.doc.features;
    /* isolating a part hides the planes, but not while one is being picked */ const picking = (m.k === 'sketch' && !m.frame) || (m.k === 'feature' && !!m.field && pickDef(m.draft, m.field).kinds.includes('plane'));
    const show = (f: Feature) => m.k === 'feature' && f.id === m.draft.id ? false : (!f.hidden && this.showSketches && !alone) || (m.k === 'feature' && this.uses(m.draft, f.id)) || (f.type === 'sketch' && m.k === 'feature' && m.field === 'spots' && m.index - 1 === feats.indexOf(f));
    const vis = (e: EvalResult | null) => e && (this.isolated || this.hiddenParts.size) ? this.cut(e) : e, alone = !!this.isolated && m.k === 'idle';
    this.vp.setScene({
      result: vis(r), looks: this.looksOf(this.doc, r), pickFrom: m.k === 'feature' ? vis(this.pre) : null,
      sketches: (src?.sketches ?? []).flatMap(s => { const f = feats.find(f => f.id === s.id) as SketchF | undefined; if (m.k === 'sketch' && s.id === m.draft.id) return []; return f && feats.indexOf(f) < live && (show(f) || f.id === this.lit) ? [{ id: s.id, frame: s.frame, data: f.data, regions: s.regions }] : []; }),
      images: feats.flatMap((f, i) => { if (f.type !== 'sketch' || !f.images?.length || i >= (this.doc.rollback ?? feats.length)) return []; const now = m.k === 'sketch' && f.id === m.draft.id, fr = now ? m.frame : src?.sketches.find(s => s.id === f.id)?.frame; return fr && (now || (i < live && show(f))) ? f.images.map(image => ({ frame: fr, image, src: this.doc.images?.[image.src] ?? '' })) : []; }),
      planes: [...(['top', 'front', 'right'] as const).map(id => ({ id, name: id[0].toUpperCase() + id.slice(1), frame: STD[id] })), ...(src?.planes ?? []).map(p => ({ id: p.id, name: feats.find(f => f.id === p.id)?.name ?? '', frame: p.frame }))].filter(p => ((picking || !alone) && this.planeShown(p.id)) || p.id === this.lit || this.shownSel().some(s => s.t === 'plane' && s.id === p.id)),
    }); this.marks();
  }
  private cutCache = new WeakMap<EvalResult, { k: string; r: EvalResult }>();
  private cut(e: EvalResult) { const off = this.isolated?.hide ?? this.hiddenParts, k = [...off].join(), c = this.cutCache.get(e); if (c?.k === k) return c.r; const r = { ...e, bodies: e.bodies.filter(b => !off.has(b.id)) }; this.cutCache.set(e, { k, r }); return r; }
  marks() { this.remeasure(); this.vp.setMarks([...this.shownSel(), ...(this.sk ? [] : [this.lit, this.mode.k === 'idle' ? this.picked : null].flatMap(i => i ? this.standsFor(i) : []))], this.hover); }
  /** What a row in the list on the left stands for in the view: a plane, a part, a sketch's lines, or the faces a feature made. */
  private standsFor(id: string): Sel[] {
    if (STD[id]) return [{ t: 'plane', id }]; const f = this.doc.features.find(f => f.id === id), r = this.result; if (!f) return [{ t: 'part', id }]; if (f.type === 'plane') return [{ t: 'plane', id }];
    if (f.type === 'sketch') return f.data.ents.filter(e => e.type !== 'point').map(e => ({ t: 'sketchline' as const, sketch: id, ent: e.id })); return (r?.bodies ?? []).flatMap(b => b.faces.filter(x => x.name.startsWith(id + ':')).map(x => ({ t: 'face' as const, ref: { kind: 'face' as const, name: x.name, at: x.at }, body: b.id })));
  }
  /** Lights up what a row in the list stands for. A hidden plane or sketch shows for as long as the mouse is on its row. */
  light(id: string | null) {
    if (id === this.lit) return; const t = id && (STD[id] ? 'plane' : this.doc.features.find(f => f.id === id)?.type), ghost = t === 'plane' ? !this.planeShown(id!) || !!this.isolated : t === 'sketch' ? !this.vp.data.sketches.some(s => s.id === id) : false;
    this.lit = id; if (ghost || this.ghost) { this.ghost = ghost; this.refresh(); } else this.marks();
  }
  private ghost = false;
  private uses(d: Feature, id: string) { return d.type !== 'sketch' && JSON.stringify(d).includes(`"sketch":"${id}"`); }

  // ---------- selection ----------
  private accept(): SelKind[] { const m = this.mode; if (m.k === 'feature') return m.field ? pickDef(m.draft, m.field).kinds : []; if (m.k === 'sketch') return m.frame ? [] : ['plane', 'face']; if (this.asm) return this.measuring ? ['vertex', 'edge', 'face'] : ['part', 'plane']; return [...(this.measuring ? ['spot' as const] : []), 'vertex', 'edge', 'sketchline', 'region', 'face', 'plane']; }
  pickAt(x: number, y: number) { const k = this.accept(); return k.length ? this.vp.pick(x, y, k) : null; }
  edgeAt = (x: number, y: number): EdgeInfo | null => { const s = this.vp.pick(x, y, ['edge']); return s?.t === 'edge' ? this.result?.bodies.find(b => b.id === s.body)?.edges.find(e => e.name === s.ref.name && v3.dist(e.at, s.ref.at) < 1e-4) ?? null : null; };
  setHover(s: Sel | null) { if (s === this.hover || (s && this.hover && sameSel(s, this.hover))) return; this.hover = s; this.marks(); }
  click(s: Sel | null) {
    const m = this.mode; this.menu = null; this.bar = null;
    if (m.k === 'sketch' && !m.frame) { if (s) this.placeSketch(s); return; }
    if (m.k === 'feature') { if (s && m.field) this.toggleField(m.field, s); return; }
    this.picked = null; if (!s) this.sel = []; else { const i = this.sel.findIndex(q => sameSel(q, s)); this.sel = i >= 0 ? this.sel.filter((_, j) => j !== i) : [...this.sel, s]; } this.marks(); this.bump();
  }
  private toRef(field: string, s: Sel): PlaneRef | AxisRef | RegionRef | TopoRef | SpotRef | PathRef | string | null {
    switch (s.t) {
      case 'plane': return { kind: 'plane', id: s.id }; case 'region': return { sketch: s.sketch, ents: s.ents, at: s.at }; case 'part': return s.id; case 'spot': return { sketch: s.sketch, pt: s.pt };
      case 'sketchline': return field === 'profiles' || !s.ent ? { sketch: s.sketch } : field === 'path' || field === 'curve' ? { sketch: s.sketch, ent: s.ent } : { kind: 'sketchline', sketch: s.sketch, ent: s.ent };
      default: return field === 'profiles' ? { sketch: '', face: s.ref } : s.ref;
    }
  }
  private fromRef(field: string, r: any): Sel | Sel[] | null {
    if (!r) return null; if (typeof r === 'string') return { t: 'part', id: r }; const src = this.pre ?? this.result, whole = src?.sketches.find(s => s.id === r.sketch), data = () => (this.doc.features.find(f => f.id === r.sketch) as SketchF | undefined)?.data;
    if (field === 'profiles') { if (r.face) return { t: 'face', ref: r.face, body: '' }; if (r.ents) return { t: 'region', sketch: r.sketch, ents: r.ents, at: r.at }; return whole ? whole.regions.map(g => ({ t: 'region' as const, sketch: r.sketch, ents: g.ents, at: g.at })) : []; }
    if (field === 'spots' || r.pt) { if (r.pt) return { t: 'spot', sketch: r.sketch, pt: r.pt }; const e = data()?.ents ?? [], p = e.filter(e => e.type === 'point'); return (p.length ? p : e.filter(e => !e.cons && (e.type === 'circle' || e.type === 'arc'))).map(e => ({ t: 'spot' as const, sketch: r.sketch, pt: e.p[0] })); }
    if ((field === 'path' || field === 'curve') && !r.kind) return r.ent ? { t: 'sketchline', sketch: r.sketch, ent: r.ent } : (data()?.ents ?? []).filter(e => !e.cons && e.type !== 'point').map(e => ({ t: 'sketchline' as const, sketch: r.sketch, ent: e.id }));
    if (r.kind === 'plane') return { t: 'plane', id: r.id }; if (r.kind === 'sketchline') return { t: 'sketchline', sketch: r.sketch, ent: r.ent }; if (r.kind === 'axis') return null; return { t: r.kind, ref: r, body: '' };
  }
  private shownSel(): Sel[] { const m = this.mode; if (m.k !== 'feature') return this.sel; return fieldsOf(m.draft).filter(f => f !== 'features').flatMap(f => { const v = (m.draft as any)[f]; return (Array.isArray(v) ? v : [v]).flatMap(r => this.fromRef(f, r) ?? []); }); }
  toggleField(field: string, s: Sel) {
    const m = this.mode; if (m.k !== 'feature') return; const r = this.toRef(field, s) as any; if (!r) return; const cur = (m.draft as any)[field] ?? [];
    if (!pickDef(m.draft, field).many) { this.edit({ [field]: r } as any); const l = fieldsOf(m.draft), n = l[l.indexOf(field) + 1]; if (n && !filled((m.draft as any)[n])) this.focusField(n); return; }
    const near = (a: number[] | undefined, b: number[] | undefined) => a === b || (!!a && !!b && a.every((c, i) => Math.abs(c - b[i]) < 1e-4)), topo = (a: any, b: any) => a.name === b.name && a.kind === b.kind && near(a.at, b.at);
    const same = (a: any, b: any): boolean => typeof a === 'string' || typeof b === 'string' ? a === b : a.face || b.face ? !!a.face && !!b.face && topo(a.face, b.face) : a.sketch !== undefined || b.sketch !== undefined ? a.sketch === b.sketch && a.ent === b.ent && a.pt === b.pt && a.ents?.join() === b.ents?.join() && near(a.at, b.at) : topo(a, b);
    if ((cur as any[]).some(q => same(q, r))) { this.edit({ [field]: cur.filter((q: any) => !same(q, r)) } as any); return; } let l = [...cur, r];
    if (r.sketch && !r.kind) { // a whole sketch and single picks from it replace each other
      const part = (q: any) => q.ents || q.ent || q.pt, all = cur.find((c: any) => c.sketch === r.sketch && !part(c));
      if (!part(r)) l = [...cur.filter((c: any) => c.sketch !== r.sketch), r];
      else if (all) { const singles = (this.fromRef(field, all) as Sel[]).map(q => this.toRef(field, q)); l = [...cur.filter((c: any) => c !== all), ...singles.filter(q => !same(q, r))]; }
    } this.edit({ [field]: l } as any);
  }
  clearField(f: string) { const m = this.mode; if (m.k !== 'feature') return; this.edit({ [f]: pickDef(m.draft, f).many ? [] : null } as any); this.focusField(f); }
  focusField(f: string | null) { if (this.mode.k === 'feature') { this.mode = { ...this.mode, field: f }; this.hover = null; this.refresh(); this.bump(); } }
  esc() {
    if (this.menu || this.bar) { this.menu = this.bar = null; this.bump(); return; } const m = this.mode;
    if (m.k === 'sketch') { if (!m.frame) this.cancel(); else this.sk?.escape(); return; } if (m.k === 'feature') { this.cancel(); return; } if (this.asm && this.mover.cancel()) return; if (this.inserting) { this.inserting = false; this.bump(); return; } if (!this.sel.length && this.isolated) { this.endIsolate(); return; } this.sel = []; this.picked = null; this.marks(); this.bump();
  }
  clearSel() { if (this.sk) { this.sk.sel = []; this.vp.invalidate(); } this.sel = []; this.picked = null; this.marks(); this.bump(); }

  // ---------- features ----------
  private nextName(t: FeatureType) { let n = 1; const names = new Set(this.doc.features.map(f => f.name)); while (names.has(`${LABEL[t]} ${n}`)) n++; return `${LABEL[t]} ${n}`; }
  private get end() { return this.doc.rollback ?? this.doc.features.length; }
  private size(mm: number) { return fmtLen(Math.round(mm / PER[this.doc.unit] * 100) / 100 * PER[this.doc.unit], this.doc.unit); }
  start(type: FeatureType) {
    if (this.locked()) return; if (this.asm) { this.toast('Sketches and features go in a part tab. Open one below, or add one with +.'); return; }
    if (this.mode.k === 'sketch') { if (!this.accept_()) return; } else if (this.mode.k === 'feature') return;
    if (type === 'import') { this.chooseImport(); return; }
    if (type === 'sketch') { this.startSketch(); return; }
    const sel = this.sel, base = { id: uid('f'), name: this.nextName(type) }, inch = this.doc.unit === 'in' || this.doc.unit === 'ft', L = (mm: number, i: number) => fmtLen(inch ? i * 25.4 : mm, this.doc.unit); const has = !!this.result?.bodies.length;
    const regs = (): RegionRef[] => { const r = sel.filter(s => s.t === 'region').map(s => this.toRef('profiles', s) as RegionRef); if (r.length) return r; const f = this.doc.features.find(f => f.id === this.picked && f.type === 'sketch'); const fs = sel.filter(s => s.t === 'face'); if (!f && fs.length && type !== 'loft') return fs.map(s => this.toRef('profiles', s) as RegionRef); if (f) return [{ sketch: f.id }]; const sk = sel.find(s => s.t === 'sketchline'); if (sk && type !== 'revolve') return [{ sketch: (sk as any).sketch }]; const last = this.doc.features[this.end - 1]; return last?.type === 'sketch' ? [{ sketch: last.id }] : []; };
    const one = (f: string) => { const s = sel.find(s => PICKS[f].kinds.includes(s.t)); return s ? this.toRef(f, s) as any : null; }; const pickF = this.doc.features.find(f => f.id === this.picked && REPEATS.includes(f.type)), parts = sel.flatMap(s => s.t === 'part' ? [s.id] : []), only = this.result?.bodies.length === 1 ? [this.result.bodies[0].id] : [], paths = (): PathRef[] => sel.flatMap(s => s.t === 'edge' || (s.t === 'sketchline' && s.ent) ? [this.toRef('path', s) as PathRef] : []);
    const rep = { what: pickF ? 'feature' as const : 'part' as const, features: pickF ? [pickF.id] : [], parts, op: 'add' as const }; let d: Feature;
    switch (type) {
      case 'plane': d = { ...base, type, base: one('base'), dist: L(25, 1) }; break;
      case 'extrude': d = { ...base, type, profiles: regs(), op: has ? 'add' : 'new', end: 'blind', depth: L(25, 1) }; break;
      case 'revolve': d = { ...base, type, profiles: regs(), op: has ? 'add' : 'new', axis: one('axis'), full: true, angle: '180' }; break;
      case 'sweep': d = { ...base, type, profiles: sel.some(s => s.t === 'region') || this.picked ? regs() : [], op: has ? 'add' : 'new', path: paths() }; break;
      case 'loft': d = { ...base, type, profiles: sel.some(s => s.t === 'region') ? regs() : [], op: has ? 'add' : 'new' }; break;
      case 'hole': { const sp = sel.flatMap(s => s.t === 'spot' ? [{ sketch: s.sketch, pt: s.pt }] : []), f = this.doc.features.find(f => f.id === this.picked && f.type === 'sketch') ?? this.doc.features[this.end - 1], pts = f?.type === 'sketch' && f.data.ents.some(e => ['point', 'circle', 'arc'].includes(e.type)); d = { ...base, type, spots: sp.length ? sp : pts ? [{ sketch: f.id }] : [], style: 'simple', end: 'all', size: '', dia: L(5, .25), depth: L(10, .5), tip: true, cbDia: L(10, .5), cbDepth: L(5, .25), csDia: L(10, .5), csAngle: '90' }; break; }
      case 'draft': d = { ...base, type, plane: one('plane'), faces: [], angle: '3' }; break;
      case 'combine': d = { ...base, type, how: 'add', parts, tools: [] }; break; case 'split': d = { ...base, type, parts, plane: one('plane') }; break;
      case 'move': d = { ...base, type, parts: parts.length ? parts : only, how: 'shift', dx: L(25, 1), dy: '0', dz: '0', axis: null, angle: '90' }; break; case 'drop': d = { ...base, type, parts }; break;
      case 'fillet': d = { ...base, type, edges: sel.flatMap(s => s.t === 'edge' || s.t === 'face' ? [s.ref] : []), radius: L(3, .125) }; break;
      case 'chamfer': d = { ...base, type, edges: sel.flatMap(s => s.t === 'edge' || s.t === 'face' ? [s.ref] : []), dist: L(2, .0625) }; break;
      case 'shell': d = { ...base, type, faces: sel.flatMap(s => s.t === 'face' ? [s.ref] : []), thick: L(2, .0625) }; break;
      case 'mirror': d = { ...base, type, plane: one('plane'), ...rep }; break;
      case 'linear': d = { ...base, type, ...rep, dir: one('dir'), dist: L(25, 1), count: '2', dir2: null, dist2: L(25, 1), count2: '2' }; break;
      case 'circular': d = { ...base, type, ...rep, axis: one('axis'), angle: '360', count: '4', equal: true }; break;
      default: return;
    }
    this.openFeature(d, this.end, true);
  }
  private async openFeature(draft: Feature, index: number, isNew: boolean) {
    this.sel = []; this.hover = null; const l = fieldsOf(draft), field = l.find(f => !filled((draft as any)[f]) && !optional(draft, f)) ?? l[0]; this.mode = { k: 'feature', draft, index, isNew, field };
    this.bump(); this.rebuild(); const id = draft.id; try { const pre = await this.kernel.call<EvalResult>('evaluate', { ...this.doc, rollback: index }); if (this.mode.k === 'feature' && this.mode.draft.id === id) { this.pre = pre; this.refresh(); } } catch (e) { this.toast((e as Error).message); }
  }
  editFeature(id: string) { if (this.mode.k !== 'idle' || this.locked()) return; const i = this.doc.features.findIndex(f => f.id === id), f = this.doc.features[i]; if (!f) return; if (f.type === 'sketch') this.openSketch(f, i, false); else this.openFeature(structuredClone(f), i, false); }
  edit(patch: Partial<Feature>) { const m = this.mode; if (m.k !== 'feature') return; const old = m.draft; m.draft = { ...m.draft, ...patch } as Feature;
    // cutting from a sketch on a face goes into the part, adding goes away from it
    if (m.isNew && old.type === 'extrude' && m.draft.type === 'extrude' && (old.op === 'remove') !== (m.draft.op === 'remove') && !('flip' in patch)) { const p = m.draft.profiles[0], s = this.doc.features.find(f => f.id === p?.sketch); if (p?.face || (s?.type === 'sketch' && s.plane.kind === 'face')) m.draft.flip = m.draft.op === 'remove'; }
    const l = fieldsOf(m.draft); if (m.field && !l.includes(m.field)) m.field = l.find(f => !filled((m.draft as any)[f]) && !optional(m.draft, f)) ?? l[0]; else if (l.length > fieldsOf(old).length) { const n = l.find(f => !fieldsOf(old).includes(f) && !filled((m.draft as any)[f])); if (n && !optional(m.draft, n)) m.field = n; }
    if (('how' in patch || 'end' in patch || 'what' in patch) && this.vp) this.refresh(); this.rebuild(); this.marks(); this.bump(); }
  /** The green tick: keeps the feature or sketch being edited. */
  accept_(): boolean {
    const m = this.mode; if (m.k === 'idle') return true; if (m.k === 'sketch' && !m.frame) { this.cancel(); return true; }
    if (m.k === 'sketch') { this.sk = null; this.mode = { k: 'idle' }; this.picked = m.draft.id; this.rebuild(); this.bump(); return true; }
    const err = this.errors[m.draft.id]; if (err && m.isNew) { this.toast(err); return false; }
    const d = this.withDraft(m.draft, m.index, m.isNew); delete d.rollback; if (this.doc.rollback !== undefined) d.rollback = this.doc.rollback + (m.isNew ? 1 : 0);
    if (m.isNew && ['extrude', 'revolve', 'sweep', 'loft', 'hole'].includes(m.draft.type)) d.features = d.features.map(f => f.type === 'sketch' && this.uses(m.draft, f.id) ? { ...f, hidden: true } : f);
    this.mode = { k: 'idle' }; this.pre = null; this.picked = null; this.set(d); return true;
  }
  cancel() { const m = this.mode; if (m.k === 'sketch' && m.frame) { this.sk = null; if (this.doc !== m.before) { this.mode = { k: 'idle' }; this.set(m.before); return; } } this.mode = { k: 'idle' }; this.sk = null; this.pre = null; this.sel = []; this.hover = null; this.rebuild(); this.bump(); }
  startSketch() { const f: SketchF = { id: uid('s'), name: this.nextName('sketch'), type: 'sketch', plane: { kind: 'plane', id: 'top' }, data: emptySketch() }; const s = this.sel.find(s => s.t === 'plane' || s.t === 'face'); this.sel = []; this.mode = { k: 'sketch', draft: f, index: this.end, isNew: true, frame: null, before: this.doc }; if (s) this.placeSketch(s); else { this.refresh(); this.bump(); } }
  private frameOf(s: Sel): Frame | null { if (s.t === 'plane') return STD[s.id] ?? this.result?.planes.find(p => p.id === s.id)?.frame ?? null; if (s.t === 'face') return this.result?.bodies.flatMap(b => b.faces).find(f => f.name === s.ref.name && v3.dist(f.at, s.ref.at) < 1e-4)?.frame ?? null; return null; }
  private placeSketch(s: Sel) {
    const m = this.mode; if (m.k !== 'sketch') return; const frame = this.frameOf(s); if (!frame) { this.toast('That face is curved. Pick a flat face or a plane.'); return; } const draft = { ...m.draft, plane: this.toRef('plane', s) as PlaneRef };
    if (m.isNew) { const d = this.withDraft(draft, m.index, true); delete d.rollback; if (this.doc.rollback !== undefined) d.rollback = this.doc.rollback + 1; this.undoS.push(this.doc); this.redoS = []; this.doc = d; this.save(); }
    this.mode = { ...m, isNew: false, draft, frame }; this.enterSketch(draft.data, frame);
  }
  private openSketch(f: SketchF, index: number, isNew: boolean) { const frame = this.result?.sketches.find(s => s.id === f.id)?.frame; if (!frame) { this.toast('Fix the plane of this sketch first: its face no longer exists.'); this.openFeature(structuredClone(f), index, false); return; } this.sel = []; this.mode = { k: 'sketch', draft: f, index, isNew, frame, before: this.doc }; this.enterSketch(f.data, frame); }
  private enterSketch(data: SketchData, frame: Frame) {
    this.sk = new Sketcher(data, frame, { vp: this.vp, unit: () => this.doc.unit, vars: () => this.vars, toast: this.toast, bump: this.bump, edgeAt: this.edgeAt, changed: s => this.sketchChanged(s), images: () => this.pictures, setImages: (l, step, keep) => this.setPictures(l, step, keep), addImage: () => this.choosePicture() }); this.hover = null; this.sk.showCons = settings.showCons; if (settings.square) this.vp.normalTo(frame, false, false); this.rebuild(); this.refresh(); this.bump();
  }
  // ---------- pictures to trace ----------
  private get pictures(): SkImage[] { const m = this.mode; return m.k === 'sketch' ? m.draft.images ?? [] : []; }
  /** Pictures are not part of the shape, so nothing is rebuilt. */
  private setPictures(images: SkImage[], step: boolean, keep: boolean, add?: Record<string, string>) {
    const m = this.mode; if (m.k !== 'sketch') return; if (step) { this.undoS.push(this.doc); if (this.undoS.length > 200) this.undoS.shift(); this.redoS = []; } m.draft = { ...m.draft, images: images.length ? images : undefined };
    this.doc = { ...this.doc, ...(add ? { images: { ...this.doc.images, ...add } } : {}), features: this.doc.features.map(f => f.id === m.draft.id ? m.draft : f) }; if (keep) this.save(); this.refresh(); this.bump();
  }
  choosePicture() { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => { if (i.files?.[0]) this.addPicture(i.files[0]); }; i.click(); }
  /** Puts a picture in the open sketch, in the middle of the view, ready to be placed. */
  async addPicture(f: Blob) {
    if (!this.sk) { if (!this.locked()) this.toast('Open a sketch first, then add the picture to it.'); return; } const sk = this.sk; let p: Awaited<ReturnType<typeof readPicture>>; try { p = await readPicture(f); } catch { this.toast("That file isn't a picture this browser can read."); return; } if (sk !== this.sk) return;
    const w = Math.min(this.vp.w * .6, this.vp.h * .7 / p.ratio) * this.vp.scale, src = uid('i'), id = uid('i'), at = this.vp.onPlane(sk.frame, this.vp.w / 2, this.vp.h / 2) ?? [0, 0]; this.setPictures([...this.pictures, { id, src, at, w, h: w * p.ratio, o: .5 }], true, true, { [src]: p.url }); if (sk.tool !== 'image') sk.setTool('image'); sk.img.sel = id; sk.img.cal = null; this.vp.invalidate(); this.bump();
  }
  private sketchChanged(data: SketchData) { const m = this.mode; if (m.k !== 'sketch') return; m.draft = { ...m.draft, data }; this.undoS.push(this.doc); if (this.undoS.length > 200) this.undoS.shift(); this.redoS = []; this.doc = { ...this.doc, features: this.doc.features.map(f => f.id === m.draft.id ? m.draft : f) }; this.save(); this.rebuild(); }

  // ---------- feature list ----------
  patch(id: string, p: Partial<Feature>) { this.set({ ...this.doc, features: this.doc.features.map(f => f.id === id ? { ...f, ...p } as Feature : f) }); }
    planeShown(id: string) { return this.showPlanes && (STD[id] ? !this.doc.planesOff?.includes(id) : !this.doc.features.find(f => f.id === id)?.hidden); }
  /** Shows or hides planes for this project. With all planes hidden, showing one shows just that one. */
  setPlanes(ids: string[], show: boolean, only = false) {
    const off = new Set(only || !this.showPlanes ? Object.keys(STD) : this.doc.planesOff), hid = (f: Feature) => f.type === 'plane' && (only || !this.showPlanes) ? true : f.hidden; for (const i of ids) show ? off.delete(i) : off.add(i);
    this.showPlanes = true; if (!show) this.lit = null; this.doc = { ...this.doc, planesOff: Object.keys(STD).filter(i => off.has(i)), features: this.doc.features.map(f => { const hidden = f.type === 'plane' && ids.includes(f.id) ? !show : hid(f); return hidden === f.hidden || (!hidden && !f.hidden) ? f : { ...f, hidden }; }) }; if (this.mode.k === 'sketch') this.mode.before = { ...this.mode.before, planesOff: this.doc.planesOff }; /* cancelling a sketch leaves the planes as they are now */ if (!show) this.sel = this.sel.filter(s => s.t !== 'plane'); this.save(); this.refresh(); this.bump();
  }
  allPlanes() { return [...Object.keys(STD), ...this.doc.features.filter(f => f.type === 'plane').map(f => f.id)]; }
  /** P: hides every plane, or shows them all when none are showing. */
  togglePlanes() { const l = this.allPlanes(); if (l.some(i => this.planeShown(i))) { this.showPlanes = false; this.lit = null; this.refresh(); this.bump(); } else this.setPlanes(l, true); }
  // ---------- looking at one part ----------
  isolated: { keep: string[]; hide: Set<string> } | null = null;
  /** Shows only these parts, without planes or sketches, until showAll. */
  isolate(keep: string[]) { const all = this.result?.bodies.map(b => b.id) ?? []; if (!keep.length) return; this.isolated = { keep, hide: new Set(all.filter(i => !keep.includes(i))) }; this.sel = []; this.refresh(); this.vp.fit(); this.bump(); }
  endIsolate() { this.isolated = null; this.refresh(); this.vp.fit(); this.bump(); }
  partShown(id: string) { return this.isolated ? !this.isolated.hide.has(id) : !this.hiddenParts.has(id); }
  /** Showing or hiding is a view change, so it does not rebuild or enter undo. */
  toggleHidden(id: string) { if (this.doc.features.find(f => f.id === id)?.type === 'plane') { this.setPlanes([id], !this.planeShown(id)); return; } this.doc = { ...this.doc, features: this.doc.features.map(f => f.id === id ? { ...f, hidden: !f.hidden } : f) }; this.save(); this.refresh(); this.bump(); }
  togglePart(id: string) { if (this.isolated) { const h = this.isolated.hide; h.has(id) ? h.delete(id) : h.add(id); } else this.hiddenParts.has(id) ? this.hiddenParts.delete(id) : this.hiddenParts.add(id); this.refresh(); this.bump(); }
  remove(id: string) { const i = this.doc.features.findIndex(f => f.id === id); if (i < 0) return; const d = { ...this.doc, features: this.doc.features.filter(f => f.id !== id) }; if (d.rollback !== undefined && i < d.rollback) d.rollback--; if (this.locked()) return; this.picked = null; this.set(d); this.toast(`Deleted ${this.undoS[this.undoS.length - 1].features[i].name}. Undo brings it back.`); }
  reorder(id: string, to: number) { const f = [...this.doc.features], i = f.findIndex(x => x.id === id); if (i < 0) return; const [x] = f.splice(i, 1); f.splice(to > i ? to - 1 : to, 0, x); if (f.some((y, j) => y !== this.doc.features[j])) this.set({ ...this.doc, features: f }); }
  rollTo(n: number) { const d = { ...this.doc }; if (n >= d.features.length) delete d.rollback; else d.rollback = n; if (d.rollback !== this.doc.rollback) this.set(d); }
  clickFeature(id: string) {
    const m = this.mode, f = this.doc.features.find(f => f.id === id)!;
    if (m.k === 'feature') {
      if (f.type === 'sketch' && ['profiles', 'path', 'spots'].includes(m.field ?? '')) this.toggleField(m.field!, { t: 'sketchline', sketch: id, ent: '' });
      else if (m.field === 'features') { const l = (m.draft as any).features as string[]; if (!REPEATS.includes(f.type)) this.toast('Only features that add or remove a shape can be repeated.'); else this.edit({ features: l.includes(id) ? l.filter(i => i !== id) : [...l, id] } as any); }
      else if (f.type === 'plane' && m.field && pickDef(m.draft, m.field).kinds.includes('plane')) this.toggleField(m.field, { t: 'plane', id }); return;
    }
    if (m.k === 'sketch') { if (!m.frame && f.type === 'plane') this.placeSketch({ t: 'plane', id }); return; } this.picked = this.picked === id ? null : id; this.sel = f.type === 'plane' && this.picked ? [{ t: 'plane', id }] : []; this.marks(); this.bump();
  }
  clickPart(id: string) { const m = this.mode; if (m.k === 'feature') { if (m.field && pickDef(m.draft, m.field).kinds.includes('part')) this.toggleField(m.field, { t: 'part', id }); } else if (m.k === 'idle') this.click({ t: 'part', id }); }
  partName(id: string) { return this.doc.parts?.[id]?.name ?? (this.asm ? this.result?.bodies.find(b => b.id === id)?.name : undefined) ?? [...(this.pre?.bodies ?? []), ...(this.result?.bodies ?? [])].find(b => b.id === id)?.name ?? 'Missing part'; }
  /** Names and colours do not change the shape, so nothing is rebuilt. */
  look(ids: string | string[], p: { name?: string; color?: string }) { if (this.locked()) return; const all = { ...this.doc.parts }; for (const id of [ids].flat()) { const n = { ...all[id], ...p }; for (const k of ['name', 'color'] as const) if (!n[k]) delete n[k]; all[id] = n; } this.undoS.push(this.doc); this.redoS = []; this.doc = { ...this.doc, parts: all }; this.save(); this.refresh(); this.bump(); }

  // ---------- variables ----------
  /** Changes variables or the unit, then redraws every sketch that depends on them. */
  private setSizes(d: Doc) { const m = this.mode, n = refreshAll(d); this.set(n); if (m.k === 'sketch') { const f = n.features.find(f => f.id === m.draft.id) as SketchF | undefined; if (f && f !== m.draft) { m.draft = f; this.sk?.load(f.data); } } this.vp?.invalidate(); }
  setVars(variables: Variable[]) { this.setSizes({ ...this.doc, variables }); }
  editVars(d: Doc) { this.setSizes(d); }
  dropVar(id: string) { const v = this.doc.variables?.find(v => v.id === id); if (!v) return; const twin = this.doc.variables!.some(o => o !== v && o.name === v.name), u = twin ? [] : usersOf(this.doc, v.name); if (u.length) { this.toast(`#${v.name} is used by ${u.slice(0, 3).join(', ')}${u.length > 3 ? ` and ${u.length - 3} more` : ''}. Change that first.`); return; } this.setVars(this.doc.variables!.filter(o => o.id !== id)); }
  /** Changes the unit. Sizes already typed keep their unit, so 25 becomes 25 mm and nothing changes shape. */
  setUnit(unit: Doc['unit']) {
    if (this.doc.unit !== unit) this.setSizes(inUnit(this.doc, unit));
  }
  clickPlane(id: string) { this.click({ t: 'plane', id }); }
  /** D outside a sketch opens the picked one, ready to dimension. */
  dimension() { if (this.locked()) return; const f = this.doc.features.find(f => f.id === this.picked) ?? this.doc.features.find(f => f.id === (this.sel[0] as any)?.sketch); if (f?.type === 'sketch') { this.editFeature(f.id); this.setTool('dimension'); } else this.toast('Dimensions go in a sketch. Pick a sketch in the list, then choose Dimension.'); }
  setTool(t: string) { if (this.sk) { this.sk.setTool(t); this.bump(); } }
  info(): string {
    const s = this.sel, u = this.doc.unit; if (!s.length) return ''; const E = (x: Sel) => x.t === 'edge' ? this.result?.bodies.flatMap(b => b.edges).find(e => e.name === x.ref.name && v3.dist(e.at, x.ref.at) < 1e-3) : undefined, F = (x: Sel) => x.t === 'face' ? this.result?.bodies.flatMap(b => b.faces).find(e => e.name === x.ref.name && v3.dist(e.at, x.ref.at) < 1e-3) : undefined;
    if (s.length === 1) { const e = E(s[0]), f = F(s[0]); if (e) return e.kind === 'circle' ? `Round edge, diameter ${fmtLen(e.r! * 2, u, true)}` : `Edge, length ${fmtLen(e.len, u, true)}`; if (f) return `${f.planar ? 'Flat face' : 'Curved face'}, area ${fmtLen(f.area / PER[u], u)} ${u}²`; if (s[0].t === 'vertex') return `Corner at ${s[0].ref.at.map(c => fmtLen(c, u)).join(', ')}`; return ''; }
    if (s.length === 2) { if (s[0].t === 'vertex' && s[1].t === 'vertex') return `Distance ${fmtLen(v3.dist(s[0].ref.at, s[1].ref.at), u, true)}`; const a = F(s[0])?.frame, b = F(s[1])?.frame; if (a && b) { const c = Math.abs(v3.dot(a.n, b.n)); return c > 1 - 1e-9 ? `Distance between faces ${fmtLen(Math.abs(v3.dot(v3.sub(a.o, b.o), a.n)), u, true)}` : `Angle between faces ${(Math.acos(Math.min(1, c)) * 180 / Math.PI).toFixed(2)}°`; } } return `${s.length} selected`;
  }
}
export interface MenuItem { /** changes the project, so it is left out when only viewing */ edits?: boolean; label: string; key?: string; act?: () => void; off?: boolean; sep?: boolean; /** opens to the side */ sub?: MenuItem[] }
