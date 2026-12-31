import { isFormat } from '../core/brand';
import { embedded, spawn } from './spawn';
import { bare } from '../core/share';
import type { Doc, EvalResult } from '../core/types';
import type { Job } from './kernel';
/** Talks to the geometry worker. Only the newest model matters, so queued rebuilds are dropped. */
export class KernelClient {
  private w = spawn();
  private n = 1; private wait = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private busy = false; private next: { doc: Doc; done: (r: EvalResult) => void } | null = null;
  ready: Promise<void>;
  constructor(public onError: (m: string) => void) {
    this.ready = new Promise((ok, no) => this.wait.set(0, { ok, no }));
    this.w.onmessage = m => { const p = this.wait.get(m.data.id); this.wait.delete(m.data.id); if (m.data.ok) p?.ok(m.data.result); else p?.no(new Error(m.data.error)); };
    this.w.onerror = e => { const err = new Error(e.message || 'The geometry engine could not start.'); for (const p of this.wait.values()) p.no(err); this.wait.clear(); };
    embedded().then(wasm => this.w.postMessage({ id: 0, wasm }, wasm ? [wasm] : []), e => this.wait.get(0)?.no(e));
  }
  /** Waits for the engine first: in the one-file build a project can be open before the engine is unpacked. */
  async call<T>(method: string, ...args: unknown[]): Promise<T> { await this.ready; for (const a of args) this.sendFiles(a as Job); const id = this.n++; return new Promise((ok, no) => { this.wait.set(id, { ok, no }); this.w.postMessage({ id, method, args: args.map(a => { if (!isFormat((a as Doc)?.format)) return a; const { tabs: _t, files: _f, ...d } = bare(a as Doc) as Job; if (d.assembly) d.assembly = { ...d.assembly, docs: Object.fromEntries(Object.entries(d.assembly.docs).map(([k, { files: _, ...c }]) => [k, c])) }; return d; }) }); }); }
  private sent = new Set<string>();
  /** Imported files are big and never change, so each goes over once, ahead of the first model that uses it. */
  private sendFiles(j: Job | undefined) { if (!j || !isFormat(j.format)) return; for (const d of [j, ...Object.values(j.assembly?.docs ?? {})]) for (const k in d.files) if (!this.sent.has(k)) { this.sent.add(k); this.w.postMessage({ id: -1, method: 'file', args: [k, d.files[k]] }); } }
  evaluate(doc: Doc, done: (r: EvalResult) => void) { this.next = { doc, done }; if (!this.busy) this.pump(); }
  get working() { return this.busy; }
  private async pump() {
    this.busy = true;
    while (this.next) { const j = this.next; this.next = null; try { const r = await this.call<EvalResult>('evaluate', j.doc); if (!this.next) j.done(r); } catch (e) { this.onError((e as Error).message); } }
    this.busy = false;
  }
}
