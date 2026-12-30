# ADR 0002: A persistent mixed batch plus a separate quick lane

- Status: accepted; amended by [ADR 0005](0005-remove-editor-and-stateless-text-tools.md) and [ADR 0007](0007-global-pacing-and-optional-parallel-batches.md)
- Date: 2026-12-29
- Requirement links: PRD P-06, FR-07–FR-30; approved expansion

## Context

The original product processed one selected folder or one paste at a time. The
requested batch accepts arbitrary sources and operations in one queue. The
editor also needs quick translation and proofreading that should not wait
behind a long batch.

## Decision

A batch entry pairs one operation with one or more sources. Folder recipes
expand when a run starts, using the original immediate-child, whitelist and
self-exclusion rules. The run snapshots entries, expands and deduplicates work,
then executes strictly one model or Hermes child at a time. Folder children and
Web/YouTube captures are resolved before execution.

Quick editor transforms use a dedicated lane limited to one active request.
The batch worker remains sequential. Both lanes share engines and limits but
own disjoint writes: quick transforms append working-document revisions; batch
work writes immutable deliverables (or commits a new working revision for a
queued paste transform).

File translation and proofreading are added as non-destructive deliverables:
`<stem>.en.md`, `<stem>.de.md` and `<stem>.proofread.md`. These names join the
scan exclusion list because CondenseKit emits them.

## Consequences

- Up to two model requests may be in flight: the sequential batch's current
  request and one quick editor request. Hermes children remain serialized by
  the batch worker.
- A cross-process lease prevents two gateway processes from running batches.
- Existing outputs are skipped rather than overwritten. Research slugs and
  analysis run trees are allocated uniquely for batch work.

## Amendment (ADR 0007)

Batch execution remains sequential by default, but an opt-in `parallel_llm` run setting now
permits up to 8 concurrent model and Hermes child items while YouTube and same-domain web
retrieval remain globally paced. See ADR 0007 for the full decision and concurrency safeguards.

## Amendment (ADR 0005)

The quick lane is now the stateless **Text tools** lane only. It no longer
reads or writes working documents or revisions, keeps all jobs, input and
results in memory, and creates no task or deliverable. It still permits one
interactive model request alongside the sequential batch worker. The
working-document source kind and workdoc quick jobs are removed.
