/** JobTread Pave query builders. Pure and import-free so they can be checked against JobTread's schema in tests. */
export interface JtBudgetLine { name: string; description?: string; quantity: number; unitCost?: number; unitPrice?: number; unitId?: string; costCodeId?: string; costTypeId?: string }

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
  deleteFile: (id: string) => ({ deleteFile: { $: { id } } }),
  budgetGroup: (jobId: string, name: string, description: string, lines: JtBudgetLine[]) => ({ createCostGroup: {
    $: { jobId, name, description, lineItems: lines.map(l => ({ _type: 'costItem', name: l.name.slice(0, 250), quantity: l.quantity,
      ...(l.description ? { description: l.description.slice(0, 4096) } : {}), ...(l.unitCost != null ? { unitCost: l.unitCost } : {}), ...(l.unitPrice != null ? { unitPrice: l.unitPrice } : {}),
      ...(l.unitId ? { unitId: l.unitId } : {}), ...(l.costCodeId ? { costCodeId: l.costCodeId } : {}), ...(l.costTypeId ? { costTypeId: l.costTypeId } : {}) })) },
    createdCostGroup: { id: {}, name: {} } } }),
  todo: (jobId: string, name: string, description: string, notify = false) => ({ createTask: {
    $: { targetId: jobId, targetType: 'job', name: name.slice(0, 250), description: description.slice(0, 4096), isToDo: true, notify }, createdTask: { id: {}, name: {} } } }),
};

