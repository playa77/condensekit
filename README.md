# CondenseKit for Hermes Desktop

CondenseKit is a private document workbench for [Hermes Desktop](https://hermesagent.com/docs/developer-guide/desktop-plugin-sdk) 2.6 and later. It turns documents, folders, web pages, YouTube transcripts and pasted text into Markdown at requested lengths, translates and proofreads text, and delegates intelligence analysis and deep research to installed Hermes skills.

This repository is a complete Hermes plugin implementation of the clean-room product specification in [docs/condensekit.md](docs/condensekit.md). The workbench opens as a native workspace tab; Hermes continues to own agents, models, the window and the theme.

## What it does

- **Mixed batch queue.** Add files, whole folders, URLs, YouTube references and working documents in any combination. Each entry has an operation and its own options. One batch may summarize a folder, translate a URL, proofread a report and request research without switching modes.
- **Folder recipes.** Adding a folder records the folder, not a list of files. At run time CondenseKit takes its immediate children only, whitelists supported documents, excludes generated outputs and skips work whose output already exists.
- **Length targets.** Choose any combination of `5x`, `10x`, `20x` and an absolute word target from 20 to 10,000. Length is verified on rendered visible words; bounded corrective retries keep the closest draft.
- **Large documents.** Oversized input is chunked by paragraphs, then sentences, then hard splits. Section summaries are synthesized recursively within the configured context window.
- **Translation and proofreading.** File batch entries create non-destructive outputs. The quick editor transforms the current working document and saves every result as a revision that is always on disk.
- **Web and YouTube.** Direct fetching with browser headers, bounded retries and optional Exa contents retrieval; capture-once reuse in the destination folder. YouTube transcripts use manual tracks when available and share a politeness stamp.
- **Hermes-delegated work.** Analysis and deep research run through one headless `hermes` child per step, using full tools and installed skills. The expected report must exist after exit. Cancellation terminates the child's process group.
- **Durable text editing.** The paste/editor workspace is not an in-memory buffer. Pasted text and all edits live in a disk-backed working document under plugin data. Original source files are never modified.

## Requirements

- Hermes Desktop 2.6+ with the desktop plugin SDK and the plugin backend API mount.
- A **local** Hermes backend. The folder picker runs on the desktop machine, while the backend reads paths; v1 intentionally does not reinterpret local paths on a remote gateway.
- An API key and model for an OpenAI-compatible endpoint when summarization, translation, proofreading or topic suggestions run.
- The `hermes` CLI for analysis and research, plus the installed `intelligence-analysis` and `deep-research` skills for those delegations.
- Python 3.11+ in the Hermes runtime. Hermes installs the plugin's declared Python dependencies through its plugin package manager.
- Optional: an Exa API key for cleaner JavaScript-heavy page retrieval.

No CondenseKit server, account, telemetry or database is used.

## Install

This repository is a **unified Hermes plugin package**: `plugin.yaml` and `dashboard/` provide the agent-side backend, and `desktop/plugin.js` is the already-built desktop half. Installed users do not need Node.js; release archives ship the built `desktop/plugin.js`.

### Release candidate executable (Linux x86_64)

Download the `condensekit-hermes-<version>-linux-x86_64` executable and its checksum from the GitHub release, then:

```bash
chmod +x condensekit-hermes-1.0.0rc1-linux-x86_64
./condensekit-hermes-1.0.0rc1-linux-x86_64 --version
./condensekit-hermes-1.0.0rc1-linux-x86_64 info
./condensekit-hermes-1.0.0rc1-linux-x86_64 install
```

The executable is a self-contained offline **installer** that carries the complete plugin payload, not a standalone copy of Hermes. It writes to `$HERMES_HOME/plugins/condensekit` by default (`--hermes-home PATH` overrides), refuses to replace an existing installation unless `--force` is given, and only ever force-replaces a directory identified as CondenseKit. `extract DESTINATION` unpacks without installing. It never enables the plugin or changes Hermes config, dependencies or keys; follow its printed next steps.

### Build the plugin from source

Building this checkout requires Node.js. To build from source:

1. Build the small install tree. This keeps `.venv`, `node_modules`, tests and authored UI source out of the package Hermes copies:

   ```bash
   npm ci && npm run build
   python3 scripts/package-plugin.py
   ```

   `dist/condensekit` contains the backend, `desktop/plugin.js`, manifests, README and dependency declarations, and is checked against Hermes's 64 MB desktop-half limit.

2. Place that directory where Hermes discovers it, for example:

   ```bash
   ln -s "$PWD/dist/condensekit" ~/.hermes/plugins/condensekit
   ```

   A normal `hermes plugins install`/update of a packaged release works the same way; install from the packaged tree rather than copying only `plugin.js`. Do not link a development checkout with its virtualenv and `node_modules` directly into Hermes.

3. Enable the agent-side plugin for the agent that will serve the tab. The backend routes mount only when `condensekit` is in the `plugins.enabled` allow-list. Hermes's plugin UI/CLI prompts for consent to install the declared Python dependencies.
4. Restart or reload the Hermes backend when Hermes asks, then open **Capabilities → Plugins**, rescan if needed, and enable the **Condense** desktop half. Both switches default to off for a newly installed unified package.
5. Run **⌘K → Condense: Open workbench** (or the registered keyboard shortcut). The workbench opens as a tab in the main workspace.

For linked development checkouts, edits to `desktop/src/` are not live until `npm run build` regenerates `desktop/plugin.js`. Hermes watches and reloads the linked package's built file.

The backend is available at `/api/plugins/condensekit/*`, for example `GET /api/plugins/condensekit/bootstrap` and `GET /api/plugins/condensekit/status`.

## Use

### Build a batch

1. Open **Condense** from the command palette.
2. Under **Files and folders**, grant a folder with the native picker, select documents, or add the whole folder. Only immediate children are shown; JSON, CSV, XML and configuration formats are not document sources.
3. For URLs or YouTube, enter one or more references and choose a destination folder for captures and outputs.
4. For pasted text, create or open a working document.
5. Pick an operation, set its targets or instructions, and choose **Add to batch**. Repeat to mix operations and source kinds.
6. **Run batch** snapshots the queue and starts it. Entries can be reordered or removed only while no run is active.

The activity panel follows the run, shows per-item status and output paths, and offers **Retry failed**, which builds a new batch from just the failed sources. Existing successful outputs are skipped on a later start. Cancelling stops between bounded steps and never deletes an output already written.

### Operations and input types

| Operation | Files / folder recipe | Web / YouTube | Working document |
| --- | --- | --- | --- |
| Summarize | Selected targets, outputs beside source or in an optional destination | Captures the page/transcript, then summarizes | Daily numbered Markdown in the destination |
| Intelligence analysis | `<stem>.analysis.md` plus a RESEARCH tree | From the saved capture | Saves a daily `.txt`, then analyzes it |
| Deep research | With instructions and a destination | From the saved capture | Saves a daily `.txt`, then researches it |
| Suggest topics | 3–5 numbered questions | 3–5 numbered questions | 3–5 numbered questions |
| Translate / proofread | New `.en.md`, `.de.md` or `.proofread.md` below the source or destination | New output file from the capture | Queued transform creates a new working-document revision |

A summarize entry can include intelligence analysis. An analysis-only batch and a research batch do not need a CondenseKit API key; the Hermes child uses its own provider configuration. Topic suggestions never start research.

### Quick translation and proofreading

Open a working document in the lower panel. **Translate** supports automatic direction (mostly German → English, mostly English → German, mixed → English) and explicit English or German targets. Repeated translation is ordinary back-and-forth work; **Proofread** corrects spelling, grammar and punctuation without rewriting.

Before an action, the current editor text is saved. The result is written as another revision on disk before the editor switches to it. If the document changed while the action was running, the result becomes a proposed revision and is not forced over the newer edit: apply or discard it explicitly. Earlier revisions remain available and **Restore** creates a new revision containing the older text. The quick lane handles one transform at a time and does not wait behind the batch worker; the batch remains strictly sequential.

Working documents live in plugin data, not in the user's source folder. They contain full text history, so remove documents you no longer want retained. Quick actions do not automatically write a deliverable; batch processing or copying text out is the explicit export path.

### Output and skip rules

- Ratio and word summaries: `<stem>.5x.md`, `<stem>.10x.md`, `<stem>.20x.md`, `<stem>.<N>w.md`. Existing outputs are skipped.
- Paste summaries: `YYYY-MM-DD-NNN.md`, allocated at write time, one above the highest same-day sequence, never skipped.
- Captures: `<sanitized title>.txt`; an existing non-empty capture is reused rather than overwritten. Deleting it forces a refresh.
- Analysis: `<stem>.analysis.md`, skipped if present; full report under `~/RESEARCH/<slug>/08_report/report.md`.
- Research: unique audit tree under `~/RESEARCH/<slug>/`, report copied as `<slug>.research.md`. Batch runs allocate suffixes rather than overwriting earlier audit trees.
- Translation/proofreading: `<stem>.en.md`, `<stem>.de.md`, `<stem>.proofread.md`.
- Generated outputs and daily files are excluded from scans. Withdrawn `.source.md` intermediates are neither produced nor excluded.

Outputs are written with private temporary files and atomic publication. New deliverables never replace existing files.

## Settings

Open **Settings** in the workbench or **Settings → Plugins → CondenseKit**. Settings expose the active provider, each provider's base URL, model identifier and masked write-only key, context window, tolerance, retries, timeout, Exa key and Hermes command. Encrypted HTTPS is enforced except loopback HTTP. Model identifier shape is checked per preset. A key can be revealed only through an explicit action and is never included in bootstrap/settings responses or logs.

Defaults:

| Provider | Base URL | Model |
| --- | --- | --- |
| OpenRouter | `https://openrouter.ai/api/v1` | `z-ai/glm-5.3-flash` |
| OpenCode Go | `https://opencode.ai/inference/go/openai/v1` | `glm-5.3-flash` |

Settings and logs follow the PRD's XDG locations:

- `~/.config/condensekit/config.json`, mode `0600`, directory `0700`
- `~/.local/state/condensekit/app.log`, rotating 2 MiB × 3
- `~/.local/share/condensekit/` for batch state and working-document revisions
- `~/.cache/yttget/last-request` for the shared YouTube politeness stamp
- `~/RESEARCH/` for full analysis/research trees

Environment overrides used by development and tests: `CONDENSEKIT_CONFIG_PATH`, `CONDENSEKIT_LOG_PATH`, `CONDENSEKIT_DATA_DIR`, `CONDENSEKIT_CACHE_DIR`, `CONDENSEKIT_RESEARCH_DIR`, `CONDENSEKIT_DEBUG`.

## Privacy and security

- No telemetry, analytics, cloud storage or database.
- Source content leaves the machine only for the provider, Exa (if enabled), the target page/YouTube, or the Hermes child selected by the user.
- Keys are stored in the private config file, masked in the UI and scrubbed from every log record, including bearer tokens and keys rotated after startup.
- Working documents and revisions are private plugin data. Batch state contains source paths and settings, not API keys.
- Archives are parsed in memory with entry-count, size and compression-ratio limits. PDFs with encryption, DRM-protected ebooks and empty extraction fail per item.
- A batch worker holds an inter-process lease, so two gateway processes cannot run batches at once. A backend crash marks the run interrupted and never auto-restarts spending.
- Hermes child cancellation sends `SIGTERM` to its process group, waits five seconds, then sends `SIGKILL`; on Linux the child also receives a parent-death signal.

## Development

```bash
uv venv .venv
uv pip install --python .venv/bin/python -e '.[dev]'
.venv/bin/python -m pytest -q
.venv/bin/ruff check condensekit_plugin tests
.venv/bin/mypy condensekit_plugin

# Linux x86_64 release artifacts: executable installer, plugin zip, SHA256SUMS
.venv/bin/python scripts/build-release.py

npm ci
npm run build       # regenerate desktop/plugin.js
npm run check       # verify bundle and runtime import allowlist
npm test
```

Layout:

```text
plugin.yaml                 Hermes unified-package manifest
__init__.py                 no-op agent plugin registration
dashboard/
  manifest.json             Hermes dashboard/desktop API manifest
  plugin_api.py             mount adapter exporting router
condensekit_plugin/         Python backend (no Hermes-private imports)
  config.py, paths.py       private config, migration, locations
  extraction.py             in-memory document extraction and folder scan
  acquisition.py            polite web, Exa and YouTube acquisition
  words.py, chunking.py     visible-word and context-budget primitives
  llm.py, engine.py         transport, summarization and transforms
  hermes_delegate.py        headless child contract and report verification
  workspace.py              revisioned working documents and quick lane
  batch_store.py, runner.py persistent batch planning and sequential execution
  service.py, api.py        composition root and FastAPI routes
desktop/src/                authored React/JSX UI source
desktop/plugin.js           generated, committed Hermes ESM plugin
installer/                  PyInstaller offline installer source
scripts/                    desktop build, bundle-import checks, clean package and release assembly
tests/                      Python and browser-independent UI tests
docs/adr/                   host-substitution and batch decisions
docs/releases/              release-candidate notes and verification record
docs/condensekit.md         product requirements
```

No JSX or relative imports are allowed in `desktop/plugin.js`. The generated file imports only `@hermes/plugin-sdk`, `react` and `react/jsx-runtime`; Hermes supplies those modules. UI colors come from Hermes theme variables.

## Scope and known limits

- Presentation and packaging are Hermes-hosted instead of a standalone PySide6/PyInstaller application (see [ADR 0001](docs/adr/0001-hermes-plugin-host.md)).
- v1 is local-backend only. Files and outputs on a remote gateway are not proxied from the desktop.
- Processing is intentionally sequential. The only overlap is one quick editor request alongside the batch's current request (see [ADR 0002](docs/adr/0002-mixed-batch-and-quick-lane.md)).
- There is no built-in general Markdown viewer/editor, preview pane, OCR, DRM removal, recursive scanning, cloud sync, cost cap or usage metering.
- Live model, Exa, website and Hermes-skill tests are opt-in and are not run by CI. CI covers deterministic extraction, HTTP/caption fixtures, a stub Hermes executable, state-machine and API tests, and frontend bundle checks.
- The Hermes headless child contract depends on the installed CLI accepting `chat --query-file - --quiet --oneshot --yolo --max-turns 200`. A missing CLI or report is reported with the exit status, bounded output tail and a session-browsing hint.

## License

MIT. See [LICENSE](LICENSE). The product requirements in `docs/condensekit.md` are a clean-room specification; this implementation shares no source with the reference application.
