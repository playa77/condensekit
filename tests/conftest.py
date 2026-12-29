import pytest

from condensekit_plugin.logging_setup import reset_log_memory
from condensekit_plugin.service import reset_service


@pytest.fixture(autouse=True)
def isolated_runtime(tmp_path, monkeypatch):
    monkeypatch.setenv("CONDENSEKIT_CONFIG_PATH", str(tmp_path / "config" / "config.json"))
    monkeypatch.setenv("CONDENSEKIT_LOG_PATH", str(tmp_path / "state" / "app.log"))
    monkeypatch.setenv("CONDENSEKIT_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("CONDENSEKIT_CACHE_DIR", str(tmp_path / "cache"))
    monkeypatch.setenv("CONDENSEKIT_RESEARCH_DIR", str(tmp_path / "research"))
    monkeypatch.delenv("CONDENSEKIT_DEBUG", raising=False)
    reset_service()
    reset_log_memory()
    yield
    reset_service()
    reset_log_memory()
