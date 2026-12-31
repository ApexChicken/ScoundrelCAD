// Projects as files in a folder. Plain Node, no Electron, so it can be tested on its own.
// Folders in the app are folders on disk. A project is one file, named after the project, and is written in one piece:
// first beside the old file, then in its place, so a crash or a power cut leaves the old one or the new one.
import fs from 'node:fs/promises'; import path from 'node:path'; import { createHash } from 'node:crypto';
const sha = s => createHash('sha1').update(s).digest('hex'), there = p => fs.stat(p).then(s => s, () => null), pause = ms => new Promise(r => setTimeout(r, ms));
/** A project name as a file name every system accepts. */
export const fileName = n => { let s = n.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '').slice(0, 100).trim(); if (!s || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s)) s = `Project ${s}`.trim(); return s; };
const readJson = async (p, or) => { try { return JSON.parse(await fs.readFile(p, 'utf8')); } catch { return or; } };
/** Virus scanners and sync programs hold files for a moment on Windows, so a busy file is tried again. */
async function swap(from, to) { for (let i = 0; ; i++) try { return await fs.rename(from, to); } catch (e) { if (i > 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; await pause(40 * 2 ** i); } }
export async function writeWhole(file, text) { const tmp = path.join(path.dirname(file), `.${sha(file).slice(0, 8)}.tmp`), h = await fs.open(tmp, 'w'); try { await h.writeFile(text); await h.sync(); } finally { await h.close(); } try { await swap(tmp, file); } catch (e) { await fs.rm(tmp, { force: true }); throw e; } }

/** data is the app's own folder: settings, previews and what is in the trash. ext is the file extension; files with an older one are read too. */
export async function openStore({ data, ext, oldExts = [], defaultRoot }) {
  const TRASH = '.trash', ours = n => [ext, ...oldExts].some(e => n.toLowerCase().endsWith('.' + e)), conf = path.join(data, 'config.json'), book = path.join(data, 'projects.json'), pics = path.join(data, 'previews'); await fs.mkdir(pics, { recursive: true });
  const config = { root: defaultRoot, links: [], ...await readJson(conf, {}) }, notes = await readJson(book, {}); // notes: per project, when it was made and thrown away
  const known = new Map(), cache = new Map(); // known: id to { path, hash }. cache: path to what was read from it
  const keepConfig = () => writeWhole(conf, JSON.stringify(config, null, 1)), keepNotes = () => writeWhole(book, JSON.stringify(notes));
  const inside = p => { const r = path.relative(config.root, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r); }, isTrash = p => inside(p) && path.relative(config.root, p).split(path.sep)[0] === TRASH;
  /** A folder id is its path below the projects folder, with / on every system. */
  const dirOf = id => { if (!id) return config.root; const p = path.join(config.root, ...String(id).split('/')); if (!inside(p) || isTrash(p) || String(id).split('/').some(s => !s || s.startsWith('.'))) throw new Error('That folder is not in your projects folder.'); return p; }, idOf = p => path.relative(config.root, p).split(path.sep).join('/');
  const ready = async () => { try { await fs.mkdir(config.root, { recursive: true }); } catch { throw new Error(`The projects folder can't be opened: ${config.root}`); } };
  async function free(dir, name, not) { for (let n = 1; ; n++) { const p = path.join(dir, `${name}${n > 1 ? ` (${n})` : ''}`); if (not && p.toLowerCase() === not.toLowerCase()) return p; if (!await there(p)) return p; } }
  const freeFile = async (dir, name, not) => { for (let n = 1; ; n++) { const p = path.join(dir, `${fileName(name)}${n > 1 ? ` (${n})` : ''}.${ext}`); if (not && p.toLowerCase() === not.toLowerCase()) return p; if (!await there(p)) return p; } };
  async function read(p) {
    const s = await fs.stat(p), c = cache.get(p); if (c && c.at === s.mtimeMs && c.size === s.size) return c; const text = await fs.readFile(p, 'utf8'); let doc; try { doc = JSON.parse(text); } catch { doc = null; }
    if (!doc || typeof doc !== 'object' || typeof doc.id !== 'string' || typeof doc.name !== 'string') { const bad = { at: s.mtimeMs, size: s.size, bad: true }; cache.set(p, bad); return bad; }
    const base = path.basename(p, path.extname(p)); if (base.replace(/ \(\d+\)$/, '') !== fileName(doc.name) && base !== fileName(doc.name)) doc.name = base; // renamed outside the app
    const r = { at: s.mtimeMs, size: s.size, made: s.birthtimeMs || s.mtimeMs, doc, hash: sha(text) }; cache.set(p, r); return r;
  }
  async function walk(dir, folders, files, depth = 0) {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (e.name === TRASH && !depth) await walk(p, null, files, 9); else if (folders && depth < 8 && !e.name.startsWith('.')) { folders.push({ id: idOf(p), name: e.name, parent: depth ? idOf(dir) : null }); await walk(p, folders, files, depth + 1); } } else if (e.isFile() && !e.name.startsWith('.') && ours(e.name)) files.push(p); }
  }
  async function scan() {
    await ready(); const folders = [], files = [], bad = [], gone = []; await walk(config.root, folders, files); for (const l of config.links) if (await there(l)) files.push(l); else gone.push(l);
    const was = new Map([...known].map(([id, k]) => [k.path, id])), rows = []; files.sort((a, b) => +was.has(b) - +was.has(a) || (a < b ? -1 : 1)); known.clear();
    for (const p of files) { let r; try { r = await read(p); } catch { r = { bad: true }; } if (r.bad) { bad.push(p); continue; } let id = was.get(p) ?? r.doc.id; if (known.has(id)) id = `${r.doc.id}~${sha(p).slice(0, 6)}`; /* a file copied outside the app */ known.set(id, { path: p, hash: r.hash }); rows.push(row(id, p, r)); }
    return { rows, folders, bad };
  }
  const row = (id, p, r) => { const n = notes[id] ?? {}, t = isTrash(p); return { id, name: r.doc.name, at: Math.round(r.at), made: n.made ?? Math.round(r.made), doc: r.doc.id === id ? r.doc : { ...r.doc, id }, folder: t ? n.from ?? null : inside(p) && path.dirname(p) !== config.root ? idOf(path.dirname(p)) : null, ...(t && { trash: n.trash ?? Math.round(r.at) }), path: p, ...(!inside(p) && { outside: true }) }; };
  async function find(id) { let k = known.get(id); if (!k || !await there(k.path)) { await scan(); k = known.get(id); } return k; }
  async function get(id) { const k = await find(id); if (!k) return undefined; const r = await read(k.path); if (r.bad) return undefined; k.hash = r.hash; return row(id, k.path, r); }
  const shift = (from, to) => { for (const k of known.values()) if (k.path.startsWith(from + path.sep)) k.path = to + k.path.slice(from.length); config.links = config.links.map(l => l.startsWith(from + path.sep) ? to + l.slice(from.length) : l); };
  async function relocate(k, to) { if (k.path === to) return; await fs.mkdir(path.dirname(to), { recursive: true }); await swap(k.path, to); if (config.links.includes(k.path)) { config.links = config.links.filter(l => l !== k.path); if (!inside(to)) config.links.push(to); await keepConfig(); } k.path = to; }
  const store = {
    list: async () => { const { rows, folders, bad } = await scan(); return { rows: await Promise.all(rows.map(async r => ({ ...r, ...await readJson(path.join(pics, sha(r.id) + '.json'), {}) }))), folders, bad }; },
    get,
    /** Writes a project. fresh: only when it is worth a new file. Returns where it went. */
    async save(doc, folder = null, fresh = true) {
      await ready(); let k = await find(doc.id); const text = JSON.stringify(doc, null, 1);
      if (!k) { if (!fresh) return null; let dir = config.root; try { dir = dirOf(folder); if (!await there(dir)) dir = config.root; } catch { /* the folder is gone */ } k = { path: await freeFile(dir, doc.name), hash: '' }; notes[doc.id] = { made: Date.now() }; await keepNotes(); }
      else {
        const now = await fs.readFile(k.path, 'utf8').catch(() => null); if (now !== null && sha(now) !== k.hash) { // another program or computer changed it: keep both
          const other = await freeFile(path.dirname(k.path), `${path.basename(k.path, path.extname(k.path))} changed elsewhere`); let d = null; try { d = JSON.parse(now); } catch { /* keep it as it is */ } await writeWhole(other, d ? JSON.stringify({ ...d, id: `d${sha(now).slice(0, 12)}`, name: path.basename(other, path.extname(other)) }, null, 1) : now); store.said = `This project was also changed outside the app. That version is kept beside it as ${path.basename(other)}.`; }
        const base = path.basename(k.path, path.extname(k.path)); if (base.replace(/ \(\d+\)$/, '') !== fileName(doc.name) && base !== fileName(doc.name)) await relocate(k, await freeFile(path.dirname(k.path), doc.name, k.path));
      }
      await writeWhole(k.path, text); k.hash = sha(text); known.set(doc.id, k); cache.delete(k.path); return k.path;
    },
    async patch(id, p) {
      const k = await find(id); if (!k) return; const n = notes[id] ??= {};
      if (p.name) { const r = await read(k.path), doc = { ...r.doc, id, name: p.name }; k.hash = r.hash; await store.save(doc); }
      if (p.trash) { n.from = inside(k.path) && path.dirname(k.path) !== config.root ? idOf(path.dirname(k.path)) : null; n.trash = p.trash; await keepNotes(); await relocate(k, await freeFile(path.join(config.root, TRASH), path.basename(k.path, path.extname(k.path)))); return; }
      if ('trash' in p || 'folder' in p) { let dir = config.root; const to = 'folder' in p ? p.folder : n.from; try { dir = dirOf(to); if (!await there(dir)) dir = config.root; } catch { /* the folder is gone */ } const back = isTrash(k.path); if (back) { delete n.trash; delete n.from; } if (path.dirname(k.path) !== dir) await relocate(k, await freeFile(dir, path.basename(k.path, path.extname(k.path)).replace(/ \(\d+\)$/, ''))); await keepNotes(); }
    },
    async remove(id) { const k = await find(id); if (!k) return; await fs.rm(k.path); known.delete(id); cache.delete(k.path); config.links = config.links.filter(l => l !== k.path); delete notes[id]; await fs.rm(path.join(pics, sha(id) + '.json'), { force: true }); await keepNotes(); await keepConfig(); },
    /** Puts a whole row in, as a backup or a copy has it. */
    async add(r) { const p = await store.save({ ...r.doc, id: r.id, name: r.name }, r.folder ?? null); notes[r.id] = { made: r.made ?? Date.now() }; await keepNotes(); if (r.trash) await store.patch(r.id, { trash: r.trash }); else if (r.at) await fs.utimes(p, new Date(), new Date(r.at)).catch(() => {}); cache.delete(p); },
    thumb: (id, thumbAt, thumb) => writeWhole(path.join(pics, sha(id) + '.json'), JSON.stringify({ thumb, thumbAt })),
    /** Makes, renames or moves a folder. */
    async saveFolder(f) {
      await ready(); const into = dirOf(f.parent), name = fileName(f.name); let from = null; try { from = dirOf(f.id); if (!(await there(from))?.isDirectory()) from = null; } catch { /* a new one */ } if (from && (into === from || into.startsWith(from + path.sep))) throw new Error('A folder cannot go inside itself.');
      if (from && path.join(into, name) === from) return f; const to = await free(into, name, from); if (from) { await swap(from, to); shift(from, to); for (const n of Object.values(notes)) if (n.from === f.id || n.from?.startsWith(f.id + '/')) n.from = idOf(to) + n.from.slice(f.id.length); await keepNotes(); await keepConfig(); cache.clear(); } else await fs.mkdir(to); return { id: idOf(to), name: path.basename(to), parent: f.parent ?? null };
    },
    async deleteFolder(id) { const d = dirOf(id); for (const f of await fs.readdir(d)) if (['.DS_Store', 'desktop.ini', 'Thumbs.db'].includes(f)) await fs.rm(path.join(d, f)); try { await fs.rmdir(d); } catch (e) { if (e.code === 'ENOENT') return; throw new Error('Other files are still in this folder, so it stays.'); } },
    /** A project file that lives somewhere else. It is edited where it is, and listed on the home page. */
    async link(file) { const p = path.resolve(file); if (!inside(p) && !config.links.includes(p)) { config.links.push(p); await keepConfig(); } await scan(); return [...known].find(([, k]) => k.path === p)?.[0] ?? null; },
    pathOf: async id => (await find(id))?.path ?? null,
    get root() { return config.root; }, async setRoot(dir) { config.root = path.resolve(dir); config.links = config.links.filter(l => !inside(l)); known.clear(); cache.clear(); await ready(); await keepConfig(); },
    config, keepConfig, said: '',
  };
  return store;
}
