"""Evidence-backed entity and technical phrase extraction."""
import re
from collections import OrderedDict

from app.schemas.models import Chunk, Entity

_COMMON_CAPITALIZED = {
    "a", "an", "and", "as", "at", "but", "by", "chapter", "conclusion", "for",
    "from", "how", "in", "introduction", "it", "of", "on", "or", "overview",
    "results", "summary", "the", "this", "to", "we", "what", "when", "where", "which",
}
_PHRASE = re.compile(
    r"\b(?:[A-Z][A-Za-z0-9.+#_-]*|[A-Z]{2,}(?:[-_][A-Z0-9]+)*)"
    r"(?:\s+(?:(?:and|of|for|in|to|with)\s+)?(?:[A-Z][A-Za-z0-9.+#_-]*|[A-Z]{2,}))?"
    r"(?:\s+(?:and|of|for|in|to|with)\s+(?:[A-Z][A-Za-z0-9.+#_-]*|[A-Z]{2,}))?\b"
)


def extract_entities(chunks: list[Chunk]) -> list[Entity]:
    """Extract spans present in chunks; use spaCy when available and a conservative fallback."""
    nlp = None
    try:
        import spacy
        nlp = spacy.load("en_core_web_sm")
    except (ImportError, OSError):
        pass

    found: OrderedDict[tuple[str, str], Entity] = OrderedDict()
    mapped = {"PERSON": "person", "ORG": "organization", "GPE": "place",
              "LOC": "place", "EVENT": "event", "PRODUCT": "concept",
              "WORK_OF_ART": "concept", "NORP": "organization", "FAC": "place"}
    for chunk in chunks:
        spans: list[tuple[str, str]] = []
        if nlp is not None:
            parsed = nlp(chunk.text)
            spans.extend((item.text, mapped.get(item.label_, "other")) for item in parsed.ents)
            try:
                spans.extend((phrase.text, "concept") for phrase in parsed.noun_chunks
                              if len(phrase.text.split()) >= 2)
            except (ValueError, NotImplementedError):
                pass
        else:
            for match in _PHRASE.finditer(chunk.text):
                phrase = match.group(0).strip()
                first = phrase.split(maxsplit=1)[0].casefold()
                if first in _COMMON_CAPITALIZED or len(phrase) < 2:
                    continue
                spans.append((phrase, "concept"))

        for name, entity_type in spans:
            name = " ".join(name.split()).strip(" ,.;:()[]{}")
            if not name:
                continue
            key = (name.casefold(), entity_type)
            entity = found.get(key)
            if entity is None:
                entity = Entity(name=name, type=entity_type, chunk_ids=[])
                found[key] = entity
            if chunk.id and chunk.id not in entity.chunk_ids:
                entity.chunk_ids.append(chunk.id)
    return list(found.values())
