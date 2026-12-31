import { describe, expect, it } from 'vitest';
import { addTab, assemblyOf, content, copyTab, dropTab, featureLists, filled, moveTab, openId, openTab, renameTab, setItems, tabsOf } from '../src/core/tabs';
import { checkDoc, pack, unpack } from '../src/core/share';
import { fromAngles, NO_TURN, nudged, put, qaxis, qrot, toAngles } from '../src/core/place';
import { renameVar, usersOf } from '../src/core/vars';
import { newDoc, type Doc, type Feature, type V3 } from '../src/core/types';
const ex = (id: string, depth = '5') => ({ id, name: id, type: 'extrude', profiles: [], op: 'new', end: 'blind', depth }) as unknown as Feature;
const base = (): Doc => ({ ...newDoc('mm', 'x'), features: [ex('a')], parts: { p: { color: '#111111' } }, planesOff: ['top'], rollback: 1 });
describe('tabs', () => {
  it('a project from before tabs has one, and nothing is added until it is needed', () => { const d = base(); expect(tabsOf(d).length).toBe(1); expect(openTab(d, 'main')).toBe(d); expect(checkDoc(structuredClone(d))).toEqual(d); });
  it('switching away and back changes nothing', () => {
    const d = base(), two = addTab(d, 'part'); expect(two.version).toBe(3); expect(two.features).toEqual([]); expect(two.parts).toBeUndefined(); expect(two.rollback).toBeUndefined(); const back = openTab(two, 'main'); expect(back.features).toEqual(d.features); expect(back.parts).toEqual(d.parts); expect(back.planesOff).toEqual(['top']); expect(back.rollback).toBe(1);
    expect((back.tabs!.find(t => t.id === 'main') as any).features).toBeUndefined(); expect(openTab(openTab(back, two.tab!), 'main')).toEqual(back); expect(content(two, 'main')!.features).toEqual(d.features); expect(content(two, 'main')!.rollback).toBe(1); });
  it('copies, renames, moves and deletes', () => {
    let d = copyTab(base(), 'main'); expect(tabsOf(d).map(t => t.name)).toEqual(['Parts 1', 'Parts 1 copy']); expect(d.features).toEqual(base().features); d = renameTab(d, d.tab!, 'Lid'); d = moveTab(d, d.tab!, 0); expect(tabsOf(d).map(t => t.name)).toEqual(['Lid', 'Parts 1']);
    const lid = d.tab!; d = addTab(d, 'assembly'); d = setItems(d, [{ id: 'i', tab: lid, part: 'p', at: [0, 0, 0], turn: NO_TURN }, { id: 'j', tab: 'main', part: 'p', at: [0, 0, 0], turn: NO_TURN }]); d = dropTab(d, lid); expect(assemblyOf(d)!.items.map(i => i.id)).toEqual(['j']); d = dropTab(d, openId(d)); expect(tabsOf(d).length).toBe(1); expect(d.features).toEqual(base().features); expect(dropTab(d, 'main')).toBe(d); });
  it('variables reach every tab', () => { let d: Doc = { ...base(), features: [ex('a', '#w')], variables: [{ id: 'v', name: 'w', expr: '3', kind: 'length' }] }; d = addTab(d, 'part'); expect(usersOf(d, 'w')).toEqual(['a in Parts 1']); d = renameVar(d, 'v', 'wide'); expect((featureLists(d)[0].features[0] as any).depth).toBe('#wide'); });
  it('survive a link, and damaged ones are refused', async () => { const d = setItems(addTab(base(), 'assembly'), [{ id: 'i', tab: 'main', part: 'p', at: [1, 2, 3], turn: NO_TURN }]), r = await unpack(await pack(d)); expect(filled(r)).toEqual(filled(d));
    for (const f of [(x: any) => { x.tab = 'gone'; }, (x: any) => { x.tabs[1].items[0].at = [1, 2]; }, (x: any) => { x.tabs[0].features = 3; }, (x: any) => { x.tabs.push(x.tabs[0]); }, (x: any) => { x.version = 4; }]) { const c = structuredClone(d); f(c); expect(() => checkDoc(c)).toThrow(); } });
});
describe('placing', () => {
  const near = (a: number[], b: number[]) => a.forEach((c, i) => expect(c).toBeCloseTo(b[i], 9));
  it('turns and moves', () => { near(qrot(qaxis([0, 0, 1], Math.PI / 2), [1, 0, 0]), [0, 1, 0]); const p = nudged({ at: [10, 0, 0], turn: NO_TURN }, [10, 0, 0], qaxis([0, 0, 1], Math.PI / 2), [0, 0, 5]); near(put(p, [1, 0, 0]), [10, 1, 5]); });
  it('angles go there and back', () => { for (const a of [[.3, -.7, 2], [0, 0, Math.PI / 2], [1, Math.PI / 2, 0], [-2, .4, -.1]] as V3[]) { const q = fromAngles(a), r = fromAngles(toAngles(q)); for (const v of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]) near(qrot(q, v), qrot(r, v)); } });
});
