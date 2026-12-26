
"""Extract compact, source-grounded concepts using chunked LLM requests."""
from langchain_core.exceptions import OutputParserException
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import PromptTemplate
from groq import APIConnectionError, APITimeoutError, InternalServerError, RateLimitError
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from app.schemas.models import Entity
from .extraction_schemas import ConceptExtraction
from .llm import AIProviderError, invoke_llm


MAX_CHUNK_CHARS = 12000
MAX_CONCEPTS = 20

parser = PydanticOutputParser(pydantic_object=ConceptExtraction)

prompt = PromptTemplate(
    template="""Extract a compact semantic knowledge graph vocabulary from this document section.

Return 5-15 important concepts when enough material is available.
Return fewer if there are fewer meaningful concepts.

Include only:
- Important technologies, tools, methods, frameworks, theories, organizations,
  products, named entities, technical terms, key topics and significant ideas.

Exclude:
- Individual words, generic vocabulary, stop words, sentence fragments,
  filler phrases, common verbs, generic labels, and complete sentences.
- Concepts that are not explicitly present in the source.

For each concept, return:
- name: exact readable surface form from the source
- category: one of technology, method, entity, organization, product, theory, topic, concept
- importance: 1-5
- confidence: 0-1
- aliases: short alternative surface forms that occur in the source

Merge aliases and semantically equivalent terms into one concept.
Do not add descriptions or outside knowledge.

Text:
{text}

Return only valid JSON in this shape:
{{"concepts":[{{"name":"exact source term","category":"technology","importance":5,"confidence":0.9,"aliases":[]}}]}}""",
    input_variables=["text"],
)


def _split_text(text: str, max_chars: int = MAX_CHUNK_CHARS) -> list[str]:
    """Split text into manageable sections without dropping content."""
    paragraphs = [p.strip() for p in text.splitlines() if p.strip()]
    chunks = []
    current = ""

    for paragraph in paragraphs:
        # Split unusually long paragraphs into smaller word-based sections.
        if len(paragraph) > max_chars:
            if current:
                chunks.append(current)
                current = ""

            words = paragraph.split()
            part = ""

            for word in words:
                candidate = f"{part} {word}".strip()
                if len(candidate) > max_chars and part:
                    chunks.append(part)
                    part = word
                else:
                    part = candidate

            if part:
                current = part
            continue

        candidate = f"{current}\n{paragraph}".strip()

        if len(candidate) > max_chars and current:
            chunks.append(current)
            current = paragraph
        else:
            current = candidate

    if current:
        chunks.append(current)

    return chunks


@retry(
    retry=retry_if_exception(
        lambda exc: (
            isinstance(exc, OutputParserException)
            or isinstance(exc, AIProviderError) and exc.retryable
            or isinstance(
                exc,
                (RateLimitError, APIConnectionError, APITimeoutError, InternalServerError),
            )
        )
    ),
    wait=wait_exponential(multiplier=1, min=2, max=10),
    stop=stop_after_attempt(3),
    reraise=True,
)
def _extract_chunk(chunk: str):
    response = invoke_llm(
        prompt.format(text=chunk),
        operation="concept-extraction",
    )
    return parser.parse(response.content)


def extract_concepts(text: str) -> list[Entity]:
    """Extract concepts from smaller chunks and merge the results."""
    if not text.strip():
        return []

    chunks = _split_text(text)
    print(f"[CONCEPT EXTRACTION] Processing {len(chunks)} text chunk(s).")

    normalized_text = " ".join(text.casefold().split())

    generic = {
        "a", "an", "and", "as", "at", "by", "for", "from", "in", "is",
        "it", "of", "on", "or", "the", "this", "that", "to", "with",
        "was", "were", "are", "be", "has", "have", "had", "can", "will",
        "use", "uses", "used", "using", "document", "documents", "file",
        "files", "section", "page", "pages", "example", "examples",
        "overview", "summary", "information", "data",
    }

    # Keep one record per normalized concept name.
    merged = {}

    for index, chunk in enumerate(chunks, start=1):
        print(f"[CONCEPT EXTRACTION] Chunk {index}/{len(chunks)}")

        parsed = _extract_chunk(chunk)

        for item in parsed.concepts:
            name = " ".join(item.name.split()).strip()
            normalized = " ".join(name.casefold().split())
            words = normalized.split()

            if (
                not normalized
                or normalized not in normalized_text
                or len(name) > 80
                or len(words) > 6
                or normalized in generic
                or all(word in generic for word in words)
            ):
                continue

            aliases = [
                " ".join(alias.split()).strip()
                for alias in item.aliases
                if alias.strip()
                and " ".join(alias.casefold().split()) in normalized_text
            ]

            if normalized not in merged:
                merged[normalized] = {
                    "name": name,
                    "category": " ".join(item.category.casefold().split()) or "concept",
                    "importance": item.importance,
                    "confidence": item.confidence,
                    "aliases": set(aliases),
                }
            else:
                existing = merged[normalized]
                existing["importance"] = max(
                    existing["importance"], item.importance
                )
                existing["confidence"] = max(
                    existing["confidence"], item.confidence
                )
                existing["aliases"].update(aliases)

    result = []

    for item in merged.values():
        entity_type = item["category"]

        result.append(
            Entity(
                name=item["name"],
                type=entity_type,
                properties={
                    "category": entity_type,
                    "importance": item["importance"],
                    "confidence": item["confidence"],
                    "aliases": sorted(item["aliases"]),
                    "semantic": True,
                    "semantic_version": 2,
                },
            )
        )

    result.sort(
        key=lambda entity: (
            float(entity.properties.get("confidence", 0)),
            int(entity.properties.get("importance", 0)),
            len(entity.name),
        ),
        reverse=True,
    )

    return result[:MAX_CONCEPTS]
