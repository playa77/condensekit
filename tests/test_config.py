import json
from pathlib import Path

import pytest

from condensekit_plugin.config import (
    EXA_SECRET_ENV,
    PROVIDER_SECRET_ENVS,
    ConfigStore,
    _without_secrets,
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
    assert data["last_ratios"] == [5]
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
    fallback = migrate_config({"schema_version": 1, "last_ratio": "invalid"})
    assert fallback["last_ratios"] == [5]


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
    with pytest.raises(ConfigError):
        config_store.update({"parallel_llm": "yes"})
    assert config_store.load()["parallel_llm"] is False
    # localhost HTTP is allowed
    updated = config_store.update({"providers": {"openrouter": {"base_url": "http://127.0.0.1:9000/v1"}}})
    assert updated["providers"]["openrouter"]["base_url"].startswith("http://127")
    assert config_store.update({"parallel_llm": True})["parallel_llm"] is True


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


class FlakySecrets(FakeSecrets):
    def __init__(self, values=None):
        super().__init__(values)
        self.fail_set = True

    def set(self, name, value):
        if self.fail_set:
            raise RuntimeError("secret store unavailable")
        super().set(name, value)


def write_legacy(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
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


def test_migration_secret_write_failure_keeps_settings_unset_and_legacy_intact(tmp_path):
    legacy = tmp_path / "legacy" / "config.json"
    write_legacy(legacy)
    original = legacy.read_text()
    settings = FakeSettings()
    secrets = FlakySecrets()
    config_store = ConfigStore(settings, secrets, legacy_path=legacy)
    with pytest.raises(ConfigError, match="Cannot store secret"):
        config_store.load()
    assert settings.values.get("config") is None
    assert legacy.read_text() == original
    assert "sk-legacy-secret" in legacy.read_text()
    secrets.fail_set = False
    migrated = config_store.load()
    assert migrated["providers"]["openrouter"]["api_key"] == "sk-legacy-secret"
    assert secrets.values == {
        PROVIDER_SECRET_ENVS["openrouter"]: "sk-legacy-secret",
        PROVIDER_SECRET_ENVS["opencode_go"]: "oc-legacy-secret",
        EXA_SECRET_ENV: "exa-legacy-secret",
    }
    assert not legacy.exists()


def test_migration_unlink_failure_scrubs_legacy_file(tmp_path, monkeypatch):
    legacy = tmp_path / "legacy" / "config.json"
    write_legacy(legacy)
    settings = FakeSettings()
    secrets = FakeSecrets()
    config_store = ConfigStore(settings, secrets, legacy_path=legacy)
    real_unlink = Path.unlink

    def failing_unlink(self, *args, **kwargs):
        if self == legacy:
            raise PermissionError("read-only filesystem")
        return real_unlink(self, *args, **kwargs)

    monkeypatch.setattr(Path, "unlink", failing_unlink)
    migrated = config_store.load()
    assert migrated["last_web_url"] == "https://example.com/migrated"
    assert secrets.values[PROVIDER_SECRET_ENVS["openrouter"]] == "sk-legacy-secret"
    assert legacy.exists()
    text = legacy.read_text()
    assert "sk-legacy-secret" not in text and "oc-legacy-secret" not in text
    assert "exa-legacy-secret" not in text
    scrubbed = json.loads(text)
    assert scrubbed["last_web_url"] == "https://example.com/migrated"
    assert "api_key" not in scrubbed["providers"]["openrouter"]


def test_existing_settings_load_removes_leftover_legacy_key_material(tmp_path):
    legacy = tmp_path / "legacy" / "config.json"
    write_legacy(legacy)
    settings = FakeSettings()
    settings.set("config", {"schema_version": 2, "last_web_url": "https://example.com/current"})
    config_store = ConfigStore(settings, FakeSecrets(), legacy_path=legacy)
    data = config_store.load()
    assert data["last_web_url"] == "https://example.com/current"
    assert not legacy.exists()
    assert "sk-legacy-secret" not in json.dumps(settings.values["config"])


def test_existing_settings_leftover_cleanup_failure_raises_config_error(tmp_path, monkeypatch):
    legacy = tmp_path / "legacy" / "config.json"
    write_legacy(legacy)
    settings = FakeSettings()
    settings.set("config", {"schema_version": 2})
    config_store = ConfigStore(settings, FakeSecrets(), legacy_path=legacy)
    real_unlink = Path.unlink

    def failing_unlink(self, *args, **kwargs):
        if self == legacy:
            raise PermissionError("read-only filesystem")
        return real_unlink(self, *args, **kwargs)

    monkeypatch.setattr(Path, "unlink", failing_unlink)
    import condensekit_plugin.config as config_module

    def failing_scrub(path, raw):
        raise OSError("disk full")

    monkeypatch.setattr(config_module, "_scrub_legacy_file", failing_scrub)
    with pytest.raises(ConfigError, match="Cannot remove secrets from legacy configuration"):
        config_store.load()


def test_without_secrets_removes_top_level_and_provider_keys():
    cleaned = _without_secrets(
        {
            "api_key": "top-level-secret",
            "exa_api_key": "exa-secret",
            "providers": {"openrouter": {"api_key": "provider-secret", "model_id": "a/b"}},
        }
    )
    assert "api_key" not in cleaned
    assert "exa_api_key" not in cleaned
    assert "api_key" not in cleaned["providers"]["openrouter"]
    assert cleaned["providers"]["openrouter"]["model_id"] == "a/b"
