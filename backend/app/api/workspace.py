"""Owner-scoped read APIs that back the existing workspace pages."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query

from app.ai.llm import AIProviderError, AIUnavailableError
from app.ai.rag import answer_with_context
from app.core.errors import AppError
from app.core.security import get_current_user
from app.db import mongo
from app.api import graph as graph_api
from app.schemas.models import Chunk
from app.services import integrations

router = APIRouter(tags=["workspace"])


def _owner(user: dict) -> str:
    return str(user["_id"])


@router.get("/topics")
async def list_topics(user=Depends(get_current_user)):
    db = mongo.get_database()
    owner = _owner(user)
    records = [item async for item in db.topics.find({"owner_id": owner})]
    return {"topics": [{"id": str(item["_id"]), "name": item.get("name", "Topic"),
                         "description": item.get("description", ""),
                         "node_count": len(item.get("entity_keys", [])),
                         "document_ids": item.get("document_ids", []),
                         "summary": item.get("summary"), "updated_at": item.get("updated_at")}
                        for item in records]}


@router.patch("/topics/{topic_id}")
async def update_topic(topic_id: str, body: dict, user=Depends(get_current_user)):
    updates = {key: str(body[key]).strip() for key in ("name", "description")
               if key in body and isinstance(body[key], str)}
    if "name" in updates and not updates["name"]:
        raise AppError(422, "INVALID_TOPIC", "Topic name cannot be blank.")
    if not updates:
        raise AppError(422, "INVALID_TOPIC", "Provide a topic name or description.")
    result = await mongo.get_database().topics.find_one_and_update(
        {"_id": topic_id, "owner_id": _owner(user)}, {"$set": updates}, return_document=True)
    if result is None:
        raise AppError(404, "NOT_FOUND", "Topic not found.")
    return {"id": topic_id, "name": result.get("name", "Topic"),
            "description": result.get("description", ""),
            "node_count": len(result.get("entity_keys", [])),
            "document_ids": result.get("document_ids", []), "summary": result.get("summary"),
            "updated_at": result.get("updated_at")}


@router.post("/topics/{topic_id}/summary")
async def summarize_topic(topic_id: str, user=Depends(get_current_user)):
    db = mongo.get_database()
    owner = _owner(user)
    topic = await db.topics.find_one({"_id": topic_id, "owner_id": owner})
    if topic is None:
        raise AppError(404, "NOT_FOUND", "Topic not found.")
    rows = [row async for row in db.chunks.find(
        {"owner_id": owner, "document_id": {"$in": topic.get("document_ids", [])}}).limit(12)]
    chunks = [Chunk(id=str(row.get("_id", "")), text=row.get("text", ""),
                    page=row.get("page"), slide=row.get("slide")) for row in rows]
    if not chunks:
        raise AppError(409, "NO_EVIDENCE", "This topic has no source excerpts to summarize.")
    try:
        result = answer_with_context(f"Summarize the documented information about {topic.get('name', 'this topic')}.", chunks)
        if not result["found"]:
            raise AIUnavailableError(result["answer"])
    except (AIUnavailableError, AIProviderError) as exc:
        raise AppError(503, "AI_UNAVAILABLE", str(exc)) from exc
    now = datetime.now(timezone.utc)
    await db.topics.update_one({"_id": topic_id, "owner_id": owner},
                               {"$set": {"summary": result["answer"], "updated_at": now}})
    return {"topic_id": topic_id, "summary": result["answer"], "updated_at": now,
            "sources": result["sources"]}


@router.get("/connections")
async def get_connections(user=Depends(get_current_user)):
    if integrations.graph_store is None:
        raise AppError(503, "GRAPH_UNAVAILABLE", "Graph storage is not configured.")
    owner = _owner(user)
    graph = integrations.graph_store.subgraph(
        owner,
        {"limit": 10000, "semantic_only": True},
    )
    docs = {str(row["_id"]): row async for row in mongo.get_database().documents.find(
        {"owner_id": owner}, {"filename": 1, "_id": 1})}
    connections = []
    for node in graph["nodes"]:
        document_ids = [item for item in node.get("document_ids", []) if item in docs]
        for index, first in enumerate(document_ids):
            for second in document_ids[index + 1:]:
                connections.append({"id": f"{node['id']}:{first}:{second}",
                    "concept_id": node["id"], "concept_label": node["name"],
                    "concept_type": node["type"],
                    "document_a": {"id": first, "filename": docs[first].get("filename", "Document")},
                    "document_b": {"id": second, "filename": docs[second].get("filename", "Document")},
                    "strength": 1, "summary": "Shared extracted concept"})
    return {"connections": connections}


@router.get("/documents/{document_id}/related")
async def related_documents(document_id: str, user=Depends(get_current_user)):
    if integrations.graph_store is None:
        raise AppError(503, "GRAPH_UNAVAILABLE", "Graph storage is not configured.")
    owner = _owner(user)
    docs = {str(row["_id"]): row async for row in mongo.get_database().documents.find(
        {"owner_id": owner}, {"filename": 1, "_id": 1})}
    if document_id not in docs:
        raise AppError(404, "NOT_FOUND", "Document not found.")
    related: dict[str, set[str]] = {}
    for node in integrations.graph_store.subgraph(owner, {"document_id": document_id})["nodes"]:
        for other in node.get("document_ids", []):
            if other != document_id and other in docs:
                related.setdefault(other, set()).add(node["name"])
    return {"document_id": document_id, "related": [
        {"document_id": other, "filename": docs[other].get("filename", "Document"),
         "shared_concepts": sorted(names), "score": len(names)}
        for other, names in sorted(related.items(), key=lambda item: (-len(item[1]), item[0]))]}


@router.get("/duplicates")
async def list_duplicates(user=Depends(get_current_user)):
    # Entity identity is already normalized and deduplicated by the graph store;
    # no reviewable duplicate node pairs exist in that data model yet.
    return {"duplicates": []}


@router.get("/export/summaries")
async def export_summaries(format: str = Query(default="md", pattern="^md$"),
                           user=Depends(get_current_user)):
    owner = _owner(user)
    records = [item async for item in mongo.get_database().topics.find(
        {"owner_id": owner}, {"name": 1, "summary": 1})]
    lines = ["# Saved topic summaries", ""]
    for item in records:
        summary = item.get("summary")
        if summary:
            lines.extend([f"## {item.get('name', 'Topic')}", "", str(summary), ""])
    if len(lines) == 2:
        lines.append("No topic summaries have been generated from source documents yet.")
    from fastapi.responses import Response
    return Response("\n".join(lines), media_type="text/markdown; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="knovi-ai-summaries.md"'})


@router.get("/export/graph")
async def export_graph_compat(format: str = Query(default="json"), user=Depends(get_current_user)):
    return await graph_api.export_graph(format=format, user=user)
