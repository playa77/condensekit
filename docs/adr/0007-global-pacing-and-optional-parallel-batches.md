# ADR 0007: Global YouTube/web pacing and optional parallel batch execution

- Status: accepted
- Date: 2026-12-30
- Amends: [ADR 0002](0002-mixed-batch-and-quick-lane.md)
- README: [README.md](../../README.md)

## Context

The release candidate was tested against a mixed batch containing several YouTube links and
multiple web pages. YouTube requests were previously spaced by a shared two-second stamp (with a
one-second gap before captions), and website retrieval had retry waits but no per-domain
scheduling. Large link-list research batches also benefit from processing many independent sources
at once, provided site and service etiquette is preserved.

## Decision

- Every YouTube oEmbed title and caption request, including retry attempts, uses the existing
  shared cross-process stamp file with a global 20-second start-to-start minimum gap.
- Direct website retrieval connections to the same normalized hostname are serialized across
  threads and processes with an exclusive per-domain lock held for the request, plus a shared
  start-to-start minimum gap (default 2 seconds). Retries and Exa contents calls to the same
  endpoint are covered by the same lock/stamp. Distinct domains may proceed concurrently.
- Batch runs keep the existing sequential worker by default. The workbench exposes an opt-in
  **Parallel LLM processing** checkbox (persisted as `parallel_llm`, default `false`, and
  overridable in the `/batch/run` body). When enabled, planned items execute through a bounded
  pool of at most 8 workers covering model operations and Hermes analysis/research children.
- Parallel execution serializes items that share a source/output target, uses a shared run-state
  lock for status/counts/publication, reserves analysis/research audit trees atomically, keeps
  atomic no-overwrite output semantics, and drains all workers/children before marking a run
  terminal. Authentication failure halts new dispatch while observing cancellation.
- Progress helpers report multiple active items without changing the sequential presentation.

## Rationale

- The 20-second YouTube gap is deliberately conservative and applies globally rather than per
  worker or per video, so parallel batches cannot burst caption or title requests.
- Holding a per-domain retrieval lock for the whole connection prevents overlapping connections to
  one site while still allowing useful parallelism across independent sources.
- Keeping sequential behavior as the default preserves the established safety and cost profile;
  users explicitly opt into up to 8 concurrent LLM/child jobs when processing large lists.

## Consequences

- Default runs behave as before: one batch item at a time, plus the independent Text tools lane.
- Parallel runs can process different domains up to 8 at a time, but same-domain web retrieval
  remains one connection at a time with a 2-second start gap, and YouTube work remains globally
  paced at one request per 20 seconds across all workers/processes.
- A parallel run may have up to 8 Hermes child processes and model requests in flight; cancellation
  and authentication halts wait for in-flight work to stop before the terminal run state is saved.
- Per-domain politeness state lives under the cache directory (`web-politeness/`); the YouTube
  stamp remains compatible with companion tools at `~/.cache/yttget/last-request`.
