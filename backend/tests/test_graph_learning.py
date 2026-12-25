import json
from types import SimpleNamespace

import pytest

from app.ai import graph_summary, quiz_generator
from app.main import app
from app.schemas.models import Chunk


def test_graph_summary_includes_only_supplied_graph_and_source_facts(monkeypatch):
    prompts = []
    monkeypatch.setattr(graph_summary, "invoke_llm", lambda prompt, **_: prompts.append(prompt) or SimpleNamespace(
        content="The source graph connects Python to Machine Learning through a recorded uses relationship."
    ))
    result = graph_summary.summarize_graph(
        [Chunk(id="c1", document_id="d1", filename="notes.pdf", text="Python is used for machine learning.", page=3)],
        [{"id": "python", "name": "Python"}, {"id": "ml", "name": "Machine Learning"}],
        [{"id": "e1", "source": "python", "target": "ml", "type": "USES"}],
    )
    assert "Python" in result
    assert "Python --USES--> Machine Learning" in prompts[0]
    assert "page 3" in prompts[0]


def test_quiz_validates_sources_and_replaces_model_page_with_source_page(monkeypatch):
    question = {
        "question": "What is Python used for?",
        "options": ["Machine learning", "Cooking", "Navigation", "None"],
        "correct_answer": "Machine learning",
        "explanation": "The passage says Python is used for machine learning.",
        "source_id": "c1",
        "page": 999,
    }
    monkeypatch.setattr(quiz_generator, "invoke_llm", lambda *_args, **_kwargs: SimpleNamespace(
        content=json.dumps({"questions": [question]})
    ))
    result = quiz_generator.generate_quiz(
        [Chunk(id="c1", document_id="d1", text="Python is used for machine learning.", page=4)], 1
    )
    assert result.questions[0].source_id == "c1"
    assert result.questions[0].page == 4


def test_quiz_rejects_unknown_source_ids(monkeypatch):
    question = {
        "question": "What is Python used for?", "options": ["A", "B", "C", "D"],
        "correct_answer": "A", "explanation": "The source says A.", "source_id": "unknown", "page": 1,
    }
    monkeypatch.setattr(quiz_generator, "invoke_llm", lambda *_args, **_kwargs: SimpleNamespace(
        content=json.dumps({"questions": [question]})
    ))
    with pytest.raises(ValueError, match="unknown source"):
        quiz_generator.generate_quiz([Chunk(id="c1", text="Python.", page=1)], 1)


def test_learning_routes_are_registered_without_duplicate_related_route():
    paths = list(app.openapi()["paths"])
    assert "/graph/summary" in paths
    assert "/graph/summary/audio" in paths
    assert "/graph/quiz" in paths
    assert "/ai/audio/transcribe" in paths
    assert "/ai/ask" in paths
    assert "/ai/documents/{document_id}/ask" in paths
    assert "/ai/documents/{document_id}/summary" in paths
    assert "/ai/documents/{document_id}/explain" in paths
    assert "/ai/documents/{document_id}/quiz" in paths
    assert "/ai/documents/{document_id}/related" in paths
    assert "/ai/documents/{document_id}/notes-audio" in paths
    assert paths.count("/documents/{document_id}/related") == 1
