# ADR 0006: Hermes host model provider fallback for CondenseKit model work

- Status: accepted
- Date: 2026-12-30
- Amends: [ADR 0004](0004-hermes-sdk-services-and-workbench.md)
- README: [README.md](../../README.md)

## Context

CondenseKit originally required its own provider profile and API key (OpenRouter
or OpenCode Go) in addition to Hermes's model configuration. On systems where
Hermes already uses one provider (for example OpenCode Go as the sole inference
provider), the workbench warned that the unused OpenRouter key was missing and
Text tools could fail even though Hermes had a working model route.

## Decision

- Model operations use Hermes's active model provider through the plugin SDK
  `Services.llm` service when no explicit CondenseKit provider key is stored for
  the selected provider. The host service owns routing, credentials, timeouts
  and reporting; CondenseKit supplies only the system/user messages and receipt
  metadata.
- Existing CondenseKit provider profiles and declared secrets remain supported
  as optional overrides. When the active CondenseKit provider has a stored key,
  the direct OpenAI-compatible provider path is used as before.
- Settings responses include non-secret host model status (availability, label,
  provider and model) and whether the host fallback is in use. The workbench
  suppresses missing-key warnings when the host model is available and explains
  that provider profiles are optional overrides in Settings.
- Text tools and batch operations share the same provider resolution path.
- The Hermes plugin SDK `Services.llm` contract is used without provider/model
  override flags, so no extra plugin trust grants are required.

## Consequences

- A Hermes user with a configured active model provider (such as OpenCode Go)
  can use Text tools and task model operations without storing a duplicate key.
- Explicit CondenseKit provider overrides continue to work and take precedence
  when configured.
- Host-managed calls inherit Hermes's active model, routing and usage controls;
  CondenseKit no longer reproduces HTTP retry/session semantics on that path.
- Stale gateway processes must be restarted after backend updates; the UI now
  reports a clear recovery message if the Text tools routes are not loaded.
