// A stand-in for JobTread's Pave API for tests. Responses follow the real API's layout: a mutation's result is nested
// under the mutation's own name (createFile.createdFile), as in JobTread's docs and its own web app.
// Every query is checked against the schema JobTread publishes
// (test/fixtures/jobtread-schema.json), so a request the real API would reject for its shape fails here too.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const schema = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/jobtread-schema.json'), 'utf8'));
const ROOT = schema.root.type.object;

function fieldsOf(t) {
  if (!t || Array.isArray(t)) return null;
  if (typeof t === 'string') return t === 'root' ? ROOT : schema[t] ? fieldsOf(schema[t]) : null;
  if (t.object) return t.object;
  for (const k of ['nullable', 'optional', 'arrayOf', 'type']) if (t[k] !== undefined) return fieldsOf(t[k]);
  return null;
}
const required = spec => typeof spec === 'string' || (spec && typeof spec === 'object' && !Array.isArray(spec) && !('nullable' in spec) && !('optional' in spec) && !('defaultValue' in spec) && spec.type?.type !== 'constant');
function variants(spec) { // object shapes a value may take
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return typeof spec === 'string' && schema[spec] ? variants(schema[spec]) : null;
  if (spec.object) return [spec.object];
  if (spec.oneOf) { const v = Object.values(spec.oneOf).flatMap(x => variants(x) || []); return v.length ? v : null; }
  for (const k of ['nullable', 'optional', 'type']) if (spec[k] !== undefined) return variants(spec[k]);
  return null;
}
function checkInput(val, spec, where) {
  if (spec === 'expression' || val == null) return;
  if (spec && typeof spec === 'object' && !Array.isArray(spec) && spec.arrayOf !== undefined) {
    if (!Array.isArray(val)) throw new Error(`Expected an array at ${where}`);
    val.forEach((v, i) => checkInput(v, spec.arrayOf, `${where}.${i}`)); return;
  }
  if (spec && typeof spec === 'object' && !Array.isArray(spec)) for (const k of ['nullable', 'optional']) if (spec[k] !== undefined && !spec.object) return checkInput(val, spec[k], where);
  const vs = variants(spec);
  if (!vs || typeof val !== 'object' || Array.isArray(val)) return; // scalar: type checks are left to the real API
  let lastErr;
  for (const obj of vs) {
    try {
      for (const k of Object.keys(val)) if (!(k in obj)) throw new Error(`The value ${JSON.stringify(val[k])} was found at ${where}."${k}" but no value is ever expected there`);
      for (const [k, s] of Object.entries(obj)) if (required(s) && val[k] == null) throw new Error(`A value is required at ${where}."${k}"`);
      for (const k of Object.keys(val)) checkInput(val[k], obj[k], `${where}."${k}"`);
      return;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}
export function validate(sel, fields = ROOT, where = 'root') {
  for (const [key, sub] of Object.entries(sel)) {
    if (key === '$' || key === '_') continue;
    const name = sub?._ || key, def = fields[name];
    if (def === undefined) throw new Error(`The field "${name}" does not exist at ${where}`);
    const input = def && typeof def === 'object' ? def.input : undefined;
    if (sub.$ !== undefined) { if (!input) throw new Error(`No input is expected at ${where}."${name}"`); checkInput(sub.$, input, `"${name}"."$"`); if (sub.nodes && sub.$.size > 100) throw new Error(`Expected size of ${sub.$.size} to be no more than 100`); }
    else if (input && variants(input)?.some(o => Object.values(o).some(required)) && !('defaultValue' in input)) checkInput({}, input, `"${name}"."$"`);
    const inner = fieldsOf(def && typeof def === 'object' && 'type' in def ? def.type : def);
    const keys = Object.keys(sub || {}).filter(k => k !== '$' && k !== '_');
    if (inner) validate(sub, inner, `${where}.${name}`); else if (keys.length) throw new Error(`The field "${keys[0]}" does not exist at ${where}.${name}`);
  }
}

/** Start the mock. Returns { url, log, close }. `pdf` is served for every file download. */
export async function startMock({ key = 'test-key', pdf = Buffer.from('%PDF-1.4\n') } = {}) {
  const log = { queries: [], uploads: {}, files: [], groups: [], tasks: [], deleted: [], plans: [], pins: [], dailyLogs: [], comments: [] };
  const ORG = 'org00000001', jobs = [
    { id: 'job00000001', name: 'Smith Kitchen Remodel', number: '1042', closedOn: null, location: { id: 'loc1', name: 'Smith Residence', formattedAddress: '12 Oak St, Dallas, TX', account: { id: 'acc1', name: 'Jane Smith' } } },
    { id: 'job00000002', name: 'Riverside Office TI', number: '1043', closedOn: null, location: { id: 'loc2', name: 'Suite 200', formattedAddress: '400 River Rd, Dallas, TX', account: { id: 'acc2', name: 'Riverside LLC' } } },
    { id: 'job00000003', name: 'Garage Addition', number: '1039', closedOn: '2026-08-01', location: { id: 'loc3', name: 'Home', formattedAddress: '9 Elm St', account: { id: 'acc3', name: 'Bob Jones' } } }];
  let n = 0, base = '';
  const pick = (obj, sel) => Object.fromEntries(Object.keys(sel).filter(k => k !== '$' && k !== '_').map(k => [k, obj[k] && typeof obj[k] === 'object' && !Array.isArray(obj[k]) && Object.keys(sel[k]).length ? pick(obj[k], sel[k]) : obj[k] ?? null]));
  const conn = (nodes, sel) => ({ nextPage: null, nodes: nodes.map(x => pick(x, sel.nodes || {})) });
  const jobView = (id, sel) => {
    const j = jobs.find(x => x.id === id); if (!j) return null;
    const o = { id: j.id, name: j.name, number: j.number, folders: ['Plans', 'Photos'] };
    if (sel.files) o.files = conn([{ id: 'file00000001', name: 'A-101 Floor Plan.pdf', type: 'application/pdf', size: pdf.length, folder: 'Plans', createdAt: '2026-11-20T15:00:00Z', url: `${base}/file/file00000001` }, ...log.files.filter(f => f.jobId === j.id)], sel.files);
    if (sel.tasks) { const ids = sel.tasks.$?.where?.[2] || []; o.tasks = conn(log.tasks.filter(t => ids.includes(t.id)).map(t => ({ id: t.id, name: t.name, progress: t.progress ?? 0 })), sel.tasks); }
    if (sel.plans) { const w = JSON.stringify(sel.plans.$?.where || ''), m = w.match(/\["file","id"\],"=","([^"]+)"\],\["page","=",(\d+)\]/);
      o.plans = conn(log.plans.filter(p => p.jobId === j.id && (!m || (p.file.id === m[1] && p.page === +m[2]))), sel.plans); }
    return o;
  };
  const srv = http.createServer((req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' };
    const end = (code, body, type = 'text/plain') => { res.writeHead(code, { ...cors, 'content-type': type }); res.end(body); };
    if (req.method === 'OPTIONS') return end(204, '');
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (req.url.startsWith('/upload/') && req.method === 'PUT') { log.uploads[req.url.slice(8)] = body; return end(200, ''); }
      if (req.url.startsWith('/file/')) return end(200, log.files.find(f => f.id === req.url.slice(6))?.bytes || pdf, 'application/pdf');
      if (req.url !== '/pave' || req.method !== 'POST') return end(404, 'not found');
      let q; try { q = JSON.parse(body.toString()).query; } catch { return end(400, 'A valid query is required'); }
      if (!q || typeof q !== 'object') return end(400, 'A valid query is required');
      try { validate(q); } catch (e) { return end(400, e.message); }
      if (q.$?.grantKey !== key) return end(400, 'Supplied key is invalid or expired');
      log.queries.push(q);
      const out = {};
      try {
        for (const [k, sel] of Object.entries(q)) {
          if (k === '$') continue; const $ = sel.$ || {};
          if (k === 'currentGrant') out[k] = pick({ id: 'grant1', name: 'Bellbeam', expiresAt: '2027-03-01T00:00:00Z', user: { id: 'user1', name: 'Justin Tester', memberships: conn([{ id: 'm1', organization: { id: ORG, name: 'Acme Builders' } }], sel.user?.memberships || {}) } }, sel);
          else if (k === 'organization') {
            if ($.id !== ORG) { out[k] = null; continue; }
            const o = { id: ORG };
            if (sel.jobs) { const s = JSON.stringify(sel.jobs.$?.where || '').toLowerCase().match(/%([^%]*)%/)?.[1]; o.jobs = conn(jobs.filter(j => !s || `${j.name} ${j.number} ${j.location.account.name}`.toLowerCase().includes(s)), sel.jobs); }
            if (sel.costCodes) o.costCodes = conn([{ id: 'cc1', name: 'Flooring', number: '0900', isActive: true }, { id: 'cc2', name: 'Electrical', number: '1600', isActive: true }, { id: 'cc3', name: 'Old code', number: '9999', isActive: false }], sel.costCodes);
            if (sel.costTypes) o.costTypes = conn([{ id: 'ct1', name: 'Materials', isActive: true }, { id: 'ct2', name: 'Labor', isActive: true }], sel.costTypes);
            if (sel.costItems) { const nm = sel.costItems.$?.where?.[2]; o.costItems = conn([{ id: 'cat1', name: 'Area', unitCost: 5.25, unitPrice: 9, job: null, document: null, unit: { id: 'u2', name: 'Square Feet' }, costCode: { id: 'cc1' }, costType: { id: 'ct1' } },
              { id: 'jobitem1', name: 'Length', unitCost: 99, unitPrice: 99, job: { id: 'job00000002' }, document: null, unit: null, costCode: { id: 'cc2' }, costType: { id: 'ct2' } }].filter(c => c.name === nm), sel.costItems); }
            if (sel.units) o.units = conn([{ id: 'u1', name: 'Each', isActive: true }, { id: 'u2', name: 'Square Feet', isActive: true }, { id: 'u3', name: 'Linear Feet', isActive: true }, { id: 'u4', name: 'Hours', isActive: true }], sel.units);
            out[k] = o;
          } else if (k === 'job') { out[k] = jobView($.id, sel);
          } else if (k === 'createUploadRequest') { if ($.organizationId !== ORG) throw new Error('Insufficient permission to create an upload request'); const id = 'up' + (++n); out[k] = { createdUploadRequest: pick({ id, url: `${base}/upload/${id}`, method: 'PUT', headers: { 'content-type': $.type || 'application/pdf' } }, q.createUploadRequest.createdUploadRequest || {}) }; }
          else if (k === 'createFile') {
            if (!log.uploads[$.uploadRequestId]) throw new Error('A valid upload request ID is required to create a new file from an upload request');
            if (!jobs.some(j => j.id === $.targetId)) throw new Error('The file target provided does not exist');
            const f = { id: 'file' + (++n), jobId: $.targetId, name: $.name, folder: $.folder || null, type: 'application/pdf', size: log.uploads[$.uploadRequestId].length, createdAt: new Date().toISOString(), description: $.description, bytes: log.uploads[$.uploadRequestId] };
            f.url = `${base}/file/${f.id}`; log.files.push(f); out[k] = { createdFile: pick(f, sel.createdFile || {}) };
          } else if (k === 'deleteFile') { const i = log.files.findIndex(f => f.id === $.id); if (i < 0) throw new Error("You don't have permission to delete this file"); log.deleted.push(log.files.splice(i, 1)[0]); out[k] = {}; }
          else if (k === 'createPlan') {
            const f = log.files.find(x => x.id === $.fileId && x.jobId === $.jobId); if (!f) throw new Error("You don't have permission to create a plan for this job with the provided file");
            log.plans.push({ id: 'plan' + (++n), jobId: $.jobId, name: $.name, page: $.page, scale: $.scale ?? null, file: { id: f.id, name: f.name }, versions: [] });
            out[k] = sel.job ? { job: jobView(sel.job.$.id, sel.job) } : {};
          } else if (k === 'updatePlan') {
            const p = log.plans.find(x => x.id === $.id), f = log.files.find(x => x.id === $.fileId); if (!p || !f) throw new Error("You don't have permission to update this plan");
            p.versions.push(p.file.id); p.file = { id: f.id, name: f.name }; p.page = $.page; if ($.scale) p.scale = $.scale; out[k] = {};
          }
          else if (k === 'createPlanTask') { if (!log.plans.some(p => p.id === $.planId)) throw new Error(`Invalid plan ID ${$.planId} provided`); if (!log.tasks.some(t => t.id === $.taskId)) throw new Error('Invalid task'); const p = { id: 'pin' + (++n), ...$ }; log.pins.push(p); out[k] = { createdPlanTask: { id: p.id } }; }
          else if (k === 'createDailyLog') { if (!jobs.some(j => j.id === $.jobId)) throw new Error("You don't have permission to create a daily log for this job or the job ID is incorrect"); for (const f of $.files || []) if (!log.uploads[f.uploadRequestId]) throw new Error('Invalid upload request'); const d = { id: 'log' + (++n), ...$ }; log.dailyLogs.push(d); out[k] = { createdDailyLog: { id: d.id } }; }
          else if (k === 'createComment') { if (!jobs.some(j => j.id === $.targetId)) throw new Error('You do not have permission to create a comment'); const c = { id: 'cmt' + (++n), ...$ }; log.comments.push(c); out[k] = { createdComment: { id: c.id } }; }
          else if (k === 'createCostGroup') { if (!jobs.some(j => j.id === $.jobId)) throw new Error("You don't have permission to create a cost group"); const g = { id: 'grp' + (++n), ...$ }; log.groups.push(g); out[k] = { createdCostGroup: pick(g, sel.createdCostGroup || {}) }; }
          else if (k === 'createTask') { if (!jobs.some(j => j.id === $.targetId)) throw new Error('The task target provided does not exist'); const t = { id: 'task' + (++n), ...$ }; log.tasks.push(t); out[k] = { createdTask: pick(t, sel.createdTask || {}) }; }
        }
      } catch (e) { return end(400, e.message); }
      end(200, JSON.stringify(out), 'application/json');
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  return { url: base, log, close: () => srv.close() };
}
