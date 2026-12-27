const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, safeStorage, shell, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const updater = require('./updater.cjs');

const DIST = path.join(__dirname, '..', 'dist');
let win = null;
let pendingFile = null;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const recentsFile = () => path.join(app.getPath('userData'), 'recent.json');
const loadRecents = () => { try { return JSON.parse(fs.readFileSync(recentsFile(), 'utf8')).filter(p => typeof p === 'string' && fs.existsSync(p)); } catch { return []; } };
function remember(p) {
  try { fs.writeFileSync(recentsFile(), JSON.stringify([p, ...loadRecents().filter(x => x !== p)].slice(0, 10))); app.addRecentDocument(p); } catch { /* the recent list is a convenience */ }
}
const readPdf = p => { remember(p); return { name: path.basename(p), path: p, bytes: new Uint8Array(fs.readFileSync(p)) }; };
let dirtyDocs = 0, quitting = false;
const TESTING = !app.isPackaged && !!process.env.BELLBEAM_TEST;
const send = (ch, payload) => win && win.webContents.send(ch, payload);

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 950, minWidth: 980, minHeight: 620, title: 'Bellbeam', backgroundColor: '#0b1220', show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // always open filling the screen (maximized, not full-screen), then show, so there is no flash of a small window
  win.once('ready-to-show', () => {
    if (!win) return;
    win.maximize();
    if (!win.isMaximized()) win.setBounds(screen.getDisplayMatching(win.getBounds()).workArea); // where the system ignores a maximize request, size it to the screen directly
    win.show();
  });
  win.loadURL('app://bellbeam/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-finish-load', () => { if (pendingFile) { send('open-file', readPdf(pendingFile)); pendingFile = null; } });
  win.on('close', e => {
    if (!dirtyDocs || quitting || TESTING) return;
    const r = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Cancel', 'Close Without Saving'], defaultId: 0, cancelId: 0,
      message: dirtyDocs === 1 ? 'One document has unsaved changes.' : `${dirtyDocs} documents have unsaved changes.`,
      detail: 'Bellbeam keeps a recovery copy on this Mac. If you close now, choose Resume on the start screen to pick the work back up.' });
    if (r === 0) e.preventDefault();
  });
  win.on('closed', () => { win = null; dirtyDocs = 0; });
}

function buildMenu() {
  const m = (label, cmd, accelerator) => ({ label, accelerator, click: () => send('menu', cmd) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ label: app.name, submenu: [{ role: 'about' }, { label: 'Check for Updates…', click: () => updater.check(true) }, m('Preferences…', 'prefs', 'CmdOrCtrl+,'), { type: 'separator' }, { role: 'services' }, { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'File', submenu: [m('Open…', 'open', 'CmdOrCtrl+O'), m('Close Tab', 'closeTab', 'CmdOrCtrl+W'), { type: 'separator' }, m('Save', 'save', 'CmdOrCtrl+S'), m('Save As…', 'saveAs', 'Shift+CmdOrCtrl+S'),
      { type: 'separator' }, m('Export Flattened PDF…', 'exportFlat', 'CmdOrCtrl+E'), m('Export Markups CSV…', 'exportCsv'), m('Markup Report…', 'report'), { type: 'separator' }, m('Print…', 'print', 'CmdOrCtrl+P'),
      ...(process.platform === 'darwin' ? [{ type: 'separator' }, { label: 'Open Recent', role: 'recentDocuments', submenu: [{ label: 'Clear Menu', role: 'clearRecentDocuments' }] }] : [])] },
    { label: 'Edit', submenu: [m('Undo', 'undo'), m('Redo', 'redo'), { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' }, m('Find…', 'find', 'CmdOrCtrl+F')] },
    { label: 'View', submenu: [m('Zoom In', 'zoomIn'), m('Zoom Out', 'zoomOut'), m('Fit Page', 'fitPage'), m('Fit Width', 'fitWidth'), { type: 'separator' }, m('Field Mode', 'fieldMode', 'Shift+CmdOrCtrl+M'), m('Show or Hide Markups', 'toggleMarkups', 'Shift+CmdOrCtrl+H'), m('Toggle Left Sidebar', 'toggleLeft', 'CmdOrCtrl+['), m('Toggle Right Sidebar', 'toggleRight', 'CmdOrCtrl+]'), { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, m('Next Tab', 'nextTab', 'Ctrl+Tab'), m('Previous Tab', 'prevTab', 'Ctrl+Shift+Tab'), { type: 'separator' }, { role: 'close', accelerator: 'Shift+CmdOrCtrl+W' }] },
    { label: 'Help', submenu: [m('Keyboard Shortcuts', 'help'), m("What's New", 'whatsNew'), { type: 'separator' }, m('Report a Bug or Request a Feature…', 'feedback'), ...(process.platform === 'darwin' ? [] : [{ label: 'Check for Updates…', click: () => updater.check(true) }])] },
  ]));
}

/* ---------- updates ---------- */
ipcMain.handle('update', (_e, action) => {
  if (action === 'check') return updater.check(true);
  if (action === 'download') return updater.download();
  if (action === 'restart') { quitting = true; return updater.restart(); }
  if (action === 'page') return updater.openPage();
});
ipcMain.handle('app:version', () => app.getVersion());

ipcMain.on('dirty', (_e, n) => { dirtyDocs = +n || 0; if (win && process.platform === 'darwin') win.setDocumentEdited(dirtyDocs > 0); });
app.on('before-quit', () => { if (!dirtyDocs) quitting = true; });
ipcMain.handle('file:recents', () => loadRecents().map(p => ({ name: path.basename(p), path: p })));
ipcMain.handle('file:openPath', (_e, p) => { try { return loadRecents().includes(p) ? readPdf(p) : null; } catch { return null; } });
ipcMain.handle('file:print', async (_e, { bytes, name }) => {
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'bellbeam-print-')), file = path.join(dir, String(name).replace(/[\\/:*?"<>|]/g, '-'));
  fs.writeFileSync(file, Buffer.from(bytes)); const err = await shell.openPath(file); if (err) throw new Error(err);
});

/* ---------- files ---------- */
ipcMain.handle('file:open', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  return r.canceled || !r.filePaths[0] ? null : readPdf(r.filePaths[0]);
});
ipcMain.handle('file:save', async (_e, { bytes, name, path: target, filters }) => {
  if (!target) {
    const r = await dialog.showSaveDialog(win, { defaultPath: name, filters: filters || [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  fs.writeFileSync(target, Buffer.from(bytes));
  if (/\.pdf$/i.test(target)) remember(target);
  return target;
});

/* ---------- Claude (the API key never reaches the renderer) ---------- */
const keyFile = () => path.join(app.getPath('userData'), 'anthropic.key');
// The encryption key for saved API keys lives in the macOS Keychain, and touching it can make macOS ask for the login
// password. So the Keychain is only consulted when a key file actually exists, and only at the moment the key is needed.
function loadKey() {
  if (!fs.existsSync(keyFile())) return null;
  try { return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(fs.readFileSync(keyFile())) : null; } catch { return null; }
}
ipcMain.handle('claude:setKey', (_e, key) => {
  if (!key) { try { fs.unlinkSync(keyFile()); } catch {} return true; }
  if (!safeStorage.isEncryptionAvailable()) return false;
  fs.writeFileSync(keyFile(), safeStorage.encryptString(String(key).trim()), { mode: 0o600 });
  return true;
});
ipcMain.handle('claude:hasKey', () => fs.existsSync(keyFile()) || !!process.env.ANTHROPIC_API_KEY); // no Keychain access just to ask
ipcMain.handle('claude:create', async (_e, params) => {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const key = loadKey();
  if (!key && !process.env.ANTHROPIC_API_KEY) return { error: 'Add your Anthropic API key first (key button in the Claude panel).' };
  const client = key ? new Anthropic({ apiKey: key }) : new Anthropic();
  try {
    return await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { error: 'That API key was rejected.' };
    if (e instanceof Anthropic.RateLimitError) return { error: 'Rate limited — try again in a moment.' };
    if (e instanceof Anthropic.APIConnectionError) return { error: 'Could not reach the Claude API. Check your connection.' };
    if (e instanceof Anthropic.APIError) return { error: `Claude API error ${e.status ?? ''}: ${e.message}` };
    return { error: String(e) };
  }
});

/* ---------- JobTread (the grant key stays in the main process, encrypted at rest) ---------- */
const JT_API = (!app.isPackaged && process.env.BELLBEAM_JT_API) || 'https://api.jobtread.com/pave';
const jtKeyFile = () => path.join(app.getPath('userData'), 'jobtread.key');
const jtKey = () => {
  if (TESTING && process.env.BELLBEAM_JT_TEST_KEY) return process.env.BELLBEAM_JT_TEST_KEY; // test hook, ignored in packaged builds
  if (!fs.existsSync(jtKeyFile())) return null;
  try { return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(fs.readFileSync(jtKeyFile())) : null; } catch { return null; }
};
ipcMain.handle('jt:setKey', (_e, key) => {
  if (!key) { try { fs.unlinkSync(jtKeyFile()); } catch {} return true; }
  if (!safeStorage.isEncryptionAvailable()) return false;
  fs.writeFileSync(jtKeyFile(), safeStorage.encryptString(String(key).trim()), { mode: 0o600 }); return true;
});
ipcMain.handle('jt:hasKey', () => !!(TESTING && process.env.BELLBEAM_JT_TEST_KEY) || fs.existsSync(jtKeyFile())); // no Keychain access just to ask
ipcMain.handle('jt:call', async (_e, query) => {
  const key = jtKey(); if (!key) return { error: 'Connect to JobTread first.' };
  try {
    const res = await net.fetch(JT_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: { $: { grantKey: key }, ...query } }) });
    const text = await res.text();
    if (!res.ok) return { error: text.slice(0, 500) || `JobTread answered ${res.status}` };
    return { data: JSON.parse(text) };
  } catch (e) { return { error: `Could not reach JobTread: ${e.message}` }; }
});
const webUrl = u => { const url = new URL(String(u)); if (url.protocol !== 'https:' && !(TESTING && url.protocol === 'http:')) throw new Error('Only https addresses are allowed'); return url.toString(); };
ipcMain.handle('http:get', async (_e, url) => {
  try { const res = await net.fetch(webUrl(url)); if (!res.ok) return { error: `Download failed (${res.status})` }; return { bytes: new Uint8Array(await res.arrayBuffer()) }; } catch (e) { return { error: e.message }; }
});
/* Feedback: a picture of Bellbeam's own window (needs no screen-recording permission), and delivery to the feedback receiver */
ipcMain.handle('feedback:screenshot', async () => {
  let img = await win.webContents.capturePage(); if (img.isEmpty()) return '';
  if (img.getSize().width > 1800) img = img.resize({ width: 1800, quality: 'best' });
  return 'data:image/jpeg;base64,' + img.toJPEG(82).toString('base64');
});
ipcMain.handle('feedback:system', () => `${process.platform === 'darwin' ? 'macOS' : process.platform} ${process.getSystemVersion()} (${process.arch})`);
ipcMain.handle('feedback:post', async (_e, { url, body }) => (await net.fetch(webUrl(url), { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: String(body), signal: AbortSignal.timeout(60000) })).text());
ipcMain.handle('http:send', async (_e, { url, method, headers, bytes }) => {
  try {
    const m = String(method || 'PUT').toUpperCase(); if (m !== 'PUT' && m !== 'POST') throw new Error('Unsupported upload method');
    const res = await net.fetch(webUrl(url), { method: m, headers: headers || {}, body: Buffer.from(bytes) });
    return res.ok ? { ok: true } : { error: `storage answered ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}` };
  } catch (e) { return { error: e.message }; }
});

/* ---------- Claude Desktop bridge: a token-protected, localhost-only door for mcp/server.mjs ---------- */
const http = require('node:http'), os = require('node:os'), crypto = require('node:crypto');
const pending = new Map();
ipcMain.on('mcp:result', (_e, { id, result, error }) => { const p = pending.get(id); if (p) { pending.delete(id); p({ result, error }); } });
const callRenderer = (name, input) => new Promise(resolve => {
  if (!win) return resolve({ error: 'Bellbeam has no window open.' });
  const id = crypto.randomUUID(); pending.set(id, resolve); send('mcp:call', { id, name, input });
  setTimeout(() => { if (pending.delete(id)) resolve({ error: 'Bellbeam did not answer in time.' }); }, 180000);
});
function startBridge() {
  const token = crypto.randomBytes(24).toString('hex'), dir = path.join(os.homedir(), '.bellbeam');
  const srv = http.createServer((req, res) => {
    const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.headers.authorization !== `Bearer ${token}`) return reply(401, { error: 'unauthorized' });
    if (req.method !== 'POST' || req.url !== '/call') return reply(404, { error: 'not found' });
    let body = ''; req.on('data', c => { body += c; if (body.length > 4e6) req.destroy(); });
    req.on('end', async () => { try { const { name, input } = JSON.parse(body); reply(200, await callRenderer(String(name), input)); } catch (e) { reply(400, { error: String(e) }); } });
  });
  srv.listen(0, '127.0.0.1', () => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ port: srv.address().port, token, pid: process.pid }), { mode: 0o600 });
  });
  app.on('will-quit', () => { try { fs.unlinkSync(path.join(dir, 'bridge.json')); } catch {} });
}

app.on('open-file', (e, p) => { e.preventDefault(); if (win && !win.webContents.isLoading()) send('open-file', readPdf(p)); else pendingFile = p; });
app.whenReady().then(() => {
  protocol.handle('app', req => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  buildMenu(); createWindow(); startBridge();
  updater.start(payload => send('update', payload));
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
