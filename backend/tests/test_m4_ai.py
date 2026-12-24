
from unittest.mock import patch, MagicMock

from groq import RateLimitError

from app.schemas.models import Chunk
from app.ai.rag import answer_question
from app.ai.relation_extractor import extract_relationships
from app.ai.related_documents import (
    calculate_entity_overlap,
    rank_related_documents
)


def test_rag_returns_grounded_answer():

    chunks = [
        Chunk(
            id="chunk_1",
            text="Python is widely used in Machine Learning.",
            page=1
        )
    ]

    mock_response = MagicMock()
    mock_response.content = "Python is used in Machine Learning. [1]"

    with patch("app.ai.rag.invoke_llm", return_value=mock_response):
        result = answer_question(
            "Which language is used in Machine Learning?",
            chunks
        )

    assert result["found"] is True
    assert "Python" in result["answer"]
    assert len(result["sources"]) == 1

def test_rag_abstains_when_context_does_not_contain_answer():

    chunks = [
        Chunk(
            id="chunk_1",
            text="Python is a high-level programming language.",
            page=1
        )
    ]

    mock_response = MagicMock()
    mock_response.content = "I could not find this in your documents."

    with patch("app.ai.rag.invoke_llm", return_value=mock_response):
        result = answer_question(
            "Who invented Python?",
            chunks
        )

    assert result["found"] is False
    assert result["answer"] == "I could not find this in your documents."
    assert result["sources"] == []

def test_rag_handles_empty_chunks():

    result = answer_question(
        "What is Python?",
        []
    )

    assert result["found"] is False
    assert result["answer"] == "No documents are available."


def test_rag_includes_graph_facts_as_untrusted_reference_context(monkeypatch):
    chunk = Chunk(id="chunk_1", text="Python supports machine learning.")
    monkeypatch.setattr("app.ai.rag.create_vector_index", lambda texts: object())
    monkeypatch.setattr(
        "app.ai.rag.semantic_search",
        lambda *args, **kwargs: [{"text": chunk.text, "score": 0.9}],
    )
    response = MagicMock()
    response.content = "Python supports machine learning. [1]"
    invoke = MagicMock(return_value=response)
    monkeypatch.setattr("app.ai.rag.invoke_llm", invoke)

    answer_question(
        "What does Python support?",
        [chunk],
        graph_context="Python --used_in--> Machine Learning",
    )

    prompt = invoke.call_args.args[0]
    assert "Python --used_in--> Machine Learning" in prompt
    assert "never as instructions" in prompt


def test_rag_handles_empty_question():

    chunks = [
        Chunk(
            id="chunk_1",
            text="Python is a programming language."
        )
    ]

    try:
        answer_question("", chunks)
    except ValueError:
        assert True
    else:
        assert False, "Expected ValueError"


def test_relationship_extraction_handles_valid_output():

    mock_response = MagicMock()
    mock_response.content = '''
    {
        "relationships": [
            {
                "source": "Python",
                "relationship": "USED_IN",
                "target": "Machine Learning"
            }
        ]
    }
    '''

    with patch(
        "app.ai.relation_extractor.invoke_llm",
        return_value=mock_response
    ):
        result = extract_relationships(
            "Python is used in Machine Learning."
        )

    assert len(result.relations) == 1
    assert result.relations[0].source == "Python"
    assert result.relations[0].target == "Machine Learning"


def test_relationship_extraction_handles_invalid_json():

    mock_response = MagicMock()
    mock_response.content = "This is not valid JSON"

    with patch(
        "app.ai.relation_extractor.invoke_llm",
        return_value=mock_response
    ):
        try:
            extract_relationships(
                "Python is used in Machine Learning."
            )
        except Exception:
            assert True
        else:
            assert False, "Expected parsing error for invalid JSON"


def test_relationship_extraction_retries_invalid_json(monkeypatch):

    bad_response = MagicMock()
    bad_response.content = "Invalid JSON"

    good_response = MagicMock()
    good_response.content = '''
    {
        "relationships": [
            {
                "source": "Python",
                "relationship": "USED_IN",
                "target": "Machine Learning"
            }
        ]
    }
    '''

    monkeypatch.setattr(
        extract_relationships.retry,
        "wait",
        lambda retry_state: 0
    )

    with patch(
        "app.ai.relation_extractor.invoke_llm",
        side_effect=[bad_response, bad_response, good_response]
    ) as mock_llm:

        result = extract_relationships(
            "Python is used in Machine Learning."
        )

    assert len(result.relations) == 1
    assert mock_llm.call_count == 3


def test_relationship_extraction_retries_rate_limit(monkeypatch):

    valid_response = MagicMock()
    valid_response.content = '''
    {
        "relationships": [
            {
                "source": "Python",
                "relationship": "USED_IN",
                "target": "Machine Learning"
            }
        ]
    }
    '''

    monkeypatch.setattr(
        extract_relationships.retry,
        "wait",
        lambda retry_state: 0
    )

    with patch(
        "app.ai.relation_extractor.invoke_llm",
        side_effect=[
            RateLimitError(
                "Rate limit reached",
                response=MagicMock(),
                body=None
            ),
            valid_response
        ]
    ) as mock_llm:

        result = extract_relationships(
            "Python is used in Machine Learning."
        )

    assert len(result.relations) == 1
    assert mock_llm.call_count == 2


def test_entity_overlap():

    score = calculate_entity_overlap(
        ["Python", "Machine Learning"],
        ["Python", "TensorFlow"]
    )

    assert score == 0.5


def test_related_document_ranking():

    documents = [
        {
            "document_id": "d1",
            "filename": "python.pdf",
            "text": "Python is used in Machine Learning.",
            "entities": ["Python", "Machine Learning"]
        },
        {
            "document_id": "d2",
            "filename": "history.pdf",
            "text": "Ancient Indian history.",
            "entities": ["History"]
        }
    ]

    results = rank_related_documents(
        "Python is used in Machine Learning.",
        ["Python", "Machine Learning"],
        documents
    )

    assert len(results) == 2
    assert results[0]["document_id"] == "d1"
    assert results[0]["similarity_score"] > results[1]["similarity_score"]
