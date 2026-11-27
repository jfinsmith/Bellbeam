// Bellbeam session relay: keeps one shared markup set (and optionally the PDF) per room, in memory.
// Run with `npm run relay` on any machine every participant can reach. PORT defaults to 8787.
import http from 'node:http';
import { WebSocketServer } from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Also serves the built app, so tablets and phones on the same network can open http://<this-machine>:PORT/
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const PORT = +(process.env.PORT || 8787);
const MAX_PDF = 300 * 1024 * 1024;
const rooms = new Map();
const room = id => { if (!rooms.has(id)) rooms.set(id, { markups: new Map(), scale: null, pdf: null, pdfName: '', clients: new Map() }); return rooms.get(id); };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,PUT,OPTIONS', 'access-control-allow-headers': 'content-type' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const m = url.pathname.match(/^\/rooms\/([\w-]{3,40})\/pdf$/);
  if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
  if (url.pathname === '/health') { res.writeHead(200, cors).end('ok'); return; }
  if (!m) {
    const file = path.normalize(path.join(DIST, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    if (req.method === 'GET' && file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile()) { res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res); return; }
    res.writeHead(404, cors).end('not found'); return;
  }
  const r = room(m[1]);
  if (req.method === 'GET') {
    if (!r.pdf) { res.writeHead(404, cors).end('no pdf'); return; }
    res.writeHead(200, { ...cors, 'content-type': 'application/pdf', 'x-name': encodeURIComponent(r.pdfName) }).end(r.pdf); return;
  }
  if (req.method === 'PUT') {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > MAX_PDF) { res.writeHead(413, cors).end('too large'); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (size > MAX_PDF) return; r.pdf = Buffer.concat(chunks); r.pdfName = url.searchParams.get('name') || 'document.pdf'; res.writeHead(200, cors).end('ok');
      // tell anyone who joined before the upload finished that the drawing is now available
      const note = JSON.stringify({ t: 'pdf', pdfName: r.pdfName }); for (const c of r.clients.keys()) if (c.readyState === 1) c.send(note); });
    return;
  }
  res.writeHead(405, cors).end();
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 * 1024 });
let nextId = 1;
wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const rid = q.get('room') || '', name = (q.get('name') || 'Guest').slice(0, 40);
  if (!/^[\w-]{3,40}$/.test(rid)) { ws.close(1008, 'bad room'); return; }
  const r = room(rid), id = 'u' + nextId++;
  const cast = (msg, except = ws) => { const s = JSON.stringify(msg); for (const c of r.clients.keys()) if (c !== except && c.readyState === 1) c.send(s); };
  r.clients.set(ws, { id, name });
  ws.send(JSON.stringify({ t: 'init', id, markups: [...r.markups.values()], scale: r.scale, hasPdf: !!r.pdf, pdfName: r.pdfName, peers: [...r.clients.values()] }));
  cast({ t: 'join', id, name });
  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.t === 'put' && Array.isArray(msg.markups)) { for (const mk of msg.markups) if (mk && typeof mk.id === 'string') r.markups.set(mk.id, mk); cast({ t: 'put', markups: msg.markups, from: id }); }
    else if (msg.t === 'del' && Array.isArray(msg.ids)) { for (const d of msg.ids) r.markups.delete(d); cast({ t: 'del', ids: msg.ids, from: id }); }
    else if (msg.t === 'scale') { r.scale = msg.scale; cast({ t: 'scale', scale: msg.scale, from: id }); }
    else if (msg.t === 'sync') ws.send(JSON.stringify({ t: 'state', markups: [...r.markups.values()], scale: r.scale }));
    else if (msg.t === 'cur') cast({ t: 'cur', id, name, page: msg.page, x: msg.x, y: msg.y });
  });
  ws.on('close', () => { r.clients.delete(ws); cast({ t: 'bye', id }); if (!r.clients.size) setTimeout(() => { if (!r.clients.size) rooms.delete(rid); }, 6 * 3600 * 1000).unref(); });
});
server.listen(PORT, () => console.log(`Bellbeam relay listening on :${PORT}`));
