import { parseApiError } from './helpers.js'

export class ApiError extends Error {
  constructor(info) {
    super(info.message || 'Request failed')
    this.name = 'ApiError'
    this.status = info.status
    this.code = info.code
    this.headRev = info.headRev
  }
}

export function createApi(ctx) {
  const request = async (path, options) => {
    try {
      return await ctx.rest(path, options)
    } catch (error) {
      throw new ApiError(parseApiError(error))
    }
  }
  return {
    bootstrap: () => request('/bootstrap'),
    getSettings: () => request('/settings'),
    saveSettings: body => request('/settings', { method: 'PUT', body }),
    resetSettings: () => request('/settings/reset', { method: 'POST', body: {} }),
    updateEntry: (id, body) => request(`/batch/entries/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    addEntry: entry => request('/batch/entries', { method: 'POST', body: { entry } }),
    deleteEntry: id => request(`/batch/entries/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    reorderBatch: ids => request('/batch/reorder', { method: 'POST', body: { ids } }),
    clearBatch: () => request('/batch/clear', { method: 'POST' }),
    runBatch: () => request('/batch/run', { method: 'POST' }),
    getRun: id => request(`/runs/${encodeURIComponent(id)}`),
    cancelRun: id => request(`/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
    retryFailed: id => request(`/runs/${encodeURIComponent(id)}/retry-failed`, { method: 'POST' }),
    getLogs: (after, limit = 300) => request(`/logs?after=${encodeURIComponent(after)}&limit=${encodeURIComponent(limit)}`),
    listWorkdocs: () => request('/workdocs'),
    createWorkdoc: body => request('/workdocs', { method: 'POST', body }),
    deleteWorkdoc: id => request(`/workdocs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    getWorkdoc: (id, revision) =>
      request(`/workdocs/${encodeURIComponent(id)}${revision ? `?revision=${encodeURIComponent(revision)}` : ''}`),
    saveWorkdoc: (id, body) => request(`/workdocs/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    transformWorkdoc: (id, body) => request(`/workdocs/${encodeURIComponent(id)}/transform`, { method: 'POST', body }),
    applyWorkdoc: (id, body) => request(`/workdocs/${encodeURIComponent(id)}/apply`, { method: 'POST', body }),
    getQuickJob: id => request(`/quick/${encodeURIComponent(id)}`),
    cancelQuickJob: id => request(`/quick/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
  }
}
