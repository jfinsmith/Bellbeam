// Launches the desktop app headlessly, then talks to it through mcp/server.mjs the way Claude Desktop would.
const { _electron } = require('playwright');
const path = require('node:path');
(async () => {
  const root = path.join(__dirname, '..');
  const app = await _electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron'), cwd: root, args: ['.', '--no-sandbox'], env: { ...process.env, BELLBEAM_TEST: '1' } });
  const w = await app.firstWindow();
  await w.click('#b-sample'); await w.waitForSelector('.page canvas[data-s]', { timeout: 20000 });
  const desk = await w.evaluate(async () => ({ version: await window.bellbeam.version(), recents: Array.isArray(await window.bellbeam.recents()), shown: document.querySelector('#ver').textContent }));
  console.log('desktop:', JSON.stringify(desk));
  if (desk.version !== require('../package.json').version || !desk.recents) throw new Error('desktop bridge check failed');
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
