"""Extract only concepts that can be checked against source text."""
from langchain_core.exceptions import OutputParserException
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import PromptTemplate
from groq import APIConnectionError, APITimeoutError, InternalServerError, RateLimitError
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from app.schemas.models import Entity
from .extraction_schemas import ConceptExtraction
from .llm import AIProviderError, invoke_llm

parser = PydanticOutputParser(pydantic_object=ConceptExtraction)
prompt = PromptTemplate(
    template="""Extract a compact semantic knowledge graph vocabulary from this document.

Return 10-20 of the most important concepts when the document has enough material.
Return fewer if the document has fewer meaningful concepts.

Include only:
- Important technologies, tools, methods, frameworks, theories, organizations, products,
  named entities, technical terms, key topics and significant ideas.

Exclude:
- Individual words, generic vocabulary, stop words, sentence fragments, filler phrases,
  common verbs, generic labels, and every sentence.
- Concepts that are not explicitly present in the source.

For each concept, return:
- name: exact readable surface form from the source
- category: one of technology, method, entity, organization, product, theory, topic, concept
- importance: 1-5, where 5 is central to the document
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


@retry(retry=retry_if_exception(lambda exc: (
           isinstance(exc, OutputParserException)
           or isinstance(exc, AIProviderError) and exc.retryable
           or isinstance(exc, (RateLimitError, APIConnectionError, APITimeoutError, InternalServerError))
       )),
       wait=wait_exponential(multiplier=1, min=2, max=10),
       stop=stop_after_attempt(3), reraise=True)
def extract_concepts(text: str) -> list[Entity]:
    if not text.strip():
        return []
    response = invoke_llm(prompt.format(text=text), operation="concept-extraction")
    parsed = parser.parse(response.content)
    normalized_text = " ".join(text.casefold().split())
    result = []
    seen = set()
    generic = {
        "a", "an", "and", "as", "at", "by", "for", "from", "in", "is", "it", "of",
        "on", "or", "the", "this", "that", "to", "with", "was", "were", "are", "be",
        "has", "have", "had", "can", "will", "use", "uses", "used", "using",
        "document", "documents", "file", "files", "section", "page", "pages",
        "example", "examples", "overview", "summary", "information", "data",
    }
    for item in parsed.concepts:
        name = " ".join(item.name.split()).strip()
        normalized = " ".join(name.casefold().split())
        words = normalized.split()
        if (
            not normalized
            or normalized not in normalized_text
            or normalized in seen
            or len(name) > 80
            or len(words) > 6
            or normalized in generic
            or all(word in generic for word in words)
        ):
            continue
        seen.add(normalized)
        entity_type = " ".join(item.category.casefold().split()) or "concept"
        aliases = [
            " ".join(alias.split()).strip()
            for alias in item.aliases
            if alias.strip() and " ".join(alias.casefold().split()) in normalized_text
        ]
        result.append(Entity(
            name=name,
            type=entity_type,
            properties={
                "category": entity_type,
                "importance": item.importance,
                "confidence": item.confidence,
                "aliases": list(dict.fromkeys(aliases)),
                "semantic": True,
                "semantic_version": 2,
            },
        ))
    result.sort(
        key=lambda entity: (
            float(entity.properties.get("confidence", 0)),
            int(entity.properties.get("importance", 0)),
            len(entity.name),
        ),
        reverse=True,
    )
    return result[:20]
