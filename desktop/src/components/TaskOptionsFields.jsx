import { OPERATIONS, operationLabel } from '../helpers.js'
import { Button, Field } from '../ui.jsx'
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
      <Field htmlFor={`${idPrefix}-operation`} label="Operation">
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
      </Field>
      <OperationFields draft={draft} onChange={onChange} idPrefix={idPrefix} />
      <Field
        label="Save results in"
        required={destinationRequired}
        hint={destinationHint}
        hintId={`${idPrefix}-destination-hint`}
      >
        <div className="ck-row ck-row-wrap">
          <Button onClick={() => void onChooseDestination()}>
            {destination ? 'Change folder…' : 'Choose folder…'}
          </Button>
          {destination && onClearDestination ? (
            <Button size="small" onClick={onClearDestination}>
              Clear folder
            </Button>
          ) : null}
        </div>
        <span className="ck-mono ck-muted" aria-live="polite">
          {destination || destinationEmptyText}
        </span>
      </Field>
    </div>
  )
}
