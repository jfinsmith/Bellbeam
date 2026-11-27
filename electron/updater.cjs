// In-app updates from GitHub Releases.
// Checks the latest release, downloads the build for this Mac, verifies it, then swaps the app bundle and relaunches.
// (Squirrel-based auto-update needs an Apple Developer ID signature; this works for unsigned / ad-hoc signed builds.)
const { app, net, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);

const REPO = 'jfinsmith/Bellbeam';
const BUNDLE_ID = 'com.bellbeam.app';
// Test hook, ignored in packaged builds: {"api": url, "target": dir, "relaunch": shell command}
const TEST = !app.isPackaged && process.env.BELLBEAM_UPDATE_TEST ? JSON.parse(process.env.BELLBEAM_UPDATE_TEST) : null;
const API = TEST ? TEST.api : `https://api.github.com/repos/${REPO}/releases/latest`;
const mac = process.platform === 'darwin';

let notify = () => {};
let found = null; // { version, notes, page, url, size, digest }
let staged = null; // { dir, app } once downloaded and verified
let busy = false;

const parse = v => String(v).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
function newer(a, b) { const x = parse(a), y = parse(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }

/** Path of the .app bundle being replaced, or a reason it cannot be replaced in place. */
function target() {
  if (TEST) return { path: TEST.target };
  if (!mac || !app.isPackaged) return { reason: 'In-app updates are only available in the installed Mac app.' };
  const bundle = path.resolve(process.execPath, '..', '..', '..');
  if (!bundle.endsWith('.app')) return { reason: 'Could not locate the app bundle.' };
  if (bundle.includes('/AppTranslocation/') || bundle.startsWith('/Volumes/')) return { reason: 'Move Bellbeam to your Applications folder and open it from there, then update.' };
  try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); fs.accessSync(bundle, fs.constants.W_OK); } catch { return { reason: 'Bellbeam does not have permission to replace itself in this folder.' }; }
  return { path: bundle };
}

async function check(manual = false) {
  if (busy) return;
  try {
    const res = await net.fetch(API, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Bellbeam-Updater' } });
    if (res.status === 404) { if (manual) notify({ status: 'none', current: app.getVersion() }); return; }
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const rel = await res.json(), version = String(rel.tag_name || '').replace(/^v/, '');
    if (!version || !newer(version, app.getVersion())) { if (manual) notify({ status: 'none', current: app.getVersion() }); return; }
    const asset = (rel.assets || []).find(a => a.name.endsWith(`-${process.arch}.zip`));
    if (!found || found.version !== version) staged = null;
    found = { version, notes: String(rel.body || '').slice(0, 4000), page: rel.html_url, url: asset && asset.browser_download_url, size: asset && asset.size, digest: asset && asset.digest };
    const t = target();
    notify({ status: staged ? 'ready' : 'available', version, current: app.getVersion(), notes: found.notes, page: found.page, canInstall: !!(found.url && t.path), reason: !found.url ? 'This release has no build for this Mac.' : t.reason });
  } catch (e) { if (manual) notify({ status: 'error', message: `Could not check for updates: ${e.message}` }); }
}

async function download() {
  if (busy || !found || !found.url) return;
  if (staged) { notify({ status: 'ready', version: found.version }); return; }
  busy = true;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bellbeam-update-')), zip = path.join(dir, 'update.zip');
  try {
    const res = await net.fetch(found.url, { headers: { 'user-agent': 'Bellbeam-Updater' } });
    if (!res.ok || !res.body) throw new Error(`download failed (${res.status})`);
    const total = +res.headers.get('content-length') || found.size || 0, hash = crypto.createHash('sha256'), out = fs.createWriteStream(zip);
    let got = 0, last = 0;
    for await (const chunk of res.body) {
      hash.update(chunk); got += chunk.length;
      if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
      if (Date.now() - last > 150) { last = Date.now(); notify({ status: 'downloading', version: found.version, percent: total ? Math.round(got / total * 100) : 0 }); }
    }
    await new Promise((r, j) => out.end(e => e ? j(e) : r()));
    const sum = hash.digest('hex');
    if (found.digest && found.digest.startsWith('sha256:') && found.digest.slice(7) !== sum) throw new Error('the download did not match the published checksum');
    const unpacked = path.join(dir, 'new'); fs.mkdirSync(unpacked);
    if (mac) await run('/usr/bin/ditto', ['-x', '-k', zip, unpacked]); else await run('unzip', ['-q', zip, '-d', unpacked]);
    fs.unlinkSync(zip);
    const name = fs.readdirSync(unpacked).find(n => mac ? n.endsWith('.app') : true);
    if (!name) throw new Error('the update did not contain the app');
    const newApp = path.join(unpacked, name);
    if (mac) {
      const plist = fs.readFileSync(path.join(newApp, 'Contents', 'Info.plist'), 'utf8');
      const val = k => (plist.match(new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`)) || [])[1];
      if (val('CFBundleIdentifier') !== BUNDLE_ID) throw new Error('the update is not a Bellbeam build');
      if (val('CFBundleShortVersionString') !== found.version) throw new Error('the update is not the announced version');
    }
    staged = { dir, app: newApp };
    notify({ status: 'ready', version: found.version });
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    notify({ status: 'error', message: `Update failed: ${e.message}`, page: found.page });
  } finally { busy = false; }
}

/** Hand over to a small script that waits for this process to exit, swaps the bundle (restoring the old one if the copy fails) and relaunches. */
function restart() {
  const t = target(); if (!staged || !t.path) return;
  const script = path.join(staged.dir, 'swap.sh');
  fs.writeFileSync(script, `#!/bin/sh
while kill -0 "$BB_PID" 2>/dev/null; do sleep 0.3; done
OLD="$BB_TARGET.previous"
rm -rf "$OLD"
if mv "$BB_TARGET" "$OLD"; then
  if $BB_COPY "$BB_NEW" "$BB_TARGET"; then rm -rf "$OLD"; else rm -rf "$BB_TARGET"; mv "$OLD" "$BB_TARGET"; fi
fi
sh -c "$BB_RELAUNCH"
rm -rf "$BB_TMP"
`, { mode: 0o700 });
  const env = { ...process.env, BB_PID: String(process.pid), BB_TARGET: t.path, BB_NEW: staged.app, BB_TMP: staged.dir, BB_COPY: mac ? '/usr/bin/ditto' : 'cp -a',
    BB_RELAUNCH: TEST ? TEST.relaunch : 'open -n "$BB_TARGET"' };
  spawn('/bin/sh', [script], { detached: true, stdio: 'ignore', env }).unref();
  app.quit();
}

function start(send) {
  notify = send;
  if (!TEST && !(mac && app.isPackaged)) return;
  setTimeout(() => check(false), TEST ? 300 : 8000);
  setInterval(() => check(false), 4 * 3600 * 1000).unref();
}
module.exports = { start, check, download, restart, openPage: () => found && shell.openExternal(found.page), newer };
