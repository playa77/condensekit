"""Hermes agent-side entry point.

The workbench backend is mounted from ``dashboard/plugin_api.py``. No agent
tools or hooks are registered; Hermes keeps owning conversational agents.
"""

from hermes_sdk import Plugin

plugin = Plugin()
