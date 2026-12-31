/** Projects as files on this computer. Only the desktop program has this; in a browser desk is undefined. */
import type { Doc } from '../core/types';
import type { Folder, Row } from './storage';
interface Desk {
  list(): Promise<{ rows: Row[]; folders: Folder[]; bad: string[] }>; get(id: string): Promise<Row | undefined>; save(d: Doc, folder: string | null, fresh: boolean): Promise<string | null>; patch(id: string, p: object): Promise<void>; remove(id: string): Promise<void>; add(r: Row): Promise<void>; thumb(id: string, at: number, thumb: string): Promise<void>;
  saveFolder(f: Folder): Promise<Folder>; deleteFolder(id: string): Promise<void>; /** the projects folder */ where(): Promise<string>; chooseFolder(): Promise<string | null>; openFolder(): Promise<void>; /** shows a project's file */ show(id: string): Promise<void>; /** the one-file page, for sharing */ page(): Promise<string>; ready(): Promise<void>; said(): Promise<string>;
  onOpen(f: (o: { id?: string; data?: Uint8Array; name?: string; error?: string }) => void): void; onClosing(f: () => Promise<{ error?: string; unfinished?: boolean }>): void;
}
export const desk = (window as any).desk as Desk | undefined;
/** The newest version of each project that still has to be written. While one is being written, only the latest of the next ones counts. */
const next = new Map<string, [Doc, string | null, boolean]>(); let busy: Promise<void> | null = null;
export function saveLater(d: Doc, folder: string | null, fresh: boolean): Promise<void> {
  next.set(d.id, [d, folder, fresh]); return busy ??= (async () => { try { while (next.size) { const [id, v] = [...next][0]; await desk!.save(...v); if (next.get(id) === v) next.delete(id); } } finally { busy = null; } })();
}
/** Writes what is still waiting, after a save that failed. */
export const saveRest = async () => { if (busy) await busy; const v = [...next.values()][0]; if (v) await saveLater(...v); };
/** Lets the desktop program open files here, and wait for the last save before it closes. */
export function connect(app: { openStored(id: string): Promise<void>; openFile(n: string, b: Uint8Array): Promise<void>; toast(m: string): void; settle(): Promise<{ error?: string; unfinished?: boolean }>; free(): boolean }) {
  if (!desk) return; desk.onClosing(() => app.settle()); desk.onOpen(o => { if (o.error) app.toast(o.error); else if (app.free()) { if (o.id) app.openStored(o.id); else app.openFile(o.name!, o.data!); } }); desk.ready();
}
