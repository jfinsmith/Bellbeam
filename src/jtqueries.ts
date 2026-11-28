/** JobTread Pave query builders. Pure and import-free so they can be checked against JobTread's schema in tests. */
export interface JtBudgetLine { name: string; description?: string; quantity: number; unitCost?: number; unitPrice?: number; unitId?: string; costCodeId?: string; costTypeId?: string; organizationCostItemId?: string }

export const Q = {
  whoami: () => ({ currentGrant: { id: {}, name: {}, expiresAt: {}, user: { id: {}, name: {}, memberships: { $: { size: 50 }, nodes: { id: {}, organization: { id: {}, name: {} } } } } } }),
  jobs: (orgId: string, search = '', page?: string) => ({ organization: { $: { id: orgId }, id: {}, jobs: {
    $: { size: 25, ...(page ? { page } : {}), sortBy: [{ field: 'createdAt', order: 'desc' }],
      ...(search ? { where: { or: [['name', 'like', `%${search}%`], ['number', 'like', `%${search}%`], [['location', 'account', 'name'], 'like', `%${search}%`]] } } : {}) },
    nextPage: {}, nodes: { id: {}, name: {}, number: {}, closedOn: {}, location: { id: {}, name: {}, formattedAddress: {}, account: { id: {}, name: {} } } } } } }),
  jobFiles: (jobId: string, pdfOnly = true, page?: string) => ({ job: { $: { id: jobId }, id: {}, name: {}, number: {}, folders: {}, files: {
    $: { size: 100, ...(page ? { page } : {}), sortBy: [{ field: 'createdAt', order: 'desc' }], ...(pdfOnly ? { where: ['type', '=', 'application/pdf'] } : {}) },
    nextPage: {}, nodes: { id: {}, name: {}, type: {}, size: {}, folder: {}, createdAt: {}, url: {} } } } }),
  // JobTread caps a page at 100 records
  lookup: (orgId: string, kind: 'costCodes' | 'costTypes' | 'units', page?: string) => ({ organization: { $: { id: orgId }, id: {},
    [kind]: { $: { size: 100, ...(page ? { page } : {}), sortBy: [{ field: 'name' }] }, nextPage: {}, nodes: { id: {}, name: {}, isActive: {}, ...(kind === 'costCodes' ? { number: {} } : {}) } } } }),
  uploadRequest: (orgId: string, size: number, type = 'application/pdf') => ({ createUploadRequest: { $: { organizationId: orgId, size, type }, createdUploadRequest: { id: {}, url: {}, method: {}, headers: {} } } }),
  createFile: (jobId: string, name: string, uploadRequestId: string, folder?: string, description?: string) => ({ createFile: {
    $: { targetId: jobId, targetType: 'job', name, uploadRequestId, ...(folder ? { folder } : {}), ...(description ? { description } : {}) }, createdFile: { id: {}, name: {}, folder: {} } } }),
  // Plans: a plan is one sheet, i.e. one page of a file on the job. Pointing an existing plan at a newer file adds a version to it.
  // `scale` is PDF points per real-world metre, as in JobTread's own preset scales.
  jobPlans: (jobId: string, page?: string) => ({ job: { $: { id: jobId }, id: {}, plans: { $: { size: 100, ...(page ? { page } : {}), sortBy: [{ field: 'name' }] }, nextPage: {}, nodes: { id: {}, name: {}, page: {}, file: { id: {}, name: {} } } } } }),
  createPlan: (jobId: string, fileId: string, name: string, page: number, scale?: number) => ({ createPlan: { $: { jobId, fileId, name: name.slice(0, 250), page, ...(scale ? { scale } : {}) },
    job: { $: { id: jobId }, id: {}, plans: { $: { size: 5, where: { and: [[['file', 'id'], '=', fileId], ['page', '=', page]] } }, nodes: { id: {}, name: {}, page: {} } } } } }),
  updatePlan: (id: string, fileId: string, page: number, scale?: number) => ({ updatePlan: { $: { id, fileId, page, ...(scale ? { scale } : {}) } } }),
  // pin a to-do on a plan at a point (PDF points from the top-left of the sheet)
  pinTask: (planId: string, taskId: string, x: number, y: number) => ({ createPlanTask: { $: { planId, taskId, x, y }, createdPlanTask: { id: {} } } }),
  // progress of up to 100 tasks on a job (1 = complete)
  taskStatus: (jobId: string, ids: string[]) => ({ job: { $: { id: jobId }, id: {}, tasks: { $: { size: 100, where: ['id', 'in', ids] }, nodes: { id: {}, name: {}, progress: {} } } } }),
  // catalog items with exactly this name (catalog items belong to the organization, not to a job or document)
  catalogItem: (orgId: string, name: string) => ({ organization: { $: { id: orgId }, id: {}, costItems: { $: { size: 20, where: ['name', '=', name] },
    nodes: { id: {}, name: {}, unitCost: {}, unitPrice: {}, job: { id: {} }, document: { id: {} }, unit: { id: {}, name: {} }, costCode: { id: {} }, costType: { id: {} } } } } }),
  uploadOnly: (orgId: string, size: number, type: string) => ({ createUploadRequest: { $: { organizationId: orgId, size, type }, createdUploadRequest: { id: {}, url: {}, method: {}, headers: {} } } }),
  dailyLog: (jobId: string, date: string, notes: string, files: { name: string; uploadRequestId: string }[]) => ({ createDailyLog: { $: { jobId, date, notes: notes.slice(0, 10000), notify: false, files }, createdDailyLog: { id: {} } } }),
  // a note on the job, visible to the company's own team only
  jobNote: (jobId: string, subject: string, message: string) => ({ createComment: { $: { targetId: jobId, targetType: 'job', name: subject.slice(0, 128), message: message.slice(0, 4096),
    isVisibleToAll: false, isVisibleToInternalRoles: true, isVisibleToCustomerRoles: false, isVisibleToVendorRoles: false }, createdComment: { id: {} } } }),
  deleteFile: (id: string) => ({ deleteFile: { $: { id } } }),
  budgetGroup: (jobId: string, name: string, description: string, lines: JtBudgetLine[]) => ({ createCostGroup: {
    $: { jobId, name, description, lineItems: lines.map(l => ({ _type: 'costItem', name: l.name.slice(0, 250), quantity: l.quantity,
      ...(l.description ? { description: l.description.slice(0, 4096) } : {}), ...(l.unitCost != null ? { unitCost: l.unitCost } : {}), ...(l.unitPrice != null ? { unitPrice: l.unitPrice } : {}),
      ...(l.unitId ? { unitId: l.unitId } : {}), ...(l.costCodeId ? { costCodeId: l.costCodeId } : {}), ...(l.costTypeId ? { costTypeId: l.costTypeId } : {}), ...(l.organizationCostItemId ? { organizationCostItemId: l.organizationCostItemId } : {}) })) },
    createdCostGroup: { id: {}, name: {} } } }),
  todo: (jobId: string, name: string, description: string, notify = false) => ({ createTask: {
    $: { targetId: jobId, targetType: 'job', name: name.slice(0, 250), description: description.slice(0, 4096), isToDo: true, notify }, createdTask: { id: {}, name: {} } } }),
};

