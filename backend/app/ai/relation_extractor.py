
from groq import (
    RateLimitError,
    APIConnectionError,
    APITimeoutError,
    InternalServerError,
)

from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.exceptions import OutputParserException
from langchain_core.prompts import PromptTemplate

from tenacity import (
    retry,
    stop_after_attempt,
    wait_exponential,
    retry_if_exception,
)

from app.schemas.models import ExtractionResult, Relation
from .llm import AIProviderError, invoke_llm
from .extraction_schemas import RelationshipExtraction


parser = PydanticOutputParser(
    pydantic_object=RelationshipExtraction
)

# Keep individual Groq requests small enough to avoid TPM limits.
MAX_RELATION_CHUNK_CHARS = 3000
RELATION_CHUNK_OVERLAP = 300


prompt = PromptTemplate(
    template="""
You are an information extraction assistant.

Extract only meaningful relationships explicitly stated in the text.

Rules:
1. Use only the allowed concept names supplied below.
2. Choose one relationship label from:
   IS_A, PART_OF, USES, DEPENDS_ON, CAUSES, RELATED_TO, IMPLEMENTS, CONTRASTS_WITH.
3. Do not invent relationships or infer facts outside the source.
4. Avoid generic, duplicate, self, or weak relationships.
5. Include confidence from 0-1.
6. Return an empty list when the source does not support a relationship.

Allowed concepts:
{concept_names}

Text:
{text}

Return only valid JSON in this shape:
{{"relationships":[{{"source":"concept","relationship":"USES","target":"concept","confidence":0.9}}]}}
""",
    input_variables=["text", "concept_names"],
)


def _split_text(text: str) -> list[str]:
    """Split text into overlapping chunks for safe LLM requests."""
    text = text.strip()

    if not text:
        return []

    chunks = []
    start = 0

    while start < len(text):
        end = min(start + MAX_RELATION_CHUNK_CHARS, len(text))

        if end < len(text):
            boundary = text.rfind(" ", start + MAX_RELATION_CHUNK_CHARS // 2, end)
            if boundary > start:
                end = boundary

        chunk = text[start:end].strip()

        if chunk:
            chunks.append(chunk)

        if end >= len(text):
            break

        start = max(start + 1, end - RELATION_CHUNK_OVERLAP)

    return chunks


@retry(
    retry=retry_if_exception(lambda exc: (
        isinstance(exc, OutputParserException)
        or isinstance(exc, AIProviderError) and exc.retryable
        or isinstance(
            exc,
            (
                RateLimitError,
                APIConnectionError,
                APITimeoutError,
                InternalServerError,
            ),
        )
    )),
    wait=wait_exponential(multiplier=1, min=2, max=10),
    stop=stop_after_attempt(3),
    reraise=True,
)
def _extract_relationships_from_chunk(
    text: str,
    allowed: str,
) -> list:
    """Extract relationships from one bounded text chunk."""

    formatted_prompt = prompt.format(
        text=text,
        concept_names=allowed or "None",
    )

    response = invoke_llm(
        formatted_prompt,
        operation="relationship-extraction",
    )

    extracted = parser.parse(response.content)

    return extracted.relationships


def extract_relationships(
    text: str,
    concept_names: list[str] | None = None,
) -> ExtractionResult:

    if not text.strip():
        return ExtractionResult()

    allowed = ", ".join(concept_names or [])
    chunks = _split_text(text)

    allowed_labels = {
        "IS_A",
        "PART_OF",
        "USES",
        "DEPENDS_ON",
        "CAUSES",
        "RELATED_TO",
        "IMPLEMENTS",
        "CONTRASTS_WITH",
    }

    label_aliases = {
        "USED_FOR": "USES",
        "USED_IN": "USES",
        "USES_FOR": "USES",
        "CONSUMES": "USES",
        "RELY_ON": "DEPENDS_ON",
        "RELIES_ON": "DEPENDS_ON",
        "BELONGS_TO": "PART_OF",
        "HAS": "PART_OF",
        "IS": "IS_A",
        "INTEGRATES": "IMPLEMENTS",
        "DIFFERENT_FROM": "CONTRASTS_WITH",
    }

    relations = []
    seen = set()

    for index, chunk in enumerate(chunks, start=1):
        extracted_relations = _extract_relationships_from_chunk(
            chunk,
            allowed,
        )

        for item in extracted_relations:
            label = (
                item.relationship.strip()
                .upper()
                .replace(" ", "_")
                .replace("-", "_")
            )

            label = label_aliases.get(label, label)

            if label not in allowed_labels or item.confidence < 0.55:
                continue

            source = item.source.strip()
            target = item.target.strip()

            if not source or not target or source.casefold() == target.casefold():
                continue

            key = (source.casefold(), label, target.casefold())

            if key in seen:
                continue

            seen.add(key)

            relations.append(
                Relation(
                    source=source,
                    target=target,
                    type=label.lower(),
                    properties={"confidence": item.confidence},
                )
            )

    return ExtractionResult(relations=relations)

extract_relationships.retry = _extract_relationships_from_chunk.retry
if __name__ == "__main__":

    sample_text = """
    Python is widely used in Machine Learning.
    TensorFlow is a framework for Deep Learning.
    """

    result = extract_relationships(sample_text)

    print("Relationship extraction successful!")
    print(result.model_dump_json(indent=2))
