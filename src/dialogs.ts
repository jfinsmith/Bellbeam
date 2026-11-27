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
