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
    runBatch: body => request('/batch/run', { method: 'POST', body: body || {} }),
    getRun: id => request(`/runs/${encodeURIComponent(id)}`),
    cancelRun: id => request(`/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
    retryFailed: id => request(`/runs/${encodeURIComponent(id)}/retry-failed`, { method: 'POST' }),
    getLogs: (after, limit = 300) => request(`/logs?after=${encodeURIComponent(after)}&limit=${encodeURIComponent(limit)}`),
    startTextTransform: (text, action) => request('/text/transform', { method: 'POST', body: { text, action } }),
    getTextTransform: id => request(`/text/transform/${encodeURIComponent(id)}`),
    cancelTextTransform: id => request(`/text/transform/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
  }
}
