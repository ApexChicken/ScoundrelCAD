import { describe, expect, it } from 'vitest';
import { ACTIONS, chord, clashes, fill, match, READY, refused, useSet, keyOf, withKey } from '../src/ui/keys';
import { SIDES } from '../src/ui/cube';
const press = (key: string, code: string, m = {}) => chord({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...m });
describe('shortcut sets', () => {
  it('names every action once', () => expect(new Set(ACTIONS.map(a => a.id)).size).toBe(ACTIONS.length));
  for (const r of READY) it(`${r.name} has no two actions on one key`, () => {
    const m = fill(r.keys); for (const k in r.keys) { expect(ACTIONS.some(a => a.id === k), k).toBe(true); expect(m[k]).toBe(r.keys[k]); }
    const bad = ACTIONS.flatMap(a => clashes(m, a.id, m[a.id]).map(b => [a.id, b].sort().join())); expect([...new Set(bad)]).toEqual(r.id === 'freecad' ? ['fit,vertical'] : []);
    for (const k of Object.values(m)) for (const p of k.split(' ')) expect(refused(p)).toBe('');
  });
  it('the standard set is the listed keys, untouched', () => { const m = fill({}); for (const a of ACTIONS) expect(m[a.id]).toBe(a.key); });
  it('unknown sets fall back to standard', () => { useSet('gone', []); expect(keyOf('line')).toBe('L'); expect(withKey('Chamfer', 'chamfer')).toBe('Chamfer'); useSet('x', [{ name: 'x', keys: { line: 'Q' } }]); expect(keyOf('line')).toBe('Q'); expect(keyOf('construction')).toBe('Shift+Q' === keyOf('symmetric') ? '' : 'Shift+Q'); useSet('standard', []); });
});
describe('key presses', () => {
  it('are named the same on different layouts', () => { expect(press('S', 'KeyS', { shiftKey: true })).toBe('Shift+S'); expect(press('!', 'Digit1', { shiftKey: true })).toBe('Shift+1'); expect(press('&', 'Digit1')).toBe('1'); expect(press('?', 'Slash', { shiftKey: true })).toBe('Shift+/'); expect(press('ы', 'KeyS')).toBe('S'); expect(press(' ', 'Space')).toBe('Space'); expect(press('Shift', 'ShiftLeft', { shiftKey: true })).toBe(''); expect(press('1', 'Digit1', { ctrlKey: true })).toBe('Ctrl+1'); });
  it('follow sequences, and one place at a time', () => {
    const m = fill(READY.find(r => r.id === 'freecad')!.keys); let r = match('', 'G', 'sketch', m); expect(r).toEqual({ held: 'G' }); r = match(r.held, 'P', 'sketch', m); expect(r.held).toBe('G P'); expect(match(r.held, 'R', 'sketch', m).id).toBe('polygon'); expect(match('G', 'H', 'sketch', m).id).toBe('horizontal');
    expect(match('', 'V', 'sketch', m).id).toBe('vertical'); expect(match('', 'V', 'part', m).held).toBe('V'); expect(match('V', 'F', 'part', m).id).toBe('fit'); expect(match('', 'G', 'part', m)).toEqual({ held: '' }); const s = fill({}); expect(match('', 'A', 'feature', s).id).toBe('flip'); expect(match('', 'A', 'sketch', s).id).toBe('arc'); });
});
it('cube corners are bigger while the edge strips keep their width', () => { const by = (n: string) => SIDES.find(s => s.name === n)!; expect(by('front').pts.length).toBe(8); expect(by('top front').pts.length).toBe(4); expect(by('top front right').pts.length).toBe(6); const [a, b] = by('top front').pts; expect(Math.min(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), 9)).toBeGreaterThan(.4); });
