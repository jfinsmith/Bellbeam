/** "What's new" note shown once, the first time the app opens after an update. The text is written at build time (see scripts/whats-new.mjs). */
interface Note { version: string; headline: string; items: string[]; by: 'haiku' | 'changelog' }
const SEEN = 'bb.seenVersion';

async function load(): Promise<Note | null> {
  try { const r = await fetch('./whatsnew.json', { cache: 'no-store' }); if (!r.ok) return null; const n = await r.json(); return n && n.version && Array.isArray(n.items) ? n : null; } catch { return null; }
}
function show(n: Note) {
  document.querySelector('#whatsnew')?.remove();
  const back = document.createElement('div'); back.className = 'modal-back'; back.id = 'whatsnew';
  back.innerHTML = `<div class="modal wide"><h3 style="display:flex;align-items:center;gap:8px"><img src="./logo.svg" alt="" style="width:26px"/><span></span></h3><p class="wn-head"></p><ul class="wn-list"></ul>
    <p class="hint"></p><div class="row"><button class="primary">Got it</button></div></div>`;
  back.querySelector('h3 span')!.textContent = `What's new in Bellbeam ${n.version}`;
  const head = back.querySelector('.wn-head') as HTMLElement; head.textContent = n.headline; if (!n.headline) head.remove();
  const ul = back.querySelector('.wn-list')!; for (const it of n.items) ul.append(Object.assign(document.createElement('li'), { textContent: it }));
  back.querySelector('.hint')!.textContent = n.by === 'haiku' ? 'Summary written by Claude Haiku from the release notes.' : '';
  const close = () => back.remove();
  back.addEventListener('click', e => { if (e.target === back || (e.target as HTMLElement).tagName === 'BUTTON') close(); });
  back.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Enter') close(); });
  document.body.append(back); (back.querySelector('button') as HTMLElement).focus();
}
/** Show the note if this version has not been seen on this computer. A first-ever launch just records the version. */
export async function initWhatsNew() {
  const n = await load(); if (!n) return;
  let seen: string | null = null; try { seen = localStorage.getItem(SEEN); } catch { return; }
  try { localStorage.setItem(SEEN, n.version); } catch { /* shown again next time at worst */ }
  if (seen && seen !== n.version && n.items.length) show(n);
}
/** Reopen the note on demand (Help menu). */
export async function showWhatsNew() { const n = await load(); if (n && n.items.length) show(n); }
