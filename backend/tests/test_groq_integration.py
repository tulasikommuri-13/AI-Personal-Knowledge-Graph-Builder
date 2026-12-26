from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from groq import APIConnectionError, AuthenticationError, RateLimitError

from app.ai import concept_extractor, llm, notes_speaker, quiz_generator, relation_extractor
from app.ai.ai_service import AIService
from app.schemas.models import Chunk, Entity, ExtractionResult, Relation


def configure_fake_llm(monkeypatch, error):
    client = SimpleNamespace(invoke=MagicMock(side_effect=error))
    monkeypatch.setattr(llm, "get_settings", lambda: SimpleNamespace(
        groq_api_key="test-key", groq_model="test-model"))
    monkeypatch.setattr(llm, "_client", lambda *_: client)
    return client


def test_missing_groq_key_fails_without_creating_a_client(monkeypatch):
    monkeypatch.setattr(llm, "get_settings", lambda: SimpleNamespace(
        groq_api_key="  ", groq_model="test-model"))
    monkeypatch.setattr(llm, "_client", lambda *_: pytest.fail("client should not be created"))

    with pytest.raises(llm.AIUnavailableError, match="GROQ_API_KEY"):
        llm.invoke_llm("test")


def test_invalid_groq_key_becomes_safe_authentication_error(monkeypatch):
    error = AuthenticationError("private provider detail", response=MagicMock(), body=None)
    configure_fake_llm(monkeypatch, error)

    with pytest.raises(llm.AIProviderError) as raised:
        llm.invoke_llm("test")

    assert raised.value.category == "authentication"
    assert "private provider detail" not in str(raised.value)
    assert not raised.value.retryable


def test_groq_rate_limit_is_marked_retryable(monkeypatch):
    error = RateLimitError("rate limited", response=MagicMock(), body=None)
    configure_fake_llm(monkeypatch, error)

    with pytest.raises(llm.AIProviderError) as raised:
        llm.invoke_llm("test")

    assert raised.value.category == "rate_limit"
    assert raised.value.retryable


def test_groq_network_failure_is_marked_retryable(monkeypatch):
    error = APIConnectionError(message="connection details", request=MagicMock())
    configure_fake_llm(monkeypatch, error)

    with pytest.raises(llm.AIProviderError) as raised:
        llm.invoke_llm("test")

    assert raised.value.category == "network"
    assert raised.value.retryable
    assert "connection details" not in str(raised.value)


def test_concept_and_relationship_extraction_keep_only_evidence_backed_data(monkeypatch):
    chunk = Chunk(id="doc-1:0", document_id="doc-1", page=3,
                  text="Python is used for machine learning.")
    monkeypatch.setattr(concept_extractor, "invoke_llm", lambda *_args, **_kwargs: SimpleNamespace(
        content='{"concepts":[{"name":"Python","type":"language"},'
                '{"name":"machine learning","type":"topic"},'
                '{"name":"Unmentioned Term","type":"concept"}]}'))
    monkeypatch.setattr(relation_extractor, "invoke_llm", lambda *_args, **_kwargs: SimpleNamespace(
        content='{"relationships":[{"source":"Python","relationship":"USED_FOR",'
                '"target":"machine learning"}]}'))

    extracted = AIService().extract_relations([chunk])

    assert {(item.name, item.type) for item in extracted.entities} == {
        ("Python", "language"), ("machine learning", "topic")}
    assert all(item.chunk_ids == ["doc-1:0"] for item in extracted.entities)
    assert len(extracted.relations) == 1
    relationship = extracted.relations[0]
    assert relationship.type == "uses"
    assert relationship.properties["evidence"] == [{
        "chunk_id": "doc-1:0", "document_id": "doc-1", "page": 3,
        "slide": None, "passage": "Python is used for machine learning.",
    }]


def test_quiz_maps_letter_answer_to_exact_option(monkeypatch):
    chunk = Chunk(id="doc-1:0", document_id="doc-1", text="GridFS holds uploaded files.")
    monkeypatch.setattr(quiz_generator, "invoke_llm", lambda *_args, **_kwargs: SimpleNamespace(
        content='{"questions":[{"question":"Which technology stores uploaded files?",'
                '"options":["A) GridFS","B) Neo4j","C) FAISS","D) MongoDB"],'
                '"correct_answer":"A","explanation":"GridFS holds uploaded files.",'
                '"source_id":"doc-1:0","page":1}]}'))

    result = quiz_generator.generate_quiz([chunk], 1)

    assert result.questions[0].correct_answer == "A) GridFS"


def test_speech_text_is_truncated_at_a_natural_boundary():
    text = ("A complete sentence. " * 300) + "Final words"

    truncated = notes_speaker._truncate_for_speech(text)

    assert len(truncated) <= notes_speaker.MAX_SPEECH_CHARS
    assert truncated.endswith(".")
