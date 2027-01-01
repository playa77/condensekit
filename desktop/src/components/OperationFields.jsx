import { LANGUAGES, TARGET_RATIOS, parseWordTarget } from '../helpers.js'
import { SelectableTextarea } from '../selection.jsx'

export function OperationFields({ draft, onChange, idPrefix }) {
  const operation = draft.operation
  const parsedWord = parseWordTarget(draft.wordTarget)

  function toggleRatio(value) {
    const ratios = Array.isArray(draft.ratios) ? draft.ratios : []
    const next = ratios.includes(value) ? ratios.filter(item => item !== value) : [...ratios, value]
    onChange({ ratios: next })
  }

  return (
    <div className="ck-stack">
      {operation === 'summarize' ? (
        <div className="ck-subcard">
          <span className="ck-label">Length targets</span>
          <div className="ck-target-row">
            {TARGET_RATIOS.map(item => (
              <label key={item.value} className="ck-check-row">
                <input
                  type="checkbox"
                  checked={(draft.ratios || []).includes(item.value)}
                  onChange={() => toggleRatio(item.value)}
                />
                {item.label}
              </label>
            ))}
          </div>
          <div className="ck-field">
            <label htmlFor={`${idPrefix}-word-target`}>Word target (0 = off, or 20–10000)</label>
            <input
              id={`${idPrefix}-word-target`}
              className="ck-input"
              type="number"
              min="0"
              max="10000"
              step="1"
              value={draft.wordTarget ?? ''}
              onChange={event => onChange({ wordTarget: event.target.value })}
              placeholder="0"
            />
            {parsedWord.error ? <span className="ck-field-hint" data-tone="error">{parsedWord.error}</span> : null}
          </div>
          <label className="ck-check-row">
            <input
              type="checkbox"
              checked={Boolean(draft.analyze)}
              onChange={event => onChange({ analyze: event.target.checked })}
            />
            Intelligence analysis
          </label>
        </div>
      ) : null}

      {operation === 'translate' ? (
        <div className="ck-field">
          <label htmlFor={`${idPrefix}-translate-language`}>Translate to</label>
          <select
            id={`${idPrefix}-translate-language`}
            className="ck-input"
            value={draft.language || 'auto'}
            onChange={event => onChange({ language: event.target.value })}
          >
            {LANGUAGES.map(item => (
              <option key={item.value} value={item.value}>
                {item.value === 'auto' ? 'Auto-detect' : item.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {operation === 'research' ? (
        <div className="ck-field">
          <label htmlFor={`${idPrefix}-research-instructions`}>Research instructions *</label>
          <SelectableTextarea
            id={`${idPrefix}-research-instructions`}
            className="ck-input ck-textarea"
            value={draft.instructions || ''}
            onChange={event => onChange({ instructions: event.target.value })}
            placeholder="What should the deep research investigate?"
            rows={3}
          />
          <span className="ck-field-hint">Deep research requires instructions and an output folder.</span>
        </div>
      ) : null}

      {operation === 'proofread' ? (
        <p className="ck-muted">Corrects spelling, grammar and punctuation in the text's own language(s).</p>
      ) : null}
      {operation === 'analyze' ? (
        <p className="ck-muted">Runs the intelligence-analysis skill via Hermes on each source.</p>
      ) : null}
      {operation === 'suggest' ? (
        <p className="ck-muted">Suggests 3–5 numbered research questions without starting research.</p>
      ) : null}
    </div>
  )
}
