# ADR 0001: Hermes is the presentation and packaging host

- Status: accepted
- Date: 2026-12-29
- Requirement links: PRD NFR-01, NFR-02, FR-33

## Context

The PRD describes a standalone Ubuntu Qt/PySide6 executable. The requested
product is a Hermes Desktop 2.6+ plugin, where Hermes owns the native UI,
theme, installation and update lifecycle.

## Decision

CondenseKit ships as a unified Hermes plugin: a Python backend mounted at
`/api/plugins/condensekit` and a generated single-file ESM desktop half. The
workbench opens as a workspace tab through `host.openWorkspace`. Settings are
also registered as a plugin settings page.

The PySide window, Qt worker threads, PyInstaller spec and desktop launcher are
replaced. Product behavior, state separation, naming, sequential batch
execution and output fidelity are retained. The backend uses one worker thread
for batches and a separate single-request quick lane for editor transforms.

## Consequences

- Hermes provides presentation, file grants and OS integration.
- The desktop ESM file must be built from JSX source; runtime imports are
  limited to the Hermes plugin SDK and React.
- The tab is a client of backend state, so reloads and tab closure do not stop
  durable work.
- A remote Hermes gateway is not supported by v1: folder paths resolve on the
  gateway machine, while the folder picker runs on the desktop machine.
