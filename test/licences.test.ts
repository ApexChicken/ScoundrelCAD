import { expect, test } from 'vitest';
import fs from 'node:fs';
import { LICENCES, NOTICES } from '../src/ui/licences';
const json = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));

test('everything that ships is named in the notices', () => {
  const used = [...Object.keys(json('package.json').dependencies), ...Object.keys(json('desktop/package.json').dependencies ?? {}), 'electron'];
  for (const name of used) expect(NOTICES.toLowerCase().includes(name === 'three' ? 'three.js' : name), name).toBe(true);
  expect(NOTICES).toContain(`replicad-opencascadejs ${json('node_modules/replicad-opencascadejs/package.json').version}`);
});
test('every licence file is named, and every file named is there', () => {
  const have = LICENCES.map(([n]) => n); for (const n of have) expect(NOTICES, n).toContain(n);
  for (const n of NOTICES.match(/[\w.-]+\.txt/g)!) expect(have).toContain(n); for (const [n, t] of LICENCES) expect(t.length, n).toBeGreaterThan(500);
});
test('the library licences are the ones the libraries come with', () => {
  const text = Object.fromEntries(LICENCES); for (const [n, p] of [['preact-MIT.txt', 'preact'], ['three-MIT.txt', 'three'], ['barlow-OFL.txt', '@fontsource/barlow'], ['opencascade-LGPL-2.1.txt', 'replicad-opencascadejs']]) expect(text[n]).toBe(fs.readFileSync(`node_modules/${p}/LICENSE`, 'utf8'));
});
