
import json
from unittest.mock import MagicMock, patch

import pytest

from app.schemas.models import Chunk
from app.ai.quiz_generator import generate_quiz


def test_generate_quiz_success():

    chunks = [
        Chunk(
            id="chunk_1",
            text="Python is widely used in Machine Learning.",
            page=2
        )
    ]

    response_data = {
        "questions": [
            {
                "question": "Which language is used in Machine Learning?",
                "options": ["Python", "HTML", "CSS", "SQL"],
                "correct_answer": "Python",
                "explanation": "The document states that Python is widely used in Machine Learning.",
                "source_id": "chunk_1",
                "page": 2
            }
        ]
    }

    mock_response = MagicMock()
    mock_response.content = json.dumps(response_data)

    with patch(
        "app.ai.quiz_generator.invoke_llm",
        return_value=mock_response
    ):
        result = generate_quiz(chunks, 1)

    assert len(result.questions) == 1
    assert result.questions[0].correct_answer == "Python"
    assert result.questions[0].source_id == "chunk_1"
    assert result.questions[0].page == 2


def test_generate_quiz_empty_chunks():

    result = generate_quiz([], 5)

    assert result.questions == []


def test_generate_quiz_invalid_count():

    with pytest.raises(ValueError):
        generate_quiz([], 0)


def test_generate_quiz_invalid_json():

    mock_response = MagicMock()
    mock_response.content = "Invalid JSON"

    chunks = [
        Chunk(id="chunk_1", text="Python is a programming language.")
    ]

    with patch(
        "app.ai.quiz_generator.invoke_llm",
        return_value=mock_response
    ):
        with pytest.raises(json.JSONDecodeError):
            generate_quiz(chunks, 1)


def test_generate_quiz_rejects_unknown_source():

    response_data = {
        "questions": [
            {
                "question": "What is Python?",
                "options": ["Language", "Food", "Animal", "City"],
                "correct_answer": "Language",
                "explanation": "Python is a programming language.",
                "source_id": "unknown",
                "page": None
            }
        ]
    }

    mock_response = MagicMock()
    mock_response.content = json.dumps(response_data)

    chunks = [
        Chunk(id="chunk_1", text="Python is a programming language.")
    ]

    with patch(
        "app.ai.quiz_generator.invoke_llm",
        return_value=mock_response
    ):
        with pytest.raises(ValueError):
            generate_quiz(chunks, 1)
