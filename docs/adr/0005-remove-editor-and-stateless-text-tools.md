# ADR 0005: Remove the Editor and working-document system; restore stateless Text tools

- Status: accepted
- Date: 2026-12-30
- Supersedes: [ADR 0003](0003-disk-backed-working-documents.md)
- Amends: [ADR 0002](0002-mixed-batch-and-quick-lane.md), [ADR 0004](0004-hermes-sdk-services-and-workbench.md)
- Task link: `condensekit-ux-fixes.md` (CondenseKit UX corrections and Editor removal plan)
- README: [README.md](../../README.md)

## Context

ADR 0003 made the paste workspace a disk-backed working document with immutable
revisions, autosave, conflict handling, history restore and a workdoc source kind
for tasks. That added a second document model, a workdocs data directory, quick
jobs tied to workdoc revisions, and an Editor tab that competed with the task
Workbench. The product needs the original in-place text translation and
proofreading capability without a working-document feature or persistent text
state.

The file/folder add dialogs also lagged behind the web and YouTube dialogs:
they offered only summarize with fixed options and no destination control, and
the empty task list repeated the toolbar's add buttons.

## Decision

- **Remove the Editor and working-document system.** The desktop Editor tab,
  editor component, workdoc API routes and client methods, `workspace.py`
  (`WorkStore`, revisions, `QuickManager`), workdoc quick routes, workdoc source
  kind and workdoc task branches are removed. No code path opens the legacy
  `workdocs/` data directory.
- **Clean persisted queue state.** On startup, queued entries containing a
  retired `workdoc` source are dropped and the cleaned active batch is written
  only when something was removed; other queued tasks are left unchanged. A
  count is logged. Historical run records remain inert history rendered with
  generic source/output fallbacks. Existing files under
  `~/.local/share/condensekit/workdocs/` are not deleted.
- **Restore stateless Text tools.** The workbench has two top-level tabs,
  **Workbench** and **Text tools**. Text tools provides a labelled text box and
  two actions labelled exactly **English<-->German** and **Properly**. Jobs run
  through an in-memory manager in `text_tools.py` using the existing provider
  configuration, support cancellation, and expose
  `POST /text/transform`, `GET /text/transform/{job_id}` and
  `POST /text/transform/{job_id}/cancel`. Empty text and unknown actions are
  validation errors; the manager logs only job id, action, status and word
  counts.
- **Translation and proofreading engine rules.** `English<-->German` puts the
  direction rule in the prompt rather than relying only on the German/English
  heuristic: primarily German goes to English, primarily English goes to
  German, and any other, mixed or uncertain language goes to English. The
  complete translated result is lowercased, including names and Markdown/code
  text. `Properly` reuses the proofreading rules, preserving meaning, language
  and original casing without rephrasing.
- **Text tools UX.** Success replaces the box text in place; failure or
  cancellation leaves the original text untouched with inline errors and live
  status. Both tab panels stay mounted while hidden, so switching tabs preserves
  the box content in memory; reload or backend restart clears it. No task,
  deliverable or file is created. A callback reflects a running text job in the
  Workbench working-status area.
- **Complete all add dialogs.** `TaskOptionsFields` provides the operation
  selector, operation-specific `OperationFields`, and output-folder control with
  helper text, required indicator and optional clear action. Files, folder, web
  and YouTube dialogs share it. Local destinations are blank by default (save
  beside the source), folder choice overrides, and clearing restores blank;
  research requires instructions and a folder with inline validation. Add
  files uses `Add N files`; Add folder uses `Add folder`. Folder access,
  remove-access, refresh listing and truncation warnings remain.
- **One add-action region.** The Workbench toolbar contains only Add files…,
  Add folder…, Add web page… and Add YouTube…. The task-list empty state keeps
  its heading and points to the toolbar instead of repeating buttons.

## Consequences

- ADR 0003 is superseded; working-document data remains on disk untouched but is
  no longer read, written or exposed by the UI.
- ADR 0002 is amended: the quick lane is now the stateless Text tools lane, still
  limited to one interactive request alongside the sequential batch worker,
  with no revision writes and no disk state.
- ADR 0004 is amended: the Workbench UI has Workbench and Text tools tabs and no
  Editor, and all add dialogs expose full task options.
- Text results are intentionally ephemeral: closing or reloading the app or
  restarting the backend discards them. Users copy results out if they want to
  keep them.

## Amendment: Text tools UI consistency and copy action (2026-12-31)

- The translate action is labelled **English ⇄ German** and uses the same
  standard button styling as **Properly**; the earlier exact
  **English<-->German** label and primary button variant are superseded.
- A copy icon button beside the **Text** label copies the complete current box
  content to the clipboard, confirms with a check mark and **Copied** for two
  seconds, and reports clipboard failures inline.
- Selected text in Text tools text boxes keeps a theme-based selection
  highlight overlay visible while the native right-click context menu is open,
  because the host context menu takes focus and hides the textarea's native
  selection highlight. [ADR 0008](0008-ui-consistency-and-selection-preservation.md)
  generalizes this behavior to every plugin text surface and replaces the
  Text-tools-only overlay.
- Historical runs with retired sources or outputs remain readable as generic
  history without offering the removed working-document feature.
