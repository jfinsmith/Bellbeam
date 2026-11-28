/**
 * JobTread integration (https://www.jobtread.com). Talks to JobTread's Pave API: one POST endpoint, with the
 * grant key sent in the query's `$` input. Query shapes follow JobTread's published schema.
 * Nothing here deletes or overwrites anything in JobTread: every write creates a new file, budget group or to-do.
 */
import { bridge } from './platform';
import { Q, type JtBudgetLine } from './jtqueries';
export { Q, type JtBudgetLine };

export interface JtOrg { id: string; name: string }
export interface JtJob { id: string; name: string; number: string; closedOn: string | null; customer: string; address: string }
export interface JtFile { id: string; name: string; type: string; size: number; folder: string | null; createdAt: string; url: string | null }
export interface JtLookup { id: string; name: string; number?: string | null }

/** Run a query. Throws an Error with JobTread's own message when the API refuses it. */
export async function call<T = any>(query: object): Promise<T> {
  const r = await (bridge as any).jt(query);
  if (r?.error) throw new Error(r.error);
  return r.data as T;
}

export async function whoami(): Promise<{ user: string; expiresAt: string; orgs: JtOrg[] }> {
  const d = await call(Q.whoami());
  if (!d.currentGrant) throw new Error('JobTread did not recognise that grant key.');
  const g = d.currentGrant, orgs: JtOrg[] = (g.user?.memberships?.nodes || []).map((m: any) => m.organization).filter(Boolean);
  return { user: g.user?.name || '', expiresAt: g.expiresAt, orgs: orgs.filter((o, i) => orgs.findIndex(x => x.id === o.id) === i) };
}
export async function findJobs(orgId: string, search: string, page?: string): Promise<{ jobs: JtJob[]; nextPage: string | null }> {
  const d = await call(Q.jobs(orgId, search.trim(), page));
  if (!d.organization) throw new Error('That organization is not available to this grant key.');
  const c = d.organization.jobs;
  return { nextPage: c.nextPage || null, jobs: (c.nodes || []).map((j: any) => ({ id: j.id, name: j.name, number: j.number, closedOn: j.closedOn, customer: j.location?.account?.name || '', address: j.location?.formattedAddress || j.location?.name || '' })) };
}
export async function jobFiles(jobId: string, pdfOnly = true): Promise<{ folders: string[]; files: JtFile[]; more: boolean }> {
  const d = await call(Q.jobFiles(jobId, pdfOnly));
  if (!d.job) throw new Error('That job is not available to this grant key.');
  return { folders: d.job.folders || [], files: d.job.files.nodes || [], more: !!d.job.files.nextPage };
}
async function listAll(orgId: string, kind: 'costCodes' | 'costTypes' | 'units'): Promise<JtLookup[]> {
  const out: JtLookup[] = []; let page: string | undefined;
  for (let n = 0; n < 10; n++) { // up to 1,000 records
    const o = (await call(Q.lookup(orgId, kind, page))).organization;
    if (!o) throw new Error('That organization is not available to this grant key.');
    out.push(...(o[kind].nodes || []).filter((x: any) => x.isActive !== false));
    page = o[kind].nextPage || undefined; if (!page) break;
  }
  return out;
}
export async function lookups(orgId: string): Promise<{ costCodes: JtLookup[]; costTypes: JtLookup[]; units: JtLookup[] }> {
  const [costCodes, costTypes, units] = [await listAll(orgId, 'costCodes'), await listAll(orgId, 'costTypes'), await listAll(orgId, 'units')];
  costCodes.sort((a, b) => String(a.number || '').localeCompare(String(b.number || ''), undefined, { numeric: true }) || a.name.localeCompare(b.name));
  return { costCodes, costTypes, units };
}
export async function download(url: string): Promise<Uint8Array> {
  const r = await (bridge as any).httpGet(url);
  if (r?.error) throw new Error(r.error);
  return r.bytes as Uint8Array;
}
/** Send bytes to JobTread's storage and return the upload request id, ready to attach to a file, daily log or comment. */
export async function uploadBytes(orgId: string, bytes: Uint8Array, type: string): Promise<string> {
  // a mutation's result comes back nested under the mutation's own name, e.g. createUploadRequest.createdUploadRequest
  const up = (await call(Q.uploadRequest(orgId, bytes.length, type))).createUploadRequest?.createdUploadRequest;
  if (!up?.url) throw new Error('JobTread did not return an upload address.');
  const put = await (bridge as any).httpSend(up.url, up.method || 'PUT', up.headers || {}, bytes);
  if (put?.error) throw new Error(`Upload failed: ${put.error}`);
  return up.id;
}
/** Upload bytes as a new file on a job: request an upload slot, send the bytes to it, then attach it to the job. */
export async function uploadToJob(orgId: string, jobId: string, name: string, bytes: Uint8Array, opts: { folder?: string; description?: string; type?: string } = {}): Promise<{ id: string; name: string }> {
  const upId = await uploadBytes(orgId, bytes, opts.type || 'application/pdf');
  const f = (await call(Q.createFile(jobId, name, upId, opts.folder, opts.description))).createFile?.createdFile;
  if (!f?.id) throw new Error('The file was uploaded, but JobTread did not confirm attaching it to the job. Check the job\'s files before trying again.');
  return f;
}
export async function pinTask(planId: string, taskId: string, x: number, y: number): Promise<void> { await call(Q.pinTask(planId, taskId, x, y)); }
/** Progress (0–1) of the given to-dos. To-dos deleted in JobTread are simply absent from the result. */
export async function taskProgress(jobId: string, ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 100) {
    const j = (await call(Q.taskStatus(jobId, ids.slice(i, i + 100)))).job; if (!j) throw new Error('That job is not available to this grant key.');
    for (const t of j.tasks.nodes || []) out.set(t.id, t.progress ?? 0);
  }
  return out;
}
export interface JtCatalogItem { id: string; name: string; unitCost: number | null; unitPrice: number | null; unitId?: string; unitName?: string; costCodeId?: string; costTypeId?: string }
/** The organization's catalog item with exactly this name, if there is one. */
export async function catalogItem(orgId: string, name: string): Promise<JtCatalogItem | null> {
  const o = (await call(Q.catalogItem(orgId, name))).organization; if (!o) throw new Error('That organization is not available to this grant key.');
  const n = (o.costItems.nodes || []).find((x: any) => !x.job && !x.document); if (!n) return null;
  return { id: n.id, name: n.name, unitCost: n.unitCost, unitPrice: n.unitPrice, unitId: n.unit?.id, unitName: n.unit?.name, costCodeId: n.costCode?.id, costTypeId: n.costType?.id };
}
export async function createDailyLog(orgId: string, jobId: string, date: string, notes: string, photos: { name: string; bytes: Uint8Array }[]): Promise<string> {
  const files = []; for (const p of photos) files.push({ name: p.name, uploadRequestId: await uploadBytes(orgId, p.bytes, 'image/jpeg') });
  const d = (await call(Q.dailyLog(jobId, date, notes, files))).createDailyLog?.createdDailyLog;
  if (!d?.id) throw new Error('JobTread accepted the request but did not confirm the daily log. Check the job before trying again.');
  return d.id;
}
export async function postJobNote(jobId: string, subject: string, message: string): Promise<string> {
  const c = (await call(Q.jobNote(jobId, subject, message))).createComment?.createdComment;
  if (!c?.id) throw new Error('JobTread accepted the request but did not confirm the note. Check the job before trying again.');
  return c.id;
}
export interface JtPlan { id: string; name: string; page: number; file: { id: string; name: string } | null }
export async function jobPlans(jobId: string): Promise<JtPlan[]> {
  const out: JtPlan[] = []; let page: string | undefined;
  for (let n = 0; n < 10; n++) {
    const j = (await call(Q.jobPlans(jobId, page))).job; if (!j) throw new Error('That job is not available to this grant key.');
    out.push(...(j.plans.nodes || [])); page = j.plans.nextPage || undefined; if (!page) break;
  }
  return out;
}
/** Create a plan for one page of a file. Returns the new plan's id. */
export async function createPlan(jobId: string, fileId: string, name: string, page: number, scale?: number): Promise<string> {
  const r = (await call(Q.createPlan(jobId, fileId, name, page, scale))).createPlan;
  const id = r?.job?.plans?.nodes?.[0]?.id;
  if (!id) throw new Error('JobTread accepted the plan but did not confirm it. Check the job\'s Plans before saving again.');
  return id;
}
/** Point an existing plan at a newer file. JobTread keeps the earlier file as a previous version of the plan. */
export async function updatePlan(id: string, fileId: string, page: number, scale?: number): Promise<void> { await call(Q.updatePlan(id, fileId, page, scale)); }
/** Remove a file from JobTread. Only ever called for a copy Bellbeam itself saved earlier, after its replacement has been uploaded. */
export async function deleteFile(id: string): Promise<void> { await call(Q.deleteFile(id)); }
export async function pushBudget(jobId: string, groupName: string, description: string, lines: JtBudgetLine[]): Promise<{ id: string; name: string }> {
  if (!lines.length) throw new Error('Nothing to send.');
  const g = (await call(Q.budgetGroup(jobId, groupName, description, lines))).createCostGroup?.createdCostGroup;
  if (!g?.id) throw new Error('JobTread accepted the request but did not confirm the new budget group. Check the job budget before trying again.');
  return g;
}
export async function createTodo(jobId: string, name: string, description: string, notify = false): Promise<{ id: string }> {
  const t = (await call(Q.todo(jobId, name, description, notify))).createTask?.createdTask;
  if (!t?.id) throw new Error('JobTread accepted the request but did not confirm the new to-do. Check the job\'s to-dos before trying again.');
  return t;
}

/** Best match of a Bellbeam takeoff unit (ea, lf, sf, cy, m², …) to one of the organization's JobTread units. */
export function matchUnit(unit: string, units: JtLookup[]): string {
  const want: Record<string, string[]> = { ea: ['each', 'ea', 'unit', 'count', 'item'], lf: ['linear feet', 'linear foot', 'lineal feet', 'lf', 'feet', 'foot', 'ft'], sf: ['square feet', 'square foot', 'sq ft', 'sqft', 'sf'],
    cy: ['cubic yards', 'cubic yard', 'cu yd', 'cy', 'yards'], m: ['meters', 'metres', 'meter', 'm', 'lm'], 'm²': ['square meters', 'square metres', 'sq m', 'm2', 'm²', 'sqm'], 'm³': ['cubic meters', 'cubic metres', 'm3', 'm³'] };
  const names = want[unit] || [unit], norm = (s: string) => s.toLowerCase().replace(/[.\s]+/g, ' ').trim();
  for (const n of names) { const hit = units.find(u => norm(u.name) === n); if (hit) return hit.id; }
  return '';
}
