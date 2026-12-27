
"""AI integrations used by ingestion and grounded question answering."""
import logging
from collections import OrderedDict
from difflib import SequenceMatcher

from app.core.config import get_settings
from app.ai.tracing import trace_span
from app.ai.llm import AIProviderError, AIUnavailableError
from app.schemas.models import Chunk, Entity, ExtractionResult, Relation

log = logging.getLogger(__name__)


class AIService:
    """Keep optional model dependencies lazy so the API can start without keys."""

    def extract_relations(
        self,
        chunks: list[Chunk],
        fallback_entities: list[Entity] | None = None,
    ) -> ExtractionResult:
        with trace_span(
            "graph-concept-relationship-extraction",
            input_data={"chunk_count": len(chunks)},
        ):
            return self._extract_relations(chunks, fallback_entities)

    def _extract_relations(
        self,
        chunks: list[Chunk],
        fallback_entities: list[Entity] | None = None,
    ) -> ExtractionResult:
        if not get_settings().groq_api_key.strip():
            raise AIUnavailableError(
                "Document intelligence is unavailable because GROQ_API_KEY is not configured."
            )

        try:
            from .relation_extractor import extract_relationships
        except ImportError as exc:
            raise AIUnavailableError(
                "AI relationship extraction dependencies are unavailable."
            ) from exc

        try:
            from .concept_extractor import extract_concepts
        except ImportError as exc:
            raise AIUnavailableError(
                "AI concept extraction dependencies are unavailable."
            ) from exc

        document_text = "\n\n".join(
            chunk.text.strip()
            for chunk in chunks
            if chunk.text.strip()
        )

        if not document_text:
            return ExtractionResult()

        try:
            extracted_entities = extract_concepts(document_text)
        except AIProviderError as exc:
            if not exc.retryable:
                raise

            log.warning(
                "Groq concept extraction was rate-limited; "
                "using source-backed local concepts"
            )
            extracted_entities = self._fallback_entities(
                fallback_entities or []
            )
        except Exception:
            log.exception("AI concept extraction failed for document")
            raise

        entities = self._semantic_deduplicate(extracted_entities)
        allowed_names = [entity.name for entity in entities]

        try:
            extracted = extract_relationships(
                document_text,
                allowed_names,
            )
        except AIProviderError as exc:
            if not exc.retryable:
                raise

            log.warning(
                "Groq relationship extraction was rate-limited; "
                "using source co-occurrence"
            )
            extracted = ExtractionResult()
        except Exception:
            log.exception("AI relationship extraction failed for document")
            raise

        entity_by_name = {
            " ".join(entity.name.casefold().split()): entity
            for entity in entities
        }

        for entity in entities:
            for alias in entity.properties.get("aliases", []):
                entity_by_name.setdefault(
                    " ".join(alias.casefold().split()),
                    entity,
                )

        for entity in entities:
            aliases = {
                " ".join(entity.name.casefold().split()),
                *{
                    " ".join(alias.casefold().split())
                    for alias in entity.properties.get("aliases", [])
                },
            }

            for chunk in chunks:
                normalized_chunk = " ".join(
                    chunk.text.casefold().split()
                )

                if any(
                    alias and alias in normalized_chunk
                    for alias in aliases
                ):
                    if chunk.id and chunk.id not in entity.chunk_ids:
                        entity.chunk_ids.append(chunk.id)

        relations: OrderedDict[
            tuple[str, str, str], Relation
        ] = OrderedDict()

        for relation in extracted.relations:
            source = entity_by_name.get(
                " ".join(relation.source.casefold().split())
            )
            target = entity_by_name.get(
                " ".join(relation.target.casefold().split())
            )

            if source is None or target is None or source is target:
                continue

            relation_type = (
                " ".join(relation.type.casefold().split())
                or "related_to"
            )

            key = (
                " ".join(source.name.casefold().split()),
                " ".join(target.name.casefold().split()),
                relation_type,
            )

            current = relations.get(key)

            if current is None:
                current = Relation(
                    source=source.name,
                    target=target.name,
                    type=relation_type,
                    properties={
                        "confidence": relation.properties.get(
                            "confidence", 0.7
                        ),
                        "evidence": [],
                    },
                )
                relations[key] = current

            for chunk in chunks:
                normalized_chunk = " ".join(
                    chunk.text.casefold().split()
                )

                source_aliases = {
                    " ".join(source.name.casefold().split()),
                    *{
                        " ".join(alias.casefold().split())
                        for alias in source.properties.get("aliases", [])
                    },
                }

                target_aliases = {
                    " ".join(target.name.casefold().split()),
                    *{
                        " ".join(alias.casefold().split())
                        for alias in target.properties.get("aliases", [])
                    },
                }

                if (
                    any(
                        alias and alias in normalized_chunk
                        for alias in source_aliases
                    )
                    and any(
                        alias and alias in normalized_chunk
                        for alias in target_aliases
                    )
                ):
                    evidence = {
                        "chunk_id": chunk.id,
                        "document_id": chunk.document_id,
                        "page": chunk.page,
                        "slide": chunk.slide,
                        "passage": chunk.text,
                    }

                    if evidence not in current.properties["evidence"]:
                        current.properties["evidence"].append(evidence)

        if not relations:
            relations = self._cooccurrence_relations(
                entities,
                chunks,
            )

        return ExtractionResult(
            entities=entities,
            relations=[
                relation
                for relation in relations.values()
                if relation.properties.get("evidence")
            ],
        )

    def _fallback_entities(
        self,
        entities: list[Entity],
    ) -> list[Entity]:
        generic = {
            "a", "an", "and", "as", "at", "by", "for", "from", "in", "is",
            "it", "of", "on", "or", "the", "this", "that", "to", "with",
            "was", "were", "are", "be", "has", "have", "had", "can",
            "will", "use", "uses", "used", "document", "documents",
            "file", "files", "section", "page", "pages", "example",
            "examples", "overview", "summary", "information", "data",
        }

        merged: OrderedDict[str, Entity] = OrderedDict()

        for entity in entities:
            normalized = " ".join(entity.name.casefold().split())
            words = normalized.split()

            if (
                not normalized
                or normalized in generic
                or all(word in generic for word in words)
                or len(entity.name) > 80
                or len(words) > 6
            ):
                continue

            current = merged.get(normalized)

            if current is None:
                current = Entity(
                    name=entity.name,
                    type=entity.type,
                    chunk_ids=list(entity.chunk_ids),
                    properties={
                        "category": entity.type,
                        "importance": 3,
                        "confidence": 0.55,
                        "aliases": [],
                        "semantic": True,
                        "semantic_version": 2,
                    },
                )
                merged[normalized] = current
            else:
                current.chunk_ids = list(
                    dict.fromkeys(
                        [*current.chunk_ids, *entity.chunk_ids]
                    )
                )

        return list(merged.values())[:20]

    def _cooccurrence_relations(
        self,
        entities: list[Entity],
        chunks: list[Chunk],
    ) -> OrderedDict[tuple[str, str, str], Relation]:
        relations: OrderedDict[
            tuple[str, str, str], Relation
        ] = OrderedDict()

        ranked = sorted(
            entities,
            key=lambda entity: (
                float(entity.properties.get("confidence", 0)),
                int(entity.properties.get("importance", 0)),
            ),
            reverse=True,
        )

        for chunk in chunks:
            normalized_chunk = " ".join(
                chunk.text.casefold().split()
            )

            present = [
                entity
                for entity in ranked
                if " ".join(entity.name.casefold().split())
                in normalized_chunk
            ]

            for left_index, source in enumerate(present):
                for target in present[left_index + 1:]:
                    key = (
                        " ".join(source.name.casefold().split()),
                        " ".join(target.name.casefold().split()),
                        "related_to",
                    )

                    current = relations.get(key)

                    if current is None:
                        current = Relation(
                            source=source.name,
                            target=target.name,
                            type="related_to",
                            properties={
                                "confidence": 0.55,
                                "evidence": [],
                            },
                        )
                        relations[key] = current

                    evidence = {
                        "chunk_id": chunk.id,
                        "document_id": chunk.document_id,
                        "page": chunk.page,
                        "slide": chunk.slide,
                        "passage": chunk.text,
                    }

                    if evidence not in current.properties["evidence"]:
                        current.properties["evidence"].append(evidence)

                    if len(relations) >= 30:
                        return relations

        return relations

    def _semantic_deduplicate(
        self,
        entities: list[Entity],
    ) -> list[Entity]:
        """Deduplicate concepts using text similarity without loading embeddings."""

        if len(entities) < 2:
            return entities

        merged: list[Entity] = []

        for entity in entities:
            normalized = " ".join(
                entity.name.casefold().split()
            )
            match = None

            for current in merged:
                current_normalized = " ".join(
                    current.name.casefold().split()
                )

                similarity = SequenceMatcher(
                    None,
                    normalized,
                    current_normalized,
                ).ratio()

                if similarity >= 0.88:
                    match = current
                    break

            if match is None:
                merged.append(entity.model_copy(deep=True))
                continue

            match.chunk_ids = list(
                dict.fromkeys(
                    [*match.chunk_ids, *entity.chunk_ids]
                )
            )

            aliases = {
                *match.properties.get("aliases", []),
                *entity.properties.get("aliases", []),
                entity.name,
            }

            match.properties["aliases"] = sorted(aliases)

            match.properties["confidence"] = max(
                float(match.properties.get("confidence", 0)),
                float(entity.properties.get("confidence", 0)),
            )

            match.properties["importance"] = max(
                int(match.properties.get("importance", 0)),
                int(entity.properties.get("importance", 0)),
            )

        return merged[:20]

    def embed(self, chunks: list[Chunk]):
        if not chunks:
            return []

        try:
            from .embeddings import embed
            return embed([chunk.text for chunk in chunks])
        except Exception as exc:
            log.exception("Embedding generation failed")
            raise RuntimeError(
                "Embedding generation failed; the document cannot be indexed."
            ) from exc

    def answer(self, question: str, chunks: list[Chunk]):
        from .rag import answer_question
        return answer_question(
            question=question,
            chunks=chunks,
        )

    def summarize_topic(self, topic: str, chunks: list[Chunk]):
        from .summarizer import summarize_topic
        return summarize_topic(topic, chunks)
