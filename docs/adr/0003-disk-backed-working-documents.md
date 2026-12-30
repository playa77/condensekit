# ADR 0003: Working documents are disk-backed revision histories

- Status: superseded by [ADR 0005](0005-remove-editor-and-stateless-text-tools.md)
- Date: 2026-12-29
- Requirement links: PRD FR-05, FR-14–FR-16; approved clarification

## Context

The original paste workspace transforms text in memory and replaces the widget
content. Treating those results as ephemeral while file deliverables are
durable is inconsistent: text the user is editing is itself a document. A
renderer snapshot also cannot survive crashes or concurrent windows safely.

## Decision

The editor is a view over a working document stored under the plugin data
directory. Every initial value, edit, quick transform, restore and applied
proposal is an immutable revision file. Saving names its parent revision and
uses compare-and-swap against the current head. A transform that completes
after another edit creates a proposed revision; it is applied by explicitly
creating a child of the current head.

Revisions and metadata use atomic private writes. Sources are never used as
working files. Deliverables are separate immutable files in user folders.
Pasted text is materialized before editing or quick work; file-consuming
delegated actions additionally write the PRD's daily `.txt` capture.

## Consequences

- Text survives tab, backend and renderer restarts.
- History retains document contents, so working documents require private
  permissions and an explicit delete operation.
- Undo/restore appends history and never deletes earlier revisions.


## Superseded

ADR 0005 removes the Editor and the entire working-document/revision system.
The `workdocs/` data directory is no longer read or written; existing files
there are left untouched until explicitly deleted by the user.
