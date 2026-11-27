// End-to-end smoke test: serves the built app, drives it in Chromium, and checks the core flows.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // dev machine: npm i -D playwright
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const shots = process.env.SHOTS || '';
const vite = spawn('npx', ['vite', 'preview', '--port', '4317', '--strictPort'], { stdio: 'ignore' });
const relay = spawn('node', ['server/relay.mjs'], { stdio: 'ignore', env: { ...process.env, PORT: '8799' } });
await new Promise(r => setTimeout(r, 2500));
const browser = await chromium.launch();
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, deviceScaleFactor: shots ? 2 : 1 });
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:4317/');
  await page.click('#b-sample');
  await page.waitForSelector('.page canvas[data-s]');
  assert.equal(await page.evaluate(() => __bb.state.pages.length), 2, 'sample has 2 pages');

  // symbol search
  await page.click('[data-tab=symbols]'); await page.fill('#sym-q', 'gfci');
  assert.ok((await page.locator('.sym').count()) >= 1, 'gfci finds a symbol');
  const total = await page.evaluate(() => document.querySelector('#sym-count').textContent);
  console.log('symbols:', total);

  // scale + drawing with the mouse
  await page.selectOption('#scale', { label: `1/4" = 1'-0"` });
  const box = await page.locator('.page').first().boundingBox();
  const z = await page.evaluate(() => __bb.state.zoom);
  const at = (x, y) => [box.x + x * z, box.y + y * z];
  await page.click('[data-tab=tools]'); await page.click('[data-tool="m-length"]');
  let [x1, y1] = at(150, 180), [x2, y2] = at(1230, 180); // the 60'-0" wall
  await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 5 }); await page.mouse.up();
  await page.waitForSelector('#l-body tbody tr');
  const len = await page.evaluate(() => document.querySelector('#l-body tbody td:nth-child(4)').textContent);
  console.log('measured wall:', len); assert.equal(len, `60'-0"`);

  await page.click('[data-tool="m-area"]');
  for (const [x, y] of [[150, 180], [582, 180], [582, 648], [150, 648]]) { const [px, py] = at(x, y); await page.mouse.click(px, py); }
  await page.keyboard.press('Enter');
  await page.click('[data-tool="cloud"]');
  [x1, y1] = at(1010, 170); [x2, y2] = at(1120, 215); await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 4 }); await page.mouse.up();

  // Claude's tools, run directly (no API call)
  const hits = JSON.parse(await page.evaluate(() => __bb.runTool('find_text', { query: 'GFCI' })));
  assert.ok(hits.total >= 3, 'find_text locates GFCI labels');
  const syms = JSON.parse(await page.evaluate(() => __bb.runTool('search_symbols', { query: 'gfci receptacle' })));
  const add = JSON.parse(await page.evaluate(([h, id]) => __bb.runTool('add_markups', { markups: [
    ...h.filter(x => x.page === 1 && x.text === 'GFCI').map(x => ({ type: 'symbol', page: 1, points: [[x.x - 10, x.y - 6]], symbol_id: id, color: '#2563eb', size: 26 })),
    { type: 'callout', page: 1, points: [[1160, 196], [1250, 300]], text: 'Confirm GFCI\nat break room', subject: 'RFI', color: '#7c3aed' },
    { type: 'stamp', page: 1, points: [[700, 110]], text: 'REVIEWED', color: '#16a34a', size: 22 },
    { type: 'rect', page: 9, points: [[0, 0], [1, 1]] },
  ] }), [hits.hits, syms[0].id]));
  assert.equal(add.errors.length, 1, 'bad page is rejected, rest are added'); assert.ok(add.added.length >= 4);
  const view = await page.evaluate(() => __bb.runTool('view_page', { page: 1 }));
  assert.equal(view[0].type, 'image'); assert.ok(view[0].source.data.length > 20000);
  const tk = JSON.parse(await page.evaluate(() => __bb.runTool('get_takeoff', {})));
  console.log('takeoff:', tk.map(t => `${t.subject}: ${t.count || t.area || t.length}`).join(' | '));
  assert.equal(Math.round(tk.find(t => t.subject === 'Area').area), 624, '24ft x 26ft room = 624 sf');
  if (shots) { await page.click('[data-tool="select"]'); await page.click('[data-tab=symbols]'); await page.fill('#sym-q', ''); await page.screenshot({ path: `${shots}/app.png` }); }

  // save → reopen keeps markups editable; flattened export has no sidecar
  const bytes = await page.evaluate(async () => Array.from(await __bb.buildPdf(true)));
  const n = await page.evaluate(() => __bb.state.markups.length);
  fs.writeFileSync('/tmp/bb-roundtrip.pdf', Buffer.from(bytes));
  await page.evaluate(async b => __bb.load(new Uint8Array(b), 'roundtrip.pdf'), bytes);
  assert.equal(await page.evaluate(() => __bb.state.markups.length), n, 'markups survive save/reopen');
  assert.equal(await page.evaluate(() => __bb.state.docScale?.label), `1/4" = 1'-0"`, 'scale survives');
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Delete');
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await page.evaluate(() => __bb.state.markups.length), n, 'undo restores');

  // real-time session between two windows
  const p2 = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  await p2.goto('http://localhost:4317/');
  for (const p of [page, p2]) { await p.click('#right [data-tab=session]'); await p.fill('#s-srv', 'ws://localhost:8799'); await p.fill('#s-room', 'smoke-test'); }
  await page.click('[data-s=start]'); await page.waitForSelector('[data-s=leave]');
  await p2.click('[data-s=join]'); await p2.waitForSelector('.page canvas[data-s]', { timeout: 15000 });
  await p2.waitForFunction(k => __bb.state.markups.length === k, n);
  await p2.evaluate(() => __bb.runTool('add_markups', { markups: [{ type: 'text', page: 1, points: [[400, 900]], text: 'From window 2' }] }));
  await page.waitForFunction(k => __bb.state.markups.length === k + 1, n);
  console.log('session sync: ok');
  assert.deepEqual(errors, [], 'no console errors');
  console.log('ALL PASSED');
} catch (e) { failed = true; console.error('FAILED:', e.message); }
await browser.close(); vite.kill(); relay.kill();
process.exit(failed ? 1 : 0);
