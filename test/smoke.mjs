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
  const tk = JSON.parse(await page.evaluate(() => __bb.runTool('get_takeoff', {}))).takeoff;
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
  assert.equal(await page.evaluate(() => __bb.state.docScale?.label), `1/4" = 1'-0"`, 'a joiner does not reset the session scale');
  assert.equal(await p2.evaluate(() => __bb.state.docScale?.label), `1/4" = 1'-0"`, 'joiner receives the scale');
  console.log('session sync: ok');
  // ---- resizable / collapsible sidebars ----
  await page.click('#left [data-tab=tools]');
  const cols = () => page.evaluate(() => getComputedStyle(document.querySelector('.tgrid')).gridTemplateColumns.split(' ').length);
  const lw = () => page.evaluate(() => Math.round(document.querySelector('#left').getBoundingClientRect().width));
  const c0 = await cols(), w0 = await lw(), sp = await page.locator('.split[data-split=left]').boundingBox();
  await page.mouse.move(sp.x + 3, sp.y + 40); await page.mouse.down(); await page.mouse.move(430, sp.y + 40, { steps: 6 }); await page.mouse.up();
  console.log(`sidebar ${w0}px/${c0} cols -> ${await lw()}px/${await cols()} cols`);
  assert.ok(await lw() > w0 + 100 && await cols() > c0, 'dragging widens the sidebar and the tool grid gains columns');
  await page.mouse.move(430, sp.y + 40); await page.mouse.down(); await page.mouse.move(40, sp.y + 40, { steps: 6 }); await page.mouse.up();
  assert.ok(await page.evaluate(() => document.body.classList.contains('left-off')), 'dragging shut collapses it');
  await page.click('.split[data-split=left] button'); assert.equal(await lw(), 170, 'clicking the handle reopens it');
  await page.keyboard.press('ControlOrMeta+]'); assert.ok(await page.evaluate(() => document.querySelector('#right').offsetWidth === 0), 'shortcut collapses the right sidebar');
  await page.keyboard.press('ControlOrMeta+]');
  if (shots) { await page.mouse.move(175, sp.y + 40); await page.mouse.down(); await page.mouse.move(380, sp.y + 40, { steps: 4 }); await page.mouse.up(); await page.click('#left [data-tab=symbols]'); await page.screenshot({ path: `${shots}/wide-sidebar.png` }); }
  await page.evaluate(() => { localStorage.removeItem('bb.w.left'); document.documentElement.style.removeProperty('--lw'); });
  // ---- 0.2 features ----
  const run = (n, i) => page.evaluate(([n, i]) => __bb.runTool(n, i), [n, i]).then(r => typeof r === 'string' && /^[\[{]/.test(r) ? JSON.parse(r) : r);
  assert.equal((await run('list_references', {})).length, 2, 'sample loads two reference documents');
  const links = await run('build_sheet_links', {});
  console.log('sheets:', links.sheets.map(s => s.sheet).join(', '), '| links:', links.links_created);
  assert.deepEqual(links.sheets.map(s => s.sheet), ['A-101', 'A-501']); assert.ok(links.links_created >= 3);
  const sim = await run('find_similar', { page: 1, region: [201, 177, 18, 26], pages: [1] });
  console.log('find_similar receptacles on top wall:', sim.total, sim.hits.map(h => h.score).join(' '));
  assert.ok(sim.total >= 5 && sim.total <= 9, 'visual search finds the matching receptacles without flooding');
  const before = await page.evaluate(() => __bb.state.markups.length);
  const cmp = await run('compare_revisions', { reference: 'previous' });
  console.log('revision changes:', cmp.changed_regions, cmp.regions.map(r => `(${r.x},${r.y})`).join(' '));
  assert.equal(cmp.changed_regions, 2, 'compare finds exactly the two receptacles added since the previous revision');
  assert.equal(await page.evaluate(() => __bb.state.markups.length), before + cmp.changed_regions, 'each change is clouded');
  assert.ok((await run('find_text', { query: 'finish coats', reference: 'spec' })).total >= 1, 'spec reference is searchable');
  const priced = await run('set_unit_costs', { costs: [{ subject: 'Area', price: 4.5 }] });
  assert.equal(priced.takeoff.find(t => t.subject === 'Area').cost, 2808, '624 sf x $4.50');
  const bud = await run('add_change_order', { title: 'Add GFCI at break room', amount: 850, status: 'Approved' });
  assert.equal(bud.revised, 2808 + 850);
  const rfiTarget = await page.evaluate(() => __bb.state.markups.find(m => m.type === 'callout').id);
  const [dl, docRes] = await Promise.all([page.waitForEvent('download'), run('create_document', { kind: 'RFI', title: 'GFCI at break room', body: 'Note 3 calls for GFCI at wet locations.\n\nPlease confirm the two receptacles at the break room counter are GFCI.', markup_id: rfiTarget })]);
  await dl.saveAs('/tmp/bb-rfi.pdf'); assert.equal(docRes.number, 'RFI-001');
  assert.equal(await page.evaluate(id => __bb.state.markups.find(m => m.id === id).ref, rfiTarget), 'RFI-001');
  const { PDFDocument, PDFName } = createRequire(import.meta.url)('pdf-lib');
  const outDoc = await PDFDocument.load(Buffer.from(await page.evaluate(async () => Array.from(await __bb.buildPdf(false)))));
  const nAnn = outDoc.getPages().reduce((t, p) => t + (p.node.Annots()?.size() || 0), 0);
  assert.equal(nAnn, links.links_created, 'saved PDF carries real link annotations'); void PDFName;
  if (shots) { await page.click('#left [data-tab=pages]'); await page.selectOption('#l-view', 'takeoff'); await page.click('#right [data-tab=props]'); await page.evaluate(() => document.querySelector('#viewport').scrollTo(0, 0)); await page.waitForTimeout(300); await page.screenshot({ path: `${shots}/app-0.2.png` }); }
  // ---- tabs: a second document opens beside the first instead of replacing it ----
  const ev = f => page.evaluate(f);
  await page.click('#right [data-tab=session]'); await page.click('[data-s=leave]'); // documents are locked while a live session is running
  const tabsBefore = await ev(() => __bb.tabs.length), keep = await ev(() => ({ name: __bb.state.fileName, n: __bb.state.markups.length, pages: __bb.state.pages.length }));
  const dropPdf = (selector, name) => page.evaluate(async ([sel, name]) => {
    const bytes = await __bb.samplePdf(true), dt = new DataTransfer(); dt.items.add(new File([bytes], name, { type: 'application/pdf' }));
    document.querySelector(sel).dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, [selector, name]);
  await dropPdf('#viewport', 'Dropped set.pdf');
  await page.waitForFunction(k => __bb.tabs.length === k + 1 && __bb.state.fileName === 'Dropped set.pdf', tabsBefore);
  assert.equal(await page.locator('.tab').count(), tabsBefore + 1, 'dropping on the drawing opens a new tab');
  assert.equal(await ev(() => __bb.state.markups.length), 0, 'the new tab starts clean');
  await page.locator('.tab').nth(tabsBefore - 1).click();
  await page.waitForFunction(n => __bb.state.fileName === n, keep.name);
  assert.equal(await ev(() => __bb.state.markups.length), keep.n, 'the first document and its markups are still there');
  const snapA = await ev(() => JSON.stringify(__bb.state.markups)); await page.keyboard.press('ControlOrMeta+z'); assert.notEqual(await ev(() => JSON.stringify(__bb.state.markups)), snapA, 'undo history survives a tab switch'); await page.keyboard.press('ControlOrMeta+Shift+z'); assert.equal(await ev(() => JSON.stringify(__bb.state.markups)), snapA);
  // ---- dropping on the Pages sidebar adds pages to the open document ----
  await page.click('#left [data-tab=pages]');
  await dropPdf('#p-pages', 'More sheets.pdf');
  await page.waitForFunction(k => __bb.state.pages.length === k + 2, keep.pages);
  assert.equal(await ev(() => __bb.tabs.length), tabsBefore + 1, 'no extra tab for a sidebar drop');
  assert.equal(await ev(() => __bb.state.markups.length), keep.n, 'markups are kept when pages are added');
  assert.equal(await page.locator('.pcard').count(), keep.pages + 2);
  // ---- reorder, rotate, delete, extract, combine ----
  const tag = await run('add_markups', { markups: [{ type: 'text', page: 1, points: [[300, 300]], text: 'ON SHEET ONE', subject: 'Tracker' }] });
  const where = () => ev(() => { const m = __bb.state.markups.find(m => m.subject === 'Tracker'); return { page: m.page, x: Math.round(m.pts[0][0]), y: Math.round(m.pts[0][1]) }; });
  await ev(() => __bb.movePage(0, 2)); assert.equal((await where()).page, 2, 'a markup follows its page when the page moves');
  const titleBefore = (await run('find_text', { query: 'A-101', page: 3 })).hits.find(h => h.h > 30);
  await ev(() => __bb.rotatePage(2, 90));
  const pgSize = await ev(() => [Math.round(__bb.state.pages[2].w), Math.round(__bb.state.pages[2].h)]); assert.deepEqual(pgSize, [1296, 1728], 'rotated page is now portrait');
  assert.deepEqual(await where(), { page: 2, x: 1296 - 300, y: 300 }, 'markup stays on the same spot of the rotated drawing');
  void titleBefore;
  await ev(() => __bb.rotatePage(2, 270)); assert.deepEqual(await where(), { page: 2, x: 300, y: 300 }, 'rotating back restores it');
  await ev(() => __bb.movePage(2, 0));
  const totalPg = await ev(() => __bb.state.pages.length);
  await ev(() => __bb.deletePages([__bb.state.pages.length - 1])); assert.equal(await ev(() => __bb.state.pages.length), totalPg - 1);
  await page.locator('.pcard').first().hover(); await page.locator('.pcard').first().locator('[data-pa=ext]').click();
  await page.waitForFunction(k => __bb.tabs.length === k + 2 && __bb.state.pages.length === 1, tabsBefore);
  assert.ok(await ev(() => __bb.state.markups.some(m => m.subject === 'Tracker')), 'extracted page brings its markups');
  const sumPages = await ev(() => { let n = __bb.state.pages.length; __bb.tabs.forEach((t, i) => { if (i !== __bb.tabState.active) n += t.snap.pages.length; }); return n; });
  await page.click('[data-tab-combine]'); await page.waitForFunction(() => __bb.state.fileName === 'Combined set.pdf');
  assert.equal(await ev(() => __bb.state.pages.length), sumPages, 'combined document has every page of every tab');
  console.log('tabs open:', await page.locator('.tab').count(), '| combined pages:', sumPages);
  page.once('dialog', d => d.accept()); await page.locator('.tab.on [data-tab-x]').click(); await page.waitForFunction(k => __bb.tabs.length === k + 2, tabsBefore);
  page.once('dialog', d => d.accept()); await page.locator('.tab.on [data-tab-x]').click(); await page.waitForFunction(k => __bb.tabs.length === k + 1, tabsBefore);
  await page.locator('.tab').nth(tabsBefore - 1).click(); await page.waitForFunction(n => __bb.state.fileName === n, keep.name);
  // ---- custom stamps are saved in the app, not the document ----
  await page.click('#left [data-tab=tools]'); await page.click('[data-stamp=new]');
  await page.fill('.modal textarea', 'ACME BUILDERS\nREVIEWED'); await page.selectOption('.modal select >> nth=0', 'My name and date'); await page.selectOption('.modal select >> nth=1', 'Blue');
  await page.click('.modal .primary'); await page.waitForFunction(() => __bb.loadStamps().length === 1);
  const pbx = await page.locator('.page').first().boundingBox(); await page.mouse.click(pbx.x + pbx.width * 0.5, pbx.y + pbx.height * 0.75);
  const placed = await ev(() => { const m = __bb.state.markups[__bb.state.markups.length - 1]; return { type: m.type, text: m.text, sub: m.sub, color: m.style.stroke }; });
  assert.equal(placed.text, 'ACME BUILDERS\nREVIEWED'); assert.equal(placed.color, '#2563eb'); assert.match(placed.sub, /^Me · /);
  await ev(async () => { const c = document.createElement('canvas'); c.width = 240; c.height = 100; const x = c.getContext('2d'); x.fillStyle = '#b91c1c'; x.beginPath(); x.ellipse(120, 50, 110, 44, 0, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = 'bold 30px sans-serif'; x.fillText('SEAL', 80, 60);
    __bb.saveStamp({ id: 'seal', kind: 'image', name: 'Company seal', image: c.toDataURL('image/png'), aspect: 100 / 240 }); });
  await page.click('#left [data-tab=symbols]'); await page.click('#left [data-tab=tools]'); await ev(() => __bb.setTool('select'));
  await page.selectOption('#stamp-sel', 'custom:seal'); await page.mouse.click(pbx.x + pbx.width * 0.3, pbx.y + pbx.height * 0.75);
  assert.ok(await ev(() => __bb.state.markups[__bb.state.markups.length - 1].image?.startsWith('data:image/png')), 'image stamp placed');
  fs.writeFileSync('/tmp/bb-stamps.pdf', Buffer.from(await ev(async () => Array.from(await __bb.buildPdf(false)))));
  if (shots) { await ev(() => __bb.setTool('select')); await page.click('#left [data-tab=pages]'); await page.waitForTimeout(700); await page.screenshot({ path: `${shots}/tabs.png` }); }
  // autosave → reload → resume
  const nNow = await page.evaluate(() => __bb.state.markups.length);
  await page.waitForTimeout(1800); await page.evaluate(() => { __bb.state.dirty = false; }); await page.reload();
  await page.waitForSelector('#b-recover:not([hidden])'); await page.click('#b-recover'); await page.waitForFunction(n => __bb.state.fileName === n && __bb.tabs.length >= 2, keep.name); await page.waitForSelector('.page canvas[data-s]');
  assert.equal(await page.evaluate(() => __bb.state.fileName), keep.name); assert.ok(await page.evaluate(() => __bb.tabs.length) >= 2, 'every open document is restored');
  assert.equal(await page.evaluate(() => __bb.state.markups.length), nNow, 'autosave restores markups after a reload');
  assert.equal(await page.evaluate(() => __bb.loadStamps().length), 2, 'custom stamps are still in the app after a restart');
  assert.equal(await page.evaluate(() => __bb.state.changeOrders.length), 1, 'and the change-order log');
  // field mode on a tablet-sized touch screen
  const tablet = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: shots ? 2 : 1 });
  const tp = await tablet.newPage(); tp.on('pageerror', e => errors.push(String(e)));
  await tp.goto('http://localhost:4317/'); await tp.tap('#b-sample'); await tp.waitForSelector('.page canvas[data-s]');
  assert.ok(await tp.evaluate(() => document.body.classList.contains('field')), 'touch tablets start in field mode');
  await tp.tap('[data-fb=punch]'); const pb = await tp.locator('.page').first().boundingBox(); await tp.touchscreen.tap(pb.x + pb.width * 0.3, pb.y + pb.height * 0.4);
  await tp.waitForSelector('.modal textarea'); await tp.fill('.modal textarea', 'Touch up paint at corner'); await tp.selectOption('.modal select', 'Paint');
  tp.on('dialog', d => d.dismiss()); await tp.tap('.modal .primary');
  await tp.waitForFunction(() => __bb.state.markups.some(m => m.subject === 'Punch – Paint' && m.text));
  if (shots) { await tp.waitForTimeout(300); await tp.screenshot({ path: `${shots}/field.png` }); }
  console.log('field mode punch: ok');
  assert.deepEqual(errors, [], 'no console errors');
  console.log('ALL PASSED');
} catch (e) { failed = true; console.error('FAILED:', e.message); }
await browser.close(); vite.kill(); relay.kill();
process.exit(failed ? 1 : 0);
