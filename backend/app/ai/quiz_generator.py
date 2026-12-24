
import json
import re

from pydantic import BaseModel, Field, model_validator

from app.schemas.models import Chunk
from .llm import invoke_llm


class QuizQuestion(BaseModel):
    question: str = Field(min_length=5)
    options: list[str] = Field(min_length=4, max_length=4)
    correct_answer: str
    explanation: str = Field(min_length=5)
    source_id: str
    page: int | None = None

    @model_validator(mode="after")
    def validate_answer(self):
        if self.correct_answer not in self.options:
            raise ValueError("Correct answer must match one of the options.")
        return self


class QuizResult(BaseModel):
    questions: list[QuizQuestion] = Field(default_factory=list)


def generate_quiz(chunks: list[Chunk], num_questions: int = 5) -> QuizResult:

    if not 1 <= num_questions <= 20:
        raise ValueError("Number of questions must be between 1 and 20.")

    if not chunks:
        return QuizResult()

    context = ""
    source_map = {}

    for index, chunk in enumerate(chunks):
        source_id = chunk.id or f"chunk-{index}"
        source_map[source_id] = chunk

        context += (
            f"\nSOURCE ID: {source_id}\n"
            f"PAGE: {chunk.page}\n"
            f"CONTENT: {chunk.text}\n"
        )

    prompt = f"""
You are an educational quiz generator.

Generate exactly {num_questions} multiple-choice questions
using ONLY the provided document content.

Rules:
1. Each question must have exactly four options.
2. There must be exactly one correct answer.
3. The correct_answer must exactly match one option.
4. Give a short explanation based only on the content.
5. Include the exact source_id used for each question.
6. Do not invent facts.
7. Return valid JSON only. No Markdown.

Required JSON structure:
{{
  "questions": [
    {{
      "question": "Question text?",
      "options": ["A", "B", "C", "D"],
      "correct_answer": "A",
      "explanation": "Explanation based on the document.",
      "source_id": "exact source ID",
      "page": 1
    }}
  ]
}}

Document content:
{context}
"""

    response = invoke_llm(
        prompt,
        operation="quiz-generation"
    )

    raw = response.content.strip()
    raw = re.sub(r"^```(?:json)?\s*", "", raw)
    raw = re.sub(r"\s*```$", "", raw)

    data = json.loads(raw)
    result = QuizResult.model_validate(data)

    for question in result.questions:
        if question.source_id not in source_map:
            raise ValueError("Quiz question contains an unknown source ID.")

        question.page = source_map[question.source_id].page

    if len(result.questions) != num_questions:
        raise ValueError("LLM did not generate the requested number of questions.")

    return result
