import json

import pytest

from condensekit_plugin.config import (
    EXA_SECRET_ENV,
    PROVIDER_SECRET_ENVS,
    ConfigStore,
    migrate_config,
)
from condensekit_plugin.errors import ConfigError
from condensekit_plugin.redaction import SecretRegistry
from tests.fakes import FakeSecrets, FakeSettings


def store(tmp_path):
    return ConfigStore(FakeSettings(), FakeSecrets(), legacy_path=tmp_path / "missing.json")


def test_fresh_config_uses_plugin_settings_without_keys(tmp_path):
    settings = FakeSettings()
    secrets = FakeSecrets()
    config_store = ConfigStore(settings, secrets, legacy_path=tmp_path / "missing.json")
    data = config_store.load()
    assert data["schema_version"] == 2
    assert data["providers"]["openrouter"]["model_id"] == "z-ai/glm-5.3-flash"
    stored = settings.values["config"]
    assert isinstance(stored, dict) and stored["schema_version"] == 2
    assert "api_key" not in stored["providers"]["openrouter"]
    assert "api_key" not in stored["providers"]["opencode_go"]
    assert "exa_api_key" not in stored
    assert secrets.values == {}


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
    config_store = store(tmp_path)
    config_store.load()
    with pytest.raises(ConfigError):
        config_store.update({"providers": {"openrouter": {"model_id": model}}})


def test_validation_rejects_insecure_base_url_and_ranges(tmp_path):
    config_store = store(tmp_path)
    with pytest.raises(ConfigError):
        config_store.update({"providers": {"openrouter": {"base_url": "http://example.com/v1"}}})
    with pytest.raises(ConfigError):
        config_store.update({"ratio_tolerance_pct": 99})
    with pytest.raises(ConfigError):
        config_store.update({"last_ratios": [7]})
    # localhost HTTP is allowed
    updated = config_store.update({"providers": {"openrouter": {"base_url": "http://127.0.0.1:9000/v1"}}})
    assert updated["providers"]["openrouter"]["base_url"].startswith("http://127")


def test_secrets_are_stored_in_secret_service_and_survive_other_edits(tmp_path):
    settings = FakeSettings()
    secrets = FakeSecrets()
    config_store = ConfigStore(settings, secrets, legacy_path=tmp_path / "missing.json")
    config_store.update(
        {
            "providers": {"openrouter": {"api_key": "sk-secret-value"}},
            "exa_api_key": "exa-secret-value",
            "last_web_url": "https://example.com",
        }
    )
    config_store.update({"context_window_tokens": 64000})
    data = config_store.load()
    assert data["providers"]["openrouter"]["api_key"] == "sk-secret-value"
    assert data["exa_api_key"] == "exa-secret-value"
    assert data["last_web_url"] == "https://example.com"
    assert secrets.values[PROVIDER_SECRET_ENVS["openrouter"]] == "sk-secret-value"
    assert secrets.values[EXA_SECRET_ENV] == "exa-secret-value"
    serialized = json.dumps(settings.values["config"])
    assert "sk-secret-value" not in serialized
    assert "exa-secret-value" not in serialized
    # Clearing removes the declared secrets and updates the public state.
    cleared = config_store.update(
        {
            "providers": {"openrouter": {"api_key": ""}},
            "exa_api_key": "",
        }
    )
    assert cleared["providers"]["openrouter"]["api_key"] == ""
    assert cleared["exa_api_key"] == ""
    assert PROVIDER_SECRET_ENVS["openrouter"] not in secrets.values
    assert EXA_SECRET_ENV not in secrets.values


def test_legacy_file_migration_moves_secrets_and_removes_legacy_key_material(tmp_path):
    legacy = tmp_path / "legacy" / "config.json"
    legacy.parent.mkdir()
    legacy.write_text(
        json.dumps(
            {
                "schema_version": 2,
                "active_provider": "openrouter",
                "last_web_url": "https://example.com/migrated",
                "exa_api_key": "exa-legacy-secret",
                "providers": {
                    "openrouter": {
                        "label": "OpenRouter",
                        "base_url": "https://openrouter.ai/api/v1",
                        "model_id": "z-ai/glm-5.3-flash",
                        "api_key": "sk-legacy-secret",
                    },
                    "opencode_go": {
                        "label": "OpenCode Go",
                        "base_url": "https://opencode.ai/inference/go/openai/v1",
                        "model_id": "glm-5.3-flash",
                        "api_key": "oc-legacy-secret",
                    },
                },
            }
        )
    )
    settings = FakeSettings()
    secrets = FakeSecrets()
    config_store = ConfigStore(settings, secrets, legacy_path=legacy)
    migrated = config_store.load()
    assert migrated["last_web_url"] == "https://example.com/migrated"
    assert migrated["providers"]["openrouter"]["api_key"] == "sk-legacy-secret"
    assert migrated["providers"]["opencode_go"]["api_key"] == "oc-legacy-secret"
    assert migrated["exa_api_key"] == "exa-legacy-secret"
    assert secrets.values == {
        PROVIDER_SECRET_ENVS["openrouter"]: "sk-legacy-secret",
        PROVIDER_SECRET_ENVS["opencode_go"]: "oc-legacy-secret",
        EXA_SECRET_ENV: "exa-legacy-secret",
    }
    serialized_settings = json.dumps(settings.values["config"])
    for key in ("sk-legacy-secret", "oc-legacy-secret", "exa-legacy-secret"):
        assert key not in serialized_settings
    assert not legacy.exists() or "sk-legacy-secret" not in legacy.read_text()
    # A second load reads Hermes settings, not a re-migration.
    assert config_store.load()["providers"]["openrouter"]["api_key"] == "sk-legacy-secret"


def test_corrupt_config_is_not_overwritten_until_reset(tmp_path):
    settings = FakeSettings()
    settings.set("config", ["not", "an", "object"])
    secrets = FakeSecrets({
        PROVIDER_SECRET_ENVS["openrouter"]: "sk-stored-secret",
        EXA_SECRET_ENV: "exa-stored-secret",
    })
    config_store = ConfigStore(settings, secrets, legacy_path=tmp_path / "missing.json")
    with pytest.raises(ConfigError):
        config_store.load()
    assert settings.get("config") == ["not", "an", "object"]
    reset = config_store.reset()
    assert reset["schema_version"] == 2
    assert secrets.values == {}
    assert "sk-stored-secret" not in json.dumps(settings.values["config"])


def test_redaction_scrubs_registered_values_bearer_and_rotated_keys():
    registry = SecretRegistry()
    registry.add("super-secret")
    assert "super-secret" not in registry.redact("key super-secret used")
    assert registry.redact("Authorization: Bearer abc.def") == "Authorization: Bearer [REDACTED]"
    assert "abc.def" not in registry.redact("Authorization: Bearer abc.def")
    assert "xyz" not in registry.redact("api_key=xyz")
