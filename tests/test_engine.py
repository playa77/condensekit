import threading

import pytest

from condensekit_plugin import engine
from condensekit_plugin.errors import Cancelled, ModelAuthError, ModelError
from condensekit_plugin.llm import ChatClient, ProviderSettings
from condensekit_plugin.words import count_plain, count_visible


def provider():
    return ProviderSettings("openrouter", "http://127.0.0.1:9999/v1", "key", "a/model")


def words(n, stem="word"):
    return " ".join(f"{stem}{i}" for i in range(n))


def test_visible_words_ignore_markdown_syntax_hidden_html_and_keep_unicode_compounds():
    text = "# Heading\n\n**bold** and don't stop—well-known [link](https://x.test)\n\n<script>hidden words</script>\n\n| A | B |\n|---|---|\n| one | two |"
    assert count_visible(text) == 11
    assert count_plain("naïve über-team isn't") == 3


def test_summarize_corrective_retry_keeps_closest_and_reports_attempts(monkeypatch):
    calls = []

    def fake(self, system, user):
        calls.append(user)
        if "Revise the current draft" in user:
            return words(10)
        return words(2)

    monkeypatch.setattr(ChatClient, "complete", fake)
    result = engine.summarize(words(100), "text", ["10x"], provider(), tolerance_pct=15, max_retries=2)[0]
    assert result.target_words == 10
    assert result.actual_words == 10
    assert result.within_tolerance is True
    assert result.attempts == 2
    assert "currently has 2 words" in calls[1]
    assert "<draft>" in calls[1]


def test_summarize_keeps_closest_out_of_tolerance(monkeypatch):
    outputs = iter([words(1), words(4), words(3)])

    def fake(self, system, user):
        return next(outputs)

    monkeypatch.setattr(ChatClient, "complete", fake)
    result = engine.summarize(words(100), "text", ["10x"], provider(), tolerance_pct=10, max_retries=2)[0]
    assert result.within_tolerance is False
    assert result.actual_words == 4
    assert result.attempts == 3


def test_target_floor_and_parse():
    assert engine.target_word_count(1, "20x") == 10
    assert engine.target_word_count(1000, "5x") == 200
    assert engine.target_word_count(1000, "350w") == 350
    with pytest.raises(ValueError):
        engine.parse_target("7x")
    with pytest.raises(ValueError):
        engine.parse_target("5w")


def test_oversized_input_uses_chunks(monkeypatch):
    calls = []
    counter = {"n": 0}

    def fake(self, system, user):
        calls.append(user)
        counter["n"] += 1
        return words(30, "s")

    monkeypatch.setattr(ChatClient, "complete", fake)
    source = "\n\n".join(words(120, "p") for _ in range(20))
    result = engine.summarize(source, "text", ["10x"], provider(), context_window_tokens=4096, max_retries=0)[0]
    assert result.chunks > 1
    assert len(calls) > 2
    assert result.content


def test_translate_detection_direction_and_chunking(monkeypatch):
    assert engine.detect_language("Der Hund ist nicht mit dem Mann und die Frau ist auch hier.")[0] == "de"
    assert engine.detect_language("The dog is not with the man and the woman is here too.")[0] == "en"
    assert engine.detect_language("Der dog ist not with die woman und the man.")[0] == "mixed"

    def fake(self, system, user):
        return "Übersetzt " + user[-20:]

    monkeypatch.setattr(ChatClient, "complete", fake)
    result = engine.translate("The dog is not with the man and the woman is here too.", "auto", provider())
    assert result.direction.endswith("→de")
    result = engine.translate("Der Hund ist nicht mit dem Mann und die Frau ist auch hier.", "auto", provider())
    assert result.direction.endswith("→en")
    mixed = engine.translate("\n\n".join(words(200) for _ in range(40)), "en", provider(), context_window_tokens=4096)
    assert mixed.chunks > 1
    assert mixed.content.count("\n\n") >= 1


def test_proofread_does_not_require_language_detection(monkeypatch):
    monkeypatch.setattr(ChatClient, "complete", lambda self, s, u: "Corrected text.")
    result = engine.proofread("corected text", provider())
    assert result.direction == "proofread"
    assert result.content == "Corrected text."


def test_suggestions_require_three_numbered_questions(monkeypatch):
    monkeypatch.setattr(ChatClient, "complete", lambda self, s, u: "1. One?\n2. Two?\n3. Three?")
    questions = engine.suggest_topics("source", provider())
    assert len(questions) == 3
    monkeypatch.setattr(ChatClient, "complete", lambda self, s, u: "No list here")
    with pytest.raises(ModelError):
        engine.suggest_topics("source", provider())


def test_cancelled_before_request():
    cancel = threading.Event()
    cancel.set()
    monkeypatch = pytest.MonkeyPatch()
    with pytest.raises(Cancelled):
        engine.summarize("some text", "text", ["10x"], provider(), cancel=cancel)
    monkeypatch.undo()


def test_client_auth_error_is_not_retried():
    with pytest.raises(ModelAuthError):
        # Constructor validation makes a missing key an auth error without network.
        ChatClient(ProviderSettings("openrouter", "http://127.0.0.1:1/v1", "", "a/model")).complete("s", "u")


def test_translate_auto_uses_prompt_direction_rule_and_optional_lowercase(monkeypatch):
    systems = []

    def fake(self, system, user):
        systems.append(system)
        return "HALLO **WELT** [LINK](HTTPS://EXAMPLE.TEST)"

    monkeypatch.setattr(ChatClient, "complete", fake)
    de = engine.translate(
        "Der Hund ist nicht mit dem Mann und die Frau ist auch hier.",
        "auto", provider(), lowercase=True,
    )
    assert de.content == "hallo **welt** [link](https://example.test)"
    assert de.direction == "de→en"
    assert "primarily German" in systems[-1]
    assert "primarily English" in systems[-1]
    assert "any other language" in systems[-1]
    en = engine.translate("The dog is not with the man and the woman is here too.", "auto", provider())
    assert en.direction == "en→de"
    assert en.content.startswith("HALLO")
    other = engine.translate(
        "Le chat est sur la table avec beaucoup fromage et pain.",
        "auto", provider(), lowercase=True,
    )
    assert other.direction == "auto→en"
    assert other.content == "hallo **welt** [link](https://example.test)"
    mixed = engine.translate("Der dog ist not with die woman und the man.", "auto", provider())
    assert mixed.direction.endswith("→en")


def test_proofread_prompt_preserves_original_casing(monkeypatch):
    systems = []
    monkeypatch.setattr(ChatClient, "complete", lambda self, system, user: systems.append(system) or "Corrected Casing.")
    result = engine.proofread("corected Casing", provider())
    assert result.content == "Corrected Casing."
    assert "original casing" in systems[0]
    assert "Do not rephrase" in systems[0]
