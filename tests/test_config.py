import stat

import pytest

from condensekit_plugin.config import ConfigStore, migrate_config
from condensekit_plugin.errors import ConfigError
from condensekit_plugin.redaction import SecretRegistry


def test_fresh_config_is_private_and_valid(tmp_path):
    path = tmp_path / "private" / "config.json"
    store = ConfigStore(path)
    data = store.load()
    assert data["schema_version"] == 2
    assert data["providers"]["openrouter"]["model_id"] == "z-ai/glm-5.3-flash"
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert stat.S_IMODE(path.parent.stat().st_mode) == 0o700


def test_v1_migration_and_legacy_url_repair():
    migrated = migrate_config(
        {
            "schema_version": 1,
            "last_ratio": 20,
            "active_provider": "opencode_go",
            "model_id": "glm-5.3-flash",
            "providers": {"opencode_go": {"base_url": "https://opencode.ai/zen/go/v1"}},
        }
    )
    assert migrated["last_ratios"] == [20]
    assert migrated["providers"]["opencode_go"]["base_url"] == "https://opencode.ai/inference/go/openai/v1"
    assert migrated["providers"]["opencode_go"]["model_id"] == "glm-5.3-flash"


@pytest.mark.parametrize("model", ["bare-model", "/bad", "bad/"])
def test_openrouter_requires_vendor_prefix(tmp_path, model):
    store = ConfigStore(tmp_path / "config.json")
    store.load()
    with pytest.raises(ConfigError):
        store.update({"providers": {"openrouter": {"model_id": model}}})


def test_validation_rejects_insecure_base_url_and_ranges(tmp_path):
    store = ConfigStore(tmp_path / "config.json")
    with pytest.raises(ConfigError):
        store.update({"providers": {"openrouter": {"base_url": "http://example.com/v1"}}})
    with pytest.raises(ConfigError):
        store.update({"ratio_tolerance_pct": 99})
    with pytest.raises(ConfigError):
        store.update({"last_ratios": [7]})
    # localhost HTTP is allowed
    assert store.update({"providers": {"openrouter": {"base_url": "http://127.0.0.1:9000/v1"}}})["providers"]["openrouter"]["base_url"].startswith("http://127")


def test_secrets_are_not_lost_when_editing_other_fields(tmp_path):
    store = ConfigStore(tmp_path / "config.json")
    store.update({"providers": {"openrouter": {"api_key": "sk-secret-value"}}, "last_web_url": "https://example.com"})
    store.update({"context_window_tokens": 64000})
    data = store.load()
    assert data["providers"]["openrouter"]["api_key"] == "sk-secret-value"
    assert data["last_web_url"] == "https://example.com"


def test_redaction_scrubs_registered_values_bearer_and_rotated_keys():
    registry = SecretRegistry()
    registry.add("super-secret")
    assert "super-secret" not in registry.redact("key super-secret used")
    assert registry.redact("Authorization: Bearer abc.def") == "Authorization: Bearer [REDACTED]"
    assert "abc.def" not in registry.redact("Authorization: Bearer abc.def")
    assert "xyz" not in registry.redact("api_key=xyz")
