# ADR 0008: Project-wide selection mirror using the Text tools visual style

- Status: accepted
- Date: 2027-01-01
- Amends: [ADR 0005](0005-remove-editor-and-stateless-text-tools.md)
- Task link: Project-wide selection visibility (after rejection of the fixed-overlay experiment)

## Context

ADR 0005's Text tools follow-up established the approved selection treatment: a
wrapper-local mirror of the textarea text with the selected range rendered as
`.ck-selection-mirror-mark` (`--ck-accent` background, `--ck-bg` text,
2px radius, 1px vertical padding). The host context menu takes focus and hides
native field selection, so the mirror keeps the selected characters visible and
exactly aligned.

A later attempt to extend selection visibility with a fixed-position overlay
broke alignment in Hermes Desktop. The project direction is therefore to reuse
the approved Text tools mirror implementation and visual style project-wide,
not to introduce another highlight style.

## Decision

- `desktop/src/selection.jsx` provides `SelectableInput` and
  `SelectableTextarea`, which generalize the approved Text tools mirror. Each
  wrapped control renders the original control plus, while the host context
  menu is open, a wrapper-local mirror with the selected slice wrapped in the
  unchanged `.ck-selection-mirror-mark` style.
- Every text/search input and textarea in the plugin uses these components:
  Text tools, web/YouTube URL input, research instructions, Activity log
  filter, and the editable Settings text fields.
- Selectable read-only text uses the CSS Custom Highlight API with the same
  accent background and contrasting text colors, so it follows the approved
  visual language without an overlay or DOM mutation. Engines without that API
  retain native selection behavior.
- The approved Text tools wrapper and mirror geometry remain the reference:
  mirror position and size come from the field's `clientLeft`, `clientTop`,
  `clientWidth`, `clientHeight`, and scroll offsets inside the same relative
  wrapper. No viewport-fixed mirror or geometric highlight rectangles are used.

## Consequences

- Text tools remains pixel-identical to the approved pre-session rendering;
  the same mirror now covers every text control and the same colors cover
  selectable read-only text.
- Numeric inputs and password inputs remain native controls because browser
  selection APIs do not expose safe visible ranges for them.
- Selection highlights are visual only; clipboard and context-menu actions
  continue to use the host's native selection.
- Layout wrappers are part of the shared control markup, so single-line inputs
  and textareas preserve the original field classes for typography, padding
  and disabled behavior.
