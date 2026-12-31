// Drives the built app with a real mouse and keyboard. Run `npm run build` first.
// Set PAGE to a file:// address to test the one-file build instead.
import { chromium } from 'playwright-core'; import { preview } from 'vite'; import fs from 'node:fs'; import assert from 'node:assert/strict';
const out = process.env.SHOTS ?? 'test/shots'; fs.mkdirSync(out, { recursive: true });
const srv = await preview({ preview: { port: 0 }, logLevel: 'error' });
const url = process.env.PAGE ?? srv.resolvedUrls.local[0];
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const pg = await b.newPage({ viewport: { width: 1360, height: 820 }, acceptDownloads: true }); pg.setDefaultTimeout(5000); const errs = []; pg.on('pageerror', e => errs.push(e.stack)); pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
const shot = n => pg.screenshot({ path: `${out}/${n}.png` }), M = pg.mouse, K = pg.keyboard, wait = ms => pg.waitForTimeout(ms);
const st = f => pg.evaluate(f), idle = async () => { await wait(270); await pg.waitForFunction(() => window.cad.ready && !window.cad.kernel.working, null, { timeout: 60000 }); await wait(60); };
const S = async (x, y) => pg.evaluate(([x, y]) => { const a = window.cad, r = document.querySelector('.stage').getBoundingClientRect(), p = a.vp.projector(a.sk.frame)([x, y]); return [p[0] + r.left, p[1] + r.top]; }, [x, y]);
const W = async p => pg.evaluate(p => { const r = document.querySelector('.stage').getBoundingClientRect(), q = window.cad.vp.project(p); return [q[0] + r.left, q[1] + r.top]; }, p);
const click = async (x, y) => { const p = await S(x, y); await M.move(p[0] - 3, p[1] - 2); await M.move(...p); await M.down(); await M.up(); await wait(110); };
const clickW = async p => { const q = await W(p); await M.move(q[0] - 2, q[1]); await M.move(...q); await M.down(); await M.up(); await wait(110); };
const type = async s => { for (const c of s) await K.press(c); }; const btn = n => pg.getByRole('button', { name: n, exact: true }).first().click();
/** Picks from an open menu; a second name is in the menu that opens beside it. */ const item = async (...n) => { for (const x of n) await pg.getByRole('menuitem', { name: new RegExp(`^${x}( |$)`) }).last().click(); };
const sk = () => st(() => { const k = window.cad.sk; return k && { ents: k.s.ents.map(e => e.type + (e.cons ? '*' : '')), cons: k.s.cons.map(c => c.type), dof: k.an.dof, tool: k.tool, sel: k.sel.length }; });
const vol = () => st(() => window.cad.result.bodies.map(b => Math.round(b.volume * 10) / 10)); const errors = () => st(() => window.cad.errors); const step = async (n, f) => { try { await f(); console.log('ok  ', n); } catch (e) { console.log('FAIL', n, '\n   ', e.message.split('\n').slice(0, 6).join('\n    ')); await shot('fail-' + n.replace(/\W+/g, '-')); process.exitCode = 1; } };
const end = async e => { if (e) { console.log('FAIL', e.message); process.exitCode = 1; await shot('crash'); } if (errs.length) { console.log('page errors:', errs.slice(0, 5)); process.exitCode = 1; } await b.close(); await srv.close(); };
export { assert, pg, M, K, st, idle, wait, S, W, click, clickW, type, btn, item, sk, vol, errors, step, shot, url, end, fs };
