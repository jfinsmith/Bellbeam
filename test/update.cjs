// Exercises the in-app updater end to end against a fake release server:
// popup → download with checksum → unpack → quit → bundle swapped → relaunch command run.
// On Linux this uses unzip/cp where the Mac uses ditto/open; the Mac-only commands are not covered here.
const { _electron } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
(async () => {
  const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-upd-'));
  const target = path.join(tmp, 'Bellbeam.app'), marker = path.join(tmp, 'relaunched');
  fs.mkdirSync(target); fs.writeFileSync(path.join(target, 'version.txt'), 'old');
  fs.mkdirSync(path.join(tmp, 'src', 'Bellbeam.app'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'src', 'Bellbeam.app', 'version.txt'), 'new');
  execFileSync('zip', ['-qr', path.join(tmp, 'u.zip'), 'Bellbeam.app'], { cwd: path.join(tmp, 'src') });
  const zip = fs.readFileSync(path.join(tmp, 'u.zip')), sha = crypto.createHash('sha256').update(zip).digest('hex');
  let badSum = true;
  const srv = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${srv.address().port}`;
    if (req.url === '/latest') return res.end(JSON.stringify({ tag_name: 'v99.0.0', body: '- Faster takeoff\n- Bug fixes', html_url: base + '/page', assets: [{ name: `Bellbeam-99.0.0-${process.arch}.zip`, size: zip.length, browser_download_url: base + '/zip', digest: 'sha256:' + (badSum ? '0'.repeat(64) : sha) }] }));
    if (req.url === '/zip') return res.end(zip);
    res.statusCode = 404; res.end();
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const app = await _electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron'), cwd: root, args: ['.', '--no-sandbox'],
    env: { ...process.env, BELLBEAM_TEST: '1', BELLBEAM_UPDATE_TEST: JSON.stringify({ api: `http://127.0.0.1:${srv.address().port}/latest`, target, relaunch: `touch "${marker}"` }) } });
  const w = await app.firstWindow();
  // the window is created hidden and shown once it has sized itself; wait for that before clicking
  for (let i = 0; i < 100 && !(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())); i++) await new Promise(r => setTimeout(r, 100));
  await w.waitForSelector('#update [data-u=download]', { timeout: 15000 });
  console.log('popup:', await w.textContent('#update h3'), '|', (await w.textContent('#update .notes')).replace(/\n/g, ' / '));
  await w.click('#update [data-u=download]');
  await w.waitForFunction(() => /checksum/.test(document.querySelector('#update')?.textContent || ''), null, { timeout: 15000 });
  console.log('tampered download rejected:', (await w.textContent('#update .why')));
  const untouched = fs.readFileSync(path.join(target, 'version.txt'), 'utf8') === 'old';
  badSum = false;
  await w.evaluate(() => window.bellbeam.update('check'));
  await w.waitForSelector('#update [data-u=download]'); await w.click('#update [data-u=download]');
  await w.waitForSelector('#update [data-u=restart]', { timeout: 15000 });
  const closed = new Promise(r => app.on('close', r));
  await w.click('#update [data-u=restart]').catch(() => {});
  await closed;
  for (let i = 0; i < 50 && !fs.existsSync(marker); i++) await new Promise(r => setTimeout(r, 200));
  const now = fs.readFileSync(path.join(target, 'version.txt'), 'utf8');
  console.log('bundle after update:', now, '| relaunch ran:', fs.existsSync(marker), '| old copy removed:', !fs.existsSync(target + '.previous'));
  srv.close();
  const ok = untouched && now === 'new' && fs.existsSync(marker) && !fs.existsSync(target + '.previous');
  console.log(ok ? 'UPDATE PASSED' : 'UPDATE FAILED'); process.exit(ok ? 0 : 1);
})().catch(e => { console.error('ERR', e); process.exit(1); });
