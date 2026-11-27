const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, safeStorage, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const updater = require('./updater.cjs');

const DIST = path.join(__dirname, '..', 'dist');
let win = null;
let pendingFile = null;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const readPdf = p => ({ name: path.basename(p), path: p, bytes: new Uint8Array(fs.readFileSync(p)) });
const send = (ch, payload) => win && win.webContents.send(ch, payload);

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 950, minWidth: 980, minHeight: 620, title: 'Bellbeam', backgroundColor: '#0b1220',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadURL('app://bellbeam/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-finish-load', () => { if (pendingFile) { send('open-file', readPdf(pendingFile)); pendingFile = null; } });
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  const m = (label, cmd, accelerator) => ({ label, accelerator, click: () => send('menu', cmd) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ label: app.name, submenu: [{ role: 'about' }, { label: 'Check for Updates…', click: () => updater.check(true) }, { type: 'separator' }, { role: 'services' }, { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'File', submenu: [m('Open…', 'open', 'CmdOrCtrl+O'), m('Close Tab', 'closeTab', 'CmdOrCtrl+W'), { type: 'separator' }, m('Save', 'save', 'CmdOrCtrl+S'), m('Save As…', 'saveAs', 'Shift+CmdOrCtrl+S'),
      { type: 'separator' }, m('Export Flattened PDF…', 'exportFlat', 'CmdOrCtrl+E'), m('Export Markups CSV…', 'exportCsv') ] },
    { label: 'Edit', submenu: [m('Undo', 'undo'), m('Redo', 'redo'), { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [m('Zoom In', 'zoomIn'), m('Zoom Out', 'zoomOut'), m('Fit Page', 'fitPage'), m('Fit Width', 'fitWidth'), { type: 'separator' }, m('Toggle Left Sidebar', 'toggleLeft', 'CmdOrCtrl+['), m('Toggle Right Sidebar', 'toggleRight', 'CmdOrCtrl+]'), { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, m('Next Tab', 'nextTab', 'Ctrl+Tab'), m('Previous Tab', 'prevTab', 'Ctrl+Shift+Tab'), { type: 'separator' }, { role: 'close', accelerator: 'Shift+CmdOrCtrl+W' }] },
    ...(process.platform === 'darwin' ? [] : [{ label: 'Help', submenu: [{ label: 'Check for Updates…', click: () => updater.check(true) }] }]),
  ]));
}

/* ---------- updates ---------- */
ipcMain.handle('update', (_e, action) => {
  if (action === 'check') return updater.check(true);
  if (action === 'download') return updater.download();
  if (action === 'restart') return updater.restart();
  if (action === 'page') return updater.openPage();
});
ipcMain.handle('app:version', () => app.getVersion());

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
  return target;
});

/* ---------- Claude (the API key never reaches the renderer) ---------- */
const keyFile = () => path.join(app.getPath('userData'), 'anthropic.key');
function loadKey() {
  try { return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(fs.readFileSync(keyFile())) : null; } catch { return null; }
}
ipcMain.handle('claude:setKey', (_e, key) => {
  if (!key) { try { fs.unlinkSync(keyFile()); } catch {} return true; }
  if (!safeStorage.isEncryptionAvailable()) return false;
  fs.writeFileSync(keyFile(), safeStorage.encryptString(String(key).trim()), { mode: 0o600 });
  return true;
});
ipcMain.handle('claude:hasKey', () => !!loadKey() || !!process.env.ANTHROPIC_API_KEY);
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
