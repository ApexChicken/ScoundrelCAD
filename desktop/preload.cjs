// The only things the page can ask the desktop program to do.
const { contextBridge, ipcRenderer } = require('electron');
const ask = async (what, ...a) => { const r = await ipcRenderer.invoke('desk', what, ...a); if (r.error) throw new Error(r.error); return r.value; };
const names = ['list', 'get', 'save', 'patch', 'remove', 'add', 'thumb', 'saveFolder', 'deleteFolder', 'where', 'chooseFolder', 'openFolder', 'show', 'page', 'ready', 'said'];
contextBridge.exposeInMainWorld('desk', { ...Object.fromEntries(names.map(n => [n, (...a) => ask(n, ...a)])),
  onOpen: f => { ipcRenderer.on('open', (_, o) => f(o)); }, onClosing: f => { ipcRenderer.on('closing', async () => { let r; try { r = await f(); } catch (e) { r = { error: String(e?.message ?? e) }; } ipcRenderer.send('closed', r); }); } });
