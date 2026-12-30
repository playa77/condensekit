import { useEffect, useMemo, useRef, useState } from 'react'

import { createApi } from '../api.js'
import {
  PROVIDER_IDS,
  buildSettingsPayload,
  draftFromSettings,
  errorMessage
} from '../helpers.js'
import { useFocusTrap } from '../focus.js'

export function SettingsPanel({ api, initialSettings, onSaved, onClose, idPrefix, headingId, dialog = false }) {
  const [draft, setDraft] = useState(() => draftFromSettings(initialSettings))
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const generated = useRef(false)
  const trapRef = useFocusTrap(dialog, onClose)

  useEffect(() => {
    if (!initialSettings) return
    if (!generated.current) {
      generated.current = true
      setDraft(draftFromSettings(initialSettings))
    }
  }, [initialSettings])

  const updateProvider = (id, patch) => {
    setDraft(prev => ({
      ...prev,
      providers: {
        ...prev.providers,
        [id]: { ...prev.providers[id], ...patch }
      }
    }))
  }

  async function save() {
    if (saving) return
    setError('')
    setStatus('')
    setSaving(true)
    try {
      const payload = buildSettingsPayload(draft)
      const saved = await api.saveSettings(payload)
      setDraft(draftFromSettings(saved))
      setStatus('Settings saved.')
      if (onSaved) onSaved(saved)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const body = (
    <>
      <div className="ck-section-head">
        <h2 id={headingId} className="ck-section-title">
          Settings
        </h2>
        {onClose ? (
          <button type="button" className="ck-btn" data-size="small" onClick={onClose}>
            Close
          </button>
        ) : null}
      </div>
      {error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {error}
        </div>
      ) : null}
      {status ? (
        <div className="ck-alert" role="status" data-kind="ok">
          {status}
        </div>
      ) : null}
      <p className="ck-muted">
        Settings are stored in Hermes plugin settings. Provider and Exa keys are write-only and stored in
        the active Hermes profile's secret storage.
      </p>
      <div className="ck-settings-grid">
        <div className="ck-field ck-settings-wide">
          <label htmlFor={`${idPrefix}-active-provider`}>Active provider</label>
          <select
            id={`${idPrefix}-active-provider`}
            className="ck-input"
            value={draft.active_provider}
            onChange={event => setDraft(prev => ({ ...prev, active_provider: event.target.value }))}
          >
            {PROVIDER_IDS.map(id => (
              <option key={id} value={id}>
                {draft.providers[id]?.label || id} ({id})
              </option>
            ))}
          </select>
        </div>

        {PROVIDER_IDS.map(id => {
          const profile = draft.providers[id]
          const active = draft.active_provider === id
          const keyStatusId = `${idPrefix}-${id}-key-status`
          return (
            <fieldset key={id} className="ck-provider-card">
              <legend>
                {profile.label || id} {active ? '· active' : '· inactive'}
              </legend>
              <div className="ck-field">
                <label htmlFor={`${idPrefix}-${id}-label`}>Label</label>
                <input
                  id={`${idPrefix}-${id}-label`}
                  className="ck-input"
                  type="text"
                  value={profile.label}
                  onChange={event => updateProvider(id, { label: event.target.value })}
                />
              </div>
              <div className="ck-field">
                <label htmlFor={`${idPrefix}-${id}-base-url`}>Base URL</label>
                <input
                  id={`${idPrefix}-${id}-base-url`}
                  className="ck-input ck-mono"
                  type="text"
                  value={profile.base_url}
                  onChange={event => updateProvider(id, { base_url: event.target.value })}
                  spellCheck={false}
                />
              </div>
              <div className="ck-field">
                <label htmlFor={`${idPrefix}-${id}-model`}>Model ID</label>
                <input
                  id={`${idPrefix}-${id}-model`}
                  className="ck-input ck-mono"
                  type="text"
                  value={profile.model_id}
                  onChange={event => updateProvider(id, { model_id: event.target.value })}
                  spellCheck={false}
                />
                <span className="ck-field-hint">
                  {id === 'openrouter' ? 'Vendor-prefixed with a slash, e.g. vendor/model.' : 'Bare model identifier without a slash.'}
                </span>
              </div>
              <div className="ck-field">
                <label htmlFor={`${idPrefix}-${id}-key`}>API key (write-only)</label>
                <input
                  id={`${idPrefix}-${id}-key`}
                  className="ck-input ck-mono"
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  value={profile.api_key}
                  placeholder={profile.api_key_present ? profile.api_key_masked || 'Stored key' : 'No key stored'}
                  onChange={event =>
                    updateProvider(id, {
                      api_key: event.target.value,
                      clear_api_key: event.target.value ? false : profile.clear_api_key
                    })
                  }
                  aria-describedby={keyStatusId}
                />
                <span id={keyStatusId} className="ck-field-hint">
                  {profile.clear_api_key
                    ? 'Stored key will be cleared on save.'
                    : profile.api_key_present
                      ? `Stored: ${profile.api_key_masked || 'present'}`
                      : 'No key stored for this provider.'}
                </span>
              </div>
              <div className="ck-row ck-row-wrap">
                <label className="ck-check-row">
                  <input
                    type="checkbox"
                    checked={profile.clear_api_key}
                    disabled={!profile.api_key_present}
                    onChange={event =>
                      updateProvider(id, {
                        clear_api_key: event.target.checked,
                        api_key: event.target.checked ? '' : profile.api_key
                      })
                    }
                  />
                  Clear stored key
                </label>
              </div>
            </fieldset>
          )
        })}

        <div className="ck-field">
          <label htmlFor={`${idPrefix}-context`}>Context window (tokens)</label>
          <input
            id={`${idPrefix}-context`}
            className="ck-input"
            type="number"
            min="4096"
            max="1000000"
            step="1"
            value={draft.context_window_tokens}
            onChange={event => setDraft(prev => ({ ...prev, context_window_tokens: event.target.value }))}
          />
        </div>
        <div className="ck-field">
          <label htmlFor={`${idPrefix}-tolerance`}>Ratio tolerance (%)</label>
          <input
            id={`${idPrefix}-tolerance`}
            className="ck-input"
            type="number"
            min="5"
            max="50"
            step="1"
            value={draft.ratio_tolerance_pct}
            onChange={event => setDraft(prev => ({ ...prev, ratio_tolerance_pct: event.target.value }))}
          />
        </div>
        <div className="ck-field">
          <label htmlFor={`${idPrefix}-retries`}>Max ratio retries</label>
          <input
            id={`${idPrefix}-retries`}
            className="ck-input"
            type="number"
            min="0"
            max="5"
            step="1"
            value={draft.max_ratio_retries}
            onChange={event => setDraft(prev => ({ ...prev, max_ratio_retries: event.target.value }))}
          />
        </div>
        <div className="ck-field">
          <label htmlFor={`${idPrefix}-timeout`}>Request timeout (seconds)</label>
          <input
            id={`${idPrefix}-timeout`}
            className="ck-input"
            type="number"
            min="10"
            max="600"
            step="1"
            value={draft.request_timeout_sec}
            onChange={event => setDraft(prev => ({ ...prev, request_timeout_sec: event.target.value }))}
          />
        </div>
        <div className="ck-field ck-settings-wide">
          <label htmlFor={`${idPrefix}-hermes`}>Hermes command</label>
          <input
            id={`${idPrefix}-hermes`}
            className="ck-input ck-mono"
            type="text"
            value={draft.hermes_command}
            onChange={event => setDraft(prev => ({ ...prev, hermes_command: event.target.value }))}
            spellCheck={false}
          />
          <span className="ck-field-hint">Used for analysis and research under your normal Hermes approval policy.</span>
        </div>
        <div className="ck-subcard ck-settings-wide">
          <div className="ck-field">
            <label htmlFor={`${idPrefix}-exa-key`}>Exa API key (write-only, optional)</label>
            <input
              id={`${idPrefix}-exa-key`}
              className="ck-input ck-mono"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={draft.exa_api_key}
              placeholder={draft.exa_api_key_present ? draft.exa_api_key_masked || 'Stored key' : 'No Exa key stored'}
              onChange={event =>
                setDraft(prev => ({
                  ...prev,
                  exa_api_key: event.target.value,
                  clear_exa_api_key: event.target.value ? false : prev.clear_exa_api_key
                }))
              }
              aria-describedby={`${idPrefix}-exa-key-status`}
            />
            <span id={`${idPrefix}-exa-key-status`} className="ck-field-hint">
              {draft.clear_exa_api_key
                ? 'Stored Exa key will be cleared on save.'
                : draft.exa_api_key_present
                  ? `Stored: ${draft.exa_api_key_masked || 'present'}`
                  : 'No Exa key stored. Direct fetching is used instead.'}
            </span>
          </div>
          <div className="ck-row ck-row-wrap">
            <label className="ck-check-row">
              <input
                type="checkbox"
                checked={draft.clear_exa_api_key}
                disabled={!draft.exa_api_key_present}
                onChange={event =>
                  setDraft(prev => ({
                    ...prev,
                    clear_exa_api_key: event.target.checked,
                    exa_api_key: event.target.checked ? '' : prev.exa_api_key
                  }))
                }
              />
              Clear stored Exa key
            </label>
          </div>
        </div>
      </div>
      <div className="ck-row ck-row-wrap">
        <button type="button" className="ck-btn" data-variant="primary" onClick={() => void save()} disabled={saving}>
          {saving ? 'Saving…' : 'Save settings'}
        </button>
        {onClose ? (
          <button type="button" className="ck-btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
        ) : null}
      </div>
    </>
  )

  if (!dialog) return body
  return (
    <div
      className="ck-modal-backdrop"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <div
        ref={trapRef}
        className="ck-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
      >
        {body}
      </div>
    </div>
  )
}

export function SettingsPage({ ctx }) {
  const api = useMemo(() => createApi(ctx), [ctx])
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError('')
      try {
        const data = await api.getSettings()
        if (!cancelled) setSettings(data)
      } catch (err) {
        if (!cancelled) setError(errorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [api])

  return (
    <div className="ck-root ck-settings-page">
      {loading ? (
        <div className="ck-status-line" role="status" aria-live="polite">
          Loading settings…
        </div>
      ) : null}
      {error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {error}
        </div>
      ) : null}
      {settings ? (
        <section className="ck-section" aria-labelledby="ck-settings-page-title">
          <SettingsPanel
            api={api}
            initialSettings={settings}
            onSaved={saved => setSettings(saved)}
            idPrefix="ck-settings-page"
            headingId="ck-settings-page-title"
          />
        </section>
      ) : null}
    </div>
  )
}
