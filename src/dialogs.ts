/** Small promise-based modal (Electron has no window.prompt). */
export function askText(title: string, value = '', opts: { multiline?: boolean; hint?: string; password?: boolean } = {}): Promise<string | null> {
  return new Promise(resolve => {
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = `<form class="modal"><h3></h3>${opts.hint ? '<p class="hint"></p>' : ''}
      ${opts.multiline ? '<textarea rows="4"></textarea>' : `<input type="${opts.password ? 'password' : 'text'}"/>`}
      <div class="row"><button type="button" class="ghost" data-x>Cancel</button><button type="submit" class="primary">OK</button></div></form>`;
    back.querySelector('h3')!.textContent = title;
    if (opts.hint) back.querySelector('.hint')!.textContent = opts.hint;
    const inp = back.querySelector('input,textarea') as HTMLInputElement; inp.value = value;
    const done = (v: string | null) => { back.remove(); resolve(v); };
    back.querySelector('form')!.addEventListener('submit', e => { e.preventDefault(); done(inp.value); });
    back.querySelector('[data-x]')!.addEventListener('click', () => done(null));
    back.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') done(null);
      if (e.key === 'Enter' && opts.multiline && (e.metaKey || e.ctrlKey)) done(inp.value);
    });
    document.body.append(back); inp.focus(); inp.select();
  });
}
let toastT = 0;
export function toast(msg: string, ms = 2600) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.append(el); }
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = window.setTimeout(() => el!.classList.remove('show'), ms);
}

export interface Field { key: string; label: string; value?: string; multiline?: boolean; options?: string[] }
const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
/** Multi-field modal. Text areas get a dictation button where the browser supports speech recognition. */
export function askForm(title: string, fields: Field[], okLabel = 'OK'): Promise<Record<string, string> | null> {
  return new Promise(resolve => {
    const back = document.createElement('div'); back.className = 'modal-back';
    const form = document.createElement('form'); form.className = 'modal wide';
    form.innerHTML = `<h3></h3>${fields.map((f, i) => `<label class="ml">${f.label}${f.multiline && SR ? ` <button type="button" class="ghost mic" data-mic="${i}">🎤 Dictate</button>` : ''}</label>` +
      (f.options ? `<select data-f="${i}">${f.options.map(o => `<option>${o}</option>`).join('')}</select>` : f.multiline ? `<textarea rows="5" data-f="${i}"></textarea>` : `<input data-f="${i}"/>`)).join('')}
      <div class="row"><button type="button" class="ghost" data-x>Cancel</button><button type="submit" class="primary"></button></div>`;
    form.querySelector('h3')!.textContent = title; form.querySelector('.primary')!.textContent = okLabel;
    const els = [...form.querySelectorAll<HTMLInputElement>('[data-f]')]; els.forEach((el, i) => { if (fields[i].value != null) el.value = fields[i].value!; });
    const done = (ok: boolean) => { back.remove(); resolve(ok ? Object.fromEntries(els.map((el, i) => [fields[i].key, el.value])) : null); };
    form.addEventListener('submit', e => { e.preventDefault(); done(true); });
    form.addEventListener('click', e => {
      const t = e.target as HTMLElement; if (t.dataset.x != null) done(false);
      if (t.dataset.mic != null && SR) {
        const rec = new SR(), el = els[+t.dataset.mic]; rec.continuous = false; rec.interimResults = false; t.textContent = '● Listening…';
        rec.onresult = (ev: any) => { el.value = (el.value ? el.value + ' ' : '') + ev.results[0][0].transcript; };
        rec.onend = rec.onerror = () => { t.textContent = '🎤 Dictate'; }; rec.start();
      }
    });
    back.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') done(false); });
    back.append(form); document.body.append(back); els[0]?.focus();
  });
}
