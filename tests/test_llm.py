import json

import httpx
import pytest

from condensekit_plugin import llm
from condensekit_plugin.errors import ModelError, RateLimitError
from condensekit_plugin.llm import ChatClient, ProviderSettings


def provider(pid="openrouter", key="secret-key"):
    return ProviderSettings(pid, "https://models.test/v1", key, "vendor/model", timeout_sec=30)


def test_request_contract_and_response_parsing():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json={"choices": [{"message": {"content": "  answer  "}}]})

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        client = ChatClient(provider(), client=http)
        assert client.complete("system", "user") == "answer"
        body = json.loads(seen[0].content)
        assert str(seen[0].url) == "https://models.test/v1/chat/completions"
        assert seen[0].headers["authorization"] == "Bearer secret-key"
        assert seen[0].headers["user-agent"] == "condensekit/1.0"
        assert seen[0].headers["content-type"].startswith("application/json")
        assert body["model"] == "vendor/model" and body["temperature"] == 0.2
        assert body["reasoning_effort"] == "low"
        assert [m["role"] for m in body["messages"]] == ["system", "user"]
        assert "x-session-id" not in seen[0].headers
        # A provider-specific session header is fresh per client/run and stable within it.
        oc = ChatClient(provider("opencode_go"), client=http)
        oc.complete("s", "u")
        oc.complete("s", "u")
        headers = [r.headers.get("x-session-id") for r in seen[1:]]
        assert headers[0] and headers[0] == headers[1]
        assert ChatClient(provider("opencode_go"), client=http).session_id != oc.session_id


def test_transient_retries_wait_then_succeed(monkeypatch):
    waits = []
    monkeypatch.setattr(llm, "_cancellable_wait", lambda seconds, cancel: waits.append(seconds))
    responses = iter([
        httpx.Response(429, text="slow"),
        httpx.Response(503, text="down"),
        httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]}),
    ])
    calls = []

    def handler(request):
        calls.append(request)
        return next(responses)

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        assert ChatClient(provider(), client=http).complete("s", "u") == "ok"
    assert len(calls) == 3 and waits == [1.0, 2.0]


def test_exhausted_rate_limit_and_retry_after(monkeypatch):
    waits = []
    monkeypatch.setattr(llm, "_cancellable_wait", lambda seconds, cancel: waits.append(seconds))
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(429, headers={"Retry-After": "2"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        with pytest.raises(RateLimitError):
            ChatClient(provider(), client=http).complete("s", "u")
    assert len(calls) == 4 and waits == [2.0, 2.0, 4.0]


def test_auth_malformed_and_nonretryable_fail_once(monkeypatch):
    waits = []
    monkeypatch.setattr(llm, "_cancellable_wait", lambda s, c: waits.append(s))
    calls = []

    def run(response):
        calls.clear()
        def handler(request):
            calls.append(1)
            return response
        with httpx.Client(transport=httpx.MockTransport(handler)) as http:
            with pytest.raises(ModelError):
                ChatClient(provider(), client=http).complete("s", "u")
        return len(calls)

    assert run(httpx.Response(401)) == 1 and waits == []
    assert run(httpx.Response(403)) == 1
    assert run(httpx.Response(404)) == 1
    assert run(httpx.Response(200, json={"nope": True})) == 1


def test_empty_content_retried_once_then_fails(monkeypatch):
    monkeypatch.setattr(llm, "_cancellable_wait", lambda s, c: None)
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(200, json={"choices": [{"message": {"content": None}}]})

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        with pytest.raises(ModelError, match="empty content"):
            ChatClient(provider(), client=http).complete("s", "u")
    assert len(calls) == 2


def test_timeout_retries_twice_then_succeeds(monkeypatch):
    monkeypatch.setattr(llm, "_cancellable_wait", lambda s, c: None)
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) < 3:
            raise httpx.ConnectTimeout("timeout")
        return httpx.Response(200, json={"choices": [{"message": {"content": "up"}}]})

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        assert ChatClient(provider(), client=http).complete("s", "u") == "up"
    assert len(calls) == 3


def test_chat_client_supports_host_llm_completion(monkeypatch):
    calls = []

    def host_complete(system, user, timeout):
        calls.append((system, user, timeout))
        return "  host answer  "

    provider = ProviderSettings("hermes", "", "", "hermes", timeout_sec=45, host_complete=host_complete)
    with ChatClient(provider) as client:
        assert client.complete("system", "user") == "host answer"
    assert calls == [("system", "user", 45.0)]


def test_chat_client_host_llm_wraps_errors_and_empty_content():
    def failing(system, user, timeout):
        raise RuntimeError("host route failed")

    provider = ProviderSettings("hermes", "", "", "hermes", host_complete=failing)
    with pytest.raises(ModelError, match="host route failed"):
        ChatClient(provider).complete("s", "u")
    empty = ProviderSettings("hermes", "", "", "hermes", host_complete=lambda s, u, t: "   ")
    with pytest.raises(ModelError, match="empty content"):
        ChatClient(empty).complete("s", "u")
