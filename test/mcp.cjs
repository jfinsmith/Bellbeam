// Launches the desktop app headlessly, then talks to it through mcp/server.mjs the way Claude Desktop would.
const { _electron } = require('playwright');
const path = require('node:path');
(async () => {
  const root = path.join(__dirname, '..');
  const jtm = await (await import('./jobtread-mock.mjs')).startMock();
  const app = await _electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron'), cwd: root, args: ['.', '--no-sandbox'], env: { ...process.env, BELLBEAM_TEST: '1', BELLBEAM_JT_API: jtm.url + '/pave', BELLBEAM_JT_TEST_KEY: 'test-key' } });
  const w = await app.firstWindow();
  // the window is created hidden and shown once it has sized itself; wait for that before clicking
  for (let i = 0; i < 100 && !(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())); i++) await new Promise(r => setTimeout(r, 100));
  await w.click('#b-sample'); await w.waitForSelector('.page canvas[data-s]', { timeout: 20000 });
  const win = await app.evaluate(({ BrowserWindow, screen }) => { const b = BrowserWindow.getAllWindows()[0], a = screen.getPrimaryDisplay().workAreaSize, s = b.getBounds(); return { visible: b.isVisible(), maximized: b.isMaximized(), fills: s.width >= a.width - 2 && s.height >= a.height - 40 }; });
  console.log('window on launch:', JSON.stringify(win)); if (!win.visible || !(win.maximized || win.fills)) throw new Error('window did not open maximized');
  const desk = await w.evaluate(async () => ({ version: await window.bellbeam.version(), recents: Array.isArray(await window.bellbeam.recents()), shown: document.querySelector('#ver').textContent }));
  console.log('desktop:', JSON.stringify(desk));
  if (desk.version !== require('../package.json').version || !desk.recents) throw new Error('desktop bridge check failed');
  // JobTread through the desktop shell: the grant key lives in the main process and is added to each request there
  const who = await w.evaluate(() => window.bellbeam.jt({ currentGrant: { id: {}, user: { name: {} } } }));
  const badShape = await w.evaluate(() => window.bellbeam.jt({ currentGrant: { nope: {} } }));
  const dl = await w.evaluate(u => window.bellbeam.httpGet(u + '/file/x').then(r => r.bytes ? r.bytes.length : r.error), jtm.url);
  const up = await w.evaluate(u => window.bellbeam.httpSend(u + '/upload/t1', 'PUT', { 'content-type': 'application/pdf' }, new Uint8Array([37, 80, 68, 70])), jtm.url);
  const blocked = await w.evaluate(() => window.bellbeam.httpGet('file:///etc/passwd').then(r => r.error));
  const badMethod = await w.evaluate(u => window.bellbeam.httpSend(u + '/upload/t2', 'DELETE', {}, new Uint8Array(1)).then(r => r.error), jtm.url);
  console.log('jobtread via main process:', JSON.stringify({ user: who.data?.currentGrant?.user?.name, shapeError: badShape.error, download: dl, upload: up.ok && jtm.log.uploads.t1?.length, blocked, badMethod, keyInPage: await w.evaluate(() => JSON.stringify(Object.keys(sessionStorage)).includes('jt')) }));
  if (who.data?.currentGrant?.user?.name !== 'Justin Tester' || !/does not exist/.test(badShape.error) || dl !== 9 || jtm.log.uploads.t1?.length !== 4 || !/https/.test(blocked) || !/Unsupported/.test(badMethod)) throw new Error('desktop JobTread check failed');
  jtm.close();
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: 'node', args: [path.join(root, 'mcp/server.mjs')] }));
  const tools = (await client.listTools()).tools;
  console.log('tools over MCP:', tools.length, tools.map(t => t.name).join(', '));
  const info = JSON.parse((await client.callTool({ name: 'get_document_info', arguments: {} })).content[0].text);
  console.log('document:', info.file, info.page_count, 'pages');
  const view = await client.callTool({ name: 'view_page', arguments: { page: 1 } });
  console.log('view_page:', view.content[0].type, view.content[0].mimeType, view.content[0].data.length, 'chars');
  await client.callTool({ name: 'add_markups', arguments: { markups: [{ type: 'cloud', page: 1, points: [[1000, 170], [1130, 220]], subject: 'RFI' }] } });
  console.log('markups in app after MCP call:', await w.evaluate(() => __bb.state.markups.length));
  const bad = await client.callTool({ name: 'view_page', arguments: { page: 99 } });
  console.log('error path:', bad.isError, bad.content[0].text);
  const ok = tools.length >= 18 && info.page_count === 2 && view.content[0].type === 'image' && bad.isError;
  await client.close(); await app.close();
  console.log(ok ? 'MCP PASSED' : 'MCP FAILED'); process.exit(ok ? 0 : 1);
})().catch(e => { console.error('ERR', e); process.exit(1); });
