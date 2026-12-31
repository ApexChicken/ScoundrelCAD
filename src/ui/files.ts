/** Saving to and opening from files on this computer. */
import type { App } from './app';
import { addMine, mine } from './settings';
import { backup, restore } from './storage';
import { desk } from './disk';
import { NAME } from '../core/brand';
export const saveAs = (data: string, name: string, type = 'application/json') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
export const safe = (n: string) => n.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'project';
export const saveBackup = async () => saveAs(await backup(mine()), `${NAME.toLowerCase()}-backup-${new Date().toISOString().slice(0, 10)}.json`);
/** Opens a project file, or adds everything in a backup. */
export async function openAny(app: App, f: File, folder: string | null = null) { const b = new Uint8Array(await f.arrayBuffer()), t = f.name.endsWith('.json') ? new TextDecoder().decode(b) : ''; if (!/"format"\s*:\s*"(scoundrel|tenon)-backup"/.test(t.slice(0, 200))) { await app.openFile(f.name, b, folder); return; } const r = await restore(t); addMine(r.mine); app.toast(`${r.added} ${r.added === 1 ? 'project' : 'projects'} added${r.same ? `, ${r.same} already here` : ''}.`); }

// ---------- one-file build: the page can write a copy of itself with a project inside ----------
export const isOneFile = () => !!document.getElementById('engine');
export const insidePage = (): unknown => { const e = document.getElementById('shared'); try { return e ? JSON.parse(e.textContent!) : null; } catch { return null; } };
/** Text for inside a page, where a project's own words can't end the script. */ const inPage = (doc: object) => JSON.stringify(doc).replace(/</g, '\\u003c');
export const canPage = () => isOneFile() || !!desk;
export async function pageWith(doc: object, name: string) {
  if (desk) { const p = new DOMParser().parseFromString(await desk.page(), 'text/html'), s = p.createElement('script'); s.type = 'application/json'; s.id = 'shared'; s.textContent = inPage(doc); p.querySelector('#app')!.after(s); p.title = `${name}, a ${NAME} project`; return '<!DOCTYPE html>\n' + p.documentElement.outerHTML; }
  const r = document.documentElement.cloneNode(true) as HTMLElement; r.removeAttribute('data-theme'); r.removeAttribute('style'); r.querySelector('#app')!.textContent = ''; r.querySelector('#shared')?.remove(); r.querySelector('title')!.textContent = `${name}, a ${NAME} project`;
  const s = document.createElement('script'); s.type = 'application/json'; s.id = 'shared'; s.textContent = inPage(doc); r.querySelector('#app')!.after(s); return '<!DOCTYPE html>\n' + r.outerHTML;
}
