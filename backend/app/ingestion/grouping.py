"""Deterministic, provenance-backed duplicate and topic records."""
import hashlib
from collections import defaultdict

from app.schemas.models import Chunk, Entity


def _key(owner_id: str, *parts: str) -> str:
    raw = "\x1f".join([owner_id, *parts]).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _entity_key(entity: Entity) -> str:
    normalized = " ".join(entity.name.casefold().split())
    return f"{normalized}\x1f{entity.type.casefold()}"


async def persist_entity_candidates(db, owner_id: str, document_id: str,
                                    entities: list[Entity], chunks: list[Chunk]) -> None:
    """Record exact normalized cross-document repeats for review.

    This records candidates only. It does not auto-merge potentially ambiguous
    names (especially people); Neo4j's exact identity policy is separately
    explicit and typed.
    """
    for entity in entities:
        normalized = " ".join(entity.name.casefold().split())
        entity_type = entity.type.casefold()
        duplicate_id = _key(owner_id, normalized, entity_type)
        record = await db.duplicates.find_one({"_id": duplicate_id})
        if record is None:
            await db.duplicates.insert_one({
                "_id": duplicate_id, "owner_id": owner_id,
                "normalized_name": normalized, "entity_type": entity_type,
                "name": entity.name, "document_ids": [document_id],
                "review_required": True,
            })
        elif document_id not in record.get("document_ids", []):
            doc_ids = list(dict.fromkeys([*record.get("document_ids", []), document_id]))
            await db.duplicates.update_one({"_id": duplicate_id},
                {"$set": {"document_ids": doc_ids, "review_required": True}})

    by_chunk: dict[str, list[Entity]] = defaultdict(list)
    for entity in entities:
        for chunk_id in entity.chunk_ids:
            by_chunk[str(chunk_id)].append(entity)
    # A topic is created only when two or more extracted entities co-occur in a
    # source chunk. No generated or unsupported relation is added to the graph.
    unique_groups = {}
    for group in by_chunk.values():
        distinct = {_entity_key(entity): entity for entity in group}
        if len(distinct) >= 2:
            keys = tuple(sorted(distinct))
            unique_groups[keys] = [distinct[key] for key in keys]
    for keys, group in unique_groups.items():
        topic_id = _key(owner_id, "topic", *keys)
        record = await db.topics.find_one({"_id": topic_id})
        name = " · ".join(entity.name for entity in group[:4])
        if record is None:
            await db.topics.insert_one({
                "_id": topic_id, "owner_id": owner_id, "name": name,
                "entity_keys": list(keys), "document_ids": [document_id],
            })
        elif document_id not in record.get("document_ids", []):
            doc_ids = list(dict.fromkeys([*record.get("document_ids", []), document_id]))
            await db.topics.update_one({"_id": topic_id}, {"$set": {"document_ids": doc_ids}})


async def remove_document_provenance(db, owner_id: str, document_id: str) -> None:
    """Remove a deleted document from topic and duplicate records safely."""
    for collection_name in ("topics", "duplicates"):
        collection = getattr(db, collection_name, None)
        if collection is None:
            continue
        cursor = collection.find({"owner_id": owner_id})
        async for record in cursor:
            if document_id not in record.get("document_ids", []):
                continue
            remaining = [item for item in record.get("document_ids", []) if item != document_id]
            if remaining:
                updates = {"document_ids": remaining}
                if collection_name == "topics":
                    updates["summary"] = None
                await collection.update_one({"_id": record["_id"]}, {"$set": updates})
            else:
                await collection.delete_one({"_id": record["_id"]})
