"""Document ingestion orchestration for MongoDB, vectors, and graph storage."""
import asyncio
import inspect
import logging
import os
import tempfile
from datetime import datetime, timezone
from bson import ObjectId

from app.db.mongo import get_database, get_files
from app.ingestion.entities import extract_entities
from app.ingestion.grouping import persist_entity_candidates
from app.ingestion.parser import parse_and_chunk
from app.core.metrics import INGESTION_STATUS
from app.ai.tracing import trace_span
from app.schemas.models import ExtractionResult
from app.services import integrations

log = logging.getLogger(__name__)


class DocumentAttemptSuperseded(RuntimeError):
    """Raised when a newer retry has replaced the current ingestion attempt."""


async def _invoke(fn, *args):
    if inspect.iscoroutinefunction(fn):
        value = fn(*args)
    else:
        value = await asyncio.to_thread(fn, *args)
    return await value if inspect.isawaitable(value) else value


async def _set_status(db, document_id: str, owner_id: str, status: str, **fields):
    attempt_id = fields.pop("attempt_id", None)
    query = {"_id": document_id, "owner_id": owner_id}
    if attempt_id is not None:
        query["attempt_id"] = attempt_id
    now = datetime.now(timezone.utc)
    result = await db.documents.update_one(
        query,
        {
            "$set": {
                "status": status,
                "updated_at": now,
                **fields,
            },
            "$push": {
                "status_history": {
                    "status": status,
                    "at": now,
                    "attempt_id": attempt_id,
                }
            },
        },
    )
    if getattr(result, "matched_count", 1) == 0:
        raise DocumentAttemptSuperseded(
            f"Document {document_id} is no longer on attempt {attempt_id}"
        )
    INGESTION_STATUS.labels(status).inc()


async def _claim_document(db, document_id: str, owner_id: str, attempt_id: str) -> bool:
    now = datetime.now(timezone.utc)
    result = await db.documents.update_one(
        {
            "_id": document_id,
            "owner_id": owner_id,
            "attempt_id": attempt_id,
            "status": "queued",
        },
        {
            "$set": {
                "status": "processing",
                "started_at": now,
                "updated_at": now,
                "completed_at": None,
                "error": None,
                "failure_stage": None,
            },
            "$push": {
                "status_history": {
                    "status": "processing",
                    "at": now,
                    "attempt_id": attempt_id,
                }
            },
        },
    )
    return getattr(result, "matched_count", 1) > 0


def _parse_document(path: str, mime: str, data: bytes) -> list:
    with open(path, "wb") as stream:
        stream.write(data)
    return parse_and_chunk(path, mime)


def _merge_entities(primary, extracted):
    """Keep the first spelling while joining chunk references and properties."""
    merged = {}
    generic = {
        "a", "an", "and", "as", "at", "by", "for", "from", "in", "is", "it",
        "of", "on", "or", "the", "this", "that", "to", "with", "was", "were",
        "are", "be", "has", "have", "had", "can", "will", "use", "uses", "used",
        "document", "documents", "file", "files", "section", "page", "pages",
        "example", "examples", "overview", "summary", "information", "data",
        "keep", "entity", "none", "true", "false", "semantic",
    }
    for entity in [*primary, *extracted]:
        normalized_name = " ".join(entity.name.casefold().split())
        words = normalized_name.split()
        if (
            normalized_name in generic
            or all(word in generic for word in words)
            or len(entity.name) > 80
            or len(words) > 6
        ):
            continue
        key = (" ".join(entity.name.casefold().split()), entity.type.casefold())
        current = merged.get(key)
        if current is None:
            merged[key] = entity.model_copy(deep=True)
        else:
            current.chunk_ids = list(dict.fromkeys([*current.chunk_ids, *entity.chunk_ids]))
            current.properties = {**entity.properties, **current.properties}
    ranked = sorted(
        merged.values(),
        key=lambda entity: (
            float(entity.properties.get("confidence", 0)),
            int(entity.properties.get("importance", 0)),
            len(entity.chunk_ids),
        ),
        reverse=True,
    )
    for entity in ranked:
        entity.properties.setdefault("category", entity.type)
        entity.properties.setdefault("importance", 3)
        entity.properties.setdefault("confidence", 0.55)
        entity.properties.setdefault("aliases", [])
        entity.properties["semantic"] = True
        entity.properties["semantic_version"] = 2
    return ranked[:20]


async def _run_ingestion(document_id: str, owner_id: str, attempt_id: str | None = None):
    db = get_database()
    query = {"_id": document_id, "owner_id": owner_id}
    if attempt_id is not None:
        query["attempt_id"] = attempt_id
    doc = await db.documents.find_one(query)
    if not doc:
        return
    phase = "processing"
    try:
        phase = "text_extraction"
        await _set_status(
            db, document_id, owner_id, phase, attempt_id=attempt_id
        )
        fd, path = tempfile.mkstemp(suffix=os.path.splitext(doc["filename"])[1])
        os.close(fd)
        try:
            download = await get_files().open_download_stream(ObjectId(doc["file_id"]))
            data = await download.read()
            chunks = await asyncio.to_thread(
                _parse_document, path, doc.get("mime", ""), data
            )
        finally:
            os.unlink(path)

        # Use the exact same stable IDs in MongoDB, FAISS, and API chunk lookup.
        for chunk in chunks:
            chunk.id = chunk.id or f"{document_id}:{chunk.index}"
            chunk.document_id = document_id
        phase = "chunking"
        await _set_status(
            db, document_id, owner_id, phase,
            attempt_id=attempt_id, chunk_count=len(chunks),
        )

        await db.chunks.delete_many({"document_id": document_id, "owner_id": owner_id})
        if chunks:
            await db.chunks.insert_many([
                {"_id": chunk.id, "document_id": document_id, "owner_id": owner_id,
                 **chunk.model_dump()}
                for chunk in chunks
            ])

        phase = "concept_extraction"
        await _set_status(db, document_id, owner_id, phase, attempt_id=attempt_id)
        entities = await asyncio.to_thread(extract_entities, chunks)
        extracted = ExtractionResult(entities=entities)
        phase = "relationship_extraction"
        await _set_status(db, document_id, owner_id, phase, attempt_id=attempt_id)
        if integrations.nlp_service and hasattr(integrations.nlp_service, "extract_relations"):
            relation_result = await _invoke(
                integrations.nlp_service.extract_relations,
                chunks,
                entities,
            )
            if isinstance(relation_result, ExtractionResult):
                extracted.relations = relation_result.relations
                extracted.entities = _merge_entities(entities, relation_result.entities)
            elif isinstance(relation_result, dict):
                parsed = ExtractionResult.model_validate(relation_result)
                extracted.relations = parsed.relations
                extracted.entities = _merge_entities(entities, parsed.entities)

        await persist_entity_candidates(db, owner_id, document_id, extracted.entities, chunks)

        phase = "embedding_generation"
        await _set_status(
            db, document_id, owner_id, phase,
            attempt_id=attempt_id, chunk_count=len(chunks),
        )
        embeddings = None
        if integrations.nlp_service and hasattr(integrations.nlp_service, "embed"):
            embeddings = await _invoke(integrations.nlp_service.embed, chunks)
        if integrations.vector_store is None or not hasattr(integrations.vector_store, "upsert"):
            raise RuntimeError("FAISS vector storage is unavailable; the document cannot be marked ready.")
        if embeddings is None and not getattr(integrations.vector_store, "embedding_fn", None):
            raise RuntimeError("Embedding generation is unavailable; the document cannot be indexed.")
        await _invoke(integrations.vector_store.upsert, owner_id, document_id, chunks, embeddings)

        phase = "neo4j_persistence"
        await _set_status(db, document_id, owner_id, phase, attempt_id=attempt_id)
        graph = integrations.graph_store
        if graph is None:
            raise RuntimeError("Neo4j graph storage is unavailable; the document cannot be marked ready.")
        if hasattr(graph, "upsert_document"):
            await _invoke(graph.upsert_document, owner_id, document_id, chunks, extracted)
        elif hasattr(graph, "upsert"):
            # Compatibility with the preliminary M3 adapter signature.
            await _invoke(graph.upsert, owner_id, document_id, extracted)
        else:
            raise RuntimeError("Neo4j graph storage does not support document writes.")

        phase = "completed"
        await _set_status(
            db, document_id, owner_id, phase,
            attempt_id=attempt_id, error=None, failure_stage=None,
            completed_at=datetime.now(timezone.utc),
            page_count=max((chunk.page or 0 for chunk in chunks), default=0),
            slide_count=max((chunk.slide or 0 for chunk in chunks), default=0),
            node_count=len(extracted.entities), chunk_count=len(chunks),
            extracted_text_chars=sum(len(chunk.text) for chunk in chunks),
        )
    except DocumentAttemptSuperseded:
        return
    except Exception as exc:
        log.exception("ingestion failed for document %s", document_id)
        try:
            await _set_status(
                db, document_id, owner_id, "failed",
                attempt_id=attempt_id, error=str(exc)[:500],
                failure_stage=phase,
            )
        except Exception:
            log.exception("Could not persist failure status for document %s", document_id)


async def run_ingestion(document_id: str, owner_id: str, attempt_id: str | None = None):
    with trace_span("document-ingestion", input_data={"document_id": document_id}):
        db = get_database()
        if attempt_id is not None:
            if not await _claim_document(db, document_id, owner_id, attempt_id):
                return
        await _run_ingestion(document_id, owner_id, attempt_id)
