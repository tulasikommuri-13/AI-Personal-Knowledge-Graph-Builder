"""Owner-scoped graph editing, retrieval, and export endpoints."""
import csv
import io
import json
import xml.etree.ElementTree as ET
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator

from app.core.errors import AppError
from app.core.security import get_current_user
from app.services import integrations

router = APIRouter(prefix="/graph", tags=["graph"])


class NodeCreate(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    type: str = Field(default="other", min_length=1, max_length=100)
    properties: dict[str, Any] = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def name_must_have_content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Node name cannot be blank.")
        return value


class NodeUpdate(BaseModel):
    properties: dict[str, Any]


class RelationshipCreate(BaseModel):
    source: str = Field(min_length=1)
    target: str = Field(min_length=1)
    type: str = Field(default="related_to", min_length=1, max_length=100)
    properties: dict[str, Any] = Field(default_factory=dict)


class RelationshipUpdate(BaseModel):
    type: str | None = Field(default=None, min_length=1, max_length=100)
    properties: dict[str, Any] = Field(default_factory=dict)


def _store():
    if integrations.graph_store is None:
        raise AppError(503, "GRAPH_UNAVAILABLE", "Graph storage is not configured.")
    return integrations.graph_store


def _owner(user: dict[str, Any]) -> str:
    return str(user["_id"])


@router.get("")
async def get_graph(user=Depends(get_current_user), document_id: str | None = None,
                    entity_type: str | None = None, limit: int = Query(1000, ge=1, le=10000)):
    return _store().subgraph(_owner(user), {
        "document_id": document_id, "entity_type": entity_type, "limit": limit
    })


@router.post("/nodes", status_code=201)
async def create_node(body: NodeCreate, user=Depends(get_current_user)):
    return _store().create_node(_owner(user), body.name, body.type, body.properties)


@router.patch("/nodes/{node_id}")
async def update_node(node_id: str, body: NodeUpdate, user=Depends(get_current_user)):
    result = _store().update_node(_owner(user), node_id, body.properties)
    if result is None:
        raise AppError(404, "NOT_FOUND", "Graph node not found.")
    return result


@router.delete("/nodes/{node_id}", status_code=204)
async def delete_node(node_id: str, user=Depends(get_current_user)):
    if not _store().delete_node(_owner(user), node_id):
        raise AppError(409, "NODE_IN_USE", "Node is missing, owned by another user, or referenced by a document.")
    return Response(status_code=204)


@router.post("/relationships", status_code=201)
async def create_relationship(body: RelationshipCreate, user=Depends(get_current_user)):
    result = _store().create_relationship(_owner(user), body.source, body.target,
                                          body.type, body.properties)
    if result is None:
        raise AppError(404, "NOT_FOUND", "One or both graph nodes were not found.")
    return result


@router.patch("/relationships/{edge_id}")
async def update_relationship(edge_id: str, body: RelationshipUpdate,
                              user=Depends(get_current_user)):
    result = _store().update_relationship(_owner(user), edge_id, body.type, body.properties)
    if result is None:
        raise AppError(404, "NOT_FOUND", "Graph relationship not found.")
    return result


@router.delete("/relationships/{edge_id}", status_code=204)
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
