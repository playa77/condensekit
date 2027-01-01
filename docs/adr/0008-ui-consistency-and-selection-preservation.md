# ADR 0008: Shared UI primitives and selection preservation

- Status: accepted
- Date: 2027-01-01
- Amends: [ADR 0005](0005-remove-editor-and-stateless-text-tools.md)
- Task link: UI consistency audit (approved session plan, 2027-01-01)
- README: [README.md](../../README.md)

## Context

The host context menu takes focus away from plugin content, which hides native
selection highlights. The first fix mirrored the selected text in the **Text
tools** textarea only, even though the same host behavior affects every
textarea, single-line text input and selectable read-only text in the plugin.
Other UI contracts had also accumulated per-component treatments: buttons and
icons mixed shared classes with one-off variants and glyphs, dialogs differed in
header close behavior and dismissal while busy, clipboard feedback existed only
in Text tools, and field, alert, status and empty-state markup was repeated in
each view.

## Decision

- **Shared UI primitives.** `desktop/src/ui.jsx` provides `Button`,
  `IconButton`, `Dialog`, `Field`, `Alert`, `StatusLine`, `EmptyState` and
  `CopyButton`; `desktop/src/icons.jsx` provides the shared SVG action icons and
  `desktop/src/clipboard.js` owns clipboard access with the legacy fallback.
  Workbench, Text tools, task list/row/inspector, Activity, Settings, source
  dialogs and the clear-queue confirmation use these primitives.
- **One dialog contract.** All plugin dialogs use `Dialog`: the same header with
  title and **Close**, the same translucent dimmed scrim over the visible page,
  the same focus trap, and the same Escape/backdrop/button close rules. While a
  dialog operation is busy, Escape, backdrop clicks, header **Close** and footer
  dismissal controls do not close it.
- **One button and field contract.** Standard actions use the shared `Button`
  variants (`primary`, `danger`, default) and small size; icon actions use
  `IconButton` with one SVG icon family and accessible labels. Form fields use
  `Field` for labels, required markers, hints and inline errors, with associated
  ARIA descriptions/invalid state where an error applies.
- **Selection preservation is plugin-wide.** `desktop/src/selection.jsx` is
  mounted once at each plugin root (Workbench and the standalone Settings page).
  It captures the selection on right-click `pointerdown`, `contextmenu` or the
  keyboard context-menu key before host focus changes. Textareas and single-line
  text inputs get an aligned text mirror with the approved accent-background,
  contrasting-text mark, using computed typography, padding and scroll offsets.
  Read-only DOM text uses the CSS Custom Highlight API (`::highlight`) with the
  same accent background and contrasting text colors. The highlight clears on
  pointerdown, dismissal keys, copy, input, scroll, resize or window blur.
  Colors still come from theme variables.
- **Copy actions share one behavior.** `CopyButton` offers the same icon,
  **Copied** confirmation, two-second reset and inline **Copy failed** status.
  It is used for Text tools, Activity log (visible/filtered lines), report
  excerpts, and output/report paths.

## Rationale

Selection loss and button/dialog drift are cross-cutting contracts, not view
features. A shared implementation prevents the next view or feature from
recreating a one-off fix and keeps accessibility behavior aligned. The
selection mechanism stays separate from clipboard handling so the visual
highlight works for content that has no copy button.

## Consequences

- Host-owned surfaces outside the plugin roots (for example a Hermes editor or
  viewer opened separately) are not covered by the plugin selection highlight.
- Textarea and input selections use the approved opaque accent-background and
  contrasting-text mirror. Read-only text uses the same colors through the CSS
  Custom Highlight API; if an engine lacks that API, it falls back to the
  native selection. Native context-menu copy/open actions continue to use the
  host's own selection.
- The highlight is visual only and does not change copy/cut behavior or
  persisted text.
- Dialog backdrops are now consistently translucent for every plugin dialog;
  the clear-queue confirmation still leaves the workbench visible behind its
  scrim.
- `desktop/plugin.js` must be regenerated from the authored components after
  changes; frontend tests cover selection offset clamping and log-copy
  formatting, while actual host context-menu focus behavior still requires a
  smoke check in Hermes Desktop.
