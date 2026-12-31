/** Keeps projects and folders in this browser, or as files in the desktop program (disk.ts). Nothing leaves the computer. */
import { uid, type Doc } from '../core/types';
import { FORMAT, isBackup, isFormat, KEEP, NAME } from '../core/brand';
import { desk, saveLater } from './disk';
export interface Folder { id: string; name: string; parent: string | null }
export interface Row { id: string; name: string; at: number; doc: Doc; made?: number; folder?: string | null; /** when it was put in the trash */ trash?: number; thumb?: string; /** the preview was made at this save */ thumbAt?: number; /** the file, in the desktop program */ path?: string; /** the file is not in the projects folder */ outside?: boolean }
const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open(KEEP, 2);
  r.onupgradeneeded = () => { const d = r.result; for (const s of ['docs', 'folders']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; ok(r.result); }; r.onerror = () => no(r.error); r.onblocked = () => no(new Error(`Close other ${NAME} tabs, then reload.`));
});
let db: Promise<IDBDatabase> | null = null;
/** Runs one transaction; everything in it is kept, or nothing is. */
const tx = async <X>(store: 'docs' | 'folders', mode: IDBTransactionMode, f: (s: IDBObjectStore, done: (x: X) => void) => void): Promise<X> => { const d = await (db ??= open().catch(e => { db = null; throw e; })); return new Promise((ok, no) => { let out: X; const t = d.transaction(store, mode); f(t.objectStore(store), x => { out = x; }); t.oncomplete = () => ok(out); t.onerror = t.onabort = () => no(t.error); }); };
const all = <X>(store: 'docs' | 'folders') => tx<X[]>(store, 'readonly', (s, done) => { const r = s.getAll(); r.onsuccess = () => done(r.result); });
const get = (id: string) => desk ? desk.get(id) : tx<Row | undefined>('docs', 'readonly', (s, done) => { const r = s.get(id); r.onsuccess = () => done(r.result); });
const change = (id: string, f: (r: Row | undefined) => Row | null) => tx<void>('docs', 'readwrite', s => { const r = s.get(id); r.onsuccess = () => { const n = f(r.result); if (n) s.put(n); }; });

/** An untouched new project is not kept, so opening the app does not litter the list. */
const blank = (d: Doc) => !d.tabs && !d.features.length && !d.variables?.length && /^Untitled/.test(d.name);
export const saveDoc = (doc: Doc, folder: string | null = null): Promise<void> => desk ? saveLater(doc, folder, !blank(doc)) : change(doc.id, r => !r && blank(doc) ? null : { made: Date.now(), folder, ...r, id: doc.id, name: doc.name, at: Date.now(), doc });
export const saveThumb = (id: string, at: number, thumb: string) => desk ? desk.thumb(id, at, thumb) : change(id, r => r ? { ...r, thumb, thumbAt: at } : null);
export const patchRow = (id: string, p: Partial<Pick<Row, 'folder' | 'trash' | 'name'>>) => desk ? desk.patch(id, p) : change(id, r => r ? { ...r, ...p, doc: p.name ? { ...r.doc, name: p.name } : r.doc } : null);
/** Files in the projects folder that can't be read. */ export let unread: string[] = [];
export const listRows = async () => (desk ? await desk.list().then(l => { unread = l.bad; return l.rows; }) : await all<Row>('docs')).sort((a, b) => b.at - a.at);
export const loadRow = get;
export const loadDoc = async (id?: string): Promise<Doc | null> => { try { return id ? (await get(id))?.doc ?? null : (await listRows()).find(r => !r.trash)?.doc ?? null; } catch { return null; } };
export const deleteDoc = (id: string) => desk ? desk.remove(id) : tx<void>('docs', 'readwrite', s => { s.delete(id); });
export const addRow = (r: Row) => desk ? desk.add(r) : tx<void>('docs', 'readwrite', s => { s.put(r); });
export const listFolders = async () => (desk ? (await desk.list()).folders : await all<Folder>('folders')).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
/** Returns the folder as it was kept: on disk its id follows its name. */
export const saveFolder = async (f: Folder): Promise<Folder> => desk ? desk.saveFolder(f) : (await tx<void>('folders', 'readwrite', s => { s.put(f); }), f);
export const deleteFolder = (id: string) => desk ? desk.deleteFolder(id) : tx<void>('folders', 'readwrite', s => { s.delete(id); });

export async function backup(mine?: object): Promise<string> { return JSON.stringify({ format: FORMAT + '-backup', version: 1, mine, folders: await listFolders(), projects: (await listRows()).map(({ thumb: _t, thumbAt: _a, path: _p, outside: _o, ...r }) => r) }); }
/** Adds what is in a backup. A project that differs from the one already here comes in as a copy. */
export async function restore(text: string): Promise<{ added: number; same: number; mine?: unknown }> {
  const b = JSON.parse(text); if (!isBackup(b.format) || !Array.isArray(b.projects)) throw new Error(`That isn't a ${NAME} backup.`); let added = 0, same = 0; const rows = b.projects as Row[]; if (rows.some(r => !isFormat(r.doc?.format) || !Array.isArray(r.doc.features) || r.doc.version > 3)) throw new Error('This backup is damaged, or was made by a newer version.');
  const here = await listFolders(), have = new Set(here.map(f => f.id)), ids = new Map<string, string>(), left = ((b.folders ?? []) as Folder[]).filter(f => f.id && f.name);
  while (left.length) { // the outer folders first, since on disk the inner ones go inside them
    const i = Math.max(0, left.findIndex(f => !left.some(x => x.id === f.parent))), [f] = left.splice(i, 1), parent = f.parent ? ids.get(f.parent) ?? null : null; const old = have.has(f.id) ? f : desk ? here.find(x => x.name === f.name && x.parent === parent) : undefined; ids.set(f.id, (old ?? await saveFolder({ id: f.id, name: f.name, parent })).id);
  }
  for (const r of rows) if (r.folder) r.folder = ids.get(r.folder) ?? null;
  for (const r of rows) { const old = await get(r.id); if (old && JSON.stringify({ ...old.doc, id: '' }) === JSON.stringify({ ...r.doc, id: '' })) { same++; continue; } if (old) { const id = uid('d'), name = `${r.name} (backup)`; await addRow({ ...r, id, name, doc: { ...r.doc, id, name } }); } else await addRow(r); added++; } return { added, same, mine: b.mine };
}
