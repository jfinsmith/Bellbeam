// Bug report / feature request, end to end: the form in the browser build and in the desktop app, delivered to the real
// feedback/Code.gs running in a small stand-in for Google Apps Script (which, like Google, answers a POST with a redirect).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const { chromium, _electron } = createRequire(import.meta.url)('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), shots = process.env.SHOTS || '';

export function startReceiver() {
  const mails = [], props = {}, cache = {}, answers = {}; let n = 0; const ctl = { mails, cache, loseReply: false, posts: 0 };
  const out = t => ({ text: t, setMimeType() { return this; } });
  const gs = vm.createContext({ ContentService: { createTextOutput: out, MimeType: { JSON: 'json' } }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) }, CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) }, MailApp: { sendEmail: m => mails.push(m) }, Utilities: { base64Decode: b => Buffer.from(b, 'base64'), newBlob: (bytes, type, name) => ({ bytes, type, name }) } });
  vm.runInContext(fs.readFileSync(path.join(root, 'feedback/Code.gs'), 'utf8'), gs);
  const srv = http.createServer((req, res) => {
    const cors = { 'access-control-allow-origin': '*' };
    if (req.method === 'GET') { const a = answers[req.url]; if (ctl.loseReply || !a) { res.writeHead(500); return res.end('<html>error</html>'); } res.writeHead(200, { ...cors, 'content-type': 'application/json' }); return res.end(a); }
    if (req.method !== 'POST') { res.writeHead(405); return res.end(); } // Apps Script does not answer CORS preflights either
    const c = []; req.on('data', d => c.push(d)); req.on('end', () => { ctl.posts++; const id = '/echo' + (++n); answers[id] = gs.doPost({ postData: { contents: Buffer.concat(c).toString() } }).text; res.writeHead(302, { ...cors, location: id }); res.end(); });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(Object.assign(ctl, { url: `http://127.0.0.1:${srv.address().port}/exec`, close: () => srv.close(), doPost: o => JSON.parse(gs.doPost({ postData: { contents: typeof o === 'string' ? o : JSON.stringify(o) } }).text) }))));
}
const jpegSize = b => { for (let i = 2; i < b.length;) { const m = b[i + 1], len = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + len; } };

const rx = await startReceiver(), vite = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', '4331', '--strictPort', '--bypass-lock'], { cwd: root, stdio: 'ignore' });
for (let i = 0; i < 60; i++) { try { await fetch('http://localhost:4331/'); break; } catch { await new Promise(r => setTimeout(r, 250)); } }
let browser, app, failed = false;
try {
  // ---- the receiver itself ----
  const base = { app: 'bellbeam', id: crypto.randomUUID(), kind: 'bug', text: '<img src=x onerror=alert(1)> broke', name: 'A <b>', email: 'x@y.com\nBcc: z@z.com', details: 'd', at: 'now' };
  assert.deepEqual(rx.doPost(base), { ok: true }); const m0 = rx.mails[0];
  assert.equal(m0.to, 'owner@example.com'); assert.ok(m0.subject.startsWith('[Bellbeam Bug] ') && !m0.htmlBody.includes('<img src=x') && !m0.htmlBody.includes('A <b>')); assert.equal(m0.replyTo, undefined, 'a malformed reply address is not used');
  assert.equal(rx.doPost(base).duplicate, true); assert.equal(rx.mails.length, 1);
  for (const bad of ['not json', { ...base, id: crypto.randomUUID(), kind: 'other' }, { ...base, id: crypto.randomUUID(), text: '  ' }, { ...base, id: crypto.randomUUID(), app: 'x' }]) assert.equal(rx.doPost(bad).ok, false);
  for (let i = 0; i < 40; i++) rx.doPost({ ...base, id: crypto.randomUUID() }); assert.equal(rx.mails.length, 30, 'hourly limit holds');
  for (const k in rx.cache) delete rx.cache[k]; rx.mails.length = 0;

  // ---- browser build ----
  browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto('http://localhost:4331/'); await page.evaluate(() => document.body.classList.add('desktop'));
  assert.ok(await page.evaluate(() => document.querySelector('#top').offsetHeight) <= 50, 'toolbar still fits on one row at 1440 wide');
  await page.click('#b-sample'); await page.waitForSelector('.page canvas[data-s]'); await page.waitForTimeout(500);
  await page.evaluate(u => { window.__FEEDBACK_URL = u; }, rx.url);
  await page.click('#b-bug'); await page.waitForSelector('#feedback');
  assert.equal(await page.locator('#feedback [name=kind]:checked').count(), 0, 'nothing is preselected'); assert.ok(/The more you tell me, the better/.test(await page.textContent('#feedback')));
  await page.fill('#fb-text', 'Area tool closes early'); await page.click('#feedback .primary'); assert.match(await page.textContent('.fb-err'), /Choose Bug or Feature/); assert.equal(rx.posts, 0);
  await page.check('[name=kind][value=feature]'); assert.match(await page.getAttribute('#fb-text', 'placeholder'), /How often/); await page.check('[name=kind][value=bug]'); assert.match(await page.getAttribute('#fb-text', 'placeholder'), /expect instead/);
  await page.keyboard.press('Escape'); await page.click('#b-bug'); await page.waitForSelector('#feedback'); assert.equal(await page.inputValue('#fb-text'), 'Area tool closes early', 'closing by accident does not lose the text');
  await page.fill('#fb-text', 'Area tool closes early\nEvery time I click the third corner.'); await page.fill('#fb-name', 'Pat'); await page.fill('#fb-email', 'pat@example.com'); await page.click('#feedback .primary');
  await page.waitForFunction(() => /Sent/.test(document.querySelector('#toast')?.textContent || ''));
  const m1 = rx.mails[0]; assert.equal(m1.subject, '[Bellbeam Bug] Area tool closes early'); assert.equal(m1.replyTo, 'pat@example.com'); assert.match(m1.body, /third corner/); assert.match(m1.body, /Bellbeam \d+\.\d+\.\d+/); assert.match(m1.body, /2 page\(s\)/); assert.ok(m1.attachments[0].bytes.length > 20000);
  // offline: kept, then delivered once
  await page.evaluate(() => { window.__FEEDBACK_URL = 'http://127.0.0.1:9/exec'; }); await page.click('#b-bug'); await page.waitForSelector('#feedback'); await page.check('[name=kind][value=feature]'); await page.fill('#fb-text', 'Dark drawings'); await page.uncheck('#fb-inc'); await page.click('#feedback .primary');
  await page.waitForFunction(() => /Saved on this computer/.test(document.querySelector('#toast')?.textContent || '')); assert.equal(rx.mails.length, 1);
  rx.loseReply = true; await page.reload(); await page.evaluate(async u => { window.__FEEDBACK_URL = u; await __bb.flushFeedback(); }, rx.url); assert.equal(rx.mails.length, 2, 'delivered after a restart'); // but the confirmation was lost
  rx.loseReply = false; await page.evaluate(() => __bb.flushFeedback()); const posts = rx.posts; await page.evaluate(() => __bb.flushFeedback());
  assert.equal(rx.mails.length, 2, 'the retry is recognised, not emailed twice'); assert.equal(rx.posts, posts, 'and nothing is left waiting'); assert.equal(rx.mails[1].attachments, undefined, 'an unticked picture is not sent');
  // phone, field mode
  await page.setViewportSize({ width: 390, height: 780 }); await page.evaluate(() => document.querySelector('#b-field').click()); await page.click('#b-bug'); await page.waitForSelector('#feedback'); assert.ok(await page.evaluate(() => document.querySelector('#feedback .modal').getBoundingClientRect().right <= innerWidth), 'fits a phone');
  if (shots) await page.screenshot({ path: `${shots}/fb-phone.png` }); assert.deepEqual(errs, []); console.log('browser: ok');

  // ---- desktop app ----
  app = await _electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron'), cwd: root, args: ['.', '--no-sandbox'], env: { ...process.env, BELLBEAM_TEST: '1' } });
  const w = await app.firstWindow(); for (let i = 0; i < 100 && !(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())); i++) await new Promise(r => setTimeout(r, 100));
  await w.click('#b-sample'); await w.waitForSelector('.page canvas[data-s]'); await w.waitForTimeout(800); await w.evaluate(u => { window.__FEEDBACK_URL = u; }, rx.url);
  await app.evaluate(({ Menu }) => { Menu.getApplicationMenu().items.find(i => i.label === 'Help').submenu.items.find(i => /Report a Bug/.test(i.label)).click(); }); await w.waitForSelector('#feedback');
  if (shots) { await w.check('[name=kind][value=bug]'); await w.waitForTimeout(200); await w.screenshot({ path: `${shots}/fb-desktop.png` }); }
  await w.check('[name=kind][value=feature]'); await w.fill('#fb-text', 'Desktop request'); await w.click('#feedback .primary'); await w.waitForFunction(() => /Sent/.test(document.querySelector('#toast')?.textContent || ''));
  const m2 = rx.mails[2], shot = m2.attachments[0].bytes, size = jpegSize(shot), win = await w.evaluate(() => [innerWidth, innerHeight]);
  assert.equal(m2.subject, '[Bellbeam Feature] Desktop request'); assert.match(m2.body, /desktop app/); assert.ok(Math.abs(size[0] / size[1] - win[0] / win[1]) < 0.02, `picture of the whole window (${size})`);
  if (shots) fs.writeFileSync(`${shots}/fb-sent.jpg`, shot);
  console.log('desktop: ok', size.join('x')); console.log('FEEDBACK PASSED');
} catch (e) { failed = true; console.error('FEEDBACK FAILED:', e.stack); }
await browser?.close(); await app?.close().catch(() => {}); vite.kill(); rx.close(); process.exit(failed ? 1 : 0);
