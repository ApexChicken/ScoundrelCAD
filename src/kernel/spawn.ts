export const spawn = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
export const embedded = async (): Promise<ArrayBuffer | undefined> => undefined;
