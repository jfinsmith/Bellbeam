// Checks scripts/whats-new.mjs against a stand-in for the Claude API: the request it sends, a good reply,
// replies that must be rejected, and the no-key path. No real API call is made.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec = promisify(execFile); // async: the stand-in server below runs in this same process
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'public/whatsnew.json');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
let reply, seen;
const srv = http.createServer((req, res) => {
  let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
    seen = { url: req.url, key: req.headers['x-api-key'] || String(req.headers.authorization || '').replace(/^Bearer /, ''), body: JSON.parse(body) }; // the SDK may send the key in either header
    if (reply.status) { res.writeHead(reply.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })); }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: reply.stop || 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: reply.text }] }));
  });
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const run = async (env = {}) => { const e = { ...process.env, ...env }; if (!('ANTHROPIC_API_KEY' in env)) delete e.ANTHROPIC_API_KEY; const { stdout } = await exec('node', ['scripts/whats-new.mjs'], { cwd: root, env: e, timeout: 60000 }); return { log: stdout, json: JSON.parse(fs.readFileSync(out, 'utf8')) }; };
const api = { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${srv.address().port}` };
let failed = false;
try {
  reply = { text: 'This update fixes saving to JobTread and adds a note after each update.\n\n- Saving a drawing to its JobTread job now works.\n- A short note appears after each update; reopen it from Help.' };
  let r = await run(api);
  assert.equal(r.json.by, 'haiku'); assert.equal(r.json.version, version); assert.equal(r.json.items.length, 2); assert.ok(r.json.headline.startsWith('This update fixes'));
  assert.equal(seen.url, '/v1/messages'); assert.equal(seen.key, 'test-key'); assert.equal(seen.body.model, 'claude-haiku-5-5');
  assert.ok(seen.body.system.includes('never invent') && seen.body.messages[0].content.includes(`Bellbeam ${version}`) && seen.body.messages[0].content.includes(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').split(`## ${version}\n`)[1].split('\n## ')[0].trim()), 'the changelog section is what Haiku is given');
  assert.ok(!('temperature' in seen.body) && !('budget_tokens' in (seen.body.thinking || {})), 'no parameters the model rejects');
  console.log('haiku reply accepted:', JSON.stringify(r.json.items));
  for (const [name, bad] of Object.entries({ 'no bullets': { text: 'Just a sentence.' }, 'markup': { text: 'Hi\n- <script>alert(1)</script>' }, 'too many': { text: 'H\n' + '- x\n'.repeat(9) }, 'cut off': { text: 'H\n- a', stop: 'max_tokens' }, 'refused': { text: '', stop: 'refusal' }, 'bad key': { status: 401 } })) {
    reply = bad; r = await run(api); assert.equal(r.json.by, 'changelog', name); assert.ok(r.json.items.length >= 1 && /using the changelog/.test(r.log), name);
  }
  console.log('unusable replies fall back to the changelog: ok');
  r = await run(); assert.equal(r.json.by, 'changelog'); assert.ok(/no ANTHROPIC_API_KEY/.test(r.log)); console.log('no key: changelog used');
  console.log('WHATSNEW PASSED');
} catch (e) { failed = true; console.error('WHATSNEW FAILED:', e.message); }
srv.close(); process.exit(failed ? 1 : 0);
