import { LANGUAGES, TARGET_RATIOS, parseWordTarget } from '../helpers.js'
import { Field } from '../ui.jsx'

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
          <Field
            htmlFor={`${idPrefix}-word-target`}
            label="Word target (0 = off, or 20–10000)"
            error={parsedWord.error}
            errorId={`${idPrefix}-word-target-error`}
          >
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
              aria-invalid={parsedWord.error ? 'true' : undefined}
              aria-describedby={parsedWord.error ? `${idPrefix}-word-target-error` : undefined}
            />
          </Field>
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
        <Field htmlFor={`${idPrefix}-translate-language`} label="Translate to">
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
        </Field>
      ) : null}

      {operation === 'research' ? (
        <Field
          htmlFor={`${idPrefix}-research-instructions`}
          label="Research instructions"
          required
          hint="Deep research requires instructions and an output folder."
          hintId={`${idPrefix}-research-instructions-hint`}
        >
          <textarea
            id={`${idPrefix}-research-instructions`}
            className="ck-input ck-textarea"
            value={draft.instructions || ''}
            onChange={event => onChange({ instructions: event.target.value })}
            placeholder="What should the deep research investigate?"
            rows={3}
            required
            aria-required="true"
            aria-describedby={`${idPrefix}-research-instructions-hint`}
          />
        </Field>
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
