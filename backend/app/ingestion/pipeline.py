"""Document ingestion orchestration for MongoDB, vectors, and graph storage."""
import inspect
import logging
import os
import tempfile

from app.db.mongo import get_database, get_file_id, get_files
from app.ingestion.entities import extract_entities
from app.ingestion.grouping import persist_entity_candidates
from app.ingestion.parser import parse_and_chunk
from app.core.metrics import INGESTION_STATUS
from app.schemas.models import ExtractionResult
from app.services import integrations

log = logging.getLogger(__name__)


async def _invoke(fn, *args):
    value = fn(*args)
    return await value if inspect.isawaitable(value) else value


async def _set_status(db, document_id: str, owner_id: str, status: str, **fields):
    await db.documents.update_one({"_id": document_id, "owner_id": owner_id},
                                  {"$set": {"status": status, **fields}})
    INGESTION_STATUS.labels(status).inc()


def _merge_entities(primary, extracted):
    """Keep the first spelling while joining chunk references and properties."""
    merged = {}
    for entity in [*primary, *extracted]:
        key = (" ".join(entity.name.casefold().split()), entity.type.casefold())
        current = merged.get(key)
        if current is None:
            merged[key] = entity.model_copy(deep=True)
        else:
            current.chunk_ids = list(dict.fromkeys([*current.chunk_ids, *entity.chunk_ids]))
            current.properties = {**entity.properties, **current.properties}
    return list(merged.values())


async def run_ingestion(document_id: str, owner_id: str):
    db = get_database()
    doc = await db.documents.find_one({"_id": document_id, "owner_id": owner_id})
    if not doc:
        return
    try:
        await _set_status(db, document_id, owner_id, "parsing")
        fd, path = tempfile.mkstemp(suffix=os.path.splitext(doc["filename"])[1])
        os.close(fd)
        try:
            grid_out = await get_files().open_download_stream(get_file_id(doc["file_id"]))
            data = await grid_out.read()
            with open(path, "wb") as stream:
                stream.write(data)
            chunks = parse_and_chunk(path, doc.get("mime", ""))
        finally:
            os.unlink(path)

        # Use the exact same stable IDs in MongoDB, FAISS, and API chunk lookup.
        for chunk in chunks:
            chunk.id = chunk.id or f"{document_id}:{chunk.index}"
        await _set_status(db, document_id, owner_id, "extracting")
        entities = extract_entities(chunks)
        extracted = ExtractionResult(entities=entities)
        if integrations.nlp_service and hasattr(integrations.nlp_service, "extract_relations"):
            relation_result = await _invoke(integrations.nlp_service.extract_relations, chunks)
            if isinstance(relation_result, ExtractionResult):
                extracted.relations = relation_result.relations
                extracted.entities = _merge_entities(entities, relation_result.entities)
            elif isinstance(relation_result, dict):
                parsed = ExtractionResult.model_validate(relation_result)
                extracted.relations = parsed.relations
                extracted.entities = _merge_entities(entities, parsed.entities)

        await persist_entity_candidates(db, owner_id, document_id, extracted.entities, chunks)

        await db.chunks.delete_many({"document_id": document_id, "owner_id": owner_id})
        if chunks:
            await db.chunks.insert_many([
                {"_id": chunk.id, "document_id": document_id, "owner_id": owner_id,
                 **chunk.model_dump()}
                for chunk in chunks
            ])

        await _set_status(db, document_id, owner_id, "embedding", chunk_count=len(chunks))
        embeddings = None
        if integrations.nlp_service and hasattr(integrations.nlp_service, "embed"):
            embeddings = await _invoke(integrations.nlp_service.embed, chunks)
        if integrations.vector_store and hasattr(integrations.vector_store, "upsert"):
            if embeddings is not None or getattr(integrations.vector_store, "embedding_fn", None) is not None:
                await _invoke(integrations.vector_store.upsert, owner_id, document_id, chunks, embeddings)
            else:
                log.warning("Skipping vector insertion for document %s: no embedding model is configured", document_id)
        elif embeddings is None:
            log.info("No vector store or embedding service configured for document %s", document_id)

        await _set_status(db, document_id, owner_id, "graphing")
        if integrations.graph_store:
            graph = integrations.graph_store
            if hasattr(graph, "upsert_document"):
                await _invoke(graph.upsert_document, owner_id, document_id, chunks, extracted)
            elif hasattr(graph, "upsert"):
                # Compatibility with the preliminary M3 adapter signature.
                await _invoke(graph.upsert, owner_id, document_id, extracted)

        await _set_status(db, document_id, owner_id, "ready", error=None)
    except Exception as exc:
        log.exception("ingestion failed for document %s", document_id)
        await _set_status(db, document_id, owner_id, "failed", error=str(exc)[:500])
