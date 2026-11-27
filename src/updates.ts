/** Update popup. The main process does the checking, downloading and swapping; this only shows state and sends the user's choice. */
interface Update { status: 'available' | 'downloading' | 'ready' | 'none' | 'error'; version?: string; current?: string; notes?: string; percent?: number; canInstall?: boolean; reason?: string; message?: string; page?: string }

export function initUpdates(saveWork: () => Promise<void>) {
  const api = (window as any).bellbeam as { onUpdate?(fn: (u: Update) => void): void; update(a: string): Promise<void> } | undefined;
  if (!api?.onUpdate) return;
  let notes = '', version = '';
  const show = (title: string, body: string, buttons: [string, string, boolean?][]) => {
    let el = document.getElementById('update');
    if (!el) { el = document.createElement('div'); el.id = 'update'; document.body.append(el); }
    el.innerHTML = `<h3><img src="./logo.svg" alt=""/><span></span></h3>${body}<div class="row">${buttons.map(([id, label, primary]) => `<button data-u="${id}"${primary ? ' class="primary"' : ''}>${label}</button>`).join('')}</div>`;
    el.querySelector('h3 span')!.textContent = title;
    const n = el.querySelector('.notes'); if (n) n.textContent = notes || 'No release notes.';
    const r = el.querySelector('.why'); if (r) r.textContent = (r as HTMLElement).dataset.t || '';
    el.onclick = async e => {
      const a = (e.target as HTMLElement).dataset.u; if (!a) return;
      if (a === 'close') { el!.remove(); return; }
      if (a === 'restart') { await saveWork(); } // work is restored with "Resume" after the relaunch
      await api.update(a);
    };
  };
  api.onUpdate(u => {
    if (u.version) version = u.version; if (u.notes != null) notes = u.notes;
    if (u.status === 'available') show(`Bellbeam ${version} is available`, `<div class="muted">You have ${u.current}.</div><div class="notes"></div>${u.canInstall ? '' : `<div class="muted why" data-t="${(u.reason || '').replace(/"/g, '&quot;')}"></div>`}`,
      u.canInstall ? [['close', 'Later'], ['download', 'Update now', true]] : [['close', 'Later'], ['page', 'Open download page', true]]);
    else if (u.status === 'downloading') show(`Downloading Bellbeam ${version}…`, `<div class="bar"><i style="width:${u.percent || 0}%"></i></div><div class="muted">${u.percent || 0}%</div>`, []);
    else if (u.status === 'ready') show(`Bellbeam ${version} is ready`, `<div class="muted">Bellbeam will close, install the update and reopen. Your open work is saved first; choose Resume on the start screen to pick it back up.</div>`, [['close', 'Later'], ['restart', 'Restart now', true]]);
    else if (u.status === 'none') show('Bellbeam is up to date', `<div class="muted">Version ${u.current} is the latest.</div>`, [['close', 'OK', true]]);
    else if (u.status === 'error') show('Update problem', `<div class="muted why" data-t="${(u.message || '').replace(/"/g, '&quot;')}"></div>`, u.page ? [['close', 'Close'], ['page', 'Open download page', true]] : [['close', 'Close', true]]);
  });
}
