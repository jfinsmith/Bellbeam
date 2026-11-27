#!/usr/bin/env node
// Bellbeam connector for Claude Desktop (and any other MCP client).
// It forwards tool calls to the running Bellbeam app over a localhost-only, token-protected bridge.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const BRIDGE = path.join(os.homedir(), '.bellbeam', 'bridge.json');
async function call(name, input) {
  let b;
  try { b = JSON.parse(fs.readFileSync(BRIDGE, 'utf8')); } catch { throw new Error('Bellbeam is not running. Open the Bellbeam app, then try again.'); }
  let res;
  try { res = await fetch(`http://127.0.0.1:${b.port}/call`, { method: 'POST', headers: { authorization: `Bearer ${b.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ name, input }) }); }
  catch { throw new Error('Bellbeam is not running. Open the Bellbeam app, then try again.'); }
  const out = await res.json();
  if (out.error) throw new Error(out.error);
  return out.result;
}
const toContent = r => typeof r === 'string' ? [{ type: 'text', text: r }]
  : (r || []).map(b => b.type === 'image' ? { type: 'image', data: b.source.data, mimeType: b.source.media_type } : { type: 'text', text: b.text ?? JSON.stringify(b) });

const server = new Server({ name: 'bellbeam', version: '0.2.0' }, { capabilities: { tools: {} },
  instructions: 'Tools for the Bellbeam PDF markup app. Pages are numbered from 1; coordinates are PDF points from the top-left of the page. Call get_document_info first.' });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: (await call('__tools', {})).map(t => ({ name: t.name, description: t.description, inputSchema: t.input_schema })) }));
server.setRequestHandler(CallToolRequestSchema, async req => {
  try { return { content: toContent(await call(req.params.name, req.params.arguments || {})) }; }
  catch (e) { return { content: [{ type: 'text', text: String(e.message || e) }], isError: true }; }
});
await server.connect(new StdioServerTransport());
