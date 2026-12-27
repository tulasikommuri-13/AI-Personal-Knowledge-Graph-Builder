
from types import SimpleNamespace

from app.ai import concept_extractor
from app.ai.extraction_schemas import ConceptExtraction
from app.schemas.models import Entity


def test_split_text_respects_chunk_limit():
    text = "\n".join(
        f"Paragraph {i} " + ("Python machine learning " * 100)
        for i in range(20)
    )

    chunks = concept_extractor._split_text(text, max_chars=500)

    assert chunks
    assert all(len(chunk) <= 500 for chunk in chunks)
    assert "\n".join(chunks).replace("\n", " ") or chunks


def test_split_text_preserves_long_paragraph():
    text = " ".join(["Python"] * 300)

    chunks = concept_extractor._split_text(text, max_chars=100)

    assert len(chunks) > 1
    assert " ".join(chunks).split() == text.split()


def test_split_text_empty_input():
    assert concept_extractor._split_text("") == []
    assert concept_extractor._split_text("  \n  ") == []


def test_extract_concepts_filters_ungrounded_and_merges_duplicates(monkeypatch):
    def fake_extract_chunk(chunk):
        return ConceptExtraction(
            concepts=[
                {
                    "name": "Python",
                    "category": "technology",
                    "importance": 4,
                    "confidence": 0.8,
                    "aliases": ["Python language"],
                },
                {
                    "name": "Python",
                    "category": "technology",
                    "importance": 5,
                    "confidence": 0.9,
                    "aliases": ["Python"],
                },
                {
                    "name": "Unmentioned Framework",
                    "category": "technology",
                },
            ]
        )

    monkeypatch.setattr(
        concept_extractor,
        "_extract_chunk",
        fake_extract_chunk,
    )

    result = concept_extractor.extract_concepts(
        "Python is used for machine learning."
    )

    assert len(result) == 1
    assert result[0].name == "Python"
    assert result[0].properties["importance"] == 5
    assert result[0].properties["confidence"] == 0.9
    assert "Python" in result[0].properties["aliases"]


def test_extract_concepts_returns_empty_for_blank_text(monkeypatch):
    def unexpected_call(_):
        raise AssertionError("LLM must not be called for blank text")

    monkeypatch.setattr(
        concept_extractor,
        "_extract_chunk",
        unexpected_call,
    )

    assert concept_extractor.extract_concepts("   ") == []


def test_extract_concepts_limits_results_to_twenty(monkeypatch):
    concepts = [
        {
            "name": f"Technology{i}",
            "category": "technology",
            "importance": 3,
            "confidence": 0.8,
        }
        for i in range(30)
    ]

    def fake_extract_chunk(chunk):
        return ConceptExtraction(concepts=concepts)

    monkeypatch.setattr(
        concept_extractor,
        "_extract_chunk",
        fake_extract_chunk,
    )

    text = " ".join(f"Technology{i}" for i in range(30))
    result = concept_extractor.extract_concepts(text)

    assert len(result) == 20
    assert all(isinstance(item, Entity) for item in result)
