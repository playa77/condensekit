import sys
import types

import pytest

# The repository root is a Hermes plugin package whose SDK entry imports hermes_sdk.
# Standalone test environments do not install Hermes, so provide a minimal stub.
try:  # pragma: no cover - present only inside Hermes environments
    import hermes_sdk  # noqa: F401
except ModuleNotFoundError:  # pragma: no cover - default CI/test environment
    _sdk = types.ModuleType("hermes_sdk")

    class _Plugin:
        pass

    _sdk.Plugin = _Plugin  # type: ignore[attr-defined]
    sys.modules["hermes_sdk"] = _sdk

from condensekit_plugin.logging_setup import reset_log_memory


@pytest.fixture(autouse=True)
def isolated_runtime(tmp_path, monkeypatch):
    monkeypatch.setenv("CONDENSEKIT_CONFIG_PATH", str(tmp_path / "config" / "config.json"))
    monkeypatch.setenv("CONDENSEKIT_LOG_PATH", str(tmp_path / "state" / "app.log"))
    monkeypatch.setenv("CONDENSEKIT_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("CONDENSEKIT_CACHE_DIR", str(tmp_path / "cache"))
    monkeypatch.setenv("CONDENSEKIT_RESEARCH_DIR", str(tmp_path / "research"))
    monkeypatch.delenv("CONDENSEKIT_DEBUG", raising=False)
    reset_log_memory()
    yield
    reset_log_memory()
