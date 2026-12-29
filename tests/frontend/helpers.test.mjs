import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ValidationError,
  buildBatchEntry,
  buildSettingsPayload,
  draftFromSettings,
  errorMessage,
  formatEntryTargets,
  isEligibleSourceFile,
  joinFolderPath,
  mergeLogEntries,
  operationLabel,
  parseApiError,
  parseUrlList,
  parseWordTarget,
  parseYouTubeList,
  summarizeSources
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
    () => buildBatchEntry({ sources: [file], workdocId: 'wd_1', operation: 'translate', language: 'en' }),
    /Paste sources only support/
  )
  assert.throws(
    () =>
      buildBatchEntry({
        sources: [file],
        workdocId: 'wd_1',
        workdoc: { head_rev: 'rv_1' },
        operation: 'summarize',
        ratios: ['10x'],
        destination: ''
      }),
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

  const workdoc = buildBatchEntry({
    sources: [],
    workdocId: 'wd_1',
    workdoc: { head_rev: 'rv_9' },
    operation: 'summarize',
    ratios: ['10x'],
    wordTarget: '0',
    analyze: false,
    destination: '/tmp/out'
  })
  assert.deepEqual(workdoc.sources, [{ kind: 'workdoc', doc_id: 'wd_1', revision: 'rv_9' }])

  assert.throws(
    () => buildBatchEntry({ sources: [{ kind: 'workdoc', doc_id: 'wd_1' }], operation: 'proofread' }),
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
  assert.equal(draft.providers.openrouter.api_key, '')
  assert.equal(draft.providers.openrouter.api_key_present, true)
  draft.providers.opencode_go.api_key = 'new-secret'
  draft.providers.openrouter.clear_api_key = true
  draft.ratio_tolerance_pct = '22'
  draft.hermes_command = 'hermes-dev'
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
