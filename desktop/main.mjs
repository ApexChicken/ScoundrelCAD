// The desktop program: one window, projects as files, and no network.
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } from 'electron';
import fs from 'node:fs/promises'; import { existsSync, readFileSync } from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), brand = JSON.parse(readFileSync(path.join(here, 'app', 'brand.json'), 'utf8')), mac = process.platform === 'darwin';
app.setName(brand.name); app.setPath('userData', process.env.CAD_DATA ?? path.join(app.getPath('appData'), brand.slug)); if (process.platform === 'win32') app.setAppUserModelId(brand.id);
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);
// Chromium looks for updates to its own parts by itself. This program never goes online, so that is off too
for (const s of ['disable-component-update', 'disable-background-networking', 'disable-domain-reliability', 'no-pings', 'no-proxy-server']) app.commandLine.appendSwitch(s); app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
if (!app.requestSingleInstanceLock()) app.quit();

let win = null, store = null, listening = false; const waiting = [];
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', wasm: 'application/wasm', woff2: 'font/woff2', woff: 'font/woff', svg: 'image/svg+xml', png: 'image/png' };
// the page runs only its own code and can't reach the network. unsafe-eval is for the geometry engine, which writes its own small functions
const POLICY = "default-src 'self'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";
async function serve(req) {
  const root = path.join(here, 'app', 'dist'), p = path.normalize(path.join(root, decodeURIComponent(new URL(req.url).pathname))), f = p === root || p === root + path.sep ? path.join(root, 'index.html') : p; if (!f.startsWith(root + path.sep)) return new Response('', { status: 403 });
  try { return new Response(await fs.readFile(f), { headers: { 'content-type': TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream', 'content-security-policy': POLICY, 'cache-control': 'no-cache' } }); } catch { return new Response('', { status: 404 }); }
}

// ---------- files from outside ----------
const KINDS = ['step', 'stp', '3mf', 'obj', 'stl'], wanted = args => args.filter(a => !a.startsWith('-') && new RegExp(`\\.(${[brand.ext, ...brand.oldExts].join('|')}|${KINDS.join('|')})$`, 'i').test(a) && existsSync(a));
/** Opens a file someone double-clicked. Projects are edited where they are; a STEP, 3MF, OBJ or STL file becomes a new project. */
async function take(file) {
  if (!listening || !store) { waiting.push(file); return; } if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  try { if (!KINDS.includes(path.extname(file).slice(1).toLowerCase())) { const id = await store.link(file); win?.webContents.send('open', id ? { id } : { error: `${path.basename(file)} is damaged or isn't a ${brand.name} project.` }); } else win?.webContents.send('open', { data: await fs.readFile(file), name: path.basename(file) }); } catch (e) { win?.webContents.send('open', { error: e.message }); }
}
app.on('open-file', (e, f) => { e.preventDefault(); take(f); });
app.on('second-instance', (_, args, cwd) => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } wanted(args.slice(1).map(a => a.startsWith('-') ? a : path.resolve(cwd, a))).forEach(take); });

// ---------- what the page may ask for ----------
let line = Promise.resolve(); /** One thing at a time, so two saves never cross. */ const inTurn = f => { const r = line.then(f); line = r.catch(() => {}); return r; };
const actions = {
  ...Object.fromEntries(['list', 'get', 'save', 'patch', 'remove', 'add', 'thumb', 'saveFolder', 'deleteFolder'].map(n => [n, (...a) => inTurn(() => store[n](...a))])),
  where: () => store.root, said: () => { const s = store.said; store.said = ''; return s; },
  async chooseFolder() { const r = await dialog.showOpenDialog(win, { title: 'Where to keep your projects', defaultPath: store.root, properties: ['openDirectory', 'createDirectory'] }); if (r.canceled || !r.filePaths[0]) return null; await inTurn(() => store.setRoot(r.filePaths[0])); return store.root; },
  async openFolder() { const e = await shell.openPath(store.root); if (e) throw new Error(e); },
  async show(id) { const p = await inTurn(() => store.pathOf(id)); if (!p) throw new Error('This project has no file yet. Change something first.'); shell.showItemInFolder(p); },
  page: () => fs.readFile(path.join(here, 'app', 'page.html'), 'utf8'),
  ready() { listening = true; for (const f of waiting.splice(0)) take(f); },
};
ipcMain.handle('desk', async (e, what, ...a) => { if (e.senderFrame !== win?.webContents.mainFrame || !Object.hasOwn(actions, what)) return { error: 'Not allowed.' }; try { return { value: await actions[what](...a) }; } catch (x) { return { error: x.code ? `${x.code === 'ENOSPC' ? 'The disk is full.' : x.code === 'EACCES' || x.code === 'EPERM' ? "This folder can't be written to." : x.message}` : x.message }; } });

// ---------- the window ----------
/** Set by quitting from the menu or the dock, which waits for the window's last save. */ let quitting = false; app.on('before-quit', () => { quitting = true; });
function makeWindow() {
  const b = store.config.window ?? {}; win = new BrowserWindow({ width: b.width ?? 1440, height: b.height ?? 900, x: b.x, y: b.y, minWidth: 760, minHeight: 520, show: false, title: brand.name, backgroundColor: '#e6ebf1', icon: process.platform === 'linux' ? path.join(here, 'app', 'icon.png') : undefined, webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  if (b.full) win.maximize(); win.once('ready-to-show', () => win?.show()); const w = win.webContents;
  w.setWindowOpenHandler(() => ({ action: 'deny' })); w.on('will-navigate', (e, u) => { if (!u.startsWith('app://cad/')) e.preventDefault(); }); w.on('render-process-gone', (_, d) => { if (d.reason !== 'clean-exit') { listening = false; w.reload(); } });
  // everything is written before the window goes
  let sure = false; win.on('close', e => { store.config.window = { ...win.getNormalBounds(), full: win.isMaximized() }; if (sure || !listening) return; e.preventDefault(); if (win.asked) return; win.asked = true; w.send('closing'); });
  ipcMain.removeAllListeners('closed'); ipcMain.on('closed', async (_, r) => {
    const why = r?.error ? `Your last changes could not be saved. ${r.error}` : r?.unfinished ? 'The feature you have open is not finished, so it would be lost.' : ''; if (win) win.asked = false;
    if (why) { const a = await dialog.showMessageBox(win, { type: 'warning', message: why, buttons: ['Go back', 'Close anyway'], defaultId: 0, cancelId: 0 }); if (a.response === 0) { quitting = false; return; } }
    await inTurn(() => store.keepConfig()).catch(() => {}); sure = true; win?.close(); if (quitting) app.quit();
  });
  win.on('closed', () => { win = null; listening = false; }); w.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument) listening = false; }); win.loadURL('app://cad/index.html');
}
app.whenReady().then(async () => {
  protocol.handle('app', serve); const s = session.defaultSession; s.webRequest.onBeforeRequest((d, done) => done({ cancel: !/^(app:\/\/cad\/|blob:|data:|devtools:)/.test(d.url) })); s.setPermissionRequestHandler((_, p, done) => done(p === 'clipboard-sanitized-write'));
  // a Mac needs a menu for copy, paste and quit to work; elsewhere the page has its own
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }] }, { role: 'windowMenu' }]) : null);
  try { store = await openStore({ data: app.getPath('userData'), ext: brand.ext, oldExts: brand.oldExts, defaultRoot: process.env.CAD_PROJECTS ?? path.join(app.getPath('documents'), brand.name) }); } catch (e) { dialog.showErrorBox(brand.name, `${brand.name} can't start: ${e.message}`); app.exit(1); return; }
  waiting.push(...wanted(process.argv.slice(app.isPackaged ? 1 : 2).map(a => a.startsWith('-') ? a : path.resolve(a)))); makeWindow(); app.on('activate', () => { if (!win) makeWindow(); });
});
app.on('window-all-closed', () => { if (!mac) app.quit(); });
