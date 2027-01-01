import { host, useValue } from '@hermes/plugin-sdk'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { createApi } from './api.js'
import { ActivityDrawer } from './components/ActivityDrawer.jsx'
import { ClearQueueDialog } from './components/ClearQueueDialog.jsx'
import { SettingsPanel } from './components/SettingsPanel.jsx'
import { SourcePickerDialog, WebSourceDialog } from './components/SourcePickerDialog.jsx'
import { TaskInspector } from './components/TaskInspector.jsx'
import { TaskList } from './components/TaskList.jsx'
import { TextToolsView } from './components/TextToolsView.jsx'
import { ReadOnlySelectionHighlight } from './selection.jsx'
import {
  activityBadgeLabel,
  buildBulkDestinationPatches,
  errorMessage,
  mergeLogEntries,
  nextTabId,
  queueClearConfirmation,
  runProgress
} from './helpers.js'

const VIEW_TABS = ['workbench', 'text']

export function Workbench({ ctx }) {
  const viewport = useValue(host.state.viewport)
  const api = useMemo(() => createApi(ctx), [ctx])
  const [boot, setBoot] = useState(null)
  const [logs, setLogs] = useState([])
  const [connError, setConnError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionStatus, setActionStatus] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [runBusy, setRunBusy] = useState(false)
  const [clearBusy, setClearBusy] = useState(false)
  const [clearPrompt, setClearPrompt] = useState(null)
  const [textWork, setTextWork] = useState({ active: false, label: '' })
  const [resetArmed, setResetArmed] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [activeDialog, setActiveDialog] = useState('')
  const [activityOpen, setActivityOpen] = useState(false)
  const [view, setView] = useState('workbench')

  const aliveRef = useRef(false)
  const rootRef = useRef(null)
  const pollBusyRef = useRef(false)
  const logsBusyRef = useRef(false)
  const logCursorRef = useRef(0)
  const logLinesRef = useRef([])
  const lastLogSeqRef = useRef(-1)

  const handleTextWorkChange = useCallback(next => {
    const active = Boolean(next?.active)
    const label = active ? String(next?.label || 'Text tools') : ''
    setTextWork(prev => (prev.active === active && prev.label === label ? prev : { active, label }))
  }, [])

  const fetchLogs = useCallback(async () => {
    if (logsBusyRef.current) return
    logsBusyRef.current = true
    try {
      const result = await api.getLogs(logCursorRef.current, 300)
      if (!aliveRef.current) return
      const lines = Array.isArray(result?.lines) ? result.lines : []
      const merged = mergeLogEntries(logLinesRef.current, lines, logCursorRef.current, 500)
      const cursorBefore = logCursorRef.current
      logLinesRef.current = merged.lines
      logCursorRef.current = merged.cursor
      if (merged.added === 0 && typeof result?.next === 'number' && result.next > logCursorRef.current) {
        logCursorRef.current = result.next
      }
      if (merged.added > 0 || merged.cursor !== cursorBefore) {
        setLogs(merged.lines)
      }
    } catch {
      // The log endpoint is supplementary; the next poll retries.
    } finally {
      logsBusyRef.current = false
    }
  }, [api])

  const refreshBootstrap = useCallback(async () => {
    if (pollBusyRef.current) return
    pollBusyRef.current = true
    try {
      const data = await api.bootstrap()
      if (!aliveRef.current) return
      setBoot(data)
      setConnError('')
      let needLogs = false
      if (typeof data.log_seq === 'number') {
        if (data.log_seq < logCursorRef.current) {
          logCursorRef.current = 0
          logLinesRef.current = []
          setLogs([])
          needLogs = true
        }
        if (data.log_seq !== lastLogSeqRef.current) needLogs = true
        lastLogSeqRef.current = data.log_seq
        if (logCursorRef.current < data.log_seq) needLogs = true
      }
      if (needLogs) await fetchLogs()
    } catch (err) {
      if (aliveRef.current) setConnError(errorMessage(err))
    } finally {
      pollBusyRef.current = false
    }
  }, [api, fetchLogs])

  useEffect(() => {
    aliveRef.current = true
    void refreshBootstrap()
    return () => {
      aliveRef.current = false
    }
  }, [refreshBootstrap])

  useEffect(() => {
    const handler = () => {
      void refreshBootstrap()
    }
    if (typeof ctx.onEvent === 'function') {
      return ctx.onEvent('plugin.condensekit.batch.changed', handler)
    }
    if (host && typeof host.onEvent === 'function') {
      return host.onEvent('plugin.condensekit.batch.changed', handler)
    }
    return undefined
  }, [ctx, refreshBootstrap])

  const activeRun = boot?.active_run || null
  const lastRun = boot?.last_run || null
  const latestRun = activeRun || lastRun
  const runRunning = Boolean(activeRun && activeRun.status === 'running')
  const fastPolling = runRunning || textWork.active
  const pollMs = fastPolling ? 1500 : 4000

  useEffect(() => {
    const dispose = ctx.setInterval(() => {
      void refreshBootstrap()
    }, pollMs)
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  }, [ctx, pollMs, refreshBootstrap])

  const entries = useMemo(() => boot?.batch?.entries || [], [boot?.batch?.entries])

  useEffect(() => {
    const ids = new Set(entries.map(entry => entry.id))
    setSelectedIds(prev => {
      const next = new Set([...prev].filter(id => ids.has(id)))
      return next.size === prev.size ? prev : next
    })
    if (!entries.length) setClearPrompt(null)
  }, [entries])

  const persistSetting = useCallback(
    patch => {
      void api
        .saveSettings(patch)
        .then(saved => {
          if (!saved || typeof saved !== 'object') return
          setBoot(prev => (prev ? { ...prev, settings: saved } : prev))
        })
        .catch(() => {
          // Selection persistence is best-effort; a later Settings save will not reset it.
        })
    },
    [api]
  )

  async function requestFolder() {
    setActionError('')
    let result
    try {
      result = await ctx.files.requestFolder()
    } catch (err) {
      const message = errorMessage(err) || 'Could not choose folder'
      setActionError(message)
      throw new Error(message)
    }
    if (!result || !result.ok) {
      const message = result?.message || result?.error || 'Could not choose folder'
      setActionError(message)
      throw new Error(message)
    }
    if (!result.folder) return null
    persistSetting({ last_folder: result.folder.path })
    return result.folder
  }

  function updateBatch(batch) {
    if (!batch) return
    setBoot(prev => (prev ? { ...prev, batch } : prev))
  }

  function selectAll() {
    setSelectedIds(prev => {
      const allSelected = entries.length > 0 && entries.every(entry => prev.has(entry.id))
      return allSelected ? new Set() : new Set(entries.map(entry => entry.id))
    })
  }

  function toggleSelect(id) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectTask(id) {
    setSelectedIds(new Set([id]))
  }

  async function addTask(entry, { select = true } = {}) {
    setActionError('')
    setActionStatus('')
    const result = await api.addEntry(entry)
    if (result?.batch) updateBatch(result.batch)
    const added = result?.added?.[0]
    if (select && added) setSelectedIds(new Set([added.id]))
    return added
  }

  async function addTaskFromDialog(entry) {
    await addTask(entry)
    setView('workbench')
    setActionStatus(`Added task with ${entry.sources.length} source${entry.sources.length === 1 ? '' : 's'}.`)
  }

  async function applyEntryPatch(entryId, patch) {
    const result = await api.updateEntry(entryId, patch)
    if (result?.batch) updateBatch(result.batch)
    setActionStatus('Task changes saved.')
    return result?.entry || null
  }

  async function removeEntry(entryId) {
    setActionError('')
    try {
      const result = await api.deleteEntry(entryId)
      if (result?.batch) updateBatch(result.batch)
      setSelectedIds(prev => {
        if (!prev.has(entryId)) return prev
        const next = new Set(prev)
        next.delete(entryId)
        return next
      })
      setActionStatus('Task removed.')
    } catch (err) {
      setActionError(errorMessage(err))
    }
  }

  async function removeSelected() {
    const ids = [...selectedIds]
    if (!ids.length) return
    setActionError('')
    try {
      let lastBatch = null
      for (const id of ids) {
        const result = await api.deleteEntry(id)
        if (result?.batch) lastBatch = result.batch
      }
      if (lastBatch) updateBatch(lastBatch)
      setSelectedIds(new Set())
      setActionStatus(`${ids.length} task${ids.length === 1 ? '' : 's'} removed.`)
    } catch (err) {
      setActionError(errorMessage(err))
      void refreshBootstrap()
    }
  }

  async function moveEntry(entryId, direction) {
    const index = entries.findIndex(entry => entry.id === entryId)
    const target = direction === 'up' ? index - 1 : index + 1
    if (index < 0 || target < 0 || target >= entries.length) return
    const ids = entries.map(entry => entry.id)
    const [moving] = ids.splice(index, 1)
    ids.splice(target, 0, moving)
    await reorderIds(ids)
  }

  async function reorderIds(ids) {
    setActionError('')
    try {
      const result = await api.reorderBatch(ids)
      if (result?.batch) updateBatch(result.batch)
    } catch (err) {
      setActionError(errorMessage(err))
    }
  }

  async function reorderByDrop(sourceId, targetId) {
    const ids = entries.map(entry => entry.id)
    const sourceIndex = ids.indexOf(sourceId)
    const targetIndex = ids.indexOf(targetId)
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return
    const [moving] = ids.splice(sourceIndex, 1)
    ids.splice(targetIndex, 0, moving)
    await reorderIds(ids)
  }

  async function applyBulkOperation(patches) {
    setActionError('')
    try {
      let lastBatch = null
      for (const item of patches) {
        const result = await api.updateEntry(item.id, item.patch)
        if (result?.batch) lastBatch = result.batch
      }
      if (lastBatch) updateBatch(lastBatch)
      setActionStatus(`Updated ${patches.length} task${patches.length === 1 ? '' : 's'}.`)
    } catch (err) {
      setActionError(errorMessage(err))
      throw err
    }
  }

  async function bulkSetDestination(destinationPath) {
    setActionError('')
    try {
      const selected = entries.filter(item => selectedIds.has(item.id))
      const patches = buildBulkDestinationPatches(selected, destinationPath)
      let lastBatch = null
      for (const item of patches) {
        const result = await api.updateEntry(item.id, item.patch)
        if (result?.batch) lastBatch = result.batch
      }
      if (lastBatch) updateBatch(lastBatch)
      setActionStatus(`Output folder set for ${patches.length} task${patches.length === 1 ? '' : 's'}.`)
    } catch (err) {
      setActionError(errorMessage(err))
      throw err
    }
  }

  async function bulkSetDestinationPrompt() {
    try {
      const folder = await requestFolder()
      if (!folder) return
      await bulkSetDestination(folder.path)
    } catch {
      // Error is shown in the main alert.
    }
  }

  async function changeParallelLlm(checked) {
    const value = Boolean(checked)
    setActionError('')
    setBoot(prev =>
      prev && prev.settings
        ? { ...prev, settings: { ...prev.settings, parallel_llm: value } }
        : prev
    )
    try {
      const saved = await api.saveSettings({ parallel_llm: value })
      if (saved && typeof saved === 'object') {
        setBoot(prev => (prev ? { ...prev, settings: saved } : prev))
      }
    } catch (err) {
      setBoot(prev =>
        prev && prev.settings
          ? { ...prev, settings: { ...prev.settings, parallel_llm: !value } }
          : prev
      )
      setActionError(errorMessage(err))
    }
  }

  async function performClearQueue() {
    if (clearBusy) return
    setClearBusy(true)
    setActionError('')
    setActionStatus('')
    try {
      const result = await api.clearBatch()
      if (result?.batch) updateBatch(result.batch)
      setSelectedIds(new Set())
      setActionStatus('Queue cleared.')
    } catch (err) {
      setActionError(errorMessage(err))
      void refreshBootstrap()
    } finally {
      setClearBusy(false)
      setClearPrompt(null)
    }
  }

  function requestClearQueue() {
    if (!entries.length || clearBusy) return
    const summary = queueClearConfirmation(entries, latestRun)
    setActionError('')
    if (summary.needsConfirmation) {
      setClearPrompt(summary)
      return
    }
    void performClearQueue()
  }

  async function runBatch() {
    const ids = [...selectedIds]
    if (runBusy || !ids.length) return
    setRunBusy(true)
    setActionError('')
    setActionStatus('')
    try {
      const result = await api.runBatch({
        parallel_llm: Boolean(boot?.settings?.parallel_llm),
        entry_ids: ids
      })
      if (result?.run) setBoot(prev => (prev ? { ...prev, active_run: result.run } : prev))
      setActionStatus('Run started.')
      void refreshBootstrap()
    } catch (err) {
      setActionError(errorMessage(err))
    } finally {
      setRunBusy(false)
    }
  }

  async function cancelRun(runId) {
    const id = runId || boot?.active_run?.id
    if (!id || runBusy) return
    setRunBusy(true)
    setActionError('')
    try {
      const result = await api.cancelRun(id)
      if (result?.run) setBoot(prev => (prev ? { ...prev, active_run: result.run } : prev))
      setActionStatus('Cancellation requested.')
      void refreshBootstrap()
    } catch (err) {
      setActionError(errorMessage(err))
    } finally {
      setRunBusy(false)
    }
  }

  async function retryFailed(runId) {
    if (!runId || runBusy) return
    setRunBusy(true)
    setActionError('')
    try {
      const retried = await api.retryFailed(runId)
      if (retried?.batch) updateBatch(retried.batch)
      const result = await api.runBatch({ parallel_llm: Boolean(boot?.settings?.parallel_llm) })
      if (result?.run) setBoot(prev => (prev ? { ...prev, active_run: result.run } : prev))
      setActionStatus('Failed items re-queued and run started.')
      void refreshBootstrap()
    } catch (err) {
      setActionError(errorMessage(err))
      void refreshBootstrap()
    } finally {
      setRunBusy(false)
    }
  }

  async function revealPath(path) {
    try {
      const ok = await ctx.os.revealPath(path)
      if (!ok) setActionError(`Could not show ${path} in folder.`)
    } catch (err) {
      setActionError(errorMessage(err))
    }
  }

  function clearLogs() {
    logLinesRef.current = []
    setLogs([])
  }

  async function resetCorruptConfiguration() {
    setResetArmed(false)
    setActionError('')
    try {
      const saved = await api.resetSettings()
      setBoot(prev => (prev ? { ...prev, settings: saved, config_error: '' } : prev))
      setActionStatus('Configuration reset to defaults. Enter provider keys in Settings.')
      void refreshBootstrap()
    } catch (err) {
      setActionError(errorMessage(err))
    }
  }

  function handleViewTabKey(event, current) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = nextTabId(current, VIEW_TABS, event.key)
    setView(next)
    const el = document.getElementById(`ck-view-tab-${next}`)
    if (el) el.focus()
  }

  const settings = boot?.settings || null
  const providers = settings?.providers || {}
  const activeProviderId = settings?.active_provider || 'openrouter'
  const activeProfile = providers[activeProviderId] || {}
  const activeLabel = activeProfile.label || activeProviderId
  const hostModel = settings?.host_model || null
  const hostModelAvailable = Boolean(hostModel?.available)
  const keyReady = Boolean(activeProfile.api_key_present || hostModelAvailable)
  const progress = runProgress(activeRun)
  const badge = activityBadgeLabel(activeRun, lastRun, textWork.active ? [{ status: 'running' }] : [])
  let stateText = 'Connecting…'
  let stateTone = 'warn'
  if (connError) {
    stateText = 'Connection error'
    stateTone = 'error'
  } else if (!boot) {
    stateText = 'Connecting…'
  } else if (boot.config_error || settings?.config_error) {
    stateText = 'Configuration error'
    stateTone = 'error'
  } else if (runRunning) {
    stateText = `Working · ${progress.processed} of ${progress.total}`
    stateTone = 'accent'
  } else if (textWork.active) {
    stateText = `Working · ${textWork.label || 'Text tools'}`
    stateTone = 'accent'
  } else if (!keyReady) {
    stateText = 'Provider key missing'
    stateTone = 'warn'
  } else {
    stateText = 'Ready'
    stateTone = 'ok'
  }
  const selectedEntries = entries.filter(entry => selectedIds.has(entry.id))
  const singleEntry = selectedEntries.length === 1 ? selectedEntries[0] : null
  const inspectorKey = selectedEntries.map(entry => entry.id).join('|') || 'empty'
  const narrow = Boolean(viewport && (viewport.narrow || (typeof viewport.width === 'number' && viewport.width < 760)))

  return (
    <div ref={rootRef} className="ck-root" data-narrow={narrow ? 'true' : 'false'}>
      <header className="ck-header">
        <div className="ck-title-wrap">
          <div className="ck-title-row">
            <h1 className="ck-title">Condense</h1>
            <span className="ck-chip" data-tone={stateTone}>{stateText}</span>
          </div>
          <div className="ck-view-tabs" role="tablist" aria-label="Condense views">
            <button
              id="ck-view-tab-workbench"
              type="button"
              role="tab"
              aria-selected={view === 'workbench' ? 'true' : 'false'}
              aria-controls="ck-view-panel-workbench"
              tabIndex={view === 'workbench' ? 0 : -1}
              className="ck-tab"
              data-active={view === 'workbench' ? 'true' : 'false'}
              onClick={() => setView('workbench')}
              onKeyDown={event => handleViewTabKey(event, 'workbench')}
            >
              Workbench
            </button>
            <button
              id="ck-view-tab-text"
              type="button"
              role="tab"
              aria-selected={view === 'text' ? 'true' : 'false'}
              aria-controls="ck-view-panel-text"
              tabIndex={view === 'text' ? 0 : -1}
              className="ck-tab"
              data-active={view === 'text' ? 'true' : 'false'}
              onClick={() => setView('text')}
              onKeyDown={event => handleViewTabKey(event, 'text')}
            >
              Text tools
            </button>
          </div>
        </div>
        <div className="ck-toolbar">
          <button
            type="button"
            className="ck-btn"
            onClick={() => setActivityOpen(true)}
            aria-label={badge ? `Open activity, ${badge}` : 'Open activity'}
          >
            Activity
            {badge ? <span className="ck-badge">{badge}</span> : null}
          </button>
          <button type="button" className="ck-btn" onClick={() => setSettingsOpen(true)} disabled={!settings}>
            Settings
          </button>
        </div>
      </header>

      <div className="ck-status-line" role="status" aria-live="polite">
        {actionStatus}
      </div>
      {connError ? (
        <div className="ck-alert" role="alert" data-kind="error">
          Connection error: {connError}
        </div>
      ) : null}
      {actionError ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {actionError}
        </div>
      ) : null}
      {boot?.config_error || settings?.config_error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          <strong>Configuration could not be read.</strong>{' '}
          {boot?.config_error || settings?.config_error} The stored configuration has not been overwritten.
          {!resetArmed ? (
            <button type="button" className="ck-btn" data-size="small" onClick={() => setResetArmed(true)}>
              Reset to defaults…
            </button>
          ) : (
            <>
              {' '}Reset discards the unreadable configuration and all stored keys.{' '}
              <button type="button" className="ck-btn" data-variant="danger" data-size="small" onClick={() => void resetCorruptConfiguration()}>
                Confirm reset
              </button>
              <button type="button" className="ck-btn" data-size="small" onClick={() => setResetArmed(false)}>
                Cancel
              </button>
            </>
          )}
        </div>
      ) : boot && !keyReady ? (
        <div className="ck-alert" data-kind="warn" role="status">
          No API key is stored for {activeLabel} and no Hermes model provider is available.{' '}
          <button type="button" className="ck-btn" data-size="small" onClick={() => setSettingsOpen(true)}>Open settings</button>
        </div>
      ) : null}

      {!boot ? (
        <div className="ck-empty">{connError ? 'Could not load the CondenseKit backend.' : 'Loading CondenseKit…'}</div>
      ) : (
        <>
          <div
            id="ck-view-panel-workbench"
            className={`ck-view-panel${view === 'workbench' ? '' : ' ck-hidden'}`}
            role="tabpanel"
            aria-labelledby="ck-view-tab-workbench"
            hidden={view !== 'workbench'}
          >
            <div className="ck-add-toolbar" role="toolbar" aria-label="Add to tasks">
              <button type="button" className="ck-btn" onClick={() => setActiveDialog('files')}>Add files…</button>
              <button type="button" className="ck-btn" onClick={() => setActiveDialog('folder')}>Add folder…</button>
              <button type="button" className="ck-btn" onClick={() => setActiveDialog('web')}>Add web page…</button>
              <button type="button" className="ck-btn" onClick={() => setActiveDialog('youtube')}>Add YouTube…</button>
            </div>
            <div className="ck-workbench-grid">
              <TaskList
                entries={entries}
                selectedIds={selectedIds}
                activeRun={activeRun}
                lastRun={lastRun}
                runRunning={runRunning}
                runBusy={runBusy}
                clearOpen={Boolean(clearPrompt)}
                clearBusy={clearBusy}
                parallelLlm={Boolean(settings?.parallel_llm)}
                onParallelLlmChange={checked => void changeParallelLlm(checked)}
                onToggleSelect={toggleSelect}
                onSelectAll={selectAll}
                onSelectTask={selectTask}
                onMove={(id, direction) => void moveEntry(id, direction)}
                onReorder={(sourceId, targetId) => void reorderByDrop(sourceId, targetId)}
                onRemove={id => void removeEntry(id)}
                onRemoveSelected={() => void removeSelected()}
                onBulkDestination={() => void bulkSetDestinationPrompt()}
                onClearQueue={requestClearQueue}
                onRun={() => void runBatch()}
                onCancelRun={() => void cancelRun()}
                onRetryFailed={id => void retryFailed(id)}
                onRevealPath={path => void revealPath(path)}
                onOpenActivity={() => setActivityOpen(true)}
              />
              <TaskInspector
                key={inspectorKey}
                selectedEntries={selectedEntries}
                entry={singleEntry}
                onApply={applyEntryPatch}
                onRemove={id => void removeEntry(id)}
                onRemoveSelected={() => void removeSelected()}
                onBulkOperation={applyBulkOperation}
                onBulkDestination={bulkSetDestination}
                onPickFolder={requestFolder}
              />
            </div>
          </div>
          <div
            id="ck-view-panel-text"
            className={`ck-view-panel${view === 'text' ? '' : ' ck-hidden'}`}
            role="tabpanel"
            aria-labelledby="ck-view-tab-text"
            hidden={view !== 'text'}
          >
            <TextToolsView ctx={ctx} api={api} onStatusChange={handleTextWorkChange} />
          </div>
        </>
      )}

      {(activeDialog === 'files' || activeDialog === 'folder') ? (
        <SourcePickerDialog
          key={`picker-${activeDialog}`}
          mode={activeDialog}
          ctx={ctx}
          extensions={boot?.extensions}
          lastFolder={settings?.last_folder || ''}
          onClose={() => setActiveDialog('')}
          onAddTask={addTaskFromDialog}
          onRememberFolder={folder => persistSetting({ last_folder: folder.path })}
        />
      ) : null}
      {(activeDialog === 'web' || activeDialog === 'youtube') ? (
        <WebSourceDialog
          key={`web-${activeDialog}`}
          kind={activeDialog}
          settings={settings}
          onClose={() => setActiveDialog('')}
          onAddTask={addTaskFromDialog}
          onPickFolder={requestFolder}
          onPersistSetting={persistSetting}
        />
      ) : null}

      {settingsOpen && settings ? (
        <SettingsPanel
          dialog
          api={api}
          initialSettings={settings}
          idPrefix="ck-settings-dialog"
          headingId="ck-settings-dialog-title"
          onClose={() => setSettingsOpen(false)}
          onSaved={saved => {
            setBoot(prev => (prev ? { ...prev, settings: saved } : prev))
            setSettingsOpen(false)
            setActionError('')
            setActionStatus('Settings saved.')
          }}
        />
      ) : null}

      {clearPrompt ? (
        <ClearQueueDialog
          summary={clearPrompt}
          taskCount={entries.length}
          busy={clearBusy}
          onConfirm={() => void performClearQueue()}
          onClose={() => {
            if (!clearBusy) setClearPrompt(null)
          }}
        />
      ) : null}

      <ActivityDrawer
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
        api={api}
        activeRun={activeRun}
        lastRun={lastRun}
        recentRuns={boot?.recent_runs || []}
        entries={entries}
        logs={logs}
        onClearLogs={clearLogs}
        onCancelRun={id => void cancelRun(id)}
        onRetryFailed={id => void retryFailed(id)}
        onRevealPath={path => void revealPath(path)}
        runBusy={runBusy}
      />
      <ReadOnlySelectionHighlight rootRef={rootRef} />
    </div>
  )
}
