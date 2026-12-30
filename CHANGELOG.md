# Changelog

All notable changes are recorded here. Versions follow Semantic Versioning for
the plugin's public package and HTTP contracts.

## [1.0.0-rc.3] — 2026-12-30

### Fixed

- The workbench now registers a full `ROUTES_AREA` page and a visible
  `SIDEBAR_NAV_AREA` row labelled **Condense**. It can no longer be reached only
  through the command palette and keybind.
- The palette entry is capitalized and carries search keywords; navigation from
  the sidebar, palette and keybind all opens the same `/condensekit` page.

## [1.0.0-rc.2] — 2026-12-29

### Added

- One-command Ubuntu/Debian installer (`install.sh`) that downloads the release executable and checksum manifest, verifies SHA-256, installs into the Hermes home, and invokes `hermes plugins enable` when available.
- Release script copies `install.sh` into the release asset set.
- Installer-script tests with a local HTTP mirror and failure-path checksum test.

### Fixed

- Release documentation now includes the copy/paste installation command and bump guidance.

## [1.0.0-rc.1] — 2026-12-29

### Added

- Initial Hermes Desktop 2.6+ plugin implementation of the CondenseKit PRD.
- Persistent mixed batch queue with folder recipes, source expansion,
  deduplication, skip semantics, cancellation, retry of failed items,
  cross-process runner lease and restart reconciliation.
- Document extraction for text, Markdown, HTML, PDF, DOCX, ODT, RTF, EPUB and
  FB2, plus polite web/Exa and YouTube transcript acquisition.
- OpenAI-compatible model transport, visible-word verification, corrective
  retries, map-reduce condensation, translation, proofreading and topic
  suggestions.
- Headless Hermes CLI delegation for intelligence analysis and deep research
  with report verification and process-group cancellation.
- Disk-backed working documents with immutable revisions, conflict detection,
  undo-by-restore and an independent quick translation/proofreading lane.
- Native Hermes workspace tab, plugin settings page, command-palette launcher
  and responsive batch/editor/activity UI.
- README, architecture decision records, Python and frontend tests, bundle
  import checks and CI.
