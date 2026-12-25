"""Owner-scoped graph editing, retrieval, and export endpoints."""
import csv
import io
import json
import xml.etree.ElementTree as ET
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import AliasChoices, BaseModel, Field, field_validator

from app.core.errors import AppError
from app.core.security import get_current_user
from app.db import mongo
from app.services import integrations

router = APIRouter(prefix="/graph", tags=["graph"])


class NodeCreate(BaseModel):
    name: str = Field(min_length=1, max_length=300, validation_alias=AliasChoices("name", "label"))
    type: str = Field(default="other", min_length=1, max_length=100)
    description: str | None = None
    properties: dict[str, Any] = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def name_must_have_content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Node name cannot be blank.")
        return value


class NodeUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=300)
    type: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = None
    properties: dict[str, Any] = Field(default_factory=dict)


class RelationshipCreate(BaseModel):
    source: str = Field(min_length=1)
    target: str = Field(min_length=1)
    type: str = Field(default="related_to", min_length=1, max_length=100)
    confidence: float | None = Field(default=None, ge=0, le=1)
    properties: dict[str, Any] = Field(default_factory=dict)


class RelationshipUpdate(BaseModel):
    type: str | None = Field(default=None, min_length=1, max_length=100)
    confidence: float | None = Field(default=None, ge=0, le=1)
    properties: dict[str, Any] = Field(default_factory=dict)


def _store():
    if integrations.graph_store is None:
        raise AppError(503, "GRAPH_UNAVAILABLE", "Graph storage is not configured.")
    return integrations.graph_store


def _owner(user: dict[str, Any]) -> str:
    return str(user["_id"])


@router.get("")
async def get_graph(user=Depends(get_current_user), document_id: str | None = None,
                    entity_type: str | None = None, limit: int = Query(1000, ge=1, le=10000),
                    center: str | None = None, depth: int = Query(1, ge=1, le=3),
                    topic_id: str | None = None):
    graph = _store().subgraph(_owner(user), {
        "document_id": document_id, "entity_type": entity_type, "limit": limit,
        "semantic_only": True,
    })
    if topic_id and mongo.database is not None:
        topic = await mongo.database.topics.find_one({"_id": topic_id, "owner_id": _owner(user)})
        if topic is None:
            return {"nodes": [], "edges": []}
        keys = set(topic.get("entity_keys", []))
        selected_ids = {node["id"] for node in graph["nodes"]
                        if f"{' '.join(node['name'].casefold().split())}\x1f{node['type'].casefold()}" in keys}
        graph = {"nodes": [node for node in graph["nodes"] if node["id"] in selected_ids],
                 "edges": [edge for edge in graph["edges"]
                           if edge["source"] in selected_ids and edge["target"] in selected_ids]}
    if center:
        neighbors = {center}
        for _ in range(depth):
            neighbors.update(edge["target"] for edge in graph["edges"] if edge["source"] in neighbors)
            neighbors.update(edge["source"] for edge in graph["edges"] if edge["target"] in neighbors)
        graph = {"nodes": [node for node in graph["nodes"] if node["id"] in neighbors],
                 "edges": [edge for edge in graph["edges"]
                           if edge["source"] in neighbors and edge["target"] in neighbors]}
    return graph


def _confidence(edge: dict[str, Any]) -> float | None:
    value = edge.get("properties", {}).get("confidence")
    return float(value) if isinstance(value, (int, float)) else None


def _source_grounded_explanation(
    node: dict[str, Any],
    chunks: list[dict[str, Any]],
    relationship_context: str,
    depth: Literal["brief", "deep"],
) -> str:
    label = node["label"]
    relevant = [
        item["text"]
        for item in chunks
        if label.casefold() in item["text"].casefold()
    ]
    if not relevant:
        return (
            f"The uploaded document does not provide enough source text to explain "
            f"{label}."
        )
    excerpt = " ".join(relevant[:3])
    if len(excerpt) > 900:
        excerpt = excerpt[:897].rsplit(" ", 1)[0] + "..."
    explanation = (
        f"{label} is discussed in the uploaded document in the following source "
        f"evidence: {excerpt}"
    )
    if relationship_context:
        explanation += (
            f" The document also records direct relationships to "
            f"{relationship_context}."
        )
    if depth == "deep":
        explanation += (
            " The source excerpts above are the basis for this explanation. "
            "The document does not provide enough evidence for claims beyond these "
            "passages."
        )
    return explanation


@router.get("/nodes/{node_id}")
async def get_node(node_id: str, user=Depends(get_current_user)):
    owner = _owner(user)
    graph = _store().subgraph(owner, {"limit": 10000})
    node = next((item for item in graph["nodes"] if item["id"] == node_id), None)
    if node is None:
        raise AppError(404, "NOT_FOUND", "Graph node not found.")

    neighbors = []
    for edge in graph["edges"]:
        if edge["source"] == node_id:
            other_id, direction = edge["target"], "out"
        elif edge["target"] == node_id:
            other_id, direction = edge["source"], "in"
        else:
            continue
        other = next((item for item in graph["nodes"] if item["id"] == other_id), None)
        if other is None:
            continue
        neighbors.append({"edge_id": edge["id"], "direction": direction,
                          "relation": edge["type"], "confidence": _confidence(edge),
                          "evidence": edge.get("properties", {}).get("evidence", []),
                          "node": {"id": other["id"], "label": other["name"],
                                   "type": other["type"], "document_ids": other.get("document_ids", []),
                                   "manual": other.get("manual", False)}})

    mentions = []
    if mongo.database is not None and node.get("chunk_ids"):
        chunk_rows = [row async for row in mongo.database.chunks.find(
            {"_id": {"$in": node["chunk_ids"]}, "owner_id": owner})]
        doc_ids = list(dict.fromkeys(str(row.get("document_id", "")) for row in chunk_rows))
        docs = {str(row["_id"]): row async for row in mongo.database.documents.find(
            {"_id": {"$in": doc_ids}, "owner_id": owner}, {"filename": 1, "_id": 1})}
        for chunk in chunk_rows:
            mentions.append({"document_id": str(chunk.get("document_id", "")),
                             "filename": docs.get(str(chunk.get("document_id", "")), {}).get("filename", "Unknown document"),
                             "page": chunk.get("page"), "chunk_id": str(chunk.get("_id", "")),
                             "slide": chunk.get("slide"), "passage": chunk.get("text", "")})

    return {"id": node["id"], "label": node["name"], "type": node["type"],
            "document_ids": node.get("document_ids", []), "manual": node.get("manual", False),
            "description": node.get("properties", {}).get("description"),
            "properties": node.get("properties", {}), "neighbors": neighbors,
            "mentions": mentions}


@router.post("/nodes/{node_id}/explain")
async def explain_node(
    node_id: str,
    depth: Literal["brief", "deep"] = "brief",
    user=Depends(get_current_user),
):
    node = await get_node(node_id, user=user)
    from app.core.config import get_settings
    if not get_settings().groq_api_key.strip():
        return {"node_id": node_id, "label": node["label"],
                "explanation": "AI explanations are unavailable because GROQ_API_KEY is not configured.",
                "related_concepts": [item["node"]["label"] for item in node["neighbors"]], "sources": []}
    chunks = []
    for mention in node["mentions"]:
        chunks.append({"id": mention["chunk_id"], "text": mention["passage"],
                       "page": mention["page"], "document_id": mention["document_id"]})
    from app.ai.rag import answer_with_context
    from app.schemas.models import Chunk
    if not chunks:
        return {
            "node_id": node_id,
            "label": node["label"],
            "explanation": (
                "The uploaded document does not provide enough source text to explain "
                "this concept."
            ),
            "related_concepts": [item["node"]["label"] for item in node["neighbors"]],
            "sources": [],
        }
    relationship_context = "; ".join(
        f"{item['node']['label']} ({item['relation']})"
        for item in node["neighbors"][:12]
    )
    detail_instruction = (
        "Give a detailed explanation with: concept meaning, why it matters in this "
        "document, how it works or is used if supported, and how it connects to "
        "related concepts."
        if depth == "deep"
        else "Give a clear 2-3 paragraph explanation."
    )
    try:
        result = answer_with_context(
            (
                f"Explain the concept '{node['label']}' using only the source excerpts. "
                f"{detail_instruction} "
                "Do not add generic knowledge. If the source does not support a claim, "
                "say that the document does not provide enough information. "
                "Use numbered citations."
            ),
            [Chunk(**item) for item in chunks[:6]],
            graph_context=(
                f"Concept category: {node['type']}. "
                f"Direct relationships: {relationship_context or 'None documented.'}"
            ),
        )
    except Exception as exc:
        if isinstance(exc, RuntimeError):
            fallback_sources = [
                {
                    "ref": index,
                    "chunk_id": mention["chunk_id"],
                    "document_id": mention["document_id"],
                    "filename": mention["filename"],
                    "page": mention["page"],
                    "slide": mention["slide"],
                    "passage": mention["passage"],
                    "score": None,
                }
                for index, mention in enumerate(node["mentions"][:6], start=1)
            ]
            return {
                "node_id": node_id,
                "label": node["label"],
                "explanation": _source_grounded_explanation(
                    node,
                    chunks,
                    relationship_context,
                    depth,
                ),
                "related_concepts": [
                    item["node"]["label"] for item in node["neighbors"]
                ],
                "sources": fallback_sources,
            }
        raise
    mention_by_chunk = {item["chunk_id"]: item for item in node["mentions"]}
    sources = [{**source, **{key: mention_by_chunk.get(source.get("chunk_id", ""), {}).get(key)
                             for key in ("filename", "document_id", "page", "slide")}}
               for source in result["sources"]]
    return {"node_id": node_id, "label": node["label"], "explanation": result["answer"],
            "related_concepts": [item["node"]["label"] for item in node["neighbors"]],
            "sources": sources}


@router.post("/nodes", status_code=201)
async def create_node(body: NodeCreate, user=Depends(get_current_user)):
    properties = {**body.properties}
    if body.description is not None:
        properties["description"] = body.description
    return _store().create_node(_owner(user), body.name, body.type, properties)


@router.patch("/nodes/{node_id}")
async def update_node(node_id: str, body: NodeUpdate, user=Depends(get_current_user)):
    properties = {**body.properties}
    if body.description is not None:
        properties["description"] = body.description
    updates = {}
    if body.label is not None:
        updates["name"] = body.label
    if body.type is not None:
        updates["entity_type"] = body.type
    result = _store().update_node(_owner(user), node_id, properties, **updates)
    if result is None:
        raise AppError(404, "NOT_FOUND", "Graph node not found.")
    return result


@router.delete("/nodes/{node_id}", status_code=204)
async def delete_node(node_id: str, user=Depends(get_current_user)):
    if not _store().delete_node(_owner(user), node_id):
        raise AppError(409, "NODE_IN_USE", "Node is missing, owned by another user, or referenced by a document.")
    return Response(status_code=204)


@router.post("/relationships", status_code=201)
@router.post("/edges", status_code=201)
async def create_relationship(body: RelationshipCreate, user=Depends(get_current_user)):
    properties = {**body.properties}
    if body.confidence is not None:
        properties["confidence"] = body.confidence
    result = _store().create_relationship(_owner(user), body.source, body.target,
                                          body.type, properties)
    if result is None:
        raise AppError(404, "NOT_FOUND", "One or both graph nodes were not found.")
    return result


@router.patch("/relationships/{edge_id}")
@router.patch("/edges/{edge_id}")
async def update_relationship(edge_id: str, body: RelationshipUpdate,
                              user=Depends(get_current_user)):
    properties = {**body.properties}
    if body.confidence is not None:
        properties["confidence"] = body.confidence
    result = _store().update_relationship(_owner(user), edge_id, body.type, properties)
    if result is None:
        raise AppError(404, "NOT_FOUND", "Graph relationship not found.")
    return result


@router.delete("/relationships/{edge_id}", status_code=204)
@router.delete("/edges/{edge_id}", status_code=204)
async def delete_relationship(edge_id: str, user=Depends(get_current_user)):
    if not _store().delete_relationship(_owner(user), edge_id):
        raise AppError(404, "NOT_FOUND", "Graph relationship not found.")
    return Response(status_code=204)


def _graphml(graph: dict[str, Any]) -> str:
    ns = "http://graphml.graphdrawing.org/xmlns"
    ET.register_namespace("", ns)
    root = ET.Element(f"{{{ns}}}graphml")
    keys = [("n_name", "node", "name"), ("n_type", "node", "type"),
            ("n_properties", "node", "properties"), ("n_documents", "node", "document_ids"),
            ("e_type", "edge", "type"), ("e_properties", "edge", "properties"),
            ("e_documents", "edge", "document_ids"), ("e_manual", "edge", "manual")]
    for key_id, target, name in keys:
        ET.SubElement(root, f"{{{ns}}}key", id=key_id, **{"for": target, "attr.name": name, "attr.type": "string"})
    g = ET.SubElement(root, f"{{{ns}}}graph", id="knowledge_graph", edgedefault="directed")
    for node in graph.get("nodes", []):
        item = ET.SubElement(g, f"{{{ns}}}node", id=str(node["id"]))
        for key_id, value in [("n_name", node.get("name", "")), ("n_type", node.get("type", "other")),
                              ("n_properties", json.dumps(node.get("properties", {}), ensure_ascii=False)),
                              ("n_documents", json.dumps(node.get("document_ids", [])))]:
            ET.SubElement(item, f"{{{ns}}}data", key=key_id).text = str(value)
    for edge in graph.get("edges", []):
        item = ET.SubElement(g, f"{{{ns}}}edge", id=str(edge["id"]),
                             source=str(edge["source"]), target=str(edge["target"]))
        for key_id, value in [("e_type", edge.get("type", "related_to")),
                              ("e_properties", json.dumps(edge.get("properties", {}), ensure_ascii=False)),
                              ("e_documents", json.dumps(edge.get("document_ids", []))),
                              ("e_manual", str(bool(edge.get("manual", False))).lower())]:
            ET.SubElement(item, f"{{{ns}}}data", key=key_id).text = str(value)
    return ET.tostring(root, encoding="unicode", xml_declaration=True)


def _csv(graph: dict[str, Any]) -> str:
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=["record_type", "id", "source", "target", "name",
        "type", "properties", "document_ids", "manual"], lineterminator="\n")
    writer.writeheader()
    for node in graph.get("nodes", []):
        writer.writerow({"record_type": "node", "id": node.get("id"), "name": node.get("name"),
            "type": node.get("type"), "properties": json.dumps(node.get("properties", {}), ensure_ascii=False),
            "document_ids": json.dumps(node.get("document_ids", []))})
    for edge in graph.get("edges", []):
        writer.writerow({"record_type": "edge", "id": edge.get("id"), "source": edge.get("source"),
            "target": edge.get("target"), "type": edge.get("type"),
            "properties": json.dumps(edge.get("properties", {}), ensure_ascii=False),
            "document_ids": json.dumps(edge.get("document_ids", [])), "manual": edge.get("manual", False)})
    return stream.getvalue()


def _markdown(graph: dict[str, Any]) -> str:
    lines = ["# Knowledge graph summary", "", f"Nodes: {len(graph.get('nodes', []))}",
             f"Relationships: {len(graph.get('edges', []))}", "", "## Entities", ""]
    for node in graph.get("nodes", []):
        docs = ", ".join(node.get("document_ids", [])) or "none recorded"
        lines.append(f"- **{node.get('name', '')}** (`{node.get('type', 'other')}`) — source documents: {docs}")
    lines.extend(["", "## Relationships", ""])
    by_id = {node.get("id"): node.get("name", node.get("id")) for node in graph.get("nodes", [])}
    for edge in graph.get("edges", []):
        lines.append(f"- {by_id.get(edge.get('source'), edge.get('source'))} —{edge.get('type', 'related_to')}→ "
                     f"{by_id.get(edge.get('target'), edge.get('target'))} (documents: "
                     f"{', '.join(edge.get('document_ids', [])) or 'none recorded'})")
    return "\n".join(lines) + "\n"


@router.get("/export")
@router.get("/export/graph")
async def export_graph(format: Literal["json", "csv", "graphml", "markdown"] = "json",
                       user=Depends(get_current_user), document_id: str | None = None):
    graph = _store().subgraph(_owner(user), {"document_id": document_id})
    if format == "json":
        body, media = json.dumps(graph, ensure_ascii=False, indent=2), "application/json"
        filename = "knowledge-graph.json"
    elif format == "csv":
        body, media, filename = _csv(graph), "text/csv; charset=utf-8", "knowledge-graph.csv"
    elif format == "graphml":
        body, media, filename = _graphml(graph), "application/graphml+xml", "knowledge-graph.graphml"
    else:
        body, media, filename = _markdown(graph), "text/markdown; charset=utf-8", "knowledge-graph.md"
    return Response(body, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})
