/** One-file build: the worker is a string in the script, and the engine is compressed text in the page. */
import Inline from './worker.ts?worker&inline';
export const spawn = () => new Inline();
export const embedded = async (): Promise<ArrayBuffer | undefined> => {
  const el = document.getElementById('engine')!, raw = atob(el.textContent!.trim()); // stays in the page, so a view-only page can be made from it
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
};
