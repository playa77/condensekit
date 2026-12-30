# ADR 0004: Hermes SDK services and the integrated workbench

- Status: accepted; amended by [ADR 0005](0005-remove-editor-and-stateless-text-tools.md)
- Date: 2026-12-30
- Requirement links: PRD FR-22, FR-26, FR-27, FR-32, E-030, E-031
- Plan: CondenseKit implementation plan, `todos.md` (sections 3.1–3.3 and 4.5)
- README: [README.md](../../README.md)

## Context

CondenseKit runs inside Hermes Desktop 2.6+ and the local Hermes gateway. The
first implementation used a legacy router contract, a standalone config file at
`~/.config/condensekit/config.json`, and inherited process environments. That
did not match the Hermes plugin SDK, left keys outside Hermes profile secret
storage, and could leak approval-bypass switches or unrelated secrets into
delegated children. The workbench UI also exposed a batch-oriented dashboard
rather than an integrated task workspace.

## Decision

- **Hermes SDK plugin and dashboard backend.** The package entry exports
  `plugin = Plugin()` from `hermes_sdk`. The dashboard manifest exposes a
  `dashboard_backend` factory whose router is mounted by Hermes at
  `/api/plugins/condensekit`; no module-level router singleton is exported.
- **Per-profile bound services.** The router factory binds one `Service` per
  Hermes profile/home/data directory from the request-scoped
  `DashboardServices.services`. Background batch work retains that bound
  services object so events, settings and secrets stay tied to the serving
  profile.
- **Hermes-managed settings and secrets.** Non-secret configuration lives in
  Hermes plugin settings (`plugins.entries.condensekit.settings.config`).
  Provider and Exa keys are declared secrets in `plugin.yaml` and stored in the
  active Hermes profile secret storage (`$HERMES_HOME/.env`). Key responses are
  write-only: only masked presence and a short suffix are returned, and there
  is no show-all or reveal endpoint. On first load, a legacy
  `~/.config/condensekit/config.json` is validated, migrated once (secrets
  first, then settings), and removed; if removal fails it is scrubbed. A
  leftover legacy file found alongside existing settings is also removed or
  scrubbed.
- **Delegated child environment.** Analysis and research run one headless
  `hermes` child without `--yolo` or approval-bypass flags. The child
  environment comes from `Services.process_env(())` when that callable exists
  (with approval-bypass variables stripped). Hermes v1.1.2 has no
  `Services.process_env`, so production uses a minimal runtime allowlist built
  from the serving profile home (`HERMES_HOME`) with provider keys, unrelated
  secrets and approval-bypass variables removed. Isolated tests fall back to a
  copied environment with approval-bypass variables removed.
- **Integrated Workbench UI.** The desktop half registers one workspace page at
  `/condensekit` with a central task list, task inspector, Activity drawer
  (Current, History, Log) and Editor for disk-backed working text. Sidebar/rail
  and command-palette entries navigate to that page. User-facing copy uses plain
  task verbs and nouns.

## Consequences

- Settings and keys follow the active Hermes profile; switching profiles gets
  a separate `Service` and does not mix configuration.
- Hermes owns settings and secret storage and redaction; CondenseKit never
  writes keys into plugin settings JSON or returns them in API responses.
- Unattended analysis and research may have tool calls denied by the normal
  Hermes approval policy. Users configure Hermes approvals or the
  command/tool allowlist for installed skills; denial errors point there.
- The legacy `~/.config/condensekit/config.json` is not used after migration.
- Runtime batch, workdoc, log and research data remain in their existing local
  XDG/plugin-data locations to avoid a data migration.

## Amendment (ADR 0005)

The Workbench has two top-level tabs, **Workbench** and **Text tools**, and no
Editor. The disk-backed working-document system is removed. **Text tools**
provides stateless in-memory **English<-->German** and **Properly** transforms
with cancellation and no disk state. Every add dialog (files, folder, web and
YouTube) exposes the same operation, operation-specific fields and output
folder controls, and the Add to tasks toolbar is the single add-action region.
Legacy `workdocs/` files remain untouched and are no longer read or written.
