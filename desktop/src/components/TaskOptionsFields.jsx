import { OPERATIONS, operationLabel } from '../helpers.js'
import { OperationFields } from './OperationFields.jsx'

export function newTaskDraft() {
  return {
    operation: 'summarize',
    ratios: ['10x'],
    wordTarget: '',
    analyze: false,
    language: 'auto',
    instructions: ''
  }
}

export function TaskOptionsFields({
  idPrefix,
  draft,
  onChange,
  destination,
  onChooseDestination,
  onClearDestination,
  destinationRequired = false,
  destinationHint = '',
  destinationEmptyText = 'No folder chosen yet.'
}) {
  function changeOperation(value) {
    const patch = { operation: value }
    if (
      value === 'summarize' &&
      !(draft.ratios || []).length &&
      !String(draft.wordTarget ?? '').trim() &&
      !draft.analyze
    ) {
      patch.ratios = ['10x']
    }
    onChange(patch)
  }

  return (
    <div className="ck-stack">
      <div className="ck-field">
        <label htmlFor={`${idPrefix}-operation`}>Operation</label>
        <select
          id={`${idPrefix}-operation`}
          className="ck-input"
          value={draft.operation}
          onChange={event => changeOperation(event.target.value)}
        >
          {OPERATIONS.map(op => (
            <option key={op.id} value={op.id}>{operationLabel(op.id)}</option>
          ))}
        </select>
      </div>
      <OperationFields draft={draft} onChange={onChange} idPrefix={idPrefix} />
      <div className="ck-field">
        <span className="ck-label">
          Save results in{destinationRequired ? ' *' : ''}
        </span>
        <div className="ck-row ck-row-wrap">
          <button type="button" className="ck-btn" onClick={() => void onChooseDestination()}>
            {destination ? 'Change folder…' : 'Choose folder…'}
          </button>
          {destination && onClearDestination ? (
            <button type="button" className="ck-btn" data-size="small" onClick={onClearDestination}>
              Clear folder
            </button>
          ) : null}
        </div>
        <span className="ck-mono ck-muted" aria-live="polite">
          {destination || destinationEmptyText}
        </span>
        {destinationHint ? <span className="ck-field-hint">{destinationHint}</span> : null}
      </div>
    </div>
  )
}
