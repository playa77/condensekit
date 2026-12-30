"""Hermes dashboard/desktop backend mount for CondenseKit.

The plugin loader imports this file directly. Keep the import bootstrap local to
this file so the package can live beside it without being installed into the
Hermes environment.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from condensekit_plugin.api import build_router  # noqa: E402


class _DashboardBackend:
    def build_router(self, dashboard_services: Any) -> Any:
        return build_router(dashboard_services)


dashboard_backend = _DashboardBackend()
