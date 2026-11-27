import type { Markup } from './types';
import { state, onLocalChange, applyRemote, emit, on, docMeta, applyMeta } from './store';
import { ui, openDocument, renderOverlay } from './viewer';
import { toast } from './dialogs';

const COLORS = ['#db2777', '#0891b2', '#7c3aed', '#ea580c', '#16a34a', '#ca8a04'];
export const session = { ws: null as WebSocket | null, room: '', me: '', peers: new Map<string, string>(), onChange: () => {} };
let lastScale = '', ready = false; // ready: the room's state has been applied, so local meta changes may be sent
const scaleState = () => JSON.stringify(docMeta());
const sendMsg = (m: any) => { if (session.ws?.readyState === 1) session.ws.send(JSON.stringify(m)); };

export async function joinSession(server: string, room: string, name: string) {
  leaveSession(); ready = false;
  const httpBase = server.replace(/^ws/, 'http').replace(/\/+$/, '');
  const ws = new WebSocket(`${server.replace(/^http/, 'ws').replace(/\/+$/, '')}/ws?room=${encodeURIComponent(room)}&name=${encodeURIComponent(name)}`);
  session.ws = ws; session.room = room;
  await new Promise<void>((res, rej) => { ws.onopen = () => res(); ws.onerror = () => rej(new Error('Could not reach the session server')); });
  ws.onmessage = async ev => {
    const m = JSON.parse(ev.data);
    if (m.t === 'init') {
      session.me = m.id; session.peers = new Map(m.peers.filter((p: any) => p.id !== m.id).map((p: any) => [p.id, p.name]));
      if (m.hasPdf && !state.pdf) {
        const r = await fetch(`${httpBase}/rooms/${room}/pdf`);
        await openDocument(new Uint8Array(await r.arrayBuffer()), decodeURIComponent(r.headers.get('x-name') || m.pdfName || 'session.pdf'));
      } else if (!m.hasPdf && state.baseBytes) {
        await fetch(`${httpBase}/rooms/${room}/pdf?name=${encodeURIComponent(state.fileName)}`, { method: 'PUT', body: state.baseBytes as BodyInit });
      }
      if (m.markups.length) { state.markups = []; applyRemote(m.markups, []); }
      else if (state.markups.length) sendMsg({ t: 'put', markups: state.markups });
      if (m.scale) { applyMeta(m.scale); lastScale = scaleState(); emit('markups'); emit('doc'); }
      else { lastScale = scaleState(); sendMsg({ t: 'scale', scale: JSON.parse(lastScale) }); }
      ready = true;
      toast(`Joined session ${room}`);
    } else if (m.t === 'pdf') {
      // the host's drawing finished uploading after we joined: fetch it, then ask for the current markups
      if (!state.pdf) { const r = await fetch(`${httpBase}/rooms/${room}/pdf`); await openDocument(new Uint8Array(await r.arrayBuffer()), m.pdfName || 'session.pdf'); sendMsg({ t: 'sync' }); }
    } else if (m.t === 'state') {
      state.markups = []; applyRemote(m.markups as Markup[], []);
      if (m.scale) { applyMeta(m.scale); lastScale = scaleState(); emit('markups'); emit('doc'); }
    } else if (!state.pdf && (m.t === 'put' || m.t === 'del' || m.t === 'scale')) { /* nothing open yet; the state arrives with the drawing */
    } else if (m.t === 'put') applyRemote(m.markups as Markup[], []);
    else if (m.t === 'del') applyRemote([], m.ids);
    else if (m.t === 'scale') { applyMeta(m.scale); lastScale = scaleState(); emit('markups'); emit('doc'); }
    else if (m.t === 'join') { session.peers.set(m.id, m.name); toast(`${m.name} joined`); }
    else if (m.t === 'bye') { session.peers.delete(m.id); const c = ui.cursors[m.id]; delete ui.cursors[m.id]; if (c) renderOverlay(c.page); }
    else if (m.t === 'cur') {
      const prev = ui.cursors[m.id]?.page;
      ui.cursors[m.id] = { page: m.page, x: m.x, y: m.y, name: m.name, color: COLORS[parseInt(m.id.slice(1)) % COLORS.length] };
      if (prev != null && prev !== m.page) renderOverlay(prev); renderOverlay(m.page);
    }
    session.onChange();
  };
  ws.onclose = () => { if (session.ws === ws) { session.ws = null; ui.cursors = {}; emit('markups'); session.onChange(); toast('Session disconnected'); } };
  onLocalChange((puts, dels) => { if (puts.length) sendMsg({ t: 'put', markups: puts }); if (dels.length) sendMsg({ t: 'del', ids: dels }); });
  let last = 0;
  ui.onCursor = (page, x, y) => { const n = Date.now(); if (n - last > 60) { last = n; sendMsg({ t: 'cur', page, x: Math.round(x), y: Math.round(y) }); } };
  session.onChange();
}
export function leaveSession() {
  ready = false;
  const ws = session.ws; session.ws = null; session.room = ''; session.peers.clear();
  onLocalChange(null); ui.onCursor = null; ui.cursors = {};
  ws?.close(); session.onChange();
}
on('doc', () => { if (!session.ws || !ready) return; const s = scaleState(); if (s !== lastScale) { lastScale = s; sendMsg({ t: 'scale', scale: JSON.parse(s) }); } });
