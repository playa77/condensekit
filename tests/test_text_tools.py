import os
import time
from pathlib import Path

from condensekit_plugin import engine, text_tools
from condensekit_plugin.engine import TransformResult
from condensekit_plugin.errors import Cancelled, CondenseError
from tests.fakes import make_client


def client():
    return make_client()


def add_key(c, key="sk-text-tools"):
    assert c.put("/api/plugins/condensekit/settings", json={"providers": {"openrouter": {"api_key": key}}}).status_code == 200


def wait_job(c, job_id, timeout=5):
    deadline = time.time() + timeout
    while time.time() < deadline:
        response = c.get(f"/api/plugins/condensekit/text/transform/{job_id}")
        assert response.status_code == 200, response.text
        job = response.json()
        if job["status"] not in {"queued", "running"}:
            return job
        time.sleep(0.01)
    raise AssertionError("text job did not finish")


def test_text_transform_rejects_empty_text_and_unknown_action(tmp_path):
    c = client()
    for body in (
        {"text": "", "action": "translate"},
        {"text": "   \n", "action": "properly"},
        {"text": "hello", "action": "rewrite"},
        {"action": "translate"},
    ):
        response = c.post("/api/plugins/condensekit/text/transform", json=body)
        assert response.status_code == 422, response.text


def test_text_transform_translate_lowercases_and_logs_no_text(tmp_path, monkeypatch):
    prompts = []

    def fake_complete(self, system, user):
        prompts.append((system, user))
        return "HALLO **WELT** [LINK](HTTPS://EXAMPLE.TEST)"

    monkeypatch.setattr(engine.ChatClient, "complete", fake_complete)
    c = client()
    add_key(c)
    cases = [
        ("SECRET_INPUT_MARKER Der Hund ist nicht mit dem Mann und die Frau ist auch hier.", "→en"),
        ("SECRET_INPUT_MARKER The dog is not with the man and the woman is here too.", "→de"),
        ("SECRET_INPUT_MARKER Le chat est sur la table avec beaucoup fromage et pain.", "→en"),
    ]
    for text, expected_suffix in cases:
        response = c.post("/api/plugins/condensekit/text/transform", json={"text": text, "action": "translate"})
        assert response.status_code == 200, response.text
        created = response.json()
        assert created["status"] in {"queued", "running"}
        job = wait_job(c, created["id"])
        assert job["status"] == "completed", job
        assert job["result"] == "hallo **welt** [link](https://example.test)"
        assert job["direction"].endswith(expected_suffix)
        assert job["error"] == ""
    system, user = prompts[0]
    assert "primarily German" in system and "translate it into English" in system
    assert "primarily English" in system and "translate it into German" in system
    assert "any other language" in system and "translate it into English" in system
    assert "SECRET_INPUT_MARKER" in user
    logs = c.get("/api/plugins/condensekit/logs").json()["lines"]
    logged = " ".join(line["text"] for line in logs)
    assert "SECRET_INPUT_MARKER" not in logged
    assert "SECRET_RESULT" not in logged
    assert "hallo **welt**" not in logged
    assert not (Path(os.environ["CONDENSEKIT_DATA_DIR"]) / "workdocs").exists()


def test_text_transform_properly_reuses_proofreading_without_lowercasing(tmp_path, monkeypatch):
    seen = []

    def fake_proofread(text, provider, *, context_window_tokens, cancel):
        seen.append((text, provider.model_id, context_window_tokens))
        return TransformResult("Hallo GroßWelt", "proofread", 2, 2, 1)

    monkeypatch.setattr(text_tools, "proofread", fake_proofread)
    c = client()
    add_key(c)
    created = c.post(
        "/api/plugins/condensekit/text/transform",
        json={"text": "hallo großWelt", "action": "properly"},
    ).json()
    job = wait_job(c, created["id"])
    assert job["status"] == "completed"
    assert job["result"] == "Hallo GroßWelt"
    assert job["direction"] == "proofread"
    assert seen == [("hallo großWelt", "z-ai/glm-5.3-flash", 32000)]


def test_text_transform_failure_keeps_result_empty_and_reports_error(tmp_path, monkeypatch):
    def fail(text, target, provider, *, context_window_tokens, cancel):
        raise CondenseError("model failed")

    monkeypatch.setattr(text_tools, "translate", fail)
    c = client()
    add_key(c)
    created = c.post(
        "/api/plugins/condensekit/text/transform",
        json={"text": "SECRET_FAILURE_TEXT", "action": "translate"},
    ).json()
    job = wait_job(c, created["id"])
    assert job["status"] == "error"
    assert job["result"] is None
    assert "model failed" in job["error"]
    logs = c.get("/api/plugins/condensekit/logs").json()["lines"]
    logged = " ".join(line["text"] for line in logs)
    assert "SECRET_FAILURE_TEXT" not in logged
    assert "model failed" not in logged


def test_text_transform_cancel_running_job(tmp_path, monkeypatch):
    started = __import__("threading").Event()

    def slow(text, target, provider, *, context_window_tokens, cancel):
        started.set()
        deadline = time.time() + 3
        while time.time() < deadline:
            if cancel is not None and cancel.is_set():
                raise Cancelled("cancelled")
            time.sleep(0.01)
        return TransformResult("late", "auto→en", 1, 1, 1)

    monkeypatch.setattr(text_tools, "translate", slow)
    c = client()
    add_key(c)
    created = c.post(
        "/api/plugins/condensekit/text/transform",
        json={"text": "SECRET_CANCEL_TEXT", "action": "translate"},
    ).json()
    assert started.wait(2)
    cancelled = c.post(f"/api/plugins/condensekit/text/transform/{created['id']}/cancel")
    assert cancelled.status_code == 200
    job = wait_job(c, created["id"])
    assert job["status"] == "cancelled"
    assert job["result"] is None
    logs = c.get("/api/plugins/condensekit/logs").json()["lines"]
    assert "SECRET_CANCEL_TEXT" not in " ".join(line["text"] for line in logs)


def test_text_transform_missing_key_reports_job_error(tmp_path):
    c = client()
    created = c.post(
        "/api/plugins/condensekit/text/transform",
        json={"text": "Some text", "action": "translate"},
    ).json()
    job = wait_job(c, created["id"])
    assert job["status"] == "error"
    assert job["result"] is None
    assert "No API key" in job["error"]


def test_unknown_text_job_is_rejected(tmp_path):
    c = client()
    assert c.get("/api/plugins/condensekit/text/transform/tx_missing").status_code == 400
    assert c.post("/api/plugins/condensekit/text/transform/tx_missing/cancel").status_code == 400


def test_startup_leaves_legacy_workdocs_directory_untouched_and_out_of_bootstrap(tmp_path):
    data_dir = Path(os.environ["CONDENSEKIT_DATA_DIR"])
    legacy_file = data_dir / "workdocs" / "wd_legacy" / "doc.json"
    legacy_file.parent.mkdir(parents=True)
    legacy_file.write_text('{"id":"wd_legacy"}\n')
    c = client()
    boot = c.get("/api/plugins/condensekit/bootstrap")
    assert boot.status_code == 200
    payload = boot.json()
    assert "workdocs" not in payload
    assert "quick_jobs" not in payload
    assert legacy_file.read_text() == '{"id":"wd_legacy"}\n'


class _HostRoute:
    provider = "custom"
    model = "glm-5.3-flash"
    base_url = "https://opencode.ai/zen/go/v1"


class _HostModels:
    def route(self):
        return _HostRoute()


class _HostLlm:
    def __init__(self, reply="Hallo GroßWelt"):
        self.reply = reply
        self.calls = []

    def complete(self, messages, **kwargs):
        self.calls.append((messages, kwargs))
        return self.reply


def test_host_model_fallback_uses_hermes_provider_without_condensekit_key(tmp_path):
    from tests.fakes import FakeDashboardServices, FakeServices

    services = FakeServices(home=str(tmp_path / "profile"))
    services.models = _HostModels()
    services.llm = _HostLlm()
    c = make_client(FakeDashboardServices(services))

    boot = c.get("/api/plugins/condensekit/bootstrap").json()
    settings = boot["settings"]
    assert settings["active_provider"] == "openrouter"
    assert settings["providers"]["openrouter"]["api_key_present"] is False
    assert settings["host_model"] == {
        "available": True,
        "label": "OpenCode Go",
        "provider_id": "opencode_go",
        "provider": "custom",
        "model": "glm-5.3-flash",
    }
    assert settings["using_host_model"] is True
    assert settings["effective_provider"] == {
        "source": "hermes",
        "provider_id": "opencode_go",
        "label": "OpenCode Go",
        "model": "glm-5.3-flash",
    }

    created = c.post(
        "/api/plugins/condensekit/text/transform",
        json={"text": "hallo großWelt", "action": "properly"},
    ).json()
    job = wait_job(c, created["id"])
    assert job["status"] == "completed", job
    assert job["result"] == "Hallo GroßWelt"
    assert len(services.llm.calls) == 1
    messages, kwargs = services.llm.calls[0]
    assert messages[0]["role"] == "system" and "proofreader" in messages[0]["content"]
    assert messages[1]["role"] == "user" and "hallo großWelt" in messages[1]["content"]
    assert kwargs["temperature"] == 0.2
    assert kwargs["purpose"] == "condensekit"

    services.llm.reply = "HALLO WELT"
    created = c.post(
        "/api/plugins/condensekit/text/transform",
        json={"text": "Der Hund ist hier.", "action": "translate"},
    ).json()
    job = wait_job(c, created["id"])
    assert job["status"] == "completed", job
    assert job["result"] == "hallo welt"


def test_explicit_provider_key_still_overrides_host_model(tmp_path):
    from tests.fakes import FakeDashboardServices, FakeServices

    services = FakeServices(home=str(tmp_path / "profile"))
    services.models = _HostModels()
    services.llm = _HostLlm()
    c = make_client(FakeDashboardServices(services))
    add_key(c, key="sk-explicit")
    settings = c.get("/api/plugins/condensekit/settings").json()
    assert settings["providers"]["openrouter"]["api_key_present"] is True
    assert settings["host_model"]["available"] is True
    assert settings["using_host_model"] is False
    assert settings["effective_provider"] == {
        "source": "condensekit",
        "provider_id": "openrouter",
        "label": "OpenRouter",
        "model": "z-ai/glm-5.3-flash",
    }
