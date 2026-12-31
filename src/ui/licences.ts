/** Every licence text, built into the app so that each copy of it carries them, the one-file page and shared pages included. */
import gpl from '../../LICENSE?raw';
const found = import.meta.glob<string>('../../licenses/*.txt', { query: '?raw', import: 'default', eager: true });
const all = Object.entries(found).map(([p, text]) => [p.split('/').pop()!, text] as const);
/** What is used, by whom, under which licence and where its source is. */
export const NOTICES = all.find(([n]) => n === 'NOTICES.txt')![1];
export const LICENCES: readonly (readonly [name: string, text: string])[] = [['LICENSE.txt', gpl], ...all.filter(([n]) => n !== 'NOTICES.txt')];
