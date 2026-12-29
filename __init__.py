"""Hermes agent-side entry point.

The workbench backend is mounted from ``dashboard/plugin_api.py``. No agent
tools or hooks are registered; Hermes keeps owning conversational agents.
"""


def register(ctx):  # noqa: ARG001 - Hermes plugin contract
    """Load as an installed package; capabilities are the API and desktop half."""
