import { expect, test } from 'vitest';
import { checkDoc, pack, unpack } from '../src/core/share';
import { newDoc } from '../src/core/types';
test('a project survives the trip through a link, without its id', async () => {
  const d = { ...newDoc('in', 'Größe <b>1</b>'), variables: [{ id: 'v1', name: 'w', expr: '3', kind: 'length' as const }] }, t = await pack(d);
  expect(t).toMatch(/^[\w-]+$/); expect(await unpack(t)).toEqual({ ...d, id: 'shared' });
});
test('damaged links and things that are not projects are refused', async () => {
  const t = await pack(newDoc()); for (const bad of [t.slice(0, 40), '%%%', 'abcd']) await expect(unpack(bad)).rejects.toThrow(/incomplete or damaged/);
  for (const bad of [null, {}, { ...newDoc(), unit: 'constructor' }, { ...newDoc(), features: [null] }]) expect(() => checkDoc(bad)).toThrow(/isn't a Scoundrel project/); expect(() => checkDoc({ ...newDoc(), version: 4 })).toThrow(/newer version/);
});
