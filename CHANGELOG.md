# Changelog

All notable changes are recorded here. Versions follow Semantic Versioning for
the plugin's public package and HTTP contracts.

## [Unreleased]

Plugin-wide UI consistency and selection preservation.

### Changed

- Text selection now stays visibly highlighted while the host context menu is open across all plugin text inputs, textareas and selectable read-only text. Text fields use an aligned mirror and read-only text uses the CSS Custom Highlight API, both with the approved accent-background, contrasting-text style from Text tools.
- Copy actions now use one shared icon-button pattern with **Copied** confirmation and inline failure feedback in Text tools, Activity report excerpts, output/report paths and the visible/filtered log.
- All plugin dialogs now use one shell with the same header **Close**, focus trap, dimmed translucent scrim and busy-state dismissal rules; the clear-queue confirmation uses the standard shell too.
- Buttons, icon buttons, form fields, alerts, status lines and empty states now come from shared UI primitives; action icons use one SVG family and required markers/error descriptions are consistent.

### Fixed

- Selected text no longer disappears when right-clicking YouTube/web URL inputs, research instructions, Activity logs/excerpts, output paths or task/settings text.
- Destructive, primary, secondary and icon actions now use consistent variants, labels and disabled styling.
- Dialog header/backdrop/Escape dismissal is consistently blocked while an add or save operation is running.

## [1.0.0-rc.9] — 2026-12-31

Text tools UI consistency and copy action.

### Changed

- **English ⇄ German** replaces the old ASCII label and uses the same standard button styling as **Properly**.
- Added a copy icon button beside **Text** that copies the full box content and confirms with a check mark and **Copied** before reverting.

### Fixed

- Selected text in Text tools text boxes stays visibly highlighted while the native right-click context menu is open.

## [1.0.0-rc.8] — 2026-12-31

Workbench consistency, activity logging and Hermes provider inheritance.

### Changed

- Plugin overlays now clear the Hermes titlebar and window controls so the Activity dialog and other dialogs do not cover or get blocked by them.
- Settings now shows the effective inference provider inherited from Hermes instead of presenting the stored override slot as active; host route detection reads the Hermes SDK `base_url` field and recognizes OpenCode Go endpoints.
- **Activity** now uses the same centered dialog layout as **Settings** and has **Runs** and **Log** tabs; **Runs** combines the active run and run history in one filterable list with a selected-run detail view.
- **Log** now preserves recent diagnostic lines across restarts and adds search filtering plus lifecycle logs for queue changes, run planning, item starts and finishes, source capture, model requests and delegate execution.
- **Run tasks** now runs only the selected tasks and remains disabled until at least one task is selected.
- Failed-job **Clear queue** confirmation now uses a dimmed modal scrim so the workbench remains visible behind the dialog.

### Fixed

- **Clear queue** uses the standard bordered button styling instead of a borderless custom variant, and failed-job confirmation opens a modal dialog with **Cancel** and **Clear queue** actions.

## [1.0.0-rc.7] — 2026-12-30

Workbench clear queue action with confirmation for failed jobs.

### Added

- **Clear queue** action in the Workbench task panel. It clears the batch queue immediately when
  queued tasks have no failed jobs, and otherwise warns about the failed jobs and requires explicit
  confirmation while preserving run history and saved outputs.
  The action stays visually secondary to running tasks, and the confirmation states what will be
  removed and what remains available.

## [1.0.0-rc.6] — 2026-12-30

Global YouTube and same-domain web retrieval pacing plus opt-in bounded parallel LLM batch processing.

### Added

- Opt-in **Parallel LLM processing** checkbox (default off) that runs up to 8 batch model,
  analysis and research items concurrently while preserving sequential behavior when unchecked.
  The setting is persisted and may be overridden per run; progress shows multiple active items.
- Shared cross-process same-domain web retrieval pacing: one in-flight connection per normalized
  domain plus a 2-second start gap across direct fetches, retries and Exa calls, while distinct
  domains proceed concurrently.

### Changed

- YouTube title and caption requests now share a global minimum 20-second gap through the
  existing cross-process politeness stamp, including retry attempts.
- Batch runner keeps shared-source/output items serialized and allocates analysis/research trees
  atomically so parallel runs cannot race captures, slugs or deliverables.

### Fixed

- CondenseKit model work now uses Hermes's active model provider (for example OpenCode Go) through the
  Hermes plugin LLM service by default, instead of requiring an unrelated OpenRouter or CondenseKit
  provider key. Explicit CondenseKit provider keys remain optional overrides.
- Text tools errors now identify the failure clearly and explain how to recover when an older
  gateway backend does not expose the Text tools routes.

## [1.0.0-rc.5] — 2026-12-30

UX corrections removing the Editor and working-document system, restoring stateless Text tools, completing all add dialogs and keeping one add-action region.

### Removed

- Editor tab and the entire disk-backed working-document/revision system behind it, including
  `/workdocs` routes, `/quick` routes, the `workdoc` source kind and quick jobs. Persisted queued
  workdoc tasks are removed on load without touching other queued tasks; existing files under
  `~/.local/share/condensekit/workdocs/` are left untouched.
- The old Write text toolbar action and duplicate add-action buttons in the task-list empty state.

### Added

- Stateless **Text tools** tab with in-memory `English<-->German` and `Properly` actions, inline
  validation, live status, cancellation, preserved box content across tab switches, and no task,
  deliverable, working document or logged text input/result.
- Prompt-directed English/German/other-language translation rules that send other or mixed
  languages to English and lowercase the complete result, plus proofreading that preserves language
  and original casing.
- Shared task options (operation, operation-specific fields and output folder) in **Add files…**,
  **Add folder…**, **Add web page…** and **Add YouTube…**, including local blank-destination
  defaults, folder clearing and inline research validation.
- In-memory Text tools API routes, client methods and Workbench working-status reflection.

### Changed

- Workbench tabs are **Workbench** and **Text tools**; the Add to tasks toolbar is the single
  add-action region with one button for each add dialog.
- Add dialogs preserve folder choice, file selection, operation, fields and destination after
  validation or API errors and disable their submit action only while a request is in flight.
- ADR 0003 is superseded and ADR 0002/0004 are amended by ADR 0005.

## [1.0.0-rc.4] — 2026-12-30

Native Hermes SDK plugin integration with an integrated Workbench UI, Hermes-managed settings and write-only profile secrets.

### Added

- Native Hermes install instructions for Git installs, updates (`hermes plugins update condensekit`)
  and migration from the one-command installer.
- Hermes SDK `Plugin()` entry point, `dashboard_backend` router factory with per-request profile
  services and `batch.changed` events for desktop updates.
- Hermes-managed plugin settings and declared profile secrets, one-time legacy `config.json`
  migration, write-only keys and log redaction.
- Integrated Workbench UI with an Add toolbar, central task list, contextual task inspector, bulk
  actions, Activity drawer (Current/History/Log), Editor view with Add to tasks, and folder access
  release.
- Per-task status/progress aggregation and partial-failure retry actions.

### Changed

- Analysis and research run under normal Hermes approval policy without `--yolo` or inherited
  approval-bypass environment variables; children receive the scrubbed serving-profile environment.
- Frontend build tooling moved under `scripts/` (`npm --prefix scripts ...`) so Git installs do not
  prompt for Node dependencies and no `node_modules` is created at the plugin root.
- The task queue accepts edits while a run is active; changes apply to the next run snapshot.
- Installer documentation uses download-then-run examples instead of `curl | bash`.
- Removed `/settings/reveal` and Reveal buttons; keys are write-only.

### Fixed

- Removed dynamic imports flagged by Hermes plugin security scanning and stale security-scan
  cautions in docs.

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
