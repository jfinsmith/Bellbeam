/** JobTread panel: connect, browse jobs and their drawings, and send work back to the job. */
import type { Markup } from './types';
import { state, emit, updateMarkups, metaChanged } from './store';
import { bridge, isDesktop } from './platform';
import { askText, askForm, toast } from './dialogs';
import * as jt from './jobtread';
import { buildPdf, takeoff, markupRow } from './exportpdf';
import { buildReport } from './reports';
import { scaleFor } from './store';
import { detectSheets } from './analysis';
import { convert, DEFAULT_SCALE, bbox } from './geometry';

interface Ctx { load(bytes: Uint8Array, name: string, path?: string, init?: any): Promise<void>; listed(): Markup[]; locked(): boolean }
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const B = bridge as any;

const ui = { me: null as Awaited<ReturnType<typeof jt.whoami>> | null, orgId: localStorage.getItem('bb.jt.org') || '', search: '', jobs: [] as jt.JtJob[], nextPage: null as string | null,
  job: null as jt.JtJob | null, files: [] as jt.JtFile[], folders: [] as string[], moreFiles: false, busy: '', error: '', hasKey: false };
let ctx: Ctx;
export const jobtreadOrg = () => ui.orgId;

async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
  ui.busy = label; ui.error = ''; render();
  try { return await fn(); } catch (e) { ui.error = (e as Error).message; return undefined; } finally { ui.busy = ''; render(); }
}

function render() {
  const host = $('#p-jobtread'); if (!host) return;
  const note = (ui.busy ? `<p class="muted">${esc(ui.busy)}</p>` : '') + (ui.error ? `<div class="msg err">${esc(ui.error)}</div>` : '');
  if (!ui.me) {
    host.innerHTML = `<h4>JobTread</h4><p class="muted">Connect Bellbeam to your JobTread account to open a job's drawings, send marked-up sets back to the job, add takeoff quantities to the job budget, and turn markups into to-dos.</p>
      <div class="row"><button class="primary" data-jt="connect">Connect to JobTread</button><button data-jt="howto">How to use this</button></div>${note}
      <p class="muted">You need a grant key: in JobTread, open your profile, choose Grants and create one. ${isDesktop ? 'The key is stored encrypted on this Mac and never shown again.' : 'The key is kept for this browser session only.'}</p>`;
    return;
  }
  const link = state.jobtread, orgs = ui.me.orgs;
  let h = `<div class="row" style="justify-content:space-between"><h4 style="margin:0">JobTread</h4><button data-jt="howto" class="primary" style="font-size:11.5px;padding:2px 9px">How to use this</button></div><div class="f" style="margin-top:8px"><label>Signed in</label><span>${esc(ui.me.user)}</span></div>
    <div class="f"><label>Company</label><select data-jt="org">${orgs.map(o => `<option value="${o.id}"${o.id === ui.orgId ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>${note}`;
  if (state.pdf && link) h += `<h4>This document's job</h4><div class="kv"><b>${esc(link.jobName)}</b>Job ${esc(link.jobNumber)}</div>
    <div class="kv">Save (⌘S) goes to <b style="font-size:13px">${savesToJob(link) ? `JobTread${link.saveName ? ': ' + esc(link.saveName) + (link.saveFolder ? ' in ' + esc(link.saveFolder) : '') : ''}` : 'this computer'}</b>${savesToJob(link) && link.saveName ? (link.savePolicy === 'versions' ? 'Every save is kept as a new version.' : 'Each save replaces the previous Bellbeam save.') + (link.savePlans ? ' Sheets also go to the job\'s Plans.' : '') : ''}
      <div class="row" style="margin-top:6px;flex-wrap:wrap"><button data-jt="save-jt" class="primary">${savesToJob(link) && link.saveName ? 'Save to JobTread now' : 'Save to JobTread…'}</button>${savesToJob(link) && link.saveName ? '<button data-jt="save-opts">Options…</button>' : ''}${savesToJob(link) ? '<button data-jt="save-local">Save to this computer instead</button>' : ''}</div></div>
    <h4>Drawings and reports</h4><div class="jt-acts"><button data-jt="send-pdf">Send a one-off copy to the job's files…</button><button data-jt="send-report">Send markup report to the job's files…</button></div>
    <h4>Estimating</h4><div class="jt-acts"><button data-jt="catalog">Price the takeoff from the JobTread catalog</button><button data-jt="send-budget">Add takeoff to the job budget…</button></div>
    <h4>Follow-up and field</h4><div class="jt-acts"><button data-jt="send-todos">Create to-dos from markups…</button><button data-jt="todo-status">Update to-do status from JobTread</button><button data-jt="daily-log">Add a daily log…</button><button data-jt="note">Post a note to the job…</button></div>
    <div class="row"><button data-jt="unlink" class="ghost">Unlink this document</button></div>
    <p class="muted">Each of these adds something new to the job. Bellbeam never edits what is already in JobTread, apart from adding a new version to a plan it saves. The only thing it ever removes is its own previous save of this drawing, when you chose to replace it.</p>`;
  h += `<h4>${link && state.pdf ? 'Open another drawing' : 'Jobs'}</h4><input type="search" data-jt="search" placeholder="Search jobs by name, number or customer" value="${esc(ui.search)}" style="width:100%;margin-bottom:6px"/>`;
  if (ui.job) {
    h += `<div class="kv"><b>${esc(ui.job.name)}</b>Job ${esc(ui.job.number)}${ui.job.customer ? ' · ' + esc(ui.job.customer) : ''}</div>
      <div class="row" style="margin-bottom:6px"><button data-jt="back">‹ All jobs</button>${state.pdf && !link ? '<button data-jt="link">Link the open document to this job</button>' : ''}</div>`
      + (ui.files.map(f => `<button class="jt-row" data-jt-file="${f.id}"><b>${esc(f.name)}</b><small>${f.folder ? esc(f.folder) + ' · ' : ''}${(f.size / 1048576).toFixed(1)} MB · ${new Date(f.createdAt).toLocaleDateString()}</small></button>`).join('')
        || (ui.busy ? '' : '<p class="muted">This job has no PDF files yet.</p>')) + (ui.moreFiles ? '<p class="muted">Showing the 100 newest PDFs.</p>' : '');
  } else {
    h += ui.jobs.map(j => `<button class="jt-row" data-jt-job="${j.id}"><b>${esc(j.name)}</b><small>Job ${esc(j.number)}${j.customer ? ' · ' + esc(j.customer) : ''}${j.address ? ' · ' + esc(j.address) : ''}${j.closedOn ? ' · closed' : ''}</small></button>`).join('')
      || (ui.busy ? '' : '<p class="muted">No jobs found.</p>');
    if (ui.nextPage) h += '<button data-jt="more">Show more jobs</button>';
  }
  h += '<div class="row" style="margin-top:12px"><button data-jt="disconnect" class="ghost">Disconnect from JobTread</button></div>';
  host.innerHTML = h;
}

async function connect(first = false) {
  const me = await run(first ? '' : 'Checking with JobTread…', () => jt.whoami());
  if (!me) { ui.me = null; if (first) ui.error = ''; render(); return false; }
  ui.me = me; if (!me.orgs.some(o => o.id === ui.orgId)) ui.orgId = me.orgs[0]?.id || '';
  localStorage.setItem('bb.jt.org', ui.orgId);
  if (!me.orgs.length) ui.error = 'This grant key does not belong to any JobTread company.';
  render(); if (ui.orgId) await loadJobs();
  return true;
}
async function loadJobs(more = false) {
  const r = await run('Loading jobs…', () => jt.findJobs(ui.orgId, ui.search, more ? ui.nextPage || undefined : undefined));
  if (r) { ui.jobs = more ? [...ui.jobs, ...r.jobs] : r.jobs; ui.nextPage = r.nextPage; render(); }
}
async function openJob(id: string) {
  const job = ui.jobs.find(j => j.id === id); if (!job) return;
  ui.job = job; ui.files = []; render();
  const r = await run('Loading files…', () => jt.jobFiles(id));
  if (r) { ui.files = r.files; ui.folders = r.folders; ui.moreFiles = r.more; render(); }
}
async function openFile(id: string) {
  const f = ui.files.find(x => x.id === id), job = ui.job; if (!f || !job || ctx.locked()) return;
  if (!f.url) { ui.error = 'JobTread did not provide a download link for that file.'; render(); return; }
  const bytes = await run(`Downloading ${f.name}…`, () => jt.download(f.url!)); if (!bytes) return;
  await ctx.load(bytes, f.name);
  if (state.fileName === f.name) {
    // A drawing Bellbeam saved to this job earlier carries its link: the file just opened is then the current save, and the next save supersedes it.
    // Anything else is treated as an original and is never removed.
    const own = state.jobtread && state.jobtread.jobId === job.id && !!state.jobtread.saveName;
    state.jobtread = own ? { ...state.jobtread!, orgId: ui.orgId, saveTo: 'jobtread', savedFileId: f.id }
      : { orgId: ui.orgId, jobId: job.id, jobName: job.name, jobNumber: job.number, fileName: f.name, saveTo: 'jobtread' };
    state.dirty = false; emit('doc'); emit('tabs');
  }
  render();
}
const base = () => state.fileName.replace(/\.pdf$/i, '');
/** A page's scale in JobTread's terms: PDF points per real-world metre. Undefined when the page is not calibrated. */
function planScale(page: number): number | undefined { const sc = scaleFor(page); return sc === DEFAULT_SCALE ? undefined : sc.ppu / convert(1, sc.unit, 'm'); }
/**
 * Put every sheet of the saved file in the job's Plans area. A sheet that already has a plan (one this drawing made earlier,
 * or one on the job with the same name) gets the new file as its latest version; other sheets get a new plan.
 */
async function syncPlans(link: NonNullable<typeof state.jobtread>, fileId: string): Promise<{ planIds: Record<number, string>; created: number; versions: number }> {
  const sheets = state.sheets.some(Boolean) ? state.sheets : await detectSheets().catch(() => [] as string[]);
  const b = base().replace(/\s*\(marked up[^)]*\)\s*$/i, ''), n = state.pages.length;
  const nameOf = (i: number) => sheets[i] || (n === 1 ? b : `${b} – page ${i + 1}`);
  const known = { ...(link.planIds || {}) }, byName = new Map<string, string>();
  if (Object.keys(known).length < n) for (const p of await jt.jobPlans(link.jobId)) if (!byName.has(p.name.trim().toLowerCase())) byName.set(p.name.trim().toLowerCase(), p.id);
  const planIds: Record<number, string> = {}; let created = 0, versions = 0;
  for (let i = 0; i < n; i++) {
    ui.busy = `Updating the job's Plans… ${i + 1}/${n}`; render();
    const name = nameOf(i), sc = planScale(i); let id = known[i] || byName.get(name.trim().toLowerCase());
    if (id) { try { await jt.updatePlan(id, fileId, i + 1, sc); versions++; } catch { id = undefined; } } // e.g. the plan was deleted in JobTread: make a new one
    if (!id) { id = await jt.createPlan(link.jobId, fileId, name, i + 1, sc); created++; }
    planIds[i] = id;
  }
  return { planIds, created, versions };
}
/** Does Save (⌘S) go to JobTread for this document? Yes when chosen, or by default for a drawing that has no file on this computer. */
export const savesToJob = (link = state.jobtread) => !!link && (link.saveTo === 'jobtread' || (!state.filePath && link.saveTo !== 'local'));
/**
 * Save the open document into its JobTread job. JobTread cannot replace a file's contents, so each save uploads a new
 * copy; with the "replace" choice the previous copy Bellbeam saved is removed afterwards, and only once the new one is safely up.
 * The original drawing in JobTread is never touched. Returns true when the document was saved.
 */
export async function saveToJobtread(askOptions = false): Promise<boolean> {
  const link = state.jobtread; if (!link || !state.pdf) return false;
  if (!ui.me && ui.hasKey) await connect(true); // a saved key is only read when it is first needed
  if (!ui.me) { toast('Connect to JobTread in the JobTread tab to save this drawing to its job. Use Save As to keep a copy on this computer.', 7000); return false; }
  let opts = link;
  if (askOptions || !link.saveName) {
    const b = base(), v = await askForm(`Save to ${link.jobName}`, [
      { key: 'name', label: 'File name in JobTread', value: link.saveName || (/\(marked up/i.test(b) ? `${b}.pdf` : `${b} (marked up).pdf`) }, await folderField(),
      { key: 'plans', label: 'Show it in JobTread under', options: link.savePlans ? ['Files and Plans', 'Files only'] : ['Files only', 'Files and Plans'] },
      { key: 'policy', label: 'When you save again', options: link.savePolicy === 'versions' ? ['Keep every save as a separate version', 'Replace my previous save (one current copy)'] : ['Replace my previous save (one current copy)', 'Keep every save as a separate version'] }], 'Save to JobTread');
    if (!v) return false;
    const name = /\.pdf$/i.test(v.name.trim()) ? v.name.trim() : (v.name.trim() || `${b} (marked up)`) + '.pdf';
    opts = { ...link, saveTo: 'jobtread', saveName: name, saveFolder: v.folder.startsWith('(') ? undefined : v.folder, savePolicy: v.policy.startsWith('Keep') ? 'versions' : 'replace', savePlans: v.plans.includes('Plans') };
  }
  const version = (opts.version || 0) + 1, prev = opts.savedFileId;
  const name = opts.savePolicy === 'versions' && version > 1 ? opts.saveName!.replace(/(\.pdf)$/i, ` v${version}$1`) : opts.saveName!;
  state.jobtread = { ...opts, saveTo: 'jobtread', version }; // set before building so the saved file carries its own settings
  const f = await run(`Saving ${name} to JobTread…`, async () => jt.uploadToJob(opts.orgId, opts.jobId, name, await buildPdf(true), { folder: opts.saveFolder, description: `Marked up in Bellbeam by ${state.author}` }));
  if (!f) { state.jobtread = link; render(); toast(`Not saved to JobTread: ${ui.error}`, 8000); return false; }
  state.jobtread = { ...state.jobtread!, savedFileId: f.id };
  state.dirty = false; emit('doc'); emit('tabs');
  let note = '', plansOk = true;
  if (opts.savePlans) {
    const r = await run('Updating the job\'s Plans…', () => syncPlans(state.jobtread!, f.id));
    if (r) { state.jobtread = { ...state.jobtread!, planIds: r.planIds }; note = ` ${r.created ? `${r.created} new plan(s)` : ''}${r.created && r.versions ? ' and ' : ''}${r.versions ? `${r.versions} plan version(s)` : ''} added in Plans.`; }
    else { plansOk = false; note = ` The file is saved, but the Plans area was not fully updated (${ui.error}). Nothing was removed; save again to retry.`; }
  }
  // the earlier copy is only removed once the new one is up and the plans (if used) point at it
  if (plansOk && opts.savePolicy !== 'versions' && prev && prev !== f.id) {
    try { await jt.deleteFile(prev); } catch (e) { note += ` The earlier copy could not be removed (${(e as Error).message}), so both are on the job.`; }
  }
  ui.files = []; render();
  toast(`Saved to JobTread: ${f.name}.${note}`, note ? 9000 : 4000);
  return true;
}
async function folderField() {
  if (!ui.folders.length && state.jobtread) { const r = await jt.jobFiles(state.jobtread.jobId).catch(() => null); if (r) ui.folders = r.folders; }
  return { key: 'folder', label: 'Folder in the job', options: ['(no folder)', ...ui.folders] };
}
async function sendPdf() {
  const link = state.jobtread!; const v = await askForm(`Send to ${link.jobName}`, [{ key: 'name', label: 'File name', value: `${base()} (marked up).pdf` }, await folderField(),
    { key: 'kind', label: 'Version', options: ['Markups stay editable in Bellbeam', 'Flattened (markups locked in)'] }], 'Send to JobTread');
  if (!v) return;
  const name = /\.pdf$/i.test(v.name.trim()) ? v.name.trim() : v.name.trim() + '.pdf';
  const f = await run(`Sending ${name}…`, async () => jt.uploadToJob(link.orgId, link.jobId, name, await buildPdf(v.kind.startsWith('Markups')), { folder: v.folder.startsWith('(') ? undefined : v.folder, description: `Marked up in Bellbeam by ${state.author}` }));
  if (f) toast(`Sent to JobTread: ${f.name}`, 5000);
}
async function sendReport() {
  const link = state.jobtread!, ms = ctx.listed(); if (!ms.length) { toast('There are no markups to report'); return; }
  const v = await askForm(`Send report to ${link.jobName}`, [{ key: 'title', label: `Report title (${ms.length} markups from the Markups list)`, value: 'Markup report' }, await folderField()], 'Send to JobTread'); if (!v) return;
  const f = await run('Building and sending the report…', async () => jt.uploadToJob(link.orgId, link.jobId, `${base()} ${v.title || 'Markup report'}.pdf`.replace(/[\\/:*?"<>|]/g, '-'), await buildReport(ms, v.title || 'Markup report'), { folder: v.folder.startsWith('(') ? undefined : v.folder, description: `Markup report from Bellbeam by ${state.author}` }));
  if (f) toast(`Sent to JobTread: ${f.name}`, 5000);
}
/** Review-and-confirm dialog for adding takeoff quantities to the job budget as one new group. */
async function sendBudget() {
  const link = state.jobtread!, rows = takeoff().filter(r => r.qty > 0);
  // tick only what was actually measured or counted; stamps, notes and review clouds are listed but left unticked
  const measured = new Set(state.markups.filter(m => m.type.startsWith('m-') || m.type === 'count' || m.type === 'symbol').map(m => m.subject));
  if (!rows.length) { toast('There is no takeoff to send. Measure or count something first.'); return; }
  const lk = await run('Loading cost codes and units from JobTread…', () => jt.lookups(link.orgId)); if (!lk) return;
  const opt = (list: jt.JtLookup[], sel = '') => list.map(x => `<option value="${x.id}"${x.id === sel ? ' selected' : ''}>${esc(x.number ? `${x.number} ${x.name}` : x.name)}</option>`).join('');
  const back = document.createElement('div'); back.className = 'modal-back';
  back.innerHTML = `<form class="modal xwide"><h3>Add takeoff to the budget of ${esc(link.jobName)}</h3>
    <div class="f"><label>Group name</label><input data-g="name" value="${esc(`Takeoff – ${base()} – ${new Date().toLocaleDateString()}`)}"/></div>
    <div class="f"><label>Cost code</label><select data-g="code"><option value="">(from the catalog item, or JobTread's default)</option>${opt(lk.costCodes)}</select></div>
    <div class="f"><label>Cost type</label><select data-g="type"><option value="">(from the catalog item, or JobTread's default)</option>${opt(lk.costTypes)}</select></div>
    <div class="scroll"><table><thead><tr><th></th><th>Item</th><th>Quantity</th><th>Unit in JobTread</th><th>Unit cost</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td><input type="checkbox" data-r="${i}" data-k="on" ${measured.has(r.subject) ? 'checked' : ''} style="width:auto"/></td>
      <td><input data-r="${i}" data-k="name" value="${esc(r.subject)}"/>${link.catalog?.[r.subject] ? '<small class="muted">from your catalog</small>' : ''}</td><td>${r.qty.toLocaleString()} ${r.qtyUnit}</td>
      <td><select data-r="${i}" data-k="unit"><option value="">(none)</option>${opt(lk.units, link.catalog?.[r.subject]?.unitId || jt.matchUnit(r.qtyUnit, lk.units))}</select></td><td><input type="number" step="0.01" min="0" data-r="${i}" data-k="cost" value="${r.price || ''}" placeholder="—"/></td></tr>`).join('')}</tbody></table></div>
    <p class="hint">This adds one new group with the ticked items to the job's budget. Nothing already in the budget is changed. You can delete the group in JobTread if it is not what you wanted.</p>
    <div class="row"><button type="button" class="ghost" data-x>Cancel</button><button type="submit" class="primary">Add to job budget</button></div></form>`;
  document.body.append(back);
  const done = new Promise<jt.JtBudgetLine[] | null>(res => {
    back.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') res(null); });
    back.querySelector('[data-x]')!.addEventListener('click', () => res(null));
    back.querySelector('form')!.addEventListener('submit', e => {
      e.preventDefault(); const g = (k: string) => (back.querySelector(`[data-g=${k}]`) as HTMLInputElement).value, cell = (i: number, k: string) => back.querySelector(`[data-r="${i}"][data-k=${k}]`) as HTMLInputElement;
      res(rows.map((r, i) => ({ r, i })).filter(({ i }) => cell(i, 'on').checked).map(({ r, i }) => ({ name: cell(i, 'name').value.trim() || r.subject, quantity: r.qty, description: `${r.items} markup(s) measured in Bellbeam (${r.qty.toLocaleString()} ${r.qtyUnit})`,
        ...(cell(i, 'cost').value !== '' ? { unitCost: +cell(i, 'cost').value } : {}), unitId: cell(i, 'unit').value || undefined,
        // an item priced from the catalog keeps its own cost code, cost type and selling price, and stays linked to the catalog item
        costCodeId: g('code') || link.catalog?.[r.subject]?.costCodeId || undefined, costTypeId: g('type') || link.catalog?.[r.subject]?.costTypeId || undefined,
        ...(link.catalog?.[r.subject] ? { organizationCostItemId: link.catalog[r.subject].id, ...(link.catalog[r.subject].unitPrice != null ? { unitPrice: link.catalog[r.subject].unitPrice } : {}) } : {}) })));
    });
  });
  const lines = await done, groupName = (back.querySelector('[data-g=name]') as HTMLInputElement).value.trim() || 'Bellbeam takeoff'; back.remove();
  if (!lines) return; if (!lines.length) { toast('No items were ticked'); return; }
  const gdone = await run(`Adding ${lines.length} item(s) to the budget…`, () => jt.pushBudget(link.jobId, groupName, `Takeoff from ${state.fileName}, sent from Bellbeam by ${state.author}`, lines));
  if (gdone) toast(`Added "${gdone.name}" with ${lines.length} item(s) to the job budget`, 6000);
}
async function sendTodos() {
  const link = state.jobtread!, ms = ctx.listed().filter(m => !m.jtTaskId), already = ctx.listed().length - ms.length;
  if (!ms.length) { toast(already ? 'Every listed markup is already a JobTread to-do' : 'There are no markups to send'); return; }
  const title = (m: Markup) => `${m.subject}${m.text ? ': ' + m.text.split('\n')[0] : ''}`.slice(0, 250);
  const v = await askForm(`Create ${ms.length} to-do(s) on ${link.jobName}`, [{ key: 'preview', label: `From the Markups list${already ? ` (${already} already sent are skipped)` : ''}. Filter the list first to send only punch items or one trade.`, multiline: true, value: ms.slice(0, 40).map(title).join('\n') + (ms.length > 40 ? `\n…and ${ms.length - 40} more` : '') }], `Create ${ms.length} to-do(s)`);
  if (!v) return;
  let made = 0, pinned = 0, failed = '';
  await run('Creating to-dos…', async () => {
    for (const [n, m] of ms.entries()) {
      ui.busy = `Creating to-dos… ${n + 1}/${ms.length}`; render();
      const r = markupRow(m), sheet = state.sheets[m.page] ? `Sheet ${state.sheets[m.page]} (page ${m.page + 1})` : `Page ${m.page + 1}`;
      const desc = [m.text, sheet + ` of ${state.fileName}`, r.measurement && `Measured: ${r.measurement}`, m.status && `Status: ${m.status}`, ...(m.comments || []).map(c => `${c.author}: ${c.text}`), `Marked in Bellbeam by ${m.author} on ${r.date}`].filter(Boolean).join('\n');
      try {
        const t = await jt.createTodo(link.jobId, title(m), desc); updateMarkups([m.id], x => { x.jtTaskId = t.id; if (!x.status) x.status = 'Open'; }); made++;
        // when this sheet is in the job's Plans, pin the to-do where the markup is
        const planId = link.planIds?.[m.page];
        if (planId) { const bb = bbox(m.pts); try { await jt.pinTask(planId, t.id, bb.x + bb.w / 2, bb.y + bb.h / 2); pinned++; } catch { /* the to-do exists; the pin is a bonus */ } }
      }
      catch (e) { failed = (e as Error).message; break; } // stop at the first refusal rather than repeat it for every markup
    }
  });
  if (failed) { ui.error = `${made} to-do(s) created, then JobTread refused: ${failed}`; render(); } else toast(`${made} to-do(s) created on ${link.jobName}` + (pinned ? `, ${pinned} pinned on the job's plans` : ''), 6000);
}

async function todoStatus() {
  const link = state.jobtread!, ms = state.markups.filter(m => m.jtTaskId); if (!ms.length) { toast('No markups on this drawing have been sent to JobTread as to-dos yet'); return; }
  const prog = await run('Checking to-dos in JobTread…', () => jt.taskProgress(link.jobId, ms.map(m => m.jtTaskId!))); if (!prog) return;
  let done = 0, started = 0, gone = 0; const ids: string[] = [];
  for (const m of ms) { const p = prog.get(m.jtTaskId!); if (p == null) { gone++; continue; } const st = p >= 1 ? 'Completed' : p > 0 ? 'In Progress' : ''; if (st && m.status !== st) { ids.push(m.id); if (p >= 1) done++; else started++; } }
  if (ids.length) updateMarkups(ids, m => { const p = prog.get(m.jtTaskId!)!; m.status = p >= 1 ? 'Completed' : 'In Progress'; });
  toast(`${ms.length} to-do(s) checked: ${done} newly completed, ${started} newly in progress${gone ? `, ${gone} no longer in JobTread` : ''}.`, 6000);
}
async function priceFromCatalog() {
  const link = state.jobtread!, rows = takeoff().filter(r => r.qty > 0); if (!rows.length) { toast('There is no takeoff to price. Measure or count something first.'); return; }
  const catalog: NonNullable<typeof link.catalog> = { ...(link.catalog || {}) }, missing: string[] = []; let hit = 0;
  const ok = await run('Looking up your JobTread catalog…', async () => {
    for (const [n, r] of rows.entries()) {
      ui.busy = `Looking up your JobTread catalog… ${n + 1}/${rows.length}`; render();
      const it = await jt.catalogItem(link.orgId, r.subject);
      if (!it) { missing.push(r.subject); continue; }
      catalog[r.subject] = { id: it.id, unitId: it.unitId, costCodeId: it.costCodeId, costTypeId: it.costTypeId, unitPrice: it.unitPrice ?? undefined };
      if (it.unitCost != null) state.costs[r.subject] = { ...state.costs[r.subject], price: it.unitCost };
      hit++;
    }
    return true;
  });
  if (!ok) return;
  state.jobtread = { ...link, catalog }; metaChanged(); render();
  toast(`${hit} of ${rows.length} takeoff item(s) priced from your JobTread catalog.` + (missing.length ? ` No catalog item is named exactly: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? '…' : ''}. Rename the markup Subject to match the catalog to price those.` : ''), 10000);
}
const dataUrlBytes = (u: string) => Uint8Array.from(atob(u.split(',')[1]), c => c.charCodeAt(0));
async function dailyLog() {
  const link = state.jobtread!, today = new Date(), iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const mine = state.markups.filter(m => m.modified.slice(0, 10) === today.toISOString().slice(0, 10) && m.type !== 'legend');
  const photos = mine.flatMap(m => (m.photos || []).map((p, i) => ({ name: `${m.subject} ${i + 1}.jpg`.replace(/[\\/:*?"<>|]/g, '-'), data: p }))).slice(0, 20);
  const v = await askForm(`Daily log for ${link.jobName}`, [{ key: 'date', label: 'Date (YYYY-MM-DD)', value: iso },
    { key: 'notes', label: 'Notes', multiline: true, value: mine.filter(m => m.text || m.subject.startsWith('Punch')).slice(0, 30).map(m => `• ${m.subject}${m.text ? ': ' + m.text.split('\n')[0] : ''} (${state.sheets[m.page] || 'p' + (m.page + 1)})`).join('\n') },
    { key: 'photos', label: `Photos attached to today's markups`, options: photos.length ? [`Attach ${photos.length} photo(s)`, 'No photos'] : ['No photos on today\'s markups'] }], 'Add daily log');
  if (!v) return; if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date.trim())) { toast('Enter the date as YYYY-MM-DD'); return; }
  const use = v.photos.startsWith('Attach') ? photos : [];
  const id = await run('Adding the daily log…', () => jt.createDailyLog(link.orgId, link.jobId, v.date.trim(), v.notes, use.map(p => ({ name: p.name, bytes: dataUrlBytes(p.data) }))));
  if (id) toast(`Daily log added to ${link.jobName}` + (use.length ? ` with ${use.length} photo(s)` : ''), 6000);
}
async function jobNote() {
  const link = state.jobtread!, m = state.markups.find(x => state.selection.has(x.id));
  const sheet = m ? (state.sheets[m.page] ? `Sheet ${state.sheets[m.page]}` : `Page ${m.page + 1}`) + ` of ${state.fileName}` : '';
  const v = await askForm(`Post a note to ${link.jobName}`, [{ key: 'subject', label: 'Subject', value: m ? `${m.ref ? m.ref + ' ' : ''}${m.subject}` : '' }, { key: 'message', label: 'Message (visible to your own team only)', multiline: true, value: m ? [m.text, sheet].filter(Boolean).join('\n') : '' }], 'Post note');
  if (!v || !v.message.trim()) return;
  if (await run('Posting the note…', () => jt.postJobNote(link.jobId, v.subject.trim() || 'Note from Bellbeam', v.message.trim()))) toast(`Note posted to ${link.jobName}`, 5000);
}
/** For documents Bellbeam generates (RFIs, change requests, punch items): put a copy in the linked job's files. */
export async function sendDocToJob(name: string, bytes: Uint8Array): Promise<boolean> {
  const link = state.jobtread; if (!link) return false;
  if (!ui.me && ui.hasKey) await connect(true);
  if (!ui.me) return false;
  const f = await run(`Sending ${name} to JobTread…`, () => jt.uploadToJob(link.orgId, link.jobId, name, bytes, { description: `Created in Bellbeam by ${state.author}` }));
  if (f) toast(`${f.name} added to the files of ${link.jobName}`, 5000); else toast(`Not sent to JobTread: ${ui.error}`, 7000);
  return !!f;
}
export const jobtreadLinked = () => !!state.jobtread && (!!ui.me || ui.hasKey);

function howTo() {
  const steps: [string, string][] = [
    ['Connect (once)', 'In JobTread, open your profile, choose Grants and create a grant. Copy the key. In Bellbeam, open this JobTread tab, click Connect to JobTread and paste it. If you belong to more than one company, pick it under Company.'],
    ['Open a drawing from a job', 'Type part of the job name, number or customer in the search box, click the job, then click one of its PDFs. It opens in its own tab, linked to that job.'],
    ['Or link a drawing from your Mac', 'Open the PDF as usual, find the job here, click it, then click "Link the open document to this job".'],
    ['Save back to the job (⌘S)', 'Press ⌘S. The first time, choose the file name, the folder, whether it shows under Files only or Files and Plans, and whether later saves replace your previous save or are kept as versions. After that ⌘S just saves. Options… changes these later. Save As (⇧⌘S) makes a copy on your Mac instead.'],
    ['Plans', 'With "Files and Plans", each sheet becomes a plan in the job\'s Plans area, named by its sheet number and carrying the scale you set in Bellbeam. Saving again adds a new version to the same plans. A plan already on the job with the same name gets the new version instead of a duplicate.'],
    ['Price the takeoff from your catalog', 'Give each measurement or count the same Subject as the catalog item (select the markup and edit Subject, or set Subject before drawing). Click "Price the takeoff from the JobTread catalog". Matching items get the catalog\'s unit cost; the rest are listed so you can rename them.'],
    ['Add the takeoff to the job budget', 'Click "Add takeoff to the job budget". Tick the items, check the unit and unit cost on each line, optionally choose one cost code and cost type for all of them, and confirm. It adds one new group to the budget. Items priced from the catalog stay linked to their catalog item.'],
    ['To-dos from markups', 'In the Markups list at the bottom, type a filter such as "punch" so only the markups you want are listed. Click "Create to-dos from markups". Each listed markup becomes one to-do on the job. If the sheet is in the job\'s Plans, the to-do is pinned at the markup\'s spot on the plan.'],
    ['Bring to-do status back', 'Click "Update to-do status from JobTread". Markups whose to-do is finished in JobTread are marked Completed; ones under way are marked In Progress.'],
    ['Daily log', 'Click "Add a daily log". The notes start with today\'s markups; edit them, choose whether to attach the photos on today\'s markups, and confirm.'],
    ['Notes, reports and documents', '"Post a note to the job" adds a message your own team can see (select a markup first to start from its text). "Send markup report" puts a PDF report in the job\'s files. When you create an RFI, change request or punch item from a markup, you can add it to the job\'s files at the same time.'],
    ['What Bellbeam changes in JobTread', 'It adds files, plans and plan versions, budget groups, to-dos and pins, daily logs and notes. It never edits or deletes what is already there. The one exception is its own previous save of a drawing, removed only when you chose "Replace my previous save".'],
    ['Ask Claude', 'In the Claude tab you can say "find the Smith job in JobTread and open its floor plan". Claude can search and open; sending anything to JobTread is always done by you from this tab.'],
  ];
  const back = document.createElement('div'); back.className = 'modal-back';
  back.innerHTML = `<div class="modal xwide"><h3>Using Bellbeam with JobTread</h3><div class="scroll"><ol class="howto">${steps.map(([t, d]) => `<li><b>${esc(t)}.</b> ${esc(d)}</li>`).join('')}</ol></div><div class="row"><button class="primary">Close</button></div></div>`;
  back.addEventListener('click', e => { if (e.target === back || (e.target as HTMLElement).tagName === 'BUTTON') back.remove(); });
  back.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') back.remove(); });
  document.body.append(back); (back.querySelector('button') as HTMLElement).focus();
}

export function initJobtread(c: Ctx) {
  ctx = c;
  const host = $('#p-jobtread');
  host.addEventListener('click', async e => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-jt],[data-jt-job],[data-jt-file]'); if (!t || ui.busy) return;
    if (t.dataset.jtJob) return openJob(t.dataset.jtJob);
    if (t.dataset.jtFile) return openFile(t.dataset.jtFile);
    const a = t.dataset.jt;
    if (a === 'howto') return howTo();
    if (a === 'connect') {
      const k = await askText('JobTread grant key', '', { password: true, hint: 'JobTread → your profile → Grants → create a grant, then paste the key here.' }); if (!k?.trim()) return;
      if (!(await B.jtSetKey(k.trim()))) { ui.error = 'This computer cannot store the key securely.'; render(); return; }
      if (await connect()) ui.hasKey = true; else await B.jtSetKey('');
    }
    if (a === 'disconnect') { await B.jtSetKey(''); Object.assign(ui, { hasKey: false, me: null, jobs: [], job: null, files: [], error: '' }); render(); toast('Disconnected from JobTread. The grant key was removed from this computer.'); }
    if (a === 'more') await loadJobs(true);
    if (a === 'back') { ui.job = null; ui.files = []; ui.error = ''; render(); }
    if (a === 'link' && ui.job && state.pdf) { state.jobtread = { orgId: ui.orgId, jobId: ui.job.id, jobName: ui.job.name, jobNumber: ui.job.number }; metaChanged(); render(); }
    if (a === 'unlink') { state.jobtread = null; metaChanged(); render(); }
    if (a === 'save-jt') await saveToJobtread(false);
    if (a === 'save-opts') await saveToJobtread(true);
    if (a === 'save-local') { state.jobtread = { ...state.jobtread!, saveTo: 'local' }; metaChanged(); render(); toast('Save (⌘S) now saves this drawing to this computer'); }
    if (a === 'send-pdf') await sendPdf();
    if (a === 'send-report') await sendReport();
    if (a === 'send-budget') await sendBudget();
    if (a === 'send-todos') await sendTodos();
    if (a === 'todo-status') await todoStatus();
    if (a === 'catalog') await priceFromCatalog();
    if (a === 'daily-log') await dailyLog();
    if (a === 'note') await jobNote();
  });
  let st = 0;
  host.addEventListener('input', e => { const t = e.target as HTMLInputElement; if (t.dataset.jt !== 'search') return; ui.search = t.value; clearTimeout(st); st = window.setTimeout(async () => { ui.job = null; await loadJobs(); const el = $<HTMLInputElement>('#p-jobtread [data-jt=search]'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 450); });
  host.addEventListener('change', async e => { const t = e.target as HTMLSelectElement; if (t.dataset.jt === 'org') { ui.orgId = t.value; localStorage.setItem('bb.jt.org', ui.orgId); ui.job = null; await loadJobs(); } });
  render();
  // Reading a saved key can make macOS ask for the login password, so it waits until JobTread is actually used:
  // when this tab is opened, or when a linked drawing is saved.
  B.jtHasKey?.().then((has: boolean) => { ui.hasKey = !!has; if (has && !$('#p-jobtread').hidden) jobtreadShown(); });
}
/** Called when the JobTread tab comes into view. */
export function jobtreadShown() { if (ui.hasKey && !ui.me && !ui.busy) connect(true); }
export const renderJobtread = render;
