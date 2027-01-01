# CondenseKit for Hermes Desktop

CondenseKit is a private, local-first document workbench for [Hermes Desktop](https://hermesagent.com/docs/developer-guide/desktop-plugin-sdk) 2.6 and later. It summarizes documents to requested lengths, translates and proofreads text, and delegates intelligence analysis and deep research to installed Hermes skills. A persistent task list accepts files, folders, web pages and YouTube transcripts together, and a stateless **Text tools** tab translates or proofreads pasted text in memory.

The workbench is a native workspace tab and settings page. The Python backend runs inside the Hermes gateway. CondenseKit adds no server, account, telemetry, cloud storage or database.

> **Current status:** `v1.0.0-rc.9` release candidate. The executable and script support Ubuntu, Debian and compatible derivatives on Linux x86_64 with a local Hermes backend.

---

## Install with one command

On Ubuntu or Debian (x86_64), run this in a terminal:

```bash
curl -fsSL https://github.com/playa77/condensekit/releases/download/v1.0.0-rc.9/install.sh -o condensekit-install.sh
bash condensekit-install.sh
```

The script:

1. Checks for Ubuntu/Debian x86_64 and the required `curl` or `wget`, `sha256sum` and `mktemp` commands.
2. Downloads the release's `SHA256SUMS` and offline installer executable.
3. Verifies the executable's SHA-256 checksum before executing it.
4. Installs the plugin payload into `$HERMES_HOME/plugins/condensekit` (default `~/.hermes/plugins/condensekit`). It refuses to replace an unrelated directory and replaces an existing CondenseKit installation only with `CONDENSEKIT_FORCE=1`.
5. Runs `hermes plugins enable condensekit` when the Hermes CLI is available. Hermes may ask you to approve the plugin's declared Python dependencies. The script connects Hermes to your terminal so dependency and enable prompts work.
6. Prints the two remaining manual actions: restart/reload Hermes, then enable the **Condense** desktop half under **Capabilities → Plugins**. The graphical switch cannot be changed safely from a shell script.

### Installer options

Set variables on the command line before `bash condensekit-install.sh`:

```bash
curl -fsSL https://github.com/playa77/condensekit/releases/download/v1.0.0-rc.9/install.sh -o condensekit-install.sh

# Replace only an existing CondenseKit installation.
CONDENSEKIT_FORCE=1 bash condensekit-install.sh

# Install files only; do not call the Hermes CLI (for image builds, administrators, etc.).
CONDENSEKIT_NO_ENABLE=1 bash condensekit-install.sh

# Avoid the tool-override prompt in non-interactive terminal sessions.
CONDENSEKIT_YES=1 bash condensekit-install.sh
```

| Variable | Default | Effect |
| --- | --- | --- |
| `HERMES_HOME` | `~/.hermes` | Hermes home whose `plugins/condensekit` receives the files |
| `CONDENSEKIT_FORCE` | `0` | `1` passes `--force`; only a recognized CondenseKit directory can be replaced |
| `CONDENSEKIT_NO_ENABLE` | `0` | `1` skips `hermes plugins enable condensekit` |
| `CONDENSEKIT_YES` | `0` | `1` passes `--no-allow-tool-override` to Hermes's enable command |
| `CONDENSEKIT_VERSION` | release tag of the script | Release tag to download (`v1.0.0-rc.9`) |
| `CONDENSEKIT_BASE_URL` | GitHub release download URL | Alternate release mirror; the same asset names and `SHA256SUMS` are required |

The script does not change Hermes configuration, enable the desktop half, install Hermes, store provider keys or modify another plugin. It requires the Bash and GNU coreutils already present on Ubuntu/Debian.

### Finish setup

After the command completes:

1. Restart or reload the Hermes backend if Hermes asks.
2. Open **Capabilities → Plugins**, rescan if needed, and enable **Condense**. A newly installed unified package's desktop half is opt-in.
3. Click **Condense** in the left sidebar (classic shell) or global rail (redesigned shell), or run **⌘K → Condense: Open workbench**. The workbench opens at `/condensekit` in the workspace.
4. Open **Settings** if you want a CondenseKit-specific provider override. By default, model work uses Hermes's active model provider (for example OpenCode Go), so no duplicate key is required.

The backend is mounted at `/api/plugins/condensekit/*`.

---

## Install through Hermes

With the Hermes CLI and Git installed:

```bash
hermes plugins install playa77/condensekit --enable
```

CondenseKit is not in the Hermes plugin catalog, so Hermes installs it as a custom
Git source and records the checkout for updates. Later releases update with
`hermes plugins update condensekit`. Add `--yes-deps` for a non-interactive
install when you consent to Hermes preparing the declared Python dependencies.

`--enable` enables the agent half. Restart or reload Hermes, then enable the
Condense desktop half under **Capabilities → Plugins** as described in Finish
setup above.

An installation made with `install.sh` is not tracked by Hermes. Migrate it once:

```bash
hermes plugins install playa77/condensekit --enable --force
```

---

## What CondenseKit does

- **One task list.** Add files, folders, URLs or YouTube references, choosing the operation, operation-specific fields and output folder in every add dialog. One run can summarize a folder, translate a page, analyze a report and request research.
- **Folders expand at run time.** Adding a folder records the folder rather than a snapshot of its files. When the run starts, CondenseKit scans its immediate children, sorts them case-insensitively, filters to supported document extensions and excludes generated outputs.
- **Length targets with verification.** Choose any combination of `5x`, `10x`, `20x` and a word target from 20 to 10,000. Length is measured on rendered visible words, not tokens or Markdown syntax. Bounded corrective retries retain the draft closest to the target.
- **Large documents.** Input beyond 60% of the configured context window is split by paragraphs, then sentences, then hard character bounds. Section summaries are synthesized recursively, with a five-level reduce cap.
- **Non-destructive outputs.** Existing summaries, captures and analysis copies are reused or skipped. New deliverables are published atomically and never replace existing files.
- **Stateless Text tools.** A top-level **Text tools** tab transforms pasted text in place with **English ⇄ German** and **Properly**, and copies the full box content with a copy icon button. Jobs run in memory through Hermes's active model provider (or a configured CondenseKit provider override), support cancellation, and keep nothing on disk.
- **Translation and proofreading.** Text tools translate between English and German—primarily German to English, primarily English to German, and any other or mixed language to English with a fully lowercase result—and proofread in the text's own language while preserving meaning and casing. File and web tasks create new deliverable files.
- **Hermes-delegated analysis and research.** Each delegated step launches one headless `hermes` child using installed skills, full tools and a 200-turn cap under your normal Hermes approval policy. Success requires the expected report on disk.
- **Private defaults.** Keys are stored in Hermes profile secret storage, shown only as masked presence and redacted from logs; files are written with private permissions; archives are parsed in memory under size limits.

---

## Requirements

| Requirement | Notes |
| --- | --- |
| Hermes Desktop 2.6+ | Needs the desktop plugin SDK, plugin backend API mount and `@hermes/plugin-sdk` |
| Local Hermes backend v1.1.0+ | Provides the Python plugin SDK, dashboard backend services and managed settings/secrets; delegated child environment is built from the serving profile home (`process_env` is used when available); v1 resolves folder paths on the gateway machine and remote gateways are not supported |
| Linux x86_64 for the release installer | Ubuntu, Debian and compatible derivatives; glibc-based systems |
| OpenAI-compatible model endpoint | Required for summaries, translation, proofreading and topic suggestions |
| `hermes` CLI | Required only for intelligence analysis and deep research |
| Installed skills | `intelligence-analysis` and `deep-research` for their respective operations |
| Optional Exa API key | Improves retrieval from JavaScript-heavy pages; direct fetch remains the fallback |

The Hermes plugin manager installs the declared Python dependencies. Supported Python is 3.11 or later.

---

## Alternative installation methods

### Offline installer executable

Each release ships `condensekit-hermes-<version>-linux-x86_64`, a PyInstaller single-file executable containing Python and the complete plugin payload. It needs no Python or Node installation on the target.

```bash
chmod +x condensekit-hermes-1.0.0rc9-linux-x86_64
./condensekit-hermes-1.0.0rc9-linux-x86_64 --version
./condensekit-hermes-1.0.0rc9-linux-x86_64 info
./condensekit-hermes-1.0.0rc9-linux-x86_64 install
./condensekit-hermes-1.0.0rc9-linux-x86_64 extract /path/to/new-folder
```

`install` accepts `--hermes-home PATH` and `--force`. It installs files only; it does not enable the plugin. The executable is an **installer for the Hermes plugin**, not a standalone workbench or a copy of Hermes.

### Release zip

`condensekit-1.0.0rc9.zip` contains the clean plugin tree under a top-level `condensekit/` directory:

```bash
unzip condensekit-1.0.0rc9.zip -d ~/.hermes/plugins
# Then enable the agent and desktop halves as described above.
```

### From a source checkout

```bash
npm --prefix scripts ci
npm --prefix scripts run build   # regenerate desktop/plugin.js
python3 scripts/package-plugin.py
ln -s "$PWD/dist/condensekit" ~/.hermes/plugins/condensekit
```

`dist/condensekit` excludes `.venv`, `node_modules`, tests and authored UI source and is checked against Hermes's 64 MB desktop-half copy limit. Do not link a development checkout directly into Hermes.

Verify a release download before running it:

```bash
sha256sum -c SHA256SUMS
```

---

## Using the workbench

### Add tasks and run them

1. **Files and folders:** open **Add files…** or **Add folder…** and choose a source folder with **Choose source folder…**. In **Add files…**, select eligible top-level files and press **Add N files**. In **Add folder…**, review the top-level scan explanation and press **Add folder** to process matching files when the run starts; subfolders are not scanned. Both dialogs offer the same task options as web and YouTube: operation, operation-specific fields and an output folder. Leave the output folder blank to save beside the source; choosing a folder overrides it, and **Clear folder** restores the blank default. Research requires instructions and an output folder, and validation explains missing requirements inline. Chosen folders can be removed with **Remove access**.
2. **Web and YouTube:** open **Add web page…** or **Add YouTube…**, enter one or more URLs or video references, choose the operation, operation-specific fields and required output folder, and press **Add task**.
3. **Text tools:** switch to the **Text tools** tab, paste or type text, and press **English ⇄ German** or **Properly**. The result replaces the text box content in place. Use the copy icon button beside **Text** to copy the full box content; it confirms with a check mark and **Copied** before reverting. Nothing is saved, no task is created and no file is written. Switching back to the Workbench keeps the box content while the tab is open; reloading or restarting clears it.
4. **Task settings:** select a task to edit its sources, operation, options and output folder in the inspector and press **Apply changes**. Multi-selection offers bulk operation, output-folder and remove actions when valid for the selected tasks.
5. **Queue while working:** tasks can be reordered, edited, added or removed while a run is active. A run uses a snapshot taken when it starts, so changes apply to the next run.
6. **Clear queue:** **Clear queue** removes every queued task. It clears immediately when none of the queued tasks have failed jobs; if one or more queued tasks have failed jobs, the workbench opens a confirmation dialog over the visible workbench and states what will be removed before clearing. Run history and saved outputs remain available in **Activity**.
7. **Run tasks:** select one or more tasks, then press **Run N tasks**. Only the selected tasks run; unselected queued tasks remain in the queue. Work proceeds sequentially by default. Check **Parallel LLM processing** to run up to 8 model, analysis and research items concurrently; YouTube requests and retrieval connections to the same domain stay globally paced. The compact activity strip and the **Activity** window show progress, per-item results and failures.

The **Activity** window has **Runs** and **Log** tabs and uses the same centered dialog layout as **Settings**. **Runs** combines the active and completed runs in one list with **All**, **Active** and **Failed** filters; selecting a run shows live progress, per-item state, output paths, word counts, word targets, off-target warnings, failed-item recovery, and **Show in folder** actions. Report excerpts, output/report paths and the visible/filtered log each have a copy icon button with **Copied** confirmation. Suggestions appear with their item and never start research. **Retry failed** builds a new task list from failed items only. Completed artifacts remain on disk across cancellation, restart and retry. **Log** shows the searchable backend event stream, including restored diagnostic lines from the rotated local log after restart.

Across every plugin-owned view, selected text stays visibly highlighted while the native right-click context menu is open. Text tools, the YouTube/web URL box, research instructions, logs, excerpts and other selectable text use the same accent-background, contrasting-text highlight style that was approved for Text tools. All plugin dialogs share one header with **Close**, a focus trap, a dimmed scrim over the visible workbench and the same busy-state dismissal rules.

### Operations and accepted inputs

| Operation | Files and folders | Web / YouTube |
| --- | --- | --- |
| Summarize | Selected ratio/word targets; optional analysis; writes beside source or to destination | Fetch/capture, then summarize in destination |
| Translate | New `<stem>.en.md` or `<stem>.de.md`; optional destination | Capture, then create output in destination |
| Proofread | New `<stem>.proofread.md`; optional destination | Capture, then create output in destination |
| Analyze | `<stem>.analysis.md` plus RESEARCH tree | Analyze saved capture |
| Research | With instructions and destination | With instructions and destination, from saved capture |
| Suggest topics | 3–5 numbered questions | 3–5 numbered questions |

The **Text tools** tab offers **English ⇄ German** translation and **Properly** proofreading separately from tasks; it creates no task and writes no file. Both action buttons use the same standard button styling.

An analysis-only run and a research run need no CondenseKit model key because the Hermes child uses its own provider configuration. Summaries with the optional analysis step still need the key for the summary targets.

### Output names and skip policy

| Output | Name and behavior |
| --- | --- |
| Ratio summary | `<stem>.5x.md`, `<stem>.10x.md`, `<stem>.20x.md`; existing output skipped |
| Word summary | `<stem>.<N>w.md`; existing output skipped |
| Web/YouTube capture | `<sanitized title>.txt`; existing non-empty capture reused, never overwritten |
| Analysis copy | `<stem>.analysis.md`, skipped if present; report at `~/RESEARCH/<slug>/08_report/report.md` |
| Research copy | Unique `~/RESEARCH/<slug>/` tree and `<slug>.research.md`; task suffixes avoid overwriting earlier runs |
| Translation | `<stem>.en.md` or `<stem>.de.md`; existing output skipped |
| Proofread | `<stem>.proofread.md`; existing output skipped |

Generated outputs, including legacy daily-numbered files, are excluded from scans. `.source.md` intermediates are neither created nor excluded.

A summarize task can select several targets and intelligence analysis together. Per-item failures do not stop the run. Model authentication failure is the exception: it halts the remaining run because every later model call would fail.

### Folder scanning

- Immediate children only; no recursion.
- Supported extensions: `.txt`, `.md`, `.rst`, `.html`, `.htm`, `.tex`, `.org`, `.adoc`, `.pdf`, `.docx`, `.odt`, `.rtf`, `.epub`, `.fb2`.
- CSV, JSON, XML, YAML, INI, logs and other structured/configuration formats are ignored.
- Files are sorted case-insensitively.
- The scanner never modifies, moves or renames a source.
- Generated outputs, analysis/research copies, translation and proofreading outputs, legacy daily-numbered files and `.draft.md` files are excluded.

### Text tools

The **Text tools** tab transforms pasted text in memory and replaces the box content in place on success. Nothing is written to disk and no task or deliverable is created.

- **English ⇄ German:** primarily German text translates to English, primarily English text translates to German, and any other, mixed or uncertain language translates to English. The complete translated result is lowercased, including names and Markdown or code text.
- **Properly:** corrects spelling, grammar and punctuation in the text's own language, preserves meaning, tone and original casing, and does not rephrase.
- **Copy:** the copy icon button beside **Text** copies the complete current box content to the clipboard and confirms with a check mark and **Copied** for two seconds. Selected text remains visibly highlighted while the native right-click context menu is open, like every other selectable surface in the plugin.
- **Processing and failure:** empty submissions show an inline error. While a job runs, editing and the action buttons are disabled, a busy label and live status are announced, and Cancel is available. Success replaces the box content; failure or cancellation leaves the original text untouched and reports the error inline.
- **Memory only:** the text box content and job state are in memory. Switching between **Workbench** and **Text tools** preserves the box content because both panels stay mounted, but reloading the desktop half or restarting the backend clears it.
- **Chunking and cancellation:** oversized text uses the same context-bounded chunking and cooperative cancellation as task model work.
- **Logging:** logs record only the job id, action, status and word counts; input and result text are never logged.
- **Concurrency:** the quick lane permits one interactive text request alongside the batch worker. With **Parallel LLM processing** unchecked, batch work is sequential; checked runs allow up to 8 concurrent model/analysis/research items alongside the one text request. YouTube requests and same-domain web retrieval stay globally paced in both modes. A running text job is reflected in the workbench status area.

### Analysis and research delegation

Analysis and research use one headless invocation per work item:

```text
hermes chat --query-file - --quiet --oneshot --max-turns 200
```

The prompt is passed on stdin. Full toolsets remain enabled. Analysis and research run under your normal Hermes approval policy: CondenseKit does not pass `--yolo` and does not set `HERMES_YOLO_MODE`, `HERMES_ACCEPT_HOOKS` or other approval-bypass switches. The child receives a scrubbed Hermes environment for the serving profile (including its `HERMES_HOME`), so it loads that profile's own configuration and secrets. Unattended runs may therefore have tool calls denied unless you configure Hermes approvals or the command/tool allowlist for the installed skills and tools. Denial errors point to Hermes approval configuration.

The prompt names the skill, source path with its kind, the run slug and exact report path; it forbids questions and requires inferred assumptions to be labelled. The analysis prompt treats the supplied source as primary evidence and starting point, not the entire evidence base, and grants full collection authority under normal network etiquette. A successful exit is insufficient by itself: the expected `08_report/report.md` must exist before the copy is published.

Child output is streamed to the redacted log. Failures include the exit status, a bounded output tail and a pointer to Hermes session browsing. Cancellation sends `SIGTERM` to the child process group, waits five seconds, then sends `SIGKILL`. On Linux the child also receives a parent-death signal.

Nothing research-related starts before the user clicks **Run N tasks**. **Suggest topics** makes one model call and stops.

### Cancellation, restarts and concurrency

- Cancellation is cooperative: checked before each item and target, inside chunk loops, before model retries, inside HTTP backoff and politeness waits in slices no longer than 0.25 seconds, and inside folder scanning.
- **Parallel LLM processing** is opt-in per run (the checkbox setting is persisted; the run body can override it) and caps at 8 concurrent items. Items sharing a source/output target serialize; YouTube title/caption requests and same-domain web retrieval are paced globally across threads and processes.
- In-flight model requests are bounded by the configured timeout. HTTP work is not aborted mid-flight by an artificial thread kill.
- Cancelling a Hermes step terminates its whole process group.
- Output already written is never deleted by cancellation or retry.
- A runner lease in plugin data prevents two Hermes gateway processes from running tasks at once.
- On restart, a previously running run is marked **interrupted**. Completed outputs remain and are skipped on the next attempt. Runs never restart automatically, avoiding unexpected spending.
- Text tools content and jobs are in memory only; reloading the desktop half or restarting the backend clears them. Cancelling a text transform leaves the text box unchanged.

---

## Settings and provider configuration

Open **Settings** in the workbench or **Settings → Plugins → CondenseKit**. Non-secret configuration is stored in Hermes plugin settings and provider/Exa keys are stored as declared secrets in the active Hermes profile ($HERMES_HOME/.env). Keys are write-only: responses return only masked presence, there is no reveal action, and values are redacted from logs. A Settings save merges edited fields and preserves unrelated values such as last URLs and folder selections. Validation failures keep the dialog open and the previous valid configuration intact.

By default, model requests use Hermes's active model provider through the Hermes plugin LLM service (for example OpenCode Go configured with `OPENCODE_GO_API_KEY` in the Hermes profile). No separate CondenseKit provider key is required. **Settings** shows the effective provider and model as **Current inference provider**; with no override key stored it selects **Inherit from Hermes** rather than presenting a CondenseKit provider as active. The CondenseKit provider profiles below are optional overrides: when the selected override provider has a stored key, it is used; otherwise model work inherits Hermes's active provider. The workbench shows which route is in use and does not warn about an unrelated provider key.

On first load, if Hermes plugin settings have no CondenseKit configuration and a legacy `~/.config/condensekit/config.json` exists, CondenseKit validates and migrates it once into Hermes settings and secrets, then removes the legacy file so keys do not remain in plain JSON.

| Setting | Default | Validation |
| --- | --- | --- |
| Inference provider | Inherit from Hermes | Uses Hermes’ active provider when available; storing a CondenseKit key for `openrouter` or `opencode_go` overrides it |
| OpenRouter base URL | `https://openrouter.ai/api/v1` | HTTPS; HTTP only for loopback |
| OpenRouter model | `z-ai/glm-5.3-flash` | Vendor-prefixed with exactly one slash namespace |
| OpenCode Go base URL | `https://opencode.ai/inference/go/openai/v1` | HTTPS; HTTP only for loopback |
| OpenCode Go model | `glm-5.3-flash` | Bare identifier, no slash |
| Context window tokens | `32000` | 4,096–1,000,000 |
| Ratio tolerance | `15%` | 5–50% |
| Maximum ratio retries | `2` | 0–5 |
| Request timeout | `300` seconds | 10–600 seconds |
| Parallel LLM processing | `false` | Boolean; opt-in up to 8 concurrent batch model/analysis/research items |
| Exa API key | empty | Optional; stored in Hermes secrets; write-only, masked and redacted |
| Hermes CLI command | `hermes` | Non-empty executable path or command with arguments |

Each provider profile keeps its own label, base URL, API key and model identifier and acts as an optional CondenseKit override. Model identifiers are not shared between gateways. Configuration schema version 1 data migrates on load, including a legacy single ratio/model and known stale OpenCode Go URLs.

When a CondenseKit override key is stored, model requests use `POST {base_url}/chat/completions` directly with that profile. Otherwise requests run through Hermes's host-managed LLM service and its active model provider.

Override model requests use `POST {base_url}/chat/completions`, bearer authorization, JSON content, `User-Agent: condensekit/1.0`, temperature `0.2` and `reasoning_effort: "low"`. OpenCode Go override requests carry a session header that is stable within a run and fresh for each new run.

Retry policy:

- HTTP 401/403: no retry; fail the item and halt the remaining run.
- HTTP 429 or 5xx: up to three retries after 1, 2 and 4 seconds; `Retry-After` is honored up to 30 seconds.
- Connection failure or timeout: up to two retries.
- Empty model content: retried once.
- Malformed payloads and other non-2xx statuses: no retry.

Web fetching uses browser headers, follows redirects, supports HTML/XHTML, plain text and PDF, attempts at most three times with 10- and 30-second waits on throttling/5xx, and falls back from Exa on any Exa failure. Retrieval connections to the same normalized domain are globally serialized and paced across threads and processes with a shared per-domain stamp (one in-flight connection and a 2-second start gap); different domains can proceed concurrently. YouTube title and caption requests use a shared cross-process politeness stamp with a 20-second global gap, prefer a manual English track, and save timestamp-free cleaned paragraphs.

---

## Local files and privacy

| Data | Location | Notes |
| --- | --- | --- |
| Configuration | Hermes plugin settings (`plugins.entries.condensekit.settings.config`) | Non-secret version 2 settings; no API keys |
| Provider and Exa keys | Active Hermes profile secret storage (`$HERMES_HOME/.env`) | Declared secrets `CONDENSEKIT_OPENROUTER_API_KEY`, `CONDENSEKIT_OPENCODE_GO_API_KEY`, `CONDENSEKIT_EXA_API_KEY`; write-only and redacted |
| Legacy config | `~/.config/condensekit/config.json` | Read once during migration; keys are moved to Hermes storage and the legacy file is removed |
| Diagnostic log | `~/.local/state/condensekit/app.log` | Rotating 2 MiB × 3; redacted; file mode `0600` |
| Task state and runs | `~/.local/share/condensekit/batches/` | Private; no API keys |
| Legacy working-document data | `~/.local/share/condensekit/workdocs/` | Retained untouched from earlier releases; no longer read or written |
| Runner lease | `~/.local/share/condensekit/runner.lock` | Cross-process run exclusion |
| YouTube politeness stamp | `~/.cache/yttget/last-request` | Shared with compatible tools; 20-second global gap |
| Web politeness stamps | `~/.cache/condensekit/web-politeness/` | Per-domain shared locks and timestamps |
| Analysis/research audit trees | `~/RESEARCH/<slug>/` | Full child output; report at `08_report/report.md` |
| Plugin installation | `$HERMES_HOME/plugins/condensekit` | Installed code, manifests and built desktop half |

Runtime directory overrides for development/tests: `CONDENSEKIT_LOG_PATH`, `CONDENSEKIT_DATA_DIR`, `CONDENSEKIT_CACHE_DIR`, `CONDENSEKIT_RESEARCH_DIR`, `CONDENSEKIT_DEBUG`. `CONDENSEKIT_CONFIG_PATH` overrides the legacy migration path and is intended for development and tests.

### Security properties

- No telemetry, analytics, account system, cloud storage or database.
- Document content leaves the machine only for the selected model endpoint, optional Exa retrieval, the target site/YouTube, or the Hermes child selected by the user.
- Provider and Exa keys are write-only: they are never included in bootstrap/settings responses or logs. Only masked presence and a short suffix are returned; there is no reveal action.
- Every log handler redacts registered configured keys, bearer tokens, common key/token parameter forms and keys rotated into the running process.
- A corrupt configuration is never silently reset. The tab shows the error and offers an explicit reset that discards the unreadable configuration and stored keys.
- Outputs use hidden, private temporary files and atomic publication. Existing deliverables are not replaced.
- Archive formats are parsed in memory with entry-count, per-entry size, total uncompressed size and compression-ratio limits. PDF encryption, DRM-protected ebooks and empty extraction fail per item.
- Extraction libraries do not invoke external converter binaries. XML parsing disables external entities/network access.
- The plugin backend inherits the OS permissions of the Hermes gateway. Folder choices and pickers are desktop-user choices; chosen folder access can be released from the Add files and Add folder dialogs. The backend still enforces destination existence, sanitized names and non-overwriting writes.
- A loaded Hermes plugin is trusted local code. Hermes plugin enable switches and Python dependency consent remain user decisions.

This release targets a local backend. On a remote Hermes gateway, a path chosen on the desktop resolves on the gateway machine and is not translated or uploaded.

---

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Installer stops with unsupported OS/architecture | Release executable is Linux x86_64 for Ubuntu/Debian and compatible derivatives. Use a source install on other platforms. |
| Checksum verification failed | Do not run the download. Re-run the official release URL; the executable and `SHA256SUMS` did not match. |
| Installer refuses to overwrite | An existing CondenseKit install is present. Re-run with `CONDENSEKIT_FORCE=1`; unrelated directories are never replaced. |
| `hermes plugins enable` failed or prompted | Run `hermes plugins enable condensekit` in a terminal, approve declared dependencies, then restart/reload Hermes. For Git installs use `hermes plugins install playa77/condensekit --enable --yes-deps` when you consent to dependencies. |
| Condense UI is not visible | Enable both halves: agent half through Hermes plugins, desktop half under **Capabilities → Plugins**. Restart/reload or rescan after installing/updating. The workbench entry is the **Condense** row in the sidebar/global rail; the command palette and `mod+alt+shift+c` are secondary entry points. |
| Backend routes return 404 | The agent half is not enabled for the selected agent, routes mounted before installation, or the backend has not restarted. |
| No `hermes` command found | Add Hermes's CLI to PATH or enable CondenseKit through Hermes itself. Model features work without it; analysis and research do not. |
| Analysis/research says report missing or approval denied | The child exited without writing the required report, or your normal Hermes approval policy denied a tool call. Check the installed skill, configure Hermes approvals or the command/tool allowlist, and inspect the named Hermes session. |
| Model calls fail with 401/403 | Check Hermes's active model provider credentials, or a stored CondenseKit override key in Settings. Authentication failures halt the whole run and are not retried. |
| Text tools shows an error | The error explains the cause inline and the text box is left unchanged. Check Hermes's active model provider (or a CondenseKit override key) and Settings, then try again. |
| Text tools says its backend is not loaded / Not Found | The running Hermes gateway still has an older plugin backend loaded. Restart it with `hermes gateway restart`, then reopen/reload Hermes Desktop. |
| Text tools content disappeared after reload or restart | Text tools keeps the box content in memory only; reloading the desktop half or restarting the backend clears it. |
| Desktop plugin import error after editing | Rebuild `desktop/plugin.js` with `npm --prefix scripts run build` and use a clean packaged tree. Only SDK and React imports are allowed. |
| Need a fresh configuration | Use the explicit reset in the workbench after reading the corrupt-configuration warning. This discards stored keys in the active Hermes profile. |

---

## Development

```bash
uv venv .venv
uv pip install --python .venv/bin/python -e '.[dev]'
.venv/bin/python -m pytest -q
.venv/bin/ruff check condensekit_plugin tests dashboard scripts installer
.venv/bin/mypy condensekit_plugin

npm --prefix scripts ci
npm --prefix scripts run build   # regenerate desktop/plugin.js from desktop/src
npm --prefix scripts run check   # verify runtime import allowlist and bundle shape
npm --prefix scripts test
```

Release artifacts are built on Linux x86_64:

```bash
.venv/bin/python scripts/build-release.py
```

That command rebuilds the desktop bundle, assembles the clean plugin tree, writes the plugin zip, embeds it into the PyInstaller executable, copies `install.sh`, and generates checksums in `dist/release/`. Build directories and artifacts are ignored by Git.

### Repository map

```text
plugin.yaml                 Hermes unified package manifest (SDK, config schema, secrets)
__init__.py                 Hermes SDK Plugin entry point
install.sh                  Ubuntu/Debian one-command bootstrap (release asset)
dashboard/
  manifest.json             Hermes plugin API manifest
  plugin_api.py             mount adapter exporting dashboard_backend
condensekit_plugin/
  api.py, service.py        router factory and composition root
  config.py, paths.py       Hermes settings/secrets adapter, legacy migration, locations
  logging_setup.py, redaction.py
  extraction.py             in-memory extraction and immediate-child scanning
  acquisition.py            web/Exa/YouTube acquisition and capture reuse
  words.py, chunking.py     visible-word counts and context-bounded chunking
  llm.py, engine.py         transport, retries, summaries and transforms
  hermes_delegate.py        headless child contract, report verification and approval errors
  text_tools.py             in-memory text-transform jobs for Text tools
  batch_store.py, runner.py persistent task planning and sequential/parallel execution
  naming.py, output.py      output allocation and atomic publication
desktop/src/                authored React/JSX UI source (Workbench + components)
desktop/plugin.js           generated, committed Hermes ESM bundle
installer/                  source of the offline PyInstaller installer
scripts/
  package.json              frontend build/test tooling (no root Node manifest)
  package-plugin.py         clean install tree, 64 MB check
  build-release.py          release zip, executable, install.sh, SHA256SUMS
  build-desktop.mjs         esbuild bundle
  check-bundle.mjs          bundle/import surface check
tests/                      Python, shell-installer and frontend-helper tests
docs/condensekit.md         clean-room product requirements
docs/adr/                   host-substitution and extension decisions
docs/releases/              release notes and verification records
```

### Architecture decisions

- [ADR 0001](docs/adr/0001-hermes-plugin-host.md): Hermes is the presentation and packaging host; no PySide window or standalone workbench executable.
- [ADR 0002](docs/adr/0002-mixed-batch-and-quick-lane.md): persistent mixed task list, sequential worker and one separate quick lane; amended by ADR 0005 so the quick lane is stateless Text tools only and by ADR 0007 for opt-in bounded parallel batch execution.
- [ADR 0003](docs/adr/0003-disk-backed-working-documents.md): disk-backed working documents; superseded by ADR 0005.
- [ADR 0004](docs/adr/0004-hermes-sdk-services-and-workbench.md): Hermes SDK Plugin + dashboard backend, per-profile bound services, Hermes-managed settings/secrets, profile-scoped child environment, and the integrated Workbench UI; amended by ADR 0005 for the Workbench and Text tools tabs.
- [ADR 0005](docs/adr/0005-remove-editor-and-stateless-text-tools.md): removal of the Editor and working-document system, stateless Text tools, shared task options in all add dialogs and a single add-action toolbar.
- [ADR 0006](docs/adr/0006-host-model-provider-fallback.md): use Hermes's active model provider through the plugin LLM service by default, with CondenseKit provider keys as optional overrides.
- [ADR 0007](docs/adr/0007-global-pacing-and-optional-parallel-batches.md): global 20-second YouTube pacing, same-domain web retrieval pacing and opt-in bounded parallel batch execution.

The desktop bundle is plain ESM using `jsx()`/`jsxs()` because Hermes loads disk plugins uncompiled. Runtime imports are limited to `@hermes/plugin-sdk`, `react` and `react/jsx-runtime`. Styles use Hermes theme variables, not literal colors. Timers, listeners and injected styles are owned by the plugin context so disable/hot-reload cleans them up.

### Tests and release gates

CI runs on Ubuntu with Python 3.12 and Node 22:

- Backend tests cover extraction fixtures, malformed/DRM/encrypted/bounded archives, folder scanning, capture reuse and politeness stamps, model retry classes and request shape, visible-word counting, chunking, config migration/permissions/redaction, atomic output, in-memory text-tool jobs and cancellation, startup cleanup of retired queued tasks, task planning/partial failure/cancellation/leases, a stub Hermes executable, API route contracts, release installer internals and the shell install script via a local HTTP mirror.
- Frontend tests cover validation, operation eligibility, local and web task options, settings payloads, error parsing and log merging. Bundle checks enforce the import surface and absence of literal colors/JSX.
- Live model, Exa, YouTube and installed-skill calls are intentionally opt-in and excluded from CI because they require credentials and spend money.

---

## Release artifacts

A release tag such as `v1.0.0-rc.9` publishes:

| Asset | Description |
| --- | --- |
| `install.sh` | One-command bootstrap for Ubuntu/Debian x86_64 |
| `condensekit-hermes-1.0.0rc9-linux-x86_64` | Offline single-file installer executable with embedded payload |
| `condensekit-1.0.0rc9.zip` | Clean plugin tree with top-level `condensekit/` |
| `SHA256SUMS` | SHA-256 checksums for the other assets |

Release notes live in [docs/releases](docs/releases). Candidate and final tags are immutable; fixes ship as a new candidate.

---

## Scope and known limits

- CondenseKit is a Hermes plugin. There is no standalone PySide application, standalone workbench binary or bundled Hermes.
- v1 supports a local Hermes backend only.
- Processing is sequential unless **Parallel LLM processing** is checked; parallel runs cap at 8 concurrent batch model/analysis/research items, with YouTube requests and same-domain web retrieval globally paced. One interactive Text tools request may overlap batch work.
- No built-in general Markdown viewer or editor, no OCR, no DRM removal, no recursive folder scan, no cloud sync, no cost cap or billing meter, and no multi-user access control.
- Model, Exa, YouTube and installed-skill quality and behavior follow the configured external services and installed Hermes skills.
- Release verification uses deterministic fixtures, mocked transports, a stub Hermes executable, local server tests and real installer execution. A graphical Hermes Desktop launch and live external calls are not part of automated CI.
- The installer executable is dynamically linked to the system C library and targets Linux x86_64.

## License

MIT. See [LICENSE](LICENSE). The product requirements in [docs/condensekit.md](docs/condensekit.md) are a clean-room specification; this implementation shares no source with the reference application.
