// Version 0.2: variables, new features, sizes, measuring, settings and the home page.
import { assert, pg, M, K, st, idle, wait, S, click, clickW, type, btn, sk, vol, errors, step, shot, url, end, fs } from './harness.mjs';
const near = (a, b, t = 1e-3) => assert.ok(Math.abs(a - b) < t, `${a} is not ${b}`), sum = async () => (await vol()).reduce((a, b) => a + b, 0), clean = async () => assert.deepEqual(await errors(), {});
const pickRow = n => pg.locator('.tree .main', { hasText: n }).first().click(), row = i => pg.locator('.sheet tbody tr').nth(i), accept = async () => { await K.press('Enter'); await idle(); };
const F = l => pg.locator('.panel').getByLabel(l, { exact: true });
try {
  await pg.goto(url); await idle();
  await step('variables table takes names and equations', async () => {
    await btn('Variables (V)'); await wait(80); const n = pg.getByLabel('New variable name'), v = pg.getByLabel('New variable value');
    await n.fill('width'); await v.fill('60'); await v.press('Enter'); await wait(60); await n.fill('height'); await v.fill('#width/2 + 10'); await wait(50); await v.press('Enter'); await wait(60); await n.fill('wall'); await v.fill('10'); await v.press('Enter'); await wait(80);
    assert.deepEqual(await st(() => Object.values(window.cad.vars).map(v => v.v)), [60, 40, 10]); await shot('30-variables');
  });
  await step('a sketch and an extrude use them, with name suggestions', async () => {
    await btn('New sketch'); await clickW([20, -20, 0]); await idle(); await K.press('g'); await click(0, 0); await M.move(...await S(40, 25)); await type('1'); await wait(60); const f = pg.locator('.size input'); await f.nth(0).fill('#wid'); await wait(60); assert.equal(await pg.locator('.names button').count(), 1); await shot('31-suggest'); await K.press('Enter'); await wait(60); assert.equal(await f.nth(0).inputValue(), '#width'); await f.nth(1).fill('#height'); await K.press('Enter'); await idle();
    assert.equal((await sk()).dof, 0); await K.press('Shift+E'); await idle(); await F('Depth').fill('#wall*2'); await idle(); await accept(); await clean(); near((await vol())[0], 60 * 40 * 20);
  });
  await step('changing a variable resizes the part; undo brings it back', async () => { await row(0).getByLabel('Value of width').fill('100'); await idle(); near((await vol())[0], 100 * 60 * 20); await row(0).getByLabel('Value of width').press('Escape'); await K.press('Control+z'); await idle(); await wait(50); assert.ok((await vol())[0] < 100 * 60 * 20); await st(() => { const a = window.cad; a.setVars(a.doc.variables.map(v => v.name === 'width' ? { ...v, expr: '60' } : v)); }); await idle(); near((await vol())[0], 48000); });
  await step('renaming follows through, deleting a used one is refused, paste works', async () => { const n = row(0).getByLabel('Variable name'); await n.fill('w'); await n.press('Enter'); await idle(); await clean(); assert.equal(await row(1).getByLabel('Value of height').inputValue(), '#w/2 + 10'); await btn('Delete w'); assert.equal(await st(() => window.cad.doc.variables.length), 3); await st(() => { const d = new DataTransfer(); d.setData('text', 'bolt\t4.5 mm\tM4 clearance\ntilt\t5 deg'); document.querySelector('.sheet').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); }); await wait(80); assert.equal(await st(() => window.cad.vars.tilt.kind), 'angle'); await btn('Close variables'); });
  await step('holes at sketch points, with a screw size', async () => {
    await K.press('Shift+7'); await idle(); await clickW([30, 20, 20]); await K.press('Shift+S'); await idle(); await btn('Point (Shift+S)'); await click(12, 20); await click(45, 20); await K.press('Escape'); await btn('Accept (Enter)'); await idle(); await btn('Hole'); await idle(); await F('Screw size').selectOption('M5 clear'); await pg.getByRole('radio', { name: 'Counterbore' }).click(); await idle(); await shot('32-hole'); await accept(); await clean(); near((await vol())[0], 48000 - 2 * Math.PI * (25 * 5.4 + 2.75 ** 2 * 14.6), .2);
  });
  await step('extrude from a face, up to a plane, with draft', async () => {
    await btn('Plane'); await idle(); await pickRow('Right'); await F('Distance').fill('80'); await idle(); await accept(); await K.press('Shift+7'); await idle(); await clickW([60, 6, 10]); assert.equal(await st(() => window.cad.sel[0]?.t), 'face'); await K.press('Shift+E'); await idle(); await F('End').selectOption('face'); await idle(); await pickRow('Plane 1'); await idle(); await clean(); const v = await sum(); near(v, 48000 - 2 * Math.PI * (25 * 5.4 + 2.75 ** 2 * 14.6) + 20 * 800, .3);
    await pg.getByRole('checkbox', { name: 'Draft' }).check(); await idle(); await F('Draft angle').fill('#tilt'); await idle(); await clean(); assert.ok(await sum() < v); await shot('33-extrude-to'); await accept();
  });
  await step('chamfer with an angle, then draft a face', async () => {
    const at = await st(() => window.cad.result.bodies[0].edges.filter(e => e.kind === 'line' && e.at[2] > 19.9 && e.at[0] < .1)[0].at); await clickW(at); await btn('Chamfer'); await idle(); await F('Type').selectOption('angle'); await F('Angle').fill('30'); await idle(); await clean(); await accept();
    await btn('Draft'); await idle(); await pickRow('Top'); await K.press('Shift+3'); await idle(); await clickW([0, 20, 10]); await idle(); await clean(); await K.press('Shift+7'); await idle(); await accept();
  });
  await step('split, move, combine and delete parts', async () => {
    await btn('Plane'); await idle(); await pickRow('Right'); await F('Distance').fill('30'); await idle(); await accept(); await btn('Split'); await idle(); await pickRow('Plane 2'); await idle(); await accept(); assert.equal((await vol()).length, 2); const v = await sum();
    await pg.locator('.parts .main').nth(1).click(); await btn('Transform'); await idle(); await F('X').fill('-40'); await idle(); await clean(); await shot('34-move'); await accept(); near(await sum(), v, .3); await K.press('Control+z'); await idle();
    await btn('Combine'); await idle(); await pg.locator('.parts .main').nth(0).click(); await pg.locator('.parts .main').nth(1).click(); await idle(); await accept(); await clean(); assert.equal((await vol()).length, 1);
  });
  await step('sweep a circle along a path', async () => {
    await btn('File'); await pg.getByRole('menuitem', { name: /^New p/ }).click(); await idle(); await K.press('Shift+7'); await idle(); await K.press('Shift+S'); await pickRow('Top'); await idle(); await K.press('c'); await click(0, 0); await M.move(...await S(5, 2)); await type('8'); await K.press('Enter'); await btn('Accept (Enter)'); await idle();
    await K.press('Shift+S'); await pickRow('Front'); await idle(); for (let i = 0; i < 5; i++) await K.press('z'); await idle(); await K.press('l'); await click(0, 0); await click(0, 30); await K.press('Shift+A'); await click(0, 30); await click(20, 50); for (let i = 0; i < 3; i++) await K.press('Escape'); await btn('Accept (Enter)'); await idle(); await K.press('Shift+7'); await idle(); await K.press(' ');
    await btn('Sweep'); await idle(); await pickRow('Sketch 1'); await idle(); if (await st(() => window.cad.mode.field) !== 'path') await st(() => window.cad.focusField('path')); await pickRow('Sketch 2'); await idle(); await clean(); await shot('35-sweep'); await accept(); assert.ok(await sum() > Math.PI * 16 * 60, 'v' + await sum());
  });
  await step('loft between two sketches', async () => {
    await btn('Plane'); await idle(); await pickRow('Top'); await F('Distance').fill('-30'); await idle(); await accept(); await K.press('Shift+S'); await pickRow('Plane 1'); await idle(); await K.press('r'); await click(0, 0); await M.move(...await S(9, 9)); await type('30'); await K.press('Tab'); await type('30'); await K.press('Enter'); await btn('Accept (Enter)'); await idle(); await K.press('Shift+7'); await idle(); await K.press(' '); await btn('Loft'); await idle(); await pickRow('Sketch 1'); await pickRow('Sketch 3'); await idle(); await clean(); await shot('36-loft'); await accept(); assert.equal((await vol()).length, 1);
  });
  await step('a variable called x works in the dimension box, typed as #x or just x', async () => {
    await st(`window.cad.open({ format: 'tenon', version: 2, id: 'dx', name: 'X', unit: 'mm', features: [] })`); await idle(); await K.press('v'); await pg.getByLabel('New variable name').fill('x'); await pg.getByLabel('New variable value').fill('5mm'); await K.press('Enter'); await pg.getByLabel('New variable name').fill('x_long'); await pg.getByLabel('New variable value').fill('x*3'); await K.press('Enter'); await btn('Close variables');
    await K.press('Shift+S'); await pg.locator('.tree .main', { hasText: 'Top' }).click(); await idle(); await K.press('l'); await click(5, 5); await click(40, 5); await K.press('Escape'); await K.press('Escape'); await K.press('l'); await click(5, 20); await click(40, 20); await K.press('Escape'); await K.press('Escape');
    const dims = () => st(() => window.cad.sk.s.cons.filter(c => c.v !== undefined).map(c => [c.expr, c.v])); await K.press('d'); await click(22, 5); await click(22, 0); await K.type('#x'); await K.press('Enter'); await wait(50); await idle(); assert.deepEqual(await dims(), [['#x', 5]]);
    const m = await st(() => { const s = window.cad.sk.s, e = s.ents[1]; return [(s.pts[e.p[0]][0] + s.pts[e.p[1]][0]) / 2, s.pts[e.p[0]][1]]; }); await click(...m); await click(m[0], m[1] + 6); await K.type('x'); await K.press('Enter'); await idle(); assert.deepEqual((await dims())[1], ['#x', 5]); await K.press('Escape'); await K.press('Escape');
  });
  await end();
} catch (e) { await end(e); }
