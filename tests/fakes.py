"""In-memory Hermes Services doubles for backend tests."""

from __future__ import annotations

import copy
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from condensekit_plugin.api import build_router
from condensekit_plugin.hermes_delegate import minimal_profile_env

API = "/api/plugins/condensekit"


class FakeSettings:
    def __init__(self) -> None:
        self.values: dict[str, object] = {}

    def get(self, key: str, default: object = None) -> object:
        return copy.deepcopy(self.values.get(key, default))

    def set(self, key: str, value: object) -> None:
        self.values[key] = copy.deepcopy(value)


class FakeSecrets:
    def __init__(self, values: dict[str, str] | None = None) -> None:
        self.values = dict(values or {})

    def get(self, name: str) -> str | None:
        return self.values.get(name)

    def set(self, name: str, value: str) -> None:
        self.values[name] = value

    def delete(self, name: str) -> None:
        self.values.pop(name, None)

    def location(self) -> str:
        return "<test-secrets>"


class FakeEvents:
    def __init__(self) -> None:
        self.events: list[tuple[str, dict]] = []

    def emit(self, event: str, payload: object = None) -> bool:
        self.events.append((event, dict(payload or {})))
        return True


class FakeServices:
    def __init__(
        self,
        *,
        profile: str = "default",
        home: str = "/tmp/condensekit-test-profile",
        process_env_enabled: bool = True,
    ) -> None:
        self.settings = FakeSettings()
        self.secrets = FakeSecrets()
        self.events = FakeEvents()
        self.profile = profile
        self.profile_home = Path(home)
        self.data_dir = Path(home) / "plugin-data" / "condensekit"
        self.process_env_calls: list[tuple[str, ...]] = []
        if not process_env_enabled:
            self.process_env = None  # type: ignore[method-assign, assignment]

    def process_env(self, keep: tuple[str, ...] = ()) -> dict[str, str]:
        self.process_env_calls.append(tuple(keep))
        env = minimal_profile_env(self.profile_home)
        for name in keep:
            if name in os.environ:
                env[name] = os.environ[name]
        if "HERMES_HOME" in keep:
            env["HERMES_HOME"] = str(self.profile_home)
        return env


class FakeDashboardServices:
    def __init__(self, services: FakeServices | None = None) -> None:
        self._services = services or FakeServices()

    @property
    def services(self) -> FakeServices:
        return self._services


def make_client(dashboard_services: FakeDashboardServices | None = None) -> TestClient:
    dashboard = dashboard_services or FakeDashboardServices()
    app = FastAPI()
    app.include_router(build_router(dashboard), prefix=API)
    client = TestClient(app)
    client.dashboard_services = dashboard  # type: ignore[attr-defined]
    return client
