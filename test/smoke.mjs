// End-to-end smoke test: serves the built app, drives it in Chromium, and checks the core flows.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // dev machine: npm i -D playwright
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const ROOM = 'smoke-' + Date.now().toString(36);
const shots = process.env.SHOTS || '';
const vite = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', '4317', '--strictPort', '--bypass-lock'], { stdio: 'ignore' });
const relay = spawn('node', ['server/relay.mjs'], { stdio: 'ignore', env: { ...process.env, PORT: '8799' } });
await new Promise(r => setTimeout(r, 2500));
const browser = await chromium.launch();
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, deviceScaleFactor: shots ? 2 : 1 });
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/status of 400/.test(m.text())) errors.push(m.text()); }); // 400s are the deliberate wrong-key check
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

  // circle: drawn from the centre, always round; Shift makes an ellipse round too
  await page.click('[data-tool="circle"]');
  [x1, y1] = at(600, 900); [x2, y2] = at(780, 960); await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 4 }); await page.mouse.up();
  const circ = await page.evaluate(() => { const m = __bb.state.markups.find(m => m.type === 'circle'), g = [...document.querySelectorAll('.page svg [data-id]')].find(e => e.dataset.id === m.id).querySelector('path').getBBox(); return { r: Math.hypot(m.pts[1][0] - m.pts[0][0], m.pts[1][1] - m.pts[0][1]), w: g.width, h: g.height, kv: document.querySelector('#p-props .kv').textContent }; });
  assert.ok(Math.abs(circ.w - circ.h) < 0.05 && Math.abs(circ.w - 2 * circ.r) < 0.05, `circle is round: ${circ.w} x ${circ.h}, radius ${circ.r}`);
  assert.ok(/Diameter 21'-1/.test(circ.kv) && /Circumference 66'-2/.test(circ.kv), 'diameter and circumference shown: ' + circ.kv);
  await page.click('[data-tool="ellipse"]'); await page.keyboard.down('Shift');
  [x1, y1] = at(900, 880); [x2, y2] = at(1040, 930); await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Shift');
  const ell = await page.evaluate(() => { const m = __bb.state.markups.find(m => m.type === 'ellipse'); return [Math.abs(m.pts[1][0] - m.pts[0][0]), Math.abs(m.pts[1][1] - m.pts[0][1])]; });
  assert.ok(Math.abs(ell[0] - ell[1]) < 0.01 && ell[0] > 100, 'Shift keeps an ellipse perfectly round');
  await page.evaluate(() => { const s = __bb.state; s.markups = s.markups.filter(m => m.type !== 'circle' && m.type !== 'ellipse'); }); await page.click('[data-tool="select"]'); await page.keyboard.press('Escape');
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
  for (const p of [page, p2]) { await p.click('#right [data-tab=session]'); await p.fill('#s-srv', 'ws://localhost:8799'); await p.fill('#s-room', ROOM); }
  await page.click('[data-s=start]'); await page.waitForSelector('[data-s=leave]');
  await p2.click('[data-s=join]'); await p2.waitForSelector('.page canvas[data-s]', { timeout: 15000 });
  await p2.waitForFunction(k => __bb.state.markups.length === k, n);
  await p2.evaluate(() => __bb.runTool('add_markups', { markups: [{ type: 'text', page: 1, points: [[400, 900]], text: 'From window 2' }] }));
  await page.waitForFunction(k => __bb.state.markups.length === k + 1, n);
  assert.equal(await page.evaluate(() => __bb.state.docScale?.label), `1/4" = 1'-0"`, 'a joiner does not reset the session scale');
  assert.equal(await p2.evaluate(() => __bb.state.docScale?.label), `1/4" = 1'-0"`, 'joiner receives the scale');
  console.log('session sync: ok');
  // ---- the toolbar fits on one row at a 1440-wide Mac window (with room for the window buttons) ----
  await page.setViewportSize({ width: 1440, height: 900 }); await page.evaluate(() => document.body.classList.add('desktop'));
  const barH = await page.evaluate(() => document.querySelector('#top').offsetHeight); assert.ok(barH <= 50, `toolbar is a single row (${barH}px tall)`);
  await page.evaluate(() => document.body.classList.remove('desktop')); await page.setViewportSize({ width: 1500, height: 950 });
  // ---- field mode is one click away on the desktop, and one click back ----
  await page.click('#b-field'); assert.ok(await page.evaluate(() => document.body.classList.contains('field') && getComputedStyle(document.querySelector('#fieldbar')).display === 'flex'), 'toolbar button turns field mode on');
  assert.equal((await page.textContent('#b-field')).trim(), 'Desk mode'); assert.ok(await page.isVisible('#b-field'), 'the way back stays visible');
  if (shots) { await page.waitForTimeout(400); await page.screenshot({ path: '/tmp/bb-field-desktop.png' }); }
  await page.keyboard.press('ControlOrMeta+Shift+m'); assert.ok(await page.evaluate(() => !document.body.classList.contains('field')), 'shortcut switches back');
  await page.evaluate(() => __bb.setTool('select')); await page.keyboard.press('ControlOrMeta+0'); await page.waitForTimeout(300);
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

  // ---- 1.0: sharp deep zoom, memory release, zoom anchoring ----
  await page.click('#left [data-tab=tools]'); await ev(() => __bb.setTool('select'));
  const vb = await page.locator('#viewport').boundingBox(), cxm = vb.x + vb.width * 0.4, cym = vb.y + vb.height * 0.4;
  const under = () => page.evaluate(([x, y]) => { const el = document.querySelector('.page'), r = el.getBoundingClientRect(); return [(x - r.left) / __bb.state.zoom, (y - r.top) / __bb.state.zoom]; }, [cxm, cym]);
  await page.mouse.move(cxm, cym); const pt0 = await under(), z0 = await ev(() => __bb.state.zoom);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -100); await page.keyboard.up('Control');
  assert.ok(Math.abs(await ev(() => __bb.state.zoom) / z0 - 1.2) < 0.01, 'one wheel click zooms by a steady 20%');
  for (let k = 0; k < 12; k++) { await page.keyboard.down('Control'); await page.mouse.wheel(0, -100); await page.keyboard.up('Control'); }
  const pt1 = await under(), zBig = await ev(() => __bb.state.zoom);
  assert.ok(Math.abs(pt1[0] - pt0[0]) < 1.5 && Math.abs(pt1[1] - pt0[1]) < 1.5, `the point under the pointer stays put while zooming (${pt0.map(Math.round)} -> ${pt1.map(Math.round)})`);
  await page.waitForFunction(() => { const h = document.querySelector('.page canvas.hi'); return h && h.style.display === 'block' && h.width > 0; });
  const sharp = await ev(() => { const h = document.querySelector('.page canvas.hi'), b = document.querySelector('.page canvas'); return { tile: h.width / parseFloat(h.style.width), base: b.width / parseFloat(getComputedStyle(b).width), basePx: b.width * b.height, tilePx: h.width * h.height }; });
  console.log(`zoom ${Math.round(zBig * 100)}%: whole-page bitmap ${sharp.base.toFixed(2)} px/px, visible-area tile ${sharp.tile.toFixed(2)} px/px`);
  assert.ok(sharp.tile > 0.98 && sharp.base < 0.6 && sharp.basePx <= 12.6e6 && sharp.tilePx < 30e6, 'deep zoom is drawn at full resolution without a giant bitmap');
  assert.equal(await ev(() => [...document.querySelectorAll('.page')].slice(1).every(p => p.querySelector('canvas').width === 0 && !p.querySelector('svg').innerHTML)), true, 'pages scrolled away release their bitmaps');
  await page.keyboard.press('ControlOrMeta+0'); await page.waitForTimeout(400);
  // ---- find text ----
  await page.fill('#find', 'gfci'); await page.press('#find', 'Enter'); await page.waitForFunction(() => /^1\/\d+$/.test(document.querySelector('#find-n').textContent));
  const found = await page.textContent('#find-n'); await page.press('#find', 'Enter'); assert.ok((await page.textContent('#find-n')).startsWith('2/'), 'Enter steps to the next hit');
  console.log('find "gfci":', found); await page.press('#find', 'Escape');
  // ---- snapping, default subject, legend, comments, context menu, hide ----
  await page.keyboard.press('ControlOrMeta+0'); await page.waitForTimeout(300);
  const pb1 = await page.locator('.page').first().boundingBox(), z1 = await ev(() => __bb.state.zoom), at1 = (x, y) => [pb1.x + x * z1, pb1.y + y * z1];
  await page.click('#right [data-tab=props]'); await ev(() => __bb.setTool('select')); await page.keyboard.press('Escape');
  await page.fill('[data-k=defsubject]', 'North wall'); await page.press('[data-k=defsubject]', 'Tab');
  await page.keyboard.press('m'); let [sx1, sy1] = at1(153, 183), [sx2, sy2] = at1(579, 177);
  await page.mouse.move(sx1, sy1); await page.mouse.down(); await page.mouse.move(sx2, sy2, { steps: 6 }); await page.mouse.up();
  const snapped = await ev(() => { const m = __bb.state.markups[__bb.state.markups.length - 1]; return { subject: m.subject, pts: m.pts.map(p => p.map(Math.round)) }; });
  assert.deepEqual(snapped, { subject: 'North wall', pts: [[150, 180], [582, 180]] }, 'ends snap onto the corners of the existing area, and the default subject is used');
  await page.fill('[data-k=defsubject]', ''); await page.press('[data-k=defsubject]', 'Tab');
  await run('add_markups', { markups: [{ type: 'legend', page: 1, points: [[1420, 420]] }] });
  const legendText = await ev(() => [...document.querySelectorAll('.page svg [data-id]')].pop().textContent);
  assert.ok(/LEGEND/.test(legendText) && /Area624 sf/.test(legendText) && /North wall24'-0"/.test(legendText) && /GFCI Receptacle2 ea/.test(legendText), 'legend lists what is on the page with live totals: ' + legendText);
  await ev(() => __bb.setTool('select')); const [gx, gy] = at1(300, 420);
  await page.mouse.click(gx, gy, { button: 'right' }); await page.waitForSelector('.ctx');
  const countBefore = await ev(() => __bb.state.markups.length), samePages = await ev(() => __bb.state.pages.filter(p => Math.abs(p.w - __bb.state.pages[0].w) < 2).length - 1);
  await page.click('.ctx >> text=Copy to all pages'); assert.equal(await ev(() => __bb.state.markups.length), countBefore + samePages, 'copy to all pages');
  await page.keyboard.press('ControlOrMeta+z');
  await page.mouse.click(gx, gy); await page.fill('#cmt', 'Confirm finish with architect'); await page.press('#cmt', 'Enter');
  assert.equal(await ev(() => __bb.state.markups.find(m => m.comments)?.comments[0].text), 'Confirm finish with architect');
  await page.click('#b-eye'); assert.equal(await page.locator('.page svg [data-id]').count(), 0, 'hide markups'); await page.click('#b-eye'); assert.ok(await page.locator('.page svg [data-id]').count() > 3);
  if (shots) { await page.click('#left [data-tab=pages]'); await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/app-1.0.png` }); await page.setViewportSize({ width: 1100, height: 760 }); await page.waitForTimeout(300); await page.screenshot({ path: '/tmp/bb-narrow.png' }); await page.setViewportSize({ width: 1500, height: 950 }); await page.click('#right [data-tab=props]'); }
  // ---- markup report ----
  const [repDl] = await Promise.all([page.waitForEvent('download'), (async () => { await page.selectOption('#b-export', 'report'); await page.waitForSelector('.modal input'); await page.click('.modal .primary'); })()]);
  await repDl.saveAs('/tmp/bb-report.pdf'); const rep = await PDFDocument.load(fs.readFileSync('/tmp/bb-report.pdf')); assert.ok(rep.getPageCount() >= 1 && fs.statSync('/tmp/bb-report.pdf').size > 20000, 'report has snapshots');
  // ---- markups on a rotated sheet land in the right place in the saved PDF ----
  await ev(async () => { await __bb.load(await __bb.samplePdf(), 'Rotated.pdf'); await __bb.rotatePage(0, 90); });
  await run('add_markups', { markups: [{ type: 'rect', page: 1, points: [[100, 100], [400, 300]], color: '#2563eb' }, { type: 'text', page: 1, points: [[120, 200]], text: 'UPRIGHT TEXT', font_size: 30 }, { type: 'm-length', page: 1, points: [[100, 400], [700, 400]] }, { type: 'stamp', page: 1, points: [[600, 900]], text: 'REVIEWED', size: 40 }, { type: 'highlight', page: 1, points: [[100, 600], [600, 600]] }] });
  fs.writeFileSync('/tmp/bb-rotated.pdf', Buffer.from(await ev(async () => Array.from(await __bb.buildPdf(false)))));
  if (shots) { await page.keyboard.press('ControlOrMeta+0'); await page.waitForTimeout(600); await page.locator('.page').first().screenshot({ path: '/tmp/bb-rotated-app.png' }); }
  page.once('dialog', d => d.accept()); await page.locator('.tab.on [data-tab-x]').click(); await page.waitForFunction(n => __bb.state.fileName === n, keep.name).catch(async () => { await page.locator('.tab').nth(tabsBefore - 1).click(); });
  await page.waitForFunction(n => __bb.state.fileName === n, keep.name);
  // ---- password-protected PDFs: prompt to open, and a plain refusal instead of a corrupt save ----
  let locked = null;
  try {
    fs.writeFileSync('/tmp/bb-plain.pdf', Buffer.from(await ev(async () => Array.from(await __bb.samplePdf()))));
    execFileSync('python3', ['-c', "from pypdf import PdfReader, PdfWriter\nw = PdfWriter(clone_from=PdfReader('/tmp/bb-plain.pdf'))\nw.encrypt('plans2026', algorithm='RC4-128')\nw.write('/tmp/bb-locked.pdf')"]);
    locked = Array.from(fs.readFileSync('/tmp/bb-locked.pdf'));
  } catch { console.log('password test skipped (pypdf not available)'); }
  if (locked) {
    const opening = page.evaluate(b => __bb.load(new Uint8Array(b), 'Locked.pdf'), locked);
    await page.waitForSelector('.modal input[type=password]'); await page.fill('.modal input', 'wrong'); await page.click('.modal .primary');
    await page.waitForFunction(() => /Wrong password/.test(document.querySelector('.modal h3')?.textContent || '')); await page.fill('.modal input', 'plans2026'); await page.click('.modal .primary');
    await opening; await page.waitForFunction(() => __bb.state.fileName === 'Locked.pdf' && __bb.state.pages.length === 2);
    await run('add_markups', { markups: [{ type: 'rect', page: 1, points: [[100, 100], [200, 200]] }] });
    await page.click('#b-save'); await page.waitForFunction(() => /password-protected/.test(document.querySelector('#toast')?.textContent || ''));
    console.log('password PDF: opens after prompt; save refused with a clear message');
    page.once('dialog', d => d.accept()); await page.locator('.tab.on [data-tab-x]').click();
    await page.waitForFunction(() => __bb.state.fileName !== 'Locked.pdf'); if (await ev(() => __bb.state.fileName) !== keep.name) await page.locator('.tab').nth(tabsBefore - 1).click();
    await page.waitForFunction(n => __bb.state.fileName === n, keep.name);
  }
  // ---- JobTread: connect, browse, link, send PDF, budget and to-dos (against a server that enforces JobTread's schema) ----
  const { startMock } = await import('./jobtread-mock.mjs');
  const jtm = await startMock({ pdf: Buffer.from(await ev(async () => Array.from(await __bb.samplePdf()))) });
  await page.evaluate(u => { window.__JT_API = u + '/pave'; }, jtm.url);
  await page.click('#right [data-tab=jobtread]');
  const jtConnect = async key => { await page.click('[data-jt=connect]'); await page.fill('.modal input', key); await page.click('.modal .primary'); };
  await jtConnect('wrong-key'); await page.waitForFunction(() => /invalid or expired/.test(document.querySelector('#p-jobtread').textContent));
  assert.equal(await ev(() => sessionStorage.getItem('bb.jt.key')), null, 'a rejected key is not kept');
  await jtConnect('test-key'); await page.waitForFunction(() => document.querySelectorAll('[data-jt-job]').length === 3);
  assert.ok((await page.textContent('#p-jobtread')).includes('Justin Tester') && (await page.textContent('#p-jobtread')).includes('Acme Builders'));
  await page.fill('[data-jt=search]', 'river'); await page.waitForFunction(() => document.querySelectorAll('[data-jt-job]').length === 1);
  await page.fill('[data-jt=search]', ''); await page.waitForFunction(() => document.querySelectorAll('[data-jt-job]').length === 3);
  await page.click('[data-jt-job=job00000001]'); await page.waitForSelector('[data-jt-file]');
  await page.click('[data-jt=link]'); assert.equal(await ev(() => __bb.state.jobtread?.jobNumber), '1042', 'open document linked to the job');
  // Save (⌘S) on a linked drawing goes to the job; saving again replaces Bellbeam's own previous copy, never the original
  await page.locator('#viewport').click({ position: { x: 5, y: 5 } }); await page.keyboard.press('ControlOrMeta+s'); await page.waitForSelector('.modal input');
  assert.equal(await page.inputValue('.modal input'), 'roundtrip (marked up).pdf'); await page.selectOption('.modal select >> nth=0', 'Plans'); await page.click('.modal .primary');
  await page.waitForFunction(() => /Saved to JobTread/.test(document.querySelector('#toast')?.textContent || ''));
  const save1 = jtm.log.files[0].id; assert.equal(jtm.log.files.length, 1); assert.equal(await ev(() => __bb.state.dirty), false, 'document is clean after saving to JobTread');
  assert.equal(await ev(() => __bb.state.jobtread.savedFileId), save1);
  await run('add_markups', { markups: [{ type: 'text', page: 1, points: [[900, 1000]], text: 'second save' }] }); assert.equal(await ev(() => __bb.state.dirty), true);
  await page.keyboard.press('ControlOrMeta+s'); await page.waitForFunction(id => __bb.state.jobtread.savedFileId !== id && !__bb.state.dirty, save1);
  assert.equal(await page.locator('.modal').count(), 0, 'no questions on later saves');
  assert.deepEqual([jtm.log.files.length, jtm.log.deleted.map(f => f.id)], [1, [save1]], 'the earlier Bellbeam copy was replaced, leaving one current file');
  assert.ok(jtm.log.files[0].bytes.length > 20000 && jtm.log.files[0].folder === 'Plans');
  await page.click('#right [data-tab=jobtread]'); await page.click('[data-jt=save-opts]'); await page.selectOption('.modal select >> nth=2', 'Keep every save as a separate version'); await page.click('.modal .primary');
  await page.waitForFunction(() => /v3\.pdf/.test(document.querySelector('#toast')?.textContent || ''));
  assert.deepEqual([jtm.log.files.map(f => f.name), jtm.log.deleted.length], [['roundtrip (marked up).pdf', 'roundtrip (marked up) v3.pdf'], 1], 'with versions chosen, nothing is removed');
  assert.equal(jtm.log.plans.length, 0, 'Plans are untouched unless chosen');
  const nSaved = await ev(() => __bb.state.markups.length), lastSave = jtm.log.files[1].id;
  await page.click('[data-jt=back]'); await page.click('[data-jt-job=job00000001]'); await page.waitForSelector(`[data-jt-file=${lastSave}]`); await page.click(`[data-jt-file=${lastSave}]`);
  await page.waitForFunction(() => __bb.state.fileName === 'roundtrip (marked up) v3.pdf');
  assert.deepEqual(await ev(() => [__bb.state.markups.length, __bb.state.jobtread.savedFileId, __bb.state.jobtread.savePolicy, __bb.state.dirty]), [nSaved, lastSave, 'versions', false], 'a save reopened from JobTread keeps its markups editable and knows it is the current copy');
  await page.locator('.tab.on [data-tab-x]').click(); await page.waitForFunction(() => __bb.state.fileName !== 'roundtrip (marked up) v3.pdf');
  if (await ev(() => __bb.state.fileName) !== keep.name) await page.locator('.tab').nth(tabsBefore - 1).click(); await page.waitForFunction(n => __bb.state.fileName === n, keep.name);
  // Plans: with "Files and Plans", every sheet becomes a plan (named by sheet number, carrying its scale); saving again adds versions, not duplicates
  await page.click('#right [data-tab=jobtread]'); await page.click('[data-jt=save-opts]');
  await page.selectOption('.modal select >> nth=1', 'Files and Plans'); await page.selectOption('.modal select >> nth=2', 'Replace my previous save (one current copy)'); await page.click('.modal .primary');
  await page.waitForFunction(() => /new plan\(s\)/.test(document.querySelector('#toast')?.textContent || ''));
  const nPg = await ev(() => __bb.state.pages.length), pl = jtm.log.plans;
  assert.equal(pl.length, nPg, 'one plan per sheet'); assert.equal(pl[0].name, 'A-101'); assert.ok(Math.abs(pl[0].scale - 59.055) < 0.01, `1/4" = 1'-0" is sent as JobTread's scale (${pl[0].scale})`);
  assert.deepEqual(pl.map(p => p.page), Array.from({ length: nPg }, (_, i) => i + 1)); const firstPlanFile = pl[0].file.id;
  await run('add_markups', { markups: [{ type: 'text', page: 1, points: [[900, 1040]], text: 'plan v2' }] }); await page.keyboard.press('ControlOrMeta+s');
  await page.waitForFunction(() => /plan version\(s\)/.test(document.querySelector('#toast')?.textContent || ''));
  assert.equal(jtm.log.plans.length, nPg, 'no duplicate plans on a second save'); assert.ok(pl[0].file.id !== firstPlanFile && pl[0].versions.includes(firstPlanFile), 'the plan now points at the new file and keeps the old one as a version');
  assert.ok(jtm.log.files.some(f => f.id === pl[0].file.id) && jtm.log.deleted.some(f => f.id === firstPlanFile), 'the earlier copy was removed only after the plans moved to the new file');
  console.log('save to Plans:', pl.map(p => p.name).join(', '));
  const origStillThere = await run('jobtread_list_files', { job_id: 'job00000001' }); assert.ok(origStillThere.files.some(f => f.id === 'file00000001'), 'the original drawing is untouched');
  console.log('save to JobTread: ok');
  await page.click('[data-jt=send-pdf]'); await page.selectOption('.modal select >> nth=0', 'Plans'); await page.click('.modal .primary');
  await page.waitForFunction(() => /Sent to JobTread/.test(document.querySelector('#toast')?.textContent || ''));
  const sent = jtm.log.files[jtm.log.files.length - 1];
  assert.ok(sent.name.endsWith('(marked up).pdf') && sent.folder === 'Plans' && sent.jobId === 'job00000001' && sent.bytes.subarray(0, 5).toString() === '%PDF-' && sent.bytes.length > 20000, 'marked-up PDF uploaded to the job folder');
  await page.click('[data-jt=send-budget]'); await page.waitForSelector('.modal.xwide');
  const areaRow = await ev(() => { const i = [...document.querySelectorAll('.modal [data-k=name]')].findIndex(x => x.value === 'Area'); return { i, unit: document.querySelector(`.modal [data-r="${i}"][data-k=unit]`).value, cost: document.querySelector(`.modal [data-r="${i}"][data-k=cost]`).value }; });
  assert.deepEqual([areaRow.unit, areaRow.cost], ['u2', '4.5'], 'square feet matched to the JobTread unit and the unit cost carried over');
  await page.selectOption('.modal [data-g=code]', 'cc1'); await page.selectOption('.modal [data-g=type]', 'ct1'); await page.click('.modal .primary');
  await page.waitForFunction(() => /item\(s\) to the job budget/.test(document.querySelector('#toast')?.textContent || ''));
  const grp = jtm.log.groups[0], areaLine = grp.lineItems.find(l => l.name === 'Area');
  assert.equal(grp.jobId, 'job00000001'); assert.deepEqual([areaLine.quantity, areaLine.unitCost, areaLine.unitId, areaLine.costCodeId, areaLine.costTypeId, areaLine._type], [624, 4.5, 'u2', 'cc1', 'ct1', 'costItem']);
  console.log('JobTread budget group:', grp.name, '|', grp.lineItems.map(l => l.name).join(', '));
  assert.ok(!grp.lineItems.some(l => /ACME|seal|Stamp|RFI|Revision/.test(l.name)), 'stamps and review markups are not sent to the budget by default');
  await page.fill('#l-q', 'GFCI Receptacle'); await page.click('[data-jt=send-todos]'); await page.waitForSelector('.modal textarea'); await page.click('.modal .primary');
  await page.waitForFunction(() => /to-do\(s\) created/.test(document.querySelector('#toast')?.textContent || ''));
  assert.equal(jtm.log.tasks.length, 2); assert.ok(jtm.log.tasks.every(t => t.isToDo === true && t.notify === false && t.targetType === 'job' && /Sheet A-101|Page 1/.test(t.description)));
  assert.equal(await ev(() => __bb.state.markups.filter(m => m.jtTaskId).length), 2, 'markups remember their to-do');
  await page.click('[data-jt=send-todos]'); await page.waitForFunction(() => /already a JobTread to-do/.test(document.querySelector('#toast')?.textContent || '')); assert.equal(jtm.log.tasks.length, 2, 'no duplicate to-dos');
  // the sheet is in the job's Plans, so each to-do was pinned on its plan where the markup is
  const gf = await ev(() => __bb.state.markups.filter(m => m.jtTaskId).map(m => m.pts[0].map(Math.round)));
  assert.equal(jtm.log.pins.length, 2); assert.ok(jtm.log.pins.every(p => p.planId === jtm.log.plans[0].id) && gf.some(g => Math.abs(g[0] - jtm.log.pins[0].x) < 2 && Math.abs(g[1] - jtm.log.pins[0].y) < 2), 'pins sit on the markups');
  // to-do progress comes back from JobTread
  jtm.log.tasks[0].progress = 1; await page.click('[data-jt=todo-status]'); await page.waitForFunction(() => /newly completed/.test(document.querySelector('#toast')?.textContent || ''));
  assert.deepEqual(await ev(() => __bb.state.markups.filter(m => m.jtTaskId).map(m => m.status).sort()), ['Completed', 'Open'], 'a finished to-do marks its markup Completed');
  // pricing from the catalog: an exact-name catalog item prices the takeoff and stays linked when sent to the budget; job-level items are not catalog items
  await page.fill('#l-q', ''); await page.click('[data-jt=catalog]'); await page.waitForFunction(() => /priced from your JobTread catalog/.test(document.querySelector('#toast')?.textContent || ''));
  assert.equal(await ev(() => __bb.state.costs.Area.price), 5.25); assert.equal(await ev(() => __bb.state.costs.Length?.price || 0), 0, 'a job\'s own item named Length is not treated as a catalog item');
  await page.click('[data-jt=send-budget]'); await page.waitForSelector('.modal.xwide'); await page.click('.modal .primary'); await page.waitForFunction(k => document.querySelectorAll('.modal').length === 0 && k, true);
  await page.waitForFunction(() => /to the job budget/.test(document.querySelector('#toast')?.textContent || ''));
  const catLine = jtm.log.groups[1].lineItems.find(l => l.name === 'Area'); assert.deepEqual([catLine.organizationCostItemId, catLine.unitCost, catLine.unitPrice, catLine.unitId, catLine.costCodeId, catLine.costTypeId], ['cat1', 5.25, 9, 'u2', 'cc1', 'ct1'], 'catalog link, price, unit and codes carried into the budget');
  // daily log and an internal note
  await page.click('[data-jt=daily-log]'); await page.waitForSelector('.modal textarea'); await page.fill('.modal textarea', 'Rough-in inspection passed.'); await page.click('.modal .primary');
  await page.waitForFunction(() => /Daily log added/.test(document.querySelector('#toast')?.textContent || ''));
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(jtm.log.dailyLogs[0].date) && jtm.log.dailyLogs[0].notes === 'Rough-in inspection passed.' && jtm.log.dailyLogs[0].notify === false && jtm.log.dailyLogs[0].jobId === 'job00000001');
  await page.click('[data-jt=note]'); await page.waitForSelector('.modal textarea'); await page.fill('.modal textarea', 'Owner asked about outlet heights.'); await page.click('.modal .primary');
  await page.waitForFunction(() => /Note posted/.test(document.querySelector('#toast')?.textContent || ''));
  const cm = jtm.log.comments[0]; assert.deepEqual([cm.targetType, cm.isVisibleToInternalRoles, cm.isVisibleToCustomerRoles, cm.isVisibleToVendorRoles, cm.isVisibleToAll], ['job', true, false, false, false], 'notes are posted for the internal team only');
  // an RFI created from a markup can go straight into the job's files
  await ev(() => { __bb.setTool('select'); }); const rfiM = await ev(() => __bb.state.markups.find(m => m.type === 'cloud').id);
  await page.evaluate(id => { const s = __bb.state.selection; s.clear(); s.add(id); }, rfiM); await page.click('#right [data-tab=session]'); await page.click('#left [data-tab=tools]');
  await page.locator('#viewport').click({ position: { x: 5, y: 5 } }); await ev(() => document.querySelector('.tab.on').click());
  await page.evaluate(id => { const m = __bb.state.markups.find(x => x.id === id), el = document.querySelector(`.page svg [data-id="${id}"] path:nth-of-type(2)`); const r = el.getBoundingClientRect(); window.__pt = [r.left + 2, r.top + r.height / 2]; void m; }, rfiM);
  const ptc = await ev(() => window.__pt); await page.mouse.click(ptc[0], ptc[1]); await page.waitForSelector('[data-doc=RFI]'); const filesBefore = jtm.log.files.length;
  await page.click('[data-doc=RFI]'); await page.waitForSelector('.modal textarea'); assert.ok((await page.textContent('.modal')).includes("The JobTread job's files")); await page.click('.modal .primary');
  await page.waitForFunction(() => /added to the files of/.test(document.querySelector('#toast')?.textContent || '') || /RFI-\d+ created/.test(document.querySelector('#toast')?.textContent || ''));
  await page.waitForFunction(k => true, 0); assert.equal(jtm.log.files.length, filesBefore + 1); assert.ok(/^RFI-\d+/.test(jtm.log.files[jtm.log.files.length - 1].name), 'the RFI PDF is on the job');
  await page.click('#right [data-tab=jobtread]');
  console.log('JobTread extras: pins, status, catalog, daily log, note, RFI to job: ok');
  if (shots) { await page.waitForTimeout(400); await page.screenshot({ path: `${shots}/jobtread.png` }); }
  await page.click('[data-jt=back]'); await page.click('[data-jt-job=job00000001]'); await page.waitForSelector('[data-jt-file=file00000001]');
  await page.click('[data-jt-file=file00000001]'); await page.waitForFunction(() => __bb.state.fileName === 'A-101 Floor Plan.pdf' && __bb.state.pages.length === 2);
  assert.deepEqual(await ev(() => [__bb.state.jobtread?.jobId, __bb.state.jobtread?.saveTo, __bb.state.jobtread?.savedFileId]), ['job00000001', 'jobtread', undefined], 'an original opened from JobTread is linked, saves to the job, and is never marked for replacement');
  const jtTools = await run('jobtread_search_jobs', { query: 'garage' }); assert.equal(jtTools.jobs[0].number, '1039', 'Claude can search jobs');
  await page.locator('.tab.on [data-tab-x]').click(); await page.waitForFunction(() => __bb.state.fileName !== 'A-101 Floor Plan.pdf');
  if (await ev(() => __bb.state.fileName) !== keep.name) await page.locator('.tab').nth(tabsBefore - 1).click();
  await page.waitForFunction(n => __bb.state.fileName === n, keep.name);
  assert.ok(jtm.log.queries.every(q => q.$.grantKey === 'test-key'), 'every request carried the key in the query input');
  await page.click('[data-jt=disconnect]'); await page.waitForSelector('[data-jt=connect]'); assert.equal(await ev(() => sessionStorage.getItem('bb.jt.key')), null, 'disconnect removes the key');
  jtm.close(); console.log('JobTread flow: ok (', jtm.log.queries.length, 'schema-checked requests )');
  // ---- symbol catalog integrity ----
  const symInfo = await ev(() => ({ n: __bb.SYMBOLS.length, ids: new Set(__bb.SYMBOLS.map(s => s.id)).size, names: new Set(__bb.SYMBOLS.map(s => s.cat + '|' + s.name)).size }));
  assert.equal(symInfo.ids, symInfo.n, 'every symbol id is unique'); assert.equal(symInfo.names, symInfo.n, 'no duplicate symbol names within a category');
  // ---- Claude chat loop with a scripted model: tools run, and a failed turn leaves no broken history ----
  const chat = await ev(async () => {
    const real = __bb.bridge.claude, calls = [], said = [], errs = []; __bb.resetChat();
    const script = [
      { content: [{ type: 'text', text: 'Checking.' }, { type: 'tool_use', id: 't1', name: 'get_document_info', input: {} }], stop_reason: 'tool_use' },
      { error: 'Rate limited' },
      { content: [{ type: 'tool_use', id: 't2', name: 'find_text', input: { query: 'GFCI' } }], stop_reason: 'tool_use' },
      { content: [{ type: 'text', text: 'Found the GFCI notes.' }], stop_reason: 'end_turn' },
    ];
    __bb.bridge.claude = async p => { calls.push(JSON.parse(JSON.stringify(p.messages))); return script.shift(); };
    const evs = { text: s => said.push(s), tool: () => {}, error: s => errs.push(s) };
    await __bb.ask('first', evs, { cancelled: false }); await __bb.ask('second', evs, { cancelled: false });
    __bb.bridge.claude = real; __bb.resetChat();
    return { said, errs, third: calls[2].map(m => m.role + ':' + (typeof m.content === 'string' ? m.content : m.content.map(c => c.type).join('+'))), toolResult: calls[3][2].content[0].content.slice(0, 60) };
  });
  assert.deepEqual(chat.errs, ['Rate limited']); assert.deepEqual(chat.third, ['user:second'], 'the failed turn was rolled back completely');
  assert.ok(chat.said.includes('Found the GFCI notes.') && /"total":\d+/.test(chat.toolResult), 'tool results flow back to the model');
  // autosave → reload → resume
  const nNow = await page.evaluate(() => __bb.state.markups.length);
  await page.waitForTimeout(1800); await page.evaluate(() => { __bb.state.dirty = false; }); await page.reload();
  await page.waitForSelector('#b-recover:not([hidden])'); await page.click('#b-recover'); await page.waitForFunction(n => __bb.state.fileName === n && __bb.tabs.length >= 2, keep.name); await page.waitForSelector('.page canvas[data-s]');
  assert.equal(await page.evaluate(() => __bb.state.fileName), keep.name); assert.ok(await page.evaluate(() => __bb.tabs.length) >= 2, 'every open document is restored');
  assert.equal(await page.evaluate(() => __bb.state.markups.length), nNow, 'autosave restores markups after a reload');
  assert.equal(await page.evaluate(() => __bb.loadStamps().length), 2, 'custom stamps are still in the app after a restart');
  assert.equal(await page.evaluate(() => __bb.state.changeOrders.length), 1, 'and the change-order log');
  // ---- "What's new" appears once after an update, not on a first launch ----
  const wn = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: shots ? 2 : 1 });
  await wn.goto('http://localhost:4317/'); await wn.waitForFunction(() => localStorage.getItem('bb.seenVersion'));
  assert.equal(await wn.locator('#whatsnew').count(), 0, 'nothing on a first-ever launch');
  await wn.evaluate(() => localStorage.setItem('bb.seenVersion', '0.9.0')); await wn.reload(); await wn.waitForSelector('#whatsnew li');
  const wnText = await wn.textContent('#whatsnew'); assert.ok(/What's new in Bellbeam \d+\.\d+\.\d+/.test(wnText) && (await wn.locator('#whatsnew li').count()) >= 1, wnText);
  if (shots) await wn.screenshot({ path: '/tmp/bb-whatsnew.png' });
  await wn.click('#whatsnew button'); await wn.reload(); await wn.waitForFunction(() => localStorage.getItem('bb.seenVersion')); await wn.waitForTimeout(400);
  assert.equal(await wn.locator('#whatsnew').count(), 0, 'not shown again for the same version');
  await wn.click('#b-prefs'); await wn.click(".ctx >> text=What's new"); await wn.waitForSelector('#whatsnew li'); await wn.close();
  console.log("what's new popup: ok");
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
} catch (e) { failed = true; console.error('FAILED:', e.message, (e.stack || '').split('\n').filter(l => l.includes('smoke.mjs')).slice(0, 2).join(' ')); }
await browser.close(); vite.kill(); relay.kill();
process.exit(failed ? 1 : 0);
