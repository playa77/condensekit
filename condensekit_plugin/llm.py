"""Synchronous OpenAI-compatible chat-completions transport with bounded retries."""

from __future__ import annotations

import logging
import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urlparse

import httpx

from .errors import Cancelled, ModelAuthError, ModelError, RateLimitError, ValidationError

_logger = logging.getLogger("condensekit")

USER_AGENT = "condensekit/1.0"
_RETRY_WAITS = (1.0, 2.0, 4.0)
_NETWORK_WAITS = (1.0, 2.0)


@dataclass(frozen=True)
class ProviderSettings:
    provider_id: str
    base_url: str
    api_key: str
    model_id: str
    timeout_sec: int = 300
    host_complete: Callable[[str, str, float], str] | None = None


def _cancellable_wait(seconds: float, cancel: threading.Event | None) -> None:
    deadline = time.monotonic() + seconds
    while True:
        if cancel is not None and cancel.is_set():
            raise Cancelled("Cancelled during retry wait")
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return
        time.sleep(min(0.2, remaining))


def _validate_provider(provider: ProviderSettings) -> None:
    if provider.host_complete is not None:
        return
    parsed = urlparse(provider.base_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValidationError("Provider base URL must be an absolute http(s) URL")
    if parsed.scheme == "http" and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise ValidationError("Plain HTTP is allowed only for loopback model endpoints")
    if not provider.api_key:
        raise ModelAuthError("No API key configured for the active provider")


class ChatClient:
    """One client may serve many requests in a run, keeping an OpenCode session id."""

    def __init__(
        self,
        provider: ProviderSettings,
        *,
        cancel: threading.Event | None = None,
        client: httpx.Client | None = None,
    ) -> None:
        _validate_provider(provider)
        self.provider = provider
        self.cancel = cancel
        self.session_id = uuid.uuid4().hex
        self._host_complete = provider.host_complete
        if self._host_complete is not None:
            self._owns_client = False
            self._client: httpx.Client | None = None
        else:
            self._owns_client = client is None
            self._client = client or httpx.Client(
                timeout=httpx.Timeout(provider.timeout_sec, connect=min(30.0, provider.timeout_sec)),
                follow_redirects=False,
            )

    def close(self) -> None:
        if self._owns_client and self._client is not None:
            self._client.close()

    def __enter__(self) -> ChatClient:
        return self

    def __exit__(self, *args) -> None:
        self.close()

    def _headers(self) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {self.provider.api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        }
        if self.provider.provider_id == "opencode_go":
            headers["X-Session-Id"] = self.session_id
        return headers

    def _post(self, body: dict) -> httpx.Response:
        assert self._client is not None
        url = self.provider.base_url.rstrip("/") + "/chat/completions"
        return self._client.post(url, headers=self._headers(), json=body)

    def _check_cancel(self) -> None:
        if self.cancel is not None and self.cancel.is_set():
            raise Cancelled("Cancelled before model request")

    def complete(self, system: str, user: str) -> str:
        self._check_cancel()
        started = time.monotonic()
        route = "hermes" if self._host_complete is not None else self.provider.provider_id
        _logger.info(
            "Model request START provider=%s model=%s route=%s",
            self.provider.provider_id, self.provider.model_id, route,
        )
        if self._host_complete is not None:
            try:
                content = self._host_complete(system, user, float(self.provider.timeout_sec))
            except Cancelled:
                raise
            except Exception as exc:
                _logger.error("Model request ERROR provider=%s route=hermes error=%s", self.provider.provider_id, exc)
                raise ModelError(str(exc) or "Hermes model request failed") from exc
            self._check_cancel()
            if not isinstance(content, str) or not content.strip():
                _logger.error("Model request ERROR provider=%s route=hermes empty_response", self.provider.provider_id)
                raise ModelError("Hermes model returned empty content")
            result = content.strip()
            _logger.info(
                "Model request OK provider=%s model=%s route=hermes chars=%d elapsed_ms=%d",
                self.provider.provider_id, self.provider.model_id, len(result),
                int((time.monotonic() - started) * 1000),
            )
            return result
        body = {
            "model": self.provider.model_id,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": 0.2,
            "reasoning_effort": "low",
        }
        transient_attempt = 0
        network_attempt = 0
        empty_attempt = 0
        while True:
            self._check_cancel()
            try:
                response = self._post(body)
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                if network_attempt < len(_NETWORK_WAITS):
                    wait = _NETWORK_WAITS[network_attempt]
                    _logger.warning(
                        "Model request retry provider=%s reason=network wait=%.1fs attempt=%d error=%s",
                        self.provider.provider_id, wait, network_attempt + 1, type(exc).__name__,
                    )
                    _cancellable_wait(wait, self.cancel)
                    network_attempt += 1
                    continue
                _logger.error(
                    "Model request ERROR provider=%s reason=unreachable error=%s",
                    self.provider.provider_id, type(exc).__name__,
                )
                raise ModelError(f"Model endpoint unreachable after retries: {exc}") from exc
            status = response.status_code
            if status in (401, 403):
                _logger.error("Model request ERROR provider=%s status=%d authentication", self.provider.provider_id, status)
                raise ModelAuthError(f"Model authentication failed (HTTP {status})", status=status)
            if status == 429 or 500 <= status < 600:
                if transient_attempt < len(_RETRY_WAITS):
                    wait = _RETRY_WAITS[transient_attempt]
                    retry_after = response.headers.get("Retry-After")
                    if retry_after and retry_after.isdigit():
                        wait = min(30.0, max(wait, float(retry_after)))
                    _logger.warning(
                        "Model request retry provider=%s status=%d wait=%.1fs attempt=%d",
                        self.provider.provider_id, status, wait, transient_attempt + 1,
                    )
                    _cancellable_wait(wait, self.cancel)
                    transient_attempt += 1
                    continue
                _logger.error("Model request ERROR provider=%s status=%d retries_exhausted", self.provider.provider_id, status)
                if status == 429:
                    raise RateLimitError("Model rate limit persisted (HTTP 429)", status=429)
                raise ModelError(f"Model API failed after retries (HTTP {status})", status=status)
            if status < 200 or status >= 300:
                _logger.error("Model request ERROR provider=%s status=%d", self.provider.provider_id, status)
                raise ModelError(f"Model request failed (HTTP {status})", status=status)
            try:
                payload = response.json()
                content = payload["choices"][0]["message"]["content"]
            except (ValueError, KeyError, IndexError, TypeError) as exc:
                _logger.error("Model request ERROR provider=%s malformed_response", self.provider.provider_id)
                raise ModelError("Model returned a malformed response payload") from exc
            if not isinstance(content, str) or not content.strip():
                if empty_attempt == 0:
                    _logger.warning("Model request retry provider=%s reason=empty_response", self.provider.provider_id)
                    empty_attempt += 1
                    continue
                _logger.error("Model request ERROR provider=%s empty_response", self.provider.provider_id)
                raise ModelError("Model returned empty content after retry")
            result = content.strip()
            _logger.info(
                "Model request OK provider=%s model=%s route=http status=%d chars=%d elapsed_ms=%d",
                self.provider.provider_id, self.provider.model_id, status, len(result),
                int((time.monotonic() - started) * 1000),
            )
            return result
