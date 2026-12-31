import init from 'replicad-opencascadejs';
import { wasmUrl } from './engine';
import { Kernel } from './kernel';
let kernel: Kernel | null = null; let ready: Promise<void>;
self.onmessage = async (m: MessageEvent) => {
  const { id, method, args, wasm } = m.data;
  try {
    if (id === 0) { ready = (init as any)({ ...(wasm ? { instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => { WebAssembly.instantiate(wasm as ArrayBuffer, imports).then(r => done(r.instance)); } } : { locateFile: () => new URL(wasmUrl, self.location.href).href }), print: () => {}, printErr: () => {} }).then((oc: any) => { kernel = new Kernel(oc); }); await ready; postMessage({ id, ok: true }); return; }
    await ready; postMessage({ id, ok: true, result: (kernel as any)[method](...args) });
  } catch (e) { postMessage({ id, ok: false, error: kernel ? kernel.messageOf(e) : String((e as Error)?.message ?? e) }); }
};
