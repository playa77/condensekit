# condensekit — Clean-Room Product Requirements Document

| Field | Value |
| --- | --- |
| Document ID | DC-PRD-001 |
| Version | 1.0.0 |
| Date | 2026-12-29 |
| Status | Approved |
| Analysis method | Software architecture analysis (codebase reverse engineering) |
| Source revision | `a92a2a2` on branch `fix/reasoning-effort-and-timeout`, package version 1.2.0, 433 tests passing |
| Classification | Clean-room architecture and requirements specification |

## Revision History

| Version | Date | Author | Summary of Changes |
| --- | --- | --- | --- |
| 1.0.0 | 2026-12-29 | Hermes (architecture analysis) | Initial clean-room PRD derived from the repository at the stated revision. |

**Clean-room notice.** This document specifies behavior, architecture, and integration contracts in natural language. It contains no source code samples, no private implementation identifiers, and no line-level derivative detail from the reference codebase. Where the analysis cites repository files, they appear only in the evidence ledger as pointers to the evidence, not as implementation instructions. All diagrams are Mermaid; no ASCII art is used.

**How to read this document.** Requirements use the word "shall" for mandatory behavior and "may" for optional behavior. Evidence labels are defined in §1.4. Every functional and non-functional requirement carries an evidence reference such as *(E-012)*; the ledger in §11 states whether each claim is observed, reported, inferred, or unknown. Section 13 states the boundary to neighboring engineering skills: this document stops at requirements and design.

**Related project documents.** [System Design Document](Design%20Document.md) · [Technical Specification](Technical%20Specification.md) · [v1.2 source layer and actions design](superpowers/specs/2026-12-12-v1.2-source-layer-and-actions-design.md) · [YouTube transcript source design](superpowers/specs/2026-12-05-youtube-transcript-source-design.md)

---

## 1. Scope, Method, and Confidence

### 1.1 Purpose

This PRD is the clean-room baseline for an independent implementation, rewrite, or major evolution of condensekit. It describes what the product does, how its layers fit together, what its external contracts are, and what constraints protect the user's documents and secrets. It is written so a new codebase can be built from it without copying the reference implementation.

### 1.2 System under analysis

| Attribute | Value | Evidence |
| --- | --- | --- |
| Product | condensekit | E-001 |
| Category | Single-user desktop document condensation workbench | E-001, E-005 |
| Primary platform | Ubuntu Linux, x86_64 desktop | E-034 |
| Stack | Python 3.12–3.13, PySide6 (Qt 6) | E-001, E-034 |
| External services | OpenAI-compatible chat-completions endpoint (OpenRouter or OpenCode Go presets); optional Exa contents service; target websites; YouTube endpoints; local Hermes CLI for delegated actions | E-013, E-015, E-016, E-020, E-022 |
| Persistent state | Local JSON configuration, local log file, user-folder Markdown and text outputs, `~/RESEARCH/` trees, one shared politeness stamp file | E-003, E-011, E-017, E-020, E-032 |
| Database | None | E-005, E-020 |
| Packaging | One-file self-contained executable plus an optional desktop launcher template | E-033 |
| Package version at analysis | 1.2.0 | E-025 |

### 1.3 Surfaces included and excluded

**Included.** Every application module (presentation, orchestration, source layer, acquisition, processing engines, model transport, Hermes integration, configuration, observability, packaging), the test suite, the project's design documents, specification documents, release notes, and repository history relevant to withdrawn work.

**Excluded.** Live behavior of external providers and websites; the internal implementation and output quality of installed Hermes skills (only the app-side invocation contract was inspected); desktop environment integration beyond repository evidence; and the user's live configuration file, which was not read.

### 1.4 Evidence classes

| Class | Definition | Confidence use |
| --- | --- | --- |
| Observed | Directly verified at the analysis revision by reading source, tests, or project documents, or by running a command during this analysis. | High unless noted |
| Reported | Stated in project documentation or release notes but not independently re-executed in this analysis. | Medium to high, depending on proximity to a live check |
| Inferred | Reasoned from observed evidence without direct confirmation. | Low to medium |
| Unknown | Not established by any available evidence. | Not relied on; recorded for follow-up |

### 1.5 Method and limitations

- All application source modules and all test modules were read; the full test suite was executed during this analysis and passed (433 tests). The installed package metadata reported version 1.2.0.
- No live LLM request, live web fetch, live YouTube request, GUI interaction, Hermes child session, or binary rebuild was performed during this analysis. Provider timings, artifact sizes, and live-spike outcomes are therefore *reported* from release notes, not re-measured.
- The reference repository's own design document is partly behind the implementation (it carries a 1.1-era draft status while the package is 1.2.0); the v1.2 design specification and release notes were used to resolve later behavior. Discrepancies are recorded in §12.3.
- Secrets and the live user configuration were not read. All configuration facts come from the schema, validation rules, and default values in source code and documentation.

---

## 2. Product Vision and Design Principles

### 2.1 Product vision

condensekit is a private, single-user Ubuntu desktop workbench that turns local documents, pasted text, web pages, and YouTube transcripts into Markdown at requested lengths. It delegates heavier evidence work — intelligence analysis and deep research — to the user's own Hermes agent sessions. It requires no server, database, account system, telemetry, or cloud storage: everything persistent lives in local files chosen by the user.

### 2.2 Target user and operating context

- One technical desktop user on Ubuntu Linux x86_64, working with local folders and OS-mounted network shares.
- Internet access to a user-selected OpenAI-compatible model endpoint is required for summarization, translation, proofreading, and topic suggestions. An optional Exa key improves web-page retrieval; a local Hermes CLI installation is required only for analysis and deep research.
- No multi-user support, roles, collaboration, or remote synchronization.

### 2.3 Design principles

| ID | Principle | What it commits the product to |
| --- | --- | --- |
| P-01 | Originals are immutable evidence | Source documents are never modified, moved, or renamed. Outputs are new files written beside the source or into the selected folder. *(E-005)* |
| P-02 | Captures are saved once and reused | Pasted, web, and YouTube sources materialize as raw text captures; an existing capture is reused rather than re-fetched. Deleting the capture is the explicit refresh control. *(E-003, E-011, E-013, E-015)* |
| P-03 | One source model feeds every action | File, paste, URL, and YouTube inputs normalize to one source record; summarization, analysis, research, and topic suggestions are written once against it. *(E-012, E-014, E-017)* |
| P-04 | Visible-word fidelity | Length targets are enforced on rendered visible words — not tokens and not Markdown syntax — with prompt guidance, bounded verification, and corrective retries. *(E-006, E-007, E-008)* |
| P-05 | Non-destructive outputs | Existing summaries and analysis copies are skipped, never silently overwritten. A newly completed research run writes its report copy into the chosen folder as the latest deliverable of that run. *(E-004)* |
| P-06 | Sequential by design | One active worker at a time; folder batches process sources and targets one step at a time; one Hermes child at a time. *(E-027)* |
| P-07 | Polite network citizenship | Browser identity, real request headers, bounded backoff with at most a small fixed number of attempts, never a retry loop, and a shared politeness gap between consecutive YouTube runs. *(E-013, E-015)* |
| P-08 | Local-first with open-standard boundaries | Model access uses the OpenAI-compatible chat-completions protocol, so any conforming endpoint works, including a local one. Optional services have a direct fallback. Configuration and outputs are local files. *(E-020, E-022)* |
| P-09 | Explicit consent for costly delegated work | No deep research runs until the user clicks Run. Analysis and research children are launched only on explicit user action. *(E-019)* |
| P-10 | Secrets stay local and out of logs | Keys live in Hermes profile secret storage, are write-only and masked in the UI, and are redacted from every log record. *(E-021, E-032)* |

### 2.4 Non-goals

The following are explicitly out of scope for the reference product and remain deferred unless separately approved:

- Built-in Markdown viewer, preview pane, or editor; cloud sync or remote storage APIs; multi-user authentication or role-based access control.
- Cost caps, token billing enforcement, or usage metering.
- Recursive folder scanning; re-summarization triggered by source modification or content hash; duplicate detection for pasted text.
- OCR for image-only PDFs; DRM removal or decryption for ebooks.
- Windows or macOS support; OS keyring storage for secrets.
- An intermediate source-file format: the v1.3 work that wrote `.source.md` intermediates was withdrawn, and such files are ordinary sources again. *(E-035)*
- An app-side web-search key: all searching is delegated to Hermes with its own web tools, so Brave Search is intentionally not wired. *(E-036)*

---

## 3. Architecture Overview

### 3.1 Layered structure

The system is a single-process layered desktop application. The Qt main thread owns widgets and never performs file extraction, network calls, or model requests. A single composition root constructs the infrastructure objects and injects them into the controller and main window. Orchestration is a thin controller that owns at most one background worker thread at a time. The source layer turns four kinds of input into one uniform source record through adapters, with separate output policies for naming and skip rules. Acquisition handles extraction and polite fetching. Processing engines handle visible-word counting, chunking, summarization, transformation, and topic suggestions. A synchronous OpenAI-compatible transport client carries model requests. Local state consists of the configuration store, the atomic output writer, and a logging pipeline with secret redaction. Hermes-backed actions shell out to a local headless CLI child and verify its report on disk.

```mermaid
graph TD
  subgraph UI["Presentation layer - Qt main thread"]
    MW["Main window"]
    RP["Research panel"]
    SD["Settings dialog"]
  end

  subgraph ORCH["Orchestration layer"]
    CR["Composition root"]
    CTRL["Worker controller"]
    RUN["Sequential source runner"]
    XW["Transform worker"]
    SW["Suggestion worker"]
    RW["Research worker"]
  end

  subgraph SRC["Source layer"]
    AD["Source adapters"]
    POL["Output policies"]
    SCAN["Directory scanner"]
  end

  subgraph ACQ["Acquisition layer"]
    EXT["Document extractor"]
    WEBF["Web page fetcher"]
    YTF["YouTube transcript fetcher"]
  end

  subgraph ENG["Processing engines"]
    SUM["Summarization engine"]
    TRF["Transform engine"]
    SUG["Suggestion engine"]
    VWC["Visible-word counter"]
    CHK["Text chunker"]
  end

  subgraph IO["Local state and output"]
    CFG["Config store"]
    OUT["Output writer"]
    LOG["Logging with redaction"]
  end

  subgraph EXB["External boundaries"]
    LLM["OpenAI-compatible endpoint"]
    PAGES["Websites and optional Exa"]
    YOUTUBE["YouTube endpoints"]
    HCLI["Local Hermes CLI child - own provider and tools"]
  end

  CR --> CFG
  CR --> CTRL
  CR --> MW
  CR --> LOG
  MW --> CTRL
  MW --> SD
  SD --> CFG
  RP --> MW
  CTRL --> RUN
  CTRL --> XW
  CTRL --> SW
  CTRL --> RW
  RUN --> AD
  RUN --> POL
  RUN --> SCAN
  RUN --> SUM
  RUN --> OUT
  AD --> EXT
  AD --> WEBF
  AD --> YTF
  AD --> OUT
  EXT --> VWC
  SUM --> VWC
  SUM --> CHK
  SUM --> LLM
  TRF --> CHK
  TRF --> LLM
  SUG --> LLM
  WEBF --> PAGES
  YTF --> YOUTUBE
  RUN --> HCLI
  RW --> HCLI
```

### 3.2 Layer responsibilities

| Layer | Responsibility | Key behaviors | Evidence |
| --- | --- | --- | --- |
| Presentation | Window, paste workspace, source groups, research panel, settings dialog, progress, log | Disables run controls while active, enables Cancel, shows missing-key banner, validates inputs before starting | E-030, E-031 |
| Orchestration | Composition root, worker controller, sequential source runner, transform/suggestion/research workers | One active worker; scan and all long work off the UI thread; signals carry stage lines, item outcomes, progress, batch summaries, fatal errors | E-027, E-028 |
| Source layer | Adapters, output policies, directory scanner | Uniform source record; naming and skip rules per source kind; top-level scan with self-exclusion | E-001, E-002, E-003, E-004, E-012 |
| Acquisition | Document extractor, web fetcher, YouTube transcript fetcher | Pure in-memory extraction; polite fetching with bounded backoff; save-once captures | E-010, E-013, E-015 |
| Processing engines | Visible-word counter, chunker, summarization, transform, suggestion | Markdown-rendered word counts; map-reduce chunking; length retry loop; translation/proofreading; topic suggestion | E-006, E-007, E-008, E-009, E-012, E-018 |
| Model transport | OpenAI-compatible client | Provider headers, reasoning-effort pin, bounded retries, error classification, cancellation-aware waits | E-022, E-023 |
| Local state and output | Config store, output writer, logging | Hermes-managed plugin settings and profile secrets, atomic outputs, rotating redacted log | E-021, E-029, E-032 |
| Hermes integration | Prompt builders, child runner, report collector | Headless one-shot child, process-group kill on cancel, report verification and copy | E-016, E-017, E-018 |
| External boundaries | Model endpoint, websites/Exa, YouTube, Hermes CLI | See §9 for what leaves the machine under which condition | E-013, E-015, E-016, E-022 |

### 3.3 Execution model

- The Qt main thread owns all widgets and configuration state; background workers run in dedicated Qt threads and communicate through queued signals.
- The controller permits at most one active worker across all modes. Attempting to start a second raises an error; the UI prevents it by disabling run controls.
- Folder scanning runs inside the worker thread, so slow network-share enumeration cannot freeze the interface.
- Each run receives a snapshot of the current configuration.
- A single composition root is the only place where infrastructure is constructed and wired; components receive collaborators rather than creating them. *(E-027)*

---

## 4. Functional Requirements

### 4.1 Source acquisition and folder scan

**FR-01 — Folder selection and scan scope.**
The application shall provide a native folder picker supporting local paths and mounted network shares. Folder runs shall scan only immediate children of the selected folder, never recurse, sort candidates case-insensitively by name, and treat only whitelisted document extensions as sources: `.txt`, `.md`, `.rst`, `.html`, `.htm`, `.tex`, `.org`, `.adoc`, `.pdf`, `.docx`, `.odt`, `.rtf`, `.epub`, `.fb2`. Structured data and configuration formats (for example `.csv`, `.json`, `.xml`, `.yaml`, `.ini`, `.log`) shall be ignored. *(E-001, E-002, E-010)*

**FR-02 — Document extraction.**
The application shall extract normalized plain text in memory without invoking external converter binaries. Handlers shall cover plain-text and markup formats, HTML (scripts and styles removed), PDF text layers (encrypted or password-protected files rejected), DOCX (paragraphs and tables), ODT (headings and paragraphs from the document content stream), RTF, EPUB (reading-spine order, with DRM detection that permits font obfuscation only), and FB2 (body text). Extraction failures and empty results shall raise typed errors and be reported per file without aborting the batch. *(E-010, E-031)*

**FR-03 — Four source kinds.**
The application shall support four source kinds — document file, pasted text, web URL, and YouTube video — and shall normalize each into one source record carrying kind, display name, a materialized local file path when one exists, extracted plain text, and visible-word count. Pasted text remains in memory until an action that needs a file asks for a saved copy. URL and YouTube sources always materialize a saved raw text capture. *(E-012, E-015, E-016)*

**FR-04 — Capture persistence and reuse.**
Web pages and YouTube transcripts shall be saved in the chosen folder as `<title>.txt` using sanitized title-based file naming (illegal characters replaced, whitespace collapsed, length capped, fallback to domain or video identifier). An existing capture shall be reused: for YouTube, the existing `<title>.txt` prevents the caption request entirely; for a web URL, the page is still fetched politely to learn the title, then the existing capture's text is reused instead of overwriting the file. Deleting a capture forces a fresh fetch. Saved captures become ordinary `.txt` sources for later folder scans. *(E-003, E-011, E-013, E-015)*

**FR-05 — Original-source immutability.**
The application shall never modify, move, rename, or write back to a user's source document. All writes shall create new files: summaries, analysis and research copies, raw text captures, daily paste copies, configuration, and logs. *(E-005)*

**FR-06 — Self-generated output exclusion.**
Scanning for sources shall exclude files the application itself emits, both in target-driven batch scans and in analysis-only scans. Excluded patterns are case-insensitive: summary files ending in `.5x.md`, `.10x.md`, or `.20x.md`; word-target summaries ending in `.<digits>w.md`; analysis copies ending in `.analysis.md`; research copies ending in `.research.md`; and daily paste outputs matching a four-digit-date dash three-or-more-digit sequence `.md` file name. Withdrawn `.source.md` intermediates are not generated and are not excluded. *(E-002, E-035)*

### 4.2 Outputs, length targets, and fidelity

**FR-07 — Length targets.**
The application shall offer `5x`, `10x`, and `20x` compression-ratio checkboxes in any combination, plus an explicit target-word-count option with a spin box from 20 to 10,000 words (default off; last selection restored). At least one target or the intelligence-analysis option is required to start a summarize run. A target word count shall be `max(10, round(source words / ratio))` for a ratio target and `max(10, target words)` for an explicit word target; the 10-word floor prevents incoherent summaries of very short sources. *(E-006)*

**FR-08 — Output naming and allocation.**
Folder documents, URL captures, and YouTube transcripts shall produce `<stem>.<tag>.md`, where `<stem>` is the source document's stem or the saved capture's title stem and `<tag>` is `5x`, `10x`, `20x`, or `<N>w`. Pasted-text summaries shall produce one daily-numbered file per target named with the local date and a three-digit sequence (`YYYY-MM-DD-NNN.md`); the next sequence shall be one above the highest existing same-day sequence, expanding naturally past 999, and no duplicate detection or skip applies. Up to a target on the same source shall not run twice with the same tag. *(E-003)*

**FR-09 — Output skip and refresh policy.**
Existing summary outputs for files, URLs, and YouTube sources shall be skipped rather than overwritten; an analysis copy shall be skipped when it already exists; pasted-text summaries shall never be skipped; a newly completed deep-research run shall write its report copy into the chosen folder as `<slug>.research.md`. Deleting an output is the user's explicit action to redo it. *(E-004)*

**FR-10 — Visible-word counting.**
The application shall measure output length in visible words: parse Markdown with a CommonMark-compliant parser with tables enabled, render to HTML, strip script and style content, extract rendered text, and tokenize with a Unicode-aware word pattern that keeps apostrophes and hyphens inside words. Plain text and HTML sources shall be counted on their plain or stripped text; Markdown sources shall be counted on rendered visible text so markup is not charged as words. *(E-007)*

**FR-11 — Length tolerance and corrective retries.**
After producing a draft, the application shall verify the rendered visible-word count against a configurable tolerance (default ±15%, permitted 5–50%) and run up to a configurable number of corrective retries (default 2, permitted 0–5). Each corrective request shall instruct the model to expand or condense the current best draft and shall include that draft as the document being revised. The application shall retain the candidate closest to the target; if none is within tolerance, it shall still keep the closest result, mark it as out of tolerance, and log a warning. Attempts used and chunk count shall be recorded in the result. *(E-008)*

**FR-12 — Oversized document handling.**
Input shall be estimated conservatively at 3.5 characters per token. A document fitting within 60% of the configured context window shall be condensed in a single request. A larger document shall be split into paragraph chunks (oversized paragraphs split by sentence, then hard-split), bounded to 85% of the safe input budget; each chunk shall be condensed with a chunk target derived from half the effective ratio (minimum 2x) and a minimum of 40 words; the section summaries shall be combined and synthesized into the final target. If the combined section summaries still exceed the safe budget, the reduce step shall recurse, capped at five levels. The same chunker shall serve paste transforms. *(E-009, E-012)*

### 4.3 Paste workspace

**FR-13 — Paste summarization.**
The application shall summarize the paste area's text at every selected target into daily-numbered Markdown files in the selected folder. A valid folder, non-empty text, an API key, and at least one target or analysis shall be required. No duplicate detection or skip applies. *(E-003, E-004, E-031)*

**FR-14 — Paste translation.**
A Translate action shall detect the dominant language: mainly German translates fully to English, mainly English translates fully to German, and genuinely mixed text translates to English. Meaning, tone, and Markdown structure shall be preserved. The result shall replace the paste area's content in place; nothing shall be written to disk. The log shall note the detected direction and word counts. Oversized pastes shall be processed in chunks and joined. *(E-012)*

**FR-15 — Paste proofreading.**
A proofreading action shall correct spelling, grammar, and punctuation in the text's own language(s), preserving meaning, tone, and Markdown structure and not rephrasing beyond corrections. The result shall replace the paste area's content in place; nothing shall be written to disk. Oversized pastes shall be chunked. *(E-012)*

**FR-16 — On-demand paste capture.**
When a file-consuming action (intelligence analysis or deep research) runs on pasted text, the application shall first save the paste as a daily-numbered `.txt` copy in the selected folder, using an independent sequence from daily `.md` outputs, so the child session has a document to read. That saved `.txt` becomes an ordinary source for later scans. *(E-011, E-018)*

### 4.4 Web page and YouTube sources

**FR-17 — Web page source.**
The application shall accept a full `http(s)` URL, fetch the page politely, extract its title and visible text, save the capture as `<title>.txt` (falling back to the host name), and summarize it at every selected target. Direct fetching shall send a browser User-Agent and standard HTML accept headers, use a 30-second timeout per request, follow redirects, support HTML/XHTML, plain text, and PDF responses, and allow at most three attempts with 10-second then 30-second waits on HTTP 429 or 5xx responses. Errors for throttling, blocking, unsupported content, empty text, and unreachable hosts shall be actionable and shall not loop. When an Exa API key is configured, page text shall first be requested from Exa's contents endpoint (one bounded 10-second retry on throttling, text capped at 200,000 characters); any Exa failure shall fall back to the direct fetch path. The Exa key is optional and is treated as a secret. *(E-013, E-014, E-032)*

**FR-18 — YouTube transcript source.**
The application shall accept a YouTube URL or an 11-character video identifier, including watch, shorts, embed, live, and short-link forms. It shall look up the title with a single oEmbed request first, then reuse an existing non-empty `<title>.txt` capture without requesting captions. Otherwise it shall fetch an English transcript, preferring a manual track when the requested language is missing, remove auto-caption rollover repeats and overlaps, normalize into timestamp-free paragraphs, and save the capture as `<title>.txt`. Runs shall enforce a politeness gap of at least two seconds shared through a cache stamp file also used by the companion command-line tool, a one-second gap between title and caption requests, at most two lightweight requests per run, and bounded waits of 10 then 30 seconds on throttling — never a retry loop. Throttle waits shall be surfaced to the log and shall honor cancellation. Known failure classes (captions disabled, no track, unavailable, age-restricted, bot check, IP rate limit, proof-of-origin required) shall map to clear user-facing messages. *(E-015)*

### 4.5 Hermes-delegated actions

**FR-19 — Research topic suggestions.**
The deep-research panel shall accept four source kinds (document file, pasted text, web URL, YouTube URL). A "Suggest topics" action shall make one model call on the app's configured provider using at most 20,000 characters of the source and shall show 3–5 numbered research questions. The action shall require the app API key and a resolvable source; failure to parse at least three numbered questions shall surface an error. Suggestions shall stop and wait: no research run starts from this action. *(E-018, E-019)*

**FR-20 — Intelligence analysis.**
When the intelligence-analysis option is enabled, each source in a summarize run shall additionally be processed once by the installed intelligence-analysis skill through a background headless Hermes session. The child shall receive the materialized source path: the original document for file sources, the saved capture for URL and YouTube sources, and the saved daily `.txt` copy for pasted text. The report shall be written to `~/RESEARCH/<slug>/08_report/report.md`, where the slug is built from the source stem with an `-analysis` suffix. On success the application shall copy the report beside the source as `<stem>.analysis.md` (skipped if it already exists), extract its "Bottom line" or "Executive summary" section (numbered headings accepted) clipped to 900 characters for the log, and log the absolute report path. A failed analysis shall not prevent the source's selected summaries; an analysis-only folder run shall require no app API key. *(E-016, E-017, E-018)*

**FR-21 — Deep research.**
The research panel shall require a source, non-empty user instructions, a valid folder, and a resolvable Hermes CLI. On Run, the application shall materialize the source file if needed, derive a kebab-case slug from the instructions (at most six words and 64 characters, fallback `source`), and launch one background headless Hermes session running the installed deep-research skill. The full audit tree shall stay under `~/RESEARCH/<slug>/` with the report at `~/RESEARCH/<slug>/08_report/report.md`. On success the application shall copy the report into the chosen folder as `<slug>.research.md` and log both absolute paths plus an executive summary excerpt. Nothing research-related shall run before the user clicks Run. Deep-research runs require no app API key. *(E-016, E-018)*

**FR-22 — Hermes child session contract.**
The application shall resolve the configured Hermes CLI command (default `hermes`, supporting an absolute executable path) and fail fast with a clear message when it is missing or not executable. Each delegated run shall be exactly one headless invocation with the one-shot prompt, quiet output, and a 200-turn cap. The child shall run under the user's normal Hermes approval policy with no approval-bypass flag or inherited approval-bypass environment variable, and shall never change configuration. Full toolsets shall remain enabled. The prompt shall name the skill, name the source path with a kind note, give the app-chosen slug and the exact deliverable path, forbid questions, and require the child to infer and label assumptions. For analysis, the prompt shall present the source as primary evidence and starting point — not the entire evidence base — and shall grant full collection authority (web search, first-hand platform reads, page fetches and extraction, archive pulls) under the same network etiquette, reserving the gap register for genuinely inaccessible material. Child output shall stream to the application log; child sessions shall remain visible in Hermes session browsing. After exit the application shall require a zero exit status and verify that the expected report file exists; failures shall include the exit status and a bounded tail of child output plus a pointer to session browsing. Cancellation shall terminate the child's whole process group (graceful termination, five-second grace, then forced termination) so no orphan survives. *(E-016, E-017, E-043)*

### 4.6 Model providers, transport, and configuration

**FR-23 — Provider presets and model configuration.**
The application shall ship two provider presets, OpenRouter and OpenCode Go. Each provider profile shall carry its own label, base URL, API key, and model identifier. Defaults: OpenRouter base URL `https://openrouter.ai/api/v1` with default model `z-ai/glm-5.3-flash`; OpenCode Go base URL `https://opencode.ai/inference/go/openai/v1` with default model `glm-5.3-flash`. Model identifiers are per provider because the gateways do not share a namespace: an OpenRouter identifier must be vendor-prefixed with a slash; an OpenCode Go identifier must be bare. Invalid shapes shall be rejected at save time, and legacy single-model configurations shall be migrated on load. Previous shipped stale OpenCode Go base URLs shall be repaired on load while custom URLs are preserved. The active provider's model field is edited in Settings; the inactive provider's model identifier is preserved. *(E-020)*

**FR-24 — OpenAI-compatible request contract.**
Model calls shall issue `POST {base_url}/chat/completions` with a bearer authorization header, JSON content type, JSON accept header, and self-identifying User-Agent `condensekit/1.0`. OpenCode Go requests shall additionally carry a stable per-run session header, with a fresh session identifier for each summarization, transform, suggestion, or chunked run. Request bodies shall contain the model identifier, one system message, one user message, temperature 0.2, and a low reasoning-effort setting on every request. Only HTTPS base URLs shall be allowed, except plain HTTP to localhost, 127.0.0.1, or ::1. The response content shall be taken from the first choice's assistant message; malformed payloads shall raise a typed error. *(E-022, E-024)*

**FR-25 — Transport retry and failure classification.**
HTTP 401/403 shall raise an authentication error that is never retried and halts the remaining batch to avoid guaranteed-bad requests. HTTP 429 and 5xx shall be retried up to three times with cancellation-aware waits of 1, 2, and 4 seconds, then surfaced as a rate-limit or API error. Connection and timeout failures shall be retried up to two times. An HTTP 200 with null or empty content (for example a reasoning model spending its budget on reasoning only) shall be retried once, then surfaced as an empty-content error. Malformed payloads and other non-2xx statuses shall fail without retry. The default per-request timeout shall be 300 seconds, configurable from 10 to 600 seconds. *(E-023)*

**FR-26 — Configuration persistence and validation.**
Non-secret configuration shall be stored in Hermes plugin settings (`plugins.entries.condensekit.settings.config`), and provider and Exa keys shall be stored as declared secrets in the active Hermes profile's secret storage (`$HERMES_HOME/.env`), never in plugin settings JSON or responses. On first load, when plugin settings have no CondenseKit configuration and a legacy `~/.config/condensekit/config.json` exists, the legacy file shall be validated, migrated once into Hermes plugin settings and declared profile secrets, and then removed (or scrubbed of key material if removal fails); a leftover legacy file found alongside existing settings shall likewise be removed or scrubbed. The schema version shall be 2; older version-1 data shall migrate on read (single ratio lists, legacy single model identifiers). Additive fields absent from older data shall load with documented defaults. Saving shall validate the complete configuration, reject out-of-range values, reject missing provider entries, reject malformed model identifiers, and write atomically to Hermes storage. A corrupt or unreadable configuration shall not be silently overwritten; it shall surface an error and offer an explicit reset to defaults that discards stored keys. The full field table appears in §6.4. *(E-020, E-021)*

**FR-27 — Settings dialog.**
Settings shall expose: active provider; each provider's base URL and write-only API key entry with masked presence only (no show-all or reveal toggle); model identifier for the active provider; context window tokens; ratio tolerance percentage; maximum ratio retries; request timeout seconds; Exa API key (write-only and masked); and Hermes CLI command. Validation failures shall show a visible warning and keep the dialog open. Saving shall merge edited fields into the loaded configuration and shall never reset unedited fields such as the stored working folder. *(E-030, E-031)*

**FR-28 — Persisted user selections.**
The application shall persist and restore the last selected folder, Exa key, and Hermes command. Task dialogs shall default to Summarize with the 5× ratio and shall not restore `last_ratios`, `last_words_target`, `last_youtube_url`, or `last_web_url`; those fields remain accepted in stored configuration for compatibility. Web and YouTube URL inputs shall start empty and clear after a task is added. Destination edits shall persist as they happen; a Settings save shall preserve them. *(E-021, E-030)*

**FR-29 — Run preconditions and input guards.**
Before starting any run the application shall validate: a valid folder; at least one length target or the analysis option; an API key for the active provider when any summarization, translation, proofreading, or topic-suggestion work will run; non-empty paste text for paste actions; a full `http(s)` URL for web mode; a valid YouTube identifier or URL for video mode; non-empty instructions for deep research; and a resolvable Hermes CLI before deep research. Invalid input shall be logged as an error and no worker shall start. A non-blocking banner shall be shown while the active provider has no API key. Analysis-only folder runs and deep-research runs do not require the app API key. *(E-030, E-031)*

### 4.7 Execution control and observability

**FR-30 — Cancellation semantics.**
The Cancel control shall request cooperative cancellation of the active worker. Cancellation shall be checked before each planned source and each target, inside chunk loops, inside HTTP backoff and politeness waits in wake-ups no longer than 0.25 seconds, and inside scanning. In-flight HTTP requests are bounded by the request timeout and are not aborted mid-flight; a result already written is never deleted. A cancelled summary step shall log a cancelled outcome and stop the run, and the batch summary shall carry a cancelled flag. Cancelling a Hermes-delegated action shall terminate the child's process group. Cancelling transform or suggestion actions shall emit a cancelled state and re-enable the controls. *(E-028)*

**FR-31 — Progress, log lines, and batch summary.**
Progress shall be reported through the worker's progress signal, with the progress bar reflecting completed target steps where targets exist; fetch stages and Hermes-delegated runs report progress through timestamped log lines. Log lines shall use the local time, name a source and optional `@tag`, and use the status words `OK`, `SKIPPED`, `ERROR`, `CANCELLED`, or `FATAL`. Each completed batch shall log counts of succeeded, skipped, and failed items and whether it was cancelled. Successful summary lines shall include actual words, target words, and an off-target warning when tolerance was missed. Analysis and research log lines shall include the deliverable paths and an extracted summary line. *(E-030, E-032)*

**FR-32 — Diagnostic logging and secret redaction.**
The application shall log to a rotating file at `~/.local/state/condensekit/app.log` (2 MB per file, three backups, overridable by an environment variable) and to standard error. Default level shall be INFO, with DEBUG enabled by an environment variable. Every log handler and the logger itself shall pass records through a redaction filter that replaces all configured provider keys and the Exa key with `[REDACTED]` and scrubs bearer tokens, including keys added or rotated after startup. Provider and Exa keys are write-only: responses expose only masked presence and a short suffix, with no show-all or reveal action. Keys shall never appear in status output, written outputs, or log lines. *(E-021, E-032)*

### 4.8 Packaging and launch

**FR-33 — Packaging and version provenance.**
The application shall be built as a one-file executable for Ubuntu x86_64 that bundles Python, Qt, and all extraction libraries, plus the package metadata required for the frozen executable to report its own version. A desktop launcher template shall be provided, and runtime state paths shall follow the XDG-style locations documented in §6.5. No external runtime dependency shall be needed except the Hermes CLI for intelligence analysis and deep research. *(E-033)*

---

## 5. Non-Functional Requirements

| ID | Requirement | Target or bound | Evidence |
| --- | --- | --- | --- |
| NFR-01 | Platform and runtime | Ubuntu Linux x86_64 desktop; Python 3.12–3.13; PySide6 6.7–6.8 | E-001, E-033 |
| NFR-02 | UI responsiveness | No extraction, scanning, network, model, or child-process work on the Qt main thread; worker signals update the UI | E-027 |
| NFR-03 | Concurrency | Strictly sequential: one active worker and one Hermes child at a time; folder work processes one item and one target step at a time | E-027 |
| NFR-04 | Bounded network behavior | Model retries: at most 3 transient retries (1/2/4 s) and 2 network retries; empty-content retry once; direct page fetch at most 3 attempts (10/30 s); YouTube at most 2 requests per run with a 2-second shared gap; Exa one bounded retry; all waits cancellation-aware | E-013, E-015, E-023 |
| NFR-05 | Failure isolation | A per-file extraction, fetch, or model failure shall be logged, counted as failed, and shall not abort the batch; only authentication failure halts the batch; unexpected errors are caught so the UI is never wedged | E-028, E-030 |
| NFR-06 | Data integrity | Atomic output writes via a 0600 temporary file, fsync, and replace; direct-write fallback for restrictive mounts; no source mutation; no silent overwrite of summary or analysis outputs | E-004, E-005, E-029 |
| NFR-07 | Security | Hermes-managed plugin settings and profile secrets; write-only masked key fields with no reveal action; HTTPS enforcement with localhost exception; log redaction; no shell interpolation for file operations; archive formats read in memory without extraction to disk; outputs constructed inside the selected folder | E-021, E-029, E-032 |
| NFR-08 | Privacy | No telemetry, analytics, or cloud storage; document content leaves the machine only to the chosen model endpoint (or optional Exa, target website, YouTube, or Hermes child as selected); see §9 | E-013, E-015, E-022, E-032 |
| NFR-09 | Observability | Rotating log file plus stderr; redaction on every handler; actionable error text including HTTP status, failure class, and session-browsing hint for Hermes failures | E-016, E-032 |
| NFR-10 | Maintainability and testability | Layered separation; constructor injection from a single composition root; typed error taxonomy; unit and integration tests using mocked HTTP and a stub Hermes executable; 433 tests pass at the analysis revision; project docs report lint and type-check clean | E-025, E-026, E-037 |
| NFR-11 | Packaging footprint | Self-contained one-file ELF (reported 88.7 MB at v1.2); frozen binary logs startup and creates its 0600 config on first run (reported smoke checks) | E-026, E-033 |
| NFR-12 | Network etiquette | Real browser User-Agent, real accept headers, spaced requests, bounded exponential backoff, never a retry loop, shared YouTube spacing stamp | E-013, E-015 |
| NFR-13 | Cost governance | No hard cost cap; cost is controlled by bounded retries, one request per action step, a 200-turn cap on Hermes children, and cancel as the human control; Hermes child runs bill through the user's own Hermes provider configuration | E-016, E-018, E-042 |
| NFR-14 | Power and battery | Not assessed. No power-specific design or measurement exists in the evidence. | E-040 |
| NFR-15 | Accessibility and localization | Not assessed. UI copy is English; no accessibility conformance target or internationalization framework is in evidence. | E-040 |
| NFR-16 | Desktop compatibility | Design documentation claims Ubuntu 24.04/26.04 on X11 and Wayland; no runtime verification exists in the repository. | E-034 |
| NFR-17 | Multi-instance safety | No cross-process lock is observed around the configuration file; concurrent application instances are unverified. | E-039 |

---

## 6. Technical Architecture

### 6.1 Component list

| Layer | Component | Responsibility | Technology | Evidence |
| --- | --- | --- | --- | --- |
| Presentation | Main window | Folder picker, length targets, analysis toggle, start/cancel/settings actions, paste workspace with transform buttons, YouTube group, web-page group, research panel, progress bar, log pane | PySide6 widgets | E-030 |
| Presentation | Settings dialog | Provider, base URL, masked keys, active model, tunables, Exa key, Hermes command; validates on accept | PySide6 dialog | E-030 |
| Presentation | Research panel | Source-kind selector, file browse, suggestion box, instruction field, Suggest and Run buttons | PySide6 group box | E-019 |
| Orchestration | Composition root | Constructs config store, logging, counter, extractor, transport client, engines, controller, window; wires callbacks | Plain Python | E-020, E-032 |
| Orchestration | Worker controller | Owns at most one active worker; exposes start methods per mode; re-broadcasts signals; routes cancel | Qt objects and threads | E-027 |
| Orchestration | Sequential source runner | Executes a plan of source-adapter/policy/length-target items; scans folders in-thread; records outcomes and summaries; launches analysis children | QThread | E-027, E-028 |
| Orchestration | Transform, suggestion, research workers | Run one paste transform, one topic-suggestion call, or one deep-research flow off the UI thread | QThread | E-018, E-019 |
| Source | Source adapters | File, paste, URL, and YouTube adapters that materialize a uniform source record | Plain Python | E-012, E-016 |
| Source | Output policies | Per-kind naming and skip-if-exists rules | Plain Python | E-003, E-004 |
| Source | Directory scanner | Top-level whitelist scan, self-exclusion, target existence partition, analysis-only full scan | Plain Python | E-001, E-002 |
| Acquisition | Document extractor | Pure-Python in-memory text extraction for all supported formats | BeautifulSoup + lxml, pypdf, python-docx, striprtf, zipfile, XML parser | E-010 |
| Acquisition | Web page fetcher | Direct polite HTTP fetch and optional Exa contents retrieval with fallback; HTML/PDF/text extraction | httpx, BeautifulSoup, pypdf | E-013 |
| Acquisition | YouTube transcript fetcher | URL/id parsing, oEmbed title, shared politeness stamp, caption fetch with backoff, caption cleanup | urllib, youtube-transcript-api, requests session | E-015 |
| Processing | Visible-word counter | Rendered Markdown word count and plain-text word count | markdown-it-py, BeautifulSoup | E-007 |
| Processing | Text chunker | Character-budget chunking: paragraphs, sentences, hard split | Plain Python | E-009 |
| Processing | Summarization engine | Single-pass and map-reduce condensation, length verification and corrective retries | Plain Python | E-008, E-009 |
| Processing | Transform engine | German/English translation and same-language proofreading with chunking | Plain Python | E-012 |
| Processing | Suggestion engine | One model call producing 3–5 numbered research questions | Plain Python | E-018 |
| Transport | OpenAI-compatible client | Request construction, provider headers, reasoning-effort pin, response parsing, bounded retries, cancellation-aware waits, TLS enforcement | httpx | E-022, E-023 |
| Hermes | Prompt builders | Slug rules, kind notes, analysis and research prompts, deliverable path derivation, report path helper | Plain Python | E-017 |
| Hermes | Child runner | Resolve CLI, launch headless one-shot session, stream output, verify report, kill process group | subprocess, threading | E-016, E-022 |
| Hermes | Report collector | Atomic report copy, bottom-line/executive-summary extraction | Plain Python | E-017 |
| Local state | Config store | Load, validate, migrate Hermes plugin settings and profile secrets | Plain Python | E-020, E-021 |
| Local state | Output writer | Atomic write with direct fallback; daily sequence allocation | Plain Python | E-003, E-029 |
| Local state | Logging | Rotating file and stderr handlers; secret-redaction filter; mutable secret registry | logging | E-032 |
| Packaging | Build | PyInstaller spec, metadata bundling, desktop launcher template | PyInstaller | E-033 |

### 6.2 Technology dependencies and open-standard substitutes

| Dependency | Role | Open-standard substitute or portability note |
| --- | --- | --- |
| Python 3.12 | Runtime | Any interpreter satisfying the 3.12–3.13 range |
| PySide6 | Desktop GUI | Qt 6 desktop UI toolkit; no protocol substitute required |
| httpx | Model and web HTTP client | Any HTTPS client; the wire contract is standard HTTP and JSON |
| OpenAI-compatible chat completions | Model access | Open standard supported by many cloud and self-hosted servers; any conforming base URL works, including a local endpoint over localhost |
| markdown-it-py | CommonMark parsing for visible words | Any CommonMark-compliant parser with table support |
| BeautifulSoup4 + lxml | HTML/XML text extraction | Any HTML/XML parser |
| pypdf | PDF text-layer extraction | Any PDF text extractor |
| python-docx | DOCX reading | Any OOXML reader |
| striprtf | RTF text extraction | Any RTF control-word stripper |
| youtube-transcript-api | Public caption retrieval | No open standard; public caption endpoints behind the library. Used with a browser-identity session |
| Exa contents API | Optional clean page text for JS-heavy pages and PDFs | Direct HTTP fetch is the built-in fallback; the app also honors no-key operation |
| Hermes CLI | Runs installed analysis/research skills in a headless child | Local command-line tool; the contract is the CLI invocation and report path, not the tool's internals |
| PyInstaller | One-file executable | Any bundler that preserves Python metadata and Qt plugins |
| pytest, pytest-qt, respx, ruff, mypy | Test, GUI test, HTTP mocking, lint, typing | Development-only; no runtime impact |

### 6.3 Conceptual data model

The application has no database. The following in-memory records and local files form its data model.

| Entity | Meaning | Main attributes (conceptual) |
| --- | --- | --- |
| Provider profile | One configured model gateway | Identifier, label, base URL, API key, model identifier |
| App configuration | Persisted session and behaviour settings | Schema version, active provider, provider profiles, last folder, ratios, word target, URLs, tuning values, Exa key, Hermes command |
| Length target | Requested output size | Kind (ratio or absolute word count), value, filename tag, target-word calculation with 10-word floor |
| Source record | Uniform input for every action | Kind (file, paste, URL, YouTube), display name, materialized local path (nullable for paste), plain text, visible-word count |
| Scan result | Folder scan partition | Folder, length target, pending documents, skipped-existing documents |
| Extraction result | Extracted source text | Plain text, visible-word count |
| Summary result | Outcome of one condensation | Markdown content, source words, target words, actual words, attempts used, within-tolerance flag, chunks used |
| Batch item outcome | One logged step result | Source name, target name, status (succeeded, skipped, failed, cancelled), message, actual and target words, tolerance flag, tag |
| Batch summary | End-of-run totals | Total found, succeeded, skipped, failed, cancelled flag |
| Hermes run specification | Tasking for one child session | Prompt, slug, label, expected report path |
| Hermes run result | Child completion facts | Success flag, error text, cancelled flag, bounded output tail |
| Transform result | One paste transform outcome | Text, direction/proofread note, words in, words out |
| Page result | One fetched page | Title, extracted text |
| Transcript result | One fetched video transcript | Video identifier, title, text, language code, generated flag, reused flag |

### 6.4 Configuration schema

Location: non-secret configuration in Hermes plugin settings (`plugins.entries.condensekit.settings.config`); provider and Exa keys as declared secrets in the active Hermes profile's secret storage (`$HERMES_HOME/.env`: `CONDENSEKIT_OPENROUTER_API_KEY`, `CONDENSEKIT_OPENCODE_GO_API_KEY`, `CONDENSEKIT_EXA_API_KEY`). A legacy `~/.config/condensekit/config.json` is validated, migrated once into Hermes settings and secrets on first load, and removed (or scrubbed of key material if removal fails). Hermes owns private storage permissions; CondenseKit never writes keys into plugin settings JSON. Schema version 2; older data migrates on load; saves always write schema 2.

| Setting | Type and range | Default | Purpose |
| --- | --- | --- | --- |
| `schema_version` | Integer; 1 or 2 accepted on load, 2 written | 2 | Schema marker and migration gate |
| `active_provider` | `openrouter` or `opencode_go` | `openrouter` | Selected gateway |
| `model_id` | String mirror of the active provider's model | OpenRouter default | Legacy compatibility mirror |
| `last_folder` | String | empty | Last selected working folder |
| `last_ratios` | List of integers drawn from 5, 10, 20; legacy single `last_ratio` migrated | `[5]` | Accepted legacy field; not restored |
| `ratio_tolerance_pct` | Integer 5–50 | 15 | Allowed deviation from target visible words |
| `max_ratio_retries` | Integer 0–5 | 2 | Maximum corrective length retries |
| `context_window_tokens` | Integer 4,096–1,000,000 | 32,000 | Context budget for single-pass and map-reduce decisions |
| `request_timeout_sec` | Integer 10–600 | 300 | Per-request model timeout |
| `last_youtube_url` | String | empty | Accepted legacy field; not restored |
| `last_words_target` | Integer; 0 or 20–10,000 | 0 | Accepted legacy field; not restored; 0 means off |
| `last_web_url` | String | empty | Accepted legacy field; not restored |
| `exa_api_key` | Declared secret `CONDENSEKIT_EXA_API_KEY` in Hermes profile secrets; write-only, masked and redacted | empty | Optional Exa retrieval key |
| `hermes_command` | Non-empty string | `hermes` | Hermes CLI command for analysis/research |
| `providers.openrouter` | Object: label, base_url, model_id in plugin settings; api_key stored as declared secret `CONDENSEKIT_OPENROUTER_API_KEY` (write-only) | Label OpenRouter; base `https://openrouter.ai/api/v1`; model `z-ai/glm-5.3-flash`; key empty | OpenRouter profile |
| `providers.opencode_go` | Object: label, base_url, model_id in plugin settings; api_key stored as declared secret `CONDENSEKIT_OPENCODE_GO_API_KEY` (write-only) | Label OpenCode Go; base `https://opencode.ai/inference/go/openai/v1`; model `glm-5.3-flash`; key empty | OpenCode Go profile |

Additional environment controls observed for development and diagnostics: legacy configuration migration path override (`CONDENSEKIT_CONFIG_PATH`, intended for development and tests), log path override, debug log level, and the XDG cache base used for the shared YouTube politeness stamp. *(E-021, E-032)*

### 6.5 Filesystem and naming conventions

| Artifact | Location or pattern | Evidence |
| --- | --- | --- |
| Configuration | Hermes plugin settings (`plugins.entries.condensekit.settings.config`) and declared profile secrets (`$HERMES_HOME/.env`: `CONDENSEKIT_OPENROUTER_API_KEY`, `CONDENSEKIT_OPENCODE_GO_API_KEY`, `CONDENSEKIT_EXA_API_KEY`) | E-021 |
| Legacy configuration | `~/.config/condensekit/config.json`; migrated once into Hermes settings/secrets on first load, then removed or scrubbed | E-021 |
| Diagnostic log | `~/.local/state/condensekit/app.log` (rotating, 2 MB × 3 backups) | E-032 |
| Ratio summary | `<folder>/<stem>.5x.md`, `.10x.md`, `.20x.md` | E-003 |
| Word-target summary | `<folder>/<stem>.<N>w.md`, N from 20 to 10,000 | E-003 |
| Paste summary | `<folder>/YYYY-MM-DD-NNN.md`, next = highest same-day sequence + 1 | E-003 |
| Raw page or transcript capture | `<folder>/<title>.txt` (sanitized title, capped, fallback domain or video identifier) | E-013, E-015 |
| Paste capture for file-consuming actions | `<folder>/YYYY-MM-DD-NNN.txt`, independent sequence | E-011 |
| Analysis copy | `<folder>/<stem>.analysis.md`; full report at `~/RESEARCH/<slug>/08_report/report.md` | E-017 |
| Research copy | `<folder>/<slug>.research.md`; full tree under `~/RESEARCH/<slug>/` | E-019 |
| Shared YouTube politeness stamp | `$XDG_CACHE_HOME/yttget/last-request`, default `~/.cache/yttget/last-request` | E-015 |
| Output temp files | Hidden temporary file in the target directory, 0600, renamed into place | E-029 |

### 6.6 Error taxonomy and handling

| Error class | Meaning | Handling |
| --- | --- | --- |
| Configuration error | Unreadable, corrupt, or invalid configuration | Startup offers reset to defaults or exit; save refuses invalid configuration |
| Extraction error (including empty and unsupported) | Unreadable bytes, corrupt archive, DRM-protected ebook, encrypted PDF, no extractable text, unsupported format | Item marked failed; batch continues |
| Model API error | Non-auth HTTP failure, malformed payload, exhausted retries | Summary item marked failed; batch continues |
| Model authentication error | HTTP 401 or 403 | Marked failed and halts the remaining batch; fatal message logged |
| Rate-limit error | HTTP 429 after retries | Item marked failed; batch continues |
| Cancellation | Cooperative cancel requested | Current step marked cancelled; run stops; completed outputs remain |
| Output write error | Could not write summary file | Item marked failed; batch continues |
| Transcript fetch error | Disabled captions, no track, unavailable, age-restricted, bot check, IP throttle, proof-of-origin required, empty transcript, invalid identifier | Item marked failed; batch continues |
| Web fetch error | Invalid URL, throttling or block, unsupported content, empty page, unreachable host | Item marked failed; batch continues |
| Hermes run error | CLI missing, launch failure, non-zero exit, missing report | Action marked failed with tail and session hint |
| Shared base error | All typed application errors derive from one base error type | Separates expected failures from unexpected exceptions, which are caught defensively at UI/worker boundaries |

*(E-005, E-013, E-016, E-020, E-023, E-028, E-030, E-031)*

### 6.7 Error handling and cancellation boundaries

- Per-item isolation: materialization, model, and write failures are caught per source or target, logged as outcomes, and counted; only authentication failure aborts the run.
- Unexpected exceptions at the worker boundary are caught and surfaced as fatal errors with the UI controls re-enabled, so a vanished network share or unexpected parser failure never wedges the application.
- Cancellation is cooperative: flags are checked at step boundaries, inside chunk loops, and within waits; in-flight HTTP work is bounded by timeout. Hermes children receive process-group termination because they are external processes the app can control directly.
- Hermes report verification is explicit: a zero exit status alone is not success; the expected report must exist on disk.

### 6.8 Build and packaging architecture

The build uses a PyInstaller specification that collects all subtitle-library submodules and bundles package metadata so the frozen executable can report its version. The resulting one-file executable plus an optional desktop launcher template is the delivery unit. The project's release notes report an offscreen launch smoke check (event loop alive, no tracebacks), fresh config creation on a scratch path, and frozen metadata inspection. Build reproduction and artifact verification steps are project-operational practice, not runtime behavior. *(E-026, E-033, E-037)*

---

## 7. Data Flow Pipelines

### 7.1 Folder summarization pipeline

A folder run iterates over targets, scans the folder per target inside the worker thread, partitions files into already-summarized and pending, then processes pending sources sequentially. For each source, the adapter materializes plain text and a visible-word count. The engine condenses the text either in one request or through map-reduce chunks, verifies visible words against the target, runs bounded corrective retries on the retained best draft, and the writer atomically writes the Markdown output. Every step emits a log outcome and a progress update.

```mermaid
graph LR
  A["Selected folder"] --> B["Top-level scan: whitelist, self-exclusion"]
  B --> C{"Output exists for target?"}
  C -->|yes| D["Log SKIPPED"]
  C -->|no| E["Adapter materializes source: extract text, count visible words"]
  E --> F{"Estimated tokens fit safe input?"}
  F -->|yes| G["Single condensation request"]
  F -->|no| H["Chunk, map each chunk, reduce to target"]
  G --> I{"Visible words within tolerance?"}
  H --> I
  I -->|yes| J["Atomic Markdown write"]
  I -->|no| K["Corrective retry on retained best draft, bounded"]
  K --> I
  J --> L["Log OK and advance progress"]
```

*(E-001, E-002, E-004, E-007, E-008, E-009, E-029)*

### 7.2 Paste workspace pipeline

The paste area serves three actions. Summarize writes daily-numbered Markdown outputs per target. Translate and proofread call the model (single or chunked) and replace the paste content in place without writing anything to disk. When analysis or research needs a file, pasted text is first saved as a daily-numbered `.txt` capture.

```mermaid
graph TD
  P["Paste area text"] --> Q{"User action"}
  Q -->|"Summarize Paste"| R["Daily-numbered Markdown output per target"]
  Q -->|"Translate DE to EN or EN to DE"| T["Single or chunked translation call"]
  Q -->|"Fix spelling and grammar"| U["Single or chunked proofreading call"]
  T --> V["Result replaces paste text in place"]
  U --> V
  P --> W["On-demand daily-numbered .txt copy for file-based actions"]
```

*(E-003, E-011, E-012, E-018)*

### 7.3 Web page and YouTube capture pipeline

Web and YouTube sources share the same shape: obtain a title, check for an existing `<title>.txt` capture, fetch only if no usable capture exists (for URL, the fetch also supplies the title), save the capture, then hand a unified source record to every selected action. The URL path prefers Exa when a key is configured and falls back to direct fetch; the YouTube path checks the capture before requesting captions.

```mermaid
graph TD
  URL["Web page URL"] --> UF["Polite fetch: Exa first if key configured, otherwise direct, with fallback"]
  UF --> UT["Derive sanitized title stem"]
  UT --> UC{"Existing title.txt capture?"}
  UC -->|yes| UR["Reuse saved text without overwriting the file"]
  UC -->|no| US["Save title.txt capture"]

  YT["YouTube URL or video id"] --> YTITLE["oEmbed title lookup"]
  YTITLE --> YC{"Existing title.txt transcript?"}
  YC -->|yes| YR["Reuse saved transcript; skip caption request"]
  YC -->|no| YCF["Caption request with politeness gap and bounded backoff"]
  YCF --> YS["Save title.txt capture"]

  UR --> M["Unified source record"]
  US --> M
  YR --> M
  YS --> M
  M --> ACT["Summarize, analyze, or research"]
```

*(E-013, E-015, E-016)*

### 7.4 Hermes delegation pipeline

Analysis and deep research both materialize a source file, build a prompt around the installed skill and the app-chosen slug, launch a headless Hermes child, verify the expected report on disk, copy it to the chosen folder, and extract a one-line summary for the log. The only structural difference is where the report copy lands and whether an existing copy is skipped or replaced.

```mermaid
graph TD
  A["User triggers analysis or research"] --> B{"Source needs a file?"}
  B -->|"paste text"| C["Save daily-numbered .txt copy"]
  B -->|"file, URL, or YouTube"| D["Use original document or saved raw capture"]
  C --> E["Build prompt: skill, source path, slug, report path, no-questions contract"]
  D --> E
  E --> F["Resolve Hermes CLI and launch headless child"]
  F --> G["Child runs installed skill and writes ~/RESEARCH/slug tree"]
  G --> H{"Expected report exists?"}
  H -->|no| I["Log failure tail and session-browsing hint"]
  H -->|yes| J["Copy report: stem.analysis.md or slug.research.md"]
  J --> K["Extract and log bottom line or executive summary"]
```

*(E-016, E-017, E-018, E-019)*

---

## 8. Extension and Integration Contract Specification

### 8.1 Extension model overview

The reference implementation has no in-process plugin loader, no dynamic code discovery, and no third-party extension registry. Its extension surfaces are four well-defined contracts: source adapters, output policies, model provider endpoints, and installed Hermes skills invoked through the CLI. A new input kind requires implementing a source adapter and an output policy in code; a new model gateway requires only a conforming OpenAI-compatible endpoint and configuration; a new delegated workflow requires an installed Hermes skill plus a prompt builder and runner use. This section specifies the contracts a clean-room implementation must preserve if it wants the same extension behavior.

### 8.2 Source adapter contract

A source adapter shall:

- Accept one source handle (file path, pasted text, or URL) plus whatever shared services it needs (extractor, fetcher, writer, word counter).
- Produce one uniform source record with: kind; display name used for output naming; local materialized path (nullable only for pasted text before a save); plain text; visible-word count.
- Honor a cancellation event at entry and during long operations.
- Never modify, move, or rename the original source.
- Save raw text captures exactly once and reuse an existing non-empty capture on later runs; deletion of the capture is the refresh signal.
- For fetched sources, sanitize the title into a bounded file stem and save the capture in the chosen folder.
- Expose an optional capability for sources without a file (pasted text): save a daily-numbered `.txt` source copy for file-consuming actions and return its path.
- Surface stage lines through an optional callback and raise typed errors for user-actionable failures.

**Required evidence:** file, paste, URL, and YouTube adapters satisfy this contract today; new kinds must produce the same source record and must be recognized by the self-exclusion rules if they emit captures. *(E-011, E-012, E-016, E-018)*

### 8.3 Output policy contract

An output policy shall:

- Declare whether existing outputs are skipped.
- Compute the target output path from the folder, source record, length target, and writer.
- Allocate daily-numbered names through the writer for paste outputs; never construct paths outside the selected folder.
- Match the naming rules in §6.5: `<stem>.<tag>.md` for file, URL, and YouTube sources; `YYYY-MM-DD-NNN.md` for paste outputs.
- Keep the self-exclusion pattern set in sync with every new output suffix, so batch scans and analysis-only scans never treat app output as source. *(E-002, E-003, E-004)*

### 8.4 Model provider contract

A provider configuration shall carry a label, an HTTPS base URL (plain HTTP only for localhost, 127.0.0.1, or ::1), an API key, and a model identifier whose namespace shape matches the gateway (OpenRouter vendor/model; OpenCode Go bare identifier). The transport shall:

- Send `POST {base_url}/chat/completions` with bearer authentication, JSON headers, and a self-identifying User-Agent.
- Send `x-opencode-session` with a stable per-run identifier when the provider is OpenCode Go.
- Include system and user messages, temperature 0.2, and the low reasoning-effort pin in every request.
- Treat 401/403 as fatal without retry; treat 429/5xx as transient with up to three bounded backoff retries; retry network failures twice and empty-content responses once; fail malformed responses immediately.
- Support cooperative cancellation inside all waits and enforce the configured request timeout.
- Validate the model identifier against the provider's namespace on both load (with migration) and save.

*(E-020, E-022, E-023, E-024)*

### 8.5 Hermes skill contract

A delegated action shall:

- Resolve the configured CLI command before launching and fail clearly if unavailable.
- Launch exactly one headless one-shot session: `chat -q <prompt> --quiet --max-turns 200`, under the normal Hermes approval policy with full toolsets enabled and no approval bypass.
- Build a prompt that names the skill, the materialized source path with a kind note, the app-chosen slug, and the expected report path; forbid questions; require inferred and labelled assumptions; for analysis, grant full collection authority and present the source as primary evidence rather than the evidence boundary.
- Expect the deliverable at `~/RESEARCH/<slug>/08_report/report.md` using the installed skill's own report structure, including a bottom-line or executive-summary section (numbered headings accepted).
- Verify the report file after a zero exit; treat missing reports and non-zero exits as failures with a bounded output tail and a session-browsing hint.
- Stream child output to the log and terminate the whole process group on cancel (graceful, five-second grace, forced).
- Keep the skills unbundled: the app-side contract is the invocation and report path, so output quality follows the user's installed skills. *(E-016, E-017, E-018, E-043)*

### 8.6 Configuration evolution contract

- New settings shall be additive and load with defaults when absent from older files; the schema version increments only for breaking changes.
- Validation ranges shall be explicit; save-time validation shall reject invalid configurations rather than writing them.
- Legacy migrations shall heal known-bad shipped values without overriding user-customized values.
- Secrets shall be stored only in the active Hermes profile secret storage (or supplied through it), never in plugin settings JSON, exposed only as write-only masked presence with no reveal action, redacted from logs, and never written to outputs.
- The config store shall expose a single load/save/validate surface; Settings shall merge edited fields and preserve unedited ones. *(E-020, E-021, E-030, E-032)*

### 8.7 Extension compliance checklist

Every new source kind, output kind, provider, or delegated skill shall preserve: source immutability; capture-once reuse; self-exclusion of new output suffixes; skip-if-exists semantics; visible-word length verification; sequential execution; polite network behavior; secret redaction; cancellation between steps; and the Hermes no-questions / full-authority / report-verification contract where delegated. *(E-002, E-004, E-005, E-016, E-027, E-028, E-032)*

---

## 9. Privacy Architecture Detail

### 9.1 Data classification and destinations

| Data | Stored where | Leaves the machine? | Destination and condition |
| --- | --- | --- | --- |
| Source documents and saved captures | Selected folder | Only when summarized, transformed, suggested, or delegated | Chosen model endpoint receives prompt text; Hermes child reads the source path; target website or Exa receives the URL; YouTube receives the video identifier and caption request |
| Pasted text | Paste area; daily `.txt` copy when a file-based action needs it | Only on model, transform, suggestion, or Hermes actions | Model endpoint receives the text; Hermes child receives the saved `.txt` path |
| API keys and Exa key | Active Hermes profile secret storage (`$HERMES_HOME/.env`) | Yes, as request credentials | Sent only to the respective service in authorization headers |
| Summaries, analysis copies, research copies | Selected folder; research tree under `~/RESEARCH/` | No | Local files only |
| Configuration | Hermes plugin settings and profile secrets | No | Local only |
| Log | Local rotating log and stderr | No | Redacted; secrets replaced with `[REDACTED]`; bearer tokens scrubbed |
| Hermes child session data | Local Hermes session store and `~/RESEARCH/<slug>/` | Yes, through the child's own configured provider and web tools | The child's provider configuration and skill behavior, independent of the app's provider settings |
| Shared YouTube politeness stamp | Local cache file | No | Local only |

*(E-013, E-015, E-016, E-017, E-019, E-021, E-022, E-032)*

### 9.2 Privacy data flow map

```mermaid
graph TD
  subgraph LOCAL["Stays on this machine"]
    L1["Source documents and saved captures"]
    L2["Summaries, analysis copies, research reports"]
    L3["Hermes plugin settings and profile secrets"]
    L4["Redacted diagnostic log"]
    L5["Local Hermes child session"]
    L6["Shared YouTube politeness stamp"]
  end

  subgraph REMOTE["Leaves this machine"]
    R1["Selected LLM provider"]
    R2["Optional Exa contents service"]
    R3["Target websites"]
    R4["YouTube oEmbed and caption endpoints"]
    R5["Hermes child provider and web tools"]
  end

  L1 -->|"document text and length instruction"| R1
  L3 -->|"API key in authorization header"| R1
  L1 -->|"page URL plus Exa key"| R2
  L1 -->|"page URL"| R3
  L1 -->|"video id and caption request"| R4
  L1 -->|"source path and task prompt"| L5
  L5 -->|"delegated research and collection"| R5
  L1 --> L2
  L3 --> L4
```

*(E-013, E-015, E-016, E-022, E-032)*

### 9.3 Local-first substitutions and open standards

| Reference dependency | Local or open-standard substitute | Requirement |
| --- | --- | --- |
| Cloud model gateway with fixed vendor API | OpenAI-compatible chat completions; any conforming endpoint, including a local server over localhost HTTP | Provider base URL and model identifier are per-provider configuration, editable in Settings |
| Exa clean page retrieval | Direct polite HTTP fetch with HTML/PDF extraction | Exa is optional; any Exa failure falls back automatically |
| Cloud storage or sync | None; local folder outputs, local config, local research tree | No remote storage integration exists |
| Cloud-hosted agent skills | Installed Hermes CLI and local Hermes skills | Analysis and research are the documented exception to self-contained packaging |
| App-side search API | No app key; searching is delegated to Hermes web tools | Brave Search is intentionally not wired |

*(E-013, E-020, E-022, E-033, E-036)*

### 9.4 Prohibited mechanisms

The following shall not be introduced:

- Reading browser cookies, browser databases, or other applications' data stores.
- Bypassing authentication, paywalls, or DRM; decrypting protected ebooks; OCR'ing content the user did not supply.
- Shell interpolation for file reading, writing, or path construction.
- Extracting archive members to disk during document parsing (prevents archive path traversal).
- Telemetry, analytics beacons, crash reporting to third parties, or hidden network calls.
- Retry loops, parallel fetching, or tight polling against third-party endpoints.
- Writing secrets to logs, outputs, window titles, or status lines.
- Confining a Hermes skill's evidence base when the user did not ask for it: delegated analysis prompt must permit the skill's full collection machinery.
- Silently overwriting existing summary or analysis outputs.

*(E-005, E-010, E-013, E-015, E-016, E-017, E-021, E-029, E-032, E-044)*

### 9.5 Retention and user control

- All persistence is local and user-visible: selected-folder outputs, `~/RESEARCH/<slug>/` trees, Hermes plugin settings and profile secrets, the log file, and the shared YouTube stamp.
- Nothing is uploaded except the data explicitly needed for the chosen action (see §9.1). There is no synchronization or backup.
- Deleting an output, capture, or research tree is the user's explicit refresh or cleanup control; the application regenerates on the next run when the output is absent.
- Deleting or clearing the config removes stored API keys.
- Cancelling a run leaves already-written outputs intact. *(E-004, E-005, E-019, E-021, E-028)*

---

## 10. Release Criteria

### 10.1 Stage map

| Stage | Scope | Exit criteria | Status in evidence |
| --- | --- | --- | --- |
| MVP / v1.0 baseline | Folder batch summarization at 5x/10x/20x; paste summarization to daily files; visible-word fidelity with tolerance and retries; map-reduce chunking for large documents; OpenRouter and OpenCode Go provider presets; local 0600 config; atomic writes; cooperative cancel; self-exclusion; one-file ELF | FR-01–FR-02, FR-05–FR-12, FR-13, FR-26–FR-33 for the v1 scope; tests for scanner, extractor, counter, summarizer, client, config, writer, batch and paste pipelines; lint and type checks clean; packaged artifact launches | Reported by design/technical docs and bump history (1.0.0 → 1.1.0); live tests not run in this analysis *(E-026, E-033, E-037)* |
| v1.1.0 | YouTube transcript source; save-once `<title>.txt` capture with shared politeness stamp; config additive field; cancel inside waits | FR-03–FR-04, FR-18; transcript fetcher tests; packaged artifact with new dependency collected; live transcript and fetch-to-summarize checks | Reported by v1.1 release notes; tests observed at analysis revision *(E-015, E-026)* |
| v1.2.0 (current package version) | Unified source layer; explicit word targets; URL source with optional Exa retrieval and direct fallback; paste translate and proofread; intelligence analysis and deep research via Hermes CLI; updated self-exclusion; skip-if-exists alignment across modes; v1.3 layer withdrawn; release metadata bundled; low-reasoning effort pin; 300-second default timeout | FR-03–FR-04, FR-06–FR-09, FR-11–FR-12, FR-14–FR-19, FR-20–FR-25, FR-27–FR-29, FR-33; 433 tests pass; lint/type reported clean; live analysis and research spikes reported pass; two live provider runs reported on the previously failing transcript; frozen metadata and offscreen smoke reported | rc1, rc2 tagged; rc3 notes built from branch head, not tagged at analysis time; 433 tests pass observed *(E-024, E-025, E-026, E-035, E-043)* |
| v1.3 (withdrawn) | Intermediate source-file format | Not a release goal; reverted in main | Withdrawn; no requirements retained *(E-035)* |
| Post-v1.2 / v2 candidates | No committed scope in evidence; non-goals in §2.4 remain deferred unless separately approved | n/a | Unknown — requires owner decision *(E-040, E-041)* |

### 10.2 Release gate checklist (any candidate)

A release candidate of any stage shall satisfy:

1. Full test suite green; lint and type checks clean (project-documented gate). *(E-026, E-037)*
2. Release notes written with source revision, artifact identity, and verification summary. *(E-037)*
3. Frozen binary smoke: offscreen launch leaves the event loop alive with no traceback; a scratch config is created with 0600 permissions; package version is reported from bundled metadata. *(E-026)*
4. Interactive changes to the Hermes integration get at least one live spike through the app's own runner against the real CLI, with the verdict recorded. *(E-037)*
5. No regression in the source-pipeline invariants: originals untouched; captures saved once and reused; self-generated outputs excluded; existing outputs skipped; renderable Markdown with visible-word targets; secrets redacted. *(E-002, E-004, E-005, E-032)*

### 10.3 Current release status at analysis time

- Package version 1.2.0; HEAD on `fix/reasoning-effort-and-timeout` at `a92a2a2`; rc2 is tagged; rc3 release notes exist as untracked files on the branch and state the build was not tagged pending approval. The branch is one commit ahead of local main (`c17849f`), adding the 300-second default timeout. *(E-024, E-025, E-043)*
- The test suite passes at this revision (433 tests). *(E-025)*

---

## 11. Evidence Ledger

| ID | Claim | Class | Evidence | Confidence |
| --- | --- | --- | --- | --- |
| E-001 | Top-level-only scan, case-insensitive name sort, whitelist of 14 document extensions; structured data ignored | Observed | `src/condensekit/files/scanner.py`, `tests/unit/test_scanner.py` | High |
| E-002 | Self-exclusion covers ratio, word-target, analysis, research, and dated paste outputs in batch and analysis-only scans | Observed | `src/condensekit/files/scanner.py`, `tests/unit/test_scanner.py` | High |
| E-003 | Output naming and allocation: `<stem>.<tag>.md` for file/URL/YouTube; daily `.md` for paste, next number = highest existing + 1, no skip | Observed | `src/condensekit/sources/policies.py`, `src/condensekit/files/writer.py`, `tests/unit/test_writer.py` | High |
| E-004 | Skip-if-exists for summaries and analysis; paste never skipped; research copy written per completed run | Observed | `src/condensekit/workers/source_runner.py`, `src/condensekit/workers/research_worker.py`, `docs/superpowers/specs/2026-12-12-v1.2-source-layer-and-actions-design.md` | High |
| E-005 | No application path mutates or moves source documents; writes create new files only | Observed | source modules for scanner, extractor, adapters, writer | High |
| E-006 | Length targets: ratios 5/10/20 plus absolute 20–10,000 words; 10-word floor; tags `Nx` and `Nw` | Observed | `src/condensekit/domain/models.py`, `docs/superpowers/specs/2026-12-12-v1.2-source-layer-and-actions-design.md` | High |
| E-007 | Visible-word counting: CommonMark + tables to HTML, script/style removed, text extracted, Unicode word pattern; `.md` and `.html` counted on rendered/stripped text | Observed | `src/condensekit/text/word_counter.py`, `src/condensekit/files/extractor.py`, `tests/unit/test_word_counter.py` | High |
| E-008 | Tolerance default 15% (5–50), retries default 2 (0–5), corrective prompt carries current best draft, closest candidate retained, off-target retained with warning | Observed | `src/condensekit/engine/summarizer.py`, `tests/unit/test_summarizer.py`, `src/condensekit/config/store.py` | High |
| E-009 | Map-reduce: 3.5 chars/token, 60% safe input, 85% chunk budget, paragraph→sentence→hard split, sub-ratio half effective ratio min 2, chunk target min 40 words, recursion cap 5 | Observed | `src/condensekit/text/chunking.py`, `src/condensekit/engine/summarizer.py` | High |
| E-010 | Pure-Python in-memory extraction; PDF text layer; encrypted PDFs rejected; EPUB spine order and DRM detection allowing font obfuscation only; DOCX/ODT/RTF/FB2 handlers | Observed | `src/condensekit/files/extractor.py`, `tests/unit/test_extractor.py`, `docs/Design Document.md` | High |
| E-011 | Pasted text is in-memory; file-consuming actions save a daily-numbered `.txt` copy with its own sequence | Observed | `src/condensekit/sources/adapters.py`, `src/condensekit/files/writer.py`, `src/condensekit/workers/research_worker.py` | High |
| E-012 | Paste transforms: translate DE↔EN (mixed→English) and same-language proofread; chunked when oversized; in-place; nothing written to disk; marker line stripped | Observed | `src/condensekit/engine/transformer.py`, `src/condensekit/ui/main_window.py`, `tests/unit/test_transformer.py` | High |
| E-013 | Web fetch: browser UA and accept headers, 30 s timeout, redirects, HTML/text/PDF; direct path max 3 attempts with 10 s then 30 s waits; Exa first with one 10 s re# DocCondenser — Clean-Room Product Requirements Document

| Field | Value |
| --- | --- |
| Document ID | DC-PRD-001 |
| Version | 1.0.0 |
| Date | 2026-12-29 |
| Status | Draft for review |
| Analysis method | Software architecture analysis (codebase reverse engineering) |
| Source revision | `a92a2a2` on branch `fix/reasoning-effort-and-timeout`, package version 1.2.0, 433 tests passing |
| Classification | Clean-room architecture and requirements specification |

## Revision History

| Version | Date | Author | Summary of Changes |
| --- | --- | --- | --- |
| 1.0.0 | 2026-12-29 | Hermes (architecture analysis) | Initial clean-room PRD derived from the repository at the stated revision. |

**Clean-room notice.** This document specifies behavior, architecture, and integration contracts in natural language. It contains no source code samples, no private implementation identifiers, and no line-level derivative detail from the reference codebase. Where the analysis cites repository files, they appear only in the evidence ledger as pointers to the evidence, not as implementation instructions. All diagrams are Mermaid; no ASCII art is used.

**How to read this document.** Requirements use the word "shall" for mandatory behavior and "may" for optional behavior. Evidence labels are defined in §1.4. Every functional and non-functional requirement carries an evidence reference such as *(E-012)*; the ledger in §11 states whether each claim is observed, reported, inferred, or unknown. Section 13 states the boundary to neighboring engineering skills: this document stops at requirements and design.

**Related project documents.** [System Design Document](Design%20Document.md) · [Technical Specification](Technical%20Specification.md) · [v1.2 source layer and actions design](superpowers/specs/2026-12-12-v1.2-source-layer-and-actions-design.md) · [YouTube transcript source design](superpowers/specs/2026-12-05-youtube-transcript-source-design.md)

---

## 1. Scope, Method, and Confidence

### 1.1 Purpose

This PRD is the clean-room baseline for an independent implementation, rewrite, or major evolution of DocCondenser. It describes what the product does, how its layers fit together, what its external contracts are, and what constraints protect the user's documents and secrets. It is written so a new codebase can be built from it without copying the reference implementation.

### 1.2 System under analysis

| Attribute | Value | Evidence |
| --- | --- | --- |
| Product | DocCondenser | E-001 |
| Category | Single-user desktop document condensation workbench | E-001, E-005 |
| Primary platform | Ubuntu Linux, x86_64 desktop | E-034 |
| Stack | Python 3.12–3.13, PySide6 (Qt 6) | E-001, E-034 |
| External services | OpenAI-compatible chat-completions endpoint (OpenRouter or OpenCode Go presets); optional Exa contents service; target websites; YouTube endpoints; local Hermes CLI for delegated actions | E-013, E-015, E-016, E-020, E-022 |
| Persistent state | Local JSON configuration, local log file, user-folder Markdown and text outputs, `~/RESEARCH/` trees, one shared politeness stamp file | E-003, E-011, E-017, E-020, E-032 |
| Database | None | E-005, E-020 |
| Packaging | One-file self-contained executable plus an optional desktop launcher template | E-033 |
| Package version at analysis | 1.2.0 | E-025 |

### 1.3 Surfaces included and excluded

**Included.** Every application module (presentation, orchestration, source layer, acquisition, processing engines, model transport, Hermes integration, configuration, observability, packaging), the test suite, the project's design documents, specification documents, release notes, and repository history relevant to withdrawn work.
try then fallback; Exa text cap 200,000 chars | Observed | `src/condensekit/web/fetcher.py`, `tests/unit/test_web_fetcher.py` | High |
| E-014 | Exa pricing quoted as $1 per 1,000 pages and roughly 10,000 free pages per month (2026-12-12) | Reported | `docs/superpowers/specs/2026-12-12-v1.2-source-layer-and-actions-design.md` §2.4 | Medium |
| E-015 | YouTube: URL/id parsing; oEmbed title first; existing `<title>.txt` reused and caption request skipped; shared ≥2 s stamp at `~/.cache/yttget/last-request`; 1 s title gap; max 2 requests; 10/30 s backoff; caption cleanup; manual-track preference; friendly error mapping | Observed | `src/condensekit/youtube/fetcher.py`, `docs/releases/v1.1.0-rc1/RELEASE-NOTES.md`, `tests/unit/test_youtube_fetcher.py` | High |
| E-016 | Hermes child invocation: resolve CLI, one-shot with quiet/200-turn flags under normal approval policy, full toolsets, one child at a time, streamed output, nonzero exit or missing report fails, bounded 30-line tail, process-group kill (SIGTERM, 5 s grace, SIGKILL) | Observed (updated for Hermes-managed approval policy) | `src/condensekit/hermes/runner.py`, `tests/unit/test_hermes_runner.py` | High |
| E-017 | Hermes prompts: skill name, source path + kind note, slug, delivery path, no-questions/infer-and-label-assumptions; analysis prompt grants full collection authority and primary-evidence framing; report path `~/RESEARCH/<slug>/08_report/report.md`; slug ≤6 words, ≤64 chars, fallback `source`; numbered-heading summary extraction ≤900 chars | Observed | `src/condensekit/hermes/prompts.py`, `src/condensekit/hermes/collect.py`, `tests/unit/test_hermes_prompts.py`, `tests/unit/test_hermes_collect.py`, `docs/releases/v1.2.0-rc2/RELEASE-NOTES.md` | High |
| E-018 | Analysis: once per source; `<stem>.analysis.md`; skip if exists; analysis-only folder run needs no app API key; failed analysis does not block source targets; paste/URL/YouTube handlers check API key in the UI | Observed | `src/condensekit/workers/source_runner.py`, `src/condensekit/ui/main_window.py`, `tests/unit/test_runner.py` | High |
| E-019 | Deep research: four source kinds; topic suggestions 3–5 via one call on ≤20,000 chars; instructions required; slug from instructions; copy `<slug>.research.md`; both paths logged; no app API key required for the research run itself | Observed | `src/condensekit/engine/suggest.py`, `src/condensekit/ui/research_panel.py`, `src/condensekit/workers/research_worker.py`, `src/condensekit/ui/main_window.py` | High |
| E-020 | Provider presets and per-provider profiles; namespace validation (OpenRouter slash, Go bare); stale Go URL repair; legacy single-model migration; schema 2 additive fields; range validation; invalid saves refused | Observed | `src/condensekit/config/store.py`, `tests/unit/test_config_store.py` | High |
| E-021 | Config storage: `~/.config/condensekit/config.json`, env override, atomic rewrite, 0600 file and 0700 directory from creation, corrupt-config reset dialog | Observed | `src/condensekit/config/store.py`, `src/condensekit/app.py`, `tests/unit/test_config_store.py` | High |
| E-022 | Model request: `POST /chat/completions`; bearer, JSON headers, `condensekit/1.0` User-Agent; Go `x-opencode-session`; temperature 0.2; `reasoning_effort: low`; HTTPS-only except localhost HTTP; response from first choice message | Observed | `src/condensekit/llm/client.py`, `tests/unit/test_llm_client.py`, `docs/releases/v1.2.0-rc3/RELEASE-NOTES.md` | High |
| E-023 | Transport retries: 401/403 fatal; 429/5xx up to 3 retries with 1/2/4 s waits; network up to 2 retries; empty content retried once; malformed payload fatal; timeout default 300 s (10–600) | Observed | `src/condensekit/llm/client.py`, `src/condensekit/config/store.py`, `tests/unit/test_llm_client.py`, `tests/unit/test_config_store.py` | High |
| E-024 | Live measurements: OpenRouter default effort returned null content at 300 s; low effort returned full summary in ~20–24 s; OpenCode Go degraded runs took 105–161 s per call, one exceeding 120 s | Reported | `docs/releases/v1.2.0-rc3/RELEASE-NOTES.md` | Medium-high |
| E-025 | 433 tests pass and installed package metadata reports version 1.2.0 at revision `a92a2a2` | Observed | test suite run and metadata query during this analysis | High |
| E-026 | Release notes report lint/type clean, 88.7 MB one-file ELF, frozen metadata check, offscreen smoke with fresh config, installed-path check for v1.2 release candidates | Reported | `docs/releases/v1.2.0-rc1/RELEASE-NOTES.md`, `docs/releases/v1.2.0-rc2/RELEASE-NOTES.md`, `docs/releases/v1.2.0-rc3/RELEASE-NOTES.md` | Medium-high |
| E-027 | Sequential execution: single active worker, scan inside worker thread, signals to UI, controls disabled while running, scan/computation off the Qt main thread | Observed | `src/condensekit/workers/runner.py`, `src/condensekit/workers/source_runner.py`, `src/condensekit/ui/main_window.py`, `tests/unit/test_runner.py`, `docs/Design Document.md` | High |
| E-028 | Cancellation: cooperative checks between steps, inside chunk loops, and in waits (≤0.25 s slices); in-flight HTTP bounded by timeout; completed outputs remain; cancelled outcome and summary flag; Hermes process-group kill | Observed | `src/condensekit/workers/source_runner.py`, `src/condensekit/llm/client.py`, `src/condensekit/youtube/fetcher.py`, `src/condensekit/web/fetcher.py`, `src/condensekit/hermes/runner.py`, tests | High |
| E-029 | Output writer: temp file 0600 + fsync + replace with cleanup; direct-write fallback on OSError; typed write error; paths confined to chosen folder | Observed | `src/condensekit/files/writer.py`, `tests/unit/test_writer.py` | High |
| E-030 | UI composition; settings fields and validation warning; missing-key banner; settings save preserves unedited fields; immediate persistence of ratios, word target, last folder, last URLs | Observed | `src/condensekit/ui/main_window.py`, `src/condensekit/ui/settings_dialog.py`, `src/condensekit/ui/research_panel.py`, `tests/unit/test_ui.py` | High |
| E-031 | Preconditions and guards: target-or-analysis requirement; API key checks; non-empty paste; valid web URL; valid YouTube id; instructions; Hermes CLI resolution; auth error halts batch | Observed | `src/condensekit/ui/main_window.py`, `src/condensekit/workers/source_runner.py`, `src/condensekit/workers/runner.py`, tests | High |
| E-032 | Logging: rotating file 2 MB × 3 at `~/.local/state/condensekit/app.log` (env override), stderr handler, INFO/DEBUG env switch, redaction of all configured keys and bearer tokens through a mutable secret registry, key fields write-only and masked in UI (no reveal toggle) | Observed | `src/condensekit/observability/logging_setup.py`, `src/condensekit/app.py`, `src/condensekit/ui/settings_dialog.py`, `tests/unit/test_logging_setup.py`, `tests/unit/test_secret_registry.py` | High |
| E-033 | Packaging: PyInstaller one-file x86_64 ELF, metadata bundled so version reports, desktop launcher template, package version 1.2.0; only runtime exception is Hermes CLI for analysis/research | Observed and reported | `pyproject.toml`, `pyinstaller/`, `docs/releases/v1.2.0-rc2/RELEASE-NOTES.md`, `docs/releases/v1.2.0-rc3/RELEASE-NOTES.md` | High |
| E-034 | Design document claims Ubuntu 24.04/26.04 X11 and Wayland testing | Reported | `docs/Design Document.md` §8 | Low-medium |
| E-035 | v1.3 intermediate source-file layer withdrawn; revert carried in main; `.source.md` files are ordinary sources again | Reported | `docs/releases/v1.2.0-rc2/RELEASE-NOTES.md`, `docs/releases/v1.2.0-rc3/RELEASE-NOTES.md`, git history | High |
| E-036 | Brave Search intentionally not wired; searching happens inside Hermes | Observed and reported | `README.md`, `docs/superpowers/specs/2026-12-12-v1.2-source-layer-and-actions-design.md` | High |
| E-037 | Project workflow gates: spec/plan before code, test-first, full suite plus lint/type clean, written release notes, live Hermes integration spike, build verification | Reported | `docs/releases/`, `docs/superpowers/plans/`, `docs/superpowers/specs/` | Medium-high |
| E-038 | Documentation discrepancy: design document describes the next paste sequence as the lowest unused number; the implementation allocates highest existing same-day sequence + 1 | Observed | `docs/Design Document.md` §5.3 vs `src/condensekit/files/writer.py`, `tests/unit/test_writer.py` | High |
| E-039 | No cross-process lock around configuration; multi-instance behavior unverified | Observed and unknown | `src/condensekit/config/store.py` (in-process lock only) | Medium |
| E-040 | Battery/power impact, accessibility conformance, and localization are not assessed or specified | Unknown | no evidence in repository | — |
| E-041 | Provider catalogs and default model identifiers can drift after the 2026-12-01 live verification | Unknown | `docs/Design Document.md` §5.1, `src/condensekit/config/store.py` comments | Low-medium |
| E-042 | Hermes children have no timeout; the 200-turn cap and Cancel are the controls; child runs bill through the user's own Hermes provider configuration | Observed and reported | `src/condensekit/hermes/runner.py`, `docs/superpowers/specs/2026-12-12-v1.2-source-layer-and-actions-design.md` §6 | High |
| E-043 | Analysis prompt was re-tasked after a live run performed no web search; tests pin primary-evidence-plus-collection-authority wording | Reported | `docs/releases/v1.2.0-rc2/RELEASE-NOTES.md`, `tests/unit/test_hermes_prompts.py` | Medium-high |
| E-044 | Installed Hermes skills are not bundled; analysis and research output quality follows the user's installed skill set | Reported | `docs/superpowers/specs/2026-12-12-v1.2-source-layer-and-actions-design.md` §2.3, `docs/releases/v1.2.0-rc1/RELEASE-NOTES.md` | Medium-high |
| E-045 | Design document version lags implementation (draft 1.1.0 era while package is 1.2.0); v1.2 specification and release notes carry later behavior | Observed | `docs/Design Document.md` header, `pyproject.toml`, `docs/superpowers/specs/2026-12-12-v1.2-source-layer-and-actions-design.md` | High |

---

## 12. Assumptions, Open Questions, and Unknowns

### 12.1 Recorded assumptions

- PDF handling is text-layer only; scanned image-only PDFs are rejected as empty, and no OCR is attempted. *(E-010)*
- Ebook support assumes DRM-free content; only font obfuscation is tolerated during EPUB validation. *(E-010)*
- Very short sources use a 10-visible-word floor so summaries remain coherent. *(E-006)*
- Stem-based output naming with existence-only idempotency means two source formats sharing a stem collide: the first processed creates the output and the later one is skipped. *(E-003, E-004)*
- Token estimation uses a conservative character-to-token heuristic (3.5) so no tokenizer binaries need bundling. *(E-009)*
- Outputs are UTF-8 Markdown with LF newlines; source files are read as UTF-8 with a Latin-1 fallback for plain text. *(E-007, E-010, E-029)*

### 12.2 Open questions

1. Should the daily paste sequence truly be "lowest unused number" (as one design document states) or "one above the highest existing sequence" (observed)? The PRD adopts observed max+1; owner confirmation is recommended. *(E-038)*
2. Should research report copies be overwritten silently on a re-run (observed), or should they follow skip-if-exists like summaries and analyses? *(E-004)*
3. Should multiple simultaneous application instances be supported? No cross-process config lock exists. *(E-039)*
4. Are accessibility and localization requirements in scope for a future version? *(E-040)*
5. Should the hermes command be validated at start-up as well as at run time? Observed validation happens when research is requested and when analysis runs. *(E-031)*
6. Should model defaults be refreshed automatically, or remain verified snapshots with manual edits in Settings? *(E-020, E-041)*

### 12.3 Documentation and implementation discrepancies

- The design document's "lowest unused" paste sequence statement conflicts with the observed max+1 allocation (`E-038`).
- The design document header still says version 1.1.0 draft while the package version is 1.2.0 and the v1.2 spec plus release notes describe newer behavior (`E-045`).
- Earlier release notes describe no determinate progress bar for paste/URL/YouTube modes; the unified runner emits per-target progress, while the progress bar still does not represent in-flight fetch or Hermes phases (`E-030`).
- The design document's FR list predates explicit word-count targets, URL mode, transforms, analysis, and deep research; those requirements come from the v1.2 spec and release notes.

### 12.4 Unknowns to resolve before reimplementation

- Measured performance envelope on large books and on slow network shares (only bounded algorithms and timeouts are observed, not benchmarks).
- Real latency and failure-rate distribution per provider from production use (only anecdotal live measurements are reported).
- Behavior of installed Hermes skills across versions and the resulting drift in report formats (`E-044`).
- Multi-instance configuration behavior (`E-039`).
- Battery, accessibility, and localization posture (`E-040`).

---

## 13. Boundary to Neighboring Skills

This document is a clean-room requirements and architecture specification derived from repository evidence. It stops before implementation planning, code changes, API evolution semantics, data-platform strategy, migration execution, security auditing, or releases.

- Implementation planning from this PRD belongs to the implementation-planning / writing-plans skill in the upstream collection.
- Formal API and interface evolution beyond the contracts in §8 belongs to `api-design-and-evolution`.
- Data-platform and storage strategy belongs to `data-architect`.
- Approved cross-system migration execution belongs to `migration-engineering`.
- Direct code review, bug hunting, and security auditing are out of scope for this analysis and were not performed.

No implementation or migration work is proposed here; the deliverable is the specification itself.

---

## 14. Clean-Room and QA Verification

### 14.1 Clean-room checks

- **No source code samples:** no fenced code blocks other than Mermaid diagrams; protocol strings, filename patterns, and setting names only.
- **No private implementation identifiers:** architecture layers, components, and concepts are described in natural language; repository paths appear only in evidence citations.
- **No line-level derivative detail:** requirements state behavior and contracts, not implementation steps.
- **Facts and uncertainties labelled:** each requirement cites an evidence ID; the ledger distinguishes observed, reported, inferred, and unknown claims; unknowns are explicit in §12.

### 14.2 Diagram and link checks

- All diagrams use `mermaid` code fences; no ASCII box-drawing characters appear in the document.
- Data flows are split per pipeline (§7.1, §7.2, §7.3, §7.4) plus the overall architecture (§3.1) and the privacy map (§9.2).
- Every relative Markdown link resolves to an existing file; referenced project design documents link back to this PRD.

### 14.3 Cross-reference audit

| Concept | Requirements | Architecture | Contracts | Privacy / release |
| --- | --- | --- | --- | --- |
| Source immutability | FR-05, P-01 | §3.2 | §8.2 | §9.4, §10.2 |
| Capture save-once and reuse | FR-04, FR-16 | §3.2, §7.3 | §8.2 | §9.5 |
| Self-exclusion and skip-if-exists | FR-06, FR-09 | §3.2 | §8.3 | §9.4, §10.2 |
| Visible-word length targets | FR-07, FR-10, FR-11, FR-12 | §3.2, §7.1 | — | §10.1 |
| Provider transport and retries | FR-23–FR-25 | §3.2, §6.2 | §8.4 | §9.1, §9.3 |
| Hermes delegation contract | FR-19–FR-22 | §3.2, §7.4 | §8.5 | §9.4, §10.2 |
| Secrets and log redaction | FR-26, FR-27, FR-32 | §6.4, §6.5 | §8.6 | §9.4, §10.2 |
| Cancellation and sequential execution | FR-30 | §3.3, §6.7 | §8.7 | §9.5 |
| Packaging and provenance | FR-33 | §6.8 | — | §10.2 |

### 14.4 QA findings

- Evidence IDs were checked for uniqueness and for coverage by at least one requirement or section.
- Requirement IDs are contiguous and stable (FR-01–FR-33, NFR-01–NFR-17).
- No secret values, live configuration contents, or user-specific paths beyond documented defaults appear in this document.
- The document intentionally records discrepancies rather than silently normalizing them (§12.3).
