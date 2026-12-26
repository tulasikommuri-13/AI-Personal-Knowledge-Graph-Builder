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
            raise ValueError("Correct answer must match one option.")
        return self


class QuizResult(BaseModel):
    questions: list[QuizQuestion] = Field(default_factory=list)


def generate_quiz(chunks: list[Chunk], num_questions: int = 5) -> QuizResult:
    if not 1 <= num_questions <= 20:
        raise ValueError("Number of questions must be between 1 and 20.")
    if not chunks:
        return QuizResult()

    source_map = {}
    passages = []
    for index, chunk in enumerate(chunks):
        source_id = chunk.id or f"chunk-{index}"
        source_map[source_id] = chunk
        passages.append(f"SOURCE ID: {source_id}\nPAGE: {chunk.page}\nCONTENT: {chunk.text}")

    prompt = f"""Generate exactly {num_questions} multiple-choice questions using only the source excerpts.
Each question must have four options and one correct answer that is the exact option string.
Explain the answer using only the excerpt. Include the exact source_id. Do not invent facts.
Return valid JSON only in this shape:
{{"questions":[{{"question":"...","options":["A) First","B) Second","C) Third","D) Fourth"],"correct_answer":"A) First","explanation":"...","source_id":"...","page":1}}]}}

Source excerpts:
{chr(10).join(passages)}"""
    response = invoke_llm(prompt, operation="quiz-generation")
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", response.content.strip())
    payload = json.loads(raw)
    for question in payload.get("questions", []):
        answer = question.get("correct_answer")
        options = question.get("options")
        if isinstance(answer, str) and isinstance(options, list):
            label_index = {"A": 0, "B": 1, "C": 2, "D": 3}.get(answer.strip().upper())
            if label_index is not None and label_index < len(options):
                question["correct_answer"] = options[label_index]
    result = QuizResult.model_validate(payload)
    for question in result.questions:
        source = source_map.get(question.source_id)
        if source is None:
            raise ValueError("Quiz question contains an unknown source ID.")
        question.page = source.page
    if len(result.questions) != num_questions:
        raise ValueError("LLM did not generate the requested number of questions.")
    return result
