import assert from 'node:assert/strict'
import test from 'node:test'

import {
  FOCUSABLE_SELECTOR,
  ValidationError,
  activityBadgeLabel,
  buildBatchEntry,
  buildBulkDestinationPatches,
  buildBulkOperationPatches,
  buildEntryPatch,
  buildOperationPatch,
  buildSettingsPayload,
  bulkOperationOptions,
  destinationLabel,
  draftFromEntry,
  draftFromSettings,
  errorMessage,
  formatEntryTargets,
  formatLogEntriesForCopy,
  groupRunItemsByTask,
  isEligibleSourceFile,
  joinFolderPath,
  mergeLogEntries,
  nextTabId,
  operationLabel,
  outputLabel,
  parseApiError,
  parseUrlList,
  parseWordTarget,
  parseYouTubeList,
  queueClearConfirmation,
  quickStatusLabel,
  resolvedDestinationLabel,
  runProgress,
  selectionSlices,
  sourceLabel,
  summarizeSources,
  tabTrapTarget,
  taskSourceDetail,
  taskSourceTitle,
  taskStatusFromRun
} from '../../desktop/src/helpers.js'

test('eligible source files exclude generated outputs and non-source extensions', () => {
  assert.equal(isEligibleSourceFile('notes.md', ['.md']), true)
  assert.equal(isEligibleSourceFile('paper.PDF', ['.pdf']), true)
  assert.equal(isEligibleSourceFile('notes.5x.md', ['.md']), false)
  assert.equal(isEligibleSourceFile('notes.150w.md', ['.md']), false)
  assert.equal(isEligibleSourceFile('notes.analysis.md', ['.md']), false)
  assert.equal(isEligibleSourceFile('notes.research.md', ['.md']), false)
  assert.equal(isEligibleSourceFile('notes.en.md', ['.md']), false)
  assert.equal(isEligibleSourceFile('notes.proofread.md', ['.md']), false)
  assert.equal(isEligibleSourceFile('notes.draft.md', ['.md']), false)
  assert.equal(isEligibleSourceFile('2026-12-29-001.md', ['.md']), false)
  assert.equal(isEligibleSourceFile('2026-12-29-001.txt', ['.txt']), false)
  assert.equal(isEligibleSourceFile('data.json', ['.md', '.txt']), false)
})

test('URL and YouTube inputs accept whitespace or newline separated values', () => {
  const urls = parseUrlList('https://example.com/a\nhttp://example.org/b  not-a-url')
  assert.deepEqual(urls.urls, ['https://example.com/a', 'http://example.org/b'])
  assert.deepEqual(urls.invalid, ['not-a-url'])

  const yt = parseYouTubeList('dQw4w9WgXcQ\nhttps://youtu.be/abcdefghijk https://example.com/x')
  assert.deepEqual(yt.refs, ['dQw4w9WgXcQ', 'https://youtu.be/abcdefghijk'])
  assert.deepEqual(yt.invalid, ['https://example.com/x'])
})

test('word target parses 0 and 20..10000', () => {
  assert.deepEqual(parseWordTarget(''), { tag: null, value: 0, error: '' })
  assert.deepEqual(parseWordTarget('0'), { tag: null, value: 0, error: '' })
  assert.equal(parseWordTarget('19').tag, null)
  assert.match(parseWordTarget('19').error, /20 to 10000/)
  assert.equal(parseWordTarget('10001').tag, null)
  assert.equal(parseWordTarget('150w').tag, null)
  assert.deepEqual(parseWordTarget('150'), { tag: '150w', value: 150, error: '' })
  assert.deepEqual(parseWordTarget('10000'), { tag: '10000w', value: 10000, error: '' })
})

test('batch entry supports multiple file sources in one summarize entry', () => {
  const entry = buildBatchEntry({
    sources: [
      { kind: 'file', path: '/tmp/a.md' },
      { kind: 'file', path: '/tmp/b.tex' },
      { kind: 'folder', path: '/tmp/docs' }
    ],
    operation: 'summarize',
    ratios: ['5x', '20x'],
    wordTarget: '150',
    analyze: true,
    language: 'de',
    instructions: 'ignored',
    destination: '/tmp/out'
  })
  assert.equal(entry.operation, 'summarize')
  assert.deepEqual(entry.sources, [
    { kind: 'file', path: '/tmp/a.md' },
    { kind: 'file', path: '/tmp/b.tex' },
    { kind: 'folder', path: '/tmp/docs' }
  ])
  assert.deepEqual(entry.targets, ['5x', '20x', '150w'])
  assert.equal(entry.analyze, true)
  assert.equal(entry.language, 'auto')
  assert.equal(entry.instructions, '')
  assert.equal(entry.destination, '/tmp/out')
})

test('batch entry validates operation-specific rules', () => {
  const file = { kind: 'file', path: '/tmp/a.md' }

  assert.throws(
    () => buildBatchEntry({ sources: [file], operation: 'summarize', ratios: [], wordTarget: '0', analyze: false }),
    /at least one length target or Intelligence analysis/
  )

  const parsed = buildBatchEntry({
    sources: [],
    urlText: 'https://example.com/page',
    operation: 'summarize',
    ratios: ['10x'],
    wordTarget: '0',
    analyze: false,
    destination: '/tmp/out'
  })
  assert.deepEqual(parsed.sources, [{ kind: 'url', url: 'https://example.com/page' }])

  assert.throws(
    () => buildBatchEntry({ urlText: 'https://example.com/page', operation: 'summarize', ratios: ['10x'] }),
    /destination folder/
  )
  assert.throws(
    () => buildBatchEntry({ urlText: 'https://example.com/page', operation: 'suggest', destination: '' }),
    /destination folder/
  )

  assert.throws(
    () => buildBatchEntry({ sources: [file], operation: 'research', instructions: '   ', destination: '/tmp/out' }),
    /instructions/
  )
  assert.throws(
    () => buildBatchEntry({ sources: [file], operation: 'research', instructions: 'investigate x', destination: '' }),
    /destination folder/
  )

  assert.throws(
    () => buildBatchEntry({ sources: [{ kind: 'legacy-kind', id: 'x' }], operation: 'proofread' }),
    ValidationError
  )
  assert.throws(
    () => buildBatchEntry({ urlText: 'nope', operation: 'analyze' }),
    /Invalid web URL/
  )
  assert.throws(
    () => buildBatchEntry({ youtubeText: 'https://example.com/x', operation: 'analyze' }),
    /Invalid YouTube input/
  )
})

test('all valid local operations build entries and research explains missing requirements', () => {
  const file = { kind: 'file', path: '/tmp/a.md' }
  const folder = { kind: 'folder', path: '/tmp/docs' }
  assert.equal(
    buildBatchEntry({ sources: [file], operation: 'summarize', ratios: ['10x'], wordTarget: '0', analyze: false, destination: '' }).destination,
    null
  )
  assert.equal(buildBatchEntry({ sources: [file], operation: 'translate', language: 'de', destination: '' }).language, 'de')
  assert.equal(buildBatchEntry({ sources: [file], operation: 'proofread', destination: '' }).operation, 'proofread')
  assert.equal(buildBatchEntry({ sources: [file], operation: 'analyze', destination: '' }).operation, 'analyze')
  assert.equal(buildBatchEntry({ sources: [folder], operation: 'suggest', destination: '' }).operation, 'suggest')
  const research = buildBatchEntry({
    sources: [file],
    operation: 'research',
    instructions: 'Investigate',
    destination: '/tmp/out'
  })
  assert.equal(research.operation, 'research')
  assert.equal(research.destination, '/tmp/out')
  assert.throws(
    () => buildBatchEntry({ sources: [file], operation: 'research', instructions: '', destination: '/tmp/out' }),
    /instructions/
  )
  assert.throws(
    () => buildBatchEntry({ sources: [file], operation: 'research', instructions: 'Investigate', destination: '' }),
    /destination folder/
  )
})

test('summaries and labels are display friendly', () => {
  assert.equal(operationLabel('research'), 'Research')
  assert.equal(operationLabel('suggest'), 'Suggest topics')
  const summary = summarizeSources([
    { kind: 'file', path: '/tmp/a.md' },
    { kind: 'file', path: '/tmp/b.md' },
    { kind: 'url', url: 'https://example.com' }
  ])
  assert.equal(summary.text, '2 files · 1 URL')
  assert.deepEqual(summary.labels, ['a.md', 'b.md', 'https://example.com'])
  assert.equal(
    formatEntryTargets({ operation: 'summarize', targets: ['5x'], analyze: true }),
    '5x · Analysis'
  )
  assert.equal(joinFolderPath('/tmp/docs/', 'a.md'), '/tmp/docs/a.md')
})

test('settings payload omits last_* fields, masked values, and blank keys', () => {
  const settings = {
    active_provider: 'openrouter',
    last_folder: '/tmp/keep',
    last_ratios: [5],
    last_web_url: 'https://keep.example',
    last_youtube_url: 'https://youtu.be/keep',
    last_words_target: 150,
    exa_api_key_present: true,
    exa_api_key_masked: '••••1234',
    context_window_tokens: 32000,
    ratio_tolerance_pct: 15,
    max_ratio_retries: 2,
    request_timeout_sec: 300,
    parallel_llm: true,
    hermes_command: 'hermes',
    providers: {
      openrouter: {
        label: 'OpenRouter',
        base_url: 'https://openrouter.ai/api/v1',
        model_id: 'z-ai/glm-5.3-flash',
        api_key_present: true,
        api_key_masked: '••••abcd'
      },
      opencode_go: {
        label: 'OpenCode Go',
        base_url: 'https://opencode.ai/inference/go/openai/v1',
        model_id: 'glm-5.3-flash',
        api_key_present: false,
        api_key_masked: ''
      }
    }
  }
  const draft = draftFromSettings(settings)
  assert.equal(draft.inherit_provider, false)
  assert.equal(draftFromSettings({ ...settings, using_host_model: true }).inherit_provider, true)
  assert.equal(draft.providers.openrouter.api_key, '')
  assert.equal(draft.providers.openrouter.api_key_present, true)
  draft.providers.opencode_go.api_key = 'new-secret'
  draft.providers.openrouter.clear_api_key = true
  draft.ratio_tolerance_pct = '22'
  draft.hermes_command = 'hermes-dev'
  assert.equal(draft.parallel_llm, true)
  const payload = buildSettingsPayload(draft)
  assert.equal('last_folder' in payload, false)
  assert.equal('last_ratios' in payload, false)
  assert.equal('last_web_url' in payload, false)
  assert.equal('last_youtube_url' in payload, false)
  assert.equal('last_words_target' in payload, false)
  assert.equal('exa_api_key' in payload, false)
  assert.equal('exa_api_key_masked' in payload, false)
  assert.equal('api_key_masked' in payload, false)
  assert.equal(payload.providers.openrouter.api_key, undefined)
  assert.equal(payload.providers.openrouter.clear_api_key, true)
  assert.equal(payload.providers.opencode_go.api_key, 'new-secret')
  assert.equal(payload.ratio_tolerance_pct, 22)
  assert.equal(payload.hermes_command, 'hermes-dev')
  assert.equal(payload.parallel_llm, true)

  draft.exa_api_key = 'exa-secret'
  draft.clear_exa_api_key = true
  const withExa = buildSettingsPayload(draft)
  assert.equal(withExa.exa_api_key, 'exa-secret')
  assert.equal(withExa.clear_exa_api_key, true)
})

test('parseApiError handles string details, object details and bridge-prefixed JSON', () => {
  const direct = parseApiError({ detail: 'No API key configured' })
  assert.equal(direct.message, 'No API key configured')
  assert.equal(direct.status, null)

  const conflict = parseApiError({
    status: 409,
    detail: { message: 'The document changed in another window', code: 'stale', head_rev: 'rv_42' }
  })
  assert.equal(conflict.message, 'The document changed in another window')
  assert.equal(conflict.status, 409)
  assert.equal(conflict.code, 'stale')
  assert.equal(conflict.headRev, 'rv_42')

  const bridge = parseApiError(new Error('422: {"detail":"Invalid target: nope"}'))
  assert.equal(bridge.status, 422)
  assert.equal(bridge.message, 'Invalid target: nope')

  const bridgeConflict = parseApiError(
    new Error('409: {"detail":{"message":"Busy","code":"busy"}}')
  )
  assert.equal(bridgeConflict.status, 409)
  assert.equal(bridgeConflict.message, 'Busy')
  assert.equal(bridgeConflict.code, 'busy')

  assert.equal(errorMessage('plain failure'), 'plain failure')
  assert.equal(errorMessage(null), 'Request failed')
})

test('log merging appends only new lines, advances the cursor, and caps at 500', () => {
  const first = mergeLogEntries(
    [],
    [
      { seq: 1, text: 'one' },
      { seq: 2, text: 'two' }
    ],
    0,
    500
  )
  assert.equal(first.added, 2)
  assert.equal(first.cursor, 2)
  assert.equal(first.lines.length, 2)

  const second = mergeLogEntries(
    first.lines,
    [
      { seq: 2, text: 'two' },
      { seq: 3, text: 'three' }
    ],
    first.cursor,
    500
  )
  assert.equal(second.added, 1)
  assert.equal(second.cursor, 3)
  assert.deepEqual(
    second.lines.map(line => line.seq),
    [1, 2, 3]
  )

  const incoming = Array.from({ length: 600 }, (_, index) => ({ seq: 100 + index, text: String(index) }))
  const capped = mergeLogEntries([], incoming, 0, 500)
  assert.equal(capped.lines.length, 500)
  assert.equal(capped.cursor, 699)
  assert.equal(capped.lines[0].seq, 200)
})

test('parseApiError reads ApiError-like objects', () => {
  const err = Object.assign(new Error('changed'), { status: 409, headRev: 'rv_9', code: 'busy' })
  const parsed = parseApiError(err)
  assert.equal(parsed.status, 409)
  assert.equal(parsed.headRev, 'rv_9')
  assert.equal(parsed.code, 'busy')
  assert.equal(parsed.message, 'changed')
})

test('task status groups multi-step items and folder child counts', () => {
  const entry = {
    id: 'e1',
    operation: 'summarize',
    targets: ['5x', '10x'],
    sources: [{ kind: 'file', path: '/tmp/a.md' }],
    destination: '/tmp/out'
  }
  assert.equal(taskStatusFromRun(entry, null).status, 'not_started')
  assert.equal(taskStatusFromRun(entry, null).label, 'Not started')
  const running = taskStatusFromRun(entry, {
    items: [
      { entry_id: 'e1', status: 'ok', step: '5x', source: { kind: 'file', path: '/tmp/a.md' }, outputs: ['/tmp/out/a.5x.md'] },
      { entry_id: 'e1', status: 'running', step: '10x', source: { kind: 'file', path: '/tmp/a.md' }, outputs: [] }
    ]
  })
  assert.equal(running.status, 'running')
  assert.equal(running.label, 'Running (step 2/2)')
  assert.deepEqual(running.outputs, ['/tmp/out/a.5x.md'])
  assert.equal(running.progress.done, 1)

  const failed = taskStatusFromRun(entry, {
    items: [
      { entry_id: 'e1', status: 'ok', step: '5x', source: { kind: 'file', path: '/tmp/a.md' } },
      { entry_id: 'e1', status: 'error', step: '10x', source: { kind: 'file', path: '/tmp/a.md' }, message: 'bad' }
    ]
  })
  assert.equal(failed.status, 'failed')
  assert.equal(failed.failedCount, 1)
  assert.equal(failed.detail, '1 failed')

  const parallelRunning = taskStatusFromRun(entry, {
    items: [
      { entry_id: 'e1', status: 'running', step: '5x', source: { kind: 'file', path: '/tmp/a.md' } },
      { entry_id: 'e1', status: 'running', step: '10x', source: { kind: 'file', path: '/tmp/a.md' } }
    ]
  })
  assert.equal(parallelRunning.status, 'running')
  assert.equal(parallelRunning.label, 'Running (2 active)')
  assert.equal(runProgress({ items: [
    { status: 'running' },
    { status: 'running' },
    { status: 'ok' }
  ] }).running, 2)

  const folderEntry = {
    id: 'e2',
    operation: 'summarize',
    targets: ['10x'],
    sources: [{ kind: 'folder', path: '/tmp/docs' }]
  }
  const folder = taskStatusFromRun(folderEntry, {
    items: [
      { entry_id: 'e2', status: 'ok', source: { kind: 'file', path: '/tmp/docs/a.md' } },
      { entry_id: 'e2', status: 'error', source: { kind: 'file', path: '/tmp/docs/b.md' }, message: 'bad' },
      { entry_id: 'e2', status: 'running', source: { kind: 'file', path: '/tmp/docs/c.md' } }
    ]
  })
  assert.equal(folder.folder.total, 3)
  assert.equal(folder.folder.done, 1)
  assert.equal(folder.folder.failed, 1)
  assert.equal(folder.detail, '1 of 3 files · 1 running · 1 failed')
  assert.equal(folder.status, 'running')

  const waiting = taskStatusFromRun(entry, {
    items: [{ entry_id: 'e1', status: 'queued', source: { kind: 'file', path: '/tmp/a.md' } }]
  })
  assert.equal(waiting.status, 'waiting')
  assert.equal(waiting.label, 'Waiting')
})

test('clear queue asks for confirmation only when queued tasks have failed jobs', () => {
  const entries = [
    { id: 'e1', operation: 'summarize', sources: [{ kind: 'file', path: '/tmp/a.md' }] },
    { id: 'e2', operation: 'translate', sources: [{ kind: 'file', path: '/tmp/b.md' }] }
  ]
  assert.deepEqual(queueClearConfirmation(entries, null), {
    needsConfirmation: false,
    failedJobs: 0,
    failedTasks: 0
  })
  assert.equal(queueClearConfirmation(entries, {
    items: [
      { entry_id: 'e1', status: 'ok' },
      { entry_id: 'e2', status: 'skipped' }
    ]
  }).needsConfirmation, false)

  const failed = queueClearConfirmation(entries, {
    items: [
      { entry_id: 'e1', status: 'error' },
      { entry_id: 'e1', status: 'error' },
      { entry_id: 'e2', status: 'ok' },
      { entry_id: 'removed', status: 'error' }
    ]
  })
  assert.deepEqual(failed, { needsConfirmation: true, failedJobs: 2, failedTasks: 1 })
  assert.deepEqual(queueClearConfirmation([entries[0]], {
    items: [{ entry_id: 'e2', status: 'error' }]
  }), { needsConfirmation: false, failedJobs: 0, failedTasks: 0 })
})

test('run summaries, grouping and quick labels are plain and consistent', () => {
  const entries = [
    { id: 'e1', operation: 'summarize', sources: [{ kind: 'file', path: '/tmp/report.pdf' }] },
    { id: 'e2', operation: 'translate', sources: [{ kind: 'url', url: 'https://example.com/a' }] }
  ]
  const run = {
    id: 'run_1',
    status: 'running',
    items: [
      { id: 'i1', entry_id: 'e1', operation: 'summarize', step: '10x', status: 'ok', source_display: 'report.pdf' },
      { id: 'i2', entry_id: 'e2', operation: 'translate', step: 'translate', status: 'error', source_display: 'https://example.com/a' }
    ]
  }
  const progress = runProgress(run)
  assert.equal(progress.done, 1)
  assert.equal(progress.failed, 1)
  assert.equal(progress.percent, 100)
  assert.equal(progress.summary, '1 of 2 done · 1 failed')
  const groups = groupRunItemsByTask(run, entries)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].title, 'report.pdf')
  assert.equal(groups[1].operation, 'translate')
  assert.equal(quickStatusLabel({ operation: 'translate', status: 'running' }), 'Translating…')
  assert.equal(quickStatusLabel({ operation: 'proofread', status: 'completed' }), 'Proofread')
  assert.equal(activityBadgeLabel(run, null, []), '2/2')
  assert.equal(activityBadgeLabel(null, run, []), '1')
})

test('source summary naming and destination labels use plain language', () => {
  assert.equal(sourceLabel({ kind: 'folder', path: '/tmp/docs' }), 'Folder: docs')
  assert.equal(sourceLabel({ kind: 'youtube', ref: 'dQw4w9WgXcQ' }), 'YouTube: dQw4w9WgXcQ')
  assert.equal(sourceLabel({ kind: 'legacy-kind', doc_id: 'hidden-id' }), 'legacy-kind')
  assert.equal(taskSourceTitle([{ kind: 'file', path: '/tmp/a.md' }, { kind: 'file', path: '/tmp/b.md' }]), '2 files')
  assert.equal(taskSourceTitle([{ kind: 'url', url: 'https://example.com' }]), 'https://example.com')
  assert.equal(taskSourceDetail([{ kind: 'file', path: '/tmp/a.md' }, { kind: 'url', url: 'https://example.com' }]), 'a.md · https://example.com')
  assert.equal(summarizeSources([{ kind: 'folder', path: '/tmp/docs' }]).text, '1 folder')
  assert.equal(summarizeSources([{ kind: 'youtube', ref: 'dQw4w9WgXcQ' }]).text, '1 YouTube')
  assert.equal(destinationLabel({ sources: [{ kind: 'file', path: '/tmp/a.md' }] }), 'Same folder as the source')
  assert.equal(destinationLabel({ sources: [{ kind: 'url', url: 'https://example.com' }] }), 'Not set')
  assert.equal(destinationLabel({ sources: [{ kind: 'file', path: '/tmp/a.md' }], destination: '/tmp/out' }), '/tmp/out')
})

test('task drafts and bulk payloads validate through the shared entry builder', () => {
  const entries = [
    {
      id: 'e1',
      operation: 'summarize',
      sources: [{ kind: 'file', path: '/tmp/a.md' }],
      targets: ['5x', '150w'],
      analyze: true,
      language: 'auto',
      instructions: '',
      destination: null
    },
    {
      id: 'e2',
      operation: 'translate',
      sources: [{ kind: 'file', path: '/tmp/b.md' }],
      targets: [],
      analyze: false,
      language: 'de',
      instructions: '',
      destination: null
    }
  ]
  const draft = draftFromEntry(entries[0])
  assert.deepEqual(draft.ratios, ['5x'])
  assert.equal(draft.wordTarget, '150')
  assert.equal(draft.analyze, true)
  const patch = buildEntryPatch({ ...draft, ratios: ['10x'], wordTarget: '', analyze: false })
  assert.deepEqual(patch.targets, ['10x'])
  assert.equal(patch.operation, 'summarize')

  assert.deepEqual(bulkOperationOptions(entries), ['summarize', 'translate', 'proofread', 'analyze', 'suggest'])
  const patches = buildBulkOperationPatches(entries, 'proofread')
  assert.equal(patches.length, 2)
  assert.equal(patches[0].id, 'e1')
  assert.equal(patches[0].patch.operation, 'proofread')
  assert.equal(patches[1].patch.operation, 'proofread')
  assert.equal(buildOperationPatch(entries[1], 'summarize').targets[0], '10x')
  const destPatches = buildBulkDestinationPatches(entries, '/tmp/out')
  assert.equal(destPatches[1].patch.destination, '/tmp/out')
  assert.throws(() => buildBulkDestinationPatches(entries, 'relative'), /absolute folder path/)
  assert.throws(() => buildBulkDestinationPatches([], '/tmp/out'), /at least one task/)

  const researchEntry = {
    id: 'e3',
    operation: 'summarize',
    sources: [{ kind: 'file', path: '/tmp/c.md' }],
    targets: ['10x'],
    destination: ''
  }
  assert.equal(buildOperationPatch(researchEntry, 'translate').operation, 'translate')
  assert.deepEqual(bulkOperationOptions([researchEntry]), ['summarize', 'translate', 'proofread', 'analyze', 'suggest'])
})

test('validation wording names web and YouTube requirements and outputs render generically', () => {
  assert.throws(
    () => buildBatchEntry({ urlText: 'https://example.com/page', operation: 'analyze' }),
    /Web and YouTube analysis jobs need a destination folder/
  )
  assert.throws(
    () => buildBatchEntry({ sources: [{ kind: 'legacy' }], operation: 'summarize', ratios: ['10x'] }),
    /Unknown source kind/
  )
  assert.equal(outputLabel('legacy-output:123'), 'legacy-output:123')
  assert.equal(outputLabel('/tmp/out/report.md'), '/tmp/out/report.md')
})

test('resolved destination label resolves default local destinations', () => {
  assert.equal(resolvedDestinationLabel(null), '')
  assert.equal(resolvedDestinationLabel({}), '')
  assert.equal(
    resolvedDestinationLabel({
      sources: [{ kind: 'file', path: '/tmp/docs/a.md' }],
      destination: '/tmp/out'
    }),
    '/tmp/out'
  )
  assert.equal(
    resolvedDestinationLabel({ sources: [{ kind: 'file', path: '/tmp/docs/a.md' }] }),
    '/tmp/docs'
  )
  assert.equal(
    resolvedDestinationLabel({
      sources: [
        { kind: 'file', path: '/tmp/docs/a.md' },
        { kind: 'file', path: '/tmp/docs/b.md' }
      ]
    }),
    '/tmp/docs'
  )
  assert.equal(
    resolvedDestinationLabel({
      sources: [
        { kind: 'file', path: '/tmp/a/x.md' },
        { kind: 'file', path: '/tmp/b/y.md' }
      ]
    }),
    '/tmp/a · /tmp/b'
  )
  assert.equal(
    resolvedDestinationLabel({ sources: [{ kind: 'folder', path: '/tmp/docs/' }] }),
    '/tmp/docs'
  )
  assert.equal(
    resolvedDestinationLabel({
      sources: [
        { kind: 'file', path: '/tmp/docs/a.md' },
        { kind: 'folder', path: '/tmp/docs' }
      ]
    }),
    '/tmp/docs'
  )
  assert.equal(
    resolvedDestinationLabel({ sources: [{ kind: 'url', url: 'https://example.com' }] }),
    ''
  )
  assert.equal(
    resolvedDestinationLabel({ sources: [{ kind: 'youtube', ref: 'dQw4w9WgXcQ' }] }),
    ''
  )
  assert.equal(
    resolvedDestinationLabel({
      sources: [
        { kind: 'file', path: '/tmp/docs/a.md' },
        { kind: 'url', url: 'https://example.com' }
      ]
    }),
    ''
  )
})

test('selection slices clamp reversed and out-of-range offsets', () => {
  assert.deepEqual(selectionSlices('abcdef', 2, 5), {
    before: 'ab',
    selected: 'cde',
    after: 'f',
    start: 2,
    end: 5
  })
  assert.deepEqual(selectionSlices('abcdef', 5, 2), {
    before: 'ab',
    selected: 'cde',
    after: 'f',
    start: 2,
    end: 5
  })
  assert.deepEqual(selectionSlices('abc', -5, 99), {
    before: '',
    selected: 'abc',
    after: '',
    start: 0,
    end: 3
  })
  assert.equal(selectionSlices('abc', 2, 2).selected, '')
})

test('log copy formatting keeps timestamps, status and message text', () => {
  assert.equal(
    formatLogEntriesForCopy([
      { time: '2026-12-31 10:00:00', status: 'OK', text: 'done' },
      { level: 'ERROR', text: 'failed' },
      { text: '' }
    ]),
    '2026-12-31 10:00:00 OK done\nERROR failed\nINFO'
  )
  assert.equal(formatLogEntriesForCopy(null), '')
})

test('tab helpers cycle, wrap and trap keyboard focus', () => {
  const views = ['workbench', 'text']
  assert.equal(nextTabId('workbench', views, 'ArrowRight'), 'text')
  assert.equal(nextTabId('text', views, 'ArrowRight'), 'workbench')
  assert.equal(nextTabId('workbench', views, 'ArrowLeft'), 'text')
  assert.equal(nextTabId('text', views, 'ArrowLeft'), 'workbench')
  assert.equal(nextTabId('text', views, 'Home'), 'workbench')
  assert.equal(nextTabId('workbench', views, 'End'), 'text')
  assert.equal(nextTabId('text', views, 'Enter'), 'text')

  assert.equal(tabTrapTarget(0, 3, true), 2)
  assert.equal(tabTrapTarget(2, 3, false), 0)
  assert.equal(tabTrapTarget(1, 3, false), -1)
  assert.equal(tabTrapTarget(1, 3, true), -1)
  assert.equal(tabTrapTarget(-1, 3, false), 0)
  assert.equal(tabTrapTarget(-1, 3, true), 2)
  assert.equal(tabTrapTarget(0, 0, false), -1)
  assert.match(FOCUSABLE_SELECTOR, /summary/)
  assert.match(FOCUSABLE_SELECTOR, /\[href\]/)
  assert.match(FOCUSABLE_SELECTOR, /\[tabindex\]/)
})
