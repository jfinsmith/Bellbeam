/** Bug reports and feature requests: screenshot, a short form, and delivery with an outbox for when sending is not possible. */
import { state } from './store';
import { bridge, isDesktop } from './platform';
import { currentPage, pageImage } from './viewer';
import { kvGet, kvSet } from './autosave';
import { toast } from './dialogs';
import { FEEDBACK_URL } from './feedbackconfig';

interface Report { app: 'bellbeam'; id: string; kind: 'bug' | 'feature'; text: string; name: string; email: string; details: string; at: string; screenshot: string }
const B = bridge as any, BOX = 'feedback-outbox';
const url = () => (window as any).__FEEDBACK_URL || FEEDBACK_URL; // the override is for tests

const errors: string[] = [];
const note = (m: unknown) => { errors.push(`${new Date().toLocaleTimeString()} ${String(m).slice(0, 300)}`); if (errors.length > 5) errors.shift(); };
window.addEventListener('error', e => note(e.message));
window.addEventListener('unhandledrejection', e => note((e.reason as Error)?.message || e.reason));

/* ---------- delivery ---------- */
async function post(r: Report): Promise<boolean> {
  if (!url()) return false;
  try {
    const body = JSON.stringify(r);
    // plain text keeps this a simple request; the receiver answers with JSON, and with an HTML page when something is wrong on its side
    const text: string = isDesktop ? await B.postText(url(), body) : await (await fetch(url(), { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body })).text();
    return JSON.parse(text).ok === true;
  } catch { return false; }
}
let flushing: Promise<void> | null = null;
/** Try to send everything waiting. Each report keeps its id, so a retry of one that did arrive is not delivered twice. */
export function flushFeedback(): Promise<void> {
  return flushing ||= (async () => {
    try {
      for (const r of ((await kvGet(BOX)) as Report[] | undefined) || []) {
        if (!(await post(r))) break;
        await kvSet(BOX, (((await kvGet(BOX)) as Report[]) || []).filter(x => x.id !== r.id));
      }
    } catch { /* tried again later */ } finally { flushing = null; }
  })();
}
async function submit(r: Report): Promise<'sent' | 'saved' | 'failed'> {
  try { await kvSet(BOX, [...(((await kvGet(BOX)) as Report[]) || []), r]); }
  catch { return (await post(r)) ? 'sent' : 'failed'; } // nowhere to keep it: send now or tell the user
  if (flushing) await flushing;
  await flushFeedback();
  return (((await kvGet(BOX)) as Report[]) || []).some(x => x.id === r.id) ? 'saved' : 'sent';
}

/* ---------- what is sent along ---------- */
async function screenshot(): Promise<string> {
  try {
    if (B.screenshot) return (await B.screenshot()) || '';
    // a web page cannot photograph itself, so in the browser version send the sheet being viewed
    if (state.pdf) return 'data:image/jpeg;base64,' + (await pageImage(currentPage(), 1600)).data;
  } catch { /* the report is still useful without a picture */ }
  return '';
}
async function details(): Promise<string> {
  let version = ''; try { version = B.version ? await B.version() : (await (await fetch('./whatsnew.json')).json()).version; } catch { /* unknown */ }
  const system = B.system ? await B.system().catch(() => '') : navigator.userAgent;
  return [`Bellbeam ${version || '(version unknown)'} · ${isDesktop ? 'desktop app' : 'browser'}`, `System: ${system}`, `Window: ${innerWidth}×${innerHeight}${document.body.classList.contains('field') ? ' · field mode' : ''}`,
    `Document: ${state.pdf ? `${state.pages.length} page(s), on page ${currentPage() + 1}, ${state.markups.length} markup(s), zoom ${Math.round(state.zoom * 100)}%` : 'none open'} · tool: ${state.tool}`,
    `Recent errors: ${errors.length ? '\n  ' + errors.join('\n  ') : 'none'}`].join('\n');
}
function shrink(file: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(u); const k = Math.min(1, 1800 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.85)); };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('not an image')); }; img.src = u;
  });
}

/* ---------- the form ---------- */
const HELP = {
  '': { label: 'Tell me about it', hint: 'Choose Bug or Feature above to start.' },
  bug: { label: 'What went wrong?', hint: '1. What were you trying to do?\n2. What did you click or type, step by step?\n3. What happened, and what did you expect instead?\n4. Does it happen every time?' },
  feature: { label: 'What would you like Bellbeam to do?', hint: '1. What are you trying to get done on the job?\n2. How do you do it today?\n3. How would you like it to work?\n4. How often would you use it?' },
};
let draft = { kind: '' as '' | 'bug' | 'feature', text: '' }, opening = false;

export async function openFeedback() {
  if (opening || document.querySelector('#feedback')) return;
  opening = true;
  let shot = ''; let info = '';
  try { shot = await screenshot(); info = await details(); } finally { opening = false; } // taken before the form covers the window
  const back = document.createElement('div'); back.className = 'modal-back'; back.id = 'feedback';
  back.innerHTML = `<form class="modal wide"><h3>Report a bug or request a feature</h3>
    <div class="fb-kinds" role="radiogroup" aria-label="Is this a bug or a feature?"><label><input type="radio" name="kind" value="bug"/><span><b>Bug</b>Something is broken or wrong</span></label><label><input type="radio" name="kind" value="feature"/><span><b>Feature</b>Something you wish it did</span></label></div>
    <p class="fb-more"><b>The more you tell me, the better.</b> Details are what let me fix a bug or build the right thing the first time.</p>
    <label class="ml" for="fb-text"></label><textarea id="fb-text" rows="8" maxlength="8000"></textarea>
    <div class="fb-shot"><img alt="Screenshot that will be sent"/><div><label class="row"><input type="checkbox" id="fb-inc" checked/> Include this picture</label><small class="muted"></small><button type="button" class="ghost" data-pick></button><input type="file" accept="image/*" hidden/></div></div>
    <div class="fb-two"><input id="fb-name" placeholder="Your name (optional)" maxlength="80" aria-label="Your name (optional)"/><input id="fb-email" type="email" placeholder="Email, if you want a reply (optional)" maxlength="120" aria-label="Email, if you want a reply (optional)"/></div>
    <details><summary class="muted">Technical details sent with this</summary><pre></pre></details>
    <p class="fb-err" role="alert"></p>
    <div class="row"><button type="button" class="ghost" data-x>Cancel</button><button type="submit" class="primary">Send</button></div></form>`;
  const q = <T extends HTMLElement>(s: string) => back.querySelector(s) as T;
  const text = q<HTMLTextAreaElement>('#fb-text'), err = q('.fb-err'), inc = q<HTMLInputElement>('#fb-inc'), img = q<HTMLImageElement>('.fb-shot img'), name = q<HTMLInputElement>('#fb-name'), email = q<HTMLInputElement>('#fb-email'), file = q<HTMLInputElement>('.fb-shot input[type=file]');
  q('pre').textContent = info; text.value = draft.text;
  name.value = state.author === 'Me' ? '' : state.author; try { email.value = localStorage.getItem('bb.fb.email') || ''; } catch { /* not remembered */ }
  const showShot = () => { img.hidden = !shot; inc.parentElement!.hidden = !shot; img.classList.toggle('off', !inc.checked); if (shot) img.src = shot; q('.fb-shot small').textContent = shot ? 'It can show the drawing you have open. Untick to leave it out.' : 'No picture attached.'; q('[data-pick]').textContent = shot ? 'Use a different picture…' : 'Add a picture…'; };
  const setKind = (k: typeof draft.kind) => { draft.kind = k; back.querySelectorAll<HTMLInputElement>('[name=kind]').forEach(r => { r.checked = r.value === k; }); q('label[for=fb-text]').textContent = HELP[k].label; text.placeholder = HELP[k].hint; };
  setKind(draft.kind); showShot();
  const close = () => { draft.text = text.value; back.remove(); };
  inc.addEventListener('change', showShot);
  q('[data-pick]').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => { const f = file.files?.[0]; file.value = ''; if (!f) return; try { shot = await shrink(f); inc.checked = true; showShot(); } catch { err.textContent = 'That picture could not be read.'; } });
  back.querySelectorAll<HTMLInputElement>('[name=kind]').forEach(r => r.addEventListener('change', () => { setKind(r.value as 'bug'); err.textContent = ''; text.focus(); }));
  q('[data-x]').addEventListener('click', close);
  back.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(); });
  q('form').addEventListener('submit', async e => {
    e.preventDefault();
    if (!draft.kind) { err.textContent = 'Choose Bug or Feature first.'; q<HTMLInputElement>('[name=kind]').focus(); return; }
    if (!text.value.trim()) { err.textContent = draft.kind === 'bug' ? 'Describe what went wrong.' : 'Describe what you would like.'; text.focus(); return; }
    const btn = q<HTMLButtonElement>('.primary'); btn.disabled = true; btn.textContent = 'Sending…'; err.textContent = '';
    try { localStorage.setItem('bb.fb.email', email.value.trim()); } catch { /* not remembered */ }
    const res = await submit({ app: 'bellbeam', id: crypto.randomUUID ? crypto.randomUUID() : `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`, kind: draft.kind, text: text.value.trim(), name: name.value.trim(), email: email.value.trim(), details: info, at: new Date().toString().slice(0, 33), screenshot: inc.checked ? shot : '' });
    if (res === 'failed') { btn.disabled = false; btn.textContent = 'Send'; err.textContent = 'It could not be sent or saved. Your text is still here; check the connection and try again.'; return; }
    draft = { kind: '', text: '' }; back.remove();
    toast(res === 'sent' ? 'Sent. Thank you!' : 'Saved on this computer. Bellbeam will keep trying to send it.', 5000);
  });
  document.body.append(back); (draft.kind ? text : q<HTMLInputElement>('[name=kind]')).focus();
}

export function initFeedback() {
  document.querySelector('#b-bug')!.addEventListener('click', () => { openFeedback(); });
  setTimeout(flushFeedback, 5000); setInterval(flushFeedback, 10 * 60000);
  window.addEventListener('online', () => { flushFeedback(); });
}
